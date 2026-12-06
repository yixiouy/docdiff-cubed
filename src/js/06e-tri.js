/* ── Three-way orchestration ─────────────────────────────────────────────
 * Two pair comparisons (A→B, B→C) feed one merged model. The model is built
 * on the page: merging is linear in the number of rows and needs no worker
 * changes. Pair views keep the existing pipeline untouched by projecting the
 * selected pair onto leftText/rightText.
 */

const TRI_PAIRS = { ab: ['a', 'b'], bc: ['b', 'c'], ac: ['a', 'c'] };

function hasAllThreeDocs() {
  return Boolean(state.docs.a.text && state.docs.b.text && state.docs.c.text);
}

function loadedDocCount() {
  return ['a', 'b', 'c'].filter(k => state.docs[k].text).length;
}

function isTriMode() {
  return state.triMode === 'tri' && hasAllThreeDocs();
}

function pairSlots(mode = state.triMode) {
  return TRI_PAIRS[mode] || TRI_PAIRS.ab;
}

function projectDocsToPair() {
  const [ls, rs] = pairSlots();
  const left = state.docs[ls];
  const right = state.docs[rs];
  state.leftText = left.text;
  state.leftName = left.name;
  state.leftFormat = left.format;
  state.rightText = right.text;
  state.rightName = right.name;
  state.rightFormat = right.format;
  state.docSources.left = left.source;
  state.docSources.right = right.source;
}

// Edits change state.rightText; keep the document model in step so switching
// views does not drop them.
function syncDocsFromProjection() {
  const [ls, rs] = pairSlots();
  if (!ls || !rs) return;
  state.docs[ls].text = state.leftText;
  state.docs[rs].text = state.rightText;
}

function autoTriMode() {
  const a = Boolean(state.docs.a.text);
  const b = Boolean(state.docs.b.text);
  const c = Boolean(state.docs.c.text);
  if (a && b && c) return 'tri';
  if (a && b) return 'ab';
  if (b && c) return 'bc';
  if (a && c) return 'ac';
  return 'ab';
}

function buildTriRequest(textA, textB) {
  return {
    leftText: textA || '',
    rightText: textB || '',
    ignoreHeadersFooters: state.ignoreHeadersFooters,
    labels: { typeHf: t('typeHf') },
  };
}

function triRowIsHeaderFooter(row) {
  return Boolean(
    (row.bBlock && row.bBlock.isHeaderFooter) ||
    (row.aBlock && row.aBlock.isHeaderFooter) ||
    (row.cBlock && row.cBlock.isHeaderFooter)
  );
}

function triRowsToItems(rows) {
  return rows
    .filter(row => row.kind !== 'equal' && !triRowIsHeaderFooter(row))
    .map((row, i) => ({
      id: `tri-item-${i + 1}`,
      rowId: row.id,
      row,
      index: i + 1,
      page: row.pageNum,
      ref: row.refCode,
      kind: row.kind,
      transitions: row.transitions,
      type: row.type,
      status: 'open',
      summary: triItemSummary(row),
      summaries: triItemSummaries(row),
    }));
}

function applyTriResult(abResult, bcResult) {
  const model = buildThreeWayModel(abResult.alignedRows, bcResult.alignedRows);
  state.triRows = model.rows;
  state.triItems = triRowsToItems(model.rows);
  state.listItems = state.triItems;
  state.alignedRows = [];
  state.changeRows = [];
  state.hoveredRowId = null;
  state.activeRowId = state.triItems.length ? state.triItems[0].rowId : null;
  state.filteredHfCount = (abResult.filteredHfCount || 0) + (bcResult.filteredHfCount || 0);

  document.body.classList.add('has-docs', 'is-comparing', 'mode-tri');
  const launchpad = document.getElementById('empty-launchpad');
  if (launchpad) launchpad.hidden = true;
  if (triView) triView.hidden = false;

  const heading = document.getElementById('compare-heading');
  if (heading) {
    heading.textContent = formatMsg('triCompareHeading', {
      a: state.docs.a.name,
      b: state.docs.b.name,
      c: state.docs.c.name,
    });
  }

  clearRuler();
  renderTriView();
  updateStepper();
  updateFileLabels();
  updateUndoRedoButtons();
  if (state.searchQuery) applyTriSearch(state.searchQuery);
  announce(
    state.triItems.length === 0
      ? t('announceIdentical')
      : formatMsg('triAnnounceCompared', { n: state.triItems.length })
  );
}

async function runTriComparison(options = {}) {
  if (!hasAllThreeDocs()) {
    if (state.triMode === 'tri') setTriMode(autoTriMode());
    return Promise.resolve();
  }
  const seq = ++compareSeq;
  state.triSeq = seq;
  const reqAB = buildTriRequest(state.docs.a.text, state.docs.b.text);
  const reqBC = buildTriRequest(state.docs.b.text, state.docs.c.text);
  const size = reqAB.leftText.length + reqAB.rightText.length + reqBC.leftText.length + reqBC.rightText.length;

  if (options.sync || size <= SYNC_COMPARE_MAX_CHARS || !canUseDiffWorker()) {
    cancelDiffWorkerJob();
    hideCompareStatus();
    const ab = computeComparison(reqAB);
    const bc = computeComparison(reqBC);
    if (seq !== compareSeq) return;
    applyTriResult(ab, bc);
    return;
  }

  showCompareStatus(seq, 0);
  let ab = null;
  let bc = null;
  try {
    ab = await runComparisonInWorker(reqAB, v => showCompareStatus(seq, v * 0.48));
    if (seq !== compareSeq) return;
    bc = await runComparisonInWorker(reqBC, v => showCompareStatus(seq, 0.48 + v * 0.48));
  } catch (err) {
    if (err && err.cancelled) return Promise.resolve();
    if (seq !== compareSeq) return Promise.resolve();
    ab = computeComparison(reqAB);
    bc = computeComparison(reqBC);
  }
  if (!ab || !bc || seq !== compareSeq) return;
  applyTriResult(ab, bc);
  showCompareDone(seq, true);
}

let reorderSelected = null;
let reorderDrag = null;

function swapDocSlots(first, second) {
  if (!first || !second || first === second) return false;
  const doc = state.docs[first];
  state.docs[first] = state.docs[second];
  state.docs[second] = doc;
  return true;
}

function afterDocOrderChange(messageKey) {
  resetEditHistory();
  resetReviews();
  if (!document.body.classList.contains('is-comparing')) {
    updateFileLabels();
    updateLandingSlots();
    updateLandingCompareButton();
    renderReorderPanel();
    if (messageKey && typeof showToast === 'function') showToast(t(messageKey));
    return;
  }
  if (isTriMode()) runTriComparison();
  else {
    projectDocsToPair();
    runComparison({ forcePair: true });
  }
  updateFileLabels();
  renderReorderPanel();
  if (messageKey && typeof showToast === 'function') showToast(t(messageKey));
}

function swapDocuments() {
  if (isTriMode()) {
    openReorderPanel();
    return;
  }
  const [left, right] = pairSlots();
  if (swapDocSlots(left, right)) afterDocOrderChange('toastSwappedPair');
}

function reorderDocName(slot) {
  const doc = state.docs[slot];
  return doc.name || (slot === 'a' ? t('noFileLeft') : slot === 'b' ? t('noFileMiddle') : t('noFileRight'));
}

function renderReorderPanel() {
  const pop = document.getElementById('reorder-pop');
  const list = document.getElementById('reorder-list');
  if (!pop || !list || pop.hidden) return;
  if (!hasAllThreeDocs()) {
    closeReorderPanel();
    return;
  }
  list.innerHTML = ['a', 'b', 'c']
    .map((slot, i) => {
      const letter = 'ABC'[i];
      const selected = reorderSelected === slot;
      const cls = 'reorder-card' + (selected ? ' is-selected' : '');
      const label = escapeHtml(letter + ': ' + reorderDocName(slot));
      const name = escapeHtml(reorderDocName(slot));
      const grip = '<svg class="icon" viewBox="0 0 24 24"><circle cx="9" cy="6" r="1"/><circle cx="9" cy="12" r="1"/><circle cx="9" cy="18" r="1"/><circle cx="15" cy="6" r="1"/><circle cx="15" cy="12" r="1"/><circle cx="15" cy="18" r="1"/></svg>';
      return '<button type="button" class="' + cls + '" draggable="true" data-reorder-slot="' + slot + '" aria-pressed="' + selected + '" aria-label="' + label + '"><span class="reorder-letter">' + letter + '</span><span class="reorder-name">' + name + '</span><span class="reorder-grip" aria-hidden="true">' + grip + '</span></button>';
    })
    .join('');
}

function openReorderPanel() {
  const pop = document.getElementById('reorder-pop');
  if (!pop || !hasAllThreeDocs()) return;
  pop.hidden = false;
  const trigger = document.getElementById('btn-swap-quick');
  if (trigger) trigger.setAttribute('aria-expanded', 'true');
  reorderSelected = null;
  renderReorderPanel();
  requestAnimationFrame(() => {
    const first = document.querySelector('#reorder-list .reorder-card');
    if (first) first.focus();
  });
}

function closeReorderPanel(returnFocus = false) {
  const pop = document.getElementById('reorder-pop');
  if (!pop || pop.hidden) return;
  pop.hidden = true;
  reorderSelected = null;
  reorderDrag = null;
  const trigger = document.getElementById('btn-swap-quick');
  if (trigger) trigger.setAttribute('aria-expanded', 'false');
  if (returnFocus && trigger) trigger.focus();
}

function toggleReorderPanel() {
  const pop = document.getElementById('reorder-pop');
  if (!pop) return;
  if (pop.hidden) openReorderPanel();
  else closeReorderPanel(true);
}

function refreshReorderPanel() {
  const pop = document.getElementById('reorder-pop');
  if (pop && !pop.hidden) renderReorderPanel();
}

function bindReorderPanel() {
  const list = document.getElementById('reorder-list');
  if (list) {
    list.addEventListener('click', e => {
      const card = e.target.closest('[data-reorder-slot]');
      if (!card) return;
      const slot = card.getAttribute('data-reorder-slot');
      if (!reorderSelected) {
        reorderSelected = slot;
        renderReorderPanel();
        const again = document.querySelector('#reorder-list [data-reorder-slot="' + slot + '"]');
        if (again) again.focus();
        return;
      }
      const first = reorderSelected;
      reorderSelected = null;
      if (first === slot) {
        renderReorderPanel();
        return;
      }
      if (swapDocSlots(first, slot)) afterDocOrderChange('toastReordered');
      else renderReorderPanel();
    });

    list.addEventListener('dragstart', e => {
      const card = e.target.closest('[data-reorder-slot]');
      if (!card) return;
      reorderDrag = card.getAttribute('data-reorder-slot');
      card.classList.add('is-dragging');
      if (e.dataTransfer) {
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', reorderDrag);
      }
    });
    list.addEventListener('dragover', e => {
      const card = e.target.closest('[data-reorder-slot]');
      if (!card) return;
      e.preventDefault();
      list.querySelectorAll('.reorder-card.is-drag-over').forEach(el => el.classList.remove('is-drag-over'));
      card.classList.add('is-drag-over');
    });
    list.addEventListener('dragleave', e => {
      const card = e.target.closest('[data-reorder-slot]');
      if (card) card.classList.remove('is-drag-over');
    });
    list.addEventListener('drop', e => {
      const card = e.target.closest('[data-reorder-slot]');
      if (!card) return;
      e.preventDefault();
      const from = reorderDrag || (e.dataTransfer && e.dataTransfer.getData('text/plain'));
      const to = card.getAttribute('data-reorder-slot');
      reorderDrag = null;
      list.querySelectorAll('.reorder-card').forEach(el => el.classList.remove('is-dragging', 'is-drag-over'));
      if (swapDocSlots(from, to)) afterDocOrderChange('toastReordered');
    });
    list.addEventListener('dragend', () => {
      reorderDrag = null;
      list.querySelectorAll('.reorder-card').forEach(el => el.classList.remove('is-dragging', 'is-drag-over'));
    });
  }

  const closeBtn = document.getElementById('btn-reorder-close');
  if (closeBtn) closeBtn.addEventListener('click', () => closeReorderPanel(true));
  const pop = document.getElementById('reorder-pop');
  if (pop) {
    pop.addEventListener('keydown', e => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        closeReorderPanel(true);
      }
    });
  }
  document.addEventListener('pointerdown', e => {
    if (!pop || pop.hidden) return;
    if (pop.contains(e.target)) return;
    if (e.target.closest && e.target.closest('#btn-swap-quick')) return;
    closeReorderPanel(false);
  });
}

bindReorderPanel();

function setTriMode(mode, opts = {}) {
  if (!opts.auto) state.triModeChosen = true;
  let next = mode;
  if (next === 'tri' && !hasAllThreeDocs()) next = autoTriMode();
  if (next !== 'tri' && !TRI_PAIRS[next]) next = 'ab';
  state.triMode = next;
  const tri = next === 'tri';
  document.body.classList.toggle('mode-tri', tri);
  const filesWrap = document.getElementById('files-wrap');
  if (filesWrap) filesWrap.classList.toggle('show-middle', tri);
  if (triView) triView.hidden = !tri;
  let pending;
  if (tri) {
    if (typeof isPhoneWidth === 'function' && isPhoneWidth()) setViewMode('inline');
    state.activeRowId = null;
    pending = runTriComparison();
  } else {
    state.triRows = [];
    state.triItems = [];
    state.listItems = [];
    projectDocsToPair();
    resetReviews();
    resetEditHistory();
    pending = runComparison({ forcePair: true });
  }
  // Update the controls immediately; the comparison itself may finish asynchronously.
  document.body.classList.toggle('tri-available', hasAllThreeDocs());
  updateTriModeUI();
  return pending;
}

function setTriLayer(layer, on) {
  if (layer !== 'ab' && layer !== 'bc') return;
  state.triLayers[layer] = Boolean(on);
  updateTriModeUI();
}

function setTriFilter(value) {
  if (!['all', 'ab', 'bc'].includes(value)) value = 'all';
  state.triFilter = value;
  document.querySelectorAll('[data-tri-filter]').forEach(btn => {
    const on = btn.getAttribute('data-tri-filter') === value;
    btn.classList.toggle('is-on', on);
    btn.setAttribute('aria-pressed', String(on));
  });
  // The three-way list only exists in the three-way view; after closing a version the
  // sidebar already belongs to the two-version view and must not be rendered twice.
  if (!isTriMode()) {
    updateStepper();
    return;
  }
  renderTriSidebar();
  const visible = getFilteredListItems();
  if (visible.length && !visible.some(item => item.rowId === state.activeRowId)) {
    selectTriRow(visible[0].rowId, false, false, { itemId: visible[0].id });
  }
  updateStepper();
}

document.querySelectorAll('[data-tri-mode]').forEach(btn => {
  btn.addEventListener('click', () => setTriMode(btn.getAttribute('data-tri-mode')));
});

['tri', 'ab', 'bc', 'ac'].forEach(mode => {
  const btn = document.getElementById(`btn-tri-mode-${mode}`);
  if (btn) btn.addEventListener('click', () => setTriMode(mode));
});

['ab', 'bc'].forEach(layer => {
  const btn = document.getElementById(`btn-layer-${layer}`);
  if (btn) {
    btn.addEventListener('click', () => setTriLayer(layer, !state.triLayers[layer]));
  }
});

document.querySelectorAll('[data-tri-filter]').forEach(btn => {
  btn.addEventListener('click', () => setTriFilter(btn.getAttribute('data-tri-filter')));
});

if (triDoc) {
  triDoc.addEventListener('click', e => {
    if (e.target.closest('a')) return;
    const target = e.target.closest('[data-row-id]');
    if (!target) return;
    const sel = window.getSelection && window.getSelection();
    if (sel && !sel.isCollapsed) return;
    selectTriRow(target.getAttribute('data-row-id'), true, false);
    announceTriActiveChange();
  });
}

updateTriModeUI();
