// Campos de filtro do Banco (valor → condição e autocomplete): node tests/dbfilter.test.mjs
import assert from "node:assert/strict";
const base = new URL("../src/js/utils/", import.meta.url).href;
const { sqlValueCondition, andWhere, mongoValueFilter, sqlFilterItems, mongoFilterItems, mongoFieldPaths } = await import(base + "dbFilter.js");
const { mssql } = await import(base + "sqlDialect.js");
const { toShell } = await import(base + "mongoValue.js");
const { parseShellValue } = await import(base + "mongoShell.js");

// --- SQL: valor → condição
const sql = (name, kind, text, type = "") => sqlValueCondition(mssql, { name, kind, type }, text);
assert.equal(sql("nome", "str", " O'Brien "), "[nome] = N'O''Brien'");
assert.equal(sql("id", "int", "42"), "[id] = 42");
assert.equal(sql("id", "int", "9007199254740993"), "[id] = 9007199254740993");
assert.throws(() => sql("id", "int", "abc"), /não é um número/);
assert.equal(sql("ativo", "bool", "true"), "[ativo] = 1");
assert.equal(sql("x", "int", "null"), "[x] IS NULL");
assert.equal(sql("x", "str", "null"), "[x] = N'null'");
assert.equal(sql("x", "str", "<null>"), "[x] IS NULL");
assert.equal(sql("em", "datetime", "2026-01-31"), "[em] >= '20260131' AND [em] < '20260201'");
assert.throws(() => sql("em", "datetime", "2026-02-31"), /data válida/);
assert.equal(sql("em", "date", "2026-01-31"), "[em] = '2026-01-31'");
assert.equal(sql("doc", "xml", "50%_[a]", "xml"), "CAST([doc] AS nvarchar(max)) LIKE N'%50[%][_][[]a]%'");
assert.match(sql("t", "str", "abc", "ntext"), /^CAST/);
assert.equal(andWhere("a = 1 OR b = 2", "c = 3"), "(a = 1 OR b = 2) AND c = 3");
assert.equal(andWhere("  ", "c = 3"), "c = 3");

// --- MongoDB: valor → filtro, no tipo da coluna
const mongo = (types, text) => mongoValueFilter({ name: "x", types: new Set(types) }, text);
const OID = "65f1a2b3c4d5e6f708192a3b";
assert.deepEqual(mongo(["objectId"], OID), { $oid: OID });
assert.throws(() => mongo(["objectId"], "abc"), /ObjectId/);
assert.equal(mongo(["string"], "123"), "123");
assert.equal(mongo(["int"], "123"), 123);
assert.deepEqual(mongo(["string", "int"], "123"), { $in: ["123", 123] });
assert.deepEqual(mongo(["string", "int"], "abc"), "abc");
assert.deepEqual(mongo(["string", "objectId"], OID), { $in: [OID, { $oid: OID }] });
assert.equal(mongo(["int", "long", "double"], "5"), 5);
assert.equal(mongo(["array"], "vip"), "vip");
assert.equal(mongo(["string"], "<null>"), null);
assert.equal(toShell({ d: mongo(["date"], "2026-01-31") }), "{ d: { $gte: ISODate('2026-01-31T00:00:00.000Z'), $lt: ISODate('2026-02-01T00:00:00.000Z') } }");

// --- Autocomplete: "|" marca o cursor
const at = (fn, marked, opts) => {
  const pos = marked.indexOf("|");
  return fn(marked.slice(0, pos) + marked.slice(pos + 1), pos, opts);
};
const labels = (r) => r.items.map((i) => i.label);
const choose = (marked, label, r) => {
  const pos = marked.indexOf("|");
  const it = r.items.find((i) => i.label === label);
  assert.ok(it, `${label} em ${marked}`);
  const head = marked.slice(0, r.start) + it.insert;
  const caret = head.length - (it.caret || 0);
  const all = head + marked.slice(pos + 1);
  return all.slice(0, caret) + "|" + all.slice(caret);
};

const columns = [{ name: "status", type: "varchar(20)" }, { name: "Order", type: "int" }, { name: "data criação", type: "datetime" }];
const S = (m, mode = "where") => at(sqlFilterItems, m, { mode, columns });
assert.equal(S("sta|").word, "sta");
assert.equal(choose("a = 1 AND sta|", "status", S("a = 1 AND sta|")), "a = 1 AND status|");
assert.equal(choose("ord|", "Order", S("ord|")), "[Order]|");
assert.equal(choose("[data c|", "data criação", S("[data c|")), "[data criação]|");
assert.deepEqual(labels(S("t.|")), ["status", "Order", "data criação"]);
assert.equal(S("status = 'at|"), null);
assert.equal(S("status = 1 -- x|"), null);
assert.equal(S("a = 12|"), null);
assert.ok(S("status = 'a''b' an|"));
assert.ok(labels(S("|")).includes("IS NOT NULL"));
assert.ok(labels(S("status d|", "order")).includes("DESC"));
assert.ok(!labels(S("|", "order")).includes("BETWEEN"));

const fields = [{ name: "status", type: "string" }, { name: "endereco.cidade", type: "string" }];
const M = (m, mode = "filter") => at(mongoFilterItems, m, { mode, fields });
const mc = (m, label, mode) => choose(m, label, M(m, mode));
assert.equal(mc("sta|", "status"), "{ status: | }");
assert.equal(mc("{ sta| }", "status"), "{ status: | }");
assert.equal(mc("{ sta|: 1 }", "status"), "{ status|: 1 }");
assert.equal(mc("{ end| }", "endereco.cidade"), "{ 'endereco.cidade': | }");
assert.equal(mc("{ 'end|' }", "endereco.cidade"), "{ 'endereco.cidade|' }");
assert.equal(mc('{ "end| }', "endereco.cidade"), '{ "endereco.cidade": | }');
assert.equal(mc("{ status: $i| }", "$in"), "{ status: { $in: [|] } }");
assert.equal(mc("{ status: { $g| } }", "$gte"), "{ status: { $gte: | } }");
assert.equal(mc("{ $o| }", "$or"), "{ $or: [{ | }] }");
assert.equal(mc("{ status: O| }", "ObjectId"), "{ status: ObjectId('|') }");
assert.ok(labels(M("{ $or: [{ | }] }")).includes("status"));
assert.ok(labels(M("{ itens: { $elemMatch: { | } } }")).includes("status"));
assert.ok(!labels(M("{ status: { | } }")).includes("status"));
assert.equal(M("{ status: 'at| }"), null);
assert.equal(M("{ status: /at| }"), null);
assert.ok(labels(M("{ status: /a{1}/i, | }")).includes("status"));
assert.deepEqual(labels(M("{ status: | }", "sort")), ["1", "-1"]);
assert.equal(mc("{ status: -| }", "-1", "sort"), "{ status: -1| }");
assert.deepEqual(labels(M("{ status: | }", "projection")).slice(0, 2), ["1", "0"]);
assert.ok(!labels(M("|", "sort")).includes("$or"));
// O que o autocomplete monta é aceito pelo parser.
parseShellValue(mc("{ status: $i| }", "$in").replace("|", "'a'"));
parseShellValue(mc("{ $o| }", "$or").replace("|", "a: 1"));

assert.deepEqual(
  mongoFieldPaths([{ _id: { $oid: OID }, end: { cidade: "x" }, itens: [{ sku: 1 }] }, { end: null }]),
  [
    { name: "_id", type: "objectId" },
    { name: "end", type: "object" },
    { name: "end.cidade", type: "string" },
    { name: "itens", type: "array" },
    { name: "itens.sku", type: "int" },
  ],
);
console.log("dbfilter: ok");
