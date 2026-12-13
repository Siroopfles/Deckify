# Phase 40 Coverage Matrix — Local Music Library & Multi-Account Switcher

Generated to satisfy the `api-coverage.verify-pre` gate for Phase 40 (`40-local-music-library-multi-account-switcher`).

| Capability | Decision | Reason |
| --- | --- | --- |
| Spotify GET /v1/me (add_account OAuth) | INTEGRATE | Resolves user ID, display name, and avatar before atomic ProfileManager.upsert_profile(). Covered by test_multi_account_oauth.py. |
| Spotify Like / Save track for local files | OPT-OUT | Local files lack Spotify track IDs; toggle_like_track() rejects them and UI shows toast without calling Spotify API. |
| Steam loginusers.vdf read-only parser (D-28) | INTEGRATE | Powers 1:1 Steam user linking via discover_steam_users() with O_NOFOLLOW and 8 MB cap. Covered by test_profiles.py. |
| Decky RPC: scan_local_music & get_local_library | INTEGRATE | Scans configured folders and returns indexed local tracks/albums/artists/folders. Covered by test_plugin_api.py. |
| Decky RPC: play_local_track & control_local_playback | INTEGRATE | Drives LocalPlayerManager playback with mutual auto-pause and PipeWire isolation. Covered by test_local_player.py. |
| Decky RPC: queue_local_track_next & refresh_local_track_metadata | INTEGRATE | Manages local queue next-up and re-parses ID3/FLAC metadata on demand. Covered by rpcClient.test.ts. |
| Decky RPC: add/remove_local_music_folder | INTEGRATE | Persists sanitized extra music dirs in SettingsV2 local_music_dirs. Covered by test_plugin_api.py. |
| Decky RPC: get_profiles & switch_profile | INTEGRATE | Lists metadata-only profiles (secrets stripped) and switches active profile under asyncio.Lock. Covered by test_plugin_api.py. |
| Decky RPC: remove_profile & rename_profile | INTEGRATE | Removes profile dir with promotion or renames nickname (max 64 chars). Covered by test_profiles.py. |
| Decky RPC: get_steam_users & link_profile_to_steam_user | INTEGRATE | Lists Steam users and enforces 1:1 SteamID64 linking with move semantics. Covered by test_profiles.py. |
| Decky RPC: notify_active_steam_user & start_oauth | INTEGRATE | Auto-switches linked profile on QAM mount and supports purpose="add_account". Covered by test_multi_account_oauth.py. |
| Image proxy local-cover://<sha256> route | INTEGRATE | Serves cached local covers as Base64 data URIs for Steam CEF CSP safety. Covered by test_local_scanner.py. |
| SettingsV2 local_music_dirs & profiles_breakdown | INTEGRATE | Exposes folder settings and conditional 2+ profile storage breakdown in StorageDashboardCard.tsx. |
