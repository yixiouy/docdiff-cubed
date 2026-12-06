#!/usr/bin/env node
/**
 * Unit tests for the three-way model (src/js/04b-threeway.js).
 * Runs the pure diff core in a bare vm context with the vendored jsdiff.
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const read = rel => fs.readFileSync(path.join(root, rel), 'utf8');

const ctx = { console };
ctx.self = ctx;
vm.createContext(ctx);
vm.runInContext(read('vendor/libs/diff.min.js'), ctx, { filename: 'diff.min.js' });
vm.runInContext('var t = key => key;', ctx);
vm.runInContext(read('src/js/04-core.js'), ctx, { filename: '04-core.js' });
vm.runInContext(read('src/js/04a-align.js'), ctx, { filename: '04a-align.js' });
vm.runInContext(read('src/js/04b-threeway.js'), ctx, { filename: '04b-threeway.js' });
vm.runInContext('this.buildThreeWayModel = buildThreeWayModel;', ctx);
const core = ctx;

let passed = 0;
const failures = [];
function test(name, fn) {
  try {
    fn();
    passed++;
  } catch (err) {
    failures.push(`✗ ${name}\n    ${err.message.split('\n').join('\n    ')}`);
  }
}

function compare(left, right) {
  const prep = core.prepareComparisonBlocks(left, right, true);
  const rows = core.alignDocumentBlocks(prep.leftBlocks, prep.rightBlocks);
  return rows;
}

function tri(a, b, c) {
  return core.buildThreeWayModel(compare(a, b), compare(b, c));
}

const texts = row => ({
  a: row.segments.a.map(s => s.text).join(''),
  b: row.segments.b.map(s => s.text).join(''),
  c: row.segments.c.map(s => s.text).join(''),
});

test('three equal documents produce only equal rows', () => {
  const model = tri('Vertrag\nFrist 30 Tage.', 'Vertrag\nFrist 30 Tage.', 'Vertrag\nFrist 30 Tage.');
  assert.equal(model.rows.length, 2);
  assert.ok(model.rows.every(r => r.kind === 'equal'));
  assert.equal(model.counts.ab, 0);
  assert.equal(model.counts.bc, 0);
});

test('Chinese three-way model keeps segments exact through both transitions', () => {
  const a = '第一条 合同期限为三十日。\n第二条 承租人应当按时付款。';
  const b = '第一条 合同期限为四十五日。\n第二条 承租人应当按时付款。';
  const c = '第一条 合同期限为六十日。\n第二条 承租人应当按时付款。';
  const model = tri(a, b, c);
  const changed = model.rows.filter(r => r.kind !== 'equal');
  assert.equal(changed.length, 1);
  assert.equal(changed[0].kind, 'both');
  const t = texts(changed[0]);
  assert.equal(t.a, '第一条 合同期限为三十日。');
  assert.equal(t.b, '第一条 合同期限为四十五日。');
  assert.equal(t.c, '第一条 合同期限为六十日。');
  assert.ok(model.rows.filter(r => r.kind === 'equal').length >= 1);
});

test('A→B change that C keeps is highlighted in B only', () => {
  const model = tri('Frist 30 Tage.', 'Frist 45 Tage.', 'Frist 45 Tage.');
  assert.equal(model.rows.length, 1);
  const row = model.rows[0];
  assert.equal(row.kind, 'ab');
  const seg = row.segments;
  assert.equal(seg.a.map(s => s.kind).join(','), 'plain,del,plain');
  assert.equal(seg.b.map(s => s.kind).join(','), 'plain,ab-ins,plain');
  assert.equal(seg.c.every(s => s.kind === 'plain'), true);
  assert.deepEqual(texts(row), { a: 'Frist 30 Tage.', b: 'Frist 45 Tage.', c: 'Frist 45 Tage.' });
});

test('B→C change is highlighted in B as removed and in C as added', () => {
  const model = tri('Frist 45 Tage.', 'Frist 45 Tage.', 'Frist 60 Tage.');
  const row = model.rows[0];
  assert.equal(row.kind, 'bc');
  assert.equal(row.segments.b.map(s => s.kind).join(','), 'plain,bc-del,plain');
  assert.equal(row.segments.c.map(s => s.kind).join(','), 'plain,ins,plain');
  assert.deepEqual(texts(row), { a: 'Frist 45 Tage.', b: 'Frist 45 Tage.', c: 'Frist 60 Tage.' });
});

test('reverted change: A equals C but B differs', () => {
  const model = tri('Frist 30 Tage.', 'Frist 45 Tage.', 'Frist 30 Tage.');
  const row = model.rows[0];
  assert.equal(row.kind, 'reverted');
  assert.equal(row.transitions.join(','), 'ab,bc');
  assert.equal(row.segments.b.map(s => s.kind).join(','), 'plain,both,plain');
  assert.equal(row.segments.c.map(s => s.kind).join(','), 'plain,restored,plain');
  assert.deepEqual(texts(row), { a: 'Frist 30 Tage.', b: 'Frist 45 Tage.', c: 'Frist 30 Tage.' });
});

test('reverted row marks only the restored words in C', () => {
  const model = tri('The term is 30 days and notice is 14 days.', 'The term is 45 days and notice is 14 days.', 'The term is 30 days and notice is 14 days.');
  const row = model.rows[0];
  assert.equal(row.kind, 'reverted');
  assert.equal(row.segments.c.map(s => s.kind).join(','), 'plain,restored,plain');
  assert.equal(row.segments.c.filter(s => s.kind === 'restored').map(s => s.text).join(''), '30');
});

test('A and C agree but B dropped the paragraph: restored, not deleted and re-added', () => {
  const model = tri('Vertrag\nPrüfungsrecht bleibt.', 'Vertrag', 'Vertrag\nPrüfungsrecht bleibt.');
  const row = model.rows.find(r => r.kind !== 'equal');
  assert.equal(row.kind, 'restored');
  assert.equal(row.segments.a.map(s => s.kind).join(','), 'plain');
  assert.equal(row.segments.b.length, 0);
  assert.equal(row.segments.c.map(s => s.kind).join(','), 'restored');
  assert.deepEqual(texts(row), { a: 'Prüfungsrecht bleibt.', b: '', c: 'Prüfungsrecht bleibt.' });
});

test('C-only paragraph after B gets its own row', () => {
  const model = tri('Vertrag\nFrist 30 Tage.', 'Vertrag\nFrist 30 Tage.', 'Vertrag\nFrist 30 Tage.\nNeu: Prüfungsrecht.');
  const last = model.rows[model.rows.length - 1];
  assert.equal(last.kind, 'c-only');
  assert.equal(last.aBlock, null);
  assert.equal(last.bBlock, null);
  assert.equal(last.segments.c.map(s => s.kind).join(','), 'ins');
  assert.equal(last.transitions.join(','), 'bc');
});

test('A-only paragraph that B and C both lack is deleted', () => {
  const model = tri('Vertrag\nAlt: Prüfungsrecht.', 'Vertrag', 'Vertrag');
  const last = model.rows[model.rows.length - 1];
  assert.equal(last.kind, 'a-only');
  assert.equal(last.transitions.join(','), 'ab');
  assert.equal(last.bBlock, null);
  assert.equal(last.segments.a.map(s => s.kind).join(','), 'del');
});

test('paragraph replaced across B becomes one across row', () => {
  const model = tri('Vertrag\nDie Frist beträgt 30 Tage.', 'Vertrag', 'Vertrag\nDie Frist beträgt 60 Werktage.');
  const row = model.rows.find(r => r.kind !== 'equal');
  assert.equal(row.kind, 'across');
  assert.equal(row.bBlock, null);
  assert.ok(row.segments.a.some(s => s.kind === 'del'));
  assert.ok(row.segments.c.some(s => s.kind === 'ins'));
  assert.deepEqual(texts(row), {
    a: 'Die Frist beträgt 30 Tage.',
    b: '',
    c: 'Die Frist beträgt 60 Werktage.',
  });
});

test('B insertion that C keeps is added in B and plain in C', () => {
  const model = tri('Vertrag', 'Vertrag\nNeu: Prüfungsrecht.', 'Vertrag\nNeu: Prüfungsrecht.');
  const row = model.rows.find(r => r.kind !== 'equal');
  assert.equal(row.kind, 'b-inserted');
  assert.equal(row.segments.b.map(s => s.kind).join(','), 'ab-ins');
  assert.equal(row.segments.c.every(s => s.kind === 'plain'), true);
});

test('B insertion that C drops is amber in B and absent in C', () => {
  const model = tri('Vertrag', 'Vertrag\nNeu: Prüfungsrecht.', 'Vertrag');
  const row = model.rows.find(r => r.kind !== 'equal');
  assert.equal(row.kind, 'b-only');
  assert.equal(row.segments.b.map(s => s.kind).join(','), 'both');
});

test('both transitions changing the same sentence are tracked separately', () => {
  const model = tri('Frist 30 Tage.', 'Frist 45 Tage.', 'Frist 90 Tage.');
  const row = model.rows[0];
  assert.equal(row.kind, 'both');
  assert.equal(row.segments.b.map(s => s.kind).join(','), 'plain,both,plain');
  assert.equal(row.segments.c.map(s => s.kind).join(','), 'plain,ins,plain');
});

test('segments always reproduce the source text exactly', () => {
  const cases = [
    ['Frist 30 Tage.', 'Frist 45 Tage.', 'Frist 90 Tage.'],
    ['Die Frist beträgt 30 Tage.', 'Die Frist beträgt 30 Werktage.', 'Die Frist beträgt 30 Tage.'],
    ['A\nB\nC', 'A\nC', 'A\nB\nC\nD'],
    ['Preis 1.000,00 € netto.', 'Preis 2.000,00 € brutto.', 'Preis 2.000,00 € netto.'],
  ];
  for (const [a, b, c] of cases) {
    const model = tri(a, b, c);
    for (const row of model.rows) {
      const t = texts(row);
      assert.equal(t.a, row.aBlock ? row.aBlock.text : '', 'A side lost text');
      assert.equal(t.b, row.bBlock ? row.bBlock.text : '', 'B side lost text');
      assert.equal(t.c, row.cBlock ? row.cBlock.text : '', 'C side lost text');
    }
  }
});

test('a restore is paired even when A-only and C-only sit in different B gaps', () => {
  const A = ['Clause 1', 'The term is 60 days.', 'Clause 2', 'Audit rights apply.', 'Clause 3', 'Restored clause.'].join('\n');
  const B = ['Clause 1', 'The term is 45 days.', 'Clause 2', 'Audit rights apply.', 'Clause 4', 'A and B only.'].join('\n');
  const C = ['Clause 1', 'The term is 30 days.', 'Clause 2', 'Audit rights apply.', 'Clause 3', 'Restored clause.', 'Clause 4', 'A and B only.'].join('\n');
  const model = tri(A, B, C);
  const restored = model.rows.filter(row => row.kind === 'restored');
  assert.equal(restored.length, 1, 'one restored paragraph');
  assert.equal(restored[0].aBlock.text, 'Restored clause.');
  assert.equal(restored[0].cBlock.text, 'Restored clause.');
  assert.equal(restored[0].segments.a.map(s => s.kind).join(','), 'plain');
  assert.equal(restored[0].segments.c.map(s => s.kind).join(','), 'restored');
  assert.equal(model.rows.filter(row => row.kind === 'a-only').some(row => row.aBlock.text === 'Restored clause.'), false);
  assert.equal(model.rows.filter(row => row.kind === 'c-only').some(row => row.cBlock.text === 'Restored clause.'), false);
});

/* ── Report ───────────────────────────────────────────────────────────── */

for (const f of failures) console.error(f);
if (failures.length) {
  console.error(`\n${passed} passed, ${failures.length} failed`);
  process.exit(1);
}
console.log(`✓ ${passed} three-way tests passed.`);
