// Abas horizontais do HTTP (pré-visualização, fixar, reordenar, fechar): node tests/tabs.test.mjs
import assert from "node:assert/strict";
const t = await import(new URL("../src/js/utils/tabsModel.js", import.meta.url).href);

const ids = (tabs) => tabs.map((x) => `${x.pinned ? "*" : ""}${x.id}${x.preview ? "?" : ""}`).join(" ");

let tabs = [];
tabs = t.openTab(tabs, 1, { preview: true });
assert.equal(ids(tabs), "1?");
tabs = t.openTab(tabs, 2, { preview: true, activeId: 1 }); // troca a prévia
assert.equal(ids(tabs), "2?");
tabs = t.keepTab(tabs, 2);
tabs = t.openTab(tabs, 3, { preview: true, activeId: 2 });
assert.equal(ids(tabs), "2 3?");
tabs = t.openTab(tabs, 3); // duplo clique: permanente
assert.equal(ids(tabs), "2 3");
tabs = t.openTab(tabs, 4, { activeId: 2 }); // nova aba entra ao lado da ativa
assert.equal(ids(tabs), "2 4 3");

// fixar / desafixar
tabs = t.setPinned(tabs, 3, true);
assert.equal(ids(tabs), "*3 2 4");
tabs = t.setPinned(tabs, 4, true);
assert.equal(ids(tabs), "*3 *4 2");
// reordenar fixadas
tabs = t.moveTab(tabs, 4, 3);
assert.equal(ids(tabs), "*4 *3 2");
// fixada solta entre as outras: fica no fim das fixadas
tabs = t.moveTab(tabs, 4, 2);
assert.equal(ids(tabs), "*3 *4 2");
// outra solta sobre fixada: vai para o início das outras
tabs = t.openTab(tabs, 5);
tabs = t.moveTab(tabs, 5, 3);
assert.equal(ids(tabs), "*3 *4 5 2");
tabs = t.moveTab(tabs, 5, null);
assert.equal(ids(tabs), "*3 *4 2 5");
tabs = t.setPinned(tabs, 4, false);
assert.equal(ids(tabs), "*3 4 2 5");

// fechar
assert.deepEqual(t.idsToClose(tabs, 2, "others"), [4, 5]);
assert.deepEqual(t.idsToClose(tabs, 4, "right"), [2, 5]);
assert.deepEqual(t.idsToClose(tabs, 4, "all"), [4, 2, 5]);
let r = t.closeTabs(tabs, [2], 2);
assert.equal(ids(r.tabs), "*3 4 5");
assert.equal(r.next, 5);
r = t.closeTabs(tabs, [5], 5);
assert.equal(r.next, 2);
r = t.closeTabs(tabs, [4, 2, 5], 2);
assert.equal(r.next, 3);
r = t.closeTabs(tabs, [4], 3);
assert.equal(r.next, 3);

// normalizar / podar
assert.equal(ids(t.normalizeTabs([{ id: 1 }, { id: 2, pinned: true }, { id: 1 }, { id: 3, preview: true }, { id: 4, preview: true }])), "*2 1 3? 4");
assert.equal(ids(t.pruneTabs(tabs, (id) => id !== 4)), "*3 2 5");

console.log("tabs: ok");
