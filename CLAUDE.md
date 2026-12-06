# Working on Doc Diff Cubed

## Language on GitHub

Everything that appears on GitHub is in English: `README.md` and docs, the repository description, release titles and release notes, commit messages, pull request titles and descriptions, issue and review comments, and code comments. Write English even when the request came in German.

The UI ships German, English and Simplified Chinese (`de`, `en`, `zh` in `src/js/01-i18n.js`), auto-detecting the browser language and offering a language menu in the header bar. Every key must exist in all three dictionaries. Domain-specific German legal and construction terms (`Urkalkulation`, `Zuschlag`, `Pauschalfestpreis`) stay in German inside the German sample fixtures.

## Build & Verification

Always edit the sources and run the build plus checks:

- `src/template.html`: page shell, `<head>`, and static markup
- `src/styles.css`: all app styles
- `src/js/*.js`: app code, concatenated in file-name order into one classic `<script>` (shared scope, no modules)

Never hand-edit `DocDiffCubed.html`; it is generated. The fork ships as one offline file (GitHub Releases), so there is no hosted website build and no canonical/hreflang metadata. The static HTML is German; the app follows the browser language at runtime. Repository links come from `GITHUB_OWNER` / `GITHUB_REPO` in `scripts/build.py`.


```sh
python3 scripts/build.py
node scripts/check.mjs
```

Never introduce external URLs, CDNs, or browser storage APIs (`localStorage`, `sessionStorage`, `indexedDB`, `document.cookie`).
