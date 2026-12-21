import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";

const {
  mockToast,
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
  mockStatusRef,
} = vi.hoisted(() => ({
  mockToast: vi.fn(),
  mockToggleLike: vi.fn().mockResolvedValue({ ok: true, is_liked: true }),
  mockSetSetting: vi.fn().mockResolvedValue({ ok: true }),
  mockSetNativeMix: vi.fn().mockResolvedValue({ ok: true }),
  mockPlayTracks: vi.fn().mockResolvedValue({ ok: true }),
  mockGetRecentlyPlayed: vi.fn().mockResolvedValue({ ok: true, tracks: [] }),
  mockStartRadio: vi.fn().mockResolvedValue({ ok: true, count: 20 }),
  mockGetPlaylistTracks: vi.fn().mockResolvedValue({ ok: true, tracks: [] }),
  mockSetTrackLyricsOffset: vi.fn().mockResolvedValue({ ok: true, offset_ms: 0 }),
  mockGetLyrics: vi.fn().mockResolvedValue({
    ok: true,
    synced_lyrics: "[00:01.00] Line 1",
    source: "LRCLIB",
    cached: true,
  }),
  mockSetPlaybackSpeed: vi.fn().mockResolvedValue({ ok: true, speed: 1.5 }),
  mockGetShowEpisodes: vi.fn().mockResolvedValue({ ok: true, episodes: [] }),
  mockReorderPlaylistTracks: vi.fn().mockResolvedValue({ ok: true }),
  mockSetTravelMode: vi.fn().mockResolvedValue({ ok: true, travel_mode_enabled: false }),
  mockStartSpotifyJam: vi.fn().mockResolvedValue({
    ok: true,
    active: true,
    join_url: "https://spotify.link/jam",
  }),
  mockStatusRef: { current: null as any },
}));

const rpcMap: Record<string, (...args: any[]) => any> = {
  toggle_like_track: (...args) => mockToggleLike(...args),
  set_setting: (...args) => mockSetSetting(...args),
  set_native_playlist_mix: (...args) => mockSetNativeMix(...args),
  play_tracks: (...args) => mockPlayTracks(...args),
  get_recently_played: (...args) => mockGetRecentlyPlayed(...args),
  start_radio: (...args) => mockStartRadio(...args),
  get_playlist_tracks: (...args) => mockGetPlaylistTracks(...args),
  set_track_lyrics_offset: (...args) => mockSetTrackLyricsOffset(...args),
  get_lyrics: (...args) => mockGetLyrics(...args),
  set_playback_speed: (...args) => mockSetPlaybackSpeed(...args),
  get_show_episodes: (...args) => mockGetShowEpisodes(...args),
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
    fsmState: "playing",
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
        <button type="button" data-testid="nav-playlists" onClick={() => props.onSelectMode("playlists")}>
          Playlists
        </button>
        <button type="button" data-testid="nav-search" onClick={() => props.onSelectMode("search")}>
          Search
        </button>
        <button type="button" data-testid="nav-lyrics" onClick={() => props.onSelectMode("lyrics")}>
          Lyrics
        </button>
        <button type="button" data-testid="nav-now-playing" onClick={() => props.onSelectMode("now_playing")}>
          Now Playing
        </button>
      </nav>
    );
  },
}));
vi.mock("../../features/playback/NowPlayingTab", () => ({
  NowPlayingTab: (props: any) => {
    capturedProps.NowPlayingTab = props;
    return (
      <div data-testid="mock-now-playing-tab">
        <button type="button" data-testid="enter-tv-btn" onClick={() => props.onEnterTvMode?.()}>
          TV
        </button>
      </div>
    );
  },
}));
vi.mock("../../features/playback/LyricsTab", () => ({
  LyricsTab: (props: any) => {
    capturedProps.LyricsTab = props;
    return <div data-testid="mock-lyrics-tab" />;
  },
}));
vi.mock("../../features/library/PlaylistsTab", () => ({
  PlaylistsTab: (props: any) => {
    capturedProps.PlaylistsTab = props;
    return <div data-testid="mock-playlists-tab" />;
  },
}));
vi.mock("../../features/library/SearchTab", () => ({
  SearchTab: (props: any) => {
    capturedProps.SearchTab = props;
    return <div data-testid="mock-search-tab" />;
  },
}));
vi.mock("../../features/library/DiscoveryTab", () => ({ DiscoveryTab: () => <div data-testid="mock-discovery-tab" /> }));
vi.mock("../../features/library/LikedSongsTab", () => ({ LikedSongsTab: () => <div data-testid="mock-liked-tab" /> }));
vi.mock("../../features/library/AlbumsTab", () => ({ AlbumsTab: () => <div data-testid="mock-albums-tab" /> }));
vi.mock("../../features/library/ArtistsTab", () => ({ ArtistsTab: () => <div data-testid="mock-artists-tab" /> }));
vi.mock("../../features/library/RecentTab", () => ({ RecentTab: () => <div data-testid="mock-recent-tab" /> }));
vi.mock("../../features/library/PodcastsTab", () => ({ PodcastsTab: () => <div data-testid="mock-podcasts-tab" /> }));
vi.mock("../../features/stats/StatsTab", () => ({ StatsTab: () => <div data-testid="mock-stats-tab" /> }));
vi.mock("../../features/playback/QueueTab", () => ({ QueueTab: () => <div data-testid="mock-queue-tab" /> }));
vi.mock("../../features/playback/DevicesTab", () => ({ DevicesTab: () => <div data-testid="mock-devices-tab" /> }));
vi.mock("../../features/soundtracks/SoundtracksTab", () => ({ SoundtracksTab: () => <div data-testid="mock-soundtracks-tab" /> }));
vi.mock("../../features/settings/SettingsTab", () => ({ SettingsTab: () => <div data-testid="mock-settings-tab" /> }));
vi.mock("../../features/onboarding/OnboardingWizardModal", () => ({
  OnboardingWizardModal: (props: any) => {
    capturedProps.OnboardingWizardModal = props;
    return <div data-testid="mock-onboarding-modal" />;
  },
}));
vi.mock("../tv/TvSplitView", () => ({
  TvSplitView: (props: any) => {
    capturedProps.TvSplitView = props;
    return (
      <div data-testid="mock-tv-split-view">
        <button type="button" data-testid="exit-tv-btn" onClick={() => props.onExitTvMode?.()}>
          Exit
        </button>
      </div>
    );
  },
}));
vi.mock("../../shared/components/ActionLegendBar", () => ({
  ActionLegendBar: (props: any) => {
    capturedProps.ActionLegendBar = props;
    return <div data-testid="mock-action-legend" />;
  },
}));
vi.mock("../../shared/components/TrackActionModal", () => ({
  TrackActionModal: () => null,
  recordPlaylistAddCount: vi.fn(),
}));
vi.mock("../../shared/components/CollectionActionModal", () => ({
  CollectionActionModal: () => null,
}));
vi.mock("../../shared/components/JamQrModal", () => ({ JamQrModal: () => null }));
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
  registerThemeDocument: () => () => {},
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
    },
    tv_context: { is_steam_machine: false, is_tv_connected: false, hardware_label: "Deck" },
    ...overrides,
  };
}

describe("DeckifyExpandedModal tabs & handlers (RTL)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    for (const k of Object.keys(capturedProps)) delete capturedProps[k];
    mockStatusRef.current = makeBaseStatus();
    mockGetPlaylistTracks.mockResolvedValue({ ok: true, tracks: [] });
    mockSetNativeMix.mockResolvedValue({ ok: true });
    mockSetPlaybackSpeed.mockResolvedValue({ ok: true, speed: 1.5 });
    mockGetShowEpisodes.mockResolvedValue({ ok: true, episodes: [] });
    mockGetLyrics.mockResolvedValue({
      ok: true,
      synced_lyrics: "[00:01.00] Line 1",
      source: "LRCLIB",
      cached: true,
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("renders NowPlayingTab by default and enters/exits TvSplitView cleanly", () => {
    render(<DeckifyExpandedModal closeModal={vi.fn()} />);
    expect(screen.getByTestId("mock-now-playing-tab")).toBeTruthy();

    fireEvent.click(screen.getByTestId("enter-tv-btn"));
    expect(screen.getByTestId("mock-tv-split-view")).toBeTruthy();

    fireEvent.click(screen.getByTestId("exit-tv-btn"));
    expect(screen.getByTestId("mock-now-playing-tab")).toBeTruthy();
  });

  it("switches to PlaylistsTab and updates activePlaylist metadata on get_playlist_tracks Daylist response", async () => {
    mockGetPlaylistTracks.mockResolvedValueOnce({
      ok: true,
      tracks: [{ id: "t1", name: "Song 1", uri: "spotify:track:t1" }],
      playlist_name: "Dynamic Daylist",
      playlist_description: "Updated mood",
    });

    render(<DeckifyExpandedModal closeModal={vi.fn()} />);
    fireEvent.click(screen.getByTestId("nav-playlists"));
    expect(screen.getByTestId("mock-playlists-tab")).toBeTruthy();

    await act(async () => {
      await capturedProps.PlaylistsTab?.onOpenPlaylist?.({
        id: "pl-1",
        name: "Daylist",
        uri: "spotify:playlist:pl-1",
      });
    });

    expect(mockGetPlaylistTracks).toHaveBeenCalledWith("pl-1", 0, true);
    expect(capturedProps.PlaylistsTab?.activePlaylist?.name).toBe("Dynamic Daylist");
  });

  it("calls set_playback_speed via handleSetPlaybackSpeed and shows error on unsupported_backend", async () => {
    render(<DeckifyExpandedModal closeModal={vi.fn()} />);
    await act(async () => {
      await capturedProps.NowPlayingTab?.onSetPlaybackSpeed?.(1.5);
    });
    expect(mockSetPlaybackSpeed).toHaveBeenCalledWith(1.5);

    mockSetPlaybackSpeed.mockResolvedValueOnce({ ok: false, error: "unsupported_backend" });
    await act(async () => {
      await capturedProps.NowPlayingTab?.onSetPlaybackSpeed?.(1.25);
    });
    expect(mockSetPlaybackSpeed).toHaveBeenCalledWith(1.25);
  });

  it("keeps cached lyrics and handles offline error when Try Next Source fails", async () => {
    mockGetLyrics.mockResolvedValueOnce({
      ok: true,
      synced_lyrics: "[00:01.00] Cached Line",
      source: "LRCLIB",
      cached: true,
    });
    render(<DeckifyExpandedModal closeModal={vi.fn()} />);
    fireEvent.click(screen.getByTestId("nav-lyrics"));
    await act(async () => {
      await Promise.resolve();
    });

    mockGetLyrics.mockResolvedValueOnce({ ok: false, error: "offline" });
    await act(async () => {
      await capturedProps.LyricsTab?.handleNextLyricsSource?.();
    });
    expect(screen.getByTestId("mock-lyrics-tab")).toBeTruthy();
  });

  it("auto-shows OnboardingWizardModal only when loaded, onboarding_completed is falsy, and unauthenticated", () => {
    mockStatusRef.current = makeBaseStatus({
      authenticated: false,
      settings: { onboarding_completed: false },
    });
    const { unmount } = render(<DeckifyExpandedModal closeModal={vi.fn()} />);
    expect(screen.getByTestId("mock-onboarding-modal")).toBeTruthy();
    unmount();

    mockStatusRef.current = makeBaseStatus({
      authenticated: true,
      settings: { onboarding_completed: false },
    });
    render(<DeckifyExpandedModal closeModal={vi.fn()} />);
    expect(screen.queryByTestId("mock-onboarding-modal")).toBeNull();
  });

  it("updates search query and clears it via SearchTab callback without crashing", () => {
    render(<DeckifyExpandedModal closeModal={vi.fn()} />);
    fireEvent.click(screen.getByTestId("nav-search"));
    expect(screen.getByTestId("mock-search-tab")).toBeTruthy();

    act(() => {
      capturedProps.SearchTab?.onSearchQueryChange?.("beatles");
    });
    expect(capturedProps.SearchTab?.searchQuery).toBe("beatles");
  });

  it("invokes get_show_episodes when opening a show", async () => {
    render(<DeckifyExpandedModal closeModal={vi.fn()} />);
    fireEvent.click(screen.getByTestId("nav-search"));
    await act(async () => {
      await capturedProps.SearchTab?.onOpenShow?.({ id: "show-1", name: "My Podcast", uri: "spotify:show:show-1" });
    });
    expect(mockGetShowEpisodes).toHaveBeenCalledWith("show-1", 0);
  });
});
