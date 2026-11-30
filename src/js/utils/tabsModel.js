// Abas horizontais de requisições abertas (HTTP), sem DOM. Uma aba = { id, pinned, preview }.
// Fixadas ficam sempre à esquerda (a ordem entre elas é livre). A aba de pré-visualização
// (preview, título em itálico, como no VS Code) é trocada ao abrir outra requisição com um
// clique; editar, fixar ou dar duplo clique a torna permanente.

const copy = (tabs) => tabs.map((t) => ({ ...t }));

/** Fixadas primeiro, mantendo a ordem relativa; sem ids repetidos. */
export function normalizeTabs(tabs) {
  const seen = new Set();
  const list = [];
  for (const t of Array.isArray(tabs) ? tabs : []) {
    if (!t || t.id == null || seen.has(t.id)) continue;
    seen.add(t.id);
    list.push({ id: t.id, pinned: !!t.pinned, preview: !t.pinned && !!t.preview });
  }
  // No máximo uma aba de pré-visualização.
  let previewSeen = false;
  for (const t of list) {
    if (t.preview && previewSeen) t.preview = false;
    previewSeen ||= t.preview;
  }
  return [...list.filter((t) => t.pinned), ...list.filter((t) => !t.pinned)];
}

/**
 * Abre `id`. preview = true reaproveita a aba de pré-visualização (ou cria uma ao lado da ativa).
 * Já aberta: só fica permanente se preview = false.
 */
export function openTab(tabs, id, { preview = false, activeId = null } = {}) {
  const list = copy(tabs);
  const existing = list.find((t) => t.id === id);
  if (existing) {
    if (!preview) existing.preview = false;
    return normalizeTabs(list);
  }
  const tab = { id, pinned: false, preview };
  if (preview) {
    const i = list.findIndex((t) => t.preview);
    if (i !== -1) {
      list[i] = tab;
      return normalizeTabs(list);
    }
  }
  const ai = list.findIndex((t) => t.id === activeId);
  list.splice(ai === -1 ? list.length : ai + 1, 0, tab);
  return normalizeTabs(list);
}

/** Torna a aba permanente (edição ou duplo clique). */
export function keepTab(tabs, id) {
  return tabs.some((t) => t.id === id && t.preview) ? tabs.map((t) => (t.id === id ? { ...t, preview: false } : t)) : tabs;
}

/** Fecha `ids`; devolve { tabs, next } (next = aba que fica ativa se a ativa foi fechada). */
export function closeTabs(tabs, ids, activeId) {
  const drop = new Set(ids);
  const rest = tabs.filter((t) => !drop.has(t.id));
  let next = activeId;
  if (drop.has(activeId)) {
    const i = tabs.findIndex((t) => t.id === activeId);
    // Vizinha à direita que sobrou, senão à esquerda (como no VS Code).
    next = tabs.slice(i + 1).find((t) => !drop.has(t.id))?.id ?? [...tabs.slice(0, i)].reverse().find((t) => !drop.has(t.id))?.id ?? null;
  }
  return { tabs: rest, next };
}

/** Ids para "Fechar outras" / "Fechar à direita" / "Fechar todas" (as fixadas ficam). */
export function idsToClose(tabs, id, which) {
  const i = tabs.findIndex((t) => t.id === id);
  if (which === "others") return tabs.filter((t) => t.id !== id && !t.pinned).map((t) => t.id);
  if (which === "right") return tabs.slice(i + 1).filter((t) => !t.pinned).map((t) => t.id);
  if (which === "all") return tabs.filter((t) => !t.pinned).map((t) => t.id);
  return [id];
}

/** Fixa (vai para o fim das fixadas) ou desafixa (vai para o início das outras). */
export function setPinned(tabs, id, pinned) {
  const t = tabs.find((x) => x.id === id);
  if (!t || t.pinned === pinned) return tabs;
  const others = tabs.filter((x) => x.id !== id);
  const tab = { ...t, pinned, preview: false };
  const pinnedList = others.filter((x) => x.pinned);
  const rest = others.filter((x) => !x.pinned);
  return [...pinnedList, tab, ...rest];
}

/**
 * Arrastar: põe `id` antes de `beforeId` (null = no fim). A aba fica no seu grupo
 * (fixadas | outras): soltar fora dele a leva para a borda do grupo.
 */
export function moveTab(tabs, id, beforeId) {
  const t = tabs.find((x) => x.id === id);
  if (!t || id === beforeId) return tabs;
  const group = tabs.filter((x) => x.pinned === t.pinned && x.id !== id);
  const target = tabs.find((x) => x.id === beforeId);
  let at;
  if (!target) at = group.length;
  else if (target.pinned === t.pinned) at = group.findIndex((x) => x.id === beforeId);
  else at = t.pinned ? group.length : 0; // fixada solta sobre as outras = fim das fixadas; e vice-versa
  group.splice(at, 0, { ...t, preview: false });
  const pinnedList = t.pinned ? group : tabs.filter((x) => x.pinned);
  const rest = t.pinned ? tabs.filter((x) => !x.pinned) : group;
  return [...pinnedList, ...rest];
}

/** Remove abas de requisições que não existem mais. */
export function pruneTabs(tabs, exists) {
  const list = tabs.filter((t) => exists(t.id));
  return list.length === tabs.length ? tabs : list;
}
