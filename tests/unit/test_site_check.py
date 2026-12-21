"""Unit tests for the static site CSP/dashboard gate in scripts/check-docs-sync.mjs."""

from __future__ import annotations

import json
import subprocess
from pathlib import Path
from typing import Any

REPO_ROOT = Path(__file__).resolve().parents[2]
SCRIPT_PATH = REPO_ROOT / "scripts" / "check-docs-sync.mjs"

VALID_HTML = """<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy"
  content="default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'">
<link rel="stylesheet" href="styles.css">
</head>
<body>
<section id="dashboard"><h2>Dashboard</h2></section>
<a href="https://github.com/Siroopfles/Deckify" target="_blank" rel="noopener noreferrer">Repo</a>
<script src="app.js" defer></script>
</body>
</html>
"""

VALID_APP_JS = 'document.addEventListener("DOMContentLoaded", function () {});\n'
VALID_CSS = "body { margin: 0; }\n"
VALID_DASHBOARD_DATA = {
    "version": "0.8.0-beta.6",
    "repo": "Siroopfles/Deckify",
    "releases": [],
    "changelog": [],
    "docs": [],
    "badges": [],
}
VALID_DEPLOY_WF = """name: Deploy Pages
jobs:
  deploy:
    steps:
      - name: Build site
        run: |
          cp site/index.html _site/
          cp site/app.js _site/app.js
          cp site/styles.css _site/styles.css
          cp site/dashboard-data.json _site/dashboard-data.json
"""


def _write_valid_fixture(root: Path) -> None:
    site = root / "site"
    wf_dir = root / ".github" / "workflows"
    site.mkdir(parents=True, exist_ok=True)
    wf_dir.mkdir(parents=True, exist_ok=True)
    (site / "index.html").write_text(VALID_HTML, encoding="utf-8")
    (site / "app.js").write_text(VALID_APP_JS, encoding="utf-8")
    (site / "styles.css").write_text(VALID_CSS, encoding="utf-8")
    (site / "dashboard-data.json").write_text(json.dumps(VALID_DASHBOARD_DATA), encoding="utf-8")
    (wf_dir / "deploy-pages.yml").write_text(VALID_DEPLOY_WF, encoding="utf-8")


def _run_check_site(root: Path, csp_allowlist: list[dict[str, Any]] | None = None) -> list[str]:
    opts = {} if csp_allowlist is None else {"cspAllowlist": csp_allowlist}
    code = (
        f"import {{ checkSite }} from {json.dumps(SCRIPT_PATH.as_uri())};"
        f"const errs = checkSite({json.dumps(str(root))}, {json.dumps(opts)});"
        "console.log(JSON.stringify(errs));"
    )
    proc = subprocess.run(
        ["node", "--input-type=module", "-e", code],
        cwd=REPO_ROOT,
        stdin=subprocess.DEVNULL,
        capture_output=True,
        text=True,
        check=True,
    )
    result = json.loads(proc.stdout.strip())
    assert isinstance(result, list)
    return result


def test_real_repo_passes_check_docs_sync() -> None:
    proc = subprocess.run(
        ["node", str(SCRIPT_PATH)],
        cwd=REPO_ROOT,
        stdin=subprocess.DEVNULL,
        capture_output=True,
        text=True,
    )
    assert proc.returncode == 0, proc.stderr or proc.stdout
    assert "PASSED" in proc.stdout


def test_valid_fixture_passes(tmp_path: Path) -> None:
    _write_valid_fixture(tmp_path)
    assert _run_check_site(tmp_path) == []


def test_inline_onclick_fails(tmp_path: Path) -> None:
    _write_valid_fixture(tmp_path)
    html = VALID_HTML.replace(
        "<h2>Dashboard</h2>",
        '<button onclick="alert(1)">Click</button>',
    )
    (tmp_path / "site" / "index.html").write_text(html, encoding="utf-8")
    errors = _run_check_site(tmp_path)
    assert any("inline event handler" in e for e in errors)


def test_inline_script_fails(tmp_path: Path) -> None:
    _write_valid_fixture(tmp_path)
    html = VALID_HTML.replace("</body>", "<script>alert(1)</script></body>")
    (tmp_path / "site" / "index.html").write_text(html, encoding="utf-8")
    errors = _run_check_site(tmp_path)
    assert any("inline <script>" in e for e in errors)


def test_innerhtml_in_app_js_fails(tmp_path: Path) -> None:
    _write_valid_fixture(tmp_path)
    (tmp_path / "site" / "app.js").write_text("el.innerHTML = '<b>x</b>';\n", encoding="utf-8")
    errors = _run_check_site(tmp_path)
    assert any("innerHTML" in e for e in errors)


def test_missing_csp_meta_fails(tmp_path: Path) -> None:
    _write_valid_fixture(tmp_path)
    csp_tag = (
        '<meta http-equiv="Content-Security-Policy"\n'
        "  content=\"default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'\">"
    )
    html = VALID_HTML.replace(csp_tag, "")
    (tmp_path / "site" / "index.html").write_text(html, encoding="utf-8")
    errors = _run_check_site(tmp_path)
    assert any("missing Content-Security-Policy" in e for e in errors)


def test_missing_dashboard_data_fails(tmp_path: Path) -> None:
    _write_valid_fixture(tmp_path)
    (tmp_path / "site" / "dashboard-data.json").unlink()
    errors = _run_check_site(tmp_path)
    assert any("dashboard-data.json" in e for e in errors)


def test_missing_deploy_copy_fails(tmp_path: Path) -> None:
    _write_valid_fixture(tmp_path)
    wf = VALID_DEPLOY_WF.replace("cp site/dashboard-data.json _site/dashboard-data.json\n", "")
    (tmp_path / ".github" / "workflows" / "deploy-pages.yml").write_text(wf, encoding="utf-8")
    errors = _run_check_site(tmp_path)
    assert any("dashboard-data.json" in e for e in errors)


def test_unsafe_inline_without_allowlist_fails(tmp_path: Path) -> None:
    _write_valid_fixture(tmp_path)
    html = VALID_HTML.replace("style-src 'self'", "style-src 'self' 'unsafe-inline'")
    (tmp_path / "site" / "index.html").write_text(html, encoding="utf-8")
    errors = _run_check_site(tmp_path)
    assert any("unsafe-inline" in e and "style-src" in e for e in errors)


def test_unsafe_inline_with_allowlist_and_reason_passes(tmp_path: Path) -> None:
    _write_valid_fixture(tmp_path)
    html = VALID_HTML.replace("style-src 'self'", "style-src 'self' 'unsafe-inline'")
    (tmp_path / "site" / "index.html").write_text(html, encoding="utf-8")
    allowlist = [
        {
            "directive": "style-src",
            "value": "'unsafe-inline'",
            "reason": "Temporary fixture motivation for test coverage.",
        }
    ]
    assert _run_check_site(tmp_path, csp_allowlist=allowlist) == []


def test_unsafe_inline_with_allowlist_without_reason_fails(tmp_path: Path) -> None:
    _write_valid_fixture(tmp_path)
    html = VALID_HTML.replace("style-src 'self'", "style-src 'self' 'unsafe-inline'")
    (tmp_path / "site" / "index.html").write_text(html, encoding="utf-8")
    allowlist = [
        {
            "directive": "style-src",
            "value": "'unsafe-inline'",
            "reason": "   ",
        }
    ]
    errors = _run_check_site(tmp_path, csp_allowlist=allowlist)
    assert any("unsafe-inline" in e for e in errors)


def test_external_img_src_without_allowlist_fails(tmp_path: Path) -> None:
    _write_valid_fixture(tmp_path)
    html = VALID_HTML.replace("img-src 'self'", "img-src 'self' https://img.shields.io")
    (tmp_path / "site" / "index.html").write_text(html, encoding="utf-8")
    errors = _run_check_site(tmp_path)
    assert any("img-src" in e and "https://img.shields.io" in e for e in errors)


def test_external_img_src_with_allowlist_and_reason_passes(tmp_path: Path) -> None:
    _write_valid_fixture(tmp_path)
    html = VALID_HTML.replace("img-src 'self'", "img-src 'self' https://img.shields.io")
    (tmp_path / "site" / "index.html").write_text(html, encoding="utf-8")
    allowlist = [
        {
            "directive": "img-src",
            "value": "https://img.shields.io",
            "reason": "Explicit fixture allowlist test.",
        }
    ]
    assert _run_check_site(tmp_path, csp_allowlist=allowlist) == []


def test_target_blank_without_rel_fails(tmp_path: Path) -> None:
    _write_valid_fixture(tmp_path)
    html = VALID_HTML.replace(' rel="noopener noreferrer"', "")
    (tmp_path / "site" / "index.html").write_text(html, encoding="utf-8")
    errors = _run_check_site(tmp_path)
    assert any("noopener noreferrer" in e for e in errors)
