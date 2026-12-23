import { el } from "../utils/dom.js";
import { highlightCode } from "../utils/highlight.js";
import { createPopup, rank, textWidth } from "./sqlComplete.js";

// Campo de uma linha com realce de sintaxe e autocomplete (WHERE, ORDER BY, filtro, sort, projeção):
// <textarea> transparente sobre um <pre> realçado, como no codeEditor.

/**
 * opts:
 *  - value, placeholder, lang ("sql" | "javascript"), label (acessibilidade)
 *  - suggest(text, pos) → { start, word, items } | null (pode ser Promise; ver utils/dbFilter.js)
 *  - popupHost(): elemento posicionado onde o popup aparece
 *  - chain: true reabre as sugestões depois de escolher um campo (valores 1/-1 do sort)
 *  - onApply(): Enter, ou Esc depois de limpar o campo
 */
export function createFilterField({ value = "", placeholder = "", lang = "sql", label = "", suggest, popupHost, chain = false, onApply }) {
  const hl = el("pre.dbt-fi-hl", { "aria-hidden": "true" });
  const input = el("textarea.dbt-fi-input", { rows: "1", wrap: "off", placeholder, spellcheck: false, autocomplete: "off", "aria-label": label });
  const root = el("div.dbt-fi", {}, hl, input);
  let popup = null; // criado no primeiro uso: antes disso o campo não está no DOM
  let timer = 0;
  let seq = 0;
  let wordStart = 0; // início da palavra que a sugestão substitui

  const flat = (s) => String(s ?? "").replace(/\s*[\r\n]+\s*/g, " ");

  function paint() {
    hl.innerHTML = highlightCode(input.value, lang);
    sync();
  }
  function sync() {
    hl.style.transform = `translateX(${-input.scrollLeft}px)`;
  }

  function insert(text, start, end) {
    input.focus();
    input.setSelectionRange(start, end);
    if (!document.execCommand("insertText", false, text)) {
      input.setRangeText(text, start, end, "end");
      paint();
    }
  }

  function hide() {
    seq++;
    clearTimeout(timer);
    popup?.hide();
  }

  async function open(explicit) {
    const pos = input.selectionStart;
    if (pos !== input.selectionEnd || !suggest) return hide();
    const my = ++seq;
    const text = input.value;
    const found = await suggest(text, pos);
    if (my !== seq || input.value !== text || input.selectionStart !== pos || document.activeElement !== input) return;
    if (!found || (!explicit && !found.word && !/[.[]/.test(text[pos - 1] || ""))) return hide();
    const word = found.word.toLowerCase();
    const items = rank(found.items, found.word);
    // Palavra já completa: Enter aplica o filtro em vez de trocar por outra parecida.
    const exact = items.findIndex((i) => i.label.toLowerCase() === word);
    if (exact >= 0) {
      if (!explicit && items[exact].insert.toLowerCase() === word) return hide();
      items.unshift(...items.splice(exact, 1));
    }
    if (!items.length) return hide();
    const host = popupHost?.() || root.parentElement;
    popup ??= createPopup(host);
    const a = input.getBoundingClientRect();
    const b = host.getBoundingClientRect();
    const style = getComputedStyle(input);
    const x = a.left - b.left + textWidth(text.slice(0, found.start), `${style.fontSize} ${style.fontFamily}`) - input.scrollLeft;
    wordStart = found.start;
    popup.show(items, x, a.bottom - b.top + 2, pick);
  }

  function pick(it) {
    if (!it) return;
    insert(it.insert, wordStart, input.selectionStart);
    hide();
    if (it.caret) {
      const p = input.selectionStart - it.caret;
      input.setSelectionRange(p, p);
    }
    if (chain && /:\s*$/.test(input.value.slice(0, input.selectionStart))) open(true);
  }

  input.addEventListener("keydown", (e) => {
    if (e.isComposing) return;
    if (e.key === " " && e.ctrlKey) {
      e.preventDefault();
      return open(true);
    }
    if (popup?.isOpen) {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        return popup.move(e.key === "ArrowDown" ? 1 : -1);
      }
      if ((e.key === "Enter" && !e.ctrlKey) || (e.key === "Tab" && !e.shiftKey)) {
        e.preventDefault();
        return pick(popup.current());
      }
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        return hide();
      }
      if (["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) hide();
    }
    if (e.key === "Enter") {
      e.preventDefault();
      hide();
      onApply?.();
    } else if (e.key === "Escape" && input.value) {
      input.value = "";
      paint();
      onApply?.();
    }
  });
  input.addEventListener("input", (e) => {
    if (/[\r\n]/.test(input.value)) {
      const p = flat(input.value.slice(0, input.selectionStart)).length;
      input.value = flat(input.value);
      input.setSelectionRange(p, p);
    }
    paint();
    clearTimeout(timer);
    if (e.inputType && (!e.inputType.startsWith("insert") || e.inputType === "insertFromPaste")) return hide();
    timer = setTimeout(() => open(false), 80);
  });
  // Colar várias linhas: vira uma só, sem quebrar o Ctrl+Z.
  input.addEventListener("paste", (e) => {
    const text = e.clipboardData?.getData("text/plain");
    if (!text || !/[\r\n]/.test(text)) return;
    e.preventDefault();
    insert(flat(text.trim()), input.selectionStart, input.selectionEnd);
    hide();
  });
  input.addEventListener("scroll", sync, { passive: true });
  input.addEventListener("mousedown", hide);
  input.addEventListener("blur", hide);

  input.value = flat(value);
  paint();

  return {
    root,
    input,
    get value() {
      return input.value;
    },
    set value(text) {
      input.value = flat(text);
      hide();
      paint();
    },
    focus: () => input.focus(),
  };
}
