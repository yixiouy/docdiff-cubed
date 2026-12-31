#!/usr/bin/env python3
"""
Builds the self-contained single-file bundle `DocDiffCubed.html` from `src/template.html`,
`src/styles.css`, `src/js/*.js` and `vendor/`.

Doc Diff Cubed is a fork of Doc Diff (https://github.com/tschnorpfeil/docdiff). The fork is
distributed as one downloadable HTML file (GitHub Releases) and as the same bundle on GitHub
Pages; there is no separate website build, so the page carries no canonical URL, hreflang
alternates or structured site data.

The static HTML is rendered in English: that is what crawlers, no-JS visitors and the first
paint see. The app opens in English by default and translates every text at runtime when the
visitor picks another language; no preference is stored.
"""
import base64
import html
import json
import os
import re
import subprocess
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FONT_DIR = os.path.join(ROOT, "vendor", "fonts")
LIB_DIR = os.path.join(ROOT, "vendor", "libs")
TEMPLATE_PATH = os.path.join(ROOT, "src", "template.html")
CSS_PATH = os.path.join(ROOT, "src", "styles.css")
JS_DIR = os.path.join(ROOT, "src", "js")
WORKER_DIR = os.path.join(ROOT, "src", "worker")

# ── Fork configuration ────────────────────────────────────────────────────────────────
# Change GITHUB_OWNER once the repository exists, then rerun this script. Every link in
# the page (source code, "about", FAQ, privacy, download) is derived from these values.
GITHUB_OWNER = "yixiouy"
GITHUB_REPO = "docdiff-cubed"
REPO_URL = f"https://github.com/{GITHUB_OWNER}/{GITHUB_REPO}"
REPO_RAW_URL = f"{REPO_URL}/raw/main/DocDiffCubed.html"
REPO_RELEASES_URL = f"{REPO_URL}/releases/latest"
UPSTREAM_URL = "https://github.com/tschnorpfeil/docdiff"
UPSTREAM_NAME = "Doc Diff"
OUTPUT_FILE = "DocDiffCubed.html"

REPLACEMENTS = {
    "__REPO_URL__": REPO_URL,
    "__REPO_RAW_URL__": REPO_RAW_URL,
    "__REPO_RELEASES_URL__": REPO_RELEASES_URL,
    "__UPSTREAM_URL__": UPSTREAM_URL,
}

# Pure diff code shared verbatim between the page and the comparison Web Worker.
WORKER_SHARED_JS = ["04-core.js", "04a-align.js"]
WORKER_SOURCE_PLACEHOLDER = '"__DIFF_WORKER_SOURCE__"'

# Elements whose content the app replaces at runtime (textContent or innerHTML) by an i18n key.
I18N_ELEMENT_RE = re.compile(
    r'<(?P<tag>[a-z][a-z0-9]*)(?P<attrs>[^>]*?\sdata-i18n(?P<html>-html)?="(?P<key>\w+)"[^>]*)>'
    r"(?P<body>.*?)</(?P=tag)>",
    re.S,
)
I18N_LABEL_RE = re.compile(r'<[a-z][a-z0-9]*[^>]*\sdata-i18n-label="(?P<key>\w+)"[^>]*>')


def b64_file(path: str) -> str:
    with open(path, "rb") as f:
        return base64.b64encode(f.read()).decode("ascii")


def read_text(path: str) -> str:
    with open(path, "r", encoding="utf-8") as f:
        return f.read()


def app_js_files() -> list:
    """App scripts, concatenated in file-name order into one classic <script>."""
    return sorted(
        os.path.join(JS_DIR, name) for name in os.listdir(JS_DIR) if name.endswith(".js")
    )


def worker_source(diff_js: str) -> str:
    """Classic worker script: jsdiff + the shared pure core + the worker runtime."""
    parts = ["self.window = self;", diff_js]
    parts += [read_text(os.path.join(JS_DIR, name)) for name in WORKER_SHARED_JS]
    parts.append(read_text(os.path.join(WORKER_DIR, "compare-worker.js")))
    return "\n;\n".join(parts)


def js_string_literal(text: str) -> str:
    """JSON string literal that is also safe inside an inline <script> element."""
    return json.dumps(text).replace("<", "\\u003c").replace(">", "\\u003e")


def load_i18n() -> dict:
    """Evaluates src/js/01-i18n.js with Node and returns the I18N dictionaries."""
    code = read_text(os.path.join(JS_DIR, "01-i18n.js")) + "\nprocess.stdout.write(JSON.stringify(I18N));"
    try:
        out = subprocess.run(
            ["node", "-"], input=code, capture_output=True, text=True, encoding="utf-8", check=True
        )
    except (OSError, subprocess.CalledProcessError) as err:
        sys.exit(f"Could not read src/js/01-i18n.js with Node: {err}")
    return json.loads(out.stdout)


def render_static_text(template: str, strings: dict) -> str:
    """Fills data-i18n / data-i18n-html elements and data-i18n-label attributes (English).

    The static text is the default view for crawlers, no-JS visitors and the first paint. The
    app re-renders it at runtime if the visitor switches language.
    """

    def element(m: re.Match) -> str:
        tag, key, body = m.group("tag"), m.group("key"), m.group("body")
        if re.search(rf"<{tag}\b", body):
            sys.exit(f"Nested <{tag}> inside data-i18n element '{key}' is not supported by build.py")
        if key not in strings:
            sys.exit(f"Unknown i18n key in template: {key}")
        value = strings[key] if m.group("html") else html.escape(strings[key], quote=False)
        return f"<{tag}{m.group('attrs')}>{value}</{tag}>"

    def label(m: re.Match) -> str:
        tag_html, key = m.group(0), m.group("key")
        if key not in strings:
            sys.exit(f"Unknown i18n key in template: {key}")
        value = html.escape(strings[key], quote=True)
        if ' aria-label="' in tag_html:
            return re.sub(r' aria-label="[^"]*"', f' aria-label="{value}"', tag_html, count=1)
        return tag_html.replace(" data-i18n-label=", f' aria-label="{value}" data-i18n-label=', 1)

    return I18N_LABEL_RE.sub(label, I18N_ELEMENT_RE.sub(element, template))


def build_page() -> str:
    template = read_text(TEMPLATE_PATH)
    app_css = read_text(CSS_PATH)
    diff_js = read_text(os.path.join(LIB_DIR, "diff.min.js"))
    app_js = "\n".join(read_text(path) for path in app_js_files())
    if app_js.count(WORKER_SOURCE_PLACEHOLDER) != 1:
        sys.exit(f"Expected exactly one {WORKER_SOURCE_PLACEHOLDER} placeholder in src/js")
    app_js = app_js.replace(WORKER_SOURCE_PLACEHOLDER, js_string_literal(worker_source(diff_js)))

    geist_b64 = b64_file(os.path.join(FONT_DIR, "Geist-Variable.woff2"))
    geist_greek_b64 = b64_file(os.path.join(FONT_DIR, "Geist-Greek-Fallback.woff2"))
    geist_mono_b64 = b64_file(os.path.join(FONT_DIR, "GeistMono-Variable.woff2"))

    pdf_js = read_text(os.path.join(LIB_DIR, "pdf.min.js"))
    pdf_worker_js = read_text(os.path.join(LIB_DIR, "pdf.worker.min.js"))
    mammoth_js = read_text(os.path.join(LIB_DIR, "mammoth.browser.min.js"))

    strings_en = load_i18n()["en"]
    page = render_static_text(template, strings_en)
    page = re.sub(
        r"__I18N:(\w+)__",
        lambda m: html.escape(strings_en[m.group(1)], quote=True),
        page,
    )
    page = page.replace("__HTML_ATTRS__", 'lang="en"').replace("__LANG_LABEL__", "English")
    # App sources go in first so vendor code can never be scanned for placeholders.
    page = (
        page.replace("__APP_CSS__", app_css)
        .replace("__APP_JS__", app_js)
        .replace("__GEIST_B64__", geist_b64)
        .replace("__GEIST_GREEK_B64__", geist_greek_b64)
        .replace("__GEIST_MONO_B64__", geist_mono_b64)
        .replace("__PDF_JS__", pdf_js)
        .replace("__PDF_WORKER_JS__", pdf_worker_js)
        .replace("__MAMMOTH_JS__", mammoth_js)
        .replace("__DIFF_JS__", diff_js)
    )
    for token, value in REPLACEMENTS.items():
        page = page.replace(token, value)
    leftover = set(re.findall(r"__[A-Z][A-Z0-9_]*(?::\w+)?__", page))
    if leftover:
        sys.exit(f"Unreplaced placeholders: {sorted(leftover)}")
    return page


def main() -> None:
    if GITHUB_OWNER == "OWNER":
        print(
            "WARNING: GITHUB_OWNER is still the placeholder 'OWNER'. Repository links in the "
            f"page point to https://github.com/{GITHUB_OWNER}/{GITHUB_REPO} — set GITHUB_OWNER "
            "before publishing.",
            file=sys.stderr,
        )
    page = build_page()
    path = os.path.join(ROOT, OUTPUT_FILE)
    # LF everywhere: check.mjs compares the committed file byte for byte, and a
    # platform-default CRLF write would make that check fail on Windows.
    with open(path, "w", encoding="utf-8", newline="\n") as f:
        f.write(page)
    print(f"Wrote {OUTPUT_FILE} ({len(page):,} bytes)")


if __name__ == "__main__":
    main()
