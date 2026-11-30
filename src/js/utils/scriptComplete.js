// Autocomplete dos scripts do HTTP (pre-request/tests), sem DOM: a API `pm` (a mesma de
// httpScripts.js) descrita como árvore, resolvida pela cadeia antes do cursor
// ("pm.response.to.have." → status/header/body/jsonBody). Também sugere nomes de variáveis
// dentro de pm.environment.get("…") e afins, e campos do JSON da última resposta em
// pm.response.json().x e em variáveis atribuídas dele (const json = pm.response.json()).

const fn = (detail, returns = null, insert = null) => ({ kind: "fn", detail, returns, insert });
const prop = (detail, node = null) => ({ kind: "prop", detail, node });
const obj = (members) => ({ members });

const VAR_LIST = obj({
  get: fn("get(nome) → valor"),
  set: fn("set(nome, valor)"),
  has: fn("has(nome) → boolean"),
  unset: fn("unset(nome)"),
  clear: fn("clear()"),
  toObject: fn("toObject() → objeto"),
});

const HEADERS_REQ = obj({
  get: fn("get(nome) → valor"),
  has: fn("has(nome) → boolean"),
  add: fn("add({ key, value })"),
  upsert: fn("upsert({ key, value })"),
  remove: fn("remove(nome)"),
  toObject: fn("toObject() → objeto"),
  all: fn("all() → [{ key, value }]"),
});

const HEADERS_RES = obj({
  get: fn("get(nome) → valor"),
  has: fn("has(nome) → boolean"),
  toObject: fn("toObject() → objeto"),
  all: fn("all() → [{ key, value }]"),
});

// Asserções (pm.expect / expect): palavras de ligação devolvem a própria asserção.
const ASSERTION = { members: {} };
for (const w of ["to", "be", "been", "is", "that", "which", "and", "has", "have", "with", "at", "of", "same", "but", "does", "still", "not", "deep"]) ASSERTION.members[w] = prop("encadeamento", ASSERTION);
for (const w of ["ok", "true", "false", "null", "undefined", "NaN", "exist", "empty"]) ASSERTION.members[w] = prop("asserção");
Object.assign(ASSERTION.members, {
  equal: fn("equal(valor)", ASSERTION),
  eql: fn("eql(valor) — igualdade profunda", ASSERTION),
  above: fn("above(n)", ASSERTION),
  below: fn("below(n)", ASSERTION),
  least: fn("least(n)", ASSERTION),
  most: fn("most(n)", ASSERTION),
  within: fn("within(min, max)", ASSERTION),
  a: fn('a("tipo")', ASSERTION),
  an: fn('an("tipo")', ASSERTION),
  include: fn("include(valor)", ASSERTION),
  property: fn("property(nome, valor?)", ASSERTION),
  keys: fn("keys(...chaves)", ASSERTION),
  lengthOf: fn("lengthOf(n)", ASSERTION),
  match: fn("match(/regex/)", ASSERTION),
  oneOf: fn("oneOf([valores])", ASSERTION),
  members: fn("members([valores])", ASSERTION),
  throw: fn("throw()", ASSERTION),
});

const RESPONSE = obj({
  code: prop("status HTTP (número)"),
  status: prop("texto do status"),
  responseTime: prop("tempo em ms"),
  responseSize: prop("tamanho em bytes"),
  headers: prop("cabeçalhos", HEADERS_RES),
  text: fn("text() → corpo"),
  json: fn("json() → corpo como objeto", { json: true }),
  to: prop(
    "asserções",
    obj({
      have: prop(
        "",
        obj({
          status: fn("status(200 | \"OK\")"),
          header: fn("header(nome, valor?)"),
          body: fn("body(texto | /regex/)"),
          jsonBody: fn("jsonBody(caminho?)"),
        }),
      ),
      be: prop(
        "",
        obj({
          ok: prop("200"),
          success: prop("2XX"),
          redirection: prop("3XX"),
          clientError: prop("4XX"),
          serverError: prop("5XX"),
          error: prop("4XX/5XX"),
          notFound: prop("404"),
          json: prop("corpo JSON válido"),
        }),
      ),
    }),
  ),
});

const REQUEST = obj({
  url: prop("URL (leitura e escrita)"),
  method: prop("método (leitura e escrita)"),
  headers: prop("cabeçalhos", HEADERS_REQ),
  body: prop("corpo", obj({ raw: prop("texto do corpo (leitura e escrita)"), mode: prop("modo do corpo") })),
  name: prop("nome da requisição"),
});

const PM = obj({
  environment: prop("variáveis do ambiente", obj({ ...VAR_LIST.members, name: prop("nome do ambiente") })),
  collectionVariables: prop("variáveis da coleção", VAR_LIST),
  globals: prop("variáveis globais", VAR_LIST),
  variables: prop(
    "variáveis (local > ambiente > coleção > globais)",
    obj({
      get: fn("get(nome) → valor"),
      set: fn("set(nome, valor) — só nesta execução"),
      has: fn("has(nome) → boolean"),
      unset: fn("unset(nome)"),
      replaceIn: fn('replaceIn("{{x}}") → texto'),
      toObject: fn("toObject() → objeto"),
    }),
  ),
  request: prop("requisição", REQUEST),
  response: prop("resposta (só em Tests)", RESPONSE),
  info: prop("execução", obj({ eventName: prop("prerequest | test"), requestName: prop("nome da requisição"), iteration: prop("iteração do Runner") })),
  expect: fn("expect(valor) → asserção", ASSERTION),
  test: fn('test("nome", () => { … })', null,'test("", () => {\n  \n});'),
  sendRequest: fn("sendRequest(url | { url, method, header, body }) → Promise<resposta>", RESPONSE),
});
PM.members.test.node = obj({ skip: fn('skip("nome")') });

const ROOT = obj({
  pm: prop("API do Postman", PM),
  console: prop("console", obj({ log: fn("log(...)"), info: fn("info(...)"), warn: fn("warn(...)"), error: fn("error(...)") })),
  expect: fn("expect(valor) → asserção", ASSERTION),
  postman: prop(
    "API antiga",
    obj({
      setEnvironmentVariable: fn("setEnvironmentVariable(nome, valor)"),
      getEnvironmentVariable: fn("getEnvironmentVariable(nome)"),
      setGlobalVariable: fn("setGlobalVariable(nome, valor)"),
      getGlobalVariable: fn("getGlobalVariable(nome)"),
    }),
  ),
  JSON: prop("JSON", obj({ parse: fn("parse(texto)"), stringify: fn("stringify(valor, null, 2)") })),
  Date: prop("Date", obj({ now: fn("now() → ms") })),
  crypto: prop("crypto", obj({ randomUUID: fn("randomUUID() → texto") })),
  Math: prop("Math", obj({ random: fn("random()"), floor: fn("floor(n)"), round: fn("round(n)") })),
});

const KEYWORDS = ["const", "let", "if", "else", "for", "of", "return", "await", "async", "true", "false", "null", "undefined", "typeof", "new", "try", "catch"];

/** Métodos que recebem o nome de uma variável como 1º argumento. */
const VAR_NAME_CALL = /(?:pm\.(?:environment|collectionVariables|globals|variables)\.(?:get|set|has|unset)|postman\.(?:get|set)(?:Environment|Global)Variable)\(\s*(["'`])([\w.$-]*)$/;

/**
 * Lê de trás para frente a cadeia antes de `end` ("pm.response.json().data[0]"):
 * [{ name, call }] ou null se não for uma cadeia de membros.
 */
export function chainBefore(text, end) {
  const segs = [];
  let i = end;
  for (;;) {
    let j = i;
    while (j > 0 && /\s/.test(text[j - 1]) && text[j - 1] !== "\n") j--;
    let call = false;
    // ( … ) ou [ … ] balanceados (chamada ou índice)
    while (text[j - 1] === ")" || text[j - 1] === "]") {
      const close = text[j - 1];
      const open = close === ")" ? "(" : "[";
      let depth = 0;
      let k = j - 1;
      for (; k >= 0; k--) {
        if (text[k] === close) depth++;
        else if (text[k] === open && --depth === 0) break;
      }
      if (k < 0) return null;
      if (close === ")") call = true;
      else segs.unshift({ name: "[]", call: false });
      j = k;
    }
    let s = j;
    while (s > 0 && /[\w$]/.test(text[s - 1])) s--;
    const name = text.slice(s, j);
    if (!name) return null;
    segs.unshift({ name, call });
    let d = s;
    while (d > 0 && /\s/.test(text[d - 1])) d--;
    if (text[d - 1] !== "." || text[d - 2] === ".") return segs;
    i = d - 1;
  }
}

/** Variáveis atribuídas de pm.response.json() (ou de um caminho dele) no script. */
function jsonAliases(text) {
  const out = new Map();
  for (const m of text.matchAll(/\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(pm\.response\.json\(\)(?:\s*\.\s*[\w$]+|\[\d+\])*)/g)) {
    const chain = chainBefore(m[2], m[2].length) || [];
    out.set(m[1], chain.slice(3).map((c) => c.name));
  }
  return out;
}

function jsonAt(value, path) {
  let v = value;
  for (const p of path) {
    if (v == null) return undefined;
    v = p === "[]" ? (Array.isArray(v) ? v[0] : undefined) : v[p];
  }
  return v;
}

function jsonItems(value) {
  if (value == null || typeof value !== "object") return [];
  if (Array.isArray(value)) return [{ label: "length", detail: "array", insert: "length", kind: "prop" }];
  return Object.keys(value).map((k) => {
    const v = value[k];
    const t = Array.isArray(v) ? `array(${v.length})` : v === null ? "null" : typeof v === "object" ? "objeto" : `${typeof v}: ${String(v).slice(0, 30)}`;
    return { label: k, detail: t, insert: /^[A-Za-z_$][\w$]*$/.test(k) ? k : `["${k}"]`, kind: "field" };
  });
}

function memberItems(node) {
  return Object.entries(node?.members || {}).map(([name, m]) => ({
    label: name,
    detail: m.detail,
    insert: m.insert || (m.kind === "fn" ? `${name}(` : name),
    kind: m.kind,
  }));
}

/**
 * Sugestões para a posição `pos`. ctx: { vars: [nome], json: corpo da última resposta já
 * interpretado (ou undefined) }. Devolve { start, word, items } ou null.
 */
export function scriptCompletions(text, pos, { vars = [], json } = {}) {
  const before = text.slice(0, pos);
  const lineBefore = before.slice(before.lastIndexOf("\n") + 1);
  if (/(^|[^:])\/\//.test(lineBefore.replace(/(["'`])(?:\\.|(?!\1).)*\1/g, ""))) return null;

  const vm = VAR_NAME_CALL.exec(before);
  if (vm) {
    const word = vm[2];
    return { start: pos - word.length, word, items: vars.map((v) => ({ label: v, detail: "variável", insert: v, kind: "var" })) };
  }
  // Dentro de string: nada.
  const quotes = lineBefore.replace(/\\./g, "").match(/["'`]/g) || [];
  if (quotes.length % 2 === 1) return null;

  const word = /[\w$]*$/.exec(before)[0];
  const start = pos - word.length;
  let d = start;
  while (d > 0 && /[ \t]/.test(text[d - 1])) d--;
  if (text[d - 1] === ".") {
    const chain = chainBefore(text, d - 1);
    if (!chain) return null;
    // pm.response.json()... ou alias dele → campos do JSON da última resposta
    const aliases = jsonAliases(text);
    let path = null;
    if (chain.length >= 3 && chain[0].name === "pm" && chain[1].name === "response" && chain[2].name === "json" && chain[2].call) path = chain.slice(3).map((c) => c.name);
    else if (aliases.has(chain[0].name)) path = [...aliases.get(chain[0].name), ...chain.slice(1).map((c) => c.name)];
    if (path) return { start, word, items: json === undefined ? [] : jsonItems(jsonAt(json, path)) };
    let node = ROOT;
    for (const seg of chain) {
      const m = node?.members?.[seg.name];
      if (!m) return null;
      node = m.kind === "fn" ? (seg.call ? (m.returns && !m.returns.json ? m.returns : null) : m.node || null) : seg.call ? null : m.node;
      if (!node) return null;
    }
    return { start, word, items: memberItems(node) };
  }
  if (!word) return null;
  const items = memberItems(ROOT);
  for (const a of jsonAliases(text).keys()) items.push({ label: a, detail: "JSON da resposta", insert: a, kind: "var" });
  for (const k of KEYWORDS) items.push({ label: k, detail: "palavra-chave", insert: k, kind: "keyword" });
  return { start, word, items };
}
