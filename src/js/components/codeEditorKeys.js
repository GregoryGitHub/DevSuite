import {
  selStart,
  selEnd,
  moveLines,
  copyLines,
  deleteLines,
  toggleComment,
  indentLines,
  wordAt,
  nextOccurrence,
  allOccurrences,
  mergeSels,
  editMulti,
  moveSel,
  cursorBeside,
  lineCommentFor,
} from "../utils/editOps.js";

// Atalhos do VS Code no codeEditor (textarea): vários cursores e operações de linha.
//
//  Ctrl+D               seleciona a palavra / adiciona a próxima ocorrência
//  Ctrl+Shift+L, Ctrl+F2 seleciona todas as ocorrências (Ctrl+Shift+L pode ser reservado pelo dono)
//  Ctrl+Alt+↑/↓         adiciona um cursor acima/abaixo
//  Alt+clique           adiciona/remove um cursor
//  Alt+↑/↓              move a linha (ou o bloco selecionado)
//  Shift+Alt+↑/↓        duplica a linha (ou o bloco) para cima/baixo
//  Ctrl+Shift+K         exclui a linha
//  Ctrl+/               comenta/descomenta
//  Ctrl+] / Ctrl+[      recua/desrecua
//  Ctrl+C / Ctrl+X      sem seleção copiam/recortam a linha inteira
//  Esc                  volta a um cursor só
//
// O textarea só tem uma seleção: ela é o cursor principal e os outros ficam em `extras`,
// desenhados numa camada por baixo do texto. Com cursores extras, digitação, Backspace/Delete,
// Enter, Tab, setas, colar e recortar são aplicados aqui em todos eles, numa edição só
// (um passo no desfazer).

/**
 * ce: { input, code (div .ce-code), lineHeight, padY, position(pos), lang(), indentUnit(), insert(text), skipKey(e), reserved(e), readOnly }
 */
export function attachEditorKeys(ce) {
  const { input } = ce;
  let extras = [];
  let applying = false;
  let comp = null; // composição (tecla morta/IME) em andamento com vários cursores

  const layer = document.createElement("div");
  layer.className = "ce-multi";
  layer.setAttribute("aria-hidden", "true");
  const measure = document.createElement("span");
  measure.className = "ce-measure";
  measure.textContent = "0".repeat(64);
  ce.code.prepend(layer);
  ce.code.append(measure);

  // ---------- Seleções ----------

  function nativeSel() {
    const { selectionStart: s, selectionEnd: e, selectionDirection: d } = input;
    return d === "backward" ? { a: e, h: s } : { a: s, h: e };
  }
  const allSels = () => [nativeSel(), ...extras];

  function setNative(sel) {
    input.setSelectionRange(selStart(sel), selEnd(sel), sel.h < sel.a ? "backward" : "forward");
  }

  /** Aplica as seleções; `primary` (um dos itens) vira a seleção do textarea. */
  function setSels(list, primary = null) {
    const merged = mergeSels(list);
    let pi = merged.length - 1;
    if (primary) {
      const i = merged.findIndex((s) => selStart(s) <= selStart(primary) && selEnd(s) >= selEnd(primary));
      if (i !== -1) pi = i;
    }
    const p = merged[pi];
    extras = merged.filter((_, i) => i !== pi);
    setNative(p);
    reveal(p.h);
    draw();
  }

  function clear() {
    if (!extras.length) return;
    extras = [];
    draw();
  }

  /** Índice (na lista ordenada) da seleção principal, para mantê-la depois de uma edição. */
  function primaryIndex(list) {
    const n = nativeSel();
    return mergeSels(list).findIndex((s) => selStart(s) === selStart(n) && selEnd(s) === selEnd(n));
  }

  function apply(edit, primaryIdx = null) {
    if (!edit) return;
    if (edit.insert !== input.value.slice(edit.from, edit.to)) {
      applying = true;
      try {
        input.setSelectionRange(edit.from, edit.to);
        ce.insert(edit.insert);
      } finally {
        applying = false;
      }
    }
    const sels = edit.sels;
    setSels(sels, primaryIdx != null && sels[primaryIdx] ? sels[primaryIdx] : sels[sels.length - 1]);
  }

  /** Edita em todos os cursores (mantém o principal). */
  function editAll(fn) {
    const list = allSels();
    const pi = primaryIndex(list);
    const edit = editMulti(input.value, list, fn);
    apply(edit, edit.sels.length === mergeSels(list).length ? pi : null);
  }

  // ---------- Desenho dos cursores extras ----------

  let charW = 0;
  function cw() {
    if (!charW) charW = measure.getBoundingClientRect().width / 64 || 7.2;
    return charW;
  }

  /** Coluna visual (tabs de 2) da posição `pos` na linha que começa em `ls`. */
  function visualCol(text, ls, pos) {
    let col = 0;
    for (let i = ls; i < pos; i++) col = text[i] === "\t" ? col + 2 - (col % 2) : col + 1;
    return col;
  }

  function draw() {
    if (!extras.length) {
      if (layer.firstChild) layer.textContent = "";
      layer.hidden = true;
      return;
    }
    layer.hidden = false;
    const text = input.value;
    const padX = parseFloat(getComputedStyle(input).paddingLeft) || 12;
    const top0 = ce.padY - input.scrollTop;
    const left0 = padX - input.scrollLeft;
    const viewH = input.clientHeight;
    const lh = ce.lineHeight;
    const w = cw();
    const frag = document.createDocumentFragment();
    const lineOf = (pos) => ce.position(pos).line - 1;
    const lineStart = (pos) => text.lastIndexOf("\n", pos - 1) + 1;
    const visible = (line) => top0 + line * lh + lh >= 0 && top0 + line * lh <= viewH;
    for (const s of extras) {
      const st = selStart(s);
      const en = selEnd(s);
      if (st !== en) {
        let pos = st;
        let line = lineOf(st);
        while (pos <= en) {
          const ls = lineStart(pos);
          let le = text.indexOf("\n", pos);
          if (le === -1) le = text.length;
          const to = Math.min(le, en);
          if (visible(line)) {
            const x1 = visualCol(text, ls, pos);
            const x2 = visualCol(text, ls, to) + (to < en ? 0.5 : 0);
            const r = document.createElement("div");
            r.className = "ce-msel";
            r.style.cssText = `top:${top0 + line * lh}px;left:${left0 + x1 * w}px;width:${Math.max(2, (x2 - x1) * w)}px;height:${lh}px`;
            frag.append(r);
          }
          if (le >= en) break;
          pos = le + 1;
          line++;
        }
      }
      const hl = lineOf(s.h);
      if (visible(hl)) {
        const c = document.createElement("div");
        c.className = "ce-mcaret";
        c.style.cssText = `top:${top0 + hl * lh}px;left:${left0 + visualCol(text, lineStart(s.h), s.h) * w}px;height:${lh}px`;
        frag.append(c);
      }
    }
    layer.textContent = "";
    layer.append(frag);
  }

  /** Rola para mostrar a posição (setSelectionRange nem sempre rola o textarea). */
  function reveal(pos) {
    const { line, col } = ce.position(pos);
    const y = ce.padY + (line - 1) * ce.lineHeight;
    if (y < input.scrollTop) input.scrollTop = Math.max(0, y - ce.lineHeight);
    else if (y + ce.lineHeight * 2 > input.scrollTop + input.clientHeight) input.scrollTop = y + ce.lineHeight * 2 - input.clientHeight;
    const x = col * cw();
    if (x < input.scrollLeft) input.scrollLeft = Math.max(0, x - 40);
    else if (x + 40 > input.scrollLeft + input.clientWidth) input.scrollLeft = x + 40 - input.clientWidth;
  }

  // ---------- Atalhos ----------

  function selectNextOccurrence() {
    const text = input.value;
    const n = nativeSel();
    if (n.a === n.h && !extras.length) {
      const [s, e] = wordAt(text, n.h);
      if (s === e) return;
      return setSels([{ a: s, h: e }]);
    }
    const list = allSels();
    const needle = text.slice(selStart(n), selEnd(n));
    if (!needle) return;
    const from = Math.max(...list.map(selEnd));
    const hit = nextOccurrence(text, needle, from, list);
    if (!hit) return;
    const added = { a: hit[0], h: hit[1] };
    setSels([...list, added], added);
  }

  function selectAllOccurrences() {
    const text = input.value;
    let n = nativeSel();
    if (n.a === n.h) {
      const [s, e] = wordAt(text, n.h);
      if (s === e) return;
      n = { a: s, h: e };
    }
    const hits = allOccurrences(text, text.slice(selStart(n), selEnd(n)));
    if (hits.length) setSels(hits.map(([a, h]) => ({ a, h })), n);
  }

  function addCursor(dir) {
    const list = allSels();
    const edge = list.reduce((best, s) => (dir > 0 ? (s.h > best.h ? s : best) : s.h < best.h ? s : best));
    const p = cursorBeside(input.value, edge.h, dir);
    if (p == null) return;
    const added = { a: p, h: p };
    setSels([...list, added], added);
  }

  /** Operação de linha sobre a seleção principal (os cursores extras são descartados). */
  function lineOp(fn) {
    clear();
    const { selectionStart: s, selectionEnd: e } = input;
    apply(fn(input.value, s, e));
  }

  function isMod(e) {
    return e.ctrlKey || e.metaKey;
  }

  /** Atalhos que valem com um ou vários cursores. Devolve true se tratou a tecla. */
  function shortcut(e) {
    const k = e.key;
    const lower = k.length === 1 ? k.toLowerCase() : k;
    const mod = isMod(e);
    if (mod && !e.altKey && !e.shiftKey && lower === "d") return selectNextOccurrence(), true;
    if (mod && !e.altKey && ((e.shiftKey && lower === "l" && !ce.reserved?.(e)) || (!e.shiftKey && k === "F2"))) return selectAllOccurrences(), true;
    if (mod && e.altKey && !e.shiftKey && (k === "ArrowUp" || k === "ArrowDown")) return addCursor(k === "ArrowUp" ? -1 : 1), true;
    if (ce.readOnly) return false;
    if (!mod && e.altKey && (k === "ArrowUp" || k === "ArrowDown")) {
      const dir = k === "ArrowUp" ? -1 : 1;
      lineOp((t, s, en) => (e.shiftKey ? copyLines(t, s, en, dir) : moveLines(t, s, en, dir)));
      return true;
    }
    if (mod && e.shiftKey && !e.altKey && lower === "k") return lineOp(deleteLines), true;
    if (mod && !e.altKey && (k === "/" || e.code === "NumpadDivide" || e.code === "IntlRo" || (e.code === "Slash" && !e.shiftKey))) {
      const token = lineCommentFor(ce.lang());
      if (!token) return false;
      lineOp((t, s, en) => toggleComment(t, s, en, token));
      return true;
    }
    if (mod && !e.altKey && !e.shiftKey && (k === "]" || k === "[")) {
      lineOp((t, s, en) => indentLines(t, s, en, ce.indentUnit(), k === "["));
      return true;
    }
    return false;
  }

  /** Teclas com vários cursores. */
  function multiKey(e) {
    const k = e.key;
    const mod = isMod(e);
    if (k === "Escape") return clear(), true;
    if (["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End"].includes(k) && !e.altKey) {
      if (mod && (k === "Home" || k === "End" || k === "ArrowUp" || k === "ArrowDown")) return clear(), false;
      const text = input.value;
      const list = allSels();
      const n = nativeSel();
      const moved = list.map((s) => moveSel(text, s, k, { shift: e.shiftKey, word: mod }));
      setSels(moved, moved[0] ?? n);
      return true;
    }
    if (ce.readOnly) return false;
    if ((k === "Backspace" || k === "Delete") && !e.altKey) {
      const text = input.value;
      editAll((s) => {
        if (s.a !== s.h) return { start: selStart(s), end: selEnd(s), text: "" };
        if (k === "Backspace") {
          const to = mod ? moveSel(text, s, "ArrowLeft", { word: true }).h : s.h - 1;
          return s.h > 0 ? { start: to, end: s.h, text: "" } : null;
        }
        const to = mod ? moveSel(text, s, "ArrowRight", { word: true }).h : s.h + 1;
        return s.h < text.length ? { start: s.h, end: to, text: "" } : null;
      });
      return true;
    }
    if (k === "Enter" && !mod && !e.altKey) {
      const text = input.value;
      editAll((s) => {
        const ls = text.lastIndexOf("\n", selStart(s) - 1) + 1;
        const indent = /^[ \t]*/.exec(text.slice(ls, selStart(s)))[0];
        return { start: selStart(s), end: selEnd(s), text: `\n${indent}` };
      });
      return true;
    }
    if (k === "Tab" && !mod && !e.altKey) {
      if (!e.shiftKey) {
        const unit = ce.indentUnit();
        editAll((s) => ({ start: selStart(s), end: selEnd(s), text: unit }));
      }
      return true;
    }
    if (mod && !e.altKey && ["a", "z", "y"].includes(k.toLowerCase())) {
      clear();
      return false;
    }
    if (k === "PageUp" || k === "PageDown") clear();
    return false;
  }

  function onKeydown(e) {
    if (e.isComposing || ce.skipKey?.(e)) return;
    if (shortcut(e) || (extras.length && multiKey(e))) {
      e.preventDefault();
      e.stopImmediatePropagation();
    }
  }

  // ---------- Digitação, colar, copiar ----------

  function onBeforeInput(e) {
    if (!extras.length || applying || comp) return;
    if ((e.inputType === "insertText" || e.inputType === "insertReplacementText") && e.data != null && !ce.readOnly) {
      e.preventDefault();
      const data = e.data;
      editAll((s) => ({ start: selStart(s), end: selEnd(s), text: data }));
    } else if (e.inputType !== "insertCompositionText") clear();
  }

  function onInput() {
    // Edição que não passou por aqui (autocomplete, arrastar texto...): os extras perderiam a posição.
    if (!applying && !comp && extras.length) clear();
    else draw();
  }

  function onCompositionStart() {
    if (!extras.length) return;
    const n = nativeSel();
    comp = { extras: extras.map((s) => ({ ...s })), start: selStart(n), end: selEnd(n), len: input.value.length };
  }

  /** Tecla morta/IME: o texto composto entra no cursor principal pelo navegador; aqui vai para os extras. */
  function onCompositionEnd(e) {
    const c = comp;
    comp = null;
    if (!c) return;
    const data = e.data || "";
    if (!data) return draw();
    const delta = input.value.length - c.len;
    const caret = input.selectionEnd;
    const shifted = c.extras.map((s) => (selStart(s) >= c.end ? { a: s.a + delta, h: s.h + delta } : s));
    const text = input.value;
    const edit = editMulti(text, shifted, (s) => ({ start: selStart(s), end: selEnd(s), text: data }));
    let before = 0;
    for (const s of shifted) if (selEnd(s) <= c.start) before += data.length - (selEnd(s) - selStart(s));
    const primary = { a: caret + before, h: caret + before };
    applying = true;
    try {
      if (edit.insert !== text.slice(edit.from, edit.to)) {
        input.setSelectionRange(edit.from, edit.to);
        ce.insert(edit.insert);
      }
    } finally {
      applying = false;
    }
    setSels([...edit.sels, primary], primary);
  }

  function selectedText() {
    const text = input.value;
    return mergeSels(allSels())
      .map((s) => text.slice(selStart(s), selEnd(s)))
      .join("\n");
  }

  function onCopy(e, cut) {
    const n = nativeSel();
    if (extras.length) {
      e.preventDefault();
      e.clipboardData.setData("text/plain", selectedText());
      if (cut && !ce.readOnly) editAll((s) => ({ start: selStart(s), end: selEnd(s), text: "" }));
      return;
    }
    if (n.a !== n.h) return;
    // Sem seleção: a linha inteira (como o VS Code).
    const text = input.value;
    const ls = text.lastIndexOf("\n", n.h - 1) + 1;
    let le = text.indexOf("\n", n.h);
    if (le === -1) le = text.length;
    e.preventDefault();
    e.clipboardData.setData("text/plain", `${text.slice(ls, le)}\n`);
    if (cut && !ce.readOnly) apply(deleteLines(text, n.h, n.h));
  }

  function onPaste(e) {
    if (!extras.length || ce.readOnly) return;
    const data = (e.clipboardData?.getData("text/plain") || "").replace(/\r\n?/g, "\n");
    e.preventDefault();
    const count = mergeSels(allSels()).length;
    const lines = data.replace(/\n$/, "").split("\n");
    // Uma linha por cursor quando a quantidade bate (como o VS Code).
    let i = 0;
    editAll((s) => ({ start: selStart(s), end: selEnd(s), text: lines.length === count ? lines[i++] : data }));
  }

  // ---------- Mouse ----------

  let altPrev = null;
  function onMouseDown(e) {
    if (e.button !== 0) return;
    if (e.altKey && !ce.readOnly) {
      altPrev = allSels();
      window.addEventListener(
        "mouseup",
        () =>
          setTimeout(() => {
            const prev = altPrev;
            altPrev = null;
            if (!prev) return;
            const n = nativeSel();
            // Alt+clique sobre um cursor que já existe remove esse cursor.
            const dup = n.a === n.h ? prev.findIndex((s) => s.a === s.h && s.h === n.h) : -1;
            if (dup !== -1 && prev.length > 1) {
              const rest = prev.filter((_, i) => i !== dup);
              return setSels(rest, rest[rest.length - 1]);
            }
            setSels([...prev, n], n);
          }),
        { once: true },
      );
    } else clear();
  }

  input.addEventListener("keydown", onKeydown);
  input.addEventListener("beforeinput", onBeforeInput);
  input.addEventListener("input", onInput);
  input.addEventListener("compositionstart", onCompositionStart);
  input.addEventListener("compositionend", onCompositionEnd);
  input.addEventListener("copy", (e) => onCopy(e, false));
  input.addEventListener("cut", (e) => onCopy(e, true));
  input.addEventListener("paste", onPaste);
  input.addEventListener("mousedown", onMouseDown);
  input.addEventListener("blur", () => layer.classList.add("blur"));
  input.addEventListener("focus", () => layer.classList.remove("blur"));

  return {
    /** Redesenha ao rolar/redimensionar. */
    draw() {
      if (extras.length) draw();
    },
    /** Conteúdo trocado de fora (setValue): um cursor só. */
    clear,
    get count() {
      return extras.length + 1;
    },
  };
}
