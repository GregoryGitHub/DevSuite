// Campos de filtro das abas de tabela/coleção (sem DOM):
//  - valor digitado no filtro local → condição no servidor (WHERE ou filtro do MongoDB);
//  - sugestões do autocomplete conforme a posição do cursor em WHERE / ORDER BY e em
//    filtro / sort / projeção (sintaxe do mongosh).
// Item: { label, detail, icon, insert, order, caret? } (caret = quanto o cursor volta depois de inserir).

import { parseInput } from "./gridModel.js";
import { bsonType, columnType, ejsonFromInput } from "./mongoValue.js";
import { SQL_KEYWORDS, SQL_FUNCTIONS } from "./highlight.js";

const DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Dia seguinte (AAAA-MM-DD); erro se a data não existir. */
function nextDay(text) {
  const d = new Date(`${text}T00:00:00Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== text) throw new Error(`"${text}" não é uma data válida`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

// ---------- Valor → condição ----------

/** Condição SQL para o valor digitado, conforme o tipo da coluna. Erro se o valor não couber no tipo. */
export function sqlValueCondition(dialect, column, text) {
  const col = dialect.quote(column.name);
  const t = String(text).trim();
  if (/^<null>$/i.test(t) || (/^null$/i.test(t) && column.kind !== "str")) return `${col} IS NULL`;
  const type = String(column.type || "").toLowerCase();
  // Tipos que não aceitam "=": compara como texto.
  if (column.kind === "xml" || column.kind === "other" || /^(text|ntext|xml|sql_variant)\b/.test(type)) {
    const like = t.replace(/[[%_]/g, (c) => `[${c}]`);
    return `CAST(${col} AS nvarchar(max)) LIKE ${dialect.string(`%${like}%`)}`;
  }
  // Só a data numa coluna com hora: o dia inteiro. Sem hífens não depende do idioma da sessão.
  if (column.kind === "datetime" && DATE_ONLY.test(t)) {
    const day = (s) => `'${s.replace(/-/g, "")}'`;
    return `${col} >= ${day(t)} AND ${col} < ${day(nextDay(t))}`;
  }
  return `${col} = ${dialect.literal(parseInput(t, column.kind), column.kind)}`;
}

/** Junta a condição ao WHERE atual. */
export const andWhere = (where, cond) => (where.trim() ? `(${where.trim()}) AND ${cond}` : cond);

const NUMERIC = new Set(["int", "long", "double", "decimal"]);

/**
 * Valor do filtro do MongoDB (Extended JSON) para o texto digitado, no tipo BSON da coluna.
 * Coluna com tipos misturados: $in com o texto lido em cada tipo possível.
 */
export function mongoValueFilter(column, text) {
  const t = String(text).trim();
  if (/^<null>$/i.test(t)) return null;
  const read = (type) => {
    if (type === "date" && DATE_ONLY.test(t)) {
      return { $gte: { $date: `${t}T00:00:00.000Z` }, $lt: { $date: `${nextDay(t)}T00:00:00.000Z` } };
    }
    // { array: valor } casa com qualquer elemento do array.
    if (type === "array" && !t.startsWith("[")) return ejsonFromInput(t, "");
    return ejsonFromInput(t, type);
  };
  const only = columnType(column);
  if (only) return read(only);
  const types = [...(column.types || [])];
  if (!types.length) return read("");
  const found = new Map();
  let range = null;
  let numeric = false;
  for (const type of types) {
    if (NUMERIC.has(type) && numeric) continue; // o servidor compara números entre tipos
    try {
      const v = read(type);
      if (v && typeof v === "object" && "$gte" in v) range = v;
      else found.set(JSON.stringify(v), v);
      if (NUMERIC.has(type)) numeric = true;
    } catch {
      /* não cabe neste tipo */
    }
  }
  const values = [...found.values()];
  if (!values.length) return range || read("");
  return values.length === 1 ? values[0] : { $in: values };
}

// ---------- Autocomplete: SQL ----------

const RESERVED = new Set(SQL_KEYWORDS.split("|"));
const WHERE_WORDS = ["AND", "OR", "NOT", "IS NULL", "IS NOT NULL", "IN", "NOT IN", "LIKE", "NOT LIKE", "BETWEEN", "EXISTS", "NULL", "CASE", "WHEN", "THEN", "ELSE", "END", "SELECT", "FROM", "ESCAPE"];
const ORDER_WORDS = ["ASC", "DESC", "CASE", "WHEN", "THEN", "ELSE", "END", "IS NULL", "COLLATE"];
const FUNCTIONS = SQL_FUNCTIONS.split("|");

/**
 * Sugestões de um campo SQL. mode: "where" | "order"; columns: [{ name, type }].
 * Devolve { start, word, items } ou null (dentro de texto/comentário, número…).
 */
export function sqlFilterItems(text, pos, { mode = "where", columns = [] } = {}) {
  // Está dentro de 'texto', de um comentário ou de um [nome] ainda aberto?
  let bracket = -1;
  for (let i = 0; i < pos; i++) {
    const c = text[i];
    if (c === "'") {
      const end = text.indexOf("'", i + 1);
      if (end < 0 || end >= pos) return null;
      i = end;
    } else if (c === "-" && text[i + 1] === "-") return null;
    else if (c === "[") {
      const end = text.indexOf("]", i + 1);
      if (end < 0 || end >= pos) {
        bracket = i;
        break;
      }
      i = end;
    }
  }
  const before = text.slice(0, pos);
  const start = bracket >= 0 ? bracket : pos - /[\p{L}\p{N}_$#@]*$/u.exec(before)[0].length;
  const word = before.slice(bracket >= 0 ? start + 1 : start);
  if (/^\d/.test(word) && bracket < 0) return null;
  const items = columns.map((c, i) => ({
    label: c.name,
    detail: c.type || "",
    icon: "fa-solid fa-table-columns",
    insert: bracket < 0 && /^[A-Za-z_][\w$#@]*$/.test(c.name) && !RESERVED.has(c.name.toUpperCase()) ? c.name : `[${c.name.replace(/]/g, "]]")}]`,
    order: i / 10000,
  }));
  if (bracket < 0 && text[start - 1] !== ".") {
    for (const k of mode === "order" ? ORDER_WORDS : WHERE_WORDS) items.push({ label: k, detail: "palavra-chave", icon: "fa-solid fa-font", insert: k, order: 2 });
    for (const f of FUNCTIONS) items.push({ label: f, detail: "função", icon: "fa-solid fa-square-root-variable", insert: `${f}(`, order: 3 });
  }
  return { start, word, items };
}

// ---------- Autocomplete: MongoDB ----------

const IDENT = /^[A-Za-z_$][\w$]*$/;
const LOGICAL = ["$and", "$or", "$nor", "$expr", "$text"];
const FIELD_OPS = ["$eq", "$ne", "$gt", "$gte", "$lt", "$lte", "$in", "$nin", "$exists", "$regex", "$options", "$not", "$elemMatch", "$size", "$all", "$type", "$mod"];
const PROJ_OPS = ["$slice", "$elemMatch", "$meta"];
const ARRAY_OPS = new Set(["$and", "$or", "$nor", "$in", "$nin", "$all"]);
const DOC_OPS = new Set(["$elemMatch", "$not", "$expr", "$text"]);
const LITERALS = ["true", "false", "null"];
const TYPES = ["ObjectId", "ISODate", "NumberLong", "NumberDecimal", "UUID"];

/** Campos dos documentos, com os de subdocumentos em notação de ponto: [{ name, type }]. */
export function mongoFieldPaths(docs, { maxDocs = 60, maxDepth = 4 } = {}) {
  const found = new Map();
  const visit = (doc, prefix, depth) => {
    for (const [k, v] of Object.entries(doc)) {
      const name = prefix + k;
      const t = bsonType(v);
      const types = found.get(name) || found.set(name, new Set()).get(name);
      if (t !== "null") types.add(t);
      if (depth >= maxDepth) continue;
      if (t === "object") visit(v, `${name}.`, depth + 1);
      else if (t === "array") for (const x of v.slice(0, 5)) if (bsonType(x) === "object") visit(x, `${name}.`, depth + 1);
    }
  };
  for (const d of docs.slice(0, maxDocs)) visit(d, "", 1);
  return [...found].map(([name, types]) => ({ name, type: [...types].join(" | ") }));
}

/** Onde está o cursor: pilha de { } [ ] ( ) abertos, chave atual e texto entre aspas aberto. */
function mongoContext(text, pos) {
  const stack = [];
  let last = "";
  let i = 0;
  while (i < pos) {
    const c = text[i];
    const top = stack[stack.length - 1];
    if (c === "'" || c === '"' || (c === "/" && top && (top.value || top.open !== "{"))) {
      let j = i + 1;
      while (j < pos && text[j] !== c) j += text[j] === "\\" ? 2 : 1;
      if (j >= pos) return { stack, quote: c, quoteStart: i };
      last = text.slice(i + 1, j);
      i = j + 1;
      continue;
    }
    const word = /^[\p{L}\p{N}_$.]+/u.exec(text.slice(i, pos));
    if (word) {
      last = word[0];
      i += last.length;
      continue;
    }
    if (c === "{" || c === "[" || c === "(") stack.push({ open: c, key: "", value: false });
    else if (c === "}" || c === "]" || c === ")") stack.pop();
    else if (c === ":" && top) {
      top.key = last;
      top.value = true;
    } else if (c === "," && top) {
      top.key = "";
      top.value = false;
    }
    i++;
  }
  return { stack, quote: "", quoteStart: -1 };
}

/**
 * Sugestões de um campo do MongoDB. mode: "filter" | "sort" | "projection"; fields: [{ name, type }].
 * Devolve { start, word, items } ou null.
 */
export function mongoFilterItems(text, pos, { mode = "filter", fields = [] } = {}) {
  const { stack, quote, quoteStart } = mongoContext(text, pos);
  const top = stack[stack.length - 1];
  const before = text.slice(0, pos);
  let start = quote ? quoteStart : pos - /[\p{L}\p{N}_$.]*$/u.exec(before)[0].length;
  if (!quote && mode === "sort" && before[start - 1] === "-") start--; // -1
  const word = before.slice(quote ? start + 1 : start);
  const items = [];
  const done = () => ({ start, word, items });

  // Já existe ":" (ou a aspa de fechamento) depois do cursor?
  const after = text.slice(pos);
  const closes = quote && after.startsWith(quote);
  const colon = /^\s*:/.test(closes ? after.slice(1) : after) ? "" : ": ";
  const keyText = (name) => {
    const q = quote || (IDENT.test(name) ? "" : "'");
    const body = q ? name.replace(/\\/g, "\\\\").replaceAll(q, `\\${q}`) : name;
    // Com a aspa já fechada, ela fica onde está (sem ": ", que cairia dentro do texto).
    return closes ? `${q}${body}` : `${q}${body}${q}${colon}`;
  };
  const addFields = (wrap = (s) => s, extra = {}) =>
    fields.forEach((f, i) => items.push({ label: f.name, detail: f.type || "", icon: "fa-solid fa-tag", insert: wrap(keyText(f.name)), order: i / 10000, ...extra }));
  const opSkeleton = (op) => {
    if (ARRAY_OPS.has(op)) return LOGICAL.includes(op) ? { insert: `${op}: [{  }]`, caret: 3 } : { insert: `${op}: []`, caret: 1 };
    if (DOC_OPS.has(op)) return { insert: `${op}: {  }`, caret: 2 };
    return { insert: `${op}: `, caret: 0 };
  };
  const addOps = (ops, order = 1, wrap = false) => {
    for (const op of ops) {
      const sk = quote || !colon ? { insert: keyText(op), caret: 0 } : opSkeleton(op);
      if (wrap) {
        sk.insert = `{ ${sk.insert} }`;
        sk.caret += 2;
      }
      items.push({ label: op, detail: "operador", icon: "fa-solid fa-dollar-sign", order, ...sk });
    }
  };
  const addLiterals = (order = 2) => {
    for (const k of LITERALS) items.push({ label: k, detail: "valor", icon: "fa-solid fa-font", insert: k, order });
    for (const k of TYPES) items.push({ label: k, detail: "tipo", icon: "fa-solid fa-font", insert: `${k}('')`, caret: 2, order: order + 1 });
  };
  const addNumbers = (list) => list.forEach(([label, detail], i) => items.push({ label, detail, icon: "fa-solid fa-hashtag", insert: label, order: i }));

  // Campo vazio ou só com o começo de um nome: já escreve o { … } em volta.
  if (!top) {
    if (before.slice(0, start).trim() || after.trim()) return null;
    if (quote) return null;
    addFields((s) => `{ ${s} }`, { caret: 2 });
    if (mode === "filter") {
      for (const op of LOGICAL) {
        const sk = opSkeleton(op);
        items.push({ label: op, detail: "operador", icon: "fa-solid fa-dollar-sign", order: 1, insert: `{ ${sk.insert} }`, caret: sk.caret + 2 });
      }
    }
    return done();
  }

  if (top.open === "(") return null;
  const parent = stack[stack.length - 2];

  // Posição de chave
  if (top.open === "{" && !top.value) {
    if (mode === "sort") {
      if (stack.length === 1) addFields();
      return done();
    }
    if (stack.length === 1) {
      addFields();
      if (mode === "filter") addOps(LOGICAL);
      return done();
    }
    if (mode === "projection") {
      addOps(PROJ_OPS);
      return done();
    }
    // { campo: { | } } → operadores; { $or: [{ | }] } e { $elemMatch: { | } } → campos
    const owner = parent.open === "[" ? stack[stack.length - 3]?.key || "" : parent.key;
    if (parent.open === "[" || owner === "$elemMatch") {
      addFields();
      if (owner !== "$elemMatch") addOps(LOGICAL);
      else addOps(FIELD_OPS, 2);
    } else if (owner === "$expr") addOps(["$eq", "$ne", "$gt", "$gte", "$lt", "$lte", "$and", "$or", "$not", "$in"]);
    else if (owner === "$text") addOps(["$search", "$language", "$caseSensitive"]);
    else addOps(FIELD_OPS);
    return done();
  }

  // Posição de valor
  if (quote || /^-?\d/.test(word)) return null;
  if (mode === "sort") {
    if (stack.length === 1) addNumbers([["1", "crescente"], ["-1", "decrescente"]]);
    return done();
  }
  if (mode === "projection" && stack.length === 1) {
    addNumbers([["1", "incluir"], ["0", "ocultar"]]);
    addOps(PROJ_OPS, 5, true);
    return done();
  }
  if (top.open === "[" && ["$and", "$or", "$nor"].includes(parent?.key)) {
    if (word) return null;
    items.push({ label: "{ }", detail: "condição", icon: "fa-solid fa-code", insert: "{  }", caret: 2, order: 0 });
    return done();
  }
  addLiterals();
  if (top.open === "{" && !top.key.startsWith("$")) addOps(FIELD_OPS, 4, true);
  return done();
}

