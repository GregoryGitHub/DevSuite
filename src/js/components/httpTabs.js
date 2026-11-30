import { el, icon } from "../utils/dom.js";
import { normalizeTabs, openTab, keepTab as keepTabModel, closeTabs, idsToClose, setPinned, moveTab, pruneTabs } from "../utils/tabsModel.js";
import { statusClass } from "../utils/httpModel.js";

// HTTP (desktop): abas horizontais com as requisições abertas, acima do editor.
// Clique na lista abre em "pré-visualização" (itálico, trocada pela próxima); editar, duplo
// clique ou fixar a mantém. Fixadas ficam à esquerda e podem ser reordenadas entre si
// (arrastar); as outras também. Fechar uma aba não apaga a requisição.
// Ordem e fixadas ficam no localStorage (estado da interface, como "hx-last").

const KEY = "hx-tabs";
const barEl = document.getElementById("hx-open-tabs");

let tabs = [];
let activeId = null;
let written = null;
let hooks = {};
let dragId = null;

function load() {
  try {
    tabs = normalizeTabs(JSON.parse(localStorage.getItem(KEY) || "[]"));
  } catch {
    tabs = [];
  }
  written = JSON.stringify(tabs);
}

function persist() {
  const value = JSON.stringify(tabs);
  if (value === written) return;
  written = value;
  try {
    localStorage.setItem(KEY, value);
  } catch {}
}

function set(next) {
  tabs = next;
  persist();
  render();
}

/**
 * hooks: { findReq(id), entryFor(id) (resposta em memória), activate(id|null), showMenu(x, y, items),
 *          reveal(id), send(id), duplicate(id) }
 */
export function initHttpTabs(h) {
  hooks = h;
  load();
  if (!barEl) return;
  barEl.addEventListener("wheel", (e) => {
    if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
      barEl.scrollLeft += e.deltaY;
      e.preventDefault();
    }
  }, { passive: false });
  // Duplo clique na área vazia: nova requisição.
  barEl.addEventListener("dblclick", (e) => {
    if (!e.target.closest(".hx-otab")) hooks.newRequest?.();
  });
  barEl.addEventListener("dragover", (e) => {
    const types = e.dataTransfer.types;
    if (!types.includes("application/x-http-tab") && !types.includes("application/x-http-req")) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = types.includes("application/x-http-tab") ? "move" : "copy";
    markDrop(e);
  });
  barEl.addEventListener("dragleave", (e) => {
    if (!barEl.contains(e.relatedTarget)) clearDrop();
  });
  barEl.addEventListener("drop", (e) => {
    const target = dropTarget(e);
    clearDrop();
    const tabId = e.dataTransfer.getData("application/x-http-tab");
    const reqId = e.dataTransfer.getData("application/x-http-req");
    if (!tabId && !reqId) return;
    e.preventDefault();
    if (tabId) return set(moveTab(tabs, Number(tabId), target));
    // Requisição arrastada da lista: abre (permanente) onde foi solta.
    const id = Number(reqId);
    if (!hooks.findReq(id)) return;
    let next = openTab(tabs, id, { activeId });
    next = moveTab(next, id, target);
    tabs = next;
    persist();
    hooks.activate(id);
  });
}

/** Aba antes da qual soltar (null = no fim), pela metade da aba sob o mouse. */
function dropTarget(e) {
  const tab = e.target.closest(".hx-otab");
  if (!tab) return null;
  const r = tab.getBoundingClientRect();
  if (e.clientX < r.left + r.width / 2) return Number(tab.dataset.id);
  const next = tab.nextElementSibling;
  return next?.classList.contains("hx-otab") ? Number(next.dataset.id) : null;
}

function markDrop(e) {
  clearDrop();
  const before = dropTarget(e);
  const node = before == null ? barEl.querySelector(".hx-otab:last-of-type") : barEl.querySelector(`.hx-otab[data-id="${before}"]`);
  node?.classList.add(before == null ? "drop-after" : "drop-before");
}

function clearDrop() {
  barEl.querySelectorAll(".drop-before, .drop-after").forEach((n) => n.classList.remove("drop-before", "drop-after"));
}

/**
 * Chamado a cada renderHttp: abre a requisição selecionada (pré-visualização se ainda não
 * estiver aberta), descarta abas de requisições apagadas e redesenha.
 */
export function syncTabs(selectedId) {
  if (!hooks.findReq) return;
  let next = pruneTabs(tabs, (id) => !!hooks.findReq(id));
  if (selectedId != null && hooks.findReq(selectedId) && !next.some((t) => t.id === selectedId)) {
    next = openTab(next, selectedId, { preview: true, activeId });
  }
  activeId = selectedId;
  tabs = next;
  persist();
  render();
}

/** A requisição foi editada (ou aberta de propósito): a aba deixa de ser pré-visualização. */
export function keepTab(id) {
  const next = keepTabModel(tabs, id);
  if (next !== tabs) set(next);
}

/** Abre já como aba permanente (nova requisição, duplicar, importar). */
export function openTabKept(id) {
  tabs = openTab(tabs, id, { activeId });
  persist();
}

function close(ids) {
  if (!ids.length) return;
  const { tabs: rest, next } = closeTabs(tabs, ids, activeId);
  const wasActive = ids.includes(activeId);
  tabs = rest;
  persist();
  if (wasActive) hooks.activate(next);
  else render();
}

export function closeActiveTab() {
  if (activeId == null || !tabs.some((t) => t.id === activeId)) return false;
  close([activeId]);
  return true;
}

/** Ctrl+Tab / Ctrl+Shift+Tab. */
export function cycleTab(delta) {
  if (!tabs.length) return;
  const i = tabs.findIndex((t) => t.id === activeId);
  const next = tabs[(i + delta + tabs.length) % tabs.length] ?? tabs[0];
  hooks.activate(next.id);
}

function tabMenu(e, tab) {
  e.preventDefault();
  const i = tabs.indexOf(tab);
  hooks.showMenu(e.clientX, e.clientY, [
    { label: tab.pinned ? "Desafixar" : "Fixar", icon: "fa-solid fa-thumbtack", run: () => set(setPinned(tabs, tab.id, !tab.pinned)) },
    tab.preview ? { label: "Manter aberta", icon: "fa-solid fa-lock", run: () => keepTab(tab.id) } : null,
    "sep",
    { label: "Enviar", icon: "fa-solid fa-paper-plane", run: () => hooks.send(tab.id) },
    { label: "Duplicar", icon: "fa-regular fa-copy", run: () => hooks.duplicate(tab.id) },
    { label: "Mostrar na coleção", icon: "fa-solid fa-location-crosshairs", run: () => hooks.reveal(tab.id) },
    "sep",
    { label: "Fechar", icon: "fa-solid fa-xmark", run: () => close([tab.id]) },
    { label: "Fechar outras", icon: "", disabled: !idsToClose(tabs, tab.id, "others").length, run: () => close(idsToClose(tabs, tab.id, "others")) },
    { label: "Fechar à direita", icon: "", disabled: !idsToClose(tabs, tab.id, "right").length || i === tabs.length - 1, run: () => close(idsToClose(tabs, tab.id, "right")) },
    { label: "Fechar todas", icon: "", disabled: !idsToClose(tabs, tab.id, "all").length, run: () => close(idsToClose(tabs, tab.id, "all")) },
  ]);
}

function statusBit(id) {
  const entry = hooks.entryFor(id);
  if (entry?.state === "loading") return el("span.hx-spinner.small");
  if (entry?.response) return el(`span.hx-dot-status.${statusClass(entry.response.status)}`, { title: `${entry.response.status} ${entry.response.status_text}` });
  if (entry?.error) return el("span.hx-dot-status.err", { title: entry.error });
  return null;
}

export function renderTabs() {
  render();
}

function render() {
  if (!barEl || !hooks.findReq) return;
  barEl.innerHTML = "";
  barEl.hidden = !tabs.length;
  let lastPinned = false;
  for (const tab of tabs) {
    const req = hooks.findReq(tab.id);
    if (!req) continue;
    if (lastPinned && !tab.pinned) barEl.append(el("span.hx-otab-sep"));
    lastPinned = tab.pinned;
    const node = el(
      "div.hx-otab",
      {
        draggable: "true",
        "data-id": tab.id,
        title: `${req.method} ${req.url || ""}`.trim(),
      },
      el("span.hx-otab-method", { "data-method": req.method }, req.method === "DELETE" ? "DEL" : req.method === "OPTIONS" ? "OPT" : req.method),
      el("span.hx-otab-name", {}, req.name || "Sem nome"),
      statusBit(tab.id),
      tab.pinned
        ? el("button.hx-otab-x.pin", { type: "button", title: "Desafixar", onclick: (e) => (e.stopPropagation(), set(setPinned(tabs, tab.id, false))) }, icon("fa-solid fa-thumbtack"))
        : el("button.hx-otab-x", { type: "button", title: "Fechar (Ctrl+W)", onclick: (e) => (e.stopPropagation(), close([tab.id])) }, icon("fa-solid fa-xmark")),
    );
    node.classList.toggle("on", tab.id === activeId);
    node.classList.toggle("pinned", tab.pinned);
    node.classList.toggle("preview", tab.preview);
    node.addEventListener("click", () => tab.id !== activeId && hooks.activate(tab.id));
    node.addEventListener("dblclick", (e) => (e.stopPropagation(), keepTab(tab.id)));
    node.addEventListener("auxclick", (e) => {
      if (e.button === 1) {
        e.preventDefault();
        close([tab.id]);
      }
    });
    node.addEventListener("mousedown", (e) => e.button === 1 && e.preventDefault()); // sem rolagem automática
    node.addEventListener("contextmenu", (e) => tabMenu(e, tab));
    node.addEventListener("dragstart", (e) => {
      dragId = tab.id;
      e.dataTransfer.setData("application/x-http-tab", String(tab.id));
      e.dataTransfer.effectAllowed = "move";
      node.classList.add("dragging");
    });
    node.addEventListener("dragend", () => {
      dragId = null;
      node.classList.remove("dragging");
      clearDrop();
    });
    barEl.append(node);
  }
  const on = barEl.querySelector(".hx-otab.on");
  if (on && dragId == null) {
    const b = barEl.getBoundingClientRect();
    const r = on.getBoundingClientRect();
    if (r.left < b.left || r.right > b.right) on.scrollIntoView({ block: "nearest", inline: "nearest" });
  }
}
