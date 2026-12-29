# Pitfalls Research

**Domain:** Deckify `v0.9.0-beta.3` — Auth Persistence, Deep Audit Fixes & Full App UI/UX Revamp (SteamOS Decky Loader Plugin, React/TypeScript CEF Frontend, Python `_root` Daemon)
**Researched:** 2026-12-29
**Confidence:** HIGH (all pitfalls grounded directly in inspected repository files, line counts, configs, and gate outputs)

## Critical Pitfalls

### Pitfall 1: `@decky/ui` v5 `ModalRoot` / `showModal` / `vgp_oncancel` / Focus-Trap Regressions

**What goes wrong:**
During the full-app UI revamp and modal audit fixes, modals either render outside SteamOS's modal stack (breaking `B`-button dismiss and focus trapping), swallow `B`-button cancel events into closing the entire Deckify expanded modal, or trap D-pad Up/Down inside CSS grid layouts.

**Why it happens:**
- `package.json` already pins `@decky/ui: ^5.0.4` and `@decky/api: ^1.2.0`. In SteamOS GamepadUI, custom popups rendered as raw `<Focusable>` instead of `<ModalRoot>` bypass `@decky/ui` focus restoration and modal stacking.
- Concrete existing bug in `src/index.tsx:70-131`: `SteamMenuPositionPickerModal` renders a raw `<Focusable flow-children="column">` inside `showModal(<SteamMenuPositionPickerModal />)` (line 257), puts a 3×3 CSS grid (`gridTemplateColumns: "repeat(3, minmax(0, 1fr))"`) inside `flow-children="horizontal"` (line 107) — causing GamepadUI spatial navigation to treat the 3×3 grid as a single horizontal strip and break D-pad Up/Down navigation.
- Sub-modals and overlays mix two incompatible cancel mechanisms: imperative `el.addEventListener("vgp_oncancel", ...)` (`AudioFeaturesFilterModal.tsx:52`, `PlaylistCleanerModal.tsx:164`, `PlaylistDetailView.tsx:177`, `OnboardingWizardModal.tsx:97`, `AccountsCard.tsx:168`, `modalCoreHooks.ts:504`) vs JSX prop spread `{...({ vgp_oncancel: ... } as Record<string, unknown>)}` (`LocalMusicTab.tsx:631`, `LocalTrackList.tsx:80,239`, `AccountsCard.tsx:98`, `BackupConfirmModals.tsx:381,450`, `PrivacyDiagnosticsCard.tsx:93`, `settingsSystemCards.tsx:94`, `StorageDashboardCard.tsx:82`, `StatsResetModal.tsx:76`). Under React 18/19 synthetic events and `@decky/ui` v5, non-standard custom DOM events like `vgp_oncancel` passed as JSX props may not attach a native DOM listener or stop propagation before bubbling to `modalCoreHooks.ts:504`, closing the parent modal or leaving background tabs interactive when `inert={blocked}` (`modalOverlays.tsx:121`) is missing.

**How to avoid:**
1. Wrap `SteamMenuPositionPickerModal` (and any `showModal()` popup) in `@decky/ui` `<ModalRoot onCancel={closeModal} closeModal={closeModal}>` and use `flow-children="grid"` (or 3 nested `flow-children="horizontal"` rows) for the 3×3 position picker.
2. Standardize all 9 sub-modals and 4 top-level overlays on a single imperative `addEventListener("vgp_oncancel", handler)` hook that calls `e.stopPropagation()` and `e.preventDefault()`, and guard every background container with `inert={blocked}` (plus restoring focus to the opener ref on close).
3. Keep `showModal` usage strictly scoped — ESLint already guards legacy `showModal` imports via `no-restricted-imports` (`src/core/pluginRuntime.tsx:5`).
4. Verify in live SteamOS GamepadUI via CDP (`scripts/cdp-tests/`) that pressing `B` closes only the innermost modal without closing the parent Deckify modal or dropping controller focus to `document.body`.

**Warning signs:**
- Pressing `B` inside a sub-modal closes the entire expanded Deckify modal or navigates SteamOS behind it.
- D-pad Down on row 1 of a 3×3 picker jumps out of the modal instead of moving to row 2.
- `B` / `A` presses still trigger elements underneath an open overlay (`inert` missing).
- Unit tests pass with `deckyUiMock.tsx` (where `showModal: vi.fn()` at line 358 skips real GamepadUI spatial nav) while live Steam Machine navigation breaks.

**Phase to address:**
Controller UX, Modals & Performance phase (verified live in final Steam Machine CDP phase).

---

### Pitfall 2: CSS Loader Token Collisions (`--deckify-*`) & Invalid Double-Wrapped Focus Rings

**What goes wrong:**
On real SteamOS with CSS Loader themes (or before `themeBus.applyCssVariablesToDoc()` executes on a newly opened CEF document), hovered rows/buttons turn solid light grey (hiding muted text), or focused elements lose their visible focus ring entirely.

**Why it happens:**
- **Live collision in `src/core/styles.ts:8` vs `:10`:**
  - Line 8: `--deckify-surface-hover: var(--gpSystemLightGrey, rgba(255, 255, 255, 0.12));`
  - Line 10: `--deckify-text-muted: var(--gpSystemLightGrey, #B8BCBF);`
  In jsdom/desktop browsers, `--gpSystemLightGrey` is undefined so fallbacks differ. On SteamOS GamepadUI (and CSS Loader themes), `--gpSystemLightGrey` *is* defined — so `--deckify-surface-hover` resolves to an **opaque light-grey surface identical to muted text**! `src/core/themeBus.ts:29,46` patches this via inline `:root` style (`FE-CORE-22`), meaning any CEF window where `<style id="deckify-semantic-tokens">` injects before `themeBus` applies inline styles (or where a CSS Loader theme overrides `:root`) suffers the collision.
- **Live double-wrapped `--deckify-focus-ring` bug:** `src/core/styles.ts:14` and `src/core/themeBus.ts:44` define `--deckify-focus-ring` as a **full border/outline shorthand** (`2px solid ${accent.hex}`), NOT a color value. Yet two production files wrap it again inside `solid var(--deckify-focus-ring, #fff)`:
  - `src/index.tsx:115`: `setFocusOutline(e, "2px solid var(--deckify-focus-ring, #fff)")` -> `2px solid 2px solid #1DB954` (invalid CSS — silently dropped!).
  - `src/app/qam/QamPinnedQueueSection.tsx:89`: `"1px solid var(--deckify-focus-ring, #fff)"` -> `1px solid 2px solid #1DB954` (invalid CSS — silently dropped!).
- During a full-app revamp touching 562+ existing `--deckify-*` token references, contributors will easily introduce more `1px solid var(--deckify-focus-ring)` bugs or overwrite Steam's global `--gp*` variables.

**How to avoid:**
1. Fix `src/core/styles.ts:8` directly to `rgba(255, 255, 255, 0.12)` (remove the `--gpSystemLightGrey` wrapper from `--deckify-surface-hover`) so the stylesheet token matches `themeBus.ts:29`.
2. Split focus tokens cleanly or add an explicit color token (e.g., `--deckify-focus-color`) and lint/grep for `solid var\(--deckify-focus-ring` across `src/` (fix `src/index.tsx:115` and `src/app/qam/QamPinnedQueueSection.tsx:89` immediately).
3. Only ever *read* Steam `--gp*` variables as fallbacks inside `--deckify-*` declarations; never write to `--gp*` variables (which breaks CSS Loader themes system-wide).
4. Always register every CEF `Document` (QAM popup, Big Picture window) via `registerThemeDocument(doc)` (`src/core/themeBus.ts:77`) with cleanup on unmount.

**Warning signs:**
- Hover/focus turns list items solid `#B8BCBF` or unreadable light grey on Steam Machine even though they look fine in Vitest/jsdom.
- Focused button outlines disappear completely in Chromium DevTools computed styles (crossed-out `invalid property value`).
- QAM and expanded modal show different accent colors after track change or CSS Loader theme reload.

**Phase to address:**
Full-App UI/UX Visual Revamp phase (with immediate fix to `index.tsx:115` and `QamPinnedQueueSection.tsx:89`).

---

### Pitfall 3: Dynamic Album-Art Accent Contrast (`L >= 55%` Trap) & Gamescope Overlay `pointerEvents` Regression

**What goes wrong:**
Blue/violet/deep-red album covers produce dim, low-contrast buttons or unreadable active lyric lines even though `clampAccentHsl` enforces `L >= 0.55`. Separately, any wrapper added to `DeckifyOverlay` during the UI revamp that omits `pointerEvents: "none"` (or sets `pointerEvents: "auto"`) silently steals touchscreen/cursor clicks and breaks active gameplay input in Gamescope.

**Why it happens:**
- `src/shared/utils/accentTheme.ts:89-96` clamps HSL lightness (`Math.max(0.55, Math.min(0.75, l))`). HSL `L = 0.55` is **not** WCAG relative luminance! A saturated blue (`hsl(230, 90%, 55%)` ≈ `#2447F5`) has WCAG relative luminance `~0.10`, giving only **~2.5:1 contrast** against `#0E141B` — failing WCAG AA (4.5:1 for text, 3.0:1 for UI components) and looking muddy on Steam Deck OLED/LCD in living-room lighting.
- `src/app/overlay/DeckifyOverlay.tsx` currently sets `pointerEvents: "none"` at lines 600 and 665. During a visual revamp, adding a new outer container, click-to-jump element, banner wrapper, or animation layer without explicit `pointerEvents: "none"` breaks the Gamescope passthrough invariant.

**How to avoid:**
1. After `clampAccentHsl()`, verify WCAG relative luminance contrast against `--deckify-bg` (`#0E141B`) and bump lightness (or blend slightly toward white) until contrast meets `>= 4.5:1` for text usage / `>= 3.0:1` for focus rings and borders. Add property-based or edge-case unit tests covering pure blue, indigo, dark red, and neon yellow album art.
2. Add a DOM assertion in `DeckifyOverlay.test.tsx` (and live CDP verification) guaranteeing **every** rendered element inside the Gamescope overlay root computes `pointer-events: none`.
3. Never place interactive controls (like Context Jump links or translation toggles) inside `DeckifyOverlay` — keep them strictly in QAM / expanded modal.

**Warning signs:**
- Active lyrics or tab highlights become hard to read on blue/purple albums (e.g., *Midnight* / synthwave / indie covers).
- Users report touch taps or Steam Deck trackpad cursor clicks hitting an invisible box in a screen corner during games.

**Phase to address:**
Full-App UI/UX Visual Revamp phase (overlay test assertions + accentTheme contrast guard).

---

### Pitfall 4: Steam CEF GPU, Compositor Frame-Pacing & Handheld Battery Regressions

**What goes wrong:**
Revamping the UI with "modern glassmorphism" (`backdrop-filter: blur(...)`), large multi-layer `box-shadow` stacks, dynamic `<style>` injection, or `requestAnimationFrame` loops for karaoke/progress/gamepad polling spikes GPU compositing time in Steam CEF, causes Gamescope stutter in AAA games, and drains Steam Deck battery.

**Why it happens:**
- Currently `src/` has **only one** `backdropFilter: "blur(12px)"` in production (`src/app/overlay/DeckifyOverlay.tsx:603`). Notably, line 602 sets `background: "var(--deckify-bg, rgba(18, 18, 18, 0.88))"`, and `styles.ts:6` resolves `--deckify-bg` to opaque `--gpSystemDarkestGrey` (`#0E141B`) — so the overlay is already paying a GPU blur pass behind an **opaque** background whenever `blurEnabled` is true!
- Spreading `backdrop-filter: blur(...)` onto sticky headers, sidebar, Now Playing cards, modals, and QAM pills during the revamp multiplies full-screen RDNA2 readback passes on Steam Deck's shared APU memory bandwidth.
- `src/shared/hooks/useTriggerNavigation.ts:299-302` runs a continuous `requestAnimationFrame(pollGamepads)` loop whenever active, waking the main thread 60–90 times/sec (on OLED 90 Hz!). Adding rAF-driven `klyric` karaoke interpolation or multiple inline `<style>` tags during the revamp compounds main-thread style recalcs and kills idle battery life.
- `DeckifyOverlay.tsx` intentionally uses discrete `setTimeout` scheduling (`overlayLyricTimer.ts`) — converting it to rAF or a fast `setInterval` breaks the core Gamescope FPS contract.

**How to avoid:**
1. **Zero new `backdrop-filter: blur(...)`** in the revamp outside a strictly gated optional glass surface (and fix `DeckifyOverlay.tsx:602-603` so blur only applies with a genuinely translucent background and never in TV/Eco/gaming modes). Prefer semi-opaque solid surfaces (`rgba(...)` + 1px crisp borders) over stacked blur + heavy shadows.
2. Inject CSS tokens **once** per document via the singleton `ensureDeckifyStyles(doc)` (`DECKIFY_STYLE_ELEMENT_ID = "deckify-semantic-tokens"`, `src/core/styles.ts:3,110`) — never mount per-component `<style>` tags in list rows or cards.
3. Keep `DeckifyOverlay` strictly discrete `setTimeout` (`overlayLyricTimer.ts`). For NetEase `klyric` karaoke in the **open modal only**, throttle or drive via CSS `transition`/`animation` (compositor-only `transform`/`opacity`/`clip-path`) or low-frequency timers rather than 60/90 FPS React `setState` in rAF.
4. Throttle or pause `useTriggerNavigation.ts:299-302` when the modal is unfocused/hidden or no triggers are touched (e.g., idle backoff instead of unbounded 90 Hz polling when idle), and honor `animationsSuspended` / `ecoActive` from `themeBus.ts`.
5. Remember to coalesce EQ slider RPCs and keep `VirtualList` free of animated `box-shadow` transitions on scroll.

**Warning signs:**
- Steam Deck Gamescope overlay FPS graph drops or frame-time spikes appear when Deckify's overlay/modal renders.
- `steamwebhelper` CPU climbs above 5–10% while Deckify is idle on the Now Playing or Lyrics screen.
- Battery discharge rate jumps on OLED 90 Hz when the modal stays open.
- DevTools Performance flamegraph shows continuous `Recalculate Style` or `Composite Layers` frames during idle playback.

**Phase to address:**
Controller UX, Modals & Performance phase + Full-App UI/UX Visual Revamp phase (verified via Steam Machine CDP + perf check).

---

### Pitfall 5: `v.strictObject` Valibot Drift & `SettingsV2` Migration Wiping Existing Users

**What goes wrong:**
Adding `scopes_version`, `spotify_client_id`, `has_acp5x`, `effective_latency_offset_ms`, `klyric`, or `tlyric` fields without regenerating contracts causes strict runtime RPC validation failures across the frontend. Worse, changing `SettingsV2` migration or `ProfileManager` token paths carelessly wipes existing users' `spotify_client_id`, `scopes_version`, or `profiles/<id>/tokens.json` on upgrade/deploy.

**Why it happens:**
- **`src/contracts/validators.ts` uses `v.strictObject(...)` on 29 schemas** (including `StatusResponseSchema` line 76, `AudioSettingsSchema` line 230, `PlaybackSettingsSchema` line 312, `SettingsV2Schema` line 379, `LyricsResultSchema` line 504). Any extra key returned by Python before codegen regeneration — or during mixed-version dev deploys — causes Valibot to reject the entire RPC payload as invalid!
- `py_modules/core/config.py:579-581` strips `TOKEN_KEYS` from `settings.json` on every `schema_version == 2` load. `py_modules/core/profiles.py:220,247` stores tokens per profile at `profiles/<id>/tokens.json` and migrates legacy `tokens.json` **only when `profiles.json` is absent** (line 337).
- `spotify_client_id` lives in **both** `PlaybackSettings` (`py_modules/contracts/settings.py:277`) and `profiles.py` metadata (`lines 35, 94, 112, 317, 427, 507`), and `scopes_version` lives in `profiles.py` (`lines 36, 95, 113, 318, 428, 509`) with `CURRENT_SCOPES_VERSION = 8` (`config.py:143`) — so persisting `scopes_version` into `SettingsV2` creates a **two-source-of-truth split-brain** if `ProfileManager` and `SettingsV2` disagree on logout, login (`purpose="login"`), or profile switch!
- `py_modules/core/config.py:525-545` creates `.v1.bak` once and writes `settings.json` with `0o600`. An uncaught schema mismatch or bad default during upgrade risks writing blank `spotify_client_id` or `scopes_version: 0`, forcing unnecessary re-auth loops on every plugin reload.

**How to avoid:**
1. **Always** modify Python dataclass contracts in `py_modules/contracts/` first, make all newly added fields optional/defaulted for upgrade compatibility, then run `pnpm run codegen` and verify `pnpm run codegen:check` passes in the same commit.
2. Never add token secrets into `SettingsV2` (`TOKEN_KEYS` strip must stay intact). Define a single authoritative precedence rule between `SettingsV2` and `ProfileManager` for `spotify_client_id` and `scopes_version`, syncing both atomically on `purpose="login"`, profile switch, and upgrade.
3. Explicitly clear `profiles/<active_id>/tokens.json` (AND legacy `tokens.json` if present) on logout/wipe — otherwise auto-migration or fallback silently logs the user back in!
4. Add upgrade-path regression tests with realistic fixture payloads from **both** v1 flat `settings.json` + legacy `tokens.json` AND v2 `settings.json` + `profiles.json` + `profiles/default/tokens.json` proving `spotify_client_id`, `scopes_version`, and tokens survive reload and deploy untouched.

**Warning signs:**
- Frontend toasts or console logs show Valibot `Invalid key: Expected never but received "<new_field>"` after backend edits.
- Users get unexpectedly signed out or see the OAuth onboarding wizard after deploying `beta.3` over `beta.2`.
- Switching profiles leaves the previous profile's `spotify_client_id` active or triggers an infinite `scopes_version` mismatch prompt.
- Logging out followed by `plugin_loader` reload silently restores the old session.

**Phase to address:**
Auth, OAuth QR & Deploy Persistence phase (first phase, before UI/feature changes rely on new contract fields).

---

### Pitfall 6: Silent `DEFAULT_SETTINGS` Validator Gaps, `CutsceneDetector` Bugs & `TaskSupervisor.plugin` Lookup Blindness

**What goes wrong:**
Settings appear in the UI and `DEFAULT_SETTINGS` but silently fail to save or bypass sanitization. Background tasks inside subsystems that hold `self.plugin` (instead of `self._plugin`) silently fall back to unsupervised `asyncio.create_task()` and leak across plugin reloads/shutdowns.

**Why it happens:**
- `DEFAULT_SETTINGS` has **131 keys**, while the declarative fast-tables in `py_modules/core/settings_rpc_groups.py` (`_BOOL_SETTING_KEYS`, `_STRICT_BOOL_SETTING_KEYS`, `_INT_CLAMP_SETTINGS`, etc.) cover 54 keys directly and custom branches handle the rest — leaving **22 keys without validators** (tracked in `v0.9.0-beta.3` scope). Meanwhile `settings_rpc_groups.py` is already **760 lines** (only **40 lines** under the 800L budget!), so pasting 22 new validator branches directly into it will immediately break `check_file_size.py`!
- `py_modules/core/supervisor.py:266-294` (`_resolve_supervisor`) checks `target.supervisor`, `target._supervisor`, `target._ctx`, and `target._plugin` — **it never checks `target.plugin` (public attribute)**! Any subsystem storing `self.plugin` silently falls through to unsupervised `asyncio.create_task(coro)` at line 322, losing shutdown cancellation and crash quarantine.
- `py_modules/features/cutscene.py` filters sink inputs by parsing `pactl list sink-inputs`, and must handle `Corked: yes` multi-stream filtering (e.g., paused browser tabs or idle game launchers) and avoid blocking the event loop with synchronous `subprocess` calls. Note also `lifecycle.py` doesn't call `supervisor.register_process(self._process)` (`supervisor.py:216`).

**How to avoid:**
1. Split or table-drive the 22 missing `DEFAULT_SETTINGS` validators in a focused submodule or compact declarative tables (never bloat `settings_rpc_groups.py` past 800L), AND add a contract test asserting `set(DEFAULT_SETTINGS.keys()) <= validated_keys` so future settings cannot ship without a validator!
2. Update `_resolve_supervisor()` (`py_modules/core/supervisor.py:266-294`) to also check `getattr(target, "plugin", None)` and add unit tests covering `self.plugin` targets and `register_process()`.
3. For `CutsceneDetector`, convert subprocess calls to `asyncio.create_subprocess_exec`, filter out `Corked: yes` streams when multiple game streams exist, cancel pending auto-resume when the user manually pauses, and wire live settings updates.

**Warning signs:**
- Toggling a setting in `SettingsTab` succeeds visually or returns `{ ok: false, error: "Unknown setting" }` and reverts on reload.
- `TaskSupervisor.tracked_task_names` omits `cutscene_*` or audio tasks during live diagnostics.
- `plugin_loader` reload leaves zombie `parec` or `librespot` processes behind.
- `check_file_size.py` fails immediately after adding validators to `settings_rpc_groups.py`.

**Phase to address:**
Critical Silent Breakages & Audio/PipeWire Hardening phase.

---

### Pitfall 7: Root `runuser` PID / `killpg` Orphan Traps & `LibrespotEventServer` Socket Ownership After Watchdog Restart

**What goes wrong:**
Stopping or restarting `librespot` kills only the `runuser` wrapper PID, leaving an orphan `librespot` child holding PipeWire audio and cache locks. Worse, when `runuser`-spawned `librespot` tries to send `--onevent` notifications after the watchdog restarts `LibrespotEventServer`, every event silently fails with `EACCES` (Permission Denied), breaking instant track updates and falling back to slow polling.

**Why it happens:**
- **Live socket ownership bug in `py_modules/core/resilience.py:124-140`:**
  `LibrespotEventServer.start()` creates the `AF_UNIX` socket and runs `os.chmod(self.sock_path, 0o600)` — **it does NOT call `os.chown(self.sock_path, DECK_UID, DECK_UID)`!**
  Contrast with `py_modules/domains/audio/lifecycle.py:95-97`, which *does* chmod `0o600` AND chown to `DECK_UID` (UID 1000) when `os.geteuid() == 0`. When Decky Loader (`flags: ["_root"]` in `plugin.json:4`) runs as root and `_watchdog_tick()` (`lifecycle_orchestrator.py:224-230`) restarts `LibrespotEventServer`, the newly recreated socket is owned by `root:root` mode `0o600` — permanently locking out UID-1000 `librespot`!
- **Live `runuser` PID vs child process group trap in `py_modules/domains/audio/lifecycle.py:490-510, 649-676`:**
  `lifecycle.py` launches `runuser -u deck -- env ... librespot` with `start_new_session=True` and writes `self._process.pid` (the `runuser` wrapper PID) to `LIBRESPOT_PID_FILE`. On restart/cleanup, `_kill_stale_librespot()` explicitly says *"Only the verified PID is signalled -- never killpg"* (line 655) and runs `os.kill(old_pid, 15)`. If `runuser` doesn't `exec` in-place (or hasn't forwarded `SIGTERM` before exiting), `librespot` keeps running orphaned in the background! Meanwhile `lifecycle.py` never calls `supervisor.register_process(self._process)` (`supervisor.py:216`), bypassing `terminate_process_tree()` (`supervisor.py:59`).

**How to avoid:**
1. Extract/reuse a single `_chown_deck_socket(path)` helper (calling `os.chmod(path, 0o600)` + `os.chown(path, DECK_UID, DECK_UID)` when `geteuid() == 0`) inside **both** `lifecycle.py` and `LibrespotEventServer.start()` (`resilience.py:136-138`) — and verify ownership in a unit test simulating `geteuid() == 0`!
2. Register `self._process` with `TaskSupervisor.register_process()` immediately after `Popen` succeeds, and verify on shutdown/stale-PID cleanup using `/proc/<pid>/cmdline` + verified process-group (`pgid == pid`) teardown (`SIGTERM` -> wait -> `SIGKILL`) so neither `runuser` nor child `librespot` survives (while still refusing PID `<= 1` or unverified reused PIDs!).
3. Ensure `lifecycle.py` restores the `100%` `VolumeFader` baseline properly on engine teardown/restart so sessions never start muted or half-ducked.

**Warning signs:**
- Two `librespot` processes appear in `ps aux` after a plugin reload or audio-quality change on Steam Machine.
- Track changes take 20s instead of `<5ms` after a watchdog restart of `LibrespotEventServer`.
- `journalctl -u plugin_loader` or emitter errors show `PermissionError` / `EACCES` on the `--onevent` socket.
- `stat -c '%U:%G %a' <event_sock>` returns `root:root 600` instead of `deck:deck 600` on Steam Machine.

**Phase to address:**
Critical Silent Breakages & Audio/PipeWire Hardening phase (verified live on Steam Machine via `stat` and `ps`).

---

### Pitfall 8: `steamwebhelper` PipeWire Stream Isolation & Equalizer / Bluetooth Routing Regressions

**What goes wrong:**
Any new PipeWire sink-input inspection in `CutsceneDetector`, `EqualizerManager`, `VolumeFader`, or `BluetoothProfileManager` that skips the centralized allowlist/deny-list accidentally matches `steamwebhelper` / `Chromium` (muting Steam UI navigation click sounds persistently in PipeWire's `module-stream-restore`) or creates a `parec` loopback feedback loop on `deckify_eq_sink`.

**Why it happens:**
- SteamOS GamepadUI interface clicks run under `steamwebhelper` with `application.name = "Chromium"`. PipeWire persists per-stream mute/volume state in `module-stream-restore`, so muting it once breaks Steam UI sounds even after Deckify exits or reboots!
- `py_modules/domains/audio/engine.py:78,121,252` implements the centralized `steamwebhelper`/`Chromium` deny-list, and `py_modules/features/cutscene.py:42-53` keeps its own separate `_EXCLUDED_TOKENS` tuple — creating drift risk whenever a new virtual sink, EQ node, or `spotify_client` stream name is introduced.
- `EqualizerManager` touching `spotify_client` routing, Bluetooth sink restore, or concurrent preset changes without `_lock` risks race conditions and leaving Spotify routed to a dead/torn-down EQ null-sink (total silence!).

**How to avoid:**
1. Route all Spotify stream lookups through `resolve_spotify_sink_input_ids()` (`engine.py`) and explicitly exclude `steamwebhelper`, `Chromium`, `deckify_eq_*`, `parec`, and `sd_dummy` in every game-stream matcher (reusing shared deny-list constants instead of duplicating tuples).
2. Guard all `EqualizerManager` state/routing mutations with a single lock (`_lock`) and verify Bluetooth disconnect/reconnect restores the user's previous sink and profile cleanly.
3. Always assert in unit tests for `CutsceneDetector`, `EqualizerManager`, and `VolumeFader` that a fixture containing `steamwebhelper` / `Chromium` sink inputs is **never** targeted, ducked, corked, or moved.

**Warning signs:**
- Steam Deck UI click/whoosh sounds stop working while playing audio or after exiting Deckify.
- `CutsceneDetector` ducks Spotify loudly to its own music (feedback loop from missing `deckify_eq_out` / `librespot` exclusion).
- Switching Bluetooth headsets or EQ presets leaves Spotify silent until `librespot` restarts.

**Phase to address:**
Critical Silent Breakages & Audio/PipeWire Hardening phase.

---

### Pitfall 9: 100% Coverage Ratchets & 800-Line File-Size Ceilings (Already Breached!)

**What goes wrong:**
Every PR/CI run hits hard failures from **two** zero-slack repo gates:
1. **100.0% combined (line + branch) coverage lock** across both Python and TypeScript.
2. **800-line per-layer file-size ceiling** — which **`py_modules/domains/audio/lifecycle.py` (804L) is ALREADY failing**, with **8 more production Python files at 757–798L** and **7+ production TS/TSX files at 755–791L**!

**Why it happens:**
Measured exact line counts via `scripts/check_file_size.py` (`splitlines()`):
- **Python files already over or within 43 lines of 800L budget:**
  - `py_modules/domains/audio/lifecycle.py` — **804L** *(currently FAILING!)*
  - `py_modules/integrations/spotify/oauth_server.py` — **798L** *(2L headroom!)*
  - `py_modules/domains/playback/local_player.py` — **781L** *(19L headroom)*
  - `py_modules/features/soundtrack.py` — **776L** *(24L headroom)*
  - `py_modules/integrations/spotify/lyrics_client.py` — **774L** *(26L headroom)*
  - `py_modules/domains/library/discovery_releases.py` — **772L** *(28L headroom)*
  - `py_modules/core/settings_rpc_groups.py` — **760L** *(40L headroom — needs 22 validators!)*
  - `py_modules/core/settings_rpc.py` — **758L** *(42L headroom)*
  - `py_modules/domains/playback/controls.py` — **757L** *(43L headroom)*
- **TypeScript/TSX files within 45 lines of 800L budget:**
  - `src/app/overlay/DeckifyOverlay.tsx` — **791L** *(9L headroom!)*
  - `src/features/settings/settingsAudioCards.tsx` — **785L** *(15L headroom!)*
  - `src/features/settings/ChordBindingsCard.tsx` — **765L** *(35L headroom)*
  - `src/features/library/SearchTab.tsx` — **765L** *(35L headroom)*
  - `src/features/library/PlaylistsTab.tsx` — **763L** *(37L headroom)*
  - `src/app/modal/modalOverlays.tsx` — **755L** *(45L headroom)*
- **Coverage locks:**
  - `pyproject.toml:25`: `fail_under = 100` with `branch = true`, AND `scripts/coverage_ratchet.json` locks **all 7 layers** (`contracts`, `core`, `domains`, `features`, `integrations`, `rpc`, `main`) at `floor: 100.0`.
  - `vitest.config.ts:17,33-44`: `perFile: true`, `lines: 100`, `functions: 100`, `statements: 100`, `branches: 100`! Every single new `.ts`/`.tsx` file created during decomposition or the UI revamp must hit **100% per-file branch coverage** (even one uncovered ternary, optional chaining `?.`, or fallback `??` fails Vitest!).
- Note also: `check_file_size.py` strictly enforces a **shrinking-only allowlist** (`validate_allowlist_shrink`); adding a new entry or raising a ceiling fails the gate.

**How to avoid:**
1. **Before** adding code to any file >= 750L (especially `lifecycle.py`, `oauth_server.py`, `lyrics_client.py`, `settings_rpc_groups.py`, `DeckifyOverlay.tsx`, `settingsAudioCards.tsx`), decompose cohesive helpers into new `< 400L` submodules in the same layer (respecting `scripts/check_import_layering.py`).
2. Design UI revamp components and backend fixes with minimal redundant defensive branches (avoid dead `?.` on guaranteed types or unreachable fallbacks that tank `perFile: true` branch coverage — prefer clean contracts or explicit helper functions tested thoroughly).
3. Run `py -3 scripts/check_file_size.py`, `py -3 scripts/check_import_layering.py`, and targeted Vitest/pytest `--cov` after each plan, not just at milestone closeout.
4. Keep `ALLOWLIST` in `check_file_size.py` strictly shrinking; never add production files to it.

**Warning signs:**
- Editing `oauth_server.py` (2L headroom!) or `DeckifyOverlay.tsx` (9L headroom!) with even a 3-line fix fails `check_file_size.py`.
- A single untested `catch` block, ternary, or `?? ""` fails Vitest because of `perFile: true` + `branches: 100`.
- Splitting code carelessly across layers trips `scripts/check_import_layering.py`.

**Phase to address:**
CI Gates, File-Size & Release Hygiene phase (split `lifecycle.py` first) + enforced continuously in every feature/UI phase.

---

### Pitfall 10: Broken & Divergent CI / Release Gates + Tight `1.75 MB` Bundle Budget

**What goes wrong:**
Even if local unit tests pass, CI and tag releases break on pre-existing gate drift, silently ship under wrong Node versions, or blow past the `1.75 MB` `dist/index.js` bundle ceiling during the full-app UI revamp.

**Why it happens:**
Concrete verified failures/drifts found in the repo right now:
1. **`scripts/check_test_parity.py:13-16` is live-broken:** `DEFAULT_BASELINE` still points to `.planning/phases/50-testsuite-herbouw-ci-gates-docs-site-sync/50-PARITY-BASELINE.json`, which was archived to `.planning/milestones/v0.9.0-beta.2-phases/50-testsuite-herbouw-ci-gates-docs-site-sync/50-PARITY-BASELINE.json`! Running `py -3 scripts/check_test_parity.py` currently exits `1`.
2. **`ruff check .` has 9 live errors:** 7× `I001` (unsorted imports), 1× `E501` (line too long), 1× `UP012` (unnecessary UTF-8 encode).
3. **`ci.yml` runs the entire pytest pyramid 8× in one job** (`.github/workflows/ci.yml:108-123`): once at line 109 (`pytest --cov`) and then 7 more full pytest invocations via `check_coverage_ratchet.py --layer <x>` (which invokes pytest again per layer!). `check_coverage_ratchet.py:182` already supports `--all --from-json <file>`, so `ci.yml` wastes ~8× runner minutes and risks hitting the 20-min timeout as tests grow.
4. **`release.yml` diverges from `ci.yml`:** `release.yml` still pins `node-version: 20` on all 3 Node jobs (`lines 25, 92, 120`) while `ci.yml` uses `node-version: 22`; `release.yml` also skips `check:bundle`, `check_file_size.py`, `check_import_layering.py`, `check_test_parity.py`, `ruff`, `mypy`, `bandit`/`semgrep`, and runs `bash scripts/steam-machine-test.sh --verify-only` (line 39) on an Ubuntu GitHub runner that has no SSH access to the living-room Steam Machine!
5. **Bundle budget is 96.6% full:** `scripts/check-bundle-budget.mjs:8` caps `dist/index.js` at `1,835,008` bytes (`1.75 MB`). Current built `dist/index.js` is **`1,772,608` bytes (`1.690 MB`)** — leaving only **62,400 bytes (~60.9 KB)** of headroom for the *entire* `beta.3` milestone (shared `OAuthQrModal`, Context Jump, NetEase `klyric`/`tlyric`, Podcast Chapters, i18n completions, and full-app UI revamp)!
6. **Version drift across manifests:** `package.json:3` is `"0.8.0-beta.6"`, `pyproject.toml:3` is `"0.8.0b6"`, and `plugin.json` has no `version` field at all (Decky reads `package.json`).

**How to avoid:**
1. Move/pin the parity baseline to a durable repo path outside archived `.planning/phases/` (e.g., `scripts/test_parity_baseline.json` or update `DEFAULT_BASELINE`), fix all 9 `ruff` errors, and split `lifecycle.py` `< 800L` as Phase 1 hygiene.
2. Refactor `.github/workflows/ci.yml:108-123` to output `--cov-report=json:artifacts/coverage.json` once and call `python3 scripts/check_coverage_ratchet.py --all --from-json artifacts/coverage.json`.
3. Align `.github/workflows/release.yml` to `node-version: 22`, add missing CI gates (`check:bundle`, `check_file_size.py`, `check_import_layering.py`, `ruff`, `mypy`), and gate or remove the impossible Steam Machine SSH call on GitHub-hosted runners.
4. Track `dist/index.js` size after every frontend phase! Re-use shared utilities/CSS utility classes from `src/core/styles.ts` (avoiding repetitive inline style objects, which bloat the bundle massively in React!) and deduplicate dead code (`src/core/stores/` consolidation, shared `OAuthQrModal`) to *reclaim* KB before expanding UI code.
5. Bump `package.json` (`0.9.0-beta.3`), `pyproject.toml` (`0.9.0b3`), and any docs-synced version strings together (`pnpm run check:docs`).

**Warning signs:**
- `pnpm run check:bundle` climbs past `1.72 MB` midway through feature phases (only ~30 KB left before CI fails).
- `check_test_parity.py` fails immediately after milestone archival moves `.planning/phases/50-*` into `.planning/milestones/`.
- Tag release `v0.9.0-beta.3` behaves differently under Node 20 than PR CI under Node 22 (or fails `steam-machine-test.sh` SSH check).
- `test-backend` job approaches the 20-minute timeout due to 8× pytest runs.

**Phase to address:**
CI Gates, File-Size & Release Hygiene phase (split early so CI goes green immediately, plus final release hygiene & version bump at milestone close).

---

### Pitfall 11: `imagePipeline.ts` First-Caller Abort Poisoning & Competing `get_status` Poll Loops

**What goes wrong:**
Scrolling quickly through a `VirtualList` (Library / Search / Playlists) cancels album-art loading for *other* still-visible components (like Now Playing hero art) showing the same cover URL, leaving blank grey artwork squares. Meanwhile, 3 independent `get_status` polling loops fight over stale state and burn Spotify/RPC overhead while `src/core/stores/` sits mostly unused.

**Why it happens:**
- **Live bug in `src/shared/components/imagePipeline.ts:294-319`:**
  When the **first** caller invokes `fetchWithQueueAndCache(src, { signal })`, line 295 passes that caller's `signal` directly into `imgRequestQueue.enqueue(() => backendGetImage(src), signal)` and stores the resulting promise in `imgPending.set(src, promise)`. Lines 309-319 correctly isolate abort for *subsequent* callers — **but if the first caller scrolls off-screen and aborts, it cancels the shared queue request and resolves `null` for all waiting callers!**
- `src/core/stores/` already exists (`authStore.ts`, `modalNavStore.ts`, `playbackStore.ts`, `settingsStore.ts`, `storeFactory.ts`), so creating a *fourth* ad-hoc state store or leaving 3 competing `get_status` poll loops causes state flicker, wasted RPC traffic, and extra bundle bytes.

**How to avoid:**
1. Decouple `imgPending`'s internal fetch from individual caller `AbortSignal`s using a ref-counted subscriber set (cancel the underlying `enqueue` only when **zero** active callers remain, and resolve `null` per aborted subscriber).
2. Consolidate all 3 `get_status` poll loops onto the existing `src/core/stores/playbackStore.ts` (and `authStore.ts` / `settingsStore.ts`), removing dead duplicate code to save bundle bytes.

**Warning signs:**
- Now Playing hero artwork disappears or shows placeholder after rapidly scrolling a playlist that includes the currently playing track.
- Network/RPC logs show multiple duplicate `get_status` calls per second from QAM, Overlay, and Modal simultaneously.

**Phase to address:**
Controller UX, Modals & Performance phase.

---

## Technical Debt Patterns

| Shortcut | Immediate Benefit | Long-term Cost | When Acceptable |
|----------|-------------------|----------------|-----------------|
| Inline style objects repeated across revamped React components | Fast prototyping in TSX | Rapidly consumes the remaining **60.9 KB** bundle budget (`1.690 / 1.75 MB`) and slows CEF style diffing | Never — use semantic classes in `src/core/styles.ts` |
| Adding production files to `check_file_size.py` `ALLOWLIST` | Unblocks a PR in 1 minute | Violates shrinking-only ratchet and recreates god-files | Never — decompose into focused `< 400L` modules |
| Keeping `vgp_oncancel` JSX prop spreads alongside `addEventListener` | Minimal diff when fixing one modal | Inconsistent `B`-button behavior across `@decky/ui` v5 updates | Never — standardize on one imperative hook |
| Duplicating `_EXCLUDED_TOKENS` instead of importing from `engine.py` | Avoids cross-module imports | Risks muting `steamwebhelper` / Steam UI sounds or feedback loops | Never — share a single canonical deny-list |
| Keeping dual sources of truth (`SettingsV2` + `profiles.json`) for `scopes_version` / `spotify_client_id` | Avoids touching `ProfileManager` | Silent re-auth loops, stale client IDs on profile switch | Never — define one authoritative sync path |
| Lowering `coverage_ratchet.json` or adding `pragma: no cover` / `v8 ignore` to bypass 100% gate | Quick green CI | Masks silent breakages like missing validators and `EACCES` socket bugs | Only for truly unreachable OS/non-DOM guards with explicit rationale |
| Testing only against `deckyUiMock.tsx` for modal/grid fixes | Fast Vitest runs | Completely misses real SteamOS GamepadUI spatial-nav and CSS Loader collisions | Never as final proof — pair with live Steam Machine CDP |

## Integration Gotchas

| Integration | Common Mistake | Correct Approach |
|-------------|----------------|------------------|
| Decky Loader (`flags: ["_root"]`) | Calling `os.chmod(sock, 0o600)` without `os.chown(sock, DECK_UID, DECK_UID)` | Always chown runtime sockets/dirs created by root to UID 1000 so `runuser -u deck` `librespot` can connect |
| Decky Loader Python sandbox | Importing/relying on `sys.modules[__name__]` or keeping `LD_LIBRARY_PATH` in subprocesses | Use `sys.modules.get(__name__)` and strip `LD_LIBRARY_PATH` via `_build_deck_command()` |
| SteamOS PipeWire | Targeting sink inputs without filtering `steamwebhelper` / `Chromium` | Always use centralized `resolve_spotify_sink_input_ids()` and exclude `steamwebhelper`/`Chromium`/`deckify_eq_*`/`parec` |
| SteamOS GamepadUI CSS Loader | Setting `--deckify-surface-hover: var(--gpSystemLightGrey, ...)` or mutating `--gp*` vars | Keep `--deckify-*` strictly read-only over `--gp*`; use distinct `rgba(255,255,255,0.12)` for hover surfaces |
| Steam CEF CSP | Rendering external `https://i.scdn.co/...` or NetEase URLs directly in `<img src>` | Always route through `DeckifyImage` / `imagePipeline.ts` backend base64 proxy |
| Spotify Web API | Polling `/me/player`, library, queue, or enrichment endpoints tightly | Consult `docs/SPOTIFY_RATE_LIMITS.md`; rely on `--onevent` push, `TokenBucketScheduler`, and TTL caches |
| Valibot SSOT (`scripts/codegen.py`) | Adding fields to Python response dicts or `SettingsV2` without regenerating TS schemas | Update `py_modules/contracts/` first -> `pnpm run codegen` -> verify `pnpm run codegen:check` |
| NetEase `klyric`/`tlyric` lyrics | Assuming optional fields exist in `LyricsResultSchema` or running unbounded overlay timers | Add optional fields via codegen; keep `DeckifyOverlay` strictly discrete `setTimeout` (`overlayLyricTimer.ts`) |
| `plugin.json` / `package.json` / `pyproject.toml` | Bumping only one version string | Sync `package.json` (`0.9.0-beta.3`), `pyproject.toml` (`0.9.0b3`), and run `pnpm run check:docs` |

## Performance Traps

| Trap | Symptoms | Prevention | When It Breaks |
|------|----------|------------|----------------|
| Multiple `backdrop-filter: blur(...)` surfaces (incl. over opaque `--deckify-bg`) | Gamescope frame-time spikes, stutter in AAA games | Restrict blur strictly to truly translucent optional surface; remove redundant blur over opaque `#0E141B` | Immediately on Steam Deck RDNA2 (1280×800 or 4K docked) |
| Continuous `requestAnimationFrame` gamepad/karaoke loops | Elevated `steamwebhelper` CPU, faster battery drain | Idle-throttle `useTriggerNavigation.ts:299-302`; keep `DeckifyOverlay` discrete `setTimeout`; honor `ecoActive` | Noticeable on Steam Deck OLED 90 Hz within minutes |
| Per-row inline style objects & `<style>` injection | Bundle bloat past `1.75 MB`, slow React reconciliation | Reuse semantic CSS classes in singleton `<style id="deckify-semantic-tokens">` | Breaks bundle gate after **+60.9 KB** across entire `beta.3` |
| Uncoalesced EQ slider / volume RPCs | Crackling audio, PipeWire `pw-cli` storms, lagging D-pad scrub | Coalesce/debounce slider RPC writes (leading/trailing throttle) before calling backend | Immediately when holding D-pad Left/Right on EQ sliders |
| Synchronous SQLite / `subprocess.run` on asyncio event loop | Frozen RPC responses, missed `--onevent` pushes, hung UI | Use `asyncio.create_subprocess_exec` (e.g., `CutsceneDetector`) and offload blocking SQLite calls | Under heavy library/stats/lyrics activity |
| Running 8× full pytest pyramid in `ci.yml` | Slow CI feedback, risk of hitting 20-min job timeout | Emit single coverage JSON and pass `--all --from-json` to `check_coverage_ratchet.py` | Every single push and PR |

## Security Mistakes

| Mistake | Risk | Prevention |
|---------|------|------------|
| Unvalidated QR landing URL in shared `OAuthQrModal` | Open redirect / phishing / `javascript:` URI displayed to user | Reuse `isSafeQrLandingUrl` guard in shared `OAuthQrModal` across QAM, Onboarding, and AccountsCard |
| Leaving `profiles/<id>/tokens.json` (or legacy `tokens.json`) on logout/wipe | Session resurrection / unauthorized account access on shared Steam Deck | Explicitly wipe both active profile `tokens.json` and legacy `tokens.json` on logout/factory reset |
| Creating `--onevent` socket as `root:root` `0o600` (or world-writable `0o666`) | `0o600 root:root` causes DoS (`EACCES`); `0o666` lets any local process spoof playback events | Always `os.chmod(sock, 0o600)` + `os.chown(sock, DECK_UID, DECK_UID)` when `geteuid() == 0` |
| Skipping `O_NOFOLLOW` on PID/state files written as root | Symlink attack targeting arbitrary root-writable files | Keep `os.O_NOFOLLOW` (`lifecycle.py:684`) and verify `/proc/<pid>/cmdline` before signalling |
| Logging `spotify_client_id`, tokens, or `pending_client_id` in unredacted logs/URLs | Secret leakage in diagnostics zips / bug reports | Route through `RedactingFilter` (`py_modules/core/logging.py:21,34`) and never log raw tokens |
| Killing unverified stale PIDs or `pid <= 1` | Killing `init` or an unrelated reused PID as root | Strictly validate `pid > 1` AND `/proc/<pid>/cmdline` matches Deckify's `librespot`/wrapper |

## UX Pitfalls

| Pitfall | User Impact | Better Approach |
|---------|-------------|-----------------|
| Raw `<Focusable>` instead of `<ModalRoot>` on `SteamMenuPositionPickerModal` | No modal dim backdrop, broken `B` dismiss, lost focus on close | Wrap in `<ModalRoot>` with `onCancel`/`closeModal` |
| `flow-children="horizontal"` on a 3×3 CSS grid | D-pad Up/Down escapes modal instead of moving between rows | Use `flow-children="grid"` or 3 nested `flow-children="horizontal"` rows |
| Wrapping shorthand `--deckify-focus-ring` inside `2px solid ...` | Focus indicator silently disappears — blind controller navigation | Fix `src/index.tsx:115` and `QamPinnedQueueSection.tsx:89`; separate color token from shorthand |
| Missing `inert={blocked}` on modal background layers | D-pad presses leak through open sub-modals to tabs behind | Apply `inert={blocked}` consistently across all 4 top-level overlays and 9 sub-modals |
| Re-using Onboarding `accent_theme` enum typos | Selecting a preset accent silently falls back to Spotify Green | Match generated `AccentThemeMode` enum (`spotify_green`, `steamos_blue`, `dynamic_album`) |
| Hardcoded English strings in revamped QAM/modals | Breaks 9-locale parity across Deckify UI | Route every new/revamped label through `useTranslation()` and verify `codegen:check` |
| Missing controller click/focus on `LatencyCalibrationModal` | Users on Steam Deck without touchscreen cannot calibrate latency | Ensure explicit `Focusable`/`DialogButton` targets with initial focus on mount |

## "Looks Done But Isn't" Checklist

- [ ] **Auth & Reload Persistence:** Fresh upgrade over a realistic `beta.2` `~/.config/deckify/` preserves `spotify_client_id`, `scopes_version`, and `profiles/default/tokens.json` — verify reload + `plugin_loader` restart does NOT trigger onboarding/re-auth.
- [ ] **Logout / Wipe Completeness:** Logging out clears `profiles/<id>/tokens.json` AND legacy `tokens.json` — verify reload stays logged out.
- [ ] **Shared `OAuthQrModal`:** Used by QAM, Onboarding, AND AccountsCard with `isSafeQrLandingUrl`, `pending_client_id`, and `oauth_complete`/`auth_expired` subscriptions — verify zero duplicate QR code paths remain.
- [ ] **Settings Validators Coverage:** Test asserts every key in `DEFAULT_SETTINGS` (all 131+) has an explicit validator and round-trips through `update_setting` without silent rejection.
- [ ] **`LibrespotEventServer` Watchdog Restart Ownership:** After simulating a watchdog restart as root, socket ownership is `deck:deck` (`1000:1000`), mode `0o600` — verify live `stat` on Steam Machine.
- [ ] **`runuser` / `librespot` Teardown:** Stopping/restarting the engine leaves zero orphan `librespot` processes (`ps aux | grep librespot`).
- [ ] **`SteamMenuPositionPickerModal` & Sub-Modals:** Pressing `B` closes only the active modal, never the parent Deckify modal; D-pad moves in all 4 directions across the 3×3 grid — verify via live CDP suite.
- [ ] **Focus Rings Computed Style:** No element produces invalid `outline: 2px solid 2px solid ...` or `border: 1px solid 2px solid ...`; grep `src/` for `solid var\(--deckify-focus-ring` returns 0 hits.
- [ ] **Overlay Passthrough & No Blur Waste:** Every node inside `DeckifyOverlay` computes `pointer-events: none`; no redundant `backdrop-filter: blur` over opaque `--deckify-bg`.
- [ ] **All Repo Gates Green:** `check_file_size.py` (0 errors, `lifecycle.py < 800L`), `check_test_parity.py` (found baseline, 0 drops), `ruff check .` (0 errors), `pnpm run codegen:check`, `pnpm run check:bundle` (`<= 1.75 MB`), `pnpm run check:docs`, and Vitest/pytest 100% coverage.
- [ ] **Version Sync:** `package.json` (`0.9.0-beta.3`), `pyproject.toml` (`0.9.0b3`), and `release.yml` Node 22 parity all match.

## Recovery Strategies

| Pitfall | Recovery Cost | Recovery Steps |
|---------|---------------|----------------|
| `dist/index.js` exceeds `1.75 MB` late in UI revamp | MEDIUM | Audit top chunks via Rollup bundle report, move repeated inline styles into `src/core/styles.ts` classes, delete dead `src/core/stores/` duplicates, re-run `pnpm run check:bundle` |
| Existing user loses auth/client ID on upgrade | HIGH | Restore from `settings.json.v1.bak` (if present), fix migration/sync precedence in `config.py` + `profiles.py`, ship hotfix with upgrade fixture test before tagging |
| `steamwebhelper` muted on Steam Machine | LOW-MED | Restore Steam Chromium sink-input mute/volume via `pactl set-sink-input-mute <id> 0` and `100%`, then fix centralized deny-list in code + add regression test |
| Orphan `librespot` holds PipeWire sink | LOW | Verify exact PID cmdline, send `SIGTERM` to verified process group, re-verify `ps aux`, then register process with `TaskSupervisor` |
| `check_test_parity.py` fails after phase archival | LOW | Move baseline JSON to durable location (`scripts/` or `.planning/research/`-independent path), update `DEFAULT_BASELINE`, re-run parity check |
| `perFile: true` 100% branch failure after large UI refactor | MEDIUM | Extract pure logic from JSX into small testable helpers, remove unreachable optional chaining on guaranteed non-null props, add targeted RTL branch tests |

## Pitfall-to-Phase Mapping

| Pitfall | Prevention Phase | Verification |
|---------|------------------|--------------|
| Pitfall 5: `v.strictObject` drift & `SettingsV2` / `ProfileManager` persistence | Phase: Auth, OAuth QR & Deploy Persistence | `pnpm run codegen:check` + v1/v2 upgrade & logout fixture pytests + live reload check |
| Pitfall 6: 22 missing validators, `CutsceneDetector`, `TaskSupervisor.plugin` | Phase: Critical Silent Breakages & Audio/PipeWire Hardening | `DEFAULT_SETTINGS` completeness test + `supervisor` `.plugin` test + async `CutsceneDetector` tests |
| Pitfall 7: `runuser` PID/killpg & `LibrespotEventServer` socket ownership | Phase: Critical Silent Breakages & Audio/PipeWire Hardening | Root-simulated chown unit test + `register_process` teardown test + live `stat` & `ps` on Steam Machine |
| Pitfall 8: `steamwebhelper` PipeWire isolation & EQ/BT `_lock` | Phase: Critical Silent Breakages & Audio/PipeWire Hardening | Deny-list fixture tests for Cutscene/EQ/VolumeFader + BT restore test |
| Pitfall 1: `@decky/ui` v5 `ModalRoot` / `vgp_oncancel` / `SteamMenuPositionPickerModal` | Phase: Controller UX, Modals & Performance | Modal cancel/focus unit tests + live Steam Machine CDP navigation check |
| Pitfall 11: `imagePipeline.ts` abort poisoning & 3 `get_status` poll loops | Phase: Controller UX, Modals & Performance | First-caller abort test in `imagePipeline.test.ts` + single-store poll count assertion |
| Pitfall 4 (part): `useTriggerNavigation` rAF polling & EQ slider coalescing | Phase: Controller UX, Modals & Performance | Fake-timer idle/throttle test + coalesced RPC count assertion |
| Pitfall 2: CSS Loader collisions & double-wrapped `--deckify-focus-ring` | Phase: Full-App UI/UX Visual Revamp | `styles.ts` token test + 0 grep hits for `solid var(--deckify-focus-ring)` + live Steam Machine visual CDP |
| Pitfall 3: Accent contrast (HSL vs WCAG luminance) & overlay `pointerEvents: "none"` | Phase: Full-App UI/UX Visual Revamp | Blue/purple/dark-red WCAG contrast tests + overlay computed `pointer-events: none` test + CDP |
| Pitfall 4 (part): CEF `backdrop-filter: blur`, shadows, `<style>` tags | Phase: Full-App UI/UX Visual Revamp | Grep/lint audit on `backdropFilter` & `<style>` + live Steam Machine overlay frame-pacing sanity check |
| Pitfall 9: 100% coverage ratchets & 800L ceilings (`lifecycle.py` 804L, 8 near-cap `.py`, 7 near-cap `.ts/.tsx`) | Phase: CI Gates, File-Size & Release Hygiene (split `lifecycle.py` immediately) + all phases | `py -3 scripts/check_file_size.py` + `check_import_layering.py` + 100% pytest/Vitest coverage |
| Pitfall 10: `check_test_parity.py` baseline, 9 `ruff` errors, 8× pytest CI, `release.yml` Node 22, `1.75 MB` bundle, version sync | Phase: CI Gates, File-Size & Release Hygiene | `check_test_parity.py` exit 0, `ruff check .` 0 errors, `ci.yml` `--from-json`, `pnpm run check:bundle`, `pnpm run check:docs` |

## Sources

- `.planning/PROJECT.md` — `v0.9.0-beta.3` milestone scope, constraints, and validated architecture decisions
- `scripts/check_file_size.py` — exact 800L per-layer budgets, shrinking-only allowlist, live failure on `py_modules/domains/audio/lifecycle.py` (804L)
- `scripts/check_test_parity.py` — live-broken `DEFAULT_BASELINE` path vs archived `.planning/milestones/v0.9.0-beta.2-phases/.../50-PARITY-BASELINE.json`
- `scripts/check-bundle-budget.mjs` & built `dist/index.js` — `1,772,608` / `1,835,008` bytes (`1.690 MB / 1.75 MB`, 60.9 KB headroom)
- `scripts/check_coverage_ratchet.py`, `scripts/coverage_ratchet.json`, `pyproject.toml`, `vitest.config.ts` — 100.0% combined/per-file coverage locks and `--all --from-json` flag
- `.github/workflows/ci.yml` & `.github/workflows/release.yml` — 8× pytest invocations, Node 20 vs Node 22 drift, missing release gates, and `steam-machine-test.sh` runner mismatch
- `package.json` (`0.8.0-beta.6`, `@decky/ui ^5.0.4`, `@decky/api ^1.2.0`), `pyproject.toml` (`0.8.0b6`), `plugin.json` (`flags: ["_root"]`, no `version`)
- `src/index.tsx:70-131` (`SteamMenuPositionPickerModal` raw `<Focusable>`, `flow-children="horizontal"` on 3×3 grid, line 115 double-wrapped focus ring)
- `src/app/qam/QamPinnedQueueSection.tsx:89` (double-wrapped focus ring)
- `src/core/styles.ts:3-14,110` (`--deckify-surface-hover` / `--gpSystemLightGrey` collision, `--deckify-focus-ring` shorthand, singleton `<style>`)
- `src/core/themeBus.ts:29,44-47,77` (`FE-CORE-22` inline override, `registerThemeDocument`)
- `src/shared/utils/accentTheme.ts:89-96` (`clampAccentHsl` HSL lightness vs WCAG luminance)
- `src/app/overlay/DeckifyOverlay.tsx:600-603,665` (`pointerEvents: "none"`, `backdropFilter: "blur(12px)"` over opaque `--deckify-bg`)
- `src/shared/hooks/useTriggerNavigation.ts:299-302` (continuous `requestAnimationFrame` polling)
- `src/shared/components/imagePipeline.ts:294-319` (first-caller `AbortSignal` poisoning shared `imgPending` promise)
- `src/contracts/validators.ts` (29 `v.strictObject` schemas incl. `SettingsV2Schema`, `StatusResponseSchema`, `LyricsResultSchema`)
- `py_modules/core/config.py:143,525-582`, `py_modules/core/profiles.py:35-36,220-247,337`, `py_modules/contracts/settings.py:277` (`CURRENT_SCOPES_VERSION`, `TOKEN_KEYS`, migration & split-brain risks)
- `py_modules/core/settings_rpc_groups.py` (760L, 54 fast-table keys vs 131 `DEFAULT_SETTINGS`)
- `py_modules/core/supervisor.py:216,266-294,322` (`_resolve_supervisor` missing `.plugin`, `register_process`, `terminate_process_tree`)
- `py_modules/core/resilience.py:124-140` & `py_modules/core/lifecycle_orchestrator.py:224-230` (`LibrespotEventServer` missing `os.chown` after watchdog restart)
- `py_modules/domains/audio/lifecycle.py:95-97,490-510,649-688` (`runuser` PID file, no `killpg`, `O_NOFOLLOW`, `DECK_UID` chown contrast)
- `py_modules/domains/audio/engine.py:78,121,252` & `py_modules/features/cutscene.py:42-53` (`steamwebhelper`/`Chromium` isolation & duplicated deny-list)
- `py -3 -m ruff check . --statistics` — 9 live errors (7 `I001`, 1 `E501`, 1 `UP012`)

---
*Pitfalls research for: Deckify v0.9.0-beta.3*
*Researched: 2026-12-29*
