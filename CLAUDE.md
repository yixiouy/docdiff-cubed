# Working on Doc Diff Cubed

## Language on GitHub

Everything that appears on GitHub is in English: `README.md` and docs, the repository description, release titles and release notes, commit messages, pull request titles and descriptions, issue and review comments, and code comments. Write English even when the request came in German.

The UI ships German, English and Simplified Chinese (`de`, `en`, `zh` in `src/js/01-i18n.js`). It opens in English by default regardless of the browser language, with a language menu in the header bar for switching at runtime. Every key must exist in all three dictionaries. Domain-specific German legal and construction terms (`Urkalkulation`, `Zuschlag`, `Pauschalfestpreis`) stay in German inside the German sample fixtures.

## Build & Verification

Always edit the sources and run the build plus checks:

- `src/template.html`: page shell, `<head>`, and static markup
- `src/styles.css`: all app styles
- `src/js/*.js`: app code, concatenated in file-name order into one classic `<script>` (shared scope, no modules)

Never hand-edit `DocDiffCubed.html`; it is generated from the `src/` files. The fork ships as one self-contained file (GitHub Releases) and the same bundle is deployed to GitHub Pages, with no separate website build and no canonical/hreflang metadata. The static HTML and the initial runtime language are English; visitors can switch language in the UI. Repository links come from `GITHUB_OWNER` / `GITHUB_REPO` in `scripts/build.py`.


```sh
python3 scripts/build.py
node scripts/check.mjs
```

Never introduce external URLs, CDNs, or browser storage APIs (`localStorage`, `sessionStorage`, `indexedDB`, `document.cookie`).
