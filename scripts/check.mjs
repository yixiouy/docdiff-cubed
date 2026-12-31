#!/usr/bin/env node
/**
 * Automated security, privacy and build integrity checks for Doc Diff Cubed.
 *
 * The fork ships as one self-contained HTML file (GitHub Releases and GitHub Pages).
 * These checks verify the single bundle: no network capability, no persistence,
 * no links back to the upstream author's website, all three languages in sync, English as the
 * default page language, and the diff / export / session unit tests.
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const bundlePath = path.join(root, 'DocDiffCubed.html');
const jsDir = path.join(root, 'src', 'js');

assert.ok(fs.existsSync(bundlePath), 'DocDiffCubed.html must exist (run scripts/build.py)');
const bundle = fs.readFileSync(bundlePath, 'utf8');

// 1. Unreplaced template placeholders must not exist
const leftover = bundle.match(/__[A-Z][A-Z0-9_]*(?::\w+)?__/g) || [];
assert.deepEqual([...new Set(leftover)], [], `Unreplaced placeholders: ${[...new Set(leftover)].join(', ')}`);

// 2. Security & Privacy invariants
assert.ok(bundle.includes('<html lang="en">'), 'DocDiffCubed.html must render its static page in English');
assert.ok(!bundle.includes('data-page-lang'), 'Default language must not depend on a per-page language pin');
assert.ok(bundle.includes("const initialLang = 'en';"), 'The app must open in English regardless of browser language');
assert.ok(
  bundle.includes("connect-src 'none'"),
  "CSP must enforce connect-src 'none' to block outbound network traffic"
);
assert.ok(bundle.includes("form-action 'none'"), "CSP must enforce form-action 'none'");
assert.ok(bundle.includes('<meta name="referrer" content="no-referrer" />'), 'Must include strict no-referrer meta tag');
assert.ok(!bundle.includes('<script src='), 'Must not include any external <script src=...> tags');
assert.ok(
  !bundle.includes('cdnjs.cloudflare.com') && !bundle.includes('fonts.googleapis.com'),
  'Must not reference any external CDNs or font servers'
);
assert.ok(!/<link[^>]+rel="stylesheet"[^>]+href="https?:/.test(bundle), 'Must not load external stylesheets');

// The fork must not claim, link to or phone home to the upstream author's website.
assert.ok(!/docdiff\.app/i.test(bundle), 'DocDiffCubed.html must not reference docdiff.app');
assert.ok(!/Im Palert|56253 Treis-Karden/i.test(bundle), 'Upstream home address must not ship in the fork');
assert.ok(!/impressum\.html|datenschutz\.html/i.test(bundle), 'Upstream legal pages must not be linked');
assert.ok(bundle.includes('https://github.com/tschnorpfeil/docdiff'), 'Upstream credit link missing');

// 3. Audit our own application code (src/js/*.js, concatenated in build order)
const appJsFiles = fs.readdirSync(jsDir).filter(f => f.endsWith('.js')).sort();
const appJsCode = appJsFiles.map(f => fs.readFileSync(path.join(jsDir, f), 'utf8')).join('\n');
new vm.Script(appJsCode, { filename: 'src/js/*.js' });

for (const requiredFn of [
  'function revertRowToOriginal(',
  'function startInlineClauseEdit(',
  'function performUndo(',
  'function copyFinalTextToClipboard(',
  'function buildThreeWayModel(',
]) {
  assert.ok(appJsCode.includes(requiredFn), `Missing required function: ${requiredFn}`);
}

// Match any mention (dot, bracket or bare access), not just `localStorage.`
for (const forbiddenStorage of ['localStorage', 'sessionStorage', 'indexedDB', 'document.cookie', 'caches.open', 'openDatabase']) {
  const pattern = new RegExp(`\\b${forbiddenStorage.replace('.', '\\.')}\\b`);
  assert.ok(
    !pattern.test(appJsCode),
    `App script must never use ${forbiddenStorage} (strict zero-persistence requirement)`
  );
}

// 4. German, English and Chinese dictionaries must stay in sync
const i18nSandbox = {};
vm.runInNewContext(fs.readFileSync(path.join(jsDir, '01-i18n.js'), 'utf8') + '\nthis.I18N = I18N;', i18nSandbox);
const { I18N } = i18nSandbox;
assert.ok(I18N && I18N.de && I18N.en && I18N.zh, 'de, en and zh i18n dictionaries must exist');

const deKeys = Object.keys(I18N.de).sort();
const enKeys = Object.keys(I18N.en).sort();
const zhKeys = Object.keys(I18N.zh).sort();
for (const lang of ['de', 'en', 'zh']) {
  for (const [key, value] of Object.entries(I18N[lang])) {
    assert.ok(typeof value === 'string' && value.trim(), `i18n ${lang}.${key} must be a non-empty string`);
  }
}
assert.deepEqual(enKeys, deKeys, 'German and English i18n keys must match 1:1');
assert.deepEqual(zhKeys, deKeys, 'Chinese and German i18n keys must match 1:1');

// The CSP quoted in the docs must match the one that actually ships
const shippedCsp = bundle.match(/<meta http-equiv="Content-Security-Policy" content="([^"]*)"/)[1];
for (const doc of ['README.md', 'SECURITY.md']) {
  const quoted = fs.readFileSync(path.join(root, doc), 'utf8').match(/<meta http-equiv="Content-Security-Policy" content="([^"]*)"/);
  assert.ok(quoted && quoted[1] === shippedCsp, `${doc} must quote the shipped Content-Security-Policy verbatim`);
}

// PDF.js must never compile fonts via eval / new Function (CVE-2024-4367 hardening)
assert.ok(appJsCode.includes('isEvalSupported: false'), 'PDF.js getDocument() must pass isEvalSupported: false');

// 5. Side by side, both versions must have exactly the same text width (unchanged paragraphs wrap alike)
{
  const css = fs.readFileSync(path.join(root, 'src', 'styles.css'), 'utf8');
  const rule = sel => (css.match(new RegExp(`(^|\\n)${sel.replace(/[.#]/g, '\\$&')} \\{([^}]*)\\}`)) || [])[2] || '';
  assert.match(css, /#sheet-left \.clause,\s*#sheet-right \.clause,\s*#sheet-unified \.clause \{\s*padding-right: var\(--rv-gutter\);/, 'left and right clauses share the review gutter');
  assert.match(css, /\.doc-pane-left,\s*\.doc-pane-right \{\s*scrollbar-gutter: stable;/, 'both panes reserve the same scrollbar gutter');
  assert.ok(!/scrollbar-width: none|border-(left|right)/.test(rule('.doc-pane-left') + rule('.doc-pane-right')), 'no hidden scrollbar or border that narrows one pane');
}

// 6. Head metadata and static landing text
// Links in the i18n source are tokens; build.py resolves them. Mirror that here, reading the
// repository slug from build.py so the checks keep working after the owner is filled in.
const buildPy = fs.readFileSync(path.join(root, 'scripts', 'build.py'), 'utf8');
const owner = buildPy.match(/GITHUB_OWNER = "([^"]+)"/)[1];
const repo = buildPy.match(/GITHUB_REPO = "([^"]+)"/)[1];
const REPO_URL = `https://github.com/${owner}/${repo}`;
const LINKS = {
  __REPO_URL__: REPO_URL,
  __REPO_RAW_URL__: `${REPO_URL}/raw/main/DocDiffCubed.html`,
  __REPO_RELEASES_URL__: `${REPO_URL}/releases/latest`,
  __UPSTREAM_URL__: 'https://github.com/tschnorpfeil/docdiff',
};
const resolveLinks = s => Object.entries(LINKS).reduce((out, [token, url]) => out.replaceAll(token, url), s);
assert.ok(bundle.includes(REPO_URL), `Fork repository link missing: ${REPO_URL}`);
const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', '#x27': "'", '#39': "'", nbsp: ' ' };
const decodeEntities = s => s.replace(/&(amp|lt|gt|quot|#x27|#39|nbsp);/g, (_, e) => ENTITIES[e]);
const plainText = s => decodeEntities(s.replace(/<\/p>\s*<p>/g, ' ').replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();
const metaContent = (head, attr, name) => {
  const all = [...head.matchAll(new RegExp(`<meta ${attr}="${name}" content="([^"]*)"`, 'g'))];
  assert.equal(all.length, 1, `Expected exactly one <meta ${attr}="${name}">`);
  return decodeEntities(all[0][1]);
};

const strings = I18N.en;
const bodyStart = bundle.indexOf('<body');
const head = bundle.slice(0, bodyStart);
const firstScript = bundle.indexOf('<script>', bodyStart);
const staticMarkup = bundle.slice(bodyStart, firstScript);

assert.equal(bundle.match(/<meta http-equiv="Content-Security-Policy" content="([^"]*)"/)[1], shippedCsp, 'CSP must match');
assert.ok(bundle.includes('<meta name="referrer" content="no-referrer" />'), 'no-referrer meta missing');
assert.ok(!bundle.includes('<script src='), 'must not load external scripts');

assert.equal(head.match(/<title>([^<]*)<\/title>/)[1], strings.metaTitle, '<title> must be i18n metaTitle');
const title = strings.metaTitle;
assert.ok(title.length >= 20 && title.length <= 65, `title length ${title.length} (20–65)`);
const description = metaContent(head, 'name', 'description');
assert.equal(description, strings.metaDescription, 'meta description must be i18n metaDescription');
assert.ok(description.length >= 70 && description.length <= 160, `description length ${description.length} (70–160)`);
assert.equal(metaContent(head, 'name', 'application-name'), 'Doc Diff Cubed');
assert.ok(head.includes('<meta name="theme-color"'), 'theme-color missing');
assert.ok(!/rel="canonical"|hreflang=/.test(head), 'A single offline file must not declare canonical/hreflang URLs');

// Static landing text is rendered from the English i18n dictionary (default for crawlers and no-JS visitors)
let rendered = 0;
for (const m of staticMarkup.matchAll(/<(\w+)[^>]*?\sdata-i18n(-html)?="(\w+)"[^>]*>([\s\S]*?)<\/\1>/g)) {
  const [, , isHtml, key, inner] = m;
  assert.ok(key in strings, `unknown i18n key ${key}`);
  const expected = resolveLinks(strings[key]);
  if (isHtml) assert.equal(inner, expected, `data-i18n-html="${key}" not rendered for en`);
  else assert.equal(decodeEntities(inner), expected, `data-i18n="${key}" not rendered for en`);
  rendered++;
}
assert.ok(rendered > 40, `expected the landing text to be rendered (${rendered} elements)`);

const h1s = [...staticMarkup.matchAll(/<h1\b([^>]*)>([\s\S]*?)<\/h1>/g)].filter(m => !m[1].includes('compare-only'));
assert.equal(h1s.length, 1, 'exactly one landing <h1>');
assert.equal(plainText(h1s[0][2]), plainText(strings.heroTitle), 'landing <h1> text');
assert.ok(!/<img(?![^>]*\balt=)[^>]*>/.test(staticMarkup), 'every <img> needs alt text');

// Fork attribution must be visible: About dialog, credits in the footer, upstream link
for (const id of ['about-modal', 'i18n-about-body', 'about-version', 'btn-about-info']) {
  assert.ok(staticMarkup.includes(`id="${id}"`), `missing About element #${id}`);
}
assert.ok(staticMarkup.includes('class="lp-link btn-open-about"'), 'footer About link missing');
assert.ok(staticMarkup.includes('data-i18n="footerCredit"'), 'footer upstream credit missing');
assert.ok(I18N.zh.heroTitle.includes('轻松</ins>对比文档'), 'Chinese headline must read “轻松对比文档”');

// Fork hygiene: every language credits upstream, names the author, states that this is an
// unofficial fork and thanks the author — that attribution must not be dropped by accident.
for (const lang of ['de', 'en', 'zh']) {
  const about = I18N[lang].aboutBodyHtml;
  assert.ok(about.includes('__UPSTREAM_URL__'), `${lang}: About dialog must link the upstream project`);
  assert.ok(about.includes('Tobias Schnorpfeil'), `${lang}: About dialog must name the upstream author`);
  assert.ok(/inoffiziell|unofficial|非官方/.test(about), `${lang}: About dialog must say this is an unofficial fork`);
  assert.ok(/THIRD_PARTY_NOTICES/.test(about), `${lang}: About dialog must point to the third-party notices`);
}
assert.ok(/Thanks to Tobias|Danke an Tobias|感谢原作者/.test(I18N.en.aboutBodyHtml + I18N.de.aboutBodyHtml + I18N.zh.aboutBodyHtml), 'About dialog must thank the upstream author');
assert.ok(bundle.includes('Doc Diff Cubed'), 'the product name must read “Doc Diff Cubed”');

console.log(`✓ Security, privacy and attribution checks passed (${deKeys.length} i18n keys in de/en/zh).`);

// 7. The comparison Web Worker must produce exactly the main-thread results
await import('./check-diff-worker.mjs');

// 8. Unit tests for the pure export builders (docx, HTML, Markdown, file names)
await import('./test-export.mjs');
// 9. Diff core unit tests (word-diff invariant, alignment, header/footer, PDF intake helpers)
execFileSync(process.execPath, [path.join(__dirname, 'test-core.mjs')], { stdio: 'inherit' });
// 9. Three-way model (pairwise merge, four B states, reverted changes)
execFileSync(process.execPath, [path.join(__dirname, 'test-threeway.mjs')], { stdio: 'inherit' });
// 9. App state guards (edits/exports during a running comparison, dirty flag after copy/print)
execFileSync(process.execPath, [path.join(__dirname, 'test-app-state.mjs')], { stdio: 'inherit' });

console.log('✓ All build, security, privacy, i18n and unit checks passed.');
