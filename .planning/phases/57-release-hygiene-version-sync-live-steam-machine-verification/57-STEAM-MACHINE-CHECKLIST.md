# Phase 57: Live Steam Machine SSH / CDP Hardware Verification Checklist

> Target release: `v0.9.0-beta.3` (`0.9.0b3`)  
> Environment: Remote Steam Machine / Steam Deck (`deck@<STEAM_HOST>`, port `22` or custom `DECK_PORT`)  
> Repo scripts: `scripts/steam-machine-test.sh`, `scripts/steam-machine-smoke.sh`, `scripts/steam-cdp-verify.mjs`

---

## Pre-Flight & Rollback Snapshot

Run from the repo root before starting any live check. Never deploy without snapshotting `settings.json` first.

```bash
export STEAM_HOST="<STEAM_HOST>"
export DECK_USER="deck"
export DECK_PORT="22"
export REMOTE="${DECK_USER}@${STEAM_HOST}"
export TS="$(date -u +%Y%m%dT%H%M%SZ)"
mkdir -p "artifacts/phase57-${TS}"

# 1. Offline bundle preflight (no SSH)
node scripts/build-cdp-bundle.mjs --list
node --check scripts/steam-cdp-verify.mjs
bash scripts/steam-machine-test.sh --verify-only

# 2. Snapshot remote settings.json (and note current tokens.json mtime/size without printing contents)
scp -P "${DECK_PORT}" -o BatchMode=yes -o ConnectTimeout=5 \
  "${REMOTE}:/home/deck/homebrew/settings/Deckify/settings.json" \
  "artifacts/phase57-${TS}/settings.backup.json"

ssh -p "${DECK_PORT}" -o BatchMode=yes -o ConnectTimeout=5 "${REMOTE}" \
  "stat -c '%n %s %y' /home/deck/homebrew/settings/Deckify/tokens.json 2>/dev/null || echo 'tokens.json not present'"
```

Optional automated canary/smoke wrapper (handles snapshot + tunnel + restore automatically):

```bash
# Canary suite (reads .vscode/settings.json if configured)
bash scripts/steam-machine-test.sh --build --out-dir "artifacts/phase57-${TS}/canary"

# Blocking smoke subset (01-qam, 50-phase50-feature-smoke)
bash scripts/steam-machine-smoke.sh --build --out-dir "artifacts/phase57-${TS}/smoke"
```

Open an SSH CDP tunnel (keep open in a separate terminal for checks #2, #5, #6, #7):

```bash
ssh -N -p "${DECK_PORT}" -L 8080:127.0.0.1:8080 "${REMOTE}"
```

Verify the bundled CDP suite runner against the forwarded port:

```bash
node scripts/steam-cdp-verify.mjs --port 8080 --suites 01-qam,50-phase50-feature-smoke
```

---

## Live Hardware Verification Checklist (D-01 — 7 Required Checks)

### 1. Zero-relogin auth persistence across deploy/restart

- [ ] **PASS** / [ ] **FAIL**

Confirm `tokens.json` is preserved across plugin restart and no OAuth re-login prompt appears.

```bash
ssh -p "${DECK_PORT}" "${REMOTE}" '
  set -euo pipefail
  TOKENS="/home/deck/homebrew/settings/Deckify/tokens.json"
  echo "--- BEFORE restart ---"
  stat -c "%U:%G %a %s %y %n" "$TOKENS"
  BEFORE_SHA=$(sha256sum "$TOKENS" | awk "{print \$1}")

  sudo systemctl restart plugin_loader
  sleep 5
  systemctl is-active plugin_loader

  echo "--- AFTER restart ---"
  stat -c "%U:%G %a %s %y %n" "$TOKENS"
  AFTER_SHA=$(sha256sum "$TOKENS" | awk "{print \$1}")
  test "$BEFORE_SHA" = "$AFTER_SHA" && echo "OK: tokens.json unchanged" || echo "WARN: tokens.json changed"
'
```

Expected: `plugin_loader` is `active`, `tokens.json` still exists with intact ownership/permissions, and opening Deckify in the QAM loads your authenticated library directly with no OAuth prompt.

---

### 2. Shared `OAuthQrModal` rendering & dismissal

- [ ] **PASS** / [ ] **FAIL**

Trigger an OAuth/QR link flow in Deckify (e.g., from Settings → Account / Connect Spotify or a secondary OAuth flow that uses the shared `OAuthQrModal`).

- Confirm the modal renders cleanly inside Steam's `ModalRoot` with crisp QR code / SVG and readable verification URL.
- Confirm pressing **Cancel** or controller **B** dismisses the modal cleanly without leaving a dimmed backdrop, trapped focus, or duplicate modal instance.
- Confirm re-opening the modal works identically on the second attempt.

```bash
# Quick CDP check while OAuthQrModal is open
node -e '
(async () => {
  const targets = await (await fetch("http://127.0.0.1:8080/json/list")).json();
  const page = targets.find(t => /SharedJSContext|SP Desktop/i.test(t.title)) || targets[0];
  console.log("CDP target:", page.title, page.url);
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise(r => ws.addEventListener("open", r, { once: true }));
  ws.send(JSON.stringify({
    id: 1,
    method: "Runtime.evaluate",
    params: {
      expression: `JSON.stringify({
        qrSvgs: document.querySelectorAll("svg").length,
        modalRoots: document.querySelectorAll("[class*=Modal], [role=dialog]").length,
        hasCancel: Array.from(document.querySelectorAll("button")).some(b => /cancel/i.test(b.textContent || ""))
      })`,
      returnByValue: true
    }
  }));
  ws.addEventListener("message", ev => { console.log(JSON.parse(ev.data).result?.result?.value); ws.close(); });
})();
'
```

---

### 3. `deck:deck 0o600` event socket ownership & permissions

- [ ] **PASS** / [ ] **FAIL**

Verify the Deckify IPC/event Unix domain socket is owned by `deck:deck` and strictly mode `600` (`0o600`).

```bash
ssh -p "${DECK_PORT}" "${REMOTE}" '
  set -euo pipefail
  SOCKETS=$(find /run /tmp /home/deck/homebrew/settings/Deckify -maxdepth 3 -type s -iname "*deckify*" 2>/dev/null || true)
  if [ -z "$SOCKETS" ]; then
    echo "INFO: No *deckify* socket found in default paths; check active open sockets:"
    ss -xlp | grep -iE "deckify|plugin_loader|librespot" || true
    exit 1
  fi
  for s in $SOCKETS; do
    PERM=$(stat -c "%U:%G %a" "$s")
    echo "$s -> $PERM"
    if [ "$PERM" = "deck:deck 600" ]; then
      echo "PASS: deck:deck 0o600 verified"
    else
      echo "FAIL: expected deck:deck 600, got $PERM"
    fi
  done
'
```

Expected: every Deckify event socket reports `deck:deck 600` (`0o600`).

---

### 4. Zero orphan PIDs after plugin reload/exit

- [ ] **PASS** / [ ] **FAIL**

Confirm no stale `librespot`, `mpris-proxy`, or helper child processes survive a plugin reload or stop.

```bash
ssh -p "${DECK_PORT}" "${REMOTE}" '
  set -euo pipefail
  echo "--- Baseline helper PIDs ---"
  pgrep -af "librespot|mpris-proxy" || echo "none"

  sudo systemctl restart plugin_loader
  sleep 5
  echo "--- After plugin_loader restart (count each helper) ---"
  pgrep -af "librespot|mpris-proxy" || echo "none"

  echo "--- Check for zombies (state Z) ---"
  ps -eo pid,ppid,stat,comm | awk "\$3 ~ /Z/ && \$4 ~ /librespot|mpris|python/" || echo "none"
'
```

Expected: at most **one** active managed instance per running helper (never duplicated old PIDs) and **zero** orphan/zombie processes after reload or exit.

---

### 5. `ModalRoot` + 3x3 Steam menu position picker grid + computed focus rings

- [ ] **PASS** / [ ] **FAIL**

Open Deckify's Steam menu / overlay position picker modal on the Steam Machine, then run this CDP `Runtime.evaluate` snippet:

```bash
node -e '
(async () => {
  const targets = await (await fetch("http://127.0.0.1:8080/json/list")).json();
  const page = targets.find(t => /SharedJSContext|SP Desktop/i.test(t.title)) || targets[0];
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise(r => ws.addEventListener("open", r, { once: true }));
  const expr = `(() => {
    const dialogs = Array.from(document.querySelectorAll("[role=dialog], [class*=Modal]"));
    const gridBtns = Array.from(document.querySelectorAll("button")).filter(b =>
      /top-left|top-center|top-right|center-left|center-right|bottom-left|bottom-center|bottom-right|position/i.test(
        (b.getAttribute("aria-label") || b.title || b.textContent || "")
      )
    );
    const active = document.activeElement;
    const cs = active ? getComputedStyle(active) : null;
    return JSON.stringify({
      modalRootCount: dialogs.length,
      gridCellCount: gridBtns.length,
      activeTag: active?.tagName || null,
      activeOutline: cs ? cs.outline : null,
      activeOutlineWidth: cs ? cs.outlineWidth : null,
      activeBoxShadow: cs ? cs.boxShadow : null
    }, null, 2);
  })()`;
  ws.send(JSON.stringify({ id: 1, method: "Runtime.evaluate", params: { expression: expr, returnByValue: true } }));
  ws.addEventListener("message", ev => { console.log(JSON.parse(ev.data).result?.result?.value); ws.close(); });
})();
'
```

Expected: `modalRootCount >= 1`, 3x3 picker renders **9** selectable grid cells (`gridCellCount === 9`), and controller D-pad navigation displays a clear computed focus ring (`outline` / `boxShadow`) on every cell.

---

### 6. `--deckify-surface-hover` contrast & no double-wrapped focus rings

- [ ] **PASS** / [ ] **FAIL**

With the Deckify QAM or modal open and an interactive control focused, inspect computed styles via CDP:

```bash
node -e '
(async () => {
  const targets = await (await fetch("http://127.0.0.1:8080/json/list")).json();
  const page = targets.find(t => /SharedJSContext|SP Desktop/i.test(t.title)) || targets[0];
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise(r => ws.addEventListener("open", r, { once: true }));
  const expr = `(() => {
    const rootStyle = getComputedStyle(document.documentElement);
    const surfaceHover = rootStyle.getPropertyValue("--deckify-surface-hover").trim();
    const focused = document.activeElement;
    const doubleRing = [];
    let el = focused;
    for (let i = 0; el && i < 4; i++, el = el.parentElement) {
      const s = getComputedStyle(el);
      if ((s.outlineStyle !== "none" && parseFloat(s.outlineWidth) > 0) ||
          (s.boxShadow && s.boxShadow !== "none" && /0px 0px 0px/.test(s.boxShadow))) {
        doubleRing.push({ tag: el.tagName, cls: el.className, outline: s.outline, boxShadow: s.boxShadow });
      }
    }
    return JSON.stringify({
      surfaceHoverToken: surfaceHover || "(not on :root — check scoped container)",
      focusedEl: focused ? focused.tagName + "." + (focused.className || "") : null,
      ringAncestorCount: doubleRing.length,
      ringChain: doubleRing
    }, null, 2);
  })()`;
  ws.send(JSON.stringify({ id: 1, method: "Runtime.evaluate", params: { expression: expr, returnByValue: true } }));
  ws.addEventListener("message", ev => { console.log(JSON.parse(ev.data).result?.result?.value); ws.close(); });
})();
'
```

Expected: `--deckify-surface-hover` resolves to a visibly distinct high-contrast surface color, and `ringAncestorCount <= 1` (no double-wrapped focus rings across QAM buttons, tabs, or modal controls).

---

### 7. `DeckifyOverlay` computed `pointer-events: none` passthrough

- [ ] **PASS** / [ ] **FAIL**

With the in-game / mini-player `DeckifyOverlay` visible, verify its root container never blocks gameplay input:

```bash
node -e '
(async () => {
  const targets = await (await fetch("http://127.0.0.1:8080/json/list")).json();
  const page = targets.find(t => /SharedJSContext|SP Desktop/i.test(t.title)) || targets[0];
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise(r => ws.addEventListener("open", r, { once: true }));
  const expr = `(() => {
    const overlays = Array.from(document.querySelectorAll("[data-deckify-overlay], [class*=DeckifyOverlay], [id*=deckify-overlay]"));
    return JSON.stringify(overlays.map(el => {
      const s = getComputedStyle(el);
      return {
        tag: el.tagName,
        id: el.id,
        cls: el.className,
        pointerEvents: s.pointerEvents,
        position: s.position,
        zIndex: s.zIndex
      };
    }), null, 2);
  })()`;
  ws.send(JSON.stringify({ id: 1, method: "Runtime.evaluate", params: { expression: expr, returnByValue: true } }));
  ws.addEventListener("message", ev => { console.log(JSON.parse(ev.data).result?.result?.value); ws.close(); });
})();
'
```

Expected: every `DeckifyOverlay` root reports `"pointerEvents": "none"` so clicks, touch, and game input pass straight through.

---

## Rollback & Failure Diagnostics

If any check fails, restore the snapshotted `settings.json` and capture plugin + systemd logs before filing an issue:

```bash
# Restore settings.json snapshot
scp -P "${DECK_PORT}" -o BatchMode=yes -o ConnectTimeout=5 \
  "artifacts/phase57-${TS}/settings.backup.json" \
  "${REMOTE}:/home/deck/homebrew/settings/Deckify/settings.json"

# Inspect Deckify logs and plugin_loader journal
ssh -p "${DECK_PORT}" "${REMOTE}" '
  echo "=== /home/deck/homebrew/logs/Deckify/ ==="
  ls -lt /home/deck/homebrew/logs/Deckify/ | head -10
  LATEST=$(ls -t /home/deck/homebrew/logs/Deckify/*.log 2>/dev/null | head -1 || true)
  [ -n "$LATEST" ] && tail -n 120 "$LATEST"
  echo "=== journalctl -u plugin_loader -n 150 ==="
  journalctl -u plugin_loader -n 150 --no-pager
'
```
