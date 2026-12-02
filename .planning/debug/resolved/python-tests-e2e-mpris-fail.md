---
status: resolved
trigger: "Onderzoek en fix de falende Python unit/e2e tests in tests/test_e2e_requirements.py en tests/test_mpris.py (momenteel FAILED: failures=30, errors=12 bij `py -3 -m unittest discover -s tests -p \"test_*.py\"`), zodat de volledige Python test suite én Husky pre-commit hook weer groen draaien."
created: 2026-12-02T20:51:30+01:00
updated: 2026-12-02T21:04:30+01:00
---

## Current Focus

hypothesis: Resolved.
test: Ran full `py -3 -m unittest discover -s tests -p "test_*.py"`.
expecting: All 846 tests pass.
next_action: none

## Symptoms

expected: Full Python test suite (`py -3 -m unittest discover -s tests -p "test_*.py"`) and Husky pre-commit hook pass without failures or errors.
actual: `FAILED (failures=30, errors=12)` in `tests/test_e2e_requirements.py` and `tests/test_mpris.py`.
errors: failures=30, errors=12 when running `py -3 -m unittest discover -s tests -p "test_*.py"`.
timeline: Current HEAD.
reproduction: Run `py -3 -m unittest discover -s tests -p "test_*.py"` in `C:\Users\djdje\Deckify`.

## Eliminated

## Evidence

- timestamp: 2026-12-02T20:53:28+01:00
  checked: `py -3 -m unittest tests/test_mpris.py`
  found: `test_mpris_proxy_supervision_external_vs_managed` failed (`Popen` called 0 times) because `py_modules/mpris.py:1248` checks `os.path.isabs(mpris_proxy_bin)` on mocked `"/usr/bin/mpris-proxy"`, which returns `False` on Windows Python 3.14 (`ntpath.isabs`).

- timestamp: 2026-12-02T20:53:34+01:00
  checked: `py -3 -m unittest tests/test_e2e_requirements.py`
  found: Passed standalone (152 tests OK), but failed with 30 failures + 12 errors under `unittest discover` because `with patch.dict("sys.modules", {"decky": ...}):` at module import time in 11 test files restores `sys.modules` on exit, deleting `main` from `sys.modules`. Subsequent test files re-import `main` as a new module object and overwrite `py_modules.common._MAIN_MODULE`, causing `patch.object(main, "_exec", ...)` in `test_e2e_requirements.py` to patch a stale `main` module object while `common._exec()` delegates to the newer `_MAIN_MODULE`.

- timestamp: 2026-12-02T21:02:10+01:00
  checked: `py -3 -m unittest tests/test_features.py` (with `PYTHONPATH=tests`)
  found: `test_play_tracks_context_uri_404_transfers_with_play_false` failed after `main` module identity was unified because `rpc_playback._resolve_fallback_uris` calls `rpc_library.get_playlist_tracks` on 404 for `spotify:playlist:...`, consuming the second item of `self.execute.side_effect = [err_404, {}]`.

- timestamp: 2026-12-02T21:04:15+01:00
  checked: `py -3 -m unittest discover -s tests -p "test_*.py"`
  found: Ran 846 tests in 84.131s — OK (0 failures, 0 errors).

## Resolution

root_cause: (1) `py_modules/mpris.py` checked `os.path.isabs(mpris_proxy_bin)` without `posixpath.isabs`, rejecting POSIX paths like `"/usr/bin/mpris-proxy"` on Windows; (2) 11 test files used `with patch.dict("sys.modules", {"decky": ...}):` around top-level imports, which evicted `main` and `py_modules.*` from `sys.modules` on block exit and caused `main` to be re-imported with a mismatched `py_modules.common._MAIN_MODULE`; (3) `tests/test_features.py::test_play_tracks_context_uri_404_transfers_with_play_false` did not stub `py_modules.rpc_library.get_playlist_tracks`, causing its `_exec` call to consume `self.execute.side_effect`.
fix: (1) Added `posixpath.isabs(mpris_proxy_bin)` fallback in `py_modules/mpris.py`; (2) replaced top-level `with patch.dict("sys.modules", {"decky": ...}):` with `sys.modules.setdefault("decky", ...)` across the 11 test files; (3) patched `py_modules.rpc_library.get_playlist_tracks` in `tests/test_features.py::test_play_tracks_context_uri_404_transfers_with_play_false`.
verification: `py -3 -m unittest discover -s tests -p "test_*.py"` passed all 846 tests in 84.131s.
files_changed: ["py_modules/mpris.py", "tests/test_backup.py", "tests/test_discovery.py", "tests/test_e2e_requirements.py", "tests/test_features.py", "tests/test_lyrics_2.py", "tests/test_pinned_playlists.py", "tests/test_py_modules.py", "tests/test_soundtrack.py", "tests/test_stats.py", "tests/test_token_refresh.py", "tests/test_vdf_parser.py", "tests/test_volume.py"]
