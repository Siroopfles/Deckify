import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const {
  mockToast,
  mockScrubTo,
  mockToggleLike,
  mockSetSetting,
  mockSetNativeMix,
  mockPlayTracks,
  mockGetRecentlyPlayed,
  mockStartRadio,
  mockGetPlaylistTracks,
  mockSetTrackLyricsOffset,
  mockGetLyrics,
  mockSetPlaybackSpeed,
  mockGetShowEpisodes,
  mockReorderPlaylistTracks,
  mockSetTravelMode,
  mockStartSpotifyJam,
} = vi.hoisted(() => ({
  mockToast: vi.fn(),
  mockScrubTo: vi.fn(),
  mockToggleLike: vi.fn().mockResolvedValue({ ok: true, is_liked: true }),
  mockSetSetting: vi.fn().mockResolvedValue({ ok: true }),
  mockSetNativeMix: vi.fn().mockResolvedValue({ ok: true }),
  mockPlayTracks: vi.fn().mockResolvedValue({ ok: true }),
  mockGetRecentlyPlayed: vi.fn().mockResolvedValue({ ok: true, tracks: [] }),
  mockStartRadio: vi.fn().mockResolvedValue({ ok: true, count: 20 }),
  mockGetPlaylistTracks: vi.fn().mockResolvedValue({ ok: true, tracks: [] }),
  mockSetTrackLyricsOffset: vi.fn().mockResolvedValue({ ok: true, offset_ms: 0 }),
  mockGetLyrics: vi.fn().mockResolvedValue({ ok: true, synced_lyrics: "[00:01.00] Line 1", source: "LRCLIB", cached: true }),
  mockSetPlaybackSpeed: vi.fn().mockResolvedValue({ ok: true, speed: 1.5 }),
  mockGetShowEpisodes: vi.fn().mockResolvedValue({ ok: true, episodes: [] }),
  mockReorderPlaylistTracks: vi.fn().mockResolvedValue({ ok: true }),
  mockSetTravelMode: vi.fn().mockResolvedValue({ ok: true, travel_mode_enabled: false }),
  mockStartSpotifyJam: vi.fn().mockResolvedValue({ ok: true, active: true, join_url: "https://spotify.link/jam" }),
}));

vi.mock("@decky/api", () => ({
  callable: (name: string) => {
    if (name === "toggle_like_track") return mockToggleLike;
    if (name === "set_setting") return mockSetSetting;
    if (name === "set_native_playlist_mix") return mockSetNativeMix;
    if (name === "play_tracks") return mockPlayTracks;
    if (name === "get_recently_played") return mockGetRecentlyPlayed;
    if (name === "start_radio") return mockStartRadio;
    if (name === "get_playlist_tracks") return mockGetPlaylistTracks;
    if (name === "set_track_lyrics_offset") return mockSetTrackLyricsOffset;
    if (name === "get_lyrics") return mockGetLyrics;
    if (name === "set_playback_speed") return mockSetPlaybackSpeed;
    if (name === "get_show_episodes") return mockGetShowEpisodes;
    if (name === "reorder_playlist_tracks") return mockReorderPlaylistTracks;
    if (name === "set_travel_mode") return mockSetTravelMode;
    if (name === "start_spotify_jam") return mockStartSpotifyJam;
    return vi.fn().mockResolvedValue({ ok: true });
  },
  addEventListener: vi.fn(),
  removeEventListener: vi.fn(),
  toaster: { toast: mockToast },
}));

vi.mock("@decky/ui", () => ({
  ModalRoot: ({ children, ...props }: any) => ({ type: "ModalRoot", props: { children, ...props } }),
  Focusable: ({ children, ...props }: any) => ({ type: "Focusable", props: { children, ...props } }),
  DialogButton: ({ children, ...props }: any) => ({ type: "DialogButton", props: { children, ...props } }),
  ButtonItem: ({ children, ...props }: any) => ({ type: "ButtonItem", props: { children, ...props } }),
  ToggleField: (props: any) => ({ type: "ToggleField", props }),
  DropdownItem: (props: any) => ({ type: "DropdownItem", props }),
  SliderField: (props: any) => ({ type: "SliderField", props }),
  TextField: (props: any) => ({ type: "TextField", props }),
  NavEntryPositionPreferences: { FIRST: 0 },
}));

vi.mock("../../shared/components/DeckifyImage", () => ({
  DeckifyImage: (props: any) => ({ type: "DeckifyImage", props }),
}));
vi.mock("../../shared/components/InteractiveRow", () => ({
  InteractiveRow: ({ children, ...props }: any) => ({ type: "InteractiveRow", props: { children, ...props } }),
  RoundBtn: ({ children, ...props }: any) => ({ type: "RoundBtn", props: { children, ...props } }),
  focusHalo: () => ({}),
  formatMs: (ms: number) => String(ms),
}));
vi.mock("../../components/common/NowPlayingFooter", () => ({
  NowPlayingFooter: (props: any) => ({ type: "NowPlayingFooter", props }),
}));
vi.mock("../../components/tabs/HomeTab", () => ({ HomeTab: () => ({ type: "HomeTab", props: {} }) }));
vi.mock("../../features/library/SearchTab", () => ({ SearchTab: () => ({ type: "SearchTab", props: {} }) }));
vi.mock("../../components/tabs/LibraryTab", () => ({ LibraryTab: () => ({ type: "LibraryTab", props: {} }) }));
vi.mock("../../features/playback/QueueTab", () => ({ QueueTab: () => ({ type: "QueueTab", props: {} }) }));
vi.mock("../../features/playback/LyricsTab", () => ({ LyricsTab: (props: any) => ({ type: "LyricsTab", props }) }));
vi.mock("../../features/soundtracks/SoundtracksTab", () => ({ SoundtracksTab: () => ({ type: "SoundtracksTab", props: {} }) }));
vi.mock("../../features/settings/SettingsTab", () => ({ SettingsTab: () => ({ type: "SettingsTab", props: {} }) }));
vi.mock("../../features/onboarding/OnboardingWizardModal", () => ({
  OnboardingWizardModal: (props: any) => ({ type: "OnboardingWizardModal", props }),
}));
vi.mock("../../shared/components/FolderPickerModal", () => ({
  FolderPickerModal: (props: any) => ({ type: "FolderPickerModal", props }),
  movePlaylistToFolder: vi.fn().mockResolvedValue({ ok: true }),
}));
vi.mock("../tv/TvSplitView", () => ({ TvSplitView: (props: any) => ({ type: "TvSplitView", props }) }));
vi.mock("../../shared/hooks/usePlaybackClock", () => ({
  DEFAULT_INTENT_PROTECTION_MS: 1800,
  usePlaybackClock: () => ({ positionMs: 25000, notifySeek: vi.fn(), scrubTo: mockScrubTo, scrubDelta: vi.fn() }),
  usePlaybackClockController: () => ({
    positionMs: 25000,
    getInterpolatedPosition: () => 25000,
    subscribe: () => () => {},
    updateOptions: vi.fn(),
    scrubTo: mockScrubTo,
    scrubDelta: vi.fn(),
    seekImmediate: vi.fn(),
    destroy: vi.fn(),
  }),
}));
vi.mock("react-icons/fa", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  const Icon = (props: any) => ({ type: "Icon", props });
  return Object.fromEntries(Object.keys(actual).map((k) => [k, Icon]));
});
vi.mock("react-icons/md", () => new Proxy({}, { get: () => () => ({ type: "Icon", props: {} }) }));
vi.mock("qrcode.react", () => ({ QRCodeSVG: () => ({ type: "QRCodeSVG", props: {} }) }));

vi.mock("react/jsx-dev-runtime", () => ({
  jsxDEV: (type: any, props: any, key: any) => ({
    type,
    props: { ...props, ...(key !== undefined ? { key } : {}) },
  }),
}));

vi.mock("react/jsx-runtime", () => ({
  jsx: (type: any, props: any, key: any) => ({
    type,
    props: { ...props, ...(key !== undefined ? { key } : {}) },
  }),
  jsxs: (type: any, props: any, key: any) => ({
    type,
    props: { ...props, ...(key !== undefined ? { key } : {}) },
  }),
}));

let stateValues: any[] = [];
let stateIdx = 0;
let refValues: any[] = [];
let refIdx = 0;
let runEffectsInTest = false;
let effectCleanups: Array<() => void> = [];

vi.mock("react", () => ({
  useSyncExternalStore: <T,>(_subscribe: unknown, getSnapshot: () => T) => getSnapshot(),
  useState: (init: any) => {
    const idx = stateIdx++;
    if (!(idx in stateValues)) {
      stateValues[idx] = typeof init === "function" ? init() : init;
    }
    const setter = (val: any) => {
      stateValues[idx] = typeof val === "function" ? val(stateValues[idx]) : val;
    };
    return [stateValues[idx], setter];
  },
  useEffect: (fn: () => void | (() => void)) => {
    if (runEffectsInTest) {
      const cleanup = fn();
      if (typeof cleanup === "function") effectCleanups.push(cleanup);
    }
  },
  useCallback: (fn: any) => fn,
  useMemo: (fn: any) => fn(),
  useRef: (init: any) => {
    const idx = refIdx++;
    if (!(idx in refValues)) {
      refValues[idx] = { current: init };
    }
    return refValues[idx];
  },
  forwardRef: (fn: any) => fn,
  useImperativeHandle: vi.fn(),
  Component: class {
    props: any;
    state: any;
    constructor(props: any) {
      this.props = props;
      this.state = {};
    }
    setState() {}
  },
}));

vi.mock("../../shared/components/VirtualList", () => ({
  VirtualList: ({ items, renderItem, emptyState, ...props }: any) => ({
    type: "VirtualList",
    props: {
      ...props,
      items,
      children: items.length === 0 ? emptyState : items.map((item: any, idx: number) => renderItem(item, idx, false)),
    },
  }),
}));

import { DeckifyExpandedModal, SEEK_ACCUMULATION_WINDOW_MS, shouldAutoShowOnboarding } from "./DeckifyExpandedModal";
import { PlaylistsTab } from "../../features/library/PlaylistsTab";
import { NowPlayingTab } from "../../features/playback/NowPlayingTab";
import { PodcastsTab } from "../../features/library/PodcastsTab";
import { LyricsTab } from "../../features/playback/LyricsTab";

function findNodes(tree: any, predicate: (node: any) => boolean, results: any[] = []): any[] {
  if (!tree) return results;
  if (Array.isArray(tree)) {
    for (const child of tree) findNodes(child, predicate, results);
    return results;
  }
  if (predicate(tree)) results.push(tree);
  if (tree.props && tree.props.children) {
    findNodes(tree.props.children, predicate, results);
  }
  if (tree.props && typeof tree.props.renderItem === "function" && Array.isArray(tree.props.items)) {
    const rendered =
      tree.props.items.length === 0
        ? tree.props.emptyState
        : tree.props.items.map((item: any, idx: number) => tree.props.renderItem(item, idx, false));
    findNodes(rendered, predicate, results);
  }
  return results;
}


describe("DeckifyExpandedModal playlist mix ID fallback & playback reliability (12-01)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    stateValues = [];
    stateIdx = 0;
    refValues = [];
    refIdx = 0;
    runEffectsInTest = false;
    effectCleanups = [];
    mockSetNativeMix.mockResolvedValue({ ok: true });
    mockPlayTracks.mockResolvedValue({ ok: true });
  });

  it("falls back to activePlaylist.id in handleToggleMix when activePlaylist.uri is empty", async () => {
    const closeModal = vi.fn();
    DeckifyExpandedModal({ closeModal });

    stateValues[0] = "playlists";
    stateValues[1] = { settings: { audio_backend: "spotify_client" } };
    stateValues[2] = { id: "pl-folder-1", name: "Folder Playlist", uri: "", is_mixed: false };

    stateIdx = 0;
    refIdx = 0;
    const tree = DeckifyExpandedModal({ closeModal });
    const playlistsTabNode = findNodes(tree, (n) => n.type === PlaylistsTab)[0];
    expect(playlistsTabNode).toBeDefined();

    await playlistsTabNode.props.onToggleMix();
    expect(mockSetNativeMix).toHaveBeenCalledWith("pl-folder-1", true, true);
  });

  it("passes normalized playlist contextUri and allTracks on track click, and surfaces error toast on failure", async () => {
    const closeModal = vi.fn();
    DeckifyExpandedModal({ closeModal });

    const tracks = [
      { id: "t1", name: "Song 1", artist: "Artist 1", uri: "spotify:track:t1", duration_ms: 180000 },
      { id: "t2", name: "Song 2", artist: "Artist 2", uri: "spotify:track:t2", duration_ms: 200000 },
    ];
    stateValues[0] = "playlists";
    stateValues[1] = { settings: { audio_backend: "librespot" } };
    stateValues[2] = { id: "pl-folder-1", name: "Folder Playlist", uri: "" };
    stateValues[3] = tracks;

    stateIdx = 0;
    refIdx = 0;
    const tree = DeckifyExpandedModal({ closeModal });
    const playlistsTabNode = findNodes(tree, (n) => n.type === PlaylistsTab)[0];
    const plTree = PlaylistsTab(playlistsTabNode.props);

    const trackRowItems = findNodes(plTree, (n) => n.props?.track?.id === "t2");
    expect(trackRowItems.length).toBeGreaterThan(0);
    expect(trackRowItems[0].props.contextUri).toBe("spotify:playlist:pl-folder-1");
    expect(trackRowItems[0].props.allTracks).toEqual(tracks);

    // Click track and verify startIdx is forwarded
    await trackRowItems[0].props.onPlayTrack("spotify:track:t2", "spotify:playlist:pl-folder-1", ["spotify:track:t1", "spotify:track:t2"], 1);
    expect(mockPlayTracks).toHaveBeenCalledWith("spotify:playlist:pl-folder-1", "spotify:track:t2", null, 1);

    // Simulate backend error and verify no false "Playback started" toast
    mockPlayTracks.mockResolvedValueOnce({ ok: false, error: "No active device" });
    await playlistsTabNode.props.onPlayTrack("", "spotify:playlist:pl-folder-1");
    expect(mockPlayTracks).toHaveBeenLastCalledWith("spotify:playlist:pl-folder-1", null, null, 0);
    expect(stateValues).toContain("No active device");
    expect(stateValues).not.toContain("Playback started");
  });
});


describe("Phase 26: Search stepwise B-button clear-search & hintText (26-04)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    stateValues = [];
    stateIdx = 0;
    refValues = [];
    refIdx = 0;
    effectCleanups = [];
    runEffectsInTest = false;
  });

  it("clears searchQuery on B when mode === 'search' and searchQuery is non-empty, and shows 'B Clear Search' hint", () => {
    const closeModal = vi.fn();
    // Initialize hooks first
    DeckifyExpandedModal({ closeModal });
    // Find searchQuery slot (""), searchResults slot ({}), tileSearchMode slot (false)
    stateValues[0] = "search";
    const searchQueryIdx = stateValues.findIndex((v) => v === "");
    expect(searchQueryIdx).toBeGreaterThan(-1);
    stateValues[searchQueryIdx] = "daft punk";

    stateIdx = 0;
    refIdx = 0;
    const tree = DeckifyExpandedModal({ closeModal });

    const legendBar = findNodes(tree, (n) => n.props?.["data-testid"] === "deckify-action-legend-bar")[0];
    expect(legendBar).toBeDefined();
    expect(legendBar.props.items.some((i: { button: string }) => i.button === "B")).toBe(true);

    const navDiv = findNodes(tree, (n) => n.type === "div" && typeof n.props?.ref === "function")[0];
    const listeners: Record<string, (e: any) => void> = {};
    navDiv.props.ref({
      addEventListener: (ev: string, fn: (e: any) => void) => {
        listeners[ev] = fn;
      },
    });

    const ev = {
      preventDefault: vi.fn(),
      stopPropagation: vi.fn(),
      stopImmediatePropagation: vi.fn(),
    };
    listeners["vgp_oncancel"](ev);

    expect(ev.preventDefault).toHaveBeenCalledTimes(1);
    expect(ev.stopPropagation).toHaveBeenCalledTimes(1);
    expect(closeModal).not.toHaveBeenCalled();
    expect(stateValues[searchQueryIdx]).toBe("");
  });

  it("does not intercept vgp_oncancel and shows 'B Close' hint when mode === 'search' and searchQuery is empty", () => {
    const closeModal = vi.fn();
    DeckifyExpandedModal({ closeModal });
    stateValues[0] = "search";

    stateIdx = 0;
    refIdx = 0;
    const tree = DeckifyExpandedModal({ closeModal });

    const legendBar = findNodes(tree, (n) => n.props?.["data-testid"] === "deckify-action-legend-bar")[0];
    expect(legendBar).toBeDefined();
    expect(legendBar.props.items.some((i: { button: string }) => i.button === "B")).toBe(true);

    const navDiv = findNodes(tree, (n) => n.type === "div" && typeof n.props?.ref === "function")[0];
    const listeners: Record<string, (e: any) => void> = {};
    navDiv.props.ref({
      addEventListener: (ev: string, fn: (e: any) => void) => {
        listeners[ev] = fn;
      },
    });

    const ev = {
      preventDefault: vi.fn(),
      stopPropagation: vi.fn(),
      stopImmediatePropagation: vi.fn(),
    };
    listeners["vgp_oncancel"](ev);

    expect(ev.preventDefault).not.toHaveBeenCalled();
    expect(ev.stopPropagation).not.toHaveBeenCalled();
  });

  it("updates activePlaylist.name and description when get_playlist_tracks returns dynamic Daylist metadata (G-26-1)", async () => {
    mockGetPlaylistTracks.mockResolvedValueOnce({
      ok: true,
      tracks: [{ id: "t1", name: "Track 1", artist: "Artist 1", uri: "spotify:track:t1" }],
      playlist_name: "hyperpop thursday morning",
      playlist_description: "Your Thursday morning mix",
      is_mixed: false,
    });
    const closeModal = vi.fn();
    DeckifyExpandedModal({ closeModal });
    stateValues[0] = "discovery";
    stateIdx = 0;
    refIdx = 0;
    const discoveryTree = DeckifyExpandedModal({ closeModal });

    const discoveryNode = findNodes(
      discoveryTree,
      (n) => typeof n.props?.onOpenPlaylist === "function"
    )[0];
    expect(discoveryNode).toBeDefined();

    await (discoveryNode.props.onOpenPlaylist as (pl: { id: string; name: string; uri: string; description?: string }) => Promise<void>)({
      id: "37i9dQZF1EP6YuccBxUcC1",
      name: "daylist",
      uri: "spotify:playlist:37i9dQZF1EP6YuccBxUcC1",
      description: "old desc",
    });

    expect(mockGetPlaylistTracks).toHaveBeenCalledWith("37i9dQZF1EP6YuccBxUcC1", 0, true);
    stateIdx = 0;
    refIdx = 0;
    const playlistsTree = DeckifyExpandedModal({ closeModal });
    const playlistsNode = findNodes(
      playlistsTree,
      (n) => n.props?.activePlaylist !== undefined && n.props?.activePlaylist !== null
    )[0];
    expect(playlistsNode.props.activePlaylist.name).toBe("hyperpop thursday morning");
    expect(playlistsNode.props.activePlaylist.description).toBe("Your Thursday morning mix");
  });

  it("enters TvSplitView via NowPlayingTab onEnterTvMode and exits back to NowPlayingTab on vgp_oncancel B (D-01, D-02)", () => {
    const closeModal = vi.fn();
    const initialTree = DeckifyExpandedModal({ closeModal });
    const nowPlayingNode = findNodes(
      initialTree,
      (n) => typeof n.props?.onEnterTvMode === "function"
    )[0];
    expect(nowPlayingNode).toBeDefined();

    nowPlayingNode.props.onEnterTvMode();
    stateIdx = 0;
    refIdx = 0;
    const tvTree = DeckifyExpandedModal({ closeModal });
    const tvNodes = findNodes(tvTree, (n) => typeof n.props?.onExitTvMode === "function");
    expect(tvNodes).toHaveLength(1);

    const navDiv = findNodes(tvTree, (n) => n.type === "div" && typeof n.props?.ref === "function")[0];
    const listeners: Record<string, (e: any) => void> = {};
    navDiv.props.ref({
      addEventListener: (ev: string, fn: (e: any) => void) => {
        listeners[ev] = fn;
      },
    });

    const ev = {
      preventDefault: vi.fn(),
      stopPropagation: vi.fn(),
      stopImmediatePropagation: vi.fn(),
    };
    listeners["vgp_oncancel"](ev);

    expect(ev.preventDefault).toHaveBeenCalledTimes(1);
    expect(ev.stopPropagation).toHaveBeenCalledTimes(1);
    expect(closeModal).not.toHaveBeenCalled();

    stateIdx = 0;
    refIdx = 0;
    const afterExitTree = DeckifyExpandedModal({ closeModal });
    expect(findNodes(afterExitTree, (n) => typeof n.props?.onExitTvMode === "function")).toHaveLength(0);
    expect(stateValues[0]).toBe("now_playing");
  });
});


describe("Phase 23: Lyrics X/Y offset & Try Next Source offline fallback (LYRICS-01, 23-04)", () => {
  let downHandler: ((btn: number) => void) | null = null;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(1000);
    vi.clearAllMocks();
    stateValues = [];
    stateIdx = 0;
    refValues = [];
    refIdx = 0;
    effectCleanups = [];
    runEffectsInTest = true;
    downHandler = null;

    vi.stubGlobal("window", {
      FocusNavController: {
        m_rgGamepadInputSources: [
          {
            RegisterForGamepadButtonDown: vi.fn((fn: (btn: number) => void) => {
              downHandler = fn;
              return { Unregister: vi.fn() };
            }),
            RegisterForGamepadButtonUp: vi.fn(() => ({ Unregister: vi.fn() })),
          },
        ],
      },
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    });
    vi.stubGlobal("document", { activeElement: { tagName: "DIV" } });
    vi.stubGlobal("navigator", { getGamepads: vi.fn(() => []) });
    vi.stubGlobal("requestAnimationFrame", vi.fn(() => 1));
    vi.stubGlobal("cancelAnimationFrame", vi.fn());
  });

  afterEach(() => {
    for (const cleanup of effectCleanups) cleanup();
    effectCleanups = [];
    runEffectsInTest = false;
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("invokes set_track_lyrics_offset with -500 on X and +500 on Y when mode === 'lyrics'", () => {
    const closeModal = vi.fn();
    DeckifyExpandedModal({ closeModal });
    stateValues[0] = "lyrics";
    stateValues[1] = {
      is_playing: true,
      position_ms: 25000,
      duration_ms: 180000,
      track: { id: "trk-lyr-1", name: "Lyrics Song", artist: "Lyrics Artist", duration_ms: 180000 },
      settings: { trigger_nav_enabled: true },
    };

    stateIdx = 0;
    refIdx = 0;
    for (const cleanup of effectCleanups) cleanup();
    effectCleanups = [];
    DeckifyExpandedModal({ closeModal });

    // Press X (button 3) -> -500ms
    downHandler!(3);
    expect(mockSetTrackLyricsOffset).toHaveBeenCalledWith("trk-lyr-1", -500);

    // Press Y (button 4) after 80ms dedupe window -> +500ms
    mockSetTrackLyricsOffset.mockClear();
    vi.advanceTimersByTime(100);
    downHandler!(4);
    expect(mockSetTrackLyricsOffset).toHaveBeenCalledWith("trk-lyr-1", 500);
  });

  it("keeps cached lyrics and shows offline toast when Try Next Source fails", async () => {
    vi.useRealTimers();
    runEffectsInTest = false;
    const closeModal = vi.fn();

    DeckifyExpandedModal({ closeModal });
    stateValues[0] = "lyrics";
    stateValues[1] = {
      is_playing: true,
      position_ms: 1000,
      duration_ms: 180000,
      track: { id: "trk-lyr-3", name: "Cached Song", artist: "Cached Artist", duration_ms: 180000 },
      settings: { trigger_nav_enabled: true },
    };

    stateIdx = 0;
    refIdx = 0;
    const initialTree = DeckifyExpandedModal({ closeModal });
    const initialLyricsNode = findNodes(initialTree, (n) => n.type === LyricsTab)[0];
    expect(initialLyricsNode).toBeDefined();

    // Populate cached lyrics via handleNextLyricsSource
    mockGetLyrics.mockResolvedValueOnce({
      ok: true,
      synced_lyrics: "[00:01.00] Cached Line",
      source: "LRCLIB",
      cached: true,
    });
    initialLyricsNode.props.handleNextLyricsSource();
    await Promise.resolve();
    await Promise.resolve();

    // Re-render so syncedLyrics & hasLyricsRef.current are populated
    stateIdx = 0;
    refIdx = 0;
    const populatedTree = DeckifyExpandedModal({ closeModal });
    const lyricsNode = findNodes(populatedTree, (n) => n.type === LyricsTab)[0];
    expect(lyricsNode).toBeDefined();
    expect(lyricsNode.props.syncedLyrics).toHaveLength(1);
    expect(lyricsNode.props.syncedLyrics[0].text).toBe("Cached Line");

    // Trigger "Try Next Source" with a failing backend response
    mockGetLyrics.mockResolvedValueOnce({ ok: false, error: "Network error" });
    lyricsNode.props.handleNextLyricsSource();
    await Promise.resolve();
    await Promise.resolve();

    expect(stateValues).toContain("Offline or source unavailable — keeping cached lyrics.");

    stateIdx = 0;
    refIdx = 0;
    const afterFailTree = DeckifyExpandedModal({ closeModal });
    const afterLyricsNode = findNodes(afterFailTree, (n) => n.type === LyricsTab)[0];
    expect(afterLyricsNode.props.syncedLyrics).toHaveLength(1);
    expect(afterLyricsNode.props.syncedLyrics[0].text).toBe("Cached Line");
  });
});


describe("Phase 24: Podcast smart-skip, playback speed, and show drill-down (POD-01, POD-02, 24-05)", () => {
  let downHandler: ((btn: number) => void) | null = null;
  let upHandler: ((btn: number) => void) | null = null;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(1000);
    vi.clearAllMocks();
    stateValues = [];
    stateIdx = 0;
    refValues = [];
    refIdx = 0;
    effectCleanups = [];
    runEffectsInTest = true;
    downHandler = null;
    upHandler = null;

    vi.stubGlobal("window", {
      FocusNavController: {
        m_rgGamepadInputSources: [
          {
            RegisterForGamepadButtonDown: vi.fn((fn: (btn: number) => void) => {
              downHandler = fn;
              return { Unregister: vi.fn() };
            }),
            RegisterForGamepadButtonUp: vi.fn((fn: (btn: number) => void) => {
              upHandler = fn;
              return { Unregister: vi.fn() };
            }),
          },
        ],
      },
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    });
    vi.stubGlobal("document", { activeElement: { tagName: "DIV" } });
    vi.stubGlobal("navigator", { getGamepads: vi.fn(() => []) });
    vi.stubGlobal("requestAnimationFrame", vi.fn(() => 1));
    vi.stubGlobal("cancelAnimationFrame", vi.fn());
  });

  afterEach(() => {
    for (const cleanup of effectCleanups) cleanup();
    effectCleanups = [];
    runEffectsInTest = false;
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("uses +-15000ms smart-skip on L2/R2 when isSpokenContent is true", () => {
    const closeModal = vi.fn();
    DeckifyExpandedModal({ closeModal });
    stateValues[0] = "now_playing";
    stateValues[1] = {
      is_playing: true,
      position_ms: 25000,
      duration_ms: 600000,
      track: {
        id: "ep-1",
        name: "Podcast Episode",
        artist: "Show Host",
        uri: "spotify:episode:ep-1",
        duration_ms: 600000,
        media_type: "episode",
      },
      settings: { trigger_nav_enabled: true, trigger_seek_seconds: 10 },
    };

    stateIdx = 0;
    refIdx = 0;
    for (const cleanup of effectCleanups) cleanup();
    effectCleanups = [];
    DeckifyExpandedModal({ closeModal });

    mockScrubTo.mockClear();
    downHandler!(8); // R2 -> +15000ms (25000 + 15000 = 40000)
    upHandler!(8);
    expect(mockScrubTo).toHaveBeenCalledWith(40000);

    vi.advanceTimersByTime(SEEK_ACCUMULATION_WINDOW_MS + 350);
    mockScrubTo.mockClear();
    downHandler!(7); // L2 -> -15000ms (25000 - 15000 = 10000)
    upHandler!(7);
    expect(mockScrubTo).toHaveBeenCalledWith(10000);
  });

  it("calls set_playback_speed RPC via handleSetPlaybackSpeed and handles unsupported_backend", async () => {
    vi.useRealTimers();
    runEffectsInTest = false;
    const closeModal = vi.fn();
    const tree = DeckifyExpandedModal({ closeModal });
    const nowPlayingNode = findNodes(tree, (n) => n.type === NowPlayingTab)[0];
    expect(nowPlayingNode).toBeDefined();

    await nowPlayingNode.props.onSetPlaybackSpeed(1.5);
    expect(mockSetPlaybackSpeed).toHaveBeenCalledWith(1.5);

    mockSetPlaybackSpeed.mockResolvedValueOnce({ ok: false, unsupported_backend: true });
    await nowPlayingNode.props.onSetPlaybackSpeed(2.0);
    expect(stateValues).toContain("Playback speed requires the Official Spotify Client engine.");
  });

  it("calls get_show_episodes and drills down to episodes mode via handleOpenShow", async () => {
    vi.useRealTimers();
    runEffectsInTest = false;
    mockGetShowEpisodes.mockResolvedValueOnce({
      ok: true,
      episodes: [
        { id: "ep-10", name: "Episode 10", uri: "spotify:episode:ep-10", duration_ms: 300000 },
      ],
    });
    const closeModal = vi.fn();
    DeckifyExpandedModal({ closeModal });
    stateValues[0] = "episodes";

    stateIdx = 0;
    refIdx = 0;
    const podcastsTree = DeckifyExpandedModal({ closeModal });
    const podcastsNode = findNodes(
      podcastsTree,
      (n) => n.type === PodcastsTab && typeof n.props?.onOpenShow === "function"
    )[0];
    expect(podcastsNode).toBeDefined();

    await podcastsNode.props.onOpenShow({ id: "show-1", name: "Tech Talk", publisher: "Net" });

    expect(mockGetShowEpisodes).toHaveBeenCalledWith("show-1", 0);
    expect(stateValues[0]).toBe("episodes");

    stateIdx = 0;
    refIdx = 0;
    const episodesTree = DeckifyExpandedModal({ closeModal });
    const episodesPodcastNode = findNodes(episodesTree, (n) => n.type === PodcastsTab)[0];
    expect(episodesPodcastNode.props.activeShow.id).toBe("show-1");
    expect(episodesPodcastNode.props.showEpisodes).toHaveLength(1);
    expect(episodesPodcastNode.props.showEpisodes[0].id).toBe("ep-10");
  });

  it("auto-shows onboarding only when status is loaded, onboarding_completed is falsy, and unauthenticated", () => {
    expect(shouldAutoShowOnboarding(null)).toBe(false);
    expect(shouldAutoShowOnboarding(undefined)).toBe(false);
    expect(shouldAutoShowOnboarding({ authenticated: false, settings: { onboarding_completed: true } } as any)).toBe(false);
    expect(shouldAutoShowOnboarding({ authenticated: true, settings: { onboarding_completed: false } } as any)).toBe(false);
    expect(shouldAutoShowOnboarding({ authenticated: true } as any)).toBe(false);
    expect(shouldAutoShowOnboarding({ authenticated: false, settings: {} } as any)).toBe(true);
    expect(shouldAutoShowOnboarding({ authenticated: false, settings: { onboarding_completed: false } } as any)).toBe(true);
  });
});

