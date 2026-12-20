---
name: steam-machine-test
description: Deploy Deckify to the living-room Steam Machine and run automated non-interactive live health checks
---

# Steam Machine Live Test Workflow

Automated, non-interactive deploy and live health verification for the living-room Steam Machine (`deck@<STEAM_MACHINE_IP>`, configured in `.vscode/settings.json`).

## When to Use

Run this workflow after building frontend or backend changes, during `/gsd-execute-phase`, `/gsd-verify-work`, or `/gsd-quick` whenever live hardware verification on the Steam Machine (`<STEAM_MACHINE_IP>`) is needed.

## Commands (from repo root)

### Windows PowerShell (native OpenSSH)
- **Full build, deploy, and live verification:**
  ```powershell
  powershell -ExecutionPolicy Bypass -File scripts/steam-machine-test.ps1 -Build
  ```
- **Read-only live health check (no deploy):**
  ```powershell
  powershell -ExecutionPolicy Bypass -File scripts/steam-machine-test.ps1 -VerifyOnly
  ```
- **Targeted feature verification (run a custom read-only command on the Steam Machine):**
  ```powershell
  powershell -ExecutionPolicy Bypass -File scripts/steam-machine-test.ps1 -VerifyOnly -RemoteCmd "python3 -c 'import sys; sys.path.insert(0, \"/home/deck/homebrew/plugins/Deckify\"); import py_modules; print(\"OK\")'"
  ```
- **Target override (optional):**
  ```powershell
  powershell -ExecutionPolicy Bypass -File scripts/steam-machine-test.ps1 -Target deck@<STEAM_MACHINE_IP> -VerifyOnly
  ```

### Git Bash / Linux / macOS
- **Full build, deploy, and live verification:**
  ```bash
  scripts/steam-machine-test.sh --build
  ```
- **Read-only live health check (no deploy):**
  ```bash
  scripts/steam-machine-test.sh --verify-only
  ```
- **Targeted feature verification:**
  ```bash
  scripts/steam-machine-test.sh --verify-only --remote-cmd "<read-only command>"
  ```

## Feature-Specific Verification Requirement (Mandatory)

A generic `plugin_loader` active check is **not sufficient** to claim a feature works on hardware. After deploying, GSD agents **must** inspect and verify the specific feature or code they built on the live Steam Machine using `-RemoteCmd` / `--remote-cmd` or direct `BatchMode=yes` SSH commands:
- **Backend / Python / RPC changes:** Run a targeted remote Python smoke check against `/home/deck/homebrew/plugins/Deckify` (e.g., importing the modified module, exercising helper/CDP/Spotify logic, or checking state/config files).
- **Logging & lifecycle changes:** Inspect `journalctl -u plugin_loader -n 120 --no-pager` and the latest file in `/home/deck/homebrew/logs/Deckify/` for your feature's expected log lines and zero errors.
- **Audio / Playback / CDP changes:** Verify PipeWire (`pactl info`, `pactl list sink-inputs`), `librespot` (`pgrep -af '[l]ibrespot'`), or Steam CEF CDP port `9229` (`ss -tln | grep ':9229'` / HTTP `/json` target list) as relevant to the change.
- **Frontend / UI changes:** Verify `dist/index.js` checksum matches the new build and inspect CEF/plugin logs or CDP targets to confirm clean load without runtime JS/React errors.

## What It Verifies

1. **SSH Preflight:** Non-interactive key auth (`BatchMode=yes`, `ConnectTimeout=5`).
2. **Service Health:** Polls `systemctl is-active plugin_loader` (up to 15s) until `active`.
3. **Deployed File Integrity:** Compares `sha256sum`, size, and timestamp of `main.py` and `dist/index.js` on `${DECK_DIR}/homebrew/plugins/Deckify` against local files.
4. **Log Inspection:** Scans `journalctl -u plugin_loader -n 120 --no-pager` for Deckify load confirmation and the latest log in `${DECK_DIR}/homebrew/logs/Deckify/` for Python `Traceback` or `ERROR` lines.
5. **Optional Runtime Services (non-fatal `WARN` if idle):**
   - PipeWire / PulseAudio (`pactl info` / `pgrep -x pipewire`)
   - `librespot` (`pgrep -af '[l]ibrespot'`)
   - Steam CEF CDP port `9229` (`ss -tln | grep ':9229'`)

## Safety Rules

- **Non-interactive SSH only:** Always use `-o BatchMode=yes -o ConnectTimeout=5` (never use `-t` or interactive password prompts so unattended GSD agents never hang).
- **No destructive SteamOS commands:** Never run `rm -rf`, never modify system packages or files outside `${DECK_DIR}/homebrew/plugins/Deckify`, and never kill `steam` or `gamescope` unless explicitly asked.
- **Read-only verification:** Remote health checks must remain strictly read-only.
- **Module shadowing guard:** Never place `py_modules` under `bin/` on the target (it shadows primary plugin modules in `sys.path`).
- **Never hijack Deckify's Decky API connection during UI tests:** Do NOT call `window.__DECKY_SECRET_INTERNALS_DO_NOT_USE_OR_YOU_WILL_BE_FIRED_deckyLoaderAPIInit.connect(2, 'Deckify')` in `SharedJSContext` when testing live frontend events (such as `spectrum_bands`, `track_metadata`, or `dock_audio_switched`). Calling `.connect(2, 'Deckify')` replaces the plugin's own event-listener registration and silences live UI updates. Only use `.connect(...)` for standalone backend RPC smoke tests when UI event delivery is not being tested.
- **Never restart `plugin_loader` while CDP is connected:** Always close Playwright CDP (`await steam.close()`) before running `-Build` or restarting `plugin_loader`, and wait for `plugin_loader` to become `active` before reconnecting. Leaving a polling CDP locator open across a Decky reload causes `steamwebhelper` CPU spikes/stuttering.
- **Keep CDP locators short-lived:** Use explicit short timeouts (`timeout: 3000`) and avoid sending stray `Enter` keys in `Steam Big Picture Mode` outside a verified focused input (which can dismiss `ModalRoot`).

## Live UI & CDP Inspection with Playwright (SSH Tunnel)

When verifying frontend UI, Decky RPC responses, or Spotify Client CDP state during `/gsd-verify-work` or `/gsd-debug`, connect the local Playwright MCP to the Steam Machine's loopback CDP ports over an SSH tunnel:

1. **Start a background SSH tunnel** (`IsDaemon: true` in `run_command`):
   ```powershell
   ssh -N -o BatchMode=yes -o ConnectTimeout=5 -o ExitOnForwardFailure=yes -L 18080:127.0.0.1:8080 -L 19229:127.0.0.1:9229 deck@192.168.178.208
   ```
   - `18080` → Steam CEF CDP (`SharedJSContext`, `Steam Big Picture Mode`, `QuickAccess_uid2`, `MainMenu_uid2`)
   - `19229` → Spotify Client CEF CDP (`https://xpui.app.spotify.com/index.html`)

2. **Run the modular CDP verification script (`browser_run_code_unsafe`):**
   - Add or update per-feature suites in `scripts/cdp-tests/[0-9][0-9]-*.mjs` (shared startup/teardown lives in `scripts/cdp-tests/_bootstrap.mjs`).
   - Always bundle first with `node scripts/build-cdp-bundle.mjs` before running.
   - **Selective suite filtering (bundle-time or runtime):**
     - List available suites: `node scripts/build-cdp-bundle.mjs --list`
     - Bundle only specific suites (exact name, numeric prefix, or substring): `node scripts/build-cdp-bundle.mjs --only 01,19` or `--only 06-settings-eq-and-backup,19-phase39-ui-revamp`
     - Exclude specific suites: `node scripts/build-cdp-bundle.mjs --skip 02,05`
     - Combine both: `node scripts/build-cdp-bundle.mjs --only settings,phase39 --skip 17`
     - Rebuild full suite afterward before committing `scripts/steam-cdp-verify.mjs`: `node scripts/build-cdp-bundle.mjs`
   - **Optional runtime filter & watchdog budgets (without rebuilding):** set `globalThis.__DECKIFY_CDP_FILTER__ = { only: ["01", "26"], skip: ["05"], suiteTimeoutMs: 30000, runBudgetMs: 120000 }` before running the bundled script.
     - `suiteTimeoutMs` (default `30000`): per-suite watchdog timeout so a hanging suite aborts cleanly and logs `WATCHDOG TIMEOUT`.
     - `runBudgetMs` (default `120000`): global run budget so the script stops gracefully before the 3-minute Playwright MCP tool deadline and still returns the full report.
     - Pre-suite liveness check (`pingTarget("bpm", 3000)`) aborts early if Steam Big Picture Mode stops responding.
     - `ensurePlaybackStarted(12000)` is bounded to 12s; idle targets without active playback report `SKIP (idle)` in `01-qam` instead of stalling or false-failing.
   - **Correlated Steam Machine log watching (`scripts/steam-log-watch.ps1`, read-only over SSH):**
     ```powershell
     powershell -ExecutionPolicy Bypass -File scripts/steam-log-watch.ps1 -Action start
     # ... run scripts/steam-cdp-verify.mjs via Playwright MCP ...
     powershell -ExecutionPolicy Bypass -File scripts/steam-log-watch.ps1 -Action stop
     ```
     Captures only new lines written to the active rotated Decky log (`/home/deck/homebrew/logs/Deckify/*.log`, not the empty `deckify.log`) and the full `journalctl -u plugin_loader` window (no `-n 120` truncation) via `ssh ... "bash -s"`, filters out `[wsrouter][DEBUG]` and `spectrum_bands` noise, classifies issues into 14 Deckify categories (`RATE_LIMIT`, `AUTH`, `TIMEOUT`, `NETWORK`, `SPOTIFY_CONNECT`, `AUDIO_PIPEWIRE`, `ENGINE`, `IMAGE_CSP`, `STORAGE_DB`, `LYRICS_CANVAS`, `VOICE_MODEL`, `SUBPROCESS`, `PYTHON_EXC`, `RPC_FAIL`), detects `SLOW_RPC (>=2s)` latency from `Started PY call` → `Removing pending response`, highlights warnings (incl. `retryable`), and saves the full raw diff to `test-results/cdp/latest-steam-logs.txt`. Match timestamps against the `--- TIMELINE (UTC) ---` section in `formattedReport`.
   - Pass `filename: "scripts/steam-cdp-verify.mjs"` to `browser_run_code_unsafe` (never write ad-hoc CDP navigation snippets unless debugging something custom). It safely opens QAM + modal, runs the selected suites, captures immediate per-suite screenshots (`test-results/cdp/steam-cdp-failure-<suite>.png`) on any failure, and returns `formattedReport` (`SUITE SUMMARY`, `TIMELINE (UTC)`, `ALL ERRORS`, `WARNINGS & SKIPS`, `PAGE DATA OVERVIEW`), `summaryReport`, `selectedSuites`, `skippedSuites`, `allErrors`, `allWarnings`, `pageSnapshots`, and `failureScreenshots`.

   For custom read-only CDP snippets, follow this pattern:
   ```js
   async (page) => {
     const browserType = page.context().browser().browserType();
     const steam = await browserType.connectOverCDP('http://127.0.0.1:18080');
     const pages = steam.contexts().flatMap(c => c.pages());
     let shared = null, bpm = null;
     for (const p of pages) {
       const t = await p.title().catch(() => '');
       if (t === 'SharedJSContext') shared = p;
       if (t === 'Steam Big Picture Mode') bpm = p;
     }
     // Inspect rendered Deckify UI in Steam Big Picture Mode:
     const uiText = await bpm.evaluate(() => document.body.innerText);
     // Or call Deckify Python RPC directly via SharedJSContext:
     const rpcResult = await shared.evaluate(async () => {
       const api = window.__DECKY_SECRET_INTERNALS_DO_NOT_USE_OR_YOU_WILL_BE_FIRED_deckyLoaderAPIInit.connect(2, 'Deckify');
       return await api.call('get_discovery_feed', 'short_term', true);
     });
     await steam.close();
     return { uiText, rpcResult };
   }
   ```

3. **Connect to Spotify CEF CDP (`http://127.0.0.1:19229`)** when debugging `spotify_client` DOM scraping or playback state:
   ```js
   const spotify = await browserType.connectOverCDP('http://127.0.0.1:19229');
   const spPage = spotify.contexts()[0].pages()[0];
   // Inspect spPage DOM / URL / title, then:
   await spotify.close();
   ```

4. **Cleanup & post-run health:** Always `await browser.close()` inside `browser_run_code_unsafe` (this detaches CDP without closing Steam/Spotify), kill the background SSH tunnel task (`manage_task` `kill`), and run `powershell -ExecutionPolicy Bypass -File scripts/steam-cdp-test.ps1 -VerifyHealth` to confirm `plugin_loader=active | NO_PAREC`.
