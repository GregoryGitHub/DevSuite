import { createPopup, rank, textWidth } from "./sqlComplete.js";
import { scriptCompletions } from "../utils/scriptComplete.js";

// Autocomplete dos editores de script do HTTP (pre-request/tests). As sugestões vêm de
// utils/scriptComplete.js; o popup é o mesmo do console do Banco (.sqlc). Abre sozinho depois
// de "." ou ao digitar uma palavra, ou com Ctrl+Espaço.

const ICONS = { fn: "fa-solid fa-cube", prop: "fa-solid fa-tag", field: "fa-solid fa-table-columns", var: "fa-solid fa-dollar-sign", keyword: "fa-solid fa-font" };
const POPUP_H = 264;

/** getContext() → { vars: [nome], json: corpo da última resposta (objeto) ou undefined } */
export function attachScriptComplete(editor, getContext) {
  const { input, root } = editor;
  const popup = createPopup(root);
  let timer = 0;

  function caretXY(pos) {
    const { line } = editor.position(pos);
    const style = getComputedStyle(input);
    const lineText = input.value.slice(input.value.lastIndexOf("\n", pos - 1) + 1, pos);
    const lineH = parseFloat(style.lineHeight) || 19;
    const codeLeft = input.offsetLeft + input.parentElement.offsetLeft;
    const x = codeLeft + parseFloat(style.paddingLeft) + textWidth(lineText, `${style.fontSize} ${style.fontFamily}`) - input.scrollLeft;
    const below = input.offsetTop + parseFloat(style.paddingTop) + line * lineH - input.scrollTop + 2;
    // Sem espaço embaixo (o editor corta o que passa da borda): abre acima da linha.
    const y = below + POPUP_H > root.clientHeight && below - lineH - 4 > POPUP_H ? below - lineH - 4 - POPUP_H : below;
    return { x, y };
  }

  function open(explicit) {
    const pos = input.selectionStart;
    if (pos !== input.selectionEnd) return popup.hide();
    const res = scriptCompletions(input.value, pos, getContext?.() || {});
    if (!res) return popup.hide();
    const isMember = input.value[res.start - 1] === "." || /["'`]$/.test(input.value.slice(0, res.start));
    if (!explicit && !isMember && res.word.length < 1) return popup.hide();
    const ranked = rank(
      res.items.map((it, i) => ({ ...it, icon: ICONS[it.kind] || ICONS.prop, order: it.kind === "keyword" ? 2 : 0, i })),
      res.word,
    );
    if (!explicit && ranked.length === 1 && ranked[0].label === res.word) return popup.hide();
    const { x, y } = caretXY(res.start);
    popup.show(ranked, x, y, (it) => pick(it));
  }

  function pick(it) {
    const pos = input.selectionStart;
    const before = input.value.slice(0, pos);
    let start = pos - /[\w$]*$/.exec(before)[0].length;
    // ["chave"]: troca também o "." que veio antes.
    if (it.insert.startsWith("[") && input.value[start - 1] === ".") start--;
    // Variável dentro de aspas: só o nome (as aspas já estão lá).
    if (it.kind === "var" && /["'`][\w.$-]*$/.test(before)) start = pos - /[\w.$-]*$/.exec(before)[0].length;
    input.setSelectionRange(start, pos);
    if (!document.execCommand("insertText", false, it.insert)) input.setRangeText(it.insert, start, pos, "end");
    // Trecho com corpo (pm.test): cursor dentro do nome.
    const q = it.insert.indexOf('""');
    if (it.insert.includes("\n") && q !== -1) input.setSelectionRange(start + q + 1, start + q + 1);
    popup.hide();
  }

  input.addEventListener("keydown", (e) => {
    if (e.key === " " && e.ctrlKey) {
      e.preventDefault();
      return open(true);
    }
    if (!popup.isOpen) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      e.stopImmediatePropagation();
      popup.move(e.key === "ArrowDown" ? 1 : -1);
    } else if ((e.key === "Enter" && !e.ctrlKey && !e.metaKey) || e.key === "Tab") {
      e.preventDefault();
      e.stopImmediatePropagation();
      const it = popup.current();
      if (it) pick(it);
    } else if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      popup.hide();
    }
  });
  input.addEventListener("input", (e) => {
    clearTimeout(timer);
    if (e.inputType && !e.inputType.startsWith("insert")) return popup.hide();
    timer = setTimeout(() => open(false), 80);
  });
  input.addEventListener("blur", () => setTimeout(() => popup.hide(), 100));
  input.addEventListener("scroll", () => popup.hide(), { passive: true });
  return { isOpen: () => popup.isOpen, destroy: () => popup.destroy() };
}
