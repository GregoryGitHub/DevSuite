// Atalhos do VS Code no editor de código (mover/duplicar/excluir linhas, comentar, vários cursores):
// node tests/editops.test.mjs
import assert from "node:assert/strict";
const o = await import(new URL("../src/js/utils/editOps.js", import.meta.url).href);

const run = (text, edit) => text.slice(0, edit.from) + edit.insert + text.slice(edit.to);

// --- mover linhas
{
  const t = "a\nbb\nccc";
  const down = o.moveLines(t, 0, 0, 1);
  assert.equal(run(t, down), "bb\na\nccc");
  assert.deepEqual(down.sels, [{ a: 3, h: 3 }]);
  const up = o.moveLines(t, 6, 6, -1); // cursor em "ccc"
  assert.equal(run(t, up), "a\nccc\nbb");
  assert.deepEqual(up.sels, [{ a: 3, h: 3 }]);
  assert.equal(o.moveLines(t, 0, 0, -1), null);
  assert.equal(o.moveLines(t, 6, 6, 1), null);
  // bloco selecionado (terminando no início da linha seguinte não leva essa linha)
  const blk = o.moveLines(t, 0, 5, 1);
  assert.equal(run(t, blk), "ccc\na\nbb");
}

// --- duplicar / excluir
{
  const t = "x\ny";
  const cd = o.copyLines(t, 0, 0, 1);
  assert.equal(run(t, cd), "x\nx\ny");
  assert.deepEqual(cd.sels, [{ a: 2, h: 2 }]);
  const cu = o.copyLines(t, 0, 0, -1);
  assert.equal(run(t, cu), "x\nx\ny");
  assert.deepEqual(cu.sels, [{ a: 0, h: 0 }]);
  assert.equal(run(t, o.deleteLines(t, 0, 0)), "y");
  assert.equal(run(t, o.deleteLines(t, 2, 2)), "x");
  assert.equal(run("só", o.deleteLines("só", 1, 1)), "");
}

// --- comentar
{
  const t = "  select 1\n  from t";
  const c = o.toggleComment(t, 0, t.length, "--");
  assert.equal(run(t, c), "  -- select 1\n  -- from t");
  const back = run(t, c);
  assert.equal(run(back, o.toggleComment(back, 0, back.length, "--")), t);
  const one = o.toggleComment("a\nb", 0, 0, "//");
  assert.equal(run("a\nb", one), "// a\nb");
  assert.deepEqual(one.sels, [{ a: 0, h: 0 }]);
  assert.deepEqual(o.toggleComment("ab", 1, 1, "//").sels, [{ a: 4, h: 4 }]);
  assert.equal(o.lineCommentFor("sql"), "--");
  assert.equal(o.lineCommentFor("javascript"), "//");
  assert.equal(o.lineCommentFor("xml"), null);
}

// --- recuo
{
  const t = "a\nb";
  const i = o.indentLines(t, 0, 3, "  ");
  assert.equal(run(t, i), "  a\n  b");
  const back = run(t, i);
  assert.equal(run(back, o.indentLines(back, 0, back.length, "  ", true)), t);
}

// --- ocorrências
{
  const t = "foo bar foo baz foo";
  assert.deepEqual(o.wordAt(t, 1), [0, 3]);
  assert.deepEqual(o.nextOccurrence(t, "foo", 3, [{ a: 0, h: 3 }]), [8, 11]);
  assert.deepEqual(o.nextOccurrence(t, "foo", 19, [{ a: 8, h: 11 }, { a: 16, h: 19 }]), [0, 3]);
  assert.equal(o.nextOccurrence(t, "foo", 19, [{ a: 0, h: 3 }, { a: 8, h: 11 }, { a: 16, h: 19 }]), null);
  assert.equal(o.allOccurrences(t, "foo").length, 3);
}

// --- vários cursores
{
  const t = "ab\ncd\nef";
  const sels = [{ a: 2, h: 2 }, { a: 5, h: 5 }, { a: 8, h: 8 }];
  const typed = o.editMulti(t, sels, (s) => ({ start: o.selStart(s), end: o.selEnd(s), text: "!" }));
  assert.equal(run(t, typed), "ab!\ncd!\nef!");
  assert.deepEqual(typed.sels, [{ a: 3, h: 3 }, { a: 7, h: 7 }, { a: 11, h: 11 }]);
  // Backspace em cursores vizinhos não apaga duas vezes o mesmo caractere
  const bs = o.editMulti("abc", [{ a: 1, h: 1 }, { a: 2, h: 2 }], (s) => ({ start: s.h - 1, end: s.h, text: "" }));
  assert.equal(run("abc", bs), "c");
  assert.deepEqual(bs.sels, [{ a: 0, h: 0 }]);
  // seleções substituídas
  const rep = o.editMulti("x=1 x=2", [{ a: 0, h: 1 }, { a: 4, h: 5 }], (s) => ({ start: o.selStart(s), end: o.selEnd(s), text: "yy" }));
  assert.equal(run("x=1 x=2", rep), "yy=1 yy=2");
  // juntar cursores iguais
  assert.equal(o.mergeSels([{ a: 2, h: 2 }, { a: 2, h: 2 }]).length, 1);
  assert.equal(o.mergeSels([{ a: 0, h: 3 }, { a: 2, h: 5 }]).length, 1);
}

// --- navegação
{
  const t = "abc\nde\nfghij";
  assert.deepEqual(o.moveSel(t, { a: 2, h: 2 }, "ArrowDown"), { a: 6, h: 6 }); // coluna limitada ao fim da linha
  assert.deepEqual(o.moveSel(t, { a: 5, h: 5 }, "ArrowUp"), { a: 1, h: 1 });
  assert.deepEqual(o.moveSel(t, { a: 1, h: 1 }, "End", { shift: true }), { a: 1, h: 3 });
  assert.deepEqual(o.moveSel("  ab", { a: 4, h: 4 }, "Home"), { a: 2, h: 2 });
  assert.deepEqual(o.moveSel("  ab", { a: 2, h: 2 }, "Home"), { a: 0, h: 0 });
  assert.deepEqual(o.moveSel("foo bar", { a: 0, h: 0 }, "ArrowRight", { word: true }), { a: 3, h: 3 });
  assert.deepEqual(o.moveSel("foo bar", { a: 7, h: 7 }, "ArrowLeft", { word: true }), { a: 4, h: 4 });
  assert.equal(o.cursorBeside(t, 2, 1), 6);
  assert.equal(o.cursorBeside(t, 2, -1), null);
  assert.equal(o.cursorBeside(t, 9, -1), 6);
}

console.log("editops: ok");
