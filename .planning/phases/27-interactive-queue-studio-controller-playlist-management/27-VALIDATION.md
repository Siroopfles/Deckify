---
phase: "27"
slug: "interactive-queue-studio-controller-playlist-management"
status: validated
nyquist_compliant: true
wave_0_complete: true
created: "2026-11-25"
updated: "2026-12-02"
---

# Phase 27 — Validation Strategy

> Per-phase validation contract for feedback sampling during execution.

---

## Test Infrastructure

| Property | Value |
|----------|-------|
| **Framework** | Vitest 5.1.0 (`pnpm test -- --run`) + Python `unittest` (`py -3 -m unittest`) |
| **Config file** | `vitest.config.ts` / `package.json` |
| **Quick run command** | `pnpm test -- --run src/components/tabs/QueueTab.test.tsx src/components/tabs/PlaylistsTab.test.tsx && py -3 -m unittest tests/test_queue_studio.py tests/test_playlist_management.py -q` |
| **Full suite command** | `pnpm test -- --run && pnpm run lint && pnpm run typecheck && py -3 -m unittest discover -s tests -p "test_*.py" -q` |
| **Estimated runtime** | ~15 seconds |

---

## Sampling Rate

- **After every task commit:** Run targeted Vitest or Python `unittest` suite for the modified area
- **After every plan wave:** Run `pnpm test -- --run && pnpm run lint && pnpm run typecheck && py -3 -m unittest discover -s tests -p "test_*.py" -q`
- **Before `/gsd-verify-work`:** Full suite must be green
- **Max feedback latency:** 20 seconds

---

## Per-Task Verification Map

| Task ID | Plan | Wave | Requirement | Threat Ref | Secure Behavior | Test Type | Automated Command | File Exists | Status |
|---------|------|------|-------------|------------|-----------------|-----------|-------------------|-------------|--------|
| 27-01-01 | 01 | 1 | QUEUE-03 | T-27-01 | `json.dumps()` escaping in CDP `PlayerAPI` calls & integer bounds | unit | `py -3 -m unittest tests/test_queue_studio.py -v` | ✅ | ✅ green |
| 27-02-01 | 02 | 1 | PL-01 | T-27-02 | Non-empty playlist name validation, `is_editable` ownership check, `json.dumps()` escaping | unit | `py -3 -m unittest tests/test_playlist_management.py -v` | ✅ | ✅ green |
| 27-03-01 | 03 | 2 | QUEUE-03 | T-27-03 | 2-tap `"Confirm Clear?"` guard against accidental queue clear & `DeckifyExpandedModal` `vgp_onok` drop | unit | `pnpm test -- --run src/components/tabs/QueueTab.test.tsx src/components/DeckifyExpandedModal.test.tsx` | ✅ | ✅ green |
| 27-04-01 | 04 | 2 | PL-01 | T-27-04 | Ownership gating (`is_editable`), Delete confirmation modal defaulting focus to `"Cancel"`, `CollectionActionModal` CRUD & `DeckifyExpandedModal` rollback | unit | `pnpm test -- --run src/components/tabs/PlaylistsTab.test.tsx src/components/common/TrackActionModal.test.tsx src/components/common/CollectionActionModal.test.tsx src/components/DeckifyExpandedModal.test.tsx` | ✅ | ✅ green |

*Status: ⬜ pending · ✅ green · ❌ red · ⚠️ flaky*

---

## Wave 0 Requirements

- [x] `tests/test_queue_studio.py` — stubs for `QUEUE-03` (`reorder_queue_track`, `remove_queue_track`, `clear_queue`, CDP `PlayerAPI`, URI-slice fallback, optimistic snapshot)
- [x] `tests/test_playlist_management.py` — stubs for `PL-01` (`create_playlist`, `update_playlist_details`, `delete_playlist`, `reorder_playlist_tracks`, `remove_track_from_playlist`, `is_editable`, CDP fallbacks)
- [x] `src/components/tabs/PlaylistsTab.test.tsx` — stubs for `PlaylistsTab` CRUD, filtering, ownership gating, and Grab/Move Mode

---

## Manual-Only Verifications

| Behavior | Requirement | Why Manual | Test Instructions |
|----------|-------------|------------|-------------------|
| SteamOS GamepadUI `FocusNavController` spatial focus lock during live Grab/Move swaps | QUEUE-03, PL-01 | Requires live SteamOS CEF / GamepadUI runtime | Enter Grab/Move Mode on `QueueTab` and `PlaylistsTab` in GamepadUI; press D-Pad Up/Down and verify focus stays on the grabbed track without jumping to sidebar/header |

---

## Validation Sign-Off

- [x] All tasks have `<automated>` verify or Wave 0 dependencies
- [x] Sampling continuity: no 3 consecutive tasks without automated verify
- [x] Wave 0 covers all MISSING references
- [x] No watch-mode flags
- [x] Feedback latency < 20s
- [x] `nyquist_compliant: true` set in frontmatter

**Approval:** validated 2026-12-02

## Validation Audit 2026-12-02

| Metric | Count |
|---|---|
| Gaps found | 2 |
| Resolved | 2 |
| Escalated | 0 |
