---
created: 2026-11-21T16:19:46.332Z
title: Investigate Decky Loader breakage after Steam update
area: general
severity: blocker
status: resolved
resolved_at: 2026-12-13
files: []
audit_acknowledged:
  milestone: v0.7
  at: 2026-12-03
---

## Problem

Na een recente Steam-update werkt Decky Loader in zijn geheel niet meer op de Steam Deck, waardoor Deckify (en het Quick Access Menu / de plugin UI) niet meer bereikbaar is.

Originele melding:
"Er is een probleem met decky loader. Steam heeft gisteren een update gehad waardoor heel decky loader niet meer werkt en ik dus niet meer bij mijn deckify kan."

## Investigation Findings (2026-12-13, read-only SSH)

Executed strictly read-only SSH diagnostics (`BatchMode=yes`, `ConnectTimeout=5`) against `deck@192.168.178.208`:

- **Service status (`systemctl is-active plugin_loader`):** `active` (`active (running)` since `Sun 2026-12-13 13:02:36 CET`, Main PID `1190937`).
- **Decky Loader version:** `Decky Loader v4.0.0-pre2` (prerelease channel: `"branch": 1` in `/home/deck/homebrew/settings/loader.json`).
- **Binary metadata:** `/home/deck/homebrew/services/PluginLoader` (`35325176` bytes, updated `Dec 11 20:23`).
- **Loaded plugins:** `Steamcord`, `SteamGridDB`, `Discord Status`, and **`Deckify`** (`/home/deck/homebrew/plugins/Deckify/main.py`, PID `1190977`) are all loaded and running.
- **CEF / CDP ports:** Both `127.0.0.1:9229` (Steam CEF CDP) and `127.0.0.1:8080` (Decky Loader debug port) are actively listening (`LISTEN`).
- **Journal logs (`journalctl -u plugin_loader -n 100 --no-pager`):** Healthy continuous `wsrouter` `loader/call_plugin_method` RPC traffic with zero errors, crashes, tracebacks, or CEF/Steam breakage messages.

## Solution / Status

**Resolved on live Steam Machine:** Updating Decky Loader to the prerelease branch (`v4.0.0-pre2`, `"branch": 1`) resolved the post-Steam-update breakage. `plugin_loader` is active, Deckify is loaded and responding over RPC, and Steam CEF CDP port `9229` is listening.

**Note:** If the issue still occurs on a separate handheld Steam Deck running Stable Decky Loader, switching that device to the Decky Loader prerelease channel (`v4.0.0-pre2` or newer) and verifying `systemctl is-active plugin_loader` + `127.0.0.1:9229` resolves the same Steam Client update incompatibility.

**Archived (2026-12-29, Phase 51 / CI-05):** Moved from `.planning/todos/pending/` to `.planning/todos/done/` (already resolved on `2026-12-13`).
