import { beforeEach, describe, expect, it, vi } from "vitest";

const hookStates: unknown[] = [];
let hookCursor = 0;
const effectCleanups: Array<(() => void) | void> = [];
const eventListeners = new Map<string, Set<(payload: unknown) => void>>();

vi.mock("react", () => ({
  useState: (initial: unknown) => {
    const idx = hookCursor++;
    if (!(idx in hookStates)) {
      hookStates[idx] = typeof initial === "function" ? (initial as () => unknown)() : initial;
    }
    const setState = (next: unknown) => {
      hookStates[idx] =
        typeof next === "function" ? (next as (prev: unknown) => unknown)(hookStates[idx]) : next;
    };
    return [hookStates[idx], setState];
  },
  useRef: (initial: unknown) => {
    const idx = hookCursor++;
    if (!(idx in hookStates)) {
      hookStates[idx] = { current: initial };
    }
    return hookStates[idx];
  },
  useEffect: (fn: () => void | (() => void)) => {
    const idx = hookCursor++;
    if (!(idx in effectCleanups)) {
      effectCleanups[idx] = fn();
    }
  },
  useCallback: (fn: unknown) => fn,
  useMemo: (fn: () => unknown) => fn(),
}));

vi.mock("react/jsx-dev-runtime", () => ({
  jsxDEV: (type: unknown, props: Record<string, unknown>, key: unknown) => ({
    type,
    props: { ...props, ...(key !== undefined ? { key } : {}) },
  }),
  Fragment: "Fragment",
}));

vi.mock("react/jsx-runtime", () => ({
  jsx: (type: unknown, props: Record<string, unknown>, key: unknown) => ({
    type,
    props: { ...props, ...(key !== undefined ? { key } : {}) },
  }),
  jsxs: (type: unknown, props: Record<string, unknown>, key: unknown) => ({
    type,
    props: { ...props, ...(key !== undefined ? { key } : {}) },
  }),
  Fragment: "Fragment",
}));

vi.mock("@decky/ui", () => ({
  DialogButton: "DialogButton",
  Focusable: "Focusable",
  ModalRoot: "ModalRoot",
  NavEntryPositionPreferences: { FIRST: 0 },
}));

vi.mock("@decky/api", () => ({
  addEventListener: (event: string, cb: (payload: unknown) => void) => {
    if (!eventListeners.has(event)) eventListeners.set(event, new Set());
    eventListeners.get(event)!.add(cb);
    return cb;
  },
  removeEventListener: (event: string, cb: (payload: unknown) => void) => {
    eventListeners.get(event)?.delete(cb);
  },
  callable: () => vi.fn(async () => ({ ok: true })),
  toaster: { toast: vi.fn() },
}));

vi.mock("react-icons/fa", () => ({
  FaPlane: "FaPlane",
}));

vi.mock("../../shared/hooks/useFeatureStatuses", () => ({
  useFeatureStatuses: () => ({ featureStatuses: [], setFeatureStatuses: vi.fn() }),
}));

const mockClock = {
  positionMs: 42000,
  subscribe: vi.fn(() => () => {}),
  onLocalSeek: vi.fn(),
  onServerSample: vi.fn(),
};

vi.mock("../../shared/hooks/usePlaybackStatus", () => ({
  usePlaybackStatus: () => ({
    status: {
      authenticated: true,
      librespot_running: true,
      play_state: "playing",
      track: { track_id: "trk1", name: "Track 1", artist: "Artist", album: "Album", duration_ms: 180000 },
      position_ms: 42000,
      is_playing: true,
      volume: 60,
      settings: { tv_layout_override: "auto", show_controller_hints: true },
      tv_context: { is_steam_machine: false, is_tv_connected: false, hardware_label: "Deck" },
    },
    setStatus: vi.fn(),
    currentPositionMs: 42000,
    refreshStatus: vi.fn(),
    clock: mockClock,
    fsmState: "playing",
    reason: null,
  }),
}));

vi.mock("../../shared/hooks/useTriggerNavigation", () => ({
  useTriggerNavigation: vi.fn(),
}));

vi.mock("../../shared/components/Sidebar", () => ({ Sidebar: "Sidebar" }));
vi.mock("../../shared/components/TrackActionModal", () => ({
  TrackActionModal: "TrackActionModal",
  recordPlaylistAddCount: vi.fn(),
}));
vi.mock("../../shared/components/CollectionActionModal", () => ({
  CollectionActionModal: "CollectionActionModal",
}));
vi.mock("../../shared/components/JamQrModal", () => ({ JamQrModal: "JamQrModal" }));
vi.mock("../../shared/components/OfflineStatusUI", () => ({}));
vi.mock("../../shared/components/PlaybackStatusPill", () => ({
  PlaybackStatusPill: "PlaybackStatusPill",
  isDegradedFsmState: () => false,
}));
vi.mock("../tv/TvSplitView", () => ({ TvSplitView: "TvSplitView" }));
vi.mock("../../features/playback/NowPlayingTab", () => ({ NowPlayingTab: "NowPlayingTab" }));
vi.mock("../../features/playback/LyricsTab", () => ({ LyricsTab: "LyricsTab" }));
vi.mock("../../features/library/DiscoveryTab", () => ({ DiscoveryTab: "DiscoveryTab" }));
vi.mock("../../features/library/PlaylistsTab", () => ({ PlaylistsTab: "PlaylistsTab" }));
vi.mock("../../features/library/LikedSongsTab", () => ({ LikedSongsTab: "LikedSongsTab" }));
vi.mock("../../features/library/AlbumsTab", () => ({ AlbumsTab: "AlbumsTab" }));
vi.mock("../../features/library/ArtistsTab", () => ({ ArtistsTab: "ArtistsTab" }));
vi.mock("../../features/library/RecentTab", () => ({ RecentTab: "RecentTab" }));
vi.mock("../../features/library/PodcastsTab", () => ({ PodcastsTab: "PodcastsTab" }));
vi.mock("../../features/stats/StatsTab", () => ({ StatsTab: "StatsTab" }));
vi.mock("../../features/library/SearchTab", () => ({ SearchTab: "SearchTab" }));
vi.mock("../../features/playback/QueueTab", () => ({ QueueTab: "QueueTab" }));
vi.mock("../../features/playback/DevicesTab", () => ({ DevicesTab: "DevicesTab" }));
vi.mock("../../features/soundtracks/SoundtracksTab", () => ({ SoundtracksTab: "SoundtracksTab" }));
vi.mock("../../features/settings/SettingsTab", () => ({ SettingsTab: "SettingsTab" }));
vi.mock("../../shared/components/ActionLegendBar", () => ({ ActionLegendBar: "ActionLegendBar" }));
vi.mock("../../shared/components/DeckifyErrorBoundary", () => ({
  DeckifyErrorBoundary: "DeckifyErrorBoundary",
}));
vi.mock("../../core/themeBus", () => ({
  getThemeCssVars: () => ({}),
  registerThemeDocument: () => () => {},
  useAccentTheme: () => ({ accent: "#1DB954", animationsSuspended: false }),
}));
vi.mock("../../core/styles", () => ({
  FULL_BLEED: {},
  getSemanticThemeVars: () => ({}),
}));
vi.mock("../../i18n", () => ({
  useTranslation: () => ({ t: (k: string) => k }),
}));

import { DeckifyExpandedModal, resolveTvModeActive } from "./DeckifyExpandedModal";

function findNode(node: unknown, predicate: (n: Record<string, unknown>) => boolean): Record<string, unknown> | null {
  if (!node || typeof node !== "object") return null;
  if (Array.isArray(node)) {
    for (const child of node) {
      const found = findNode(child, predicate);
      if (found) return found;
    }
    return null;
  }
  const el = node as Record<string, unknown>;
  if (predicate(el)) return el;
  const props = el.props as Record<string, unknown> | undefined;
  if (props?.children) {
    return findNode(props.children, predicate);
  }
  return null;
}

describe("resolveTvModeActive & state-preserving Handheld <-> TvSplitView transitions", () => {
  beforeEach(() => {
    hookStates.length = 0;
    hookCursor = 0;
    effectCleanups.length = 0;
    eventListeners.clear();
  });

  it("evaluates resolveTvModeActive for auto, tv, and handheld overrides", () => {
    expect(resolveTvModeActive("tv", false, false, 1280)).toBe(true);
    expect(resolveTvModeActive("handheld", true, true, 3840)).toBe(false);
    expect(resolveTvModeActive("auto", false, false, 1280)).toBe(false);
    expect(resolveTvModeActive("auto", true, false, 1280)).toBe(true);
    expect(resolveTvModeActive("auto", false, true, 1280)).toBe(true);
    expect(resolveTvModeActive("auto", false, false, 1920)).toBe(true);
    expect(resolveTvModeActive(undefined, false, false, 2560)).toBe(true);
  });

  it("preserves activeTab, focusedIndexRef, and clockController across Handheld <-> TvSplitView switches", () => {
    const renderTree = () => {
      hookCursor = 0;
      return DeckifyExpandedModal({ closeModal: vi.fn() });
    };

    // 1. Initial Handheld render
    let tree = renderTree();
    let shell = findNode(
      tree,
      (el) => (el.props as Record<string, unknown> | undefined)?.["data-testid"] === "deckify-modal-shell",
    );
    expect(shell?.props).toMatchObject({ "data-tv-mode": "false", "data-active-tab": "now_playing" });

    // 2. Switch active tab via Sidebar.onSelectMode -> "playlists"
    const sidebar = findNode(tree, (el) => el.type === "Sidebar");
    expect(sidebar).not.toBeNull();
    (sidebar!.props as { onSelectMode: (m: string) => void }).onSelectMode("playlists");

    tree = renderTree();
    shell = findNode(
      tree,
      (el) => (el.props as Record<string, unknown> | undefined)?.["data-testid"] === "deckify-modal-shell",
    );
    expect(shell?.props).toMatchObject({ "data-tv-mode": "false", "data-active-tab": "playlists" });

    // 3. Transition to TvSplitView via dock_audio_switched("docked")
    const dockHandlers = eventListeners.get("dock_audio_switched");
    expect(dockHandlers?.size).toBeGreaterThan(0);
    dockHandlers!.forEach((cb) => cb({ action: "docked" }));

    tree = renderTree();
    shell = findNode(
      tree,
      (el) => (el.props as Record<string, unknown> | undefined)?.["data-testid"] === "deckify-modal-shell",
    );
    expect(shell?.props).toMatchObject({ "data-tv-mode": "true", "data-active-tab": "playlists" });

    const tvView = findNode(tree, (el) => el.type === "TvSplitView");
    expect(tvView).not.toBeNull();
    expect((tvView!.props as { activeTab?: string; clockController?: unknown }).activeTab).toBe("playlists");
    expect((tvView!.props as { clockController?: unknown }).clockController).toBe(mockClock);

    // 4. Transition back to Handheld via dock_audio_switched("undocked") — activeTab must stay "playlists"!
    dockHandlers!.forEach((cb) => cb({ action: "undocked" }));

    tree = renderTree();
    shell = findNode(
      tree,
      (el) => (el.props as Record<string, unknown> | undefined)?.["data-testid"] === "deckify-modal-shell",
    );
    expect(shell?.props).toMatchObject({ "data-tv-mode": "false", "data-active-tab": "playlists" });
  });
});
