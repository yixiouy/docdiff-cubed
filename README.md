<p align="center">  
  <picture>  
    <source media="(prefers-color-scheme: dark)" srcset="docs/logo-dark-square.png">  
    <source media="(prefers-color-scheme: light)" srcset="docs/logo-light-square.png">  
    <img alt="Doc Diff logo" src="docs/logo-light-square.png" width="96" height="96">  
  </picture>  
</p>

<h1 align="center">Doc Diff Cubed</h1>

<p align="center">  
  An unofficial fork of <a href="https://github.com/tschnorpfeil/docdiff">Doc Diff</a> by Tobias Schnorpfeil.  
  Compare <strong>three versions</strong> of a document (A → B → C) side by side in the browser.  
  
  Every changed word is marked, and nothing is ever uploaded.  
</p>

<p align="center">  
  <a href="https://yixiouy.github.io/docdiff-cubed/">Open the web app</a> ·<br>
  <a href="https://github.com/yixiouy/docdiff-cubed/releases/latest">Download the single HTML file</a> ·  
  <a href="https://github.com/yixiouy/docdiff-cubed">Source code</a> ·  
  <a href="https://github.com/tschnorpfeil/docdiff">Upstream project</a> ·  
  MIT license  
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/screenshot-dark.png">
    <source media="(prefers-color-scheme: light)" srcset="docs/screenshot-light.png">
    <img alt="Three versions of a contract side by side: removed text struck through in red, added text in green, and a list of changes on the right." src="docs/screenshot-light.png" width="100%">
  </picture>
</p>

## Why this fork exists

I regularly have to compare **three versions of the same article**: the original, an edited draft, and the final revision. I wanted one screen that shows A → B → C at the same time, with the differences marked word by word.

That is why this fork exists. [Doc Diff](https://github.com/tschnorpfeil/docdiff) already did two-version comparison extremely well — offline, in one HTML file, with careful word-level marks and a real review workflow. Rather than start from scratch, I extended it:

- a third document slot and a three-column view,
- pairwise views for A–B, B–C and the net change A–C,
- overlays that keep the A→B and B→C layers distinguishable,
- three-way reports and exports,
- a Chinese interface (the original ships German and English),
- and the little things that three documents need (reordering, per-layer rulers, states such as “changed twice” or “B change undone”).

## Credit where it belongs

**Doc Diff Cubed is an unofficial fork of [Doc Diff](https://github.com/tschnorpfeil/docdiff) by Tobias Schnorpfeil**, released under the MIT License. It is based on Doc Diff 1.7.0 (upstream commit `1e3f298`).

The comparison engine, paragraph alignment, word diff, PDF and Word import, the review workflow, the two-version views and the original exports are his work. The three-version model, the A/B/C slots, the three-way views and exports, the Chinese translation and the fork-specific interface changes were added here.

Thank you, Tobias — for building a tool that takes documents and their readers seriously, and for releasing it under a licence that lets others extend it.

The original copyright notice is kept verbatim in [LICENSE](LICENSE), with a separate line for the fork's own changes. Bundled third-party libraries and fonts are listed in [THIRD\_PARTY\_NOTICES.md](THIRD_PARTY_NOTICES.md). This fork is independent and is not endorsed by the original author; please do not report fork-specific problems to him. If you only need two versions, use the upstream project — it is smaller and maintained by its author.

### About the name

**Doc Diff Cubed** — *cubed* as in a cube: the tool compares three versions at once and gives you all three pairwise views (A→B, B→C and the net change A→C). The name is plain words on purpose — it reads the same in every language, needs no symbols, and stays searchable. The repository (`docdiff-cubed`) and the download (`DocDiffCubed.html`) simply spell it out.

## What it does

### Three versions at once

- **Three slots, A / B / C.** Drop two files and compare them as a pair, or drop three and get the three-way view. Slots can be replaced or closed individually without disturbing the others.
- **Several views of the same comparison.**
  - **3×** — all three versions in parallel columns.
  - **A–B** and **B–C** — the two pairwise comparisons, with the usual two-version review tools.
  - **A–C** — the net change, computed independently rather than by subtracting B.
- **Two diff layers.** A→B and B→C can be highlighted or muted independently, so a paragraph that changed twice does not turn into visual noise.
- **States that matter in a three-way comparison.** Besides “added” and “removed”, the middle version shows “B only”, “added in B and kept in C”, “removed in C”, “B change undone” (C restores A's wording) and “changed twice”. A and C are also compared directly where B has no paragraph at all.
- **Reordering.** Drag a version onto another, or pick two versions to swap; A, B and C can be arranged freely. The comparison is recomputed for the new order.
- **Two rulers.** One scale for A→B and one for B→C, aligned with the document while it scrolls.
- **A three-way change list** with filters for A→B, B→C and all changes.

### Input formats

PDF with a text layer, Word `.docx`, `.html` (text only), Markdown, plain text (UTF-8/UTF-16), or pasted text. Any combination works — for example a PDF from the other side against your own `.docx` draft. Running headers, footers and page numbers that repeat across pages are hidden automatically.

### Review and editing (two-version views)

- Accept or reject each change, or edit paragraphs of the newer version in place.
- Jump from change to change with `J` / `K`, accept/reject with `A` / `R`, edit with `E`.
- Filter by review status, by kind of change, or isolate numbers, currencies and percentages.
- Search inside the document; the list of changes shows each change in short form.

The three-column view is intentionally read-only: the review actions live in the pairwise views, where “old” and “new” are unambiguous. Accept/reject decisions are not carried from one pairwise view into another.

### Export

From a pairwise view:

- **Final version** — the newer version with your decisions and edits applied, without marks: Word `.docx` (in the original format when the source is a `.docx`), PDF, plain text, or clipboard.
- **Comparison** — old → new with marks, as Word `.docx` with tracked changes (open changes remain tracked, accepted ones are applied), or as a side-by-side / inline PDF.
- **Report** — self-contained HTML or Markdown, including the review status of every change.

From the three-way view:

- **Three-way report** — all A→B and B→C changes in three columns, as HTML, Markdown, or PDF (landscape columns or portrait stack).
- **Final version C** — C without marks, as text or clipboard.
- **Word with tracked changes, one file per pair** — A→B, B→C and A→C. Word only understands a linear revision history, so a single document containing both steps is not possible; the pairwise files are the honest equivalent. When a pair's newer document is a `.docx`, the original formatting is preserved.

### Saved work

The current state — all three documents, their order, the view and layer settings, edits and review status — can be saved as a single `.docdiff` file and opened again later. The format is versioned (v3); files written by older Doc Diff versions (v1/v2) still open as two-version comparisons.

### Languages

The interface opens in **English** by default and is available in **German, English and Simplified Chinese**, switchable at runtime from the top bar or the ⋯ menu. Numbers, dates and CJK text are diffed with script-aware tokenisation, so Chinese documents do not degrade into one-character noise.

## Your documents stay on your device

- **No upload.** Files are read and compared inside the browser tab.
- **No network at all.** The page's Content Security Policy makes the browser block every outbound connection:
  ```html
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; font-src data:; img-src 'self' data: blob:; manifest-src 'self'; connect-src 'none'; media-src 'none'; object-src 'none'; child-src 'none'; worker-src blob:; frame-src 'none'; form-action 'none'; base-uri 'none';" />
  ```
- **Nothing stored.** No account, no cookies, no tracking, no browser storage. Close the tab and everything is gone. (A `.docdiff` file or an export contains the text — store it as carefully as the documents themselves.)
- **Works offline.** The whole app is one HTML file. Download it, disconnect, keep working.
- **Verifiable.** The source is open (MIT); the Network tab shows no request while you compare.

## What it does not do

- **No OCR.** Scanned PDFs without a text layer are rejected with a message.
- **No legacy `.doc` or `.rtf`.** Save them as `.docx` or PDF first.
- **Formatting is not compared.** Bold, fonts, tables and layout are ignored; only the text is compared. Table cells come through as text in reading order.
- **Multi-column PDF layouts** are read line by line and can come out in the wrong order.
- **Moves are only detected when the moved paragraph is identical.** A moved and edited paragraph shows as one deletion and one insertion.
- **Very large documents take a few seconds.** Reading PDFs is the slow part.
- **No single three-version Word file.** Word's tracked changes are linear; the three pairwise files are provided instead.
- It is not a legal review tool. It shows differences in the text; whether they matter is up to you.

## Quick start

1. Open the [hosted web app](https://yixiouy.github.io/docdiff-cubed/), or download [`DocDiffCubed.html`](https://github.com/yixiouy/docdiff-cubed/releases/latest) (one file, about 3 MB).
2. If you downloaded the file, open it from disk — no installation or internet connection needed.
3. Choose two or three versions (file picker, drag and drop, or paste text). There is a built-in three-version example in each language.
4. Go through the changes; export what you need.

## Build from source

The app is plain HTML, CSS and JavaScript — no framework, no package manager, no build dependencies beyond Python 3 and Node.js.

```sh
python3 scripts/build.py   # writes DocDiffCubed.html
node scripts/check.mjs     # security, privacy, i18n and unit checks
```

Sources:

- `src/template.html` — page shell and markup
- `src/styles.css` — styles
- `src/js/*.js` — application code, concatenated in file-name order into one inline script
- `src/worker/compare-worker.js` — the comparison worker
- `vendor/` — inlined fonts and libraries

`scripts/check.mjs` verifies the Content-Security-Policy, the absence of external requests and storage APIs, that German, English and Chinese strings stay in sync, that the banner and About dialog carry the fork attribution, and runs the unit tests for the diff core, the three-way model, the export builders and the app-state guards. CI runs the same and checks that the committed bundle is up to date.

Every repository link in the app — source code, download, About, FAQ, privacy — is derived from `GITHUB_OWNER` and `GITHUB_REPO` at the top of `scripts/build.py`. If you fork this fork, change those two constants and rebuild.

## Releasing

Pushing a tag such as `v3.0.0` builds and verifies the bundle and publishes a GitHub release with `DocDiffCubed.html` attached. The release notes are read from `docs/releases/<tag>.md`; the first line becomes the release title. The current version is also shown in the About dialog.

## Acknowledgements

- **[Doc Diff](https://github.com/tschnorpfeil/docdiff)** by Tobias Schnorpfeil — the original application, and the reason this project is a fork rather than a new tool. MIT licensed.
- **PDF.js** (Mozilla), **Mammoth.js** (Michael Williamson), **jsdiff** (Kevin Decker) and **Geist / Geist Mono** (Vercel) — bundled unchanged so that the app stays one offline file.

The full licence texts are collected in [THIRD\_PARTY\_NOTICES.md](THIRD_PARTY_NOTICES.md).

## License

MIT, see [LICENSE](LICENSE). Original Doc Diff copyright (c) 2026 Tobias Schnorpfeil; fork additions copyright (c) 2026 Doc Diff Cubed contributors.
