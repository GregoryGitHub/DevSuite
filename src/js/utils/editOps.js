// Operações de edição estilo VS Code sobre texto puro (sem DOM), usadas pelo codeEditor:
// mover/copiar/excluir linhas, comentar, recuar, Ctrl+D e edição com vários cursores.
//
// Seleção = { a, h } (âncora e cabeça; a === h = só o cursor).
// Uma edição = { from, to, insert, sels }: troca text[from..to) por `insert` (um único
// insertText, então vira um passo só no desfazer) e deixa as seleções em `sels`.

export const selStart = (s) => Math.min(s.a, s.h);
export const selEnd = (s) => Math.max(s.a, s.h);
const lineStartAt = (text, pos) => text.lastIndexOf("\n", pos - 1) + 1;
function lineEndAt(text, pos) {
  const i = text.indexOf("\n", pos);
  return i === -1 ? text.length : i;
}

/** Linhas inteiras cobertas por [s, e): { ls, le } (le = fim da última linha, sem o \n). */
export function lineBlock(text, s, e) {
  // Seleção que termina no início de uma linha não inclui essa linha (como o VS Code).
  const end = e > s && text[e - 1] === "\n" ? e - 1 : e;
  return { ls: lineStartAt(text, s), le: lineEndAt(text, end) };
}

/** Alt+↑/↓: move as linhas da seleção uma linha para cima (-1) ou para baixo (1). */
export function moveLines(text, s, e, dir) {
  const { ls, le } = lineBlock(text, s, e);
  const block = text.slice(ls, le);
  if (dir > 0) {
    if (le >= text.length) return null;
    const ne = lineEndAt(text, le + 1);
    const next = text.slice(le + 1, ne);
    const d = next.length + 1;
    return { from: ls, to: ne, insert: `${next}\n${block}`, sels: [{ a: s + d, h: e + d }] };
  }
  if (ls === 0) return null;
  const ps = lineStartAt(text, ls - 1);
  const prev = text.slice(ps, ls - 1);
  const d = prev.length + 1;
  return { from: ps, to: le, insert: `${block}\n${prev}`, sels: [{ a: s - d, h: e - d }] };
}

/** Shift+Alt+↑/↓: duplica as linhas da seleção; a seleção vai para a cópia de baixo (↓) ou fica na de cima (↑). */
export function copyLines(text, s, e, dir) {
  const { ls, le } = lineBlock(text, s, e);
  const block = text.slice(ls, le);
  const d = dir > 0 ? block.length + 1 : 0;
  return { from: le, to: le, insert: `\n${block}`, sels: [{ a: s + d, h: e + d }] };
}

/** Ctrl+Shift+K: exclui as linhas da seleção. */
export function deleteLines(text, s, e) {
  const { ls, le } = lineBlock(text, s, e);
  if (le < text.length) return { from: ls, to: le + 1, insert: "", sels: [{ a: ls, h: ls }] };
  const from = ls > 0 ? ls - 1 : 0;
  const caret = lineStartAt(text, from);
  return { from, to: le, insert: "", sels: [{ a: caret, h: caret }] };
}

/** Ctrl+/: comenta ou descomenta as linhas (todas comentadas = descomenta). */
export function toggleComment(text, s, e, token) {
  const { ls, le } = lineBlock(text, s, e);
  const lines = text.slice(ls, le).split("\n");
  const filled = lines.filter((l) => l.trim());
  if (!filled.length) return null;
  const uncomment = filled.every((l) => l.trimStart().startsWith(token));
  const minIndent = Math.min(...filled.map((l) => /^[ \t]*/.exec(l)[0].length));
  let shiftS = 0;
  let shiftE = 0;
  let pos = ls;
  const out = lines.map((l) => {
    let res = l;
    let at = 0;
    let delta = 0;
    if (uncomment) {
      const i = l.indexOf(token);
      if (l.trim() && i !== -1) {
        const n = token.length + (l[i + token.length] === " " ? 1 : 0);
        res = l.slice(0, i) + l.slice(i + n);
        at = i;
        delta = -n;
      }
    } else if (l.trim()) {
      res = `${l.slice(0, minIndent)}${token} ${l.slice(minIndent)}`;
      at = minIndent;
      delta = token.length + 1;
    }
    if (delta) {
      const p = pos + at;
      if (s > p) shiftS += delta < 0 ? -Math.min(-delta, s - p) : delta;
      if (e > p || (e === p && s !== e)) shiftE += delta < 0 ? -Math.min(-delta, e - p) : delta;
    }
    pos += l.length + 1;
    return res;
  });
  const ns = s + shiftS;
  const ne = s === e ? ns : e + shiftE;
  return { from: ls, to: le, insert: out.join("\n"), sels: [{ a: ns, h: ne }] };
}

/** Ctrl+] / Ctrl+[: recua ou desrecua as linhas da seleção. */
export function indentLines(text, s, e, unit, out = false) {
  const { ls, le } = lineBlock(text, s, e);
  const lines = text.slice(ls, le).split("\n");
  let shiftS = 0;
  let shiftE = 0;
  let pos = ls;
  const res = lines.map((l, i) => {
    let delta = 0;
    let r = l;
    if (out) {
      const m = /^( {1,4}|\t)/.exec(l);
      if (m) {
        const n = Math.min(m[0].length, unit.length || 1);
        r = l.slice(n);
        delta = -n;
      }
    } else if (l || lines.length === 1) {
      r = unit + l;
      delta = unit.length;
    }
    if (delta) {
      if (s > pos || (i === 0 && delta > 0)) shiftS += delta < 0 ? -Math.min(-delta, s - pos) : delta;
      if (e > pos || (i === 0 && delta > 0)) shiftE += delta < 0 ? -Math.min(-delta, e - pos) : delta;
    }
    pos += l.length + 1;
    return r;
  });
  return { from: ls, to: le, insert: res.join("\n"), sels: [{ a: s + shiftS, h: e + shiftE }] };
}

const WORD = /[\p{L}\p{N}_$@#]/u;

/** Palavra sob o cursor: [início, fim] (vazio se não houver). */
export function wordAt(text, pos) {
  let s = pos;
  let e = pos;
  while (s > 0 && WORD.test(text[s - 1])) s--;
  while (e < text.length && WORD.test(text[e])) e++;
  return [s, e];
}

/** Próxima ocorrência de `needle` depois de `from` (volta ao início), ignorando as já selecionadas. */
export function nextOccurrence(text, needle, from, taken = []) {
  if (!needle) return null;
  const used = (i) => taken.some((t) => selStart(t) === i && selEnd(t) === i + needle.length);
  for (const [a, b] of [
    [from, text.length],
    [0, from],
  ]) {
    let i = text.indexOf(needle, a);
    while (i !== -1 && i < b) {
      if (!used(i)) return [i, i + needle.length];
      i = text.indexOf(needle, i + 1);
    }
  }
  return null;
}

/** Todas as ocorrências de `needle`. */
export function allOccurrences(text, needle) {
  const out = [];
  if (!needle) return out;
  for (let i = text.indexOf(needle); i !== -1; i = text.indexOf(needle, i + needle.length)) out.push([i, i + needle.length]);
  return out;
}

/** Ordena e junta seleções que se encostam/sobrepõem (cursores repetidos somem). */
export function mergeSels(sels) {
  const list = sels.map((s) => ({ ...s })).sort((x, y) => selStart(x) - selStart(y));
  const out = [];
  for (const s of list) {
    const last = out[out.length - 1];
    // Sobrepostas, ou encostadas quando uma delas é só um cursor.
    if (last && (selStart(s) < selEnd(last) || (selStart(s) === selEnd(last) && (s.a === s.h || last.a === last.h)))) {
      const st = Math.min(selStart(last), selStart(s));
      const en = Math.max(selEnd(last), selEnd(s));
      const fwd = last.h >= last.a;
      Object.assign(last, fwd ? { a: st, h: en } : { a: en, h: st });
    } else out.push(s);
  }
  return out;
}

/**
 * Edita em todos os cursores. `fn(sel)` devolve { start, end, text, caret? } (caret = posição
 * do cursor dentro de `text`; padrão = fim) ou null para deixar a seleção como está.
 */
export function editMulti(text, sels, fn) {
  const ordered = mergeSels(sels);
  const parts = ordered.map((s) => ({ s, r: fn(s) }));
  let from = Infinity;
  let to = -Infinity;
  for (const { s, r } of parts) {
    from = Math.min(from, r ? r.start : selStart(s));
    to = Math.max(to, r ? r.end : selEnd(s));
  }
  // Trechos não podem se sobrepor depois de expandidos (ex.: Backspace em cursores vizinhos).
  let cut = from;
  for (const p of parts) {
    if (!p.r) continue;
    p.r = { ...p.r, start: Math.max(p.r.start, cut) };
    if (p.r.end < p.r.start) p.r.end = p.r.start;
    cut = p.r.end;
  }
  let insert = "";
  let pos = from;
  let shift = 0;
  const out = [];
  for (const { s, r } of parts) {
    if (!r) {
      out.push({ a: s.a + shift, h: s.h + shift });
      continue;
    }
    insert += text.slice(pos, r.start) + r.text;
    pos = r.end;
    const caret = r.start + shift + (r.caret ?? r.text.length);
    out.push({ a: caret, h: caret });
    shift += r.text.length - (r.end - r.start);
  }
  insert += text.slice(pos, to);
  return { from, to, insert, sels: mergeSels(out) };
}

/** Move (ou estende, com shift) uma seleção pela tecla de navegação. */
export function moveSel(text, sel, key, { shift = false, word = false } = {}) {
  const { a, h } = sel;
  const collapsedTo = (p) => (shift ? { a, h: p } : { a: p, h: p });
  if (!shift && a !== h && (key === "ArrowLeft" || key === "ArrowRight")) {
    const p = key === "ArrowLeft" ? selStart(sel) : selEnd(sel);
    return { a: p, h: p };
  }
  switch (key) {
    case "ArrowLeft": {
      if (h === 0) return collapsedTo(0);
      if (!word) return collapsedTo(h - 1);
      let p = h;
      while (p > 0 && /\s/.test(text[p - 1])) p--;
      if (p > 0 && WORD.test(text[p - 1])) p = wordAt(text, p)[0];
      else if (p > 0) p--;
      return collapsedTo(p);
    }
    case "ArrowRight": {
      if (h >= text.length) return collapsedTo(text.length);
      if (!word) return collapsedTo(h + 1);
      let p = h;
      while (p < text.length && /\s/.test(text[p])) p++;
      if (p < text.length && WORD.test(text[p])) p = wordAt(text, p)[1];
      else if (p < text.length) p++;
      return collapsedTo(p);
    }
    case "ArrowUp":
    case "ArrowDown": {
      const ls = lineStartAt(text, h);
      const col = h - ls;
      if (key === "ArrowUp") {
        if (ls === 0) return collapsedTo(0);
        const ps = lineStartAt(text, ls - 1);
        return collapsedTo(Math.min(ps + col, ls - 1));
      }
      const le = lineEndAt(text, h);
      if (le >= text.length) return collapsedTo(text.length);
      return collapsedTo(Math.min(le + 1 + col, lineEndAt(text, le + 1)));
    }
    case "Home": {
      const ls = lineStartAt(text, h);
      const first = ls + /^[ \t]*/.exec(text.slice(ls, lineEndAt(text, h)))[0].length;
      return collapsedTo(h === first ? ls : first);
    }
    case "End":
      return collapsedTo(lineEndAt(text, h));
    default:
      return sel;
  }
}

/** Ctrl+Alt+↑/↓: posição do novo cursor na linha de cima/baixo, mantendo a coluna. */
export function cursorBeside(text, pos, dir) {
  const ls = lineStartAt(text, pos);
  const col = pos - ls;
  if (dir < 0) {
    if (ls === 0) return null;
    const ps = lineStartAt(text, ls - 1);
    return Math.min(ps + col, ls - 1);
  }
  const le = lineEndAt(text, pos);
  if (le >= text.length) return null;
  return Math.min(le + 1 + col, lineEndAt(text, le + 1));
}

/** Comentário de linha por linguagem do editor (null = sem atalho). */
export function lineCommentFor(lang) {
  if (["sql"].includes(lang)) return "--";
  if (["python", "bash", "powershell", "yaml"].includes(lang)) return "#";
  if (["javascript", "typescript", "json", "graphql", "csharp", "java", "go", "rust", "cpp", "css"].includes(lang)) return lang === "graphql" ? "#" : "//";
  return null;
}
