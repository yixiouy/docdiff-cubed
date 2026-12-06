/* ── Three-way export ─────────────────────────────────────────────────────
 * The pair report is built from state.alignedRows; the three-way model has its
 * own rows (state.triRows) and its own change list (state.triItems), so it gets
 * its own builders. Word stays per pair: Word has one linear revision history,
 * so "all three versions in one tracked file" cannot be expressed reliably.
 * A→B and B→C are the two steps, A→C is the net change.
 *
 * Everything here is synchronous and read-only: the pair Word export briefly
 * projects a pair onto the pair state, builds the file and restores the state
 * before returning, so nothing on screen changes.
 */

const TRI_REPORT_CSS = `
table.tri { table-layout: fixed; }
table.tri th, table.tri td { width: 33.333%; }
table.tri td { vertical-align: top; }
table.tri tr.pg th { background: var(--card); color: var(--muted); font-size: .8rem; font-weight: 600; text-align: left; letter-spacing: .02em; text-transform: none; }
.onlyb { color: var(--mod); background: rgba(245, 158, 11, .16); border-bottom: 1px dotted var(--mod); border-radius: 2px; padding: 0 2px; }
.restored { color: #1d4ed8; background: rgba(59, 130, 246, .12); border-radius: 2px; padding: 0 2px; }
td .none { color: var(--muted); }
.tri-legend { font-size: .85rem; color: var(--muted); margin: 8px 0 16px; line-height: 1.5; }
.tri-legend span { display: block; }
@media (max-width: 720px) {
  table.tri th, table.tri td { width: auto; }
  table.tri, table.tri thead, table.tri tbody, table.tri tr, table.tri th, table.tri td { display: block; }
  table.tri thead { display: none; }
  table.tri td { border-bottom: 1px solid var(--line); }
  table.tri td::before { content: attr(data-col); display: block; font-size: .75rem; color: var(--muted); font-weight: 600; }
}
`;

function triVersionName(slot) {
  return state.docs[slot].name || t(slot === 'a' ? 'noFileLeft' : slot === 'b' ? 'noFileMiddle' : 'noFileRight');
}

function triVersionLabel(slot) {
  return t(slot === 'a' ? 'triExportVersionA' : slot === 'b' ? 'triExportVersionB' : 'triExportVersionC');
}

function triReportTitle() {
  return formatMsg('triReportTitle', { a: triVersionName('a'), b: triVersionName('b'), c: triVersionName('c') });
}

/** "C_v3_vs_B_v2_vs_A_v1": newest first, like the pair file names. */
function triReportBaseName() {
  const names = ['c', 'b', 'a'].map(slot => sanitizeFileNamePart(state.docs[slot].name));
  const filled = names.filter(Boolean);
  return filled.length ? filled.join('_vs_') : 'DocDiff';
}

function triReportFileName(suffixKey, ext) {
  const name = `${triReportBaseName()}_${sanitizeFileNamePart(t(suffixKey), 'Report')}`;
  const chars = Array.from(name);
  const capped = chars.length > 140 ? chars.slice(0, 140).join('') : name;
  return `${capped.replace(/[._\-]+$/, '')}.${ext}`;
}

function triChangeCounts(items = state.triItems || []) {
  const out = { total: items.length, ab: 0, bc: 0, both: 0 };
  for (const item of items) {
    const layers = item.transitions || [];
    if (layers.includes('ab')) out.ab++;
    if (layers.includes('bc')) out.bc++;
    if (layers.includes('ab') && layers.includes('bc')) out.both++;
  }
  return out;
}

function triBadgeText(kind) {
  const def = typeof TRI_BADGE !== 'undefined' ? TRI_BADGE[kind] : null;
  return def ? t(def.label) || def.fallback : '';
}

function triRowRef(row, n) {
  return row.refCode || `#${n}`;
}

/** Rows of the report body; honours the "changes only" filter like the pair report. */
function triExportRows() {
  const rows = state.triRows || [];
  return state.onlyChanges ? rows.filter(row => row.kind !== 'equal') : rows;
}

function triReportCellHtml(row, side) {
  const segments = (row.segments && row.segments[side]) || [];
  if (!segments.length) return '<span class="none">–</span>';
  return segments
    .map(seg => {
      const text = escapeHtml(cleanExportText(seg.text));
      if (!text) return '';
      if (side === 'a') return seg.kind === 'del' ? `<del>${text}</del>` : text;
      if (side === 'b') {
        if (seg.kind === 'ab-ins') return `<ins>${text}</ins>`;
        if (seg.kind === 'bc-del') return `<del>${text}</del>`;
        if (seg.kind === 'both') return `<span class="onlyb">${text}</span>`;
        return text;
      }
      if (seg.kind === 'ins') return `<ins>${text}</ins>`;
      if (seg.kind === 'restored') return `<span class="restored">${text}</span>`;
      return text;
    })
    .join('');
}

/** Markdown cell: inline HTML keeps the four states apart without ambiguous nesting. */
function triMarkdownCell(row, side) {
  const segments = (row.segments && row.segments[side]) || [];
  if (!segments.length) return '–';
  return segments
    .map(seg => {
      const text = escapeMarkdownInline(cleanExportText(seg.text).replace(/\s*\n\s*/g, ' '));
      if (!text.trim()) return text;
      if (side === 'a') return seg.kind === 'del' ? `<del>${text}</del>` : text;
      if (side === 'b') {
        if (seg.kind === 'ab-ins') return `<ins>${text}</ins>`;
        if (seg.kind === 'bc-del') return `<del>${text}</del>`;
        if (seg.kind === 'both') return `<mark>${text}</mark>`;
        return text;
      }
      if (seg.kind === 'ins') return `<ins>${text}</ins>`;
      if (seg.kind === 'restored') return `<u>${text}</u>`;
      return text;
    })
    .join('');
}

function triItemSummaryText(item) {
  return (item.summaries || []).map(s => s.text).filter(Boolean).join(' · ') || item.summary || '';
}

/* ── HTML report ─────────────────────────────────────────────────────────── */

function buildTriReportHtml(date = new Date()) {
  const items = state.triItems || [];
  const counts = triChangeCounts(items);
  const rows = triExportRows();
  const anchorIndex = new Map(items.map((item, i) => [item.rowId, i + 1]));
  const anchorUsed = new Set();
  const anchorFor = row => {
    const n = anchorIndex.get(row.id);
    if (!n || anchorUsed.has(n)) return '';
    anchorUsed.add(n);
    return ` id="c${n}"`;
  };

  const changeListHtml = items.length
    ? `<table>
<caption>${escapeHtml(t('triExportChangeListCaption'))}</caption>
<thead><tr><th scope="col">#</th><th scope="col">${escapeHtml(t('exportColRef'))}</th><th scope="col">${escapeHtml(t('pageShort'))}</th><th scope="col">${escapeHtml(t('exportColType'))}</th><th scope="col">${escapeHtml(t('exportColChange'))}</th></tr></thead>
<tbody>
${items
  .map((item, i) => {
    const n = i + 1;
    const ref = triRowRef(item.row, n);
    const refHtml = anchorIndex.get(item.rowId) === n ? `<a href="#c${n}">${escapeHtml(ref)}</a>` : escapeHtml(ref);
    const badge = triBadgeText(item.kind);
    return `<tr><td class="num">${n}</td><td class="ref">${refHtml}</td><td class="num">${escapeHtml(String(item.page || 1))}</td><td><span class="badge modified">${escapeHtml(badge)}</span></td><td>${escapeHtml(triItemSummaryText(item))}</td></tr>`;
  })
  .join('\n')}
</tbody>
</table>`
    : `<p class="empty">${escapeHtml(t('exportNoChanges'))}</p>`;

  let bodyHtml = '';
  let lastPage = null;
  for (const row of rows) {
    const page = row.pageNum || 1;
    if (page !== lastPage) {
      bodyHtml += `<tr class="pg"><th colspan="3" scope="colgroup">${escapeHtml(t('pageLabel'))} ${page}</th></tr>`;
      lastPage = page;
    }
    const rowCls = triRowIsHeaderFooter(row) ? ' class="hf"' : '';
    bodyHtml += `<tr${rowCls}${anchorFor(row)}><td data-col="A">${row.aBlock ? triReportCellHtml(row, 'a') : '<span class="none">–</span>'}</td><td data-col="B">${row.bBlock ? triReportCellHtml(row, 'b') : '<span class="none">–</span>'}</td><td data-col="C">${row.cBlock ? triReportCellHtml(row, 'c') : '<span class="none">–</span>'}</td></tr>`;
  }
  if (!rows.length) bodyHtml = `<tr><td colspan="3"><span class="empty">${escapeHtml(t('exportNoChanges'))}</span></td></tr>`;

  const csp =
    "default-src 'none'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

  return `<!DOCTYPE html>
<html lang="${state.lang === 'de' ? 'de' : 'en'}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="${csp}">
<meta name="referrer" content="no-referrer">
<meta name="color-scheme" content="light dark">
<meta name="generator" content="Doc Diff">
<title>${escapeHtml(triReportTitle())}</title>
<style>${REPORT_CSS}${TRI_REPORT_CSS}</style>
</head>
<body class="report-tri">
<header>
<h1>${escapeHtml(triReportTitle())}</h1>
<dl class="meta">
<dt>${escapeHtml(triVersionLabel('a'))}</dt><dd>${escapeHtml(triVersionName('a'))}</dd>
<dt>${escapeHtml(triVersionLabel('b'))}</dt><dd>${escapeHtml(triVersionName('b'))}</dd>
<dt>${escapeHtml(triVersionLabel('c'))}</dt><dd>${escapeHtml(triVersionName('c'))}</dd>
<dt>${escapeHtml(t('exportLabelCreated'))}</dt><dd><time datetime="${date.toISOString()}">${escapeHtml(formatExportDate(date))}</time></dd>
<dt>${escapeHtml(t('exportLabelScope'))}</dt><dd>${escapeHtml(state.onlyChanges ? t('exportScopeChanges') : t('exportScopeFull'))}</dd>
<dt>${escapeHtml(t('exportLabelHf'))}</dt><dd>${escapeHtml(state.ignoreHeadersFooters ? t('exportHfIgnored') : t('exportHfIncluded'))}</dd>
</dl>
</header>
<main>
<section aria-labelledby="summary">
<h2 id="summary">${escapeHtml(t('exportSummaryHeading'))}</h2>
<ul class="counts">
<li><strong>${counts.total}</strong><span>${escapeHtml(t('exportCountTotal'))}</span></li>
<li><strong>${counts.ab}</strong><span>${escapeHtml(t('triCountAB'))}</span></li>
<li><strong>${counts.bc}</strong><span>${escapeHtml(t('triCountBC'))}</span></li>
<li><strong>${counts.both}</strong><span>${escapeHtml(t('triCountBoth'))}</span></li>
</ul>
</section>
<section aria-labelledby="changes">
<h2 id="changes">${escapeHtml(t('exportChangesHeading'))}</h2>
${changeListHtml}
</section>
<section aria-labelledby="three">
<h2 id="three">${escapeHtml(t('triReportDocHeading'))}</h2>
<div class="tri-legend">
<span><strong>A</strong> — ${escapeHtml(t('triLegendA'))}</span>
<span><strong>B</strong> — ${escapeHtml(t('triLegendB'))}</span>
<span><strong>C</strong> — ${escapeHtml(t('triLegendC'))}</span>
</div>
<table class="tri">
<thead><tr><th scope="col">A · ${escapeHtml(triVersionName('a'))}</th><th scope="col">B · ${escapeHtml(triVersionName('b'))}</th><th scope="col">C · ${escapeHtml(triVersionName('c'))}</th></tr></thead>
<tbody>
${bodyHtml}
</tbody>
</table>
</section>
</main>
<footer>${escapeHtml(t('exportFooterNote'))}</footer>
</body>
</html>
`;
}

/* ── Markdown report ─────────────────────────────────────────────────────── */

function buildTriMarkdown(date = new Date()) {
  const items = state.triItems || [];
  const counts = triChangeCounts(items);
  const rows = triExportRows();
  const md = text => escapeMarkdownInline(text);
  const lines = [
    `# ${md(triReportTitle())}`,
    '',
    `| ${md(t('exportLabelDetail'))} | |`,
    '| --- | --- |',
    `| ${md(triVersionLabel('a'))} | ${md(triVersionName('a'))} |`,
    `| ${md(triVersionLabel('b'))} | ${md(triVersionName('b'))} |`,
    `| ${md(triVersionLabel('c'))} | ${md(triVersionName('c'))} |`,
    `| ${md(t('exportLabelCreated'))} | ${md(formatExportDate(date))} |`,
    `| ${md(t('exportLabelChanges'))} | ${counts.total} · ${md(t('triCountAB'))}: ${counts.ab} · ${md(t('triCountBC'))}: ${counts.bc} · ${md(t('triCountBoth'))}: ${counts.both} |`,
    `| ${md(t('exportLabelScope'))} | ${md(state.onlyChanges ? t('exportScopeChanges') : t('exportScopeFull'))} |`,
    `| ${md(t('exportLabelHf'))} | ${md(state.ignoreHeadersFooters ? t('exportHfIgnored') : t('exportHfIncluded'))} |`,
    '',
    `## ${md(t('exportChangesHeading'))}`,
    '',
  ];

  if (items.length) {
    lines.push(
      `| # | ${md(t('exportColRef'))} | ${md(t('pageShort'))} | ${md(t('exportColType'))} | ${md(t('exportColChange'))} |`,
      '| ---: | --- | ---: | --- | --- |'
    );
    items.forEach((item, i) => {
      lines.push(
        `| ${i + 1} | ${md(triRowRef(item.row, i + 1))} | ${item.page || 1} | ${md(triBadgeText(item.kind))} | ${escapeMarkdownTableCell(md(triItemSummaryText(item)))} |`
      );
    });
  } else {
    lines.push(md(t('exportNoChanges')));
  }

  lines.push(
    '',
    `## ${md(t('triReportDocHeading'))}`,
    '',
    `> **A** — ${md(t('triLegendA'))}  `,
    `> **B** — ${md(t('triLegendB'))}  `,
    `> **C** — ${md(t('triLegendC'))}`,
    '',
    `| ${md(t('exportColRef'))} | A | B | C |`,
    '| --- | --- | --- | --- |'
  );
  rows.forEach((row, i) => {
    lines.push(
      `| ${escapeMarkdownTableCell(md(triRowRef(row, i + 1)))} | ${escapeMarkdownTableCell(triMarkdownCell(row, 'a'))} | ${escapeMarkdownTableCell(triMarkdownCell(row, 'b'))} | ${escapeMarkdownTableCell(triMarkdownCell(row, 'c'))} |`
    );
  });
  if (!rows.length) lines.push(`| | ${md(t('exportNoChanges'))} | | |`);

  lines.push('', '---', '', `*${md(t('exportFooterNote'))}*`, '');
  return lines.join('\n');
}

/* ── Final version C (text / clipboard) ──────────────────────────────────── */

function triFinalText() {
  return parseIntoBlocks(state.docs.c.text || '')
    .filter(block => !block.isHeaderFooter && block.kind !== 'hf' && !isInternalMarkerLine(block.text))
    .map(block => cleanExportText(block.text).trim())
    .filter(Boolean)
    .join('\n\n');
}

function copyTriFinalText() {
  const text = triFinalText();
  const flashCopied = () => {
    if (typeof showToast === 'function') showToast(t('toastCopied'));
  };
  if (typeof navigator !== 'undefined' && navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(text).then(flashCopied, () => {
      if (typeof showToast === 'function') showToast(t('toastCopyFailed'));
    });
    return;
  }
  if (typeof copyFinalTextToClipboard === 'function') {
    // Fallback path: same legacy copy, but with C's text.
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    let ok = false;
    try {
      ok = document.execCommand('copy') === true;
    } catch (e) {
      ok = false;
    } finally {
      document.body.removeChild(ta);
    }
    if (ok) flashCopied();
  }
}

/* ── Print / PDF ─────────────────────────────────────────────────────────── */

function triPrintHeadHtml(date) {
  const counts = triChangeCounts();
  return `<header class="pv-head">
      <div class="pv-title">${escapeHtml(triReportTitle())}</div>
      <div class="pv-meta">
        <span><strong>${escapeHtml(triVersionLabel('a'))}:</strong> ${escapeHtml(triVersionName('a'))}</span>
        <span><strong>${escapeHtml(triVersionLabel('b'))}:</strong> ${escapeHtml(triVersionName('b'))}</span>
        <span><strong>${escapeHtml(triVersionLabel('c'))}:</strong> ${escapeHtml(triVersionName('c'))}</span>
        <span><strong>${escapeHtml(t('exportLabelCreated'))}:</strong> ${escapeHtml(formatExportDate(date))}</span>
      </div>
      <div class="pv-meta">
        <span>${escapeHtml(formatMsg('triExportCountsFmt', { total: counts.total, ab: counts.ab, bc: counts.bc, both: counts.both }))}</span>
        <span>${escapeHtml(state.onlyChanges ? t('exportScopeChanges') : t('exportScopeFull'))}</span>
      </div>
      <div class="pv-legend">${escapeHtml(t('triLegendShort'))}</div>
    </header>`;
}

function buildTriPrintHtml(date = new Date(), layout = 'columns') {
  const rows = triExportRows();
  const head = triPrintHeadHtml(date);
  if (!rows.length) return `${head}<p class="pv-empty-note">${escapeHtml(t('exportNoChanges'))}</p>`;

  const groups = [];
  let current = null;
  for (const row of rows) {
    const page = row.pageNum || 1;
    if (!current || current.page !== page) {
      current = { page, rows: [] };
      groups.push(current);
    }
    current.rows.push(row);
  }
  const totalPages = Math.max(1, ...groups.map(g => g.page));

  if (layout === 'stack') {
    const dup = typeof TRI_INLINE_DUPLICATE !== 'undefined' ? TRI_INLINE_DUPLICATE : {};
    const body = groups
      .map(group => {
        const pageHead = `<div class="pv-page-head3">${escapeHtml(t('pageLabel'))} ${group.page} ${escapeHtml(t('pageOf'))} ${totalPages}</div>`;
        const lines = group.rows
          .map(row => {
            const d = dup[row.kind] || {};
            const parts = [];
            // An unchanged paragraph is printed once, without a version letter: the letter
            // would suggest that only that version contains it.
            const line = (side, block) => {
              if (!block) return;
              const label = row.kind === 'equal' ? '' : `<span class="pv-tri-ver">${side.toUpperCase()}</span>`;
              parts.push(label + triReportCellHtml(row, side));
            };
            if (row.aBlock && !d.a) line('a', row.aBlock);
            if (row.bBlock && !d.b) line('b', row.bBlock);
            if (row.cBlock && !d.c) line('c', row.cBlock);
            if (!parts.length) return '';
            const badge = triBadgeText(row.kind);
            const tag = badge ? `<span class="pv-tag">${escapeHtml(badge)}</span>` : '';
            return `<div class="pv-row pv-tri-line">${tag}${parts.map(p => `<div class="pv-tri-ver-line">${p}</div>`).join('')}</div>`;
          })
          .join('');
        return pageHead + lines;
      })
      .join('');
    return `${head}<main class="pv-body pv-tri-stack">${body}</main>`;
  }

  const thead = `<thead><tr><th scope="col">A · ${escapeHtml(triVersionName('a'))}</th><th scope="col">B · ${escapeHtml(triVersionName('b'))}</th><th scope="col">C · ${escapeHtml(triVersionName('c'))}</th></tr></thead>`;
  const body = groups
    .map(
      group =>
        `<tbody><tr class="pv-page-head"><th colspan="3" scope="colgroup">${escapeHtml(t('pageLabel'))} ${group.page} ${escapeHtml(t('pageOf'))} ${totalPages}</th></tr>${group.rows
          .map(row => {
            const cell = (side, block) =>
              block ? `<td class="pv-cell">${triReportCellHtml(row, side)}</td>` : '<td class="pv-cell pv-empty"></td>';
            return `<tr class="pv-row${triRowIsHeaderFooter(row) ? ' hf' : ''}">${cell('a', row.aBlock)}${cell('b', row.bBlock)}${cell('c', row.cBlock)}</tr>`;
          })
          .join('')}</tbody>`
    )
    .join('');
  return `${head}<main class="pv-body pv-mode-split"><table class="pv-table pv-tri-table">${thead}${body}</table></main>`;
}

function startTriPrint(layout) {
  if (!state.triRows.length) return;
  requestedTriLayout = layout === 'stack' ? 'stack' : 'columns';
  preparePrintView();
  window.print();
}

/* ── Word with tracked changes, per pair ─────────────────────────────────── */

/**
 * Builds a tracked-changes Word file for one pair. The pair is projected onto
 * the pair state only for the duration of the synchronous build; the three-way
 * view is untouched afterwards.
 */
async function exportTriPairWord(pair) {
  const slots = TRI_PAIRS[pair];
  if (!slots) return false;
  const leftDoc = state.docs[slots[0]];
  const rightDoc = state.docs[slots[1]];
  if (!leftDoc.text || !rightDoc.text) return false;

  const date = new Date();
  const request = {
    leftText: leftDoc.text,
    rightText: rightDoc.text,
    ignoreHeadersFooters: state.ignoreHeadersFooters,
    labels: { typeHf: t('typeHf') },
  };
  const result = computeComparison(request);
  let bytes = null;

  // A .docx as the newer version keeps its own formatting, exactly like the pair export.
  const source =
    rightDoc.format === 'DOCX' && rightDoc.source && rightDoc.source.bytes
      ? { name: rightDoc.name, bytes: rightDoc.source.bytes, importedText: rightDoc.text }
      : null;
  if (source) {
    try {
      bytes = await buildDocxFromSource(source, parseIntoBlocks(rightDoc.text), result.alignedRows, 'tracked', date);
    } catch (err) {
      bytes = null;
      if (typeof console !== 'undefined') console.warn('Doc Diff: three-way Word export fell back to a generated document:', err && err.message);
    }
  }

  if (!bytes) {
    // Generated document: the pair has to sit in the pair state while it is built. The
    // build is synchronous, so the three-way view is restored before this function returns.
    const snapshot = {
      leftText: state.leftText,
      leftName: state.leftName,
      leftFormat: state.leftFormat,
      rightText: state.rightText,
      rightName: state.rightName,
      rightFormat: state.rightFormat,
      docSources: { ...state.docSources },
      alignedRows: state.alignedRows,
      changeRows: state.changeRows,
      listItems: state.listItems,
      rightAllBlocks: state.rightAllBlocks,
      filteredHfCount: state.filteredHfCount,
    };
    state.leftText = leftDoc.text;
    state.leftName = leftDoc.name;
    state.leftFormat = leftDoc.format;
    state.rightText = rightDoc.text;
    state.rightName = rightDoc.name;
    state.rightFormat = rightDoc.format;
    state.docSources = { left: leftDoc.source, right: rightDoc.source };
    state.alignedRows = result.alignedRows;
    state.changeRows = result.alignedRows.filter(row => row.type !== 'equal');
    state.listItems = [];
    state.rightAllBlocks = result.allRightBlocks;
    state.filteredHfCount = result.filteredHfCount;
    try {
      bytes = buildGeneratedDocx('tracked', date);
    } catch (err) {
      bytes = null;
      if (typeof console !== 'undefined') console.warn('Doc Diff: three-way Word export failed:', err && err.message);
    } finally {
      Object.assign(state, snapshot);
    }
  }
  if (!bytes) return false;

  const base = [sanitizeFileNamePart(rightDoc.name), sanitizeFileNamePart(leftDoc.name)]
    .filter(Boolean)
    .join('_vs_') || 'DocDiff';
  const filename = `${base}_${sanitizeFileNamePart(t('exportFileRedline'), 'Redline')}.docx`;
  downloadBlob(bytes, DOCX_MIME, filename);
  if (typeof showToast === 'function') showToast(tf('toastWord', { name: filename }));
  return true;
}

/* ── Dispatch ────────────────────────────────────────────────────────────── */

function handleTriExportAction(type) {
  const date = new Date();
  switch (type) {
    case 'tri-html':
      downloadWithToast(buildTriReportHtml(date), 'text/html;charset=utf-8', triReportFileName('triExportFileReport', 'html'), 'toastHtml');
      return true;
    case 'tri-md':
      downloadWithToast(buildTriMarkdown(date), 'text/markdown;charset=utf-8', triReportFileName('triExportFileReport', 'md'), 'toastMd');
      return true;
    case 'tri-pdf-columns':
      startTriPrint('columns');
      return true;
    case 'tri-pdf-stack':
      startTriPrint('stack');
      return true;
    case 'tri-txt': {
      const base = sanitizeFileNamePart(state.docs.c.name, 'DocDiff', 100);
      const filename = `${base}_${sanitizeFileNamePart(t('exportFileFinal'), 'Final')}.txt`;
      downloadWithToast(`${triFinalText()}\n`, 'text/plain;charset=utf-8', filename, 'toastTxt');
      return true;
    }
    case 'tri-copy':
      copyTriFinalText();
      return true;
    case 'tri-word-ab':
      return exportTriPairWord('ab');
    case 'tri-word-bc':
      return exportTriPairWord('bc');
    case 'tri-word-ac':
      return exportTriPairWord('ac');
    default:
      return false;
  }
}

/** The export menu shows the pair groups or the three-way groups, never both. */
function applyExportScope() {
  const tri = document.body.classList.contains('mode-tri');
  document.querySelectorAll('#export-menu [data-scope]').forEach(el => {
    el.hidden = (el.getAttribute('data-scope') === 'tri') !== tri;
  });
}

if (typeof applyExportScope === 'function') applyExportScope();
