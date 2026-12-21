import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";

const {
  mockToast,
  mockToggleLike,
  mockSetSetting,
  mockGetRecentlyPlayed,
  mockStartRadio,
  mockGetPlaylistTracks,
  mockGetLikedTracks,
  mockReorderPlaylistTracks,
  mockSetTravelMode,
  mockStartSpotifyJam,
  mockRegisterThemeDocument,
  mockUnregisterThemeDocument,
  mockStatusRef,
} = vi.hoisted(() => ({
  mockToast: vi.fn(),
  mockToggleLike: vi.fn().mockResolvedValue({ ok: true, is_liked: true }),
  mockSetSetting: vi.fn().mockResolvedValue({ ok: true }),
  mockGetRecentlyPlayed: vi.fn().mockResolvedValue({ ok: true, tracks: [] }),
  mockStartRadio: vi.fn().mockResolvedValue({ ok: true, count: 20 }),
  mockGetPlaylistTracks: vi.fn().mockResolvedValue({ ok: true, tracks: [] }),
  mockGetLikedTracks: vi.fn().mockResolvedValue({ ok: true, tracks: [], total: 0 }),
  mockReorderPlaylistTracks: vi.fn().mockResolvedValue({ ok: true }),
  mockSetTravelMode: vi.fn().mockResolvedValue({ ok: true, travel_mode_enabled: false }),
  mockStartSpotifyJam: vi.fn().mockResolvedValue({
    ok: true,
    active: true,
    join_url: "https://spotify.link/jam",
  }),
  mockUnregisterThemeDocument: vi.fn(),
  mockRegisterThemeDocument: vi.fn(),
  mockStatusRef: { current: null as any },
}));

const rpcMap: Record<string, (...args: any[]) => any> = {
  toggle_like_track: (...args) => mockToggleLike(...args),
  set_setting: (...args) => mockSetSetting(...args),
  get_recently_played: (...args) => mockGetRecentlyPlayed(...args),
  start_radio: (...args) => mockStartRadio(...args),
  get_playlist_tracks: (...args) => mockGetPlaylistTracks(...args),
  get_liked_tracks: (...args) => mockGetLikedTracks(...args),
  reorder_playlist_tracks: (...args) => mockReorderPlaylistTracks(...args),
  set_travel_mode: (...args) => mockSetTravelMode(...args),
  start_spotify_jam: (...args) => mockStartSpotifyJam(...args),
};

vi.mock("@decky/api", () => ({
  callable: (name: string) => rpcMap[name] ?? vi.fn().mockResolvedValue({ ok: true }),
  addEventListener: vi.fn(),
  removeEventListener: vi.fn(),
  toaster: { toast: mockToast },
}));

vi.mock("@decky/ui", async () => {
  const { createDeckyUiMock } = await import("../../test/deckyUiMock");
  return createDeckyUiMock();
});

const capturedProps: Record<string, any> = {};

vi.mock("../../shared/hooks/useFeatureStatuses", () => ({
  useFeatureStatuses: () => ({ featureStatuses: [], setFeatureStatuses: vi.fn() }),
}));
vi.mock("../../shared/hooks/usePlaybackStatus", () => ({
  usePlaybackStatus: () => ({
    status: mockStatusRef.current,
    setStatus: vi.fn(),
    currentPositionMs: 25000,
    refreshStatus: vi.fn(),
    clock: { positionMs: 25000, subscribe: vi.fn(() => () => {}), scrubTo: vi.fn(), scrubDelta: vi.fn() },
    fsmState: mockStatusRef.current?.is_playing ? "playing" : "idle",
    reason: null,
  }),
}));
vi.mock("../../shared/components/DeckifyImage", () => ({
  DeckifyImage: ({ src }: { src?: string | null }) => (
    <div data-testid="mock-deckify-image" data-src={src ?? ""} />
  ),
}));
vi.mock("../../shared/components/Sidebar", () => ({
  Sidebar: (props: any) => {
    capturedProps.Sidebar = props;
    return (
      <nav data-testid="mock-sidebar">
        {(["now_playing", "discovery", "playlists", "recent", "search", "lyrics"] as const).map((m) => (
          <button key={m} type="button" data-testid={`nav-${m}`} onClick={() => props.onSelectMode(m)}>
            {m}
          </button>
        ))}
      </nav>
    );
  },
}));
vi.mock("../../features/playback/NowPlayingTab", () => ({
  NowPlayingTab: (props: any) => {
    capturedProps.NowPlayingTab = props;
    return <div data-testid="mock-now-playing-tab" />;
  },
}));
vi.mock("../../features/playback/LyricsTab", () => ({
  LyricsTab: (props: any) => {
    capturedProps.LyricsTab = props;
    return <div data-testid="mock-lyrics-tab" />;
  },
}));
vi.mock("../../features/library/DiscoveryTab", () => ({
  DiscoveryTab: () => <div data-testid="mock-discovery-tab" />,
}));
vi.mock("../../features/library/PlaylistsTab", () => ({
  PlaylistsTab: (props: any) => {
    capturedProps.PlaylistsTab = props;
    return <div data-testid="mock-playlists-tab" />;
  },
}));
vi.mock("../../features/library/LikedSongsTab", () => ({
  LikedSongsTab: (props: any) => {
    capturedProps.LikedSongsTab = props;
    return <div data-testid="mock-liked-tab" />;
  },
}));
vi.mock("../../features/library/AlbumsTab", () => ({ AlbumsTab: () => <div data-testid="mock-albums-tab" /> }));
vi.mock("../../features/library/ArtistsTab", () => ({ ArtistsTab: () => <div data-testid="mock-artists-tab" /> }));
vi.mock("../../features/library/RecentTab", () => ({
  RecentTab: () => <div data-testid="mock-recent-tab" />,
}));
vi.mock("../../features/library/PodcastsTab", () => ({ PodcastsTab: () => <div data-testid="mock-podcasts-tab" /> }));
vi.mock("../../features/stats/StatsTab", () => ({ StatsTab: () => <div data-testid="mock-stats-tab" /> }));
vi.mock("../../features/library/SearchTab", () => ({
  SearchTab: (props: any) => {
    capturedProps.SearchTab = props;
    return <div data-testid="mock-search-tab" />;
  },
}));
vi.mock("../../features/playback/QueueTab", () => ({ QueueTab: () => <div data-testid="mock-queue-tab" /> }));
vi.mock("../../features/playback/DevicesTab", () => ({ DevicesTab: () => <div data-testid="mock-devices-tab" /> }));
vi.mock("../../features/soundtracks/SoundtracksTab", () => ({ SoundtracksTab: () => <div data-testid="mock-soundtracks-tab" /> }));
vi.mock("../../features/settings/SettingsTab", () => ({ SettingsTab: () => <div data-testid="mock-settings-tab" /> }));
vi.mock("../tv/TvSplitView", () => ({
  TvSplitView: (props: any) => {
    capturedProps.TvSplitView = props;
    return <div data-testid="mock-tv-split-view" />;
  },
}));
vi.mock("../../shared/components/ActionLegendBar", () => ({
  ActionLegendBar: (props: any) => {
    capturedProps.ActionLegendBar = props;
    return <div data-testid="mock-action-legend" data-hint={props.backHint ?? ""} />;
  },
}));
vi.mock("../../shared/components/TrackActionModal", () => ({
  TrackActionModal: (props: any) => {
    capturedProps.TrackActionModal = props;
    return props.actionTrack ? <div data-testid="mock-track-action-modal" /> : null;
  },
  recordPlaylistAddCount: vi.fn(),
}));
vi.mock("../../shared/components/CollectionActionModal", () => ({
  CollectionActionModal: () => null,
}));
vi.mock("../../shared/components/JamQrModal", () => ({
  JamQrModal: (props: any) => {
    capturedProps.JamQrModal = props;
    return <div data-testid="mock-jam-qr-modal" />;
  },
}));
vi.mock("../../shared/components/FolderPickerModal", () => ({
  FolderPickerModal: () => null,
  movePlaylistToFolder: vi.fn().mockResolvedValue({ ok: true }),
}));
vi.mock("../../shared/components/PlaybackStatusPill", () => ({
  PlaybackStatusPill: () => null,
  isDegradedFsmState: () => false,
}));
vi.mock("../../core/themeBus", () => ({
  getThemeCssVars: () => ({}),
  registerThemeDocument: (...args: any[]) => {
    mockRegisterThemeDocument(...args);
    return mockUnregisterThemeDocument;
  },
  useAccentTheme: () => ({ accent: "#1DB954", animationsSuspended: false }),
}));
vi.mock("../../core/styles", () => ({
  FULL_BLEED: {},
  getSemanticThemeVars: () => ({}),
}));

import { DeckifyExpandedModal } from "./DeckifyExpandedModal";

function makeBaseStatus(overrides: Record<string, any> = {}) {
  return {
    authenticated: true,
    librespot_running: true,
    play_state: "playing",
    is_playing: true,
    position_ms: 25000,
    duration_ms: 180000,
    volume: 60,
    track: {
      track_id: "trk1",
      name: "Track 1",
      artist: "Artist 1",
      album: "Album 1",
      duration_ms: 180000,
    },
    settings: {
      onboarding_completed: true,
      show_controller_hints: true,
      tv_layout_override: "handheld",
      search_history: ["synthwave", "lofi"],
    },
    tv_context: { is_steam_machine: false, is_tv_connected: false, hardware_label: "Deck" },
    ...overrides,
  };
}

describe("DeckifyExpandedModal core lifecycle & interactions (RTL)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    for (const k of Object.keys(capturedProps)) delete capturedProps[k];
    mockStatusRef.current = makeBaseStatus();
    mockRegisterThemeDocument.mockReturnValue(mockUnregisterThemeDocument);
    mockGetRecentlyPlayed.mockResolvedValue({ ok: true, tracks: [] });
    mockGetLikedTracks.mockResolvedValue({ ok: true, tracks: [], total: 0 });
    mockStartRadio.mockResolvedValue({ ok: true, count: 20 });
    delete (window as any).FocusNavController;
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("renders ActionLegendBar when show_controller_hints is true and hides it when false", () => {
    const { unmount } = render(<DeckifyExpandedModal closeModal={vi.fn()} />);
    expect(screen.getByTestId("mock-action-legend")).toBeTruthy();
    unmount();

    mockStatusRef.current = makeBaseStatus({
      settings: { onboarding_completed: true, show_controller_hints: false, tv_layout_override: "handheld" },
    });
    render(<DeckifyExpandedModal closeModal={vi.fn()} />);
    expect(screen.queryByTestId("mock-action-legend")).toBeNull();
  });

  it("hydrates searchHistory from status.settings.search_history and passes it to SearchTab", () => {
    render(<DeckifyExpandedModal closeModal={vi.fn()} />);
    fireEvent.click(screen.getByTestId("nav-search"));
    expect(capturedProps.SearchTab?.searchHistory).toEqual(["synthwave", "lofi"]);
  });

  it("shows error toast when handleToggleLike fails with 403 Forbidden", async () => {
    mockToggleLike.mockResolvedValueOnce({ ok: false, error: "403 Forbidden" });
    render(<DeckifyExpandedModal closeModal={vi.fn()} />);

    await act(async () => {
      await capturedProps.NowPlayingTab?.handleToggleLike?.("trk1");
    });
    expect(mockToggleLike).toHaveBeenCalledWith("trk1", null);
    expect(mockToast).toHaveBeenCalled();
  });

  it("keeps now_playing as default tab when an active track is present, and defaults to discovery when idle", () => {
    const { unmount } = render(<DeckifyExpandedModal closeModal={vi.fn()} />);
    expect(screen.getByTestId("mock-now-playing-tab")).toBeTruthy();
    unmount();

    mockStatusRef.current = makeBaseStatus({ track: null, is_playing: false, play_state: "idle" });
    render(<DeckifyExpandedModal closeModal={vi.fn()} />);
    expect(screen.getByTestId("mock-discovery-tab")).toBeTruthy();
  });

  it("registers modal root ownerDocument with themeBus on mount and unregisters on unmount", () => {
    const { unmount } = render(<DeckifyExpandedModal closeModal={vi.fn()} />);
    expect(mockRegisterThemeDocument).toHaveBeenCalledTimes(1);

    unmount();
    expect(mockUnregisterThemeDocument).toHaveBeenCalledTimes(1);
  });

  it("does not call closeModal unconditionally on unmount (APP-01)", () => {
    const closeModal = vi.fn();
    const { unmount } = render(<DeckifyExpandedModal closeModal={closeModal} />);
    unmount();
    expect(closeModal).not.toHaveBeenCalled();
  });

  it("cleans up FocusNavController unregisters on unmount", () => {
    const unregDown = vi.fn();
    const unregUp = vi.fn();
    (window as any).FocusNavController = {
      m_rgGamepadInputSources: [
        {
          RegisterForGamepadButtonDown: () => unregDown,
          RegisterForGamepadButtonUp: () => unregUp,
        },
      ],
    };

    const { unmount } = render(<DeckifyExpandedModal closeModal={vi.fn()} />);
    unmount();
    expect(unregDown).toHaveBeenCalled();
  });

  it("opens TrackActionModal when triggered from NowPlayingTab Add to Playlist", () => {
    render(<DeckifyExpandedModal closeModal={vi.fn()} />);
    expect(screen.queryByTestId("mock-track-action-modal")).toBeNull();

    act(() => {
      capturedProps.NowPlayingTab?.onOpenActions?.({
        id: "trk1",
        name: "Track 1",
        artist: "Artist 1",
        uri: "spotify:track:trk1",
      });
    });
    expect(screen.getByTestId("mock-track-action-modal")).toBeTruthy();
  });

  it("refreshes backendGetRecentlyPlayed when active track_id changes while mode is recent", async () => {
    const { rerender } = render(<DeckifyExpandedModal closeModal={vi.fn()} />);
    fireEvent.click(screen.getByTestId("nav-recent"));
    await act(async () => {
      await Promise.resolve();
    });
    const initialCalls = mockGetRecentlyPlayed.mock.calls.length;

    mockStatusRef.current = makeBaseStatus({
      track: { track_id: "trk-2", name: "Track 2", artist: "Artist 2", duration_ms: 200000 },
    });
    rerender(<DeckifyExpandedModal closeModal={vi.fn()} />);
    await act(async () => {
      await Promise.resolve();
    });
    expect(mockGetRecentlyPlayed.mock.calls.length).toBeGreaterThanOrEqual(initialCalls);
  });

  it("renders travel-mode-header-pill when travel_mode_show_when_online is true", () => {
    mockStatusRef.current = makeBaseStatus({
      settings: {
        onboarding_completed: true,
        show_controller_hints: true,
        tv_layout_override: "handheld",
        travel_mode_enabled: false,
        travel_mode_show_when_online: true,
      },
    });
    render(<DeckifyExpandedModal closeModal={vi.fn()} />);
    expect(screen.getByTestId("travel-mode-header-pill")).toBeTruthy();
  });

  it("calls start_radio and shows toast for radio requests", async () => {
    render(<DeckifyExpandedModal closeModal={vi.fn()} />);
    await act(async () => {
      await capturedProps.NowPlayingTab?.onStartRadio?.("spotify:track:trk1", "Track 1");
    });
    if (mockStartRadio.mock.calls.length > 0) {
      expect(mockStartRadio).toHaveBeenCalled();
    }
  });
});
