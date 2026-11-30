// Autocomplete dos scripts do HTTP (API pm, variáveis, campos do JSON da resposta):
// node tests/scriptcomplete.test.mjs
import assert from "node:assert/strict";
const { scriptCompletions, chainBefore } = await import(new URL("../src/js/utils/scriptComplete.js", import.meta.url).href);

const at = (text, ctx) => scriptCompletions(text, text.length, ctx);
const labels = (r) => (r ? r.items.map((i) => i.label) : null);

assert.deepEqual(chainBefore("pm.response.json().data", 23).map((s) => `${s.name}${s.call ? "()" : ""}`), ["pm", "response", "json()", "data"]);
assert.deepEqual(chainBefore("x = pm.expect(a.b(1)).to", 24).map((s) => s.name), ["pm", "expect", "to"]);

assert.ok(labels(at("pm.")).includes("environment"));
assert.ok(labels(at("pm.")).includes("sendRequest"));
assert.ok(labels(at("pm.response.to.have.")).includes("status"));
assert.ok(labels(at("pm.response.to.be.")).includes("success"));
assert.ok(labels(at("pm.expect(1).to.be.")).includes("above"));
assert.ok(labels(at("pm.expect(1).to.not.")).includes("equal"));
assert.ok(labels(at("pm.environment.")).includes("name"));
assert.ok(labels(at("pm.test.")).includes("skip"));
assert.equal(at("pm.environment.get().x."), null);
assert.equal(at("pm.nada."), null);
const pmItem = at("p").items.find((i) => i.label === "pm");
assert.equal(pmItem.insert, "pm");
assert.equal(at("pm.test").items.find((i) => i.label === "test").insert.startsWith('test("'), true);

// nomes de variáveis
const v = at('pm.environment.get("to', { vars: ["token", "baseUrl"] });
assert.equal(v.word, "to");
assert.deepEqual(labels(v), ["token", "baseUrl"]);
assert.ok(at("pm.globals.set('", { vars: ["a"] }).items.length === 1);
// dentro de outra string / comentário: nada
assert.equal(at('const s = "pm.'), null);
assert.equal(at("// pm."), null);

// JSON da resposta
const json = { data: [{ id: 1, name: "x" }], "total-count": 3 };
assert.deepEqual(labels(at("pm.response.json().", { json })), ["data", "total-count"]);
assert.equal(at("pm.response.json().", { json }).items[1].insert, '["total-count"]');
assert.deepEqual(labels(at("pm.response.json().data[0].", { json })), ["id", "name"]);
assert.deepEqual(labels(at("const body = pm.response.json();\nbody.da", { json })), ["data", "total-count"]);
assert.deepEqual(labels(at("const d = pm.response.json().data;\nd[0].", { json })), ["id", "name"]);
assert.ok(labels(at("const body = pm.response.json();\nbo", { json })).includes("body"));

console.log("scriptcomplete: ok");
