# Support & Troubleshooting

Need help with **Deckify** on your Steam Deck or Steam Machine? Start with the quick checks below before opening an issue.

---

## Quick Troubleshooting Steps

1. **Spotify Premium Required:** Headless Spotify Connect playback (`librespot` / `spotifyd`) requires an active Spotify Premium account.
2. **Engine Not Appearing in Spotify Connect:**
   - Open Deckify **Settings** and verify the active engine (`librespot` or `spotifyd`) is running.
   - Restart the engine from the Deckify Quick Access Menu or Settings tab.
3. **Authentication / Token Issues:**
   - If playback or library actions fail with authorization errors, re-authenticate via **Settings → Re-authenticate Spotify** (local browser or mobile QR code).
4. **No Audio or Wrong Output Device:**
   - Check SteamOS **Settings → Audio** and Deckify's device/dock output settings.
   - If using a USB-DAC or HDMI dock, verify docked audio-switching is enabled in Deckify Settings.
5. **Clean State Reset:**
   - Use **Settings → Factory Reset / Clear All Local Data** to wipe local tokens, settings, and caches cleanly if configuration becomes corrupted.

---

## Exporting an Anonymized Diagnostics Zip

When reporting a bug, attach an anonymized diagnostics bundle:

1. Open Deckify in SteamOS GamepadUI.
2. Navigate to **Settings → Export Diagnostics Zip**.
3. Deckify writes a `0o600` archive to:
   `/home/deck/Downloads/deckify-diagnostics-<timestamp>.zip`
4. The bundle automatically strips tokens and secrets (`access_token`, `refresh_token`, `spotify_client_id`, etc.) and includes redacted logs, sanitized settings, `FeatureRegistry` / `PlaybackStateMachine` state, and SteamOS/Decky/PipeWire environment info.

> **Important:** Never attach raw `tokens.json` or unredacted files from `~/.config/deckify/` to public issues.

---

## Where to Ask for Help

- **Questions, Setup Help & Ideas:** [GitHub Discussions](https://github.com/Siroopfles/Deckify/discussions)
- **Bug Reports & Feature Requests:** [GitHub Issues](https://github.com/Siroopfles/Deckify/issues/new/choose)
- **Security Vulnerabilities:** Do **not** open a public issue — see [SECURITY.md](SECURITY.md) to report privately via [GitHub Security Advisories](https://github.com/Siroopfles/Deckify/security/advisories/new).
