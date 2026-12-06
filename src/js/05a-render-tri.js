/* ── Three-column view ───────────────────────────────────────────────────
 * Renders the merged rows as one grid: three columns that share a scroll
 * container, so every paragraph stays on the same line across A, B and C
 * without any height syncing. Two thin gaps carry the column rules.
 */

const triView = document.getElementById('tri-view');
const triScroll = document.getElementById('tri-scroll');
const triDoc = document.getElementById('tri-doc');
const triHead = document.getElementById('tri-head');

const TRI_BADGE = {
  ab: { label: 'triBadgeAB', fallback: 'A→B', cell: 'b' },
  bc: { label: 'triBadgeBC', fallback: 'B→C', cell: 'b' },
  both: { label: 'triBadgeTwice', fallback: '两次改写', cell: 'bc', title: 'triBadgeTwiceTitle', cls: 'is-both' },
  reverted: { label: 'triBadgeReverted', fallback: 'B 撤回', cell: 'b', title: 'triBadgeRevertedTitle', cls: 'is-reverted' },
  restored: { label: 'triBadgeRestored', fallback: 'B 删除后恢复', cell: 'c', title: 'triBadgeRestoredTitle', cls: 'is-restored' },
  across: { label: 'triBadgeAcross', fallback: 'B 缺段', cell: 'c', title: 'triBadgeAcrossTitle', cls: 'is-both' },
  'b-only': { label: 'triBadgeOnlyB', fallback: '仅 B', cell: 'b', title: 'triBadgeOnlyBTitle', cls: 'is-both' },
  'b-inserted': { label: 'triBadgeAddedInB', fallback: 'B 新增', cell: 'b', title: 'triBadgeAddedInBTitle' },
  'b-deleted': { label: 'triBadgeGoneInC', fallback: 'C 删除', cell: 'b', title: 'triBadgeGoneInCTitle', cls: 'is-reverted' },
  'a-only': { label: 'triBadgeGoneInB', fallback: 'B 删除', cell: 'a', title: 'triBadgeGoneInBTitle', cls: 'is-reverted' },
  'c-only': { label: 'triBadgeAddedInC', fallback: 'C 新增', cell: 'c', title: 'triBadgeAddedInCTitle' },
};

function triBadgeHtml(row) {
  if (row.kind === 'equal') return { cell: '', html: '' };
  if (typeof triRowIsHeaderFooter === 'function' && triRowIsHeaderFooter(row)) return { cell: '', html: '' };
  const def = TRI_BADGE[row.kind];
  if (!def) return { cell: '', html: '' };
  const sides = row.transitions || [];
  const layerCls = sides.includes('ab') && sides.includes('bc') ? 'tok-ab tok-bc' : sides.includes('ab') ? 'tok-ab' : 'tok-bc';
  const label = t(def.label) || def.fallback;
  const title = def.title ? t(def.title) : label;
  // "Changed twice" describes the whole path A→B→C, so it sits on B and on C.
  const cells = def.cell === 'bc' ? ['b', 'c'] : [def.cell];
  return {
    cell: cells[0],
    cells,
    html: `<span class="tri-badge ${def.cls || ''} ${layerCls}" title="${escapeHtml(title)}">${escapeHtml(label)}</span>`,
  };
}

function triSegHtml(segments, q, mode) {
  return (segments || [])
    .map(seg => {
      const text = escapeAndHighlightText(seg.text, q);
      if (seg.kind === 'plain') return text;
      if (mode === 'a') return seg.kind === 'del' ? `<del class="tok-del">${text}</del>` : text;
      if (mode === 'c') {
        if (seg.kind === 'ins') return `<ins class="tok-ins tok-bc">${text}</ins>`;
        if (seg.kind === 'restored') return `<span class="tok-restored tok-bc" title="${escapeHtml(t('triTipRestored'))}">${text}</span>`;
        return text;
      }
      if (seg.kind === 'ab-ins') return `<ins class="tok-ins tok-ab">${text}</ins>`;
      if (seg.kind === 'bc-del') return `<del class="tok-del tok-bc">${text}</del>`;
      if (seg.kind === 'both') return `<span class="tok-both" title="${escapeHtml(t('triTipBOnly'))}">${text}</span>`;
      return text;
    })
    .join('');
}

function triClauseClasses(block) {
  if (!block) return 'state-placeholder tri-clause';
  const classes = ['tri-clause', 'clause'];
  if (block.isHeading) classes.push('is-heading');
  if (block.kind) classes.push(`kind-${block.kind}`);
  if (block.indent > 0) classes.push(`indent-${Math.min(block.indent, 4)}`);
  return classes.join(' ');
}

// In the stacked view, versions that are the same text are printed once. This map says
// which cells are duplicates of another visible cell for each row kind.
const TRI_INLINE_DUPLICATE = {
  equal: { a: false, b: true, c: true },
  ab: { a: false, b: false, c: true },
  bc: { a: true, b: false, c: false },
  reverted: { a: true, b: false, c: false },
  restored: { a: true, b: false, c: false },
  'b-inserted': { a: false, b: false, c: true },
  'b-deleted': { a: true, b: false, c: false },
};

function renderTriRowHtml(row, idx, q) {
  const active = row.id === state.activeRowId ? ' is-active' : '';
  const deferred = idx > 24 ? ' deferred-block' : '';
  const badge = triBadgeHtml(row);
  const cellsFor = badge.cells || (badge.cell ? [badge.cell] : []);
  const inA = cellsFor.includes('a') ? badge.html : '';
  const inB = cellsFor.includes('b') ? badge.html : '';
  const inC = cellsFor.includes('c') ? badge.html : '';
  const dup = TRI_INLINE_DUPLICATE[row.kind] || {};
  const dupAttr = side => (dup[side] ? ' data-dup="1"' : '');
  const aCol = row.kind === 'equal' ? '=' : 'A';
  const cells = [
    row.aBlock
      ? `<div class="${triClauseClasses(row.aBlock)}${deferred}${active}" data-row-id="${row.id}" data-col="${aCol}"${dupAttr('a')}>${inA}${triSegHtml(row.segments.a, q, 'a')}</div>`
      : `<div class="clause state-placeholder tri-clause" data-row-id="${row.id}">${inA}</div>`,
    row.bBlock
      ? `<div class="${triClauseClasses(row.bBlock)}${deferred}${active}" data-row-id="${row.id}" data-col="B"${dupAttr('b')}>${inB}${triSegHtml(row.segments.b, q, 'b')}</div>`
      : `<div class="clause state-placeholder tri-clause" data-row-id="${row.id}">${inB}</div>`,
    row.cBlock
      ? `<div class="${triClauseClasses(row.cBlock)}${deferred}${active}" data-row-id="${row.id}" data-col="C"${dupAttr('c')}>${inC}${triSegHtml(row.segments.c, q, 'c')}</div>`
      : `<div class="clause state-placeholder tri-clause" data-row-id="${row.id}">${inC}</div>`,
  ];
  return `<div class="tri-row" data-row-id="${row.id}" data-kind="${row.kind}">${cells[0]}<div class="tri-gap" aria-hidden="true"></div>${cells[1]}<div class="tri-gap" aria-hidden="true"></div>${cells[2]}</div>`;
}

function triVisibleRows() {
  if (!state.onlyChanges) return state.triRows;
  return state.triRows.filter(row => row.kind !== 'equal');
}


/* ── Two overview rulers: A→B on the A|B border, B→C on the B|C border ───── */
let triRulerRaf = 0;
function scheduleTriRulers() {
  if (triRulerRaf) return;
  triRulerRaf = requestAnimationFrame(() => {
    triRulerRaf = 0;
    drawTriRulers();
  });
}

function drawTriRulers() {
  const wrap = document.getElementById('tri-rulers');
  if (!wrap || !triScroll || !triDoc) return;
  if (!isTriMode() || document.body.classList.contains('view-inline')) {
    wrap.hidden = true;
    return;
  }
  wrap.hidden = false;
  wrap.style.top = triScroll.offsetTop + 'px';
  const H = wrap.clientHeight;
  if (!H) return;
  // Pixel-for-pixel mapping: a mark sits next to the paragraph it belongs to and
  // travels with it while the three columns scroll.
  const viewportTop = triScroll.getBoundingClientRect().top;
  for (const layer of ['ab', 'bc']) {
    const track = wrap.querySelector('.tri-ruler-track[data-layer="' + layer + '"]');
    if (!track) continue;
    const html = [];
    for (const item of state.triItems || []) {
      if (!(item.transitions || []).includes(layer)) continue;
      const row = triDoc.querySelector('.tri-row[data-row-id="' + item.rowId + '"]');
      const rect = row && row.getBoundingClientRect();
      if (!rect || !rect.height) continue;
      const rawTop = rect.top - viewportTop;
      const h = Math.max(4, Math.min(18, rect.height));
      if (rawTop + h < 0 || rawTop > H) continue; // outside the visible strip
      const top = Math.max(0, Math.min(H - h, rawTop));
      const active = state.activeRowId === item.rowId ? ' is-active' : '';
      html.push(
        '<div class="tri-ruler-mark tok-' + layer + active + '" style="top:' +
          top.toFixed(1) + 'px;height:' + h.toFixed(1) + 'px" data-row-id="' + item.rowId + '"></div>'
      );
    }
    track.innerHTML = html.join('');
  }
}

(function bindTriRulers() {
  const wrap = document.getElementById('tri-rulers');
  if (!wrap) return;
  if (triScroll) triScroll.addEventListener('scroll', scheduleTriRulers, { passive: true });
  wrap.addEventListener('click', e => {
    const mark = e.target.closest('.tri-ruler-mark');
    if (mark) {
      selectTriRow(mark.getAttribute('data-row-id'));
      return;
    }
    const ruler = e.target.closest('.tri-ruler');
    if (!ruler || !triScroll) return;
    const rect = ruler.getBoundingClientRect();
    const frac = Math.max(0, Math.min(1, (e.clientY - rect.top) / Math.max(1, rect.height)));
    triScroll.scrollTop = frac * Math.max(0, triScroll.scrollHeight - triScroll.clientHeight + 60);
  });
})();

function renderTriDoc() {
  if (!triDoc) return;
  const rows = triVisibleRows();
  const byPage = new Map();
  for (const row of rows) {
    const page = row.pageNum || 1;
    if (!byPage.has(page)) byPage.set(page, []);
    byPage.get(page).push(row);
  }
  const totalPages = Math.max(1, ...Array.from(byPage.keys()));
  const q = state.searchQuery;
  const parts = [];
  let idx = 0;
  for (const [page, pageRows] of byPage) {
    parts.push(renderPageCardHeaderHtml(page, totalPages));
    for (const row of pageRows) {
      parts.push(renderTriRowHtml(row, idx++, q));
    }
  }
  setSafeContainerHtml(triDoc, parts.join(''));
  scheduleTriRulers();
}

function updateTriCaptions() {
  const set = (id, text) => {
    const el = document.getElementById(id);
    if (el) el.textContent = text || '';
  };
  set('tri-file-a', state.docs.a.name || t('noFileLeft'));
  set('tri-file-b', state.docs.b.name || t('noFileMiddle'));
  set('tri-file-c', state.docs.c.name || t('noFileRight'));
}

function updateTriModeUI() {
  const hasAll = hasAllThreeDocs();
  const mode = state.triMode;
  document.querySelectorAll('[data-tri-mode]').forEach(btn => {
    const m = btn.getAttribute('data-tri-mode');
    btn.setAttribute('aria-pressed', String(m === mode));
    btn.disabled = m === 'tri' && !hasAll;
  });
  ['tri', 'ab', 'bc', 'ac'].forEach(m => {
    const btn = document.getElementById(`btn-tri-mode-${m}`);
    if (!btn) return;
    btn.setAttribute('aria-checked', String(m === mode));
    btn.disabled = m === 'tri' && !hasAll;
  });
  const layerAB = document.getElementById('btn-layer-ab');
  const layerBC = document.getElementById('btn-layer-bc');
  if (layerAB) layerAB.setAttribute('aria-checked', String(state.triLayers.ab));
  if (layerBC) layerBC.setAttribute('aria-checked', String(state.triLayers.bc));
  document.body.classList.toggle('layer-ab-off', !state.triLayers.ab);
  document.body.classList.toggle('layer-bc-off', !state.triLayers.bc);
  const filters = document.getElementById('tri-filters');
  if (filters) filters.hidden = !isTriMode();
}

function selectTriRow(rowId, smooth = true, scroll = true, opts = {}) {
  state.activeRowId = rowId;
  document.querySelectorAll('.tri-row.is-active').forEach(el => el.classList.remove('is-active'));
  document.querySelectorAll('.tri-clause.is-active').forEach(el => el.classList.remove('is-active'));
  const rowEl = rowId ? triDoc.querySelector(`.tri-row[data-row-id="${rowId}"]`) : null;
  if (rowEl) {
    rowEl.classList.add('is-active');
    rowEl.querySelectorAll('.tri-clause').forEach(el => el.classList.add('is-active'));
    if (scroll && (!opts.keepIfVisible || !isFullyInView(triScroll, rowEl))) {
      rowEl.scrollIntoView({ block: 'center', behavior: scrollBehavior(smooth) });
    }
  }
  updateStepper();
  updateListActiveCard(opts.itemId);
}

function triChangeParts(row, layer) {
  const seg = row.segments;
  const pick = (list, kind) => list.filter(s => s.kind === kind).map(s => s.text.trim()).filter(Boolean).join(' … ').trim();
  let before = '';
  let after = '';
  if (layer === 'ab') {
    before = pick(seg.a, 'del');
    after = pick(seg.b, 'ab-ins') || pick(seg.b, 'both');
    if (!before && !after && row.aBlock && row.bBlock) before = row.aBlock.text;
    if (!after && !row.aBlock && row.bBlock) after = row.bBlock.text;
  } else {
    before = pick(seg.b, 'bc-del') || pick(seg.b, 'both');
    after = pick(seg.c, 'ins') || pick(seg.c, 'restored');
    if (!after && !row.cBlock && row.bBlock) before = row.bBlock.text;
    if (!after && row.cBlock && !row.bBlock) after = row.cBlock.text;
  }
  if (!before && !after) return '';
  if (!after) return before;
  if (!before) return '+ ' + after;
  return before + ' → ' + after;
}

function triItemSummaries(row) {
  if (row.kind === 'reverted') return [{ layer: 'bc', text: t('triSummaryReverted') }];
  if (row.kind === 'restored') return [{ layer: 'bc', text: t('triSummaryRestored') }];
  const layers = row.transitions || [];
  const out = [];
  for (const layer of layers) {
    const text = triChangeParts(row, layer);
    if (text) out.push({ layer, text });
  }
  return out;
}

function triItemSummary(row) {
  const parts = triItemSummaries(row);
  return parts.map(p => p.text).join(' · ');
}

function renderTriSidebar() {
  if (!sidebarList) return;
  const filtered = getFilteredListItems();
  if (!filtered.length) {
    setSafeContainerHtml(
      sidebarList,
      `<div class="empty-state empty-state-sm" data-empty-state><p class="empty-title">${escapeHtml(t('identicalTitle'))}</p><div class="empty-desc">${escapeHtml(t('identicalDesc'))}</div></div>`
    );
    return;
  }
  const focusId = filtered[0].id;
  setSafeContainerHtml(
    sidebarList,
    filtered
      .map(item => {
        const cls = item.type === 'modified' ? 'mod' : item.type === 'inserted' ? 'ins' : 'del';
        const layers = item.transitions || [];
        const badge = layers.join('+') === 'ab+bc' ? 'A→B→C' : layers.includes('ab') ? 'A→B' : 'B→C';
        const layer = layers.includes('ab') && layers.includes('bc') ? 'tok-ab tok-bc' : layers.includes('ab') ? 'tok-ab' : 'tok-bc';
        const active = item.rowId === state.activeRowId ? ' is-active' : '';
        return `<div class="nav-item ${cls} is-open${active}" data-row-id="${item.rowId}" data-item-id="${item.id}"><button type="button" class="nav-item-main" tabindex="${item.id === focusId ? 0 : -1}"${active ? ' aria-current="true"' : ''}><span class="nav-item-head"><span class="nav-item-ref">${escapeHtml(t('pageShort'))} ${item.page}${item.ref ? ' · ' + escapeHtml(item.ref) : ''}</span><span class="nav-trans ${layer}">${badge}</span></span>${(item.summaries || []).map(x => `<span class="nav-delta-text ${x.layer === "ab" ? "tok-ab" : "tok-bc"}">${escapeHtml(x.text)}</span>`).join("")}</button></div>`;
      })
      .join('')
  );
}

function updateTriSidebarHeader() {
  const total = state.triItems.length;
  const ab = state.triItems.filter(i => i.transitions.includes('ab')).length;
  const bc = state.triItems.filter(i => i.transitions.includes('bc')).length;
  const title = document.getElementById('list-title');
  if (title) title.textContent = changesTitle(total);
  const btnListCount = document.getElementById('btn-list-count');
  if (btnListCount) btnListCount.textContent = String(total);
  const btnList = document.getElementById('btn-list');
  if (btnList) btnList.setAttribute('aria-label', formatMsg('listBtnLabel', { n: total }));
  const prog = document.getElementById('list-progress');
  if (prog) prog.textContent = total ? formatMsg('triProgress', { ab, bc }) : '';
  const fill = document.getElementById('progress-fill');
  if (fill) fill.style.width = total ? '100%' : '0';
  const action = document.getElementById('btn-review-all');
  if (action) action.hidden = true;
  const setCount = (id, n) => {
    const el = document.getElementById(id);
    if (el) el.textContent = String(n);
  };
  setCount('tri-count-all', total);
  setCount('tri-count-ab', ab);
  setCount('tri-count-bc', bc);
}

function renderTriView() {
  if (!triDoc) return;
  updateTriCaptions();
  renderTriDoc();
  updateTriSidebarHeader();
  renderTriSidebar();
  updateTriModeUI();
}

function announceTriActiveChange() {
  const item = getActiveItem();
  if (!item) return;
  const transitions = item.transitions.join('+') === 'ab+bc' ? 'A→B→C' : item.transitions.includes('ab') ? 'A→B' : 'B→C';
  announce(
    formatMsg('triAnnounceStep', {
      i: item.index,
      n: state.triItems.length,
      page: item.page,
      ref: item.ref || '',
      kind: transitions,
      summary: item.summary,
    })
  );
}

function stepTriChange(direction) {
  const pool = getFilteredListItems();
  if (!pool.length) return;
  const active = getActiveItem();
  const cur = active ? pool.indexOf(active) : -1;
  let next = null;
  if (cur < 0) next = direction > 0 ? pool[0] : pool[pool.length - 1];
  else if (direction > 0) next = pool[(cur + 1) % pool.length];
  else next = pool[(cur - 1 + pool.length) % pool.length];
  selectTriRow(next.rowId, true, true, { itemId: next.id });
  announceTriActiveChange();
}

/* ── Search in the three columns ────────────────────────────────────────── */
function triCollectMarks() {
  if (!triDoc || !normalizedSearchQuery(state.searchQuery)) return [];
  return Array.from(triDoc.querySelectorAll('mark.tok-search'));
}

function triHighlightCurrent(scroll) {
  document.querySelectorAll('mark.tok-search.is-current').forEach(m => m.classList.remove('is-current'));
  const mark = searchNav.marks[searchNav.index];
  if (!mark) return;
  mark.classList.add('is-current');
  if (!scroll || !triScroll) return;
  const r = mark.getBoundingClientRect();
  const c = triScroll.getBoundingClientRect();
  if (r.top < c.top + 64 || r.bottom > c.bottom - 24) {
    triScroll.scrollTop += r.top - c.top - triScroll.clientHeight * 0.35;
  }
}

function applyTriSearch(value) {
  state.searchQuery = value;
  if (!state.triRows.length) {
    updateSearchCount();
    return;
  }
  renderTriDoc();
  if (state.activeRowId) selectTriRow(state.activeRowId, false, false, { keepIfVisible: true });
  searchNav.marks = triCollectMarks();
  searchNav.index = searchNav.marks.length ? 0 : -1;
  triHighlightCurrent(Boolean(normalizedSearchQuery(value)));
  updateSearchCount();
}

function stepTriSearch(dir) {
  if (!searchNav.marks.length) searchNav.marks = triCollectMarks();
  const n = searchNav.marks.length;
  if (!n) return updateSearchCount();
  searchNav.index = (searchNav.index + dir + n) % n;
  triHighlightCurrent(true);
  updateSearchCount();
}
