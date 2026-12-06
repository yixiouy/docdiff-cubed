/* ── Three-way model ─────────────────────────────────────────────────────
 * Doc Diff compares two documents. This module adds a third: it merges the two
 * pairwise alignments A→B and B→C into one row grid whose spine is B.
 *
 * Every row carries at most one block per column and, per column, the tokens
 * that belong to the transition that column takes part in:
 *   A: what B removed          (red)
 *   B: what B added vs A (green), what C will remove (red), and text that
 *      exists only in B: added vs A and removed in C (amber)
 *   C: what C added vs B       (green)
 * Rows where A and C agree but B differs are "reverted": the middle draft
 * changed something and the final draft undid it.
 */

function triSameBlock(a, b) {
  if (a === b) return true;
  if (!a || !b) return false;
  return a.text === b.text || blockAlignKey(a) === blockAlignKey(b);
}

function triBlockSim(a, c) {
  if (!a || !c) return 0;
  if (triSameBlock(a, c)) return 1;
  const wa = tokenizeWords(blockAlignKey(a)).words;
  const wc = tokenizeWords(blockAlignKey(c)).words;
  if (!wa.length || !wc.length) return 0;
  const maxPossible = (2 * Math.min(wa.length, wc.length)) / (wa.length + wc.length);
  if (maxPossible < 0.28) return 0;
  const counts = new Map();
  for (const w of wa) counts.set(w, (counts.get(w) || 0) + 1);
  let intersection = 0;
  for (const w of wc) {
    const n = counts.get(w);
    if (n) {
      intersection++;
      if (n === 1) counts.delete(w);
      else counts.set(w, n - 1);
    }
  }
  return (2 * intersection) / (wa.length + wc.length);
}

function triRowKind(a, b, c) {
  if (!b) {
    if (a && c) return triSameBlock(a, c) ? 'restored' : 'across';
    return a ? 'a-only' : 'c-only';
  }
  const abEqual = triSameBlock(a, b);
  const bcEqual = triSameBlock(b, c);
  if (!a && !c) return 'b-only';
  if (!a) return 'b-inserted';
  if (!c) return 'b-deleted';
  if (abEqual && bcEqual) return 'equal';
  if (abEqual) return 'bc';
  if (bcEqual) return 'ab';
  if (triSameBlock(a, c)) return 'reverted';
  return 'both';
}

function triRowTransitions(kind) {
  switch (kind) {
    case 'equal':
      return [];
    case 'ab':
    case 'b-inserted':
    case 'a-only':
      return ['ab'];
    case 'bc':
    case 'b-deleted':
    case 'c-only':
      return ['bc'];
    case 'restored':
    case 'b-only':
    case 'both':
    case 'reverted':
    case 'across':
      return ['ab', 'bc'];
    default:
      return ['ab', 'bc'];
  }
}

/* Segments of one column: [{ text, kind }] with kind plain | del | ins | ab-ins |
 * bc-del | both. Word diffs already satisfy the invariant that removed + unchanged
 * spells the old text and added + unchanged the new one, so offsets are exact. */
function triSideSegments(parts, side) {
  const out = [];
  for (const part of parts || []) {
    if (side === 'old' && part.added) continue;
    if (side === 'new' && part.removed) continue;
    const kind = side === 'old' ? (part.removed ? 'del' : 'plain') : (part.added ? 'ins' : 'plain');
    if (!part.value) continue;
    const last = out[out.length - 1];
    if (last && last.kind === kind) last.text += part.value;
    else out.push({ text: part.value, kind });
  }
  return out;
}

function triFillFlags(text, parts, flagIndex) {
  const flags = new Uint8Array(text.length);
  let off = 0;
  for (const part of parts || []) {
    if (!part.value) continue;
    const len = part.value.length;
    // On the B side, removed parts of A→B and added parts of B→C do not touch B.
    if (flagIndex === 0 && part.removed) continue;
    if (flagIndex === 1 && part.added) continue;
    const flag = flagIndex === 0 ? Boolean(part.added) : Boolean(part.removed);
    if (flag) flags.fill(1, off, Math.min(off + len, text.length));
    off += len;
  }
  return flags;
}

function triBSegments(b, abDiffs, bcDiffs) {
  if (!b) return [];
  const text = b.text;
  const added = triFillFlags(text, abDiffs, 0);
  const removed = triFillFlags(text, bcDiffs, 1);
  const out = [];
  let start = 0;
  let cur = -1;
  for (let i = 0; i <= text.length; i++) {
    const kind = i < text.length ? (added[i] ? (removed[i] ? 3 : 1) : removed[i] ? 2 : 0) : -1;
    if (kind !== cur) {
      if (cur >= 0 && i > start) {
        out.push({
          text: text.slice(start, i),
          kind: cur === 0 ? 'plain' : cur === 1 ? 'ab-ins' : cur === 2 ? 'bc-del' : 'both',
        });
      }
      start = i;
      cur = kind;
    }
  }
  if (!out.length && text) out.push({ text, kind: 'plain' });
  return out;
}

function triSegments(row) {
  const { aBlock: a, bBlock: b, cBlock: c, abDiffs, bcDiffs, acDiffs } = row;
  // A and C agree but B differs (or B dropped it entirely): nothing changed between the
  // outer versions. Show B's excursion in amber and the restored text in C, not a fake
  // deletion/add pair in A and C.
  if (row.kind === 'reverted') {
    const restored = triSideSegments(bcDiffs || [], 'new').map(seg =>
      seg.kind === 'ins' ? { text: seg.text, kind: 'restored' } : seg
    );
    return {
      a: a ? [{ text: a.text, kind: 'plain' }] : [],
      b: triBSegments(b, abDiffs, bcDiffs),
      c: restored,
    };
  }
  if (row.kind === 'restored') {
    return {
      a: a ? [{ text: a.text, kind: 'plain' }] : [],
      b: triBSegments(b, abDiffs, bcDiffs),
      c: c ? [{ text: c.text, kind: 'restored' }] : [],
    };
  }
  const aSeg = a
    ? triSideSegments(abDiffs || acDiffs || [{ value: a.text, removed: true }], 'old')
    : [];
  const cSeg = c
    ? triSideSegments(bcDiffs || acDiffs || [{ value: c.text, added: true }], 'new')
    : [];
  const bSeg = triBSegments(b, abDiffs, bcDiffs);
  return { a: aSeg, b: bSeg, c: cSeg };
}

function triMakeRow(a, b, c, abRow, bcRow, number) {
  const kind = triRowKind(a, b, c);
  let abDiffs = abRow ? abRow.wordDiffs : null;
  let bcDiffs = bcRow ? bcRow.wordDiffs : null;
  let acDiffs = null;
  if (!b && a && c) {
    acDiffs = computeCleanWordDiff(a.text, c.text);
  } else if (b && !abDiffs) {
    abDiffs = a ? computeCleanWordDiff(a.text, b.text) : [{ value: b.text, added: true }];
  } else if (b && !bcDiffs) {
    bcDiffs = c ? computeCleanWordDiff(b.text, c.text) : [{ value: b.text, removed: true }];
  }
  const row = {
    id: `tri-${number}`,
    rowNumber: number,
    kind,
    transitions: triRowTransitions(kind),
    aBlock: a || null,
    bBlock: b || null,
    cBlock: c || null,
    abRow: abRow || null,
    bcRow: bcRow || null,
    abDiffs,
    bcDiffs,
    acDiffs,
    pageNum: (b && b.pageNum) || (a && a.pageNum) || (c && c.pageNum) || 1,
    refCode: (b && b.refCode) || (a && a.refCode) || (c && c.refCode) || '',
    type:
      kind === 'equal'
        ? 'equal'
        : !b
        ? c
          ? 'inserted'
          : 'deleted'
        : !a
        ? 'inserted'
        : !c
        ? 'deleted'
        : 'modified',
  };
  row.segments = triSegments(row);
  return row;
}

function triRowsFromGap(aRows, cRows, startNumber) {
  const rows = [];
  const usedC = new Set();
  const pendingA = [];
  for (const ar of aRows) {
    const a = ar.leftBlock;
    let best = -1;
    let bestSim = 0;
    for (let i = 0; i < cRows.length; i++) {
      if (usedC.has(i)) continue;
      const sim = triBlockSim(a, cRows[i].rightBlock);
      if (sim > bestSim) {
        bestSim = sim;
        best = i;
      }
    }
    if (best >= 0 && bestSim >= 0.28) {
      usedC.add(best);
      rows.push(triMakeRow(a, null, cRows[best].rightBlock, null, null, startNumber + rows.length));
    } else {
      pendingA.push(ar);
    }
  }
  for (const ar of pendingA) {
    rows.push(triMakeRow(ar.leftBlock, null, null, null, null, startNumber + rows.length));
  }
  for (let i = 0; i < cRows.length; i++) {
    if (usedC.has(i)) continue;
    rows.push(triMakeRow(null, null, cRows[i].rightBlock, null, null, startNumber + rows.length));
  }
  return rows;
}

function buildThreeWayModel(abRows, bcRows) {
  const abByB = new Map();
  const bcByB = new Map();
  const aGaps = new Map();
  const cGaps = new Map();

  let pendingA = [];
  for (const row of abRows) {
    if (row.rightBlock) {
      abByB.set(row.rightBlock.index, row);
      if (pendingA.length) aGaps.set(row.rightBlock.index, pendingA);
      pendingA = [];
    } else {
      pendingA.push(row);
    }
  }
  const aTail = pendingA;

  let pendingC = [];
  for (const row of bcRows) {
    if (row.leftBlock) {
      bcByB.set(row.leftBlock.index, row);
      if (pendingC.length) cGaps.set(row.leftBlock.index, pendingC);
      pendingC = [];
    } else {
      pendingC.push(row);
    }
  }
  const cTail = pendingC;

  const bIndices = Array.from(new Set([...abByB.keys(), ...bcByB.keys()])).sort((x, y) => x - y);
  const rows = [];
  const pushGap = (aRows, cRows) => {
    if ((!aRows || !aRows.length) && (!cRows || !cRows.length)) return;
    const gapRows = triRowsFromGap(aRows || [], cRows || [], rows.length + 1);
    for (const row of gapRows) rows.push(row);
  };

  for (const index of bIndices) {
    pushGap(aGaps.get(index), cGaps.get(index));
    const abRow = abByB.get(index) || null;
    const bcRow = bcByB.get(index) || null;
    const a = abRow ? abRow.leftBlock : null;
    const b = (abRow && abRow.rightBlock) || (bcRow && bcRow.leftBlock) || null;
    const c = bcRow ? bcRow.rightBlock : null;
    rows.push(triMakeRow(a, b, c, abRow, bcRow, rows.length + 1));
  }
  pushGap(aTail, cTail);

  // A paragraph that B dropped and C restored may sit in different gaps (B's missing block
  // shifts the alignment). Pair identical A-only and C-only rows across the whole document so
  // they read as one revert instead of a deletion plus an unrelated addition.
  const usedC = new Set();
  for (const row of rows) {
    if (row.kind !== 'a-only') continue;
    const twin = rows.find(other => other.kind === 'c-only' && !usedC.has(other) && triSameBlock(row.aBlock, other.cBlock));
    if (!twin) continue;
    usedC.add(twin);
    row.kind = 'restored';
    row.transitions = triRowTransitions('restored');
    row.cBlock = twin.cBlock;
    row.pageNum = row.pageNum || twin.pageNum;
    row.type = 'modified';
    row.segments = triSegments(row);
  }
  const merged = rows.filter(row => !usedC.has(row));

  merged.forEach((row, i) => {
    row.rowNumber = i + 1;
    row.id = `tri-${i + 1}`;
  });

  rows.length = 0;
  rows.push(...merged);

  const counts = { equal: 0, ab: 0, bc: 0, both: 0, reverted: 0, across: 0, gaps: 0 };
  for (const row of rows) {
    if (row.kind === 'equal') counts.equal++;
    else {
      if (row.transitions.includes('ab')) counts.ab++;
      if (row.transitions.includes('bc')) counts.bc++;
      if (row.kind === 'both' || row.kind === 'reverted') counts.both++;
      if (row.kind === 'reverted') counts.reverted++;
      if (row.kind === 'across') counts.across++;
      if (!row.bBlock) counts.gaps++;
    }
  }

  return { rows, counts };
}
