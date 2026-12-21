"""Unit tests for scripts/check_coverage_ratchet.py (Phase 50, TEST-08 / D-02)."""

from __future__ import annotations

import json
import sys
from pathlib import Path
from unittest.mock import MagicMock, patch

import pytest

REPO_ROOT = Path(__file__).resolve().parent.parent.parent
sys.path.insert(0, str(REPO_ROOT / "scripts"))

import check_coverage_ratchet as ratchet  # noqa: E402


def test_load_ratchet_config_supports_dict_and_numeric_entries(tmp_path: Path) -> None:
    cfg = tmp_path / "ratchet.json"
    cfg.write_text(
        json.dumps(
            {
                "layers": {
                    "core": {"floor": 95, "source": "py_modules/core"},
                    "main": 42.5,
                }
            }
        ),
        encoding="utf-8",
    )
    loaded = ratchet.load_ratchet_config(cfg)
    assert loaded == {
        "core": {"floor": 95.0, "source": "py_modules/core"},
        "main": {"floor": 42.5, "source": "main"},
    }


def test_build_pytest_command_includes_branch_and_fail_under() -> None:
    cmd = ratchet.build_pytest_command("py_modules/core", 95.0)
    assert "--cov=py_modules/core" in cmd
    assert "--cov-branch" in cmd
    assert "--cov-fail-under=95.0" in cmd
    assert "tests/unit" in cmd
    assert "tests/e2e" in cmd


def test_evaluate_all_from_json_passes_and_fails_accurately() -> None:
    cov_data = {
        "files": {
            str(REPO_ROOT / "py_modules" / "core" / "a.py"): {
                "summary": {
                    "covered_lines": 19,
                    "num_statements": 20,
                    "covered_branches": 10,
                    "num_branches": 10,
                }
            },
            str(REPO_ROOT / "main.py"): {
                "summary": {
                    "covered_lines": 1,
                    "num_statements": 10,
                    "covered_branches": 0,
                    "num_branches": 2,
                }
            },
        }
    }
    layers = {
        "core": {"floor": 95.0, "source": "py_modules/core"},
        "main": {"floor": 50.0, "source": "main"},
    }
    ok, report = ratchet.evaluate_all_from_json(cov_data, layers)
    assert ok is False
    assert any("[PASS] core" in line for line in report)
    assert any("[FAIL] main" in line for line in report)

    layers["main"]["floor"] = 8.0
    ok2, _ = ratchet.evaluate_all_from_json(cov_data, layers)
    assert ok2 is True


def test_main_rejects_unknown_layer(tmp_path: Path, capsys: pytest.CaptureFixture[str]) -> None:
    cfg = tmp_path / "ratchet.json"
    cfg.write_text(json.dumps({"layers": {"core": {"floor": 95}}}), encoding="utf-8")
    rc = ratchet.main(["--layer", "nonexistent", "--config", str(cfg)])
    assert rc == 2
    assert "unknown layer" in capsys.readouterr().err


def test_main_single_layer_invokes_subprocess_with_exit_code(tmp_path: Path) -> None:
    cfg = tmp_path / "ratchet.json"
    cfg.write_text(json.dumps({"layers": {"core": {"floor": 95, "source": "py_modules/core"}}}), encoding="utf-8")
    fake_proc = MagicMock(returncode=1)
    with patch.object(ratchet.subprocess, "run", return_value=fake_proc) as run_mock:
        rc = ratchet.main(["--layer", "core", "--config", str(cfg)])
    assert rc == 1
    called_cmd = run_mock.call_args.args[0]
    assert "--cov=py_modules/core" in called_cmd
    assert "--cov-branch" in called_cmd
    assert "--cov-fail-under=95.0" in called_cmd


def test_repo_ratchet_config_enforces_95_floor_for_core_contracts_domains() -> None:
    cfg_path = REPO_ROOT / "scripts" / "coverage_ratchet.json"
    loaded = ratchet.load_ratchet_config(cfg_path)
    for layer in ("contracts", "core", "domains", "features", "integrations", "rpc", "main"):
        assert layer in loaded, f"Missing layer {layer} in coverage_ratchet.json"
    for layer in ("core", "contracts", "domains"):
        assert loaded[layer]["floor"] >= 95.0
