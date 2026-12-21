import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, screen } from "@testing-library/react";

const eventListeners = new Map<string, Set<(payload: unknown) => void>>();

vi.mock("@decky/ui", async () => {
  const { createDeckyUiMock } = await import("../../test/deckyUiMock");
  return createDeckyUiMock();
});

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

const mockClock = {
  positionMs: 42000,
  subscribe: vi.fn(() => () => {}),
  onLocalSeek: vi.fn(),
  onServerSample: vi.fn(),
};

vi.mock("../../shared/hooks/useFeatureStatuses", () => ({
  useFeatureStatuses: () => ({ featureStatuses: [], setFeatureStatuses: vi.fn() }),
}));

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

vi.mock("../../shared/components/Sidebar", () => ({
  Sidebar: ({ onSelectMode }: { onSelectMode: (m: string) => void }) => (
    <button type="button" data-testid="mock-sidebar-playlists" onClick={() => onSelectMode("playlists")}>
      Playlists
    </button>
  ),
}));
vi.mock("../../shared/components/TrackActionModal", () => ({
  TrackActionModal: () => null,
  recordPlaylistAddCount: vi.fn(),
}));
vi.mock("../../shared/components/CollectionActionModal", () => ({
  CollectionActionModal: () => null,
}));
vi.mock("../../shared/components/JamQrModal", () => ({ JamQrModal: () => null }));
vi.mock("../../shared/components/PlaybackStatusPill", () => ({
  PlaybackStatusPill: () => null,
  isDegradedFsmState: () => false,
}));
vi.mock("../tv/TvSplitView", () => ({
  TvSplitView: ({ activeTab, clockController }: { activeTab?: string; clockController?: unknown }) => (
    <div
      data-testid="mock-tv-split-view"
      data-active-tab={activeTab ?? ""}
      data-has-clock={String(clockController === mockClock)}
    />
  ),
}));
vi.mock("../../features/playback/NowPlayingTab", () => ({ NowPlayingTab: () => null }));
vi.mock("../../features/playback/LyricsTab", () => ({ LyricsTab: () => null }));
vi.mock("../../features/library/DiscoveryTab", () => ({ DiscoveryTab: () => null }));
vi.mock("../../features/library/PlaylistsTab", () => ({ PlaylistsTab: () => null }));
vi.mock("../../features/library/LikedSongsTab", () => ({ LikedSongsTab: () => null }));
vi.mock("../../features/library/AlbumsTab", () => ({ AlbumsTab: () => null }));
vi.mock("../../features/library/ArtistsTab", () => ({ ArtistsTab: () => null }));
vi.mock("../../features/library/RecentTab", () => ({ RecentTab: () => null }));
vi.mock("../../features/library/PodcastsTab", () => ({ PodcastsTab: () => null }));
vi.mock("../../features/stats/StatsTab", () => ({ StatsTab: () => null }));
vi.mock("../../features/library/SearchTab", () => ({ SearchTab: () => null }));
vi.mock("../../features/playback/QueueTab", () => ({ QueueTab: () => null }));
vi.mock("../../features/playback/DevicesTab", () => ({ DevicesTab: () => null }));
vi.mock("../../features/soundtracks/SoundtracksTab", () => ({ SoundtracksTab: () => null }));
vi.mock("../../features/settings/SettingsTab", () => ({ SettingsTab: () => null }));
vi.mock("../../shared/components/ActionLegendBar", () => ({ ActionLegendBar: () => null }));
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

describe("resolveTvModeActive & state-preserving Handheld <-> TvSplitView transitions (RTL)", () => {
  beforeEach(() => {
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

  it("preserves activeTab and clockController across Handheld <-> TvSplitView switches", () => {
    render(<DeckifyExpandedModal closeModal={vi.fn()} />);

    const shell = () => screen.getByTestId("deckify-modal-shell");
    expect(shell().getAttribute("data-tv-mode")).toBe("false");
    expect(shell().getAttribute("data-active-tab")).toBe("now_playing");

    act(() => {
      screen.getByTestId("mock-sidebar-playlists").click();
    });
    expect(shell().getAttribute("data-tv-mode")).toBe("false");
    expect(shell().getAttribute("data-active-tab")).toBe("playlists");

    const dockHandlers = eventListeners.get("dock_audio_switched");
    expect(dockHandlers?.size).toBeGreaterThan(0);

    act(() => {
      dockHandlers!.forEach((cb) => cb({ action: "docked" }));
    });
    expect(shell().getAttribute("data-tv-mode")).toBe("true");
    expect(shell().getAttribute("data-active-tab")).toBe("playlists");

    const tvView = screen.getByTestId("mock-tv-split-view");
    expect(tvView.getAttribute("data-active-tab")).toBe("playlists");
    expect(tvView.getAttribute("data-has-clock")).toBe("true");

    act(() => {
      dockHandlers!.forEach((cb) => cb({ action: "undocked" }));
    });
    expect(shell().getAttribute("data-tv-mode")).toBe("false");
    expect(shell().getAttribute("data-active-tab")).toBe("playlists");
  });
});
