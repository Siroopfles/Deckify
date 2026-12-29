# Feature Research

**Domain:** SteamOS / 10-foot TV / controller-first Spotify music client (Decky Loader plugin) — **Deckify v0.9.0-beta.3** new & revamped user capabilities
**Researched:** 2026-12-29
**Confidence:** HIGH (codebase-verified gaps + Spotify/Apple Music/AMLL/Pocket Casts/PipeWire/RFC 8628 industry patterns)

> **Scope note:** Already-shipped baseline features (OAuth2 login, `librespot`/`spotify_client` Connect playback, QAM mini-player, full-screen modal tabs, TV Split-View, Gamescope HUD overlay, PipeWire 10-band EQ, Ducking, Sleep Timer, Pocket Mode, Canvas, Jam QR, Offline Travel Mode, Multi-account profiles, Backup v2) are **not** re-researched here. This document covers **only** the 6 new/revamped capability areas targeted in **v0.9.0-beta.3**.

---

## Feature Landscape

### Table Stakes (Users Expect These)

Features users expect to "just work" in a polished SteamOS / 10-foot TV / controller-first music client. Missing or broken implementations make the app feel unfinished or buggy.

| Feature Area | Feature | Why Expected | Complexity | Notes & Deckify Context |
|---|---|---|---|---|
| **1. Cohesive 10-Foot & Handheld Visual Design** | Unified design tokens, high-contrast focus halos, and CSS Loader compatibility across every surface (QAM `999.1`, Sidebar, Now Playing, Library tabs, Lyrics, TV Split-View, Settings, Modals, Overlay) | Console/TV clients (PS5 Spotify, Apple TV Apple Music) use a single spatial visual language; mismatched padding, font sizes, or low-contrast focus states break controller usability at 10 feet | HIGH | Must preserve dynamic album-art accent (`themeBus.ts`, WCAG `L >= 55%`), CSS Loader semantic variables (`getSemanticThemeVars`), and GPU-only transitions (`transform`, `opacity`). QAM stays shallow (quick controls); deep browsing lives in `DeckifyExpandedModal`. |
| **1. Cohesive 10-Foot & Handheld Visual Design** | Deterministic `flow-children` spatial navigation, `B`/`vgp_oncancel` back-stack closure, and `inert` background locking on all sub-modals & overlays | Every modal/overlay on SteamOS GamepadUI must trap focus cleanly and close on `B` without bleeding D-pad presses to the view underneath | MEDIUM | Fixes systemic `vgp_oncancel` gaps (9 sub-modals + 4 top-level overlays + `inert={blocked}` + `SteamMenuPositionPickerModal` `<ModalRoot>`/`grid` + `LatencyCalibrationModal` focus/click). Horizontal rows **must** use `flow-children="horizontal"` (never `"row"`). |
| **1. Cohesive 10-Foot & Handheld Visual Design** | Legible 10-foot typography & tabular numerals on timestamps/durations/EQ values | Small `< 14px` text becomes unreadable from a couch; proportional numerals jitter every second on seekbars and timers | LOW | Use `fontVariantNumeric: "tabular-nums"` for clocks/chapter durations/EQ dB and minimum comfortable legibility scales on TV Split-View & modal headers. |
| **1. Cohesive 10-Foot & Handheld Visual Design** | Full i18n coverage across QAM, modals, and revamp surfaces | Deckify ships 9 locales via `useSyncExternalStore` `useTranslation()`; untranslated strings break visual consistency during a full UI revamp | LOW | Complete missing QAM/modal keys alongside the UI revamp; ensure long translations (German/French/Dutch) truncate or wrap cleanly without breaking horizontal focus rows. |
| **2. Context Jump UX** | Clickable **Artist**, **Album**, and **Active Playlist / Show** links in Now Playing & Sidebar mini-player | Every modern music client (Spotify Desktop/TV, Apple Music) lets listeners jump directly from the currently playing track to its artist page, album, or playing context | LOW | Reuses existing Artist/Album detail views, Playlists/Shows views, and `navigationHistoryRef` (`B`-button backstack) in `DeckifyExpandedModal`. Must obey Spotify Dev Mode rate limits (single cached `GET /artists/{id}`, `/albums/{id}`, `/shows/{id}` on-demand — zero speculative prefetch). |
| **2. Context Jump UX** | Context metadata fallback when `track.context_uri` is absent or restricted | Playing from Liked Songs, Queue, or Radio may not always expose a navigable playlist URI; dead clickable controls frustrate gamepad users | LOW | Hide or visibly disable jump chips when no valid URI/ID exists, and route `spotify:collection` to the Liked Songs tab rather than a broken detail view. |
| **3. NetEase Karaoke & Translation UX** | End-to-end `klyric` word-level timing & `tlyric` translation contract wiring (backend → Valibot schema → `LyricsTab` / `TvSplitView` / `DeckifyOverlay`) | `lyrics_client.py` and `lyricsParsing.ts` already parse `klyric`/`tlyric`, so users who enable karaoke or translation expect them to actually pass validation and render smoothly | MEDIUM | Close the schema/prop/modal wiring gap so `klyric` words and `tlyric` lines aren't stripped or ignored. Smooth active-line & word highlight must interpolate using `useClockPosition` (modal/TV) without spamming React re-renders. |
| **3. NetEase Karaoke & Translation UX** | Clear visual hierarchy in dual/triple-line layouts (Original + Translation + optional Romanization) | AMLL/Apple Music/BetterLyrics convention: primary lyric owns weight and word-level fill; secondary translation/romanization sits below at lower opacity (50–65%) and slightly smaller font, fading at line-level | LOW | Never apply word-level karaoke fill to translated text (syllable counts differ). Reserve uniform spacing per line cluster so wrapped lines never jump or overlap. |
| **3. NetEase Karaoke & Translation UX** | Line-level translation toggle & smooth overlay translation display (`DeckifyOverlay` seconds fix) | Listeners switch between original-only, comprehension (+translation), and sing-along (+romanization); HUD overlay must stay readable mid-game without blocking GPU frame pacing | LOW | Respect existing Gamescope rule: **discrete `setTimeout` scheduling only** in `DeckifyOverlay` (no continuous clock ticker) and `pointerEvents: "none"`. Fix overlay `get_lyrics` duration-seconds mismatch. |
| **4. Podcast Chapters UX** | Strict timestamp parsing that rejects false positives & strips `html_description` markup | Loose regexes (`CHAPTER_LINE_RE` in `NowPlayingControlsLeaf.tsx`) match stray times (`12:34`), ratios, or HTML entities/tags in show notes, creating bogus chapters | LOW | Require line-start or clear delimiter syntax, valid `MM:SS`/`HH:MM:SS` bounds (`sec < 60`, `min < 60`, `< durationMs`), deduplicated ascending start times, and HTML tag/entity stripping on `html_description` before parsing. Require `>= 2` valid chapters. |
| **4. Podcast Chapters UX** | Live active-chapter sync, calculated chapter durations, and clickable chapter jump list | Pocket Casts / Overcast / AntennaPod baseline: listeners expect the active chapter to highlight automatically as playback advances, show each chapter's length, and seek on click/confirm | LOW | Wire chapter highlight to `useClockPosition` (not stale poll snapshots) with post-seek suppression. Compute duration as `nextChapter.startMs - chapter.startMs` (last chapter: `durationMs - startMs`). |
| **4. Podcast Chapters UX** | Previous / Next Chapter skip controls (controller-accessible) | Long episodes (1–3h) are painful to scrub with `-15s`/`+15s` alone; chapter skip is the #1 ergonomic navigation feature in podcast clients | LOW | Handle standard podcast convention: "Previous Chapter" seeks to start of current chapter if `> 3s` past its start, otherwise jumps to the previous chapter. Coexists cleanly with existing `-15s`/`+15s` and modal-scoped L2/R2 seek. |
| **5. Cutscene Audio-Peak Ducking / Auto-Pause UX** | Accurate game-only audio detection (`Corked: yes` multi-stream filtering, `steamwebhelper`/Deckify/EQ/`parec` exclusion) | Games routinely spawn multiple sink-inputs (Proton/Wwise/FMOD/ambient). Monitoring a corked (paused) stream or an excluded UI stream makes detection permanently miss cutscenes or self-trigger | MEDIUM | Fix `resolve_game_sink_input_ids` in `py_modules/features/cutscene.py` to filter out `Corked: yes` streams, handle multi-stream games properly, and use `asyncio.create_subprocess_exec` instead of blocking thread spawns. |
| **5. Cutscene Audio-Peak Ducking / Auto-Pause UX** | Correct playback pause/resume binding (`control_playback`) and strict manual-pause respect | Auto-resuming music after a cutscene when the user explicitly pressed Pause is the #1 rage-inducing bug in smart ducking/auto-pause tools | LOW | Fix `CutsceneDetector._call_plugin_pause/_resume` to target the real `control_playback` method and ensure `notify_manual_playback_change` clears `_paused_by_cutscene` so manual pauses always win. Never force-resume on game exit or suspend. |
| **5. Cutscene Audio-Peak Ducking / Auto-Pause UX** | Live mid-game enable/disable/threshold settings hook | Changing cutscene settings while a game is running should take effect immediately without restarting the game or Decky Loader | LOW | Hook settings updates into `CutsceneDetector` so toggling off stops `parec` within `< 100ms` and immediately releases any active cutscene duck lock. |
| **6. Multi-Account OAuth QR & Zero-Relogin Persistence** | Shared `OAuthQrModal` (`isSafeQrLandingUrl` + `pending_client_id`) across QAM, Onboarding, and AccountsCard | Duplicated QR login panels drift in security validation, error states, and `client_id` handling; TV/console apps use one canonical RFC-8628-inspired QR flow with clear countdown, backup instructions, and binary Retry/Cancel focus | MEDIUM | Extract shared component reused by `QamQrLoginPanel`, `OnboardingWizardModal`, and `AccountsCard`. Enforce `isSafeQrLandingUrl`, bind `pending_client_id` for new/re-auth profiles, and fix `OnboardingWizardModal` `accent_theme` enum mismatch. |
| **6. Multi-Account OAuth QR & Zero-Relogin Persistence** | Zero-relogin deploy/reload persistence (`scopes_version`, `ProfileManager` sync on `purpose="login"`, per-profile `spotify_client_id`, `clear_tokens()` on logout/wipe) | Having to re-scan a QR code after plugin reloads, updates, or profile switches destroys trust in a living-room console appliance | MEDIUM | Persist `scopes_version` in `SettingsV2`, sync `ProfileManager` on `purpose="login"`, restore each profile's `spotify_client_id` on switch, wipe `tokens.json` cleanly on logout/factory reset, and deduplicate `backfill_me_metadata` (saves `GET /me` calls). |
| **6. Multi-Account OAuth QR & Zero-Relogin Persistence** | Zero-flash auth hydration & live `oauth_complete` / `auth_expired` event listeners | Flashing a logged-out QR prompt for 500ms on boot before tokens hydrate feels broken on TV/handheld hardware | LOW | Read hydrated auth state synchronously/before first auth-gate render (keep subtle loading shell until status resolves). Subscribe frontend to `oauth_complete` and `auth_expired` backend push events so all open surfaces (QAM, Modal, Onboarding) update instantly. |

### Differentiators (Competitive Advantage)

Features that elevate Deckify above standard TV/console Spotify clients while aligning with its Core Value (rock-solid playback, responsive controller UX, low rate-limit footprint).

| Feature Area | Feature | Value Proposition | Complexity | Notes & Deckify Context |
|---|---|---|---|---|
| **1. Cohesive 10-Foot & Handheld Visual Design** | Dynamic album-art ambient glow & cohesive TV Split-View + QAM `999.1` polish with Eco-Mode animation suspension | Gives Deckify an Apple-Music-on-tvOS feel across both handheld 800p and docked 4K TV while automatically cutting GPU/compositor overhead on battery | MEDIUM | Already backed by `accentTheme.ts` (`L >= 55%` WCAG clamp) and `EcoStatusInfo.animations_suspended`; extend consistently into the revamped surfaces without introducing heavy backdrop-filter blur storms. |
| **2. Context Jump UX** | Dual-surface Context Jump (from Sidebar *mini-player* as well as Now Playing) | Lets users jump straight to the active Artist/Album/Playlist from **any** tab without navigating back to Now Playing first | LOW | Keep Sidebar mini-player jump targets compact and clearly focusable via D-pad right/down; avoid nesting tiny inline links inside a single `<Focusable>` button (spatial nav trap!). |
| **3. NetEase Karaoke & Translation UX** | Optional NetEase enrichment when LRCLIB returns synced lyrics *without* karaoke or translation | LRCLIB covers Western tracks reliably with synced lines but lacks word-level karaoke & `tlyric` translations; enriching selectively unlocks AMLL-class karaoke/translation even on LRCLIB-first tracks | MEDIUM | **Rate-limit / latency guard:** Only trigger opt-in enrichment asynchronously when LRCLIB hits, the user has karaoke or translation enabled, track isn't already enriched in `.lrc` disk cache, and enforce a strict circuit breaker + timeout + cache result (`[deckify-klyric]`/`[deckify-tlyric]` tags in `~/.cache/deckify/lyrics/`). Never block initial lyric display. |
| **3. NetEase Karaoke & Translation UX** | Smart fallback + subtle source badge ("LRCLIB + NetEase") & seamless line-offset matching | Power users appreciate knowing *why* word-level fill or translation is active (or absent) and switching lyric providers on mismatch | LOW | Match NetEase `klyric`/`tlyric` timestamps against LRCLIB line timestamps within tolerance (e.g., `matchTlyricLine` ±500ms, rejecting clearly mismatched track durations so wrong-version translations never show). |
| **4. Podcast Chapters UX** | Episode-list chapter count / preview badge in `PodcastsTab` | Lets users spot chapterized deep-dive episodes *before* pressing play (rare in console clients) | LOW | Parse already-fetched episode `description` / `html_description` locally in memory — **zero extra Spotify Web API calls** (100% rate-limit safe). |
| **5. Cutscene Audio-Peak Ducking / Auto-Pause UX** | Dual-mode response (`duck` via PipeWire `VolumeFader` vs `pause` via `control_playback`) with threshold + hold/resume hysteresis | Beats blunt "mute everything when game runs" plugins by letting players choose gentle cinematic attenuation or full pause, rejecting brief explosions/chimes | MEDIUM | Already designed in `CutsceneHysteresis` (`hold_ms=1800`, `resume_ms=2500`, `threshold_db=-26dB`); fixing the runtime bugs makes this genuinely flagship. Shows clear status indicator when active. |
| **6. Multi-Account OAuth QR & Zero-Relogin Persistence** | Fast profile-scoped QR re-auth & Spotify Dev Mode `client_id` isolation | Under Spotify's Feb 2026 Dev Mode limits (max 5 authorized users per Client ID, shared quota pool), households/testers need each profile to cleanly retain its own `client_id` across updates | MEDIUM | Directly aligns with `docs/SPOTIFY_RATE_LIMITS.md` (5-user Dev Mode cap). Persist `spotify_client_id` per profile and bind `pending_client_id` during QR flow so adding Account B never corrupts Account A. |

### Anti-Features (Commonly Requested, Often Problematic)

Features that look attractive on paper but create severe UX, performance, rate-limit, or architectural regressions on SteamOS / Decky Loader.

| Feature | Why Requested | Why Problematic | Alternative |
|---|---|---|---|
| **Word-level karaoke animation on translated (`tlyric`) lines** | "Make both lines light up together" | Translated phrases rarely align word-for-word or syllable-for-syllable with original vocals; fake linear fills look desynced and increase eye strain | Keep word-level fill strictly on the original/source line; fade the translation line smoothly at the **line level** |
| **Continuous 60 FPS clock ticker or per-word karaoke animation inside `DeckifyOverlay` (Gamescope HUD)** | "Bring full karaoke to the in-game overlay" | Frequent transparent DOM redraws in Gamescope degrade 60/90 FPS game frame pacing and compete with game GPU composition (explicitly Out of Scope in `PROJECT.md`) | Keep `DeckifyOverlay` strictly discrete `setTimeout` line-scheduled; render static active line + optional translation line beneath it |
| **Unconditional NetEase enrichment call for every track played** | "Always try to get karaoke & translations" | Doubles external network traffic, risks NetEase throttling/IP blocks, adds battery wakeups, and breaks offline/Travel Mode speed | Gate behind user setting (karaoke or translation enabled) + `.lrc` disk cache check + duration sanity check + circuit breaker; skip entirely in Travel Mode |
| **Nested inline clickable links inside a single Sidebar row `<Focusable>`** | "Put Artist, Album, and Play all on one tiny row" | SteamOS GamepadUI spatial navigation cannot reliably move D-pad focus into sub-links inside a focused card or triggers accidental play instead of context jump | Separate explicit focusable targets in a clean `flow-children="horizontal"` jump bar or dedicated Context Jump chip row inside Now Playing & Sidebar |
| **Speculative Spotify Web API prefetching on hover/focus or on Context Jump render** | "Preload artist albums and related tracks for instant navigation" | Triggers rolling-30s `429` bursts and exhausts Spotify's 24h Dev Mode quota pool (`Retry-After: 73430s` observed live in Deckify!). Also `related-artists` & `artists/{id}/top-tracks` are `403`-restricted in Dev Mode | Fetch single target entity (`GET /artists/{id}`, `/albums/{id}`, `/shows/{id}`) **on demand when clicked**, backed by cache + existing CDP fallback + `is_rate_limit_breaker_open()` check |
| **Inline HTML rendering (`dangerouslySetInnerHTML`) of podcast `html_description`** | "Keep bold formatting and links in show notes" | XSS risk inside Steam CEF (which has access to Decky RPC!) and ugly layout breaks in 10-foot UI | Strictly strip HTML tags & decode safe text entities into plain text before display and chapter parsing |
| **Aggressive chapter auto-skipping (keyword sponsor/ad blocklists)** | "Automatically skip 'Sponsor' or 'Ad Break' chapters" | Dynamic Ad Insertion (DAI) shifts timestamps, false-positives skip legitimate content ("AdTech talk"), and causes jarring audio jumps | Provide fast manual Prev/Next Chapter skip buttons + clickable chapter timeline markers |
| **Global `L2`/`R2` chapter skipping during gameplay or unfocused modal** | "Skip chapters without opening Deckify" | Intercepts game triggers (explicitly Out of Scope in `PROJECT.md`) | Scope chapter skip to open modal UI buttons/focusable rows (and optional existing safe chord system only if user explicitly opts in) |
| **Spotify Web API volume stepping for cutscene ducking** | "Lower Spotify volume in the cloud when a cutscene plays" | Causes 200ms+ cloud lag and immediate HTTP `429` rate limits (explicitly Out of Scope in `PROJECT.md`) | Keep cutscene ducking 100% local via PipeWire `VolumeFader` with cosine easing |
| **Re-forcing playback resume on game exit after cutscene auto-pause** | "Always unpause music when closing the game" | Unwanted surprise audio blasts in living rooms/TVs and overrides user intent if they exited the game to stop listening | Clear `_paused_by_cutscene` on `stop()` and `notify_manual_playback_change()`; only auto-resume when the cutscene itself releases while the same game is running |
| **Blocking boot with network `GET /me` before showing UI (instead of cached hydration)** | "Ensure 100% fresh profile before first paint" | Causes multi-second blank screens on Wi-Fi wake, burns Dev Mode quota on reloads, and fails in Travel Mode | Hydrate auth state + cached profile metadata locally for zero-flash mount; deduplicate `backfill_me_metadata` to once per session |
| **Heavy CSS `backdrop-filter: blur()` everywhere across lists and cards** | "Make it look like glassmorphism everywhere" | Expensive compositor passes inside SteamOS CEF / handheld AMD APU cause scroll stutter and frame drops over running games | Use layered translucent dark surfaces, subtle borders, and dynamic album-art gradient tints; reserve blur sparingly (e.g., static Now Playing/TV background layer) |
| **Raw `OAuth` URL rendering in QR without `isSafeQrLandingUrl` validation** | "Just encode whatever URL the backend returns" | Open-redirect / `javascript:` / non-HTTPS phishing vector on a shared living-room device | Enforce `isSafeQrLandingUrl` (HTTPS or `127.0.0.1`/`localhost` only, no credentials/control chars) inside the single shared `OAuthQrModal` |

---

## Feature Dependencies

```text
[Unified Design Tokens & Focus/vgp_oncancel Layer]
    ├──required-by──> [Cohesive Full-App UI/UX Revamp (QAM 999.1, Sidebar, Modal, TV, Overlay)]
    ├──required-by──> [Context Jump Chips (Now Playing & Sidebar)]
    ├──required-by──> [Shared OAuthQrModal Focus & ModalRoot Ergonomics]
    └──required-by──> [Podcast Chapters Prev/Next & Episode Preview UI]

[Shared Status Store (consolidating 3 get_status poll loops)]
    ├──enhances──> [Zero-Flash Auth Hydration & oauth_complete/auth_expired Sync]
    ├──enhances──> [Cohesive Full-App UI/UX Revamp (consistent state across surfaces)]
    └──enhances──> [useClockPosition Live Sync (Lyrics Karaoke & Podcast Chapters)]

[Auth Persistence Fixes (scopes_version, ProfileManager sync, per-profile client_id, clear_tokens)]
    └──required-by──> [Shared OAuthQrModal (pending_client_id + isSafeQrLandingUrl)]
                          └──enhances──> [Multi-Account Switching & Onboarding Wizard]

[Valibot Lyrics Schema & Overlay get_lyrics Seconds Fix]
    └──required-by──> [NetEase klyric Word-Level Karaoke & tlyric Translation Wiring]
                          └──required-by──> [Optional NetEase Enrichment (LRCLIB + NetEase)]
                                                └──uses──> [Existing .lrc Disk Cache + Circuit Breaker]

[Strict Timestamp Parser + html_description Strip]
    └──required-by──> [Podcast Chapters Live Sync + Durations + Prev/Next Skip]
                          └──enhances──> [Episode-List Chapter Preview Badges]

[DEFAULT_SETTINGS Validators + Live Settings Hook + Corked Filter + control_playback Fix]
    └──required-by──> [Cutscene Audio-Peak Ducking / Auto-Pause UX]
                          └──uses──> [Existing PipeWire VolumeFader + TaskSupervisor]

[Context Jump UI] ──uses──> [Existing Artist/Album/Show Views + navigationHistoryRef]
[Context Jump UI] ──respects──> [Existing Spotify Client Rate-Limit Bucket + Circuit Breaker]

[Overlay Translation Line] ──conflicts-with──> [Continuous rAF / Clock Ticker in Gamescope HUD]
[Full-App Visual Revamp]   ──conflicts-with──> [Unbounded backdrop-filter blur / non-CSS-Loader hardcoded colors]
```

### Dependency Notes

- **Shared `OAuthQrModal` requires Auth Persistence fixes (`scopes_version`, `ProfileManager` sync, per-profile `client_id`):** Otherwise users still re-login on deploy/reload or overwrite Account A's `client_id` when pairing Account B.
- **NetEase `klyric`/`tlyric` UI requires Valibot contract + `LyricsTab`/`TvSplitView`/`DeckifyOverlay` wiring first:** Parsing already exists in `lyrics_client.py` and `lyricsParsing.ts`, so wiring the contract and overlay duration-seconds fix unblocks both direct NetEase results and optional LRCLIB enrichment.
- **Optional NetEase enrichment requires `.lrc` disk cache + circuit breaker discipline:** Enriched `klyric`/`tlyric` payloads must persist inside existing `[deckify-klyric]`/`[deckify-tlyric]` `.lrc` tags so tracks are never re-fetched unnecessarily.
- **Podcast Chapters UI requires strict timestamp parsing + `html_description` stripping:** Loose parsing pollutes both the `NowPlayingTab` chapter list/markers and `PodcastsTab` episode preview badges.
- **Cutscene UX requires `DEFAULT_SETTINGS` validators + `control_playback` binding + `Corked: yes` filter + live settings hook:** Without validators, settings updates fail silently; without `Corked: yes` filtering, multi-stream games monitor paused audio streams; without `control_playback`, auto-pause never fires.
- **Full-App Visual Revamp depends on unified design tokens & systemic `vgp_oncancel`/`inert` modal fixes:** Polishing visual surfaces before locking focus/back-button contracts risks rework on every tab and modal.
- **Overlay Translation conflicts with continuous HUD ticking:** `DeckifyOverlay` must strictly preserve discrete `setTimeout` scheduling for both primary and translation lines.

---

## MVP Definition

### Launch With (`v0.9.0-beta.3`)

Every item below directly resolves a confirmed `beta.3` milestone objective or silent breakage:

- [ ] **Cohesive UI/UX Visual Revamp across all surfaces** — Unified design tokens, typography/tabular numerals, focus halos, QAM `999.1`, Sidebar, Now Playing, Library tabs, Lyrics, TV Split-View, Settings, Modals, Overlay, CSS Loader compatibility, and QAM/modal i18n completion.
- [ ] **Systemic controller UX fixes** — `vgp_oncancel` on 9 sub-modals + 4 top-level overlays, `inert={blocked}`, `SteamMenuPositionPickerModal` `<ModalRoot>`/`grid`, `LatencyCalibrationModal` focus/click fix.
- [ ] **Now Playing & Sidebar Context Jump** — Clickable Artist, Album, and Active Playlist/Show chips routing cleanly into existing detail views + `navigationHistoryRef` backstack, disabled when URI unavailable.
- [ ] **NetEase `klyric` karaoke & `tlyric` translation end-to-end** — Valibot schema wiring, smooth active-line/word karaoke highlight (source line only), clean dual/triple-line hierarchy (line-level translation fade), `DeckifyOverlay` discrete translation + `get_lyrics` seconds fix, and opt-in cached NetEase enrichment when LRCLIB lacks karaoke/translation.
- [ ] **Podcast Chapters upgrade** — Strict timestamp parser, `html_description` tag/entity stripping, live `useClockPosition` active highlight, calculated chapter durations, Prev/Next chapter skip (with 3s restart-current convention), and episode-list chapter preview badges.
- [ ] **Cutscene audio-peak ducking / auto-pause hardening** — `control_playback` wiring, manual-pause cancellation, `Corked: yes` multi-stream filtering, `asyncio.create_subprocess_exec`, live mid-game settings toggle/threshold hook, and missing `DEFAULT_SETTINGS` validators.
- [ ] **Seamless multi-account OAuth QR & zero-relogin persistence** — Shared `OAuthQrModal` (`isSafeQrLandingUrl`, `pending_client_id`, backup copy, countdown/retry), `scopes_version` persistence, `ProfileManager` sync on `purpose="login"`, per-profile `spotify_client_id`, `clear_tokens()` on logout/wipe, `oauth_complete`/`auth_expired` frontend listeners, Onboarding `accent_theme` enum fix, and zero-flash hydration.

### Add After Validation (`v1.0 RC`)

- [ ] **Hardware UAT sweep on Steam Deck handheld + docked TV** — Validate `DEF-01`..`DEF-08`, Phase 47 checklist, `LatencyCalibrationModal`, Cutscene on real Proton/Wwise games, and Decky 3.3.1 compatibility.
- [ ] **Adaptive translation font-size slider & TV distance presets** — Only add if couch-distance users report default translation sub-line scaling feels too small or large at 10 feet.
- [ ] **Richer NetEase/LRCLIB mismatch controls** — One-click "Hide translation for this track" if a user hits an edge-case mismatched enrichment after duration gating.

### Future Consideration (`v1.x+`)

- [ ] **TTML / Enhanced-LRC ruby & background-vocal (`x-bg`) rendering** — Defer until NetEase `klyric`/`tlyric` proves stable in production; TTML adds significant parser/layout complexity (as seen in AMLL).
- [ ] **Chapter artwork & external link metadata (Podcasting 2.0)** — Spotify Web API does not expose Podcasting 2.0 JSON chapter feeds for episodes; defer unless an external RSS opt-in is ever desired.
- [ ] **Duet/multi-singer left-right split lyrics layout** — Requires reliable singer-role metadata rarely present in LRCLIB/NetEase.

---

## Feature Prioritization Matrix

| Feature | User Value | Implementation Cost | Priority |
|---|---|---|---|
| Zero-relogin deploy/reload auth persistence & `scopes_version` | HIGH | MEDIUM | P1 |
| Shared `OAuthQrModal` (`isSafeQrLandingUrl`, `pending_client_id`) + zero-flash hydration | HIGH | MEDIUM | P1 |
| CutsceneDetector fixes (`control_playback`, `Corked: yes`, manual-pause, live hook, validators) | HIGH | MEDIUM | P1 |
| Systemic `vgp_oncancel` / `inert` / modal focus fixes | HIGH | MEDIUM | P1 |
| Full-app cohesive visual revamp (QAM `999.1`, Sidebar, Modal, TV, Overlay, tokens, i18n) | HIGH | HIGH | P1 |
| Now Playing & Sidebar Context Jump (Artist / Album / Playlist / Show) | HIGH | LOW | P1 |
| NetEase `klyric`/`tlyric` schema wiring, smooth highlight, dual/triple-line UX, overlay fix | HIGH | MEDIUM | P1 |
| Podcast Chapters strict parser, `html_description` strip, live sync, durations, prev/next skip | HIGH | LOW | P1 |
| Optional NetEase enrichment when LRCLIB lacks karaoke/translation (cached & gated) | MEDIUM | MEDIUM | P2 |
| Podcast episode-list chapter preview badges | MEDIUM | LOW | P2 |
| Cutscene active-state subtle HUD/QAM indicator | LOW | LOW | P2 |
| Adaptive translation font-size scaling slider | LOW | LOW | P3 |
| TTML / `x-bg` background vocal & duet split rendering | LOW | HIGH | P3 |

**Priority key:**
- P1: Must have for `v0.9.0-beta.3`
- P2: High-value, low-risk polish included in `v0.9.0-beta.3` if scoped cleanly (otherwise immediate follow-up)
- P3: Defer to `v1.x+`

---

## Competitor Feature Analysis

| Feature Area | Spotify (TV / PS5) | Apple Music (Apple TV) | Pocket Casts / Overcast / AMLL / BetterLyrics | Deckify `v0.9.0-beta.3` Approach |
|---|---|---|---|---|
| **10-Foot & Console UI** | Sidebar + grid, Control Center mini-card, relies heavily on phone Connect | Top-bar + lush dynamic cover-art backgrounds, fluid focus scale | N/A | Cohesive QAM `999.1` mini-player + full modal + 50/50 TV Split-View + dynamic WCAG-clamped accent glow + CSS Loader compatibility + Eco-Mode suspension |
| **Context Jump** | Clickable artist/album/context inside Now Playing | Go to Artist / Album via contextual action menu | N/A | Direct D-pad-focusable Artist / Album / Playlist / Show chips in **both** Now Playing & Sidebar mini-player using existing backstack |
| **Karaoke & Translation Lyrics** | Line-synced scrolling lyrics; limited karaoke/translation | **Apple Music Sing**: word/syllable sync, romanization, translation, duet split | **AMLL / BetterLyrics**: word-level karaoke fill on primary line, line-level muted translation/pronunciation beneath, strict anchor stability | NetEase `klyric` word-level fill on source line + line-level `tlyric` translation & romanization, opt-in cached LRCLIB enrichment, discrete `setTimeout` overlay translation |
| **Podcast Chapters** | Basic chapter UI only on supported Spotify shows; no description parsing | Basic Apple Podcasts chapter sheet | **Pocket Casts / Overcast / AntennaPod**: embedded/description chapters, active sync, durations, prev/next skip, chapter previews | Strict delimiter-safe description parser (`html_description` stripped), live `useClockPosition` sync, durations, 3s-smart prev/next skip, zero-extra-API episode-list badges |
| **Game Cutscene Ducking / Auto-Pause** | Manual pause via PS5 Control Center only | Manual pause only | PipeWire/WirePlumber role ducking suffers from stuck-ducking & corked-stream bugs | Dedicated `parec` RMS dBFS detector with `Corked: yes` multi-stream filter, hold/resume hysteresis, `duck` vs `pause` modes, manual-pause respect, 100% local `VolumeFader` |
| **Multi-Account QR Auth** | RFC 8628-style QR pairing; single active session, slow profile switches | Household Apple ID ecosystem | Console apps: deep-linked QR, countdown timer, synchronous local hydration for zero-flash boot | Shared `OAuthQrModal` (`isSafeQrLandingUrl`, `pending_client_id`), per-profile `client_id` isolation (fits Spotify 5-user Dev Mode cap), `scopes_version` deploy persistence, zero-flash hydration |

---

## Sources

- **Deckify Internal Codebase & Constraints (HIGH confidence):**
  - `.planning/PROJECT.md` (v0.9.0-beta.3 scope, shipped baseline, Out of Scope constraints)
  - `docs/SPOTIFY_RATE_LIMITS.md` (Nov 2024 & Feb 2026 Spotify Dev Mode limits, 5-user cap, rolling 30s & 24h quota pool, `Retry-After: 73430s` live incident)
  - `py_modules/features/cutscene.py` (current `resolve_game_sink_input_ids`, `CutsceneHysteresis`, `control_playback` mismatch, `notify_manual_playback_change`)
  - `py_modules/integrations/spotify/lyrics_client.py` & `src/features/playback/lyricsParsing.ts` (current waterfall, `.lrc` tags, `klyric`/`tlyric` parsers)
  - `src/features/playback/NowPlayingControlsLeaf.tsx` (current loose `CHAPTER_LINE_RE` & `parsePodcastChapters`)
  - `src/shared/components/Sidebar.tsx`, `src/app/qam/QamQrLoginPanel.tsx`, `src/app/tv/TvSplitView.tsx`, `src/features/settings/AccountsCard.tsx`, `src/features/onboarding/OnboardingWizardModal.tsx`
- **External Industry & Technical References (MEDIUM–HIGH confidence):**
  - Spotify / Apple Music TV & PS5 10-foot UX patterns (PlayStation Control Center dual-layer UX, Apple Music Sing, 10-foot typography & focus contrast)
  - AMLL (Apple Music Like Lyrics) & BetterLyrics dual-line karaoke/translation hierarchy & TTML concepts (`amll.dev`, `hitokara.app`, `microsoft.com`)
  - Pocket Casts, AntennaPod, and Overcast podcast chapter UX, timestamp parsing, dynamic ad insertion caveats, and skip conventions (`pocketcasts.com`, `antennapod.org`, `overcast.fm`)
  - PipeWire / `pipewire-pulse` corked sink-inputs, WirePlumber `media.role`, and stuck-ducking / suspend pitfalls (`archlinux.org`)
  - SteamOS GamepadUI / Decky Loader `@decky/ui` focus navigation, shallow QAM, and GPU-composited animation guidance
  - OAuth 2.0 Device Authorization Grant (RFC 8628) QR UX, household multi-account models, and synchronous local zero-flash hydration (`stackoverflow.blog`)

---
*Feature research for: Deckify v0.9.0-beta.3 (SteamOS / 10-foot TV / controller-first Spotify client)*
*Researched: 2026-12-29*
