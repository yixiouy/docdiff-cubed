/* ── Import errors & notices ───────────────────────────────────────────── */

// Error with a translatable message key (shown to the user instead of a raw exception).
class ImportError extends Error {
  constructor(messageKey, detail = '') {
    super(messageKey);
    this.messageKey = messageKey;
    this.detail = detail;
  }
}

function describeImportError(err) {
  if (err && err.messageKey) return `${t(err.messageKey)}${err.detail ? ` ${err.detail}` : ''}`;
  return (err && err.message) || String(err);
}

// Accessible, bilingual notice region (role="alert") for import errors and warnings.
const importNotice = (() => {
  const el = document.createElement('div');
  el.id = 'import-notice';
  el.className = 'import-notice';
  el.setAttribute('role', 'alert');
  el.setAttribute('aria-live', 'assertive');
  el.hidden = true;
  const msg = document.createElement('p');
  msg.className = 'import-notice-msg';
  const close = document.createElement('button');
  close.type = 'button';
  close.className = 'import-notice-close';
  close.textContent = '×';
  close.addEventListener('click', () => {
    const hadFocus = el.contains(document.activeElement);
    clearImportNotice();
    if (hadFocus) restoreFocusAfterNotice();
  });
  el.append(msg, close);
  document.body.appendChild(el);
  return { el, msg, close, returnFocus: null };
})();

// Closing the notice from the keyboard must not drop focus to <body>: go back to the control
// that was focused when the notice appeared, or to the start of the current view.
function restoreFocusAfterNotice() {
  const prev = importNotice.returnFocus;
  importNotice.returnFocus = null;
  if (prev && prev.isConnected && prev !== document.body && prev.getClientRects().length) {
    prev.focus();
    if (document.activeElement === prev) return;
  }
  const fallback = document.body.classList.contains('is-comparing')
    ? state.viewMode === 'inline'
      ? paneUnified
      : paneRight
    : document.getElementById('landing-title');
  if (fallback) fallback.focus({ preventScroll: true });
}

function showImportNotice(message, kind = 'error') {
  const active = document.activeElement;
  if (active && !importNotice.el.contains(active)) importNotice.returnFocus = active;
  importNotice.msg.textContent = message;
  importNotice.close.setAttribute('aria-label', t('noticeClose'));
  importNotice.el.classList.toggle('is-warning', kind === 'warning');
  importNotice.el.hidden = false;
}

function clearImportNotice() {
  importNotice.el.hidden = true;
  importNotice.msg.textContent = '';
}

/* ── PDF ───────────────────────────────────────────────────────────────── */

async function extractPdfText(arrayBuffer) {
  await ensurePdfJsWorker();
  // PDF.js errors are English and technical ("No password given", "Invalid PDF structure"):
  // map them to clear, translated messages. A page that cannot be read fails the whole file
  // rather than silently dropping its text from the comparison.
  const pages = [];
  const task = window.pdfjsLib.getDocument({ data: arrayBuffer, isEvalSupported: false });
  try {
    const pdf = await task.promise;
    for (let pageNum = 1; pageNum <= pdf.numPages; pageNum++) {
      const page = await pdf.getPage(pageNum);
      try {
        const textContent = await page.getTextContent();
        pages.push(buildPdfPageLines(textContent.items, page.view));
      } finally { page.cleanup(); }
    }
  } catch (err) {
    if (err instanceof ImportError) throw err;
    throw new ImportError(err && err.name === 'PasswordException' ? 'errPdfPassword' : 'errPdfCorrupt');
  } finally { await task.destroy(); }
  const { text, emptyPages } = assemblePdfText(pages);
  if (pages.length === 0 || emptyPages.length === pages.length) {
    // No text layer at all: a scan or an image-only PDF. OCR is not available.
    throw new ImportError('errScannedPdf');
  }
  const warnings = emptyPages.length
    ? [`${t('warnPdfPagesWithoutText')} ${emptyPages.join(', ')}`]
    : [];
  return { text, warnings };
}

/* ── DOCX ──────────────────────────────────────────────────────────────── */

// Validate the entire archive with the bounded reader before Mammoth decompresses it.
// Returning null on a budget failure would let the unbounded fallback run anyway.
async function readZipTextEntries(arrayBuffer, wantedNames) {
  // Without DecompressionStream (older browsers) the bounded reader cannot inflate anything;
  // let Mammoth import the text and skip only the extra parts, as before.
  if (typeof DecompressionStream === 'undefined') return null;
  try {
    const entries = await readZipEntries(arrayBuffer);
    const utf8 = new TextDecoder('utf-8');
    const out = {};
    for (const entry of entries) {
      if (wantedNames.includes(entry.name)) out[entry.name] = utf8.decode(entry.data);
    }
    return out;
  } catch (err) {
    throw new ImportError('errDocxCorrupt');
  }
}

const W_NS = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const MC_NS = 'http://schemas.openxmlformats.org/markup-compatibility/2006';

function wChild(el, localName) {
  if (!el) return null;
  for (const c of el.children) if (c.namespaceURI === W_NS && c.localName === localName) return c;
  return null;
}

function wVal(el, attr = 'val') {
  if (!el) return undefined;
  const v = el.getAttributeNS(W_NS, attr);
  return v === null || v === '' ? (el.hasAttributeNS(W_NS, attr) ? '' : undefined) : v;
}

function formatListNumber(value, numFmt) {
  const toLetters = (n, upper) => {
    // Word repeats the letter after z: a..z, aa..zz, aaa..
    const letter = String.fromCharCode(97 + ((n - 1) % 26));
    const s = letter.repeat(Math.floor((n - 1) / 26) + 1);
    return upper ? s.toUpperCase() : s;
  };
  const toRoman = n => {
    const map = [[1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'], [100, 'c'], [90, 'xc'], [50, 'l'], [40, 'xl'], [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']];
    let out = '';
    for (const [v, s] of map) while (n >= v) { out += s; n -= v; }
    return out;
  };
  switch (numFmt || 'decimal') {
    case 'decimal': return String(value);
    case 'decimalZero': return value < 10 ? `0${value}` : String(value);
    case 'lowerLetter': return value > 0 ? toLetters(value, false) : null;
    case 'upperLetter': return value > 0 ? toLetters(value, true) : null;
    case 'lowerRoman': return value > 0 ? toRoman(value) : null;
    case 'upperRoman': return value > 0 ? toRoman(value).toUpperCase() : null;
    default: return null; // unknown format: do not guess
  }
}

/**
 * Computes the visible list marker ("(1)", "1.2", "a)", "•") of every paragraph the way
 * Word numbers them: counters per abstract numbering definition (so a list interrupted
 * by other paragraphs continues), deeper levels restart below a higher level, and a
 * w:startOverride restarts the list when its w:num is first used.
 * Returns an array (document order of w:p, as Mammoth reads them) of
 * { numbered, ilvl, marker, text } — marker is null when it cannot be determined reliably;
 * text is the paragraph's plain text, used to verify the alignment with Mammoth's paragraphs.
 */
function computeDocxListMarkers(documentXml, numberingXml, stylesXml) {
  const parser = new DOMParser();
  const doc = parser.parseFromString(documentXml, 'application/xml');
  if (doc.getElementsByTagName('parsererror').length) return null;
  const numDoc = numberingXml ? parser.parseFromString(numberingXml, 'application/xml') : null;
  const styleDoc = stylesXml ? parser.parseFromString(stylesXml, 'application/xml') : null;

  const abstracts = {};
  const nums = {};
  const lvlStyleLinks = {};
  const readLvl = lvl => ({
    numFmt: wVal(wChild(lvl, 'numFmt')) || 'decimal',
    lvlText: wVal(wChild(lvl, 'lvlText')),
    start: parseInt(wVal(wChild(lvl, 'start')) || '1', 10),
    isLgl: Boolean(wChild(lvl, 'isLgl')),
  });
  if (numDoc) {
    for (const an of numDoc.getElementsByTagNameNS(W_NS, 'abstractNum')) {
      const id = wVal(an, 'abstractNumId');
      const levels = {};
      for (const lvl of an.getElementsByTagNameNS(W_NS, 'lvl')) {
        const ilvl = wVal(lvl, 'ilvl');
        levels[ilvl] = readLvl(lvl);
        const pStyle = wVal(wChild(lvl, 'pStyle'));
        if (pStyle) lvlStyleLinks[pStyle] = { abstractNumId: id, ilvl };
      }
      abstracts[id] = { levels, numStyleLink: wVal(wChild(an, 'numStyleLink')) };
    }
    for (const num of numDoc.getElementsByTagNameNS(W_NS, 'num')) {
      const overrides = {};
      for (const ov of num.getElementsByTagNameNS(W_NS, 'lvlOverride')) {
        const ilvl = wVal(ov, 'ilvl');
        const so = wVal(wChild(ov, 'startOverride'));
        const lvl = wChild(ov, 'lvl');
        overrides[ilvl] = {
          startOverride: so !== undefined ? parseInt(so, 10) : null,
          lvl: lvl ? readLvl(lvl) : null,
        };
      }
      nums[wVal(num, 'numId')] = { abstractNumId: wVal(wChild(num, 'abstractNumId')), overrides };
    }
  }

  const styles = {};
  if (styleDoc) {
    for (const st of styleDoc.getElementsByTagNameNS(W_NS, 'style')) {
      const numPr = wChild(wChild(st, 'pPr'), 'numPr');
      styles[wVal(st, 'styleId')] = {
        basedOn: wVal(wChild(st, 'basedOn')),
        numId: wVal(wChild(numPr, 'numId')),
        ilvl: wVal(wChild(numPr, 'ilvl')),
      };
    }
  }

  const resolveAbstractId = absId => {
    const abs = abstracts[absId];
    if (abs && abs.numStyleLink && !Object.keys(abs.levels).length) {
      const st = styles[abs.numStyleLink];
      const linked = st && nums[st.numId];
      if (linked) return linked.abstractNumId;
    }
    return absId;
  };

  const resolveParagraph = p => {
    const pPr = wChild(p, 'pPr');
    const numPr = wChild(pPr, 'numPr');
    const styleId = wVal(wChild(pPr, 'pStyle'));
    let numId = wVal(wChild(numPr, 'numId'));
    let ilvl = wVal(wChild(numPr, 'ilvl'));
    let sid = styleId;
    for (let guard = 0; sid && guard < 12 && (numId === undefined || ilvl === undefined); guard++) {
      const st = styles[sid];
      if (!st) break;
      if (numId === undefined && st.numId !== undefined) numId = st.numId;
      if (ilvl === undefined && st.ilvl !== undefined) ilvl = st.ilvl;
      sid = st.basedOn;
    }
    if (numId === undefined && styleId && lvlStyleLinks[styleId]) {
      // Numbering attached through the abstract definition's w:pStyle (e.g. heading numbering).
      const link = lvlStyleLinks[styleId];
      const numIdForAbs = Object.keys(nums).find(id => nums[id].abstractNumId === link.abstractNumId);
      if (numIdForAbs === undefined) return null;
      numId = numIdForAbs;
      if (ilvl === undefined) ilvl = link.ilvl;
    }
    if (numId === undefined || numId === '0') return null;
    return { numId, ilvl: ilvl === undefined ? '0' : ilvl };
  };

  // Paragraphs in the order Mammoth reads them: depth-first, mc:AlternateContent -> mc:Fallback.
  const paragraphs = [];
  const walk = el => {
    for (const c of el.children) {
      if (c.namespaceURI === MC_NS && c.localName === 'AlternateContent') {
        const fallback = Array.from(c.children).find(x => x.localName === 'Fallback');
        if (fallback) walk(fallback);
        continue;
      }
      if (c.namespaceURI === W_NS && c.localName === 'p') paragraphs.push(c);
      walk(c);
    }
  };
  const body = doc.getElementsByTagNameNS(W_NS, 'body')[0];
  if (!body) return null;
  walk(body);

  const paragraphText = p => {
    let text = '';
    const collect = el => {
      for (const c of el.children) {
        if (c.namespaceURI === MC_NS && c.localName === 'Choice') continue;
        if (c.namespaceURI === W_NS && c.localName === 't') text += c.textContent;
        else collect(c);
      }
    };
    collect(p);
    return text;
  };

  const counters = new Map();
  const seenNums = new Set();
  return paragraphs.map(p => ({ ...numberParagraph(p), text: paragraphText(p) }));

  function numberParagraph(p) {
    const info = resolveParagraph(p);
    if (!info) return { numbered: false, ilvl: null, marker: null };
    const num = nums[info.numId];
    if (!num) return { numbered: true, ilvl: info.ilvl, marker: null };
    const absId = resolveAbstractId(num.abstractNumId);
    const abs = abstracts[absId];
    const ilvl = parseInt(info.ilvl, 10) || 0;
    const levelDef = k => (num.overrides[k] && num.overrides[k].lvl) || (abs && abs.levels[k]) || null;
    const def = levelDef(ilvl);
    if (!def) return { numbered: true, ilvl: info.ilvl, marker: null };

    if (!counters.has(absId)) counters.set(absId, new Array(9).fill(null));
    const arr = counters.get(absId);
    if (!seenNums.has(info.numId)) {
      seenNums.add(info.numId);
      for (const [k, ov] of Object.entries(num.overrides)) {
        if (ov.startOverride !== null && !Number.isNaN(ov.startOverride)) arr[parseInt(k, 10)] = ov.startOverride - 1;
      }
    }
    arr[ilvl] = (arr[ilvl] === null ? def.start - 1 : arr[ilvl]) + 1;
    for (let k = ilvl + 1; k < arr.length; k++) arr[k] = null;

    if (def.numFmt === 'bullet') return { numbered: true, ilvl: info.ilvl, marker: '•', bullet: true };
    if (def.numFmt === 'none') return { numbered: true, ilvl: info.ilvl, marker: '' };
    if (def.lvlText === undefined) return { numbered: true, ilvl: info.ilvl, marker: null };
    let reliable = true;
    const marker = def.lvlText.replace(/%([1-9])/g, (_, d) => {
      const k = parseInt(d, 10) - 1;
      const kDef = levelDef(k);
      const value = arr[k] === null ? (kDef ? kDef.start : 1) : arr[k];
      const fmt = def.isLgl && k < ilvl ? 'decimal' : kDef ? kDef.numFmt : 'decimal';
      const s = formatListNumber(value, fmt);
      if (s === null) reliable = false;
      return s || '';
    });
    return { numbered: true, ilvl: info.ilvl, marker: reliable ? marker.trim() : null };
  }
}

// Mammoth does not output list numbers. Sentinels used to carry the computed marker and
// list level of a paragraph through Mammoth's HTML conversion
// (SENTINEL + ilvl + LEVEL_SEP + marker + SENTINEL; removed again when the HTML is read).
const DOCX_MARKER_SENTINEL = '\u001D';
const DOCX_LEVEL_SEP = '\u001C';

function mammothParagraphText(element) {
  let text = '';
  for (const child of element.children || []) {
    if (child.type === 'text' && typeof child.value === 'string') text += child.value;
    else text += mammothParagraphText(child);
  }
  return text;
}

function collectMammothParagraphs(element, out = []) {
  if (!element) return out;
  if (element.type === 'paragraph') out.push(element);
  for (const child of element.children || []) collectMammothParagraphs(child, out);
  return out;
}

function prefixFirstText(element, prefix) {
  for (const child of element.children || []) {
    if (child.type === 'text' && typeof child.value === 'string') {
      child.value = prefix + child.value;
      return true;
    }
    if (prefixFirstText(child, prefix)) return true;
  }
  return false;
}

async function extractDocxText(arrayBuffer) {
  const mammoth = startEmbeddedLibrary('lib-mammoth', 'mammoth');
  if (!mammoth || typeof mammoth.convertToHtml !== 'function') {
    throw new ImportError('errUnsupportedType');
  }

  // Word list numbering (best effort; when anything does not match, no markers are shown
  // rather than invented ones).
  let listMarkers = null;
  const parts = await readZipTextEntries(arrayBuffer, [
    'word/document.xml',
    'word/numbering.xml',
    'word/styles.xml',
  ]);
  if (parts && parts['word/document.xml']) {
    try {
      listMarkers = computeDocxListMarkers(
        parts['word/document.xml'],
        parts['word/numbering.xml'],
        parts['word/styles.xml']
      );
    } catch (err) {
      listMarkers = null;
    }
  }

  let markersInjected = false;
  const transformDocument = documentElement => {
    if (!listMarkers) return documentElement;
    const paras = collectMammothParagraphs(documentElement);
    if (paras.length !== listMarkers.length) return documentElement;
    // Verify that both readers see the same paragraphs: every numbered paragraph must have
    // the same text, and nearly all others too. Otherwise show no numbers at all.
    const norm = s => String(s || '').replace(/\s+/g, '');
    let same = 0;
    for (let i = 0; i < paras.length; i++) {
      const equalText = norm(mammothParagraphText(paras[i])) === norm(listMarkers[i].text);
      if (equalText) same++;
      else if (listMarkers[i].numbered || paras[i].numbering) return documentElement;
    }
    if (paras.length && same / paras.length < 0.9) return documentElement;
    paras.forEach((para, i) => {
      const mine = listMarkers[i];
      if (mine.numbered && mine.marker !== null) {
        prefixFirstText(
          para,
          `${DOCX_MARKER_SENTINEL}${mine.ilvl}${DOCX_LEVEL_SEP}${mine.marker}${DOCX_MARKER_SENTINEL}`
        );
      }
    });
    markersInjected = true;
    return documentElement;
  };

  // Mammoth shows a document with tracked changes as if every change were accepted (deleted
  // text is dropped silently). Say so, otherwise the comparison would misrepresent the file.
  const warnings = [];
  if (parts && /<w:(?:ins|del|moveFrom|moveTo)\b/.test(parts['word/document.xml'] || '')) {
    warnings.push(t('warnDocxTrackedChanges'));
  }

  let htmlResult;
  try {
    htmlResult = await window.mammoth.convertToHtml({ arrayBuffer }, { transformDocument });
  } catch (err) {
    // Mammoth's errors are English and technical ("Corrupted zip: can't find end of central directory").
    throw new ImportError('errDocxCorrupt');
  }
  const doc = new DOMParser().parseFromString(htmlResult.value || '', 'text/html');
  // A line break inside a paragraph (Shift+Enter) separates words: "Hauptstraße 1" + break +
  // "12345 Berlin" must not become "Hauptstraße 112345 Berlin".
  doc.querySelectorAll('br').forEach(br => br.replaceWith(' '));
  // Mammoth's footnote/endnote back-links ("↑") are not document text.
  doc.querySelectorAll('a[href^="#footnote-ref-"], a[href^="#endnote-ref-"]').forEach(a => a.remove());
  const out = [];
  const S = DOCX_MARKER_SENTINEL;
  const L = DOCX_LEVEL_SEP;
  const sentinelRe = new RegExp(`^\\s*${S}(\\d*)${L}([^${S}]*)${S}\\s*`);
  const anySentinelRe = new RegExp(`${S}\\d*${L}([^${S}]*)${S}\\s*`, 'g');
  const clean = s => sanitizeExternalText(String(s || '').replace(/\s+/g, ' ')).trim();
  const takeMarker = raw => {
    const m = String(raw || '').match(sentinelRe);
    if (!m) return { marker: null, level: null, text: clean(String(raw || '').replace(anySentinelRe, '$1 ')) };
    return {
      marker: clean(m[2]),
      level: m[1] === '' ? null : parseInt(m[1], 10),
      text: clean(String(raw).slice(m[0].length).replace(anySentinelRe, '$1 ')),
    };
  };
  const withMarker = (marker, text) => (marker ? `${marker} ${text}` : text);
  const push = (line, depth = 0) => {
    if (line) out.push(metaLine(depth > 0 ? `lvl=${depth}` : '', line));
  };

  const walkList = (listEl, depth) => {
    const isBulletList = listEl.tagName.toLowerCase() === 'ul';
    for (const li of listEl.children) {
      if (li.tagName.toLowerCase() !== 'li') continue;
      const own = li.cloneNode(true);
      own.querySelectorAll('ul, ol').forEach(n => n.remove());
      const { marker, level, text } = takeMarker(own.textContent);
      // Bullets are known to be bullets; numbers are only shown when read from the document.
      const shownMarker = marker !== null ? marker : isBulletList ? '•' : '';
      if (text) push(withMarker(shownMarker, text), level !== null ? level : depth);
      for (const child of li.querySelectorAll(':scope > ul, :scope > ol')) walkList(child, depth + 1);
    }
  };

  const walkNodes = root => {
    for (const node of root.children) {
      const tag = node.tagName.toLowerCase();
      if (/^h[1-6]$/.test(tag)) {
        const { marker, text } = takeMarker(node.textContent);
        const prefix = tag === 'h1' ? '# ' : tag === 'h2' ? '## ' : '### ';
        if (text) push(prefix + withMarker(marker, text));
      } else if (tag === 'ul' || tag === 'ol') {
        walkList(node, 0);
      } else if (tag === 'table') {
        node.querySelectorAll('tr').forEach(tr => {
          const cells = Array.from(tr.querySelectorAll('th, td'))
            .map(c => clean(String(c.textContent || '').replace(anySentinelRe, (m, mk) => (mk ? `${mk} ` : ''))))
            .filter(Boolean);
          if (cells.length) push(cells.join(' · '));
        });
      } else if (tag === 'p') {
        const { marker, level, text } = takeMarker(node.textContent);
        if (text) push(withMarker(marker, text), level || 0);
      } else if (node.children && node.children.length > 0) {
        walkNodes(node);
      } else {
        const { text } = takeMarker(node.textContent);
        if (text) push(text);
      }
    }
  };

  walkNodes(doc.body);
  if (out.length > 0) return { text: out.join('\n\n'), warnings, markersInjected };

  const result = await window.mammoth.extractRawText({ arrayBuffer });
  const raw = sanitizeExternalText(result.value).trim();
  if (!raw) throw new ImportError('errDocxEmpty');
  return { text: raw, warnings, markersInjected: false };
}

/* ── HTML & plain text ─────────────────────────────────────────────────── */

// Extracts readable text from an HTML file. DOMParser documents are inert: scripts are not
// executed and no resources are loaded.
function extractHtmlText(html) {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  doc.querySelectorAll('script, style, noscript, template, head, svg, iframe, object').forEach(n => n.remove());
  const BLOCK = /^(p|div|section|article|header|footer|main|aside|nav|h[1-6]|li|tr|blockquote|pre|dd|dt|figcaption|address|table|ul|ol|dl|br|hr)$/;
  const out = [];
  let buf = '';
  const flush = () => {
    const line = sanitizeExternalText(buf.replace(/\s+/g, ' ')).trim();
    if (line) out.push(line);
    buf = '';
  };
  const walk = node => {
    for (const c of node.childNodes) {
      if (c.nodeType === 3) {
        buf += c.nodeValue;
      } else if (c.nodeType === 1) {
        const tag = c.tagName.toLowerCase();
        if (BLOCK.test(tag)) {
          flush();
          if (/^h[1-3]$/.test(tag)) buf += `${'#'.repeat(Number(tag[1]))} `;
          else if (tag === 'li' && c.parentElement && c.parentElement.tagName.toLowerCase() === 'ul') buf += '• ';
          walk(c);
          flush();
        } else if (tag === 'td' || tag === 'th') {
          if (buf.trim()) buf += ' · ';
          walk(c);
        } else {
          walk(c);
        }
      }
    }
  };
  walk(doc.body || doc.documentElement);
  flush();
  return out.join('\n\n');
}

// Decodes a text file. UTF-8 and UTF-16 (with BOM, or detected from the zero-byte pattern) are
// read as such. A file with a text extension that is not valid UTF-8 but contains no binary
// control bytes is read as Windows-1252 (the "ANSI" encoding of German Windows text files)
// with a warning instead of being rejected. Returns { text, warnings }.
function decodeTextFile(bytes, ext = '') {
  const decode = (encoding, data) => new TextDecoder(encoding).decode(data);
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
    return { text: decode('utf-16le', bytes.subarray(2)), warnings: [] };
  }
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    return { text: decode('utf-16be', bytes.subarray(2)), warnings: [] };
  }
  // UTF-16 without BOM: ASCII-range characters leave a zero byte in every other position.
  const sample = bytes.subarray(0, Math.min(bytes.length, 4096));
  if (sample.length >= 4 && sample.length % 2 === 0) {
    let zeroEven = 0;
    let zeroOdd = 0;
    for (let i = 0; i < sample.length; i++) {
      if (sample[i] === 0) i % 2 ? zeroOdd++ : zeroEven++;
    }
    const half = sample.length / 2;
    if (zeroOdd > half * 0.3 && zeroEven === 0) return { text: decode('utf-16le', bytes), warnings: [] };
    if (zeroEven > half * 0.3 && zeroOdd === 0) return { text: decode('utf-16be', bytes), warnings: [] };
  }
  let text;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch (err) {
    const isTextName = TEXT_EXTENSIONS.includes(ext) || HTML_EXTENSIONS.includes(ext);
    // Binary data almost always contains NUL and other C0 control bytes; text never does.
    if (!isTextName || /[\u0000-\u0008\u000E-\u001A\u001C-\u001F]/.test(decode('latin1', sample))) {
      throw new ImportError('errNotText');
    }
    return { text: decode('windows-1252', bytes), warnings: [t('warnTextLegacyEncoding')] };
  }
  if (text.includes('\u0000')) throw new ImportError('errNotText');
  return { text: text.replace(/^﻿/, ''), warnings: [] };
}

/* ── File intake ───────────────────────────────────────────────────────── */

const TEXT_EXTENSIONS = ['txt', 'md', 'markdown', 'text', 'csv', 'log', ''];
const HTML_EXTENSIONS = ['html', 'htm', 'xhtml'];

// Determines the real file type from its content (the `accept` attribute is only a hint and
// is ignored for drag & drop). Throws an ImportError for unsupported files.
function sniffFileKind(bytes, ext) {
  const startsWith = sig => sig.every((b, i) => bytes[i] === b);
  const head = String.fromCharCode(...bytes.subarray(0, 1024));
  // PDF readers accept the header anywhere in the first 1024 bytes; a text file that merely
  // mentions "%PDF-" in its first lines is still text.
  const pdfAt = head.indexOf('%PDF-');
  if (pdfAt === 0 || (pdfAt > 0 && !TEXT_EXTENSIONS.includes(ext) && !HTML_EXTENSIONS.includes(ext))) return 'pdf';
  if (startsWith([0x50, 0x4b, 0x03, 0x04])) {
    // The entry list (central directory) sits at the end of the archive; a Word file has
    // word/document.xml, whatever the file is called.
    const tail = new TextDecoder('latin1').decode(bytes.subarray(Math.max(0, bytes.length - 65536)));
    if (['docx', 'docm', 'dotx', 'dotm'].includes(ext) || head.includes('word/') || tail.includes('word/document')) {
      return 'docx';
    }
    throw new ImportError('errUnsupportedType');
  }
  if (startsWith([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])) throw new ImportError('errLegacyDoc');
  if (head.startsWith('{\\rtf')) throw new ImportError('errRtf');
  if (
    startsWith([0x89, 0x50, 0x4e, 0x47]) ||
    startsWith([0xff, 0xd8, 0xff]) ||
    head.startsWith('GIF8') ||
    startsWith([0x49, 0x49, 0x2a, 0x00]) ||
    startsWith([0x4d, 0x4d, 0x00, 0x2a]) ||
    (head.startsWith('RIFF') && head.slice(8, 12) === 'WEBP')
  ) {
    throw new ImportError('errImage');
  }
  if (ext === 'pdf' || ext === 'docx' || ext === 'doc') {
    throw new ImportError(ext === 'doc' ? 'errLegacyDoc' : 'errUnsupportedType');
  }
  if (HTML_EXTENSIONS.includes(ext)) return 'html';
  if (TEXT_EXTENSIONS.includes(ext)) return 'text';
  // Unknown extension: accepted only if it decodes as text (checked by the caller).
  return 'text';
}

/**
 * Reads a dropped or picked file into the internal document encoding.
 * Returns { text, format, warnings }.
 */
async function readDocumentFile(file) {
  const ext = (file.name.includes('.') ? file.name.split('.').pop() : '').toLowerCase();
  const buffer = await file.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  if (!bytes.length) throw new ImportError('errEmptyFile');
  const kind = sniffFileKind(bytes, ext);

  let result;
  if (kind === 'pdf') {
    result = await extractPdfText(buffer);
    result.format = 'PDF';
  } else if (kind === 'docx') {
    result = await extractDocxText(buffer);
    result.format = 'DOCX';
    result.sourceBytes = bytes;
  } else {
    const { text, warnings } = decodeTextFile(bytes, ext);
    const looksLikeHtml = /^\s*(?:<!doctype html|<html[\s>])/i.test(text.slice(0, 2048));
    if (kind === 'html' || looksLikeHtml) {
      result = { text: extractHtmlText(text), warnings, format: 'HTML' };
    } else {
      result = { text: sanitizeExternalText(text), warnings, format: ext ? ext.toUpperCase() : 'TEXT' };
    }
  }
  if (!docTextToPlainText(result.text).trim()) throw new ImportError('errEmptyFile');
  return result;
}

// Reading a file is asynchronous (a large PDF takes seconds). A read that finishes after the
// user chose another file for the same side, or replaced that side otherwise (paste, sample,
// clear), is discarded so the comparison always shows the latest choice.
const uploadSeq = { a: 0, b: 0, c: 0 };
const SLOT_INPUT = { a: 'file-input-left', b: 'file-input-middle', c: 'file-input-right' };

function normalizeSlot(side) {
  if (side === 'left') return 'a';
  if (side === 'right') return 'c';
  if (side === 'middle') return 'b';
  return side;
}

// Called when the user clears a slot: a file still being read for it must not appear afterwards.
function cancelPendingUploads(slot) {
  if (slot) uploadSeq[normalizeSlot(slot)]++;
  else for (const s of ['a', 'b', 'c']) uploadSeq[s]++;
}

function docSlotInfo(slot) {
  const text = state.docs[slot].text;
  if (!text) return { blocks: 0, pages: 0 };
  const blocks = parseIntoBlocks(text);
  return { blocks: blocks.length, pages: Math.max(1, ...blocks.map(b => b.pageNum || 1)) };
}

function readingLabelFor(slot, text) {
  const slotName = slot === 'a' ? 'left' : slot === 'b' ? 'middle' : 'right';
  const hint = document.getElementById(`lp-${slotName}-hint`);
  if (hint) hint.textContent = text;
  const tri = document.getElementById(`tri-file-${slot}`);
  if (tri) tri.textContent = text;
}

// opts.keepNotice: do not clear an earlier notice on success (multi-file drops).
async function handleFileUpload(file, side, opts = {}) {
  if (!file) return false;
  const slot = normalizeSlot(side);
  if (!state.docs[slot]) return false;
  const seq = ++uploadSeq[slot];
  const doc = state.docs[slot];
  const before = `${doc.name}|${doc.format}|${doc.text.length}`;
  const isStale = () => seq !== uploadSeq[slot] || `${doc.name}|${doc.format}|${doc.text.length}` !== before;
  readingLabelFor(slot, `${t('readingFile')} ${file.name}…`);

  try {
    const { text, format, warnings, sourceBytes } = await readDocumentFile(file);
    if (isStale()) return false;
    doc.text = text;
    doc.name = file.name;
    doc.format = format;
    doc.source = sourceBytes ? { name: file.name, bytes: sourceBytes, importedText: text } : null;
    if (warnings && warnings.length) {
      showImportNotice(`${file.name}: ${warnings.join(' ')}`, 'warning');
    } else if (!opts.keepNotice) {
      clearImportNotice();
    }
    if (opts.stage) {
      updateFileLabels();
      updateLandingSlots();
      updateLandingCompareButton();
      return true;
    }
    if (!state.triModeChosen || (state.triMode === 'tri' && !hasAllThreeDocs())) {
      state.triMode = autoTriMode();
    }
    setTriMode(state.triMode, { auto: true });
    updateLandingSlots();
    return true;
  } catch (err) {
    if (seq !== uploadSeq[slot]) return false;
    showImportNotice(`${t('readError')} „${file.name}“: ${describeImportError(err)}`, 'error');
    return false;
  } finally {
    const input = document.getElementById(SLOT_INPUT[slot]);
    if (input) input.value = '';
  }
}

const SLOT_NAMES = { a: 'left', b: 'middle', c: 'right' };
const SLOT_TITLES = { a: 'slotLeftTitle', b: 'slotMiddleTitle', c: 'slotRightTitle' };

function markDropTarget(el, count) {
  document.querySelectorAll('.drop-slot.drag-over').forEach(other => {
    if (other !== el) other.classList.remove('drag-over');
  });
  if (!el) return;
  el.classList.add('drag-over');
  const slot = el.getAttribute('data-slot');
  el.dataset.dropLabel = count > 1 ? t('triDropMany') : `${(slot || '').toUpperCase()} · ${t(SLOT_TITLES[slot] || 'slotChoose')}`;
}

function suggestDropTarget(count) {
  if (document.body.classList.contains('is-comparing')) return;
  const empty = ['a', 'b', 'c'].find(slot => !state.docs[slot].text);
  if (!empty) return;
  markDropTarget(document.getElementById(`lp-slot-${SLOT_NAMES[empty]}`), count);
}

function clearDropTargets() {
  document.querySelectorAll('.drop-slot.drag-over').forEach(el => el.classList.remove('drag-over'));
}

let dragCounter = 0;
window.addEventListener('dragenter', e => {
  if (e.dataTransfer && e.dataTransfer.types && e.dataTransfer.types.includes('Files')) {
    dragCounter++;
    document.body.classList.add('is-dragging-file');
    suggestDropTarget(e.dataTransfer.items ? e.dataTransfer.items.length : 1);
  }
});
window.addEventListener('dragleave', () => {
  dragCounter = Math.max(0, dragCounter - 1);
  if (dragCounter === 0) {
    document.body.classList.remove('is-dragging-file');
    clearDropTargets();
  }
});
window.addEventListener('dragover', e => e.preventDefault());
window.addEventListener('drop', e => {
  e.preventDefault();
  dragCounter = 0;
  document.body.classList.remove('is-dragging-file');
  clearDropTargets();
});

async function handleDropFiles(files, targetSide, opts) {
  opts = opts || {};
  if (!files || !files.length) return;
  files = Array.from(files);
  const stage = opts.stage !== undefined ? opts.stage : !document.body.classList.contains('is-comparing');
  if (files.length >= 2) {
    clearImportNotice();
    const slots = ['a', 'b', 'c'];
    const empty = slots.filter(slot => !state.docs[slot].text);
    const targets = empty.length ? empty : slots;
    for (let i = 0; i < files.length && i < targets.length; i++) {
      await handleFileUpload(files[i], targets[i], { keepNotice: true, stage });
    }
    if (files.length > targets.length) {
      showImportNotice(t('triTooManyFiles'), 'warning');
    }
    if (stage) {
      updateLandingSlots();
      updateLandingCompareButton();
      if (files.length >= 3 && loadedDocCount() === 3) startLandingComparison();
    }
    return;
  }
  await handleFileUpload(files[0], normalizeSlot(targetSide), { ...opts, stage });
}

function updateLandingCompareButton() {
  const wrap = document.getElementById('landing-compare');
  const btn = document.getElementById('btn-lp-compare');
  const hint = document.getElementById('lp-compare-hint');
  if (!wrap || !btn) return;
  const n = loadedDocCount();
  const visible = n >= 2 && !document.body.classList.contains('is-comparing');
  wrap.hidden = !visible;
  if (!visible) return;
  btn.textContent = formatMsg('triCompareNow', { n });
  if (hint) hint.textContent = n < 3 ? formatMsg('triStagedHint', { n }) : '';
}

function startLandingComparison() {
  const n = loadedDocCount();
  if (n < 2) return;
  state.triModeChosen = false;
  state.triMode = autoTriMode();
  setTriMode(state.triMode, { auto: true });
}

/**
 * The documents popover shows the three slots (A, B, C) with the file that sits in each of
 * them — not the two documents the current view happens to compare. Closing a version
 * therefore visibly empties its own card; the cards of the versions in view carry a tag.
 */
const slotInfoCache = new Map();
function cachedDocSlotInfo(slot) {
  const doc = state.docs[slot];
  const key = `${doc.name}|${doc.text.length}`;
  const hit = slotInfoCache.get(slot);
  if (hit && hit.key === key) return hit.info;
  const info = docSlotInfo(slot);
  slotInfoCache.set(slot, { key, info });
  return info;
}

function syncDocPopoverSlots() {
  const cards = { left: 'a', middle: 'b', right: 'c' };
  const inView = document.body.classList.contains('mode-tri')
    ? ['a', 'b', 'c']
    : typeof pairSlots === 'function'
    ? pairSlots()
    : [];
  for (const [name, slot] of Object.entries(cards)) {
    const doc = state.docs[slot];
    const loaded = Boolean(doc && doc.text);
    const nameEl = document.getElementById(`fp-name-${name}`);
    if (nameEl) {
      nameEl.textContent = loaded
        ? doc.name
        : t(slot === 'a' ? 'noFileLeft' : slot === 'b' ? 'noFileMiddle' : 'noFileRight');
      nameEl.classList.toggle('is-empty', !loaded);
    }
    const card = nameEl && nameEl.closest('.fp-doc');
    if (card) {
      const on = inView.includes(slot) && loaded;
      card.classList.toggle('is-inview', on);
      const tag = card.querySelector('.fp-view-tag');
      if (tag) tag.hidden = !on;
    }
    const metaEl = document.getElementById(`meta-${name}`);
    if (metaEl) {
      if (!loaded) {
        metaEl.textContent = '';
      } else {
        const info = cachedDocSlotInfo(slot);
        const fmt = doc.format === 'DEMO' ? t('demoLabel') : doc.format;
        const parts = [];
        if (fmt) parts.push(fmt);
        if (info.pages > 0) parts.push(info.pages === 1 ? t('metaPagesOne') : formatMsg('metaPages', { n: info.pages }));
        parts.push(info.blocks === 1 ? t('metaParasOne') : formatMsg('metaParas', { n: info.blocks }));
        metaEl.textContent = parts.join(' · ');
      }
    }
    const close = document.getElementById(`btn-clear-${name}`);
    if (close) close.hidden = !loaded;
    setFpUploadLabel(name, loaded);
  }
}

/** "Replace…" for a loaded slot, "Choose file…" for an empty one. */
function setFpUploadLabel(name, loaded) {
  const btn = document.getElementById(`btn-upload-${name}`);
  const span = btn && btn.querySelector('span[data-i18n]');
  if (!span) return;
  const key = loaded ? 'replaceShort' : 'chooseShort';
  if (span.getAttribute('data-i18n') === key) return;
  span.setAttribute('data-i18n', key);
  span.textContent = t(key);
}

/**
 * Closes one version: the file itself is untouched, its slot is simply empty again.
 * Replace (the button next to it) swaps the file without closing the version.
 */
function clearDocSlot(slot) {
  slot = normalizeSlot(slot);
  const doc = state.docs[slot];
  if (!doc || !doc.text) return;
  const wasTri = isTriMode();
  const inPair = pairSlots().includes(slot);
  cancelPendingUploads(slot);
  doc.text = '';
  doc.name = '';
  doc.format = '';
  doc.source = null;
  const input = document.getElementById(SLOT_INPUT[slot]);
  if (input) input.value = '';
  resetEditHistory();
  resetReviews();

  const finish = () => {
    updateFileLabels();
    updateLandingSlots();
    if (typeof updateLandingCompareButton === 'function') updateLandingCompareButton();
    if (typeof showToast === 'function') showToast(t('toastDocClosed'));
  };

  if (!document.body.classList.contains('is-comparing')) {
    if (typeof projectDocsToPair === 'function') projectDocsToPair();
    finish();
    return;
  }
  // One version left is not a comparison: go back to the start page with that file
  // still in its slot, so a second version can be added.
  if (loadedDocCount() < 2) {
    leaveComparison();
    finish();
    return;
  }
  // Only re-run the comparison when the closed version took part in it.
  if (wasTri || inPair) {
    if (!state.triModeChosen || !hasAllThreeDocs()) state.triMode = autoTriMode();
    setTriMode(state.triMode, { auto: true });
  } else {
    document.body.classList.toggle('tri-available', hasAllThreeDocs());
    if (typeof updateTriModeUI === 'function') updateTriModeUI();
  }
  finish();
}


[
  { el: paneLeft, slot: 'a' },
  { el: paneRight, slot: 'c' },
  { el: paneUnified, slot: 'c' },
].forEach(({ el, slot }) => {
  if (!el) return;
  el.addEventListener('dragover', e => {
    e.preventDefault();
    el.classList.add('drag-over');
  });
  el.addEventListener('dragleave', () => el.classList.remove('drag-over'));
  el.addEventListener('drop', async e => {
    e.preventDefault();
    e.stopPropagation();
    dragCounter = 0;
    document.body.classList.remove('is-dragging-file');
    el.classList.remove('drag-over');
    const empty = ['a', 'b', 'c'].find(s => !state.docs[s].text);
    await handleDropFiles(e.dataTransfer.files, empty && slot === 'c' ? empty : slot);
  });
});

// Three columns: the drop position decides the slot.
if (triView) {
  triView.addEventListener('dragover', e => e.preventDefault());
  triView.addEventListener('drop', async e => {
    e.preventDefault();
    dragCounter = 0;
    document.body.classList.remove('is-dragging-file');
    const rect = triScroll.getBoundingClientRect();
    const x = (e.clientX - rect.left) / Math.max(1, rect.width);
    const slot = x < 0.34 ? 'a' : x < 0.67 ? 'b' : 'c';
    await handleDropFiles(e.dataTransfer.files, slot);
  });
}

const fileInputLeft = document.getElementById('file-input-left');
const fileInputMiddle = document.getElementById('file-input-middle');
const fileInputRight = document.getElementById('file-input-right');
const bindClick = (btnId, input) => {
  const btn = document.getElementById(btnId);
  if (btn && input) btn.addEventListener('click', () => input.click());
};
bindClick('btn-upload-left', fileInputLeft);
bindClick('btn-upload-middle', fileInputMiddle);
bindClick('btn-upload-right', fileInputRight);
if (fileInputLeft) fileInputLeft.addEventListener('change', e => handleDropFiles(e.target.files, 'a'));
if (fileInputMiddle) fileInputMiddle.addEventListener('change', e => handleDropFiles(e.target.files, 'b'));
if (fileInputRight) fileInputRight.addEventListener('change', e => handleDropFiles(e.target.files, 'c'));

const startBtn = document.getElementById('btn-lp-compare');
if (startBtn) startBtn.addEventListener('click', startLandingComparison);

['left:a', 'middle:b', 'right:c'].forEach(pair => {
  const [name, slot] = pair.split(':');
  const btn = document.getElementById(`btn-clear-${name}`);
  if (btn) btn.addEventListener('click', () => clearDocSlot(slot));
});

// Fill the start-page slots and their drop labels on first paint.
updateLandingSlots();


// Start over from the documents popover: closes every version and returns to the start page.
{
  const btn = document.getElementById('btn-files-new');
  if (btn) {
    btn.addEventListener('click', () => {
      if (typeof closeFilesPop === 'function') closeFilesPop(false);
      clearComparison();
    });
  }
}
