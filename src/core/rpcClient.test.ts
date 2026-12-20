import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mockCallableHandlers = new Map<string, (...args: unknown[]) => Promise<unknown>>();

vi.mock("react", () => ({
  useEffect: vi.fn(),
  useState: vi.fn(),
  useRef: vi.fn(() => ({ current: null })),
  useCallback: vi.fn((fn: unknown) => fn),
  default: {},
}));

vi.mock("react/jsx-dev-runtime", () => ({
  jsxDEV: vi.fn(),
  Fragment: Symbol("Fragment"),
}));

vi.mock("react/jsx-runtime", () => ({
  jsx: vi.fn(),
  jsxs: vi.fn(),
  Fragment: Symbol("Fragment"),
}));

vi.mock("@decky/ui", () => ({
  showModal: vi.fn(),
}));

vi.mock("../app/modal/DeckifyExpandedModal", () => ({
  DeckifyExpandedModal: vi.fn(),
}));

vi.mock("@decky/api", () => ({
  callable: (name: string) => {
    return async (...args: unknown[]) => {
      const handler = mockCallableHandlers.get(name);
      if (!handler) {
        throw new Error(`No mock handler registered for ${name}`);
      }
      return handler(...args);
    };
  },
  addEventListener: vi.fn(),
  removeEventListener: vi.fn(),
  toaster: { toast: vi.fn() },
}));

import {
  RpcValidationError,
  invokeValidatedWithSignal,
  isStrictValidationEnv,
  rpcClient,
  setStrictValidationOverride,
} from "./rpcClient";
import {
  AlbumItemSchema,
  ArtistItemSchema,
  DuckingStateSchema,
  EpisodeItemSchema,
  FeatureStatusSchema,
  GenericOkResultSchema,
  PlaybackStateSchema,
  PlaylistItemSchema,
  PodcastShowSchema,
  QueueItemSchema,
  SpotifyDeviceSchema,
  StatusResponseSchema,
  TrackMetaSchema,
} from "../contracts/validators";
import {
  backendControlPlayback,
  backendGetStatus,
  backendStart,
} from "./pluginRuntime";
import * as v from "valibot";
import { DEFAULT_RPC_TIMEOUT_MS } from "./rpc/base";
import { withAbortSignal } from "./coalesce";
import {
  validateSafeFilename,
  validateSafeUrl,
  validateSha256,
} from "./rpc/validators";

const VALID_STATUS = {
  state: "playing",
  seq: 42,
  device_scope: "local",
  authenticated: true,
  librespot_running: true,
  play_state: "playing",
  track: {
    name: "Test Track",
    artist: "Test Artist",
    album: "Test Album",
    duration_ms: 180000,
    extra_spotify_field: "allowed_passthrough",
  },
  position_ms: 12000,
  is_playing: true,
  volume: 75,
};

describe("rpcClient contract validation", () => {
  beforeEach(() => {
    mockCallableHandlers.clear();
    setStrictValidationOverride(null);
  });

  afterEach(() => {
    setStrictValidationOverride(null);
    vi.restoreAllMocks();
  });

  it("defaults to strict validation in Vitest", () => {
    expect(isStrictValidationEnv()).toBe(true);
  });

  it("accepts valid StatusResponse and preserves passthrough fields on TrackMeta", async () => {
    mockCallableHandlers.set("get_status", async () => VALID_STATUS);
    const res = await rpcClient.getStatus();
    expect(res.seq).toBe(42);
    expect(res.state).toBe("playing");
    expect((res.track as unknown as Record<string, unknown>)?.extra_spotify_field).toBe("allowed_passthrough");
  });

  it("returns fail-closed validation_error envelope in strict mode when seq is missing or state is invalid (D-10)", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    mockCallableHandlers.set("get_status", async () => ({
      ...VALID_STATUS,
      seq: undefined,
      state: "bogus_state",
      access_token: "SECRET-STRICT-TOKEN",
    }));

    const res = await rpcClient.getStatus();
    expect(res).toMatchObject({
      ok: false,
      error: {
        code: "validation_error",
        retryable: false,
      },
    });
    expect(String((res as unknown as { error: { message: string } }).error.message)).toContain(
      'RPC validation failed for "get_status"',
    );
    expect(warnSpy).toHaveBeenCalledTimes(1);
    const logged = JSON.stringify(warnSpy.mock.calls[0]);
    expect(logged).not.toContain("SECRET-STRICT-TOKEN");
    expect(logged).not.toContain("bogus_state");
  });

  it("logs redacted console.warn and fails closed (never returns raw payload) in production mode (D-10)", async () => {
    setStrictValidationOverride(false);
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const invalidPayload = {
      ...VALID_STATUS,
      seq: undefined,
      state: "bogus_state",
    };
    mockCallableHandlers.set("get_status", async () => invalidPayload);

    const res = await rpcClient.getStatus();
    expect(res).not.toEqual(invalidPayload);
    expect(res).toMatchObject({
      ok: false,
      error: {
        code: "validation_error",
        retryable: false,
      },
    });
    expect(warnSpy).toHaveBeenCalledTimes(1);
  });

  it("enforces looseObject on TrackMetaSchema and strict object on StatusResponseSchema", () => {
    const loose = v.safeParse(TrackMetaSchema, {
      name: "Song",
      artist: "Artist",
      album: "Album",
      duration_ms: 1000,
      upstream_extra: 123,
    });
    expect(loose.success).toBe(true);

    const strictExtra = v.safeParse(StatusResponseSchema, {
      ...VALID_STATUS,
      unexpected_internal_field: true,
    });
    expect(strictExtra.success).toBe(false);
  });

  it("allows extra upstream fields on external catalog/device schemas (v.looseObject)", () => {
    const cases: Array<[v.BaseSchema<unknown, unknown, v.BaseIssue<unknown>>, Record<string, unknown>]> = [
      [PlaylistItemSchema, { id: "p1", name: "Mix", uri: "spotify:playlist:1", snapshot_id: "snap" }],
      [AlbumItemSchema, { id: "a1", name: "LP", artist: "Art", uri: "spotify:album:1", release_year: 2026 }],
      [ArtistItemSchema, { id: "ar1", name: "Band", popularity: 88 }],
      [EpisodeItemSchema, { id: "e1", name: "Ep 1", show_name: "Pod", uri: "spotify:episode:1", explicit: false }],
      [PodcastShowSchema, { id: "s1", name: "Pod", uri: "spotify:show:1", languages: ["en"] }],
      [QueueItemSchema, { name: "Q1", artist: "Art", album: "Alb", duration_ms: 123000, context: "radio" }],
      [SpotifyDeviceSchema, { id: "d1", name: "Deck", type: "Computer", is_active: true, firmware: "1.2" }],
    ];

    for (const [schema, payload] of cases) {
      const res = v.safeParse(schema, payload);
      expect(res.success).toBe(true);
      if (res.success) {
        expect(res.output).toMatchObject(payload);
      }
    }
  });

  it("rejects missing required fields on strict internal schemas", () => {
    expect(v.safeParse(FeatureStatusSchema, { feature_id: "eco", label: "Eco" }).success).toBe(false);
    expect(v.safeParse(DuckingStateSchema, { is_ducked: true }).success).toBe(false);
    expect(v.safeParse(PlaybackStateSchema, { state: "playing", seq: 1 }).success).toBe(false);
    expect(v.safeParse(StatusResponseSchema, { authenticated: true }).success).toBe(false);
  });

  it("exposes pluginRuntime backend* exports delegating to rpcClient", async () => {
    expect(backendGetStatus).toBe(rpcClient.getStatus);
    expect(backendControlPlayback).toBe(rpcClient.controlPlayback);
    expect(backendStart).toBe(rpcClient.startLibrespot);

    mockCallableHandlers.set("control_playback", async (action, backend) => ({
      ok: action === "play" && backend === "librespot",
    }));
    const res = await backendControlPlayback("play", "librespot");
    expect(res.ok).toBe(true);
  });

  it("GenericOkResultSchema accepts { ok: true } and passthrough extra fields", () => {
    const parsed = v.safeParse(GenericOkResultSchema, {
      ok: true,
      count: 10,
      extra_nested: { foo: "bar" },
    });
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.output).toMatchObject({
        ok: true,
        count: 10,
        extra_nested: { foo: "bar" },
      });
    }
  });

  it("rpcClient.getFeatureStatuses validates both FeatureStatus[] and { ok?: boolean; features?: FeatureStatus[] }", async () => {
    const sampleFeature = {
      feature_id: "eco",
      label: "Handheld Battery Eco-Mode",
      enabled: true,
      running: false,
    };

    mockCallableHandlers.set("get_feature_statuses", async () => [sampleFeature]);
    const arrayRes = await rpcClient.getFeatureStatuses();
    expect(arrayRes).toEqual([sampleFeature]);

    mockCallableHandlers.set("get_feature_statuses", async () => ({
      ok: true,
      features: [sampleFeature],
    }));
    const objRes = await rpcClient.getFeatureStatuses();
    expect(objRes).toEqual({ ok: true, features: [sampleFeature] });
  });

  it("rpcClient.getImage and rpcClient.toggleLike route through invokeValidated with get_image and toggle_like_track", async () => {
    mockCallableHandlers.set("get_image", async (url) => ({
      ok: true,
      data_url: `data:image/png;base64,${String(url)}`,
    }));
    const imgRes = await rpcClient.getImage("https://i.scdn.co/image/test");
    expect(imgRes).toEqual({
      ok: true,
      data_url: "data:image/png;base64,https://i.scdn.co/image/test",
    });

    mockCallableHandlers.set("toggle_like_track", async (trackId, like) => ({
      ok: true,
      is_liked: like === null ? true : Boolean(like),
      track_id: trackId,
    }));
    const likeRes = await rpcClient.toggleLike("track-123", null);
    expect(likeRes.ok).toBe(true);
    expect(likeRes.is_liked).toBe(true);
  });

  it("rpcClient.setNativeMix routes through invokeValidated with set_native_playlist_mix", async () => {
    const calls: unknown[][] = [];
    mockCallableHandlers.set("set_native_playlist_mix", async (...args) => {
      calls.push(args);
      return { ok: true };
    });

    const res = await rpcClient.setNativeMix("playlist-1", true, true);
    expect(res).toEqual({ ok: true });
    expect(calls).toEqual([["playlist-1", true, true]]);
  });

  it("rpcClient.clearOfflineOutbox forwards status filter when provided and omits args otherwise", async () => {
    const calls: unknown[][] = [];
    mockCallableHandlers.set("clear_offline_outbox", async (...args) => {
      calls.push(args);
      return { ok: true, cleared: args[0] === "failed" ? 2 : 5 };
    });

    const filtered = await rpcClient.clearOfflineOutbox("failed");
    expect(filtered).toEqual({ ok: true, cleared: 2 });

    const all = await rpcClient.clearOfflineOutbox();
    expect(all).toEqual({ ok: true, cleared: 5 });

    expect(calls).toEqual([["failed"], []]);
  });

  it("invokeValidatedWithSignal forwards args and respects AbortSignal", async () => {
    mockCallableHandlers.set("stop_librespot", async () => ({ ok: true }));
    const controller = new AbortController();
    const res = await invokeValidatedWithSignal(
      "stop_librespot",
      GenericOkResultSchema,
      controller.signal,
    );
    expect(res).toEqual({ ok: true });
  });

  it("dispatches all validated RPC wrappers with expected method names and payloads", async () => {
    const validatedCases: Array<{
      wire: string;
      call: () => Promise<unknown>;
      args: unknown[];
      response: unknown;
    }> = [
      { wire: "start_librespot", call: () => rpcClient.startLibrespot(), args: [], response: { ok: true } },
      { wire: "stop_librespot", call: () => rpcClient.stopLibrespot(), args: [], response: { ok: true } },
      { wire: "start_oauth", call: () => rpcClient.startOAuth(), args: ["local"], response: { ok: true, landing_url: "https://example.com" } },
      { wire: "get_auth_status", call: () => rpcClient.getAuthStatus(), args: [], response: { authenticated: true, needs_reauth: false } },
      { wire: "set_volume", call: () => rpcClient.setVolume(65), args: [65], response: { ok: true } },
      { wire: "seek_playback", call: () => rpcClient.seekPlayback(1500, "librespot"), args: [1500, "librespot"], response: { ok: true } },
      { wire: "set_shuffle", call: () => rpcClient.setShuffle(true, "librespot"), args: [true, "librespot"], response: { ok: true } },
      { wire: "set_repeat", call: () => rpcClient.setRepeat("track", "librespot"), args: ["track", "librespot"], response: { ok: true } },
      { wire: "toggle_like_track", call: () => rpcClient.toggleLikeTrack("t1", true), args: ["t1", true], response: { ok: true, is_liked: true } },
      { wire: "get_devices", call: () => rpcClient.getDevices(), args: [], response: { ok: true, devices: [] } },
      { wire: "transfer_playback", call: () => rpcClient.transferPlayback("dev-1"), args: ["dev-1"], response: { ok: true } },
      { wire: "set_setting", call: () => rpcClient.setSetting("theme", "dark"), args: ["theme", "dark"], response: { ok: true } },
      { wire: "trigger_ducking", call: () => rpcClient.triggerDucking(true, "game", 500), args: [true, "game", 500], response: { ok: true } },
      { wire: "get_ducking_state", call: () => rpcClient.getDuckingState(), args: [], response: { is_ducked: false, effective_volume: 70, base_volume: 70, duck_reasons: [] } },
      { wire: "handle_app_lifetime_event", call: () => rpcClient.handleAppLifetimeEvent(440, true), args: [440, true], response: { ok: true } },
      { wire: "bind_current_music_to_game", call: () => rpcClient.bindCurrentMusicToGame(440, "TF2"), args: [440, "TF2"], response: { ok: true } },
      { wire: "quick_play_pinned", call: () => rpcClient.quickPlayPinned("spotify:playlist:1", "playlist"), args: ["spotify:playlist:1", "playlist"], response: { ok: true } },
      { wire: "get_queue", call: () => rpcClient.getQueue(), args: [], response: { ok: true, queue: [] } },
      { wire: "start_spotify_jam", call: () => rpcClient.startSpotifyJam(), args: [], response: { ok: true, active: true, guests: [] } },
      { wire: "get_jam_status", call: () => rpcClient.getJamStatus(), args: [], response: { ok: true, active: false, guests: [] } },
      { wire: "get_offline_outbox_state", call: () => rpcClient.getOfflineOutboxState(), args: [], response: { ok: true, pending_count: 0, failed_count: 0 } },
      { wire: "get_steamos_mode", call: () => rpcClient.getSteamosMode(), args: [], response: { ok: true, mode: "gamepadui" } },
      { wire: "get_spotify_client_auth_status", call: () => rpcClient.getSpotifyClientAuthStatus(), args: [], response: { ok: true, authenticated: true } },
    ];

    for (const tc of validatedCases) {
      const calls: unknown[][] = [];
      mockCallableHandlers.set(tc.wire, async (...args) => {
        calls.push(args);
        return tc.response;
      });
      const res = await tc.call();
      expect(res, tc.wire).toMatchObject(tc.response as Record<string, unknown>);
      expect(calls, tc.wire).toEqual([tc.args]);
    }
  });

  it("redacts raw RPC payload (Valibot .input) from console.warn in production mode (FE-CORE-10)", async () => {
    setStrictValidationOverride(false);
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    mockCallableHandlers.set("get_status", async () => ({ ...VALID_STATUS, seq: undefined, state: "bogus_state", access_token: "SECRET-TOKEN-123" }));
    const res = await rpcClient.getStatus();
    expect(res).toMatchObject({ ok: false, error: { code: "validation_error", retryable: false } });
    expect(warnSpy).toHaveBeenCalledTimes(1);
    const logged = JSON.stringify(warnSpy.mock.calls[0]);
    expect(logged).not.toContain("SECRET-TOKEN-123");
    expect(logged).not.toContain("bogus_state");
  });

  it("rejects with RpcTimeoutError when the callable hangs (FE-CORE-10)", async () => {
    vi.useFakeTimers();
    try {
      setStrictValidationOverride(false);
      const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
      let resolveLate!: (v: unknown) => void;
      mockCallableHandlers.set("get_status", () => new Promise((r) => { resolveLate = r; }));
      const p = rpcClient.getStatus();
      const assertion = expect(p).rejects.toThrow(/timed out/);
      await vi.advanceTimersByTimeAsync(DEFAULT_RPC_TIMEOUT_MS + 10);
      await assertion;
      expect(vi.getTimerCount()).toBe(0);
      // Late invalid settlement after timeout must not emit console.warn
      resolveLate({ bogus: true });
      await Promise.resolve();
      await Promise.resolve();
      expect(warnSpy).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it("withAbortSignal ignores late settlements after abort and removes the listener (FE-CORE-10)", async () => {
    const controller = new AbortController();
    let resolveLate!: (v: string) => void;
    const late = new Promise<string>((r) => { resolveLate = r; });
    const removeSpy = vi.spyOn(controller.signal, "removeEventListener");
    const wrapped = withAbortSignal(late, controller.signal);
    controller.abort();
    await expect(wrapped).rejects.toMatchObject({ name: "AbortError" });
    resolveLate("late");
    await Promise.resolve();
    expect(removeSpy).toHaveBeenCalledWith("abort", expect.any(Function));
    await expect(wrapped).rejects.toMatchObject({ name: "AbortError" });
  });

  it("dispatches all migrated RPC wrappers with expected method names, args, and optional arg variants", async () => {
    const okCases: Array<{
      wire: string;
      call: () => Promise<unknown>;
      args: unknown[];
    }> = [
      { wire: "add_to_queue", call: () => rpcClient.addToQueue("spotify:track:1", "librespot"), args: ["spotify:track:1", "librespot"] },
      { wire: "reorder_queue_track", call: () => rpcClient.reorderQueueTrack(0, 2, "uid1", [{ uri: "u" }] as never), args: [0, 2, "uid1", [{ uri: "u" }]] },
      { wire: "remove_queue_track", call: () => rpcClient.removeQueueTrack(1, "spotify:track:2", "librespot", []), args: [1, "spotify:track:2", "librespot", []] },
      { wire: "clear_queue", call: () => rpcClient.clearQueue(), args: [] },
      { wire: "add_track_to_playlist", call: () => rpcClient.addTrackToPlaylist("pl1", "spotify:track:1"), args: ["pl1", "spotify:track:1"] },
      { wire: "remove_track_from_playlist", call: () => rpcClient.removeTrackFromPlaylist("pl1", "spotify:track:1", 0, "snap"), args: ["pl1", "spotify:track:1", 0, "snap"] },
      { wire: "create_playlist", call: () => rpcClient.createPlaylist("Mix", true, "desc"), args: ["Mix", true, "desc"] },
      { wire: "update_playlist_details", call: () => rpcClient.updatePlaylistDetails("pl1", "New", "d"), args: ["pl1", "New", "d"] },
      { wire: "delete_playlist", call: () => rpcClient.deletePlaylist("pl1"), args: ["pl1"] },
      { wire: "reorder_playlist_tracks", call: () => rpcClient.reorderPlaylistTracks("pl1", 0, 2, "s", "spotify:track:u"), args: ["pl1", 0, 2, "s", "spotify:track:u"] },
      { wire: "manage_playlist_folder", call: () => rpcClient.managePlaylistFolder("create", "f1", "Favs", "pl1"), args: ["create", "f1", "Favs", "pl1"] },
      { wire: "get_playlist_folders", call: () => rpcClient.getPlaylistFolders(), args: [] },
      { wire: "get_playlists", call: () => rpcClient.getPlaylists(0), args: [0] },
      { wire: "get_playlist_tracks", call: () => rpcClient.getPlaylistTracks("pl1", 0, true), args: ["pl1", 0, true] },
      { wire: "play_ai_dj", call: () => rpcClient.playAiDj("dev-1"), args: ["dev-1"] },
      { wire: "play_ai_dj", call: () => rpcClient.playAiDj(), args: [] },
      { wire: "get_saved_albums", call: () => rpcClient.getSavedAlbums(0), args: [0] },
      { wire: "get_album_tracks", call: () => rpcClient.getAlbumTracks("alb1", 0), args: ["alb1", 0] },
      { wire: "get_followed_artists", call: () => rpcClient.getFollowedArtists(), args: [] },
      { wire: "get_artist_top_tracks", call: () => rpcClient.getArtistTopTracks("ar1"), args: ["ar1"] },
      { wire: "get_artist_albums", call: () => rpcClient.getArtistAlbums("ar1", 0), args: ["ar1", 0] },
      { wire: "get_liked_tracks", call: () => rpcClient.getLikedTracks(0, true), args: [0, true] },
      { wire: "get_recently_played", call: () => rpcClient.getRecentlyPlayed(20), args: [20] },
      { wire: "get_saved_episodes", call: () => rpcClient.getSavedEpisodes(0), args: [0] },
      { wire: "get_saved_shows", call: () => rpcClient.getSavedShows(0), args: [0] },
      { wire: "set_track_lyrics_offset", call: () => rpcClient.setTrackLyricsOffset("t1", 250), args: ["t1", 250] },
      { wire: "get_show_episodes", call: () => rpcClient.getShowEpisodes("s1", 0), args: ["s1", 0] },
      { wire: "get_offline_downloads_list", call: () => rpcClient.getOfflineDownloadsList(), args: [] },
      { wire: "toggle_offline_download", call: () => rpcClient.toggleOfflineDownload("u1", true, { name: "Mix" }), args: ["u1", true, { name: "Mix" }] },
      { wire: "toggle_offline_download", call: () => rpcClient.toggleOfflineDownload("u1", false), args: ["u1", false] },
      { wire: "end_spotify_jam", call: () => rpcClient.endSpotifyJam(), args: [] },
      { wire: "switch_audio_backend", call: () => rpcClient.switchAudioBackend("spotify_client"), args: ["spotify_client"] },
      { wire: "set_tv_mode_active", call: () => rpcClient.setTvModeActive(true), args: [true] },
      { wire: "replay_offline_mutations", call: () => rpcClient.replayOfflineMutations(), args: [] },
      { wire: "start_spotify_client", call: () => rpcClient.startSpotifyClient(), args: [] },
      { wire: "create_profile_backup", call: () => rpcClient.createProfileBackup("backups"), args: ["backups"] },
      { wire: "create_profile_backup", call: () => rpcClient.createProfileBackup(), args: [] },
      { wire: "list_profile_backups", call: () => rpcClient.listProfileBackups("downloads"), args: ["downloads"] },
      { wire: "list_profile_backups", call: () => rpcClient.listProfileBackups(), args: [] },
      { wire: "preview_profile_backup", call: () => rpcClient.previewProfileBackup("b.json", "backups"), args: ["b.json", "backups"] },
      { wire: "preview_profile_backup", call: () => rpcClient.previewProfileBackup("b.json"), args: ["b.json"] },
      { wire: "restore_profile_backup", call: () => rpcClient.restoreProfileBackup("b.json", "merge", "backups", true), args: ["b.json", "merge", "backups", true] },
      { wire: "restore_profile_backup", call: () => rpcClient.restoreProfileBackup("b.json", "merge", "backups"), args: ["b.json", "merge", "backups", false] },
      { wire: "delete_profile_backup", call: () => rpcClient.deleteProfileBackup("b.json", "backups"), args: ["b.json", "backups"] },
      { wire: "delete_profile_backup", call: () => rpcClient.deleteProfileBackup("b.json"), args: ["b.json"] },
      { wire: "factory_reset", call: () => rpcClient.factoryReset(true), args: [true] },
      { wire: "export_diagnostics_zip", call: () => rpcClient.exportDiagnosticsZip(), args: [] },
      { wire: "clear_lyrics_cache", call: () => rpcClient.clearLyricsCache(), args: [] },
      { wire: "set_eq_bands", call: () => rpcClient.setEqBands([0, 1, -1]), args: [[0, 1, -1]] },
      { wire: "get_audio_sinks", call: () => rpcClient.getAudioSinks(), args: [] },
      { wire: "set_audio_sink", call: () => rpcClient.setAudioSink("alsa_output"), args: ["alsa_output"] },
      { wire: "set_sleep_timer", call: () => rpcClient.setSleepTimer(30, false, true), args: [30, false, true] },
      { wire: "set_sleep_timer", call: () => rpcClient.setSleepTimer(null, false, true), args: [null, false, true] },
      { wire: "set_sleep_timer", call: () => rpcClient.setSleepTimer(15), args: [15, false, false] },
      { wire: "start_radio", call: () => rpcClient.startRadio("track", "id1", "spotify:track:id1", "Name", "Artist"), args: ["track", "id1", "spotify:track:id1", "Name", "Artist"] },
      { wire: "remove_all_offline_downloads", call: () => rpcClient.removeAllOfflineDownloads(), args: [] },
      { wire: "set_offline_storage_path", call: () => rpcClient.setOfflineStoragePath("/run/media/sd"), args: ["/run/media/sd"] },
      { wire: "set_feature_enabled", call: () => rpcClient.setFeatureEnabled("eco", false), args: ["eco", false] },
      { wire: "get_deprecation_warnings", call: () => rpcClient.getDeprecationWarnings(), args: [] },
      { wire: "get_cache_usage", call: () => rpcClient.getCacheUsage(), args: [] },
      { wire: "clear_all_cache", call: () => rpcClient.clearAllCache(), args: [] },
      { wire: "dismiss_failed_outbox_items", call: () => rpcClient.dismissFailedOutboxItems(), args: [] },
      { wire: "reset_listening_stats", call: () => rpcClient.resetListeningStats(), args: [] },
      // Phase 40: Local Music Library & Multi-Account Switcher
      { wire: "scan_local_music", call: () => rpcClient.scanLocalMusic(), args: [false] },
      { wire: "scan_local_music", call: () => rpcClient.scanLocalMusic(true), args: [true] },
      { wire: "get_local_library", call: () => rpcClient.getLocalLibrary(), args: ["all", ""] },
      { wire: "get_local_library", call: () => rpcClient.getLocalLibrary("albums", "synth"), args: ["albums", "synth"] },
      { wire: "play_local_track", call: () => rpcClient.playLocalTrack("/music/a.mp3"), args: ["/music/a.mp3", null] },
      { wire: "play_local_track", call: () => rpcClient.playLocalTrack("/music/a.mp3", ["/music/b.flac"]), args: ["/music/a.mp3", ["/music/b.flac"]] },
      { wire: "control_local_playback", call: () => rpcClient.controlLocalPlayback("pause"), args: ["pause", null] },
      { wire: "control_local_playback", call: () => rpcClient.controlLocalPlayback("seek", 12000), args: ["seek", 12000] },
      { wire: "queue_local_track_next", call: () => rpcClient.queueLocalTrackNext("/music/b.flac"), args: ["/music/b.flac"] },
      { wire: "refresh_local_track_metadata", call: () => rpcClient.refreshLocalTrackMetadata("/music/a.mp3"), args: ["/music/a.mp3"] },
      { wire: "add_local_music_folder", call: () => rpcClient.addLocalMusicFolder("/run/media/sd/music"), args: ["/run/media/sd/music"] },
      { wire: "remove_local_music_folder", call: () => rpcClient.removeLocalMusicFolder("/run/media/sd/music"), args: ["/run/media/sd/music"] },
      { wire: "get_profiles", call: () => rpcClient.getProfiles(), args: [] },
      { wire: "switch_profile", call: () => rpcClient.switchProfile("p-2"), args: ["p-2"] },
      { wire: "remove_profile", call: () => rpcClient.removeProfile("p-2"), args: ["p-2"] },
      { wire: "rename_profile", call: () => rpcClient.renameProfile("p-2", "Living Room"), args: ["p-2", "Living Room"] },
      { wire: "get_steam_users", call: () => rpcClient.getSteamUsers(), args: [] },
      { wire: "link_profile_to_steam_user", call: () => rpcClient.linkProfileToSteamUser("p-2"), args: ["p-2", null] },
      { wire: "link_profile_to_steam_user", call: () => rpcClient.linkProfileToSteamUser("p-2", "76561198000000001"), args: ["p-2", "76561198000000001"] },
      { wire: "notify_active_steam_user", call: () => rpcClient.notifyActiveSteamUser("76561198000000001"), args: ["76561198000000001"] },
    ];

    for (const tc of okCases) {
      const calls: unknown[][] = [];
      mockCallableHandlers.set(tc.wire, async (...args) => {
        calls.push(args);
        return { ok: true };
      });
      const res = await tc.call();
      expect(res, tc.wire).toEqual({ ok: true });
      expect(calls, tc.wire).toEqual([tc.args]);
    }
  });

  it("exposes RpcValidationError for callers inspecting validation error type", () => {
    const err = new RpcValidationError("test_method", []);
    expect(err.name).toBe("RpcValidationError");
    expect(err.method).toBe("test_method");
  });

  it("validates URLs, SHA-256 digests, and safe filenames before dispatch (FE-CORE-25, D-11)", async () => {
    // validateSafeUrl
    expect(validateSafeUrl("https://i.scdn.co/image/abc")).toEqual({
      ok: true,
      value: "https://i.scdn.co/image/abc",
    });
    expect(validateSafeUrl("http://localhost:8080/api")).toEqual({
      ok: true,
      value: "http://localhost:8080/api",
    });
    expect(validateSafeUrl("javascript:alert(1)").ok).toBe(false);
    expect(validateSafeUrl("data:text/html,<script>alert(1)</script>").ok).toBe(false);
    expect(validateSafeUrl("file:///etc/passwd").ok).toBe(false);
    expect(validateSafeUrl("not a url").ok).toBe(false);
    expect(validateSafeUrl("").ok).toBe(false);

    // validateSha256
    const validHash = "a".repeat(64);
    expect(validateSha256(validHash)).toEqual({ ok: true, value: validHash });
    expect(validateSha256(validHash.toUpperCase())).toEqual({ ok: true, value: validHash });
    expect(validateSha256("a".repeat(63)).ok).toBe(false);
    expect(validateSha256("g".repeat(64)).ok).toBe(false);
    expect(validateSha256("").ok).toBe(false);

    // validateSafeFilename
    expect(validateSafeFilename("backup-2026.json")).toEqual({ ok: true, value: "backup-2026.json" });
    expect(validateSafeFilename("../secret.json").ok).toBe(false);
    expect(validateSafeFilename("sub/dir.json").ok).toBe(false);
    expect(validateSafeFilename("sub\\dir.json").ok).toBe(false);
    expect(validateSafeFilename("bad\0name.json").ok).toBe(false);
    expect(validateSafeFilename("..").ok).toBe(false);
    expect(validateSafeFilename("").ok).toBe(false);

    // Pre-dispatch rejection does NOT invoke backend callable
    let backendCalled = false;
    mockCallableHandlers.set("preview_profile_backup", async () => {
      backendCalled = true;
      return { ok: true };
    });
    mockCallableHandlers.set("get_image", async () => {
      backendCalled = true;
      return { ok: true, data_url: "data:image/png;base64,x" };
    });
    mockCallableHandlers.set("download_voice_model", async () => {
      backendCalled = true;
      return { ok: true };
    });

    const badBackup = await rpcClient.previewProfileBackup("../evil.json");
    expect(badBackup).toMatchObject({ ok: false, error: { code: "validation_error", retryable: false } });

    const badImg = await rpcClient.getImage("javascript:alert(1)");
    expect(badImg).toMatchObject({ ok: false, error: { code: "validation_error", retryable: false } });

    const badModel = await rpcClient.downloadVoiceModel("../../bin/sh");
    expect(badModel).toMatchObject({ ok: false, error: { code: "validation_error", retryable: false } });

    expect(backendCalled).toBe(false);
  });
});
