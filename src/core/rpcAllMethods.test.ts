import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const calls: Array<{ method: string; args: unknown[] }> = [];
const handlers = new Map<string, (...args: unknown[]) => Promise<unknown>>();

vi.mock("@decky/api", () => ({
  callable: (name: string) => {
    return async (...args: unknown[]) => {
      calls.push({ method: name, args });
      const handler = handlers.get(name);
      if (handler) return handler(...args);
      return { ok: true };
    };
  },
}));

import {
  DEFAULT_RPC_TIMEOUT_MS,
  RpcTimeoutError,
  RpcValidationError,
  invokeValidated,
  isValidationFailureEnvelope,
  redactIssues,
} from "./rpc/base";
import { GenericOkResultSchema } from "../contracts/validators";
import { audioRpc } from "./rpc/audio";
import { ecosystemRpc } from "./rpc/ecosystem";
import { libraryRpc } from "./rpc/library";
import { playbackRpc } from "./rpc/playback";
import { settingsRpc } from "./rpc/settings";
import { rpcClient } from "./rpc/index";
import {
  createClientValidationError,
  validateSafeFilename,
  validateSafeUrl,
  validateSha256,
} from "./rpc/validators";
import * as v from "valibot";

const expectLastCall = (method: string, args: unknown[]) => {
  const last = calls[calls.length - 1];
  expect(last).toEqual({ method, args });
};

describe("core/rpc base & validators (100% branch coverage)", () => {
  beforeEach(() => {
    calls.length = 0;
    handlers.clear();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("RpcValidationError formats pathless and nested issues", () => {
    const err = new RpcValidationError("test_method", [
      { kind: "schema", type: "string", input: 1, expected: "string", received: "1", message: "bad root" } as v.BaseIssue<unknown>,
      {
        kind: "schema",
        type: "number",
        input: "x",
        expected: "number",
        received: "x",
        message: "bad nested",
        path: [{ type: "object", origin: "value", input: {}, key: "a", value: "x" }, { type: "object", origin: "value", input: {}, key: "b", value: "x" }],
      } as unknown as v.BaseIssue<unknown>,
    ]);
    expect(err.name).toBe("RpcValidationError");
    expect(err.method).toBe("test_method");
    expect(err.message).toContain("<root>: bad root");
    expect(err.message).toContain("a.b: bad nested");
  });

  it("redactIssues strips received values and handles root/nested paths", () => {
    const out = redactIssues([
      { kind: "schema", type: "string", input: "secret", expected: "string", message: "Invalid type: Expected string but received 'secret'" } as v.BaseIssue<unknown>,
      {
        kind: "schema",
        type: "number",
        input: "x",
        expected: "number",
        message: "Bad field",
        path: [{ type: "object", origin: "value", input: {}, key: "token", value: "x" }],
      } as unknown as v.BaseIssue<unknown>,
    ]);
    expect(out[0]).toEqual({ path: "<root>", kind: "schema", expected: "string", message: "Invalid type: Expected string" });
    expect(out[1]).toEqual({ path: "token", kind: "schema", expected: "number", message: "Bad field" });
  });

  it("isValidationFailureEnvelope handles all non-matching and matching shapes", () => {
    expect(isValidationFailureEnvelope(null)).toBe(false);
    expect(isValidationFailureEnvelope("str")).toBe(false);
    expect(isValidationFailureEnvelope([])).toBe(false);
    expect(isValidationFailureEnvelope({ ok: true })).toBe(false);
    expect(isValidationFailureEnvelope({ ok: false, error: null })).toBe(false);
    expect(isValidationFailureEnvelope({ ok: false, error: "str" })).toBe(false);
    expect(isValidationFailureEnvelope({ ok: false, error: { code: "other" } })).toBe(false);
    expect(isValidationFailureEnvelope(createClientValidationError("bad"))).toBe(true);
  });

  it("invokeValidated handles timeout, post-timeout resolution, and post-timeout rejection", async () => {
    vi.useFakeTimers();
    let resolveLate!: (v: unknown) => void;
    handlers.set("slow_ok", () => new Promise((res) => { resolveLate = res; }));
    const p1 = invokeValidated("slow_ok", v.object({ ok: v.boolean() }));
    const assert1 = expect(p1).rejects.toBeInstanceOf(RpcTimeoutError);
    await vi.advanceTimersByTimeAsync(DEFAULT_RPC_TIMEOUT_MS + 10);
    await assert1;
    // Settle after timeout should be ignored cleanly.
    resolveLate({ ok: true });
    await Promise.resolve();

    let rejectLate!: (e: unknown) => void;
    handlers.set("slow_err", () => new Promise((_, rej) => { rejectLate = rej; }));
    const p2 = invokeValidated("slow_err", v.object({ ok: v.boolean() }));
    const assert2 = expect(p2).rejects.toBeInstanceOf(RpcTimeoutError);
    await vi.advanceTimersByTimeAsync(DEFAULT_RPC_TIMEOUT_MS + 10);
    await assert2;
    rejectLate(new Error("late boom"));
    await Promise.resolve();
  });

  it("invokeValidated rejects transport error before timeout and validates GenericOkResult", async () => {
    handlers.set("boom", async () => { throw new Error("transport fail"); });
    await expect(invokeValidated("boom", v.object({ ok: v.boolean() }))).rejects.toThrow("transport fail");

    const okRes = await invokeValidated("generic_ok", GenericOkResultSchema, 1, "two");
    expect(okRes.ok).toBe(true);
    expectLastCall("generic_ok", [1, "two"]);
  });

  it("validators cover non-string, empty, control char, malformed, protocol, sha256, and filename edge cases", () => {
    expect(validateSafeUrl(123 as unknown as string).ok).toBe(false);
    expect(validateSafeUrl("   ").ok).toBe(false);
    expect(validateSafeUrl("https://example.com/\x00bad").ok).toBe(false);
    expect(validateSafeUrl("not a url").ok).toBe(false);
    expect(validateSafeUrl("javascript:alert(1)").ok).toBe(false);
    expect(validateSafeUrl("ftp://example.com/a", { allowedProtocols: ["ftp:"] })).toEqual({ ok: true, value: "ftp://example.com/a" });

    expect(validateSha256(123 as unknown as string).ok).toBe(false);
    expect(validateSha256("abc").ok).toBe(false);
    expect(validateSha256("A".repeat(64))).toEqual({ ok: true, value: "a".repeat(64) });

    expect(validateSafeFilename(123 as unknown as string).ok).toBe(false);
    expect(validateSafeFilename("").ok).toBe(false);
    expect(validateSafeFilename("   ").ok).toBe(false);
    expect(validateSafeFilename("a\x00b").ok).toBe(false);
    expect(validateSafeFilename("dir/file").ok).toBe(false);
    expect(validateSafeFilename("dir\\file").ok).toBe(false);
    expect(validateSafeFilename(".").ok).toBe(false);
    expect(validateSafeFilename("..").ok).toBe(false);
    expect(validateSafeFilename("a..b").ok).toBe(false);
    expect(validateSafeFilename("backup.json")).toEqual({ ok: true, value: "backup.json" });
  });
});

describe("core/rpc domain method dispatch (audio, ecosystem, playback, library, settings)", () => {
  beforeEach(() => {
    calls.length = 0;
    handlers.clear();
  });

  it("rpcClient merges all domain RPC objects", () => {
    expect(rpcClient.getDuckingState).toBe(audioRpc.getDuckingState);
    expect(rpcClient.getVoiceSearchStatus).toBe(ecosystemRpc.getVoiceSearchStatus);
    expect(rpcClient.getQueue).toBe(playbackRpc.getQueue);
    expect(rpcClient.getPlaylists).toBe(libraryRpc.getPlaylists);
    expect(rpcClient.getSettings).toBe(settingsRpc.getSettings);
  });

  it("dispatches every audioRpc method", async () => {
    handlers.set("trigger_ducking", async () => ({ ok: true, active: true }));
    handlers.set("get_ducking_state", async () => ({ active: false, level: 0.2 }));
    handlers.set("get_effective_latency_offset", async () => ({ ok: true, offset_ms: 50 }));

    await audioRpc.triggerDucking(true, "game", 0.3);
    expectLastCall("trigger_ducking", [true, "game", 0.3]);
    await audioRpc.getDuckingState();
    expectLastCall("get_ducking_state", []);
    await audioRpc.switchAudioBackend("librespot");
    expectLastCall("switch_audio_backend", ["librespot"]);
    await audioRpc.setEqBands([0, 1, 2]);
    expectLastCall("set_eq_bands", [[0, 1, 2]]);
    await audioRpc.previewEqBands([1, 0, -1]);
    expectLastCall("preview_eq_bands", [[1, 0, -1]]);
    await audioRpc.clearEqPreview();
    expectLastCall("clear_eq_preview", []);
    await audioRpc.getAudioSinks();
    expectLastCall("get_audio_sinks", []);
    await audioRpc.setAudioSink("alsa_out");
    expectLastCall("set_audio_sink", ["alsa_out"]);
    await audioRpc.getBtAudioProfiles();
    expectLastCall("get_bt_audio_profiles", []);
    await audioRpc.saveBtAudioProfile("bluez_", { latency_ms: 80 });
    expectLastCall("save_bt_audio_profile", ["bluez_", { latency_ms: 80 }]);
    await audioRpc.deleteBtAudioProfile("bluez_");
    expectLastCall("delete_bt_audio_profile", ["bluez_"]);
    await audioRpc.saveCurrentBtDeviceProfile("bluez_sink");
    expectLastCall("save_current_bt_device_profile", ["bluez_sink", ""]);
    await audioRpc.saveCurrentBtDeviceProfile("bluez_sink", "Headphones");
    expectLastCall("save_current_bt_device_profile", ["bluez_sink", "Headphones"]);
    await audioRpc.setEqPreamp("auto", -2);
    expectLastCall("set_eq_preamp", ["auto", -2]);
    await audioRpc.setOverlayMuted(true);
    expectLastCall("set_overlay_muted", [true]);
    await audioRpc.setSinkLatencyOffset("sink1", 120);
    expectLastCall("set_sink_latency_offset", ["sink1", 120]);
    await audioRpc.getEffectiveLatencyOffset();
    expectLastCall("get_effective_latency_offset", [null]);
    await audioRpc.getEffectiveLatencyOffset("sink1");
    expectLastCall("get_effective_latency_offset", ["sink1"]);
  });

  it("dispatches every ecosystemRpc method and rejects invalid voice model IDs fail-closed", async () => {
    handlers.set("get_voice_search_status", async () => ({ ok: true, available: true, enabled: true, state: "idle" }));
    handlers.set("get_track_canvas", async () => ({ ok: true, canvas_url: "https://cdn.example/c.mp4" }));
    handlers.set("get_pocket_mode_status", async () => ({ ok: true, active: false }));
    handlers.set("save_ha_secrets", async () => ({ ok: true }));
    handlers.set("clear_ha_secrets", async () => ({ ok: true }));
    handlers.set("get_ha_status", async () => ({ ok: true }));
    handlers.set("run_safe_mode_diagnostics", async () => ({ ok: true, healthy: true }));
    handlers.set("get_safe_mode_status", async () => ({ ok: true, safe_mode_active: false }));

    await ecosystemRpc.getVoiceSearchStatus();
    expectLastCall("get_voice_search_status", []);
    await ecosystemRpc.listVoiceSources();
    expectLastCall("list_voice_sources", []);
    await ecosystemRpc.startVoiceSearch();
    expectLastCall("start_voice_search", ["ui"]);
    await ecosystemRpc.startVoiceSearch("chord");
    expectLastCall("start_voice_search", ["chord"]);
    await ecosystemRpc.stopVoiceSearch();
    expectLastCall("stop_voice_search", []);

    const badDl = await ecosystemRpc.downloadVoiceModel("../escape");
    expect(isValidationFailureEnvelope(badDl)).toBe(true);
    await ecosystemRpc.downloadVoiceModel("ggml-tiny.bin");
    expectLastCall("download_voice_model", ["ggml-tiny.bin"]);

    const badDel = await ecosystemRpc.deleteVoiceModel("a/b");
    expect(isValidationFailureEnvelope(badDel)).toBe(true);
    await ecosystemRpc.deleteVoiceModel("ggml-tiny.bin");
    expectLastCall("delete_voice_model", ["ggml-tiny.bin"]);

    await ecosystemRpc.installVoiceBinary();
    expectLastCall("install_voice_binary", []);
    await ecosystemRpc.getTrackCanvas("spotify:track:1");
    expectLastCall("get_track_canvas", ["spotify:track:1"]);
    await ecosystemRpc.enterPocketMode();
    expectLastCall("enter_pocket_mode", [false]);
    await ecosystemRpc.enterPocketMode(true);
    expectLastCall("enter_pocket_mode", [true]);
    await ecosystemRpc.exitPocketMode();
    expectLastCall("exit_pocket_mode", []);
    await ecosystemRpc.getPocketModeStatus();
    expectLastCall("get_pocket_mode_status", []);
    await ecosystemRpc.sendWolPacket("AA:BB:CC:DD:EE:FF");
    expectLastCall("send_wol_packet", ["AA:BB:CC:DD:EE:FF", "255.255.255.255", 9]);
    await ecosystemRpc.checkWolHostStatus("192.168.1.2");
    expectLastCall("check_wol_host_status", ["192.168.1.2", 22]);
    await ecosystemRpc.saveHaSecrets();
    expectLastCall("save_ha_secrets", [null, null, null]);
    await ecosystemRpc.saveHaSecrets("tok", "user", "pass");
    expectLastCall("save_ha_secrets", ["tok", "user", "pass"]);
    await ecosystemRpc.clearHaSecrets();
    expectLastCall("clear_ha_secrets", []);
    await ecosystemRpc.getHaStatus();
    expectLastCall("get_ha_status", []);
    await ecosystemRpc.testHaEmit();
    expectLastCall("test_ha_emit", []);
    await ecosystemRpc.getSpotifyFlatpakStatus();
    expectLastCall("get_spotify_flatpak_status", [false]);
    await ecosystemRpc.startSpotifyFlatpakInstall();
    expectLastCall("start_spotify_flatpak_install", []);
    await ecosystemRpc.cancelSpotifyFlatpakInstall();
    expectLastCall("cancel_spotify_flatpak_install", []);
    await ecosystemRpc.runSafeModeDiagnostics();
    expectLastCall("run_safe_mode_diagnostics", []);
    await ecosystemRpc.activateSafeMode(["lyrics"]);
    expectLastCall("activate_safe_mode", [["lyrics"], false]);
    await ecosystemRpc.restoreSafeModeSnapshot();
    expectLastCall("restore_safe_mode_snapshot", []);
    await ecosystemRpc.getSafeModeStatus();
    expectLastCall("get_safe_mode_status", []);
  });

  it("dispatches every playbackRpc method including optional arg branches", async () => {
    handlers.set("get_status", async () => ({
      state: "idle",
      seq: 1,
      device_scope: "local",
      authenticated: true,
      librespot_running: false,
      play_state: "stopped",
      track: null,
      position_ms: 0,
      is_playing: false,
      volume: 50,
    }));
    handlers.set("start_librespot", async () => ({ ok: true }));
    handlers.set("seek_playback", async () => ({ ok: true, position_ms: 1000 }));
    handlers.set("set_shuffle", async () => ({ ok: true, shuffle_state: true }));
    handlers.set("set_repeat", async () => ({ ok: true, repeat_state: "off" }));
    handlers.set("get_devices", async () => ({ ok: true, devices: [] }));
    handlers.set("get_queue", async () => ({ ok: true, queue: [] }));
    handlers.set("set_playback_speed", async () => ({ ok: true, playback_speed: 1.5 }));
    handlers.set("start_spotify_jam", async () => ({ ok: true }));
    handlers.set("get_jam_status", async () => ({ ok: true }));
    handlers.set("get_tv_context", async () => ({ ok: true }));
    handlers.set("get_mpris_status", async () => ({ ok: true }));

    await playbackRpc.getStatus();
    await playbackRpc.startLibrespot();
    await playbackRpc.stopLibrespot();
    await playbackRpc.startSpotifyClient();
    await playbackRpc.stopSpotifyClient();
    await playbackRpc.controlPlayback("play", "dev1");
    await playbackRpc.setVolume(60);
    await playbackRpc.seekPlayback(1000, "dev1");
    await playbackRpc.setShuffle(true, "dev1");
    await playbackRpc.setRepeat("off", "dev1");
    await playbackRpc.getDevices();
    await playbackRpc.transferPlayback("dev1");
    await playbackRpc.pullPlaybackToDeck();
    await playbackRpc.setDeviceVolume("dev1", 70);
    await playbackRpc.quickPlayPinned("spotify:playlist:1", "playlist");
    await playbackRpc.getQueue();
    await playbackRpc.addToQueue("spotify:track:1", "dev1");
    await playbackRpc.reorderQueueTrack(0, 1);
    expectLastCall("reorder_queue_track", [0, 1, "", undefined]);
    await playbackRpc.removeQueueTrack(0, "spotify:track:1", "uid1", []);
    await playbackRpc.clearQueue();
    await playbackRpc.playTracks("spotify:playlist:1", null, null, 0);
    expectLastCall("play_tracks", ["spotify:playlist:1", null, null, 0]);
    await playbackRpc.playTracks(null, null, ["spotify:track:1"], 0, 5000);
    expectLastCall("play_tracks", [null, null, ["spotify:track:1"], 0, 5000]);
    await playbackRpc.startRadio("track", "t1");
    await playbackRpc.playAiDj();
    expectLastCall("play_ai_dj", []);
    await playbackRpc.playAiDj("spotify:playlist:dj");
    expectLastCall("play_ai_dj", ["spotify:playlist:dj"]);
    await playbackRpc.restoreBookmark();
    await playbackRpc.dismissBookmark();
    await playbackRpc.setPlaybackSpeed(1.5);
    await playbackRpc.startSpotifyJam();
    await playbackRpc.getJamStatus();
    await playbackRpc.endSpotifyJam();
    await playbackRpc.setTvModeActive(true);
    await playbackRpc.getTvContext();
    await playbackRpc.getMprisStatus();
    await playbackRpc.setSleepTimer(15);
    expectLastCall("set_sleep_timer", [15, false, false]);
  });

  it("dispatches every libraryRpc method including optional arg branches", async () => {
    handlers.set("toggle_like_track", async () => ({ ok: true, is_liked: true }));
    handlers.set("get_lyrics", async () => ({ ok: true }));
    handlers.set("get_track_lyrics_offset", async () => ({ ok: true, offset_ms: 0 }));
    handlers.set("get_offline_outbox_state", async () => ({ ok: true }));
    handlers.set("get_local_library", async () => ({ ok: true }));

    await libraryRpc.toggleLikeTrack("t1", true);
    await libraryRpc.toggleLike("t1", false);
    await libraryRpc.getLyrics("Track", "Artist", 180000);
    await libraryRpc.getTrackLyricsOffset("t1");
    await libraryRpc.setTrackLyricsOffset("t1", 250);
    await libraryRpc.clearLyricsCache();
    await libraryRpc.getArtistAllTracks("a1", 0, 10);
    await libraryRpc.getArtistInfo("a1");
    await libraryRpc.addTrackToPlaylist("p1", "spotify:track:1");
    await libraryRpc.removeTrackFromPlaylist("p1", "spotify:track:1", 0, "uid");
    await libraryRpc.createPlaylist("Mix", false, "desc");
    await libraryRpc.updatePlaylistDetails("p1", "New", "Desc");
    await libraryRpc.deletePlaylist("p1");
    await libraryRpc.reorderPlaylistTracks("p1", 0, 2);
    await libraryRpc.managePlaylistFolder("create", "f1", "Folder", "p1");
    await libraryRpc.getPlaylistFolders();
    await libraryRpc.getPlaylists(0);
    await libraryRpc.getPlaylistTracks("p1", 0, false);
    expectLastCall("get_playlist_tracks", ["p1", 0, false]);
    await libraryRpc.getPlaylistTracks("p1", 0, false, 50);
    expectLastCall("get_playlist_tracks", ["p1", 0, false, 50]);
    await libraryRpc.setNativeMix("p1", true, false);
    await libraryRpc.getSavedAlbums(0);
    await libraryRpc.getAlbumTracks("alb1", 0);
    await libraryRpc.getFollowedArtists();
    await libraryRpc.getArtistTopTracks("a1");
    await libraryRpc.getArtistAlbums("a1", 0);
    await libraryRpc.getLikedTracks(0, false);
    await libraryRpc.getRecentlyPlayed(20);
    await libraryRpc.getSavedEpisodes(0);
    await libraryRpc.getSavedShows(0);
    await libraryRpc.getShowEpisodes("s1", 0);
    await libraryRpc.getOfflineDownloadsList();
    await libraryRpc.toggleOfflineDownload("spotify:playlist:1", true);
    expectLastCall("toggle_offline_download", ["spotify:playlist:1", true]);
    await libraryRpc.toggleOfflineDownload("spotify:playlist:1", true, { name: "Mix" });
    expectLastCall("toggle_offline_download", ["spotify:playlist:1", true, { name: "Mix" }]);
    await libraryRpc.removeAllOfflineDownloads();
    await libraryRpc.setOfflineStoragePath("/tmp/offline");
    await libraryRpc.replayOfflineMutations();
    await libraryRpc.clearOfflineOutbox();
    expectLastCall("clear_offline_outbox", []);
    await libraryRpc.clearOfflineOutbox("failed");
    expectLastCall("clear_offline_outbox", ["failed"]);
    await libraryRpc.dismissFailedOutboxItems();
    await libraryRpc.getOfflineOutboxState();
    await libraryRpc.getDiscoveryFeed("short_term");
    expectLastCall("get_discovery_feed", ["short_term"]);
    await libraryRpc.getDiscoveryFeed("short_term", true);
    expectLastCall("get_discovery_feed", ["short_term", true]);
    await libraryRpc.getTrackRecommendations("t1");
    expectLastCall("get_track_recommendations", ["t1", 25]);
    await libraryRpc.searchSpotify("rock", "track", 10);
    expectLastCall("search_spotify", ["rock", "track", 10]);
    await libraryRpc.searchSpotify("rock", "track", 10, 20);
    expectLastCall("search_spotify", ["rock", "track", 10, 20]);
    await libraryRpc.getSearchBrowseCategories();
    await libraryRpc.getBrowseCategoryPlaylists("cat1");
    expectLastCall("get_browse_category_playlists", ["cat1"]);
    await libraryRpc.getBrowseCategoryPlaylists("cat1", "Rock");
    expectLastCall("get_browse_category_playlists", ["cat1", "Rock"]);
    await libraryRpc.scanLocalMusic();
    await libraryRpc.getLocalLibrary();
    await libraryRpc.playLocalTrack("/music/a.flac");
    expectLastCall("play_local_track", ["/music/a.flac", null]);
    await libraryRpc.playLocalTrack("/music/a.flac", ["/music/b.flac"]);
    expectLastCall("play_local_track", ["/music/a.flac", ["/music/b.flac"]]);
    await libraryRpc.controlLocalPlayback("seek", 1000);
    await libraryRpc.controlLocalPlayback("pause");
    expectLastCall("control_local_playback", ["pause", null]);
    await libraryRpc.queueLocalTrackNext("/music/a.flac");
    await libraryRpc.refreshLocalTrackMetadata("/music/a.flac");
    await libraryRpc.addLocalMusicFolder("/music");
    await libraryRpc.removeLocalMusicFolder("/music");
    await libraryRpc.scanPlaylistIssues("p1");
    await libraryRpc.cleanPlaylistTracks("p1", []);
    await libraryRpc.undoPlaylistClean("u1");
    await libraryRpc.getAudioFeatures(["t1"]);
    await libraryRpc.smartShufflePlaylist("p1");
    await libraryRpc.getNewDrops();
    await libraryRpc.refreshNewDrops();
  });

  it("dispatches every settingsRpc method including client-side validation branches", async () => {
    handlers.set("start_oauth", async () => ({ ok: true }));
    handlers.set("get_auth_status", async () => ({
      authenticated: true,
      has_credentials: true,
      needs_reauth: false,
    }));
    handlers.set("get_pending_client_id", async () => ({ ok: true }));
    handlers.set("confirm_pending_client_id", async () => ({ ok: true }));
    handlers.set("reject_pending_client_id", async () => ({ ok: true }));
    handlers.set("get_spotify_client_auth_status", async () => ({ ok: true }));
    handlers.set("get_settings", async () => ({ theme: "dark" }));
    handlers.set("get_locale", async () => ({ ok: true }));
    handlers.set("set_setting", async () => ({ ok: true }));
    handlers.set("set_travel_mode", async () => ({ ok: true }));
    handlers.set("get_feature_statuses", async () => []);
    handlers.set("get_image", async () => "data:image/png;base64,AA==");
    handlers.set("get_steamos_mode", async () => ({ ok: true, mode: "gamepadui" }));
    handlers.set("get_resilience_status", async () => ({ ok: true }));
    handlers.set("get_installed_games", async () => []);
    handlers.set("get_game_soundtrack_profiles", async () => ({}));
    handlers.set("get_profiles", async () => ({ ok: true }));
    handlers.set("get_steam_users", async () => ({ ok: true }));

    await settingsRpc.startOAuth();
    expectLastCall("start_oauth", ["local"]);
    await settingsRpc.startOAuth("qr", "add_account");
    expectLastCall("start_oauth", ["qr", "add_account"]);
    await settingsRpc.getAuthStatus();
    await settingsRpc.logoutSpotify();
    await settingsRpc.getPendingClientId();
    await settingsRpc.confirmPendingClientId();
    await settingsRpc.rejectPendingClientId();
    await settingsRpc.getSpotifyClientAuthStatus();
    await settingsRpc.getSettings();
    await settingsRpc.getLocale("en");
    await settingsRpc.setSetting("volume", 50);
    await settingsRpc.setTravelMode(true);
    await settingsRpc.getFeatureStatuses();
    await settingsRpc.setFeatureEnabled("lyrics", true);

    const badImg = await settingsRpc.getImage("javascript:alert(1)");
    expect(isValidationFailureEnvelope(badImg)).toBe(true);
    await settingsRpc.getImage("https://i.scdn.co/image/abc");
    expectLastCall("get_image", ["https://i.scdn.co/image/abc"]);

    await settingsRpc.getSteamosMode();
    await settingsRpc.getResilienceStatus();
    await settingsRpc.handleAppLifetimeEvent(123, true);
    await settingsRpc.bindCurrentMusicToGame(123);

    await settingsRpc.createProfileBackup();
    expectLastCall("create_profile_backup", []);
    await settingsRpc.createProfileBackup("backups");
    expectLastCall("create_profile_backup", ["backups"]);
    await settingsRpc.createProfileBackup(undefined, "layout");
    expectLastCall("create_profile_backup", ["backups", "layout"]);
    await settingsRpc.createProfileBackup(undefined, undefined, { a: 1 });
    expectLastCall("create_profile_backup", ["backups", "full", { a: 1 }]);
    await settingsRpc.createProfileBackup("downloads", "layout", { a: 1 });
    expectLastCall("create_profile_backup", ["downloads", "layout", { a: 1 }]);

    await settingsRpc.listProfileBackups();
    expectLastCall("list_profile_backups", []);
    await settingsRpc.listProfileBackups("downloads");
    expectLastCall("list_profile_backups", ["downloads"]);

    expect(isValidationFailureEnvelope(await settingsRpc.previewProfileBackup("../bad"))).toBe(true);
    await settingsRpc.previewProfileBackup("ok.json");
    expectLastCall("preview_profile_backup", ["ok.json"]);
    await settingsRpc.previewProfileBackup("ok.json", "backups");
    expectLastCall("preview_profile_backup", ["ok.json", "backups"]);

    expect(isValidationFailureEnvelope(await settingsRpc.restoreProfileBackup("../bad", "merge"))).toBe(true);
    await settingsRpc.restoreProfileBackup("ok.json", "merge");
    expectLastCall("restore_profile_backup", ["ok.json", "merge", undefined, false]);

    expect(isValidationFailureEnvelope(await settingsRpc.deleteProfileBackup("a/b"))).toBe(true);
    await settingsRpc.deleteProfileBackup("ok.json");
    expectLastCall("delete_profile_backup", ["ok.json"]);
    await settingsRpc.deleteProfileBackup("ok.json", "backups");
    expectLastCall("delete_profile_backup", ["ok.json", "backups"]);

    await settingsRpc.factoryReset(true);
    await settingsRpc.exportDiagnosticsZip();
    await settingsRpc.getDeprecationWarnings();
    await settingsRpc.getCacheUsage();
    await settingsRpc.clearAllCache();
    await settingsRpc.getStorageUsage();
    await settingsRpc.clearImageCache();
    await settingsRpc.clearSpotifyCache();
    await settingsRpc.getDeckyHealth();
    await settingsRpc.resetListeningStats();
    await settingsRpc.getInstalledGames(true);
    await settingsRpc.getGameSoundtrackProfiles();
    await settingsRpc.saveGameSoundtrackProfile(123, { playlist_uri: "spotify:playlist:1" } as any);
    await settingsRpc.deleteGameSoundtrackProfile(123);
    await settingsRpc.getListeningStats("week");
    await settingsRpc.getProfiles();
    await settingsRpc.switchProfile("p1");
    await settingsRpc.removeProfile("p1");
    await settingsRpc.renameProfile("p1", "Deck");
    await settingsRpc.getSteamUsers();
    await settingsRpc.linkProfileToSteamUser("p1");
    expectLastCall("link_profile_to_steam_user", ["p1", null]);
    await settingsRpc.linkProfileToSteamUser("p1", "76561198000000000");
    expectLastCall("link_profile_to_steam_user", ["p1", "76561198000000000"]);
    await settingsRpc.notifyActiveSteamUser("76561198000000000");
  });
});
