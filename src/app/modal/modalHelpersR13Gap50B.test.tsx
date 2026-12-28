import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, fireEvent, render, renderHook, screen } from "@testing-library/react";
import type {
  PinnedPlaylistItem,
  PlaylistItem,
  StatusResponse,
  TrackItem,
  TrackMeta,
} from "../../contracts/types";

vi.mock("@decky/ui", async () => {
  const { createDeckyUiMock } = await import("../../test/deckyUiMock");
  return createDeckyUiMock();
});

const mockToast = vi.hoisted(() => vi.fn());
const eventListeners = vi.hoisted(() => new Map<string, Array<(...args: unknown[]) => unknown>>());

vi.mock("@decky/api", () => ({
  toaster: { toast: mockToast },
  callable: () => async () => ({}),
  addEventListener: (event: string, cb: (...args: unknown[]) => unknown) => {
    const list = eventListeners.get(event) ?? [];
    list.push(cb);
    eventListeners.set(event, list);
    return { event, cb };
  },
  removeEventListener: (event: string, listener: { cb?: (...args: unknown[]) => unknown } | undefined) => {
    if (!listener?.cb) return;
    const list = eventListeners.get(event);
    if (!list) return;
    eventListeners.set(
      event,
      list.filter((fn) => fn !== listener.cb),
    );
  },
}));

const mockRpc = vi.hoisted(() => ({
  startSpotifyJam: vi.fn(),
  endSpotifyJam: vi.fn(),
  switchAudioBackend: vi.fn(),
  setTvModeActive: vi.fn(),
  setSetting: vi.fn(),
}));

vi.mock("../../core/rpcClient", () => ({
  rpcClient: new Proxy(
    {},
    {
      get: (_target, prop: string | symbol) => {
        if (typeof prop === "symbol" || prop === "then") return undefined;
        if (prop in mockRpc) {
          return (...args: unknown[]) =>
            (mockRpc as Record<string, (...a: unknown[]) => unknown>)[prop](...args);
        }
        return vi.fn().mockResolvedValue({ ok: true });
      },
    },
  ),
}));

vi.mock("../../shared/components/CollectionActionModal", () => ({
  CollectionActionModal: (props: {
    collection: PinnedPlaylistItem;
    isPinned: boolean;
    atLimit: boolean;
    onClose: () => void;
    onPlay: (col: PinnedPlaylistItem) => void;
    onTogglePin: (col: PinnedPlaylistItem) => void;
    onToggleOfflineDownload: (col: PinnedPlaylistItem) => void;
    onMoveToFolder: (col: PinnedPlaylistItem) => void;
    onEditPlaylist: (col: PinnedPlaylistItem) => void;
    onDeletePlaylist: (col: PinnedPlaylistItem) => void;
  }) => (
    <div data-testid="mock-collection-action-modal" data-pinned={String(props.isPinned)} data-limit={String(props.atLimit)}>
      <button type="button" data-testid="cam-close" onClick={props.onClose} />
      <button type="button" data-testid="cam-play" onClick={() => props.onPlay(props.collection)} />
      <button type="button" data-testid="cam-pin" onClick={() => props.onTogglePin(props.collection)} />
      <button type="button" data-testid="cam-dl" onClick={() => props.onToggleOfflineDownload(props.collection)} />
      <button type="button" data-testid="cam-move" onClick={() => props.onMoveToFolder(props.collection)} />
      <button type="button" data-testid="cam-edit" onClick={() => props.onEditPlaylist(props.collection)} />
      <button type="button" data-testid="cam-delete" onClick={() => props.onDeletePlaylist(props.collection)} />
    </div>
  ),
}));

vi.mock("../../shared/components/TrackActionModal", () => ({
  TrackActionModal: (props: { actionTrack: TrackItem | null }) => (
    <div data-testid="mock-track-action-modal" data-has-track={String(Boolean(props.actionTrack))} />
  ),
}));

vi.mock("../../shared/components/JamQrModal", () => ({
  JamQrModal: () => <div data-testid="mock-jam-qr-modal" />,
}));

vi.mock("../tv/TvSplitView", () => ({
  TvSplitView: (props: { activeTab: string }) => <div data-testid="mock-tv-split" data-tab={props.activeTab} />,
}));

vi.mock("../../shared/components/Sidebar", () => ({
  Sidebar: (props: { mode: string }) => <div data-testid="mock-sidebar" data-mode={props.mode} />,
}));

import { imgMemoryCache } from "../../shared/components/imagePipeline";
import { computeLegendItems } from "./modalChordHandlers";
import {
  renderCollectionActionOverlay,
  renderJamQrOverlay,
  renderModalActionLegend,
  renderModalEngineSwitchDialog,
  renderModalMainLayout,
  renderModalPillsOverlay,
  renderModalShellRoot,
  renderTrackActionOverlay,
  renderTvSplitSection,
  resolveLyricsAndTvMeta,
  resolveModalBackend,
  shouldShowTravelPill,
  useModalJamHandlers,
  useModalSearchHistory,
  useModalTvEnvironmentSync,
  useModalTvHandlers,
} from "./modalOverlays";

const tIdentity = ((key: string) => key) as unknown as Parameters<typeof computeLegendItems>[2];

beforeEach(() => {
  vi.clearAllMocks();
  eventListeners.clear();
  for (const fn of Object.values(mockRpc)) {
    fn.mockResolvedValue({ ok: true });
  }
});

describe("modalOverlays (R13B)", () => {
  it("shouldShowTravelPill, resolveModalBackend, and resolveLyricsAndTvMeta", () => {
    expect(shouldShowTravelPill(true, null)).toBe(true);
    expect(shouldShowTravelPill(false, { resilience_status: { network_online: false } } as unknown as StatusResponse)).toBe(true);
    expect(shouldShowTravelPill(false, { settings: { travel_mode_show_when_online: true } } as unknown as StatusResponse)).toBe(true);
    expect(shouldShowTravelPill(false, { settings: {} } as unknown as StatusResponse)).toBe(false);

    expect(resolveModalBackend({ audio_backend: "spotify_client" } as unknown as StatusResponse)).toBe("spotify_client");
    expect(resolveModalBackend({ settings: { audio_backend: "spotify_client" } } as unknown as StatusResponse)).toBe("spotify_client");
    expect(resolveModalBackend(null)).toBe("librespot");

    const meta = resolveLyricsAndTvMeta(
      { name: "Song", artist: "Artist", duration_ms: 123400 } as TrackMeta,
      {
        settings: {
          romanize_lyrics_enabled: true,
          romanize_display_style: "romanized_only",
          tv_visualizer_enabled: false,
          tv_visualizer_style: "mirrored_bars",
          tv_burnin_guard_enabled: true,
        },
      } as unknown as StatusResponse,
    );
    expect(meta).toEqual({
      trackName: "Song",
      artistName: "Artist",
      durationSec: 123,
      romanizeEnabled: true,
      romanizeDisplayStyle: "romanized_only",
      tvVisualizerEnabled: false,
      tvVisualizerStyle: "mirrored_bars",
      tvBurnInGuardEnabled: true,
    });
    expect(resolveLyricsAndTvMeta(null, null).romanizeDisplayStyle).toBe("dual");
  });

  it("renders overlays and exercises callbacks across collection, pills, engine switch, legend, shell, and main layout", () => {
    expect(renderJamQrOverlay({ open: false, audioBackend: "librespot", jamSession: null, onClose: vi.fn() } as unknown as Parameters<typeof renderJamQrOverlay>[0])).toBeNull();
    expect(renderCollectionActionOverlay({
      actionCollection: null,
      pinnedUris: new Set(),
      pinnedCount: 0,
      offlineDownloads: {},
      allUserPlaylists: [],
      setActionCollection: vi.fn(),
      setFolderPickerCollection: vi.fn(),
      setMode: vi.fn(),
      setPendingEditPlaylist: vi.fn(),
      setPendingDeletePlaylist: vi.fn(),
      onPlayTrack: vi.fn(),
      onTogglePin: vi.fn(),
      onToggleOfflineDownload: vi.fn(),
    })).toBeNull();

    const setActionCollection = vi.fn();
    const setFolderPickerCollection = vi.fn();
    const setMode = vi.fn();
    const setPendingEditPlaylist = vi.fn();
    const setPendingDeletePlaylist = vi.fn();
    const onPlayTrack = vi.fn();
    const onTogglePin = vi.fn();
    const onToggleOfflineDownload = vi.fn();
    const pl: PlaylistItem = { id: "p1", name: "PL1", uri: "spotify:playlist:p1" };
    const col: PinnedPlaylistItem = { type: "playlist", name: "PL1", uri: "spotify:playlist:p1" };

    render(
      <>
        {renderCollectionActionOverlay({
          actionCollection: col,
          pinnedUris: new Set(["spotify:playlist:p1"]),
          pinnedCount: 4,
          offlineDownloads: { "spotify:playlist:p1": { uri: "spotify:playlist:p1", name: "PL1", type: "playlist", offline_state: "downloaded", offline_progress: 100 } },
          allUserPlaylists: [pl],
          setActionCollection,
          setFolderPickerCollection,
          setMode,
          setPendingEditPlaylist,
          setPendingDeletePlaylist,
          onPlayTrack,
          onTogglePin,
          onToggleOfflineDownload,
        })}
      </>,
    );
    fireEvent.click(screen.getByTestId("cam-close"));
    fireEvent.click(screen.getByTestId("cam-play"));
    fireEvent.click(screen.getByTestId("cam-pin"));
    fireEvent.click(screen.getByTestId("cam-dl"));
    fireEvent.click(screen.getByTestId("cam-move"));
    fireEvent.click(screen.getByTestId("cam-edit"));
    fireEvent.click(screen.getByTestId("cam-delete"));
    expect(onPlayTrack).toHaveBeenCalledWith("", "spotify:playlist:p1");
    expect(onTogglePin).toHaveBeenCalledWith(col);
    expect(onToggleOfflineDownload).toHaveBeenCalledWith(expect.objectContaining({ isDownloaded: true, type: "playlist" }));
    expect(setFolderPickerCollection).toHaveBeenCalledWith(col);
    expect(setPendingEditPlaylist).toHaveBeenCalledWith(pl);
    expect(setPendingDeletePlaylist).toHaveBeenCalledWith(pl);

    imgMemoryCache.set("https://img.test/art.jpg", "data:image/jpeg;base64,abc");
    const setFocusedModalBtn = vi.fn();
    const setTravelPillFocused = vi.fn();
    const onStay = vi.fn();
    const onConfirm = vi.fn();
    const onToggleTvMode = vi.fn();
    const onToggleTravel = vi.fn();
    const attachNav = vi.fn();

    render(
      <>
        {renderTrackActionOverlay({
          actionTrack: null,
          activePlaylist: null,
          showAddToPlaylistModal: false,
          allUserPlaylists: [],
          onClose: vi.fn(),
          onPlayTrack: vi.fn(),
          onAddToQueue: vi.fn(),
          onOpenAddToPlaylist: vi.fn(),
          onCloseAddToPlaylist: vi.fn(),
          onAddTrackToPlaylist: vi.fn(),
          onStartRadio: vi.fn(),
          onOpenArtist: vi.fn(),
          onOpenAlbum: vi.fn(),
          onRemoveFromPlaylist: vi.fn(),
          onToggleLike: vi.fn(),
          mode: "now_playing",
          setMode: vi.fn(),
          onMoveInQueue: vi.fn(),
          onRemoveFromQueue: vi.fn(),
          onMoveInPlaylist: vi.fn(),
          onCreatePlaylistWithTrack: vi.fn(),
        })}
        {renderModalPillsOverlay({ pillMsg: "+10s", toastMsg: "Saved", showHints: true })}
        {renderModalEngineSwitchDialog({
          modalRef: { current: null },
          focusedModalBtn: "stay",
          setFocusedModalBtn,
          onStay,
          onConfirm,
        })}
        {renderModalActionLegend({
          showHints: true,
          legendItems: computeLegendItems(false, "now_playing", tIdentity),
          tvModeActive: true,
          focusedModalBtn: "tv",
          setFocusedModalBtn,
          onToggleTvMode,
          t: tIdentity,
        })}
        {renderModalShellRoot({
          closeModal: vi.fn(),
          attachNav,
          mode: "now_playing",
          tvModeActive: false,
          accent: { hex: "#1DB954", rgb: "29, 185, 84" } as unknown as Parameters<typeof renderModalShellRoot>[0]["accent"],
          animationsSuspended: false,
          artwork: "https://img.test/art.jpg",
          children: [
            renderTvSplitSection({
              blocked: true,
              t: tIdentity,
              activeTab: "now_playing",
            } as unknown as Parameters<typeof renderTvSplitSection>[0]),
            renderModalMainLayout({
              blocked: false,
              mode: "now_playing",
              status: null,
              onSelectMode: vi.fn(),
              onFocusTrack: vi.fn(),
              onOpenActions: vi.fn(),
              featureStatuses: [],
              contentPaneRef: { current: null },
              focusedIndexRef: { current: 0 },
              t: tIdentity,
              statusBar: {
                fsmState: "offline",
                fsmReason: null,
                refreshStatus: vi.fn(),
                travelModeEnabled: true,
                travelPillFocused: true,
                setTravelPillFocused,
                showTravelPill: true,
                onToggleTravel,
              },
              tabs: [<div key="t" data-testid="dummy-tab" />],
            }),
          ],
        })}
      </>,
    );

    expect(screen.getByTestId("trigger-indicator-pill")).toBeTruthy();
    fireEvent.click(screen.getByTestId("engine-switch-stay-btn"));
    fireEvent.focus(screen.getByTestId("engine-switch-stay-btn"));
    fireEvent.blur(screen.getByTestId("engine-switch-stay-btn"));
    fireEvent.click(screen.getByTestId("engine-switch-download-btn"));
    fireEvent.focus(screen.getByTestId("engine-switch-download-btn"));
    fireEvent.blur(screen.getByTestId("engine-switch-download-btn"));
    fireEvent.click(screen.getByTestId("modal-tv-toggle-btn"));
    fireEvent.focus(screen.getByTestId("modal-tv-toggle-btn"));
    fireEvent.blur(screen.getByTestId("modal-tv-toggle-btn"));
    fireEvent.focus(screen.getByTestId("travel-mode-header-pill"));
    fireEvent.blur(screen.getByTestId("travel-mode-header-pill"));
    fireEvent.click(screen.getByTestId("travel-mode-header-pill"));
    expect(onStay).toHaveBeenCalled();
    expect(onConfirm).toHaveBeenCalled();
    expect(onToggleTvMode).toHaveBeenCalled();
    expect(onToggleTravel).toHaveBeenCalled();
    expect(attachNav).toHaveBeenCalled();
    expect(setTravelPillFocused).toHaveBeenCalledWith(true);
    expect(setTravelPillFocused).toHaveBeenCalledWith(false);
    expect(renderModalActionLegend({
      showHints: false,
      legendItems: [],
      tvModeActive: false,
      focusedModalBtn: null,
      setFocusedModalBtn,
      onToggleTvMode,
      t: tIdentity,
    })).toBeNull();
  });

  it("useModalTvHandlers, useModalTvEnvironmentSync, useModalSearchHistory, and useModalJamHandlers", async () => {
    const rafSpy = vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb) => {
      cb(0);
      return 1;
    });
    const setTvLayoutOverride = vi.fn();
    const refreshStatus = vi.fn();
    const showToast = vi.fn();
    const pane = document.createElement("div");
    const row = document.createElement("div");
    row.setAttribute("data-deckify-list-item", "true");
    row.focus = vi.fn();
    pane.appendChild(row);
    const tvRef = { current: true };
    const { result: tvRes, rerender: rerenderTv, unmount: unmountTv } = renderHook(
      ({ tvModeActive }: { tvModeActive: boolean }) =>
        useModalTvHandlers({
          tvModeActive,
          tvModeActiveRef: tvRef,
          tvVisualizerEnabled: true,
          tvVisualizerStyle: "left_bars",
          contentPaneRef: { current: pane },
          focusedIndexRef: { current: 0 },
          setTvLayoutOverride,
          refreshStatus,
          showToast,
        }),
      { initialProps: { tvModeActive: true } },
    );

    rerenderTv({ tvModeActive: false });
    expect(row.focus).toHaveBeenCalled();

    // Out-of-bounds focusedIndexRef falls back to items[0]
    (row.focus as ReturnType<typeof vi.fn>).mockClear();
    const { rerender: rerenderFallback, unmount: unmountFallback } = renderHook(
      ({ tvModeActive }: { tvModeActive: boolean }) =>
        useModalTvHandlers({
          tvModeActive,
          tvModeActiveRef: { current: tvModeActive },
          tvVisualizerEnabled: true,
          tvVisualizerStyle: "left_bars",
          contentPaneRef: { current: pane },
          focusedIndexRef: { current: 99 },
          setTvLayoutOverride,
          refreshStatus,
          showToast,
        }),
      { initialProps: { tvModeActive: true } },
    );
    rerenderFallback({ tvModeActive: false });
    expect(row.focus).toHaveBeenCalledTimes(1);
    unmountFallback();

    await act(async () => {
      tvRes.current.handleToggleTvMode();
      tvRef.current = false;
      tvRes.current.handleToggleTvMode();
      await tvRes.current.handleToggleTvVisualizer();
      await tvRes.current.handleCycleTvVisualizerStyle();
    });
    expect(setTvLayoutOverride).toHaveBeenCalledWith("handheld");
    expect(setTvLayoutOverride).toHaveBeenCalledWith("tv");
    expect(mockRpc.setSetting).toHaveBeenCalledWith("tv_visualizer_enabled", false);
    expect(mockRpc.setSetting).toHaveBeenCalledWith("tv_visualizer_style", "bottom_strip");

    mockRpc.setSetting.mockRejectedValueOnce(new Error("fail"));
    mockRpc.setSetting.mockRejectedValueOnce(new Error("fail"));
    await act(async () => {
      await tvRes.current.handleToggleTvVisualizer();
      await tvRes.current.handleCycleTvVisualizerStyle();
    });
    expect(showToast).toHaveBeenCalledWith("Failed to toggle visualizer");
    expect(showToast).toHaveBeenCalledWith("Failed to update visualizer style");
    unmountTv();
    rafSpy.mockRestore();

    const setViewportWidth = vi.fn();
    const setDockAudioSwitched = vi.fn();
    const setOverride = vi.fn();
    const { unmount: unmountEnv } = renderHook(() =>
      useModalTvEnvironmentSync({
        tvLayoutOverrideSetting: "tv",
        setTvLayoutOverride: setOverride,
        setViewportWidth,
        setDockAudioSwitched,
      }),
    );
    expect(setOverride).toHaveBeenCalledWith("tv");
    act(() => {
      for (const cb of eventListeners.get("settings_changed") ?? []) cb({ tv_layout_override: "handheld" });
      for (const cb of eventListeners.get("dock_audio_switched") ?? []) cb({ action: "docked" });
      for (const cb of eventListeners.get("dock_audio_switched") ?? []) cb({ action: "undocked" });
    });
    expect(setOverride).toHaveBeenCalledWith("handheld");
    expect(setDockAudioSwitched).toHaveBeenCalledWith(true);
    expect(setDockAudioSwitched).toHaveBeenCalledWith(false);
    unmountEnv();

    const setSearchHistory = vi.fn();
    const setFocusedHistoryQuery = vi.fn();
    const searchHistoryRef = { current: ["jazz", "rock"] };
    const focusedHistoryQueryRef = { current: "jazz" as string | null };
    const { result: shRes } = renderHook(() =>
      useModalSearchHistory({
        persistedHistory: ["jazz", "rock"],
        searchHistoryRef,
        focusedHistoryQueryRef,
        setSearchHistory,
        setFocusedHistoryQuery,
      }),
    );
    await act(async () => {
      shRes.current.handleFocusHistoryPill("rock");
      shRes.current.handleRemoveHistoryQuery("jazz");
    });
    expect(setSearchHistory).toHaveBeenCalledWith(["rock"]);
    expect(mockRpc.setSetting).toHaveBeenCalledWith("playback.search_history", ["rock"]);

    const setJamSession = vi.fn();
    const setJamModalOpen = vi.fn();
    const setJamLoading = vi.fn();
    const { result: jamRes } = renderHook(() =>
      useModalJamHandlers({
        audioBackend: "spotify_client",
        setJamSession,
        setJamModalOpen,
        setJamLoading,
        refreshStatus,
        showToast,
      }),
    );
    mockRpc.startSpotifyJam.mockResolvedValueOnce({ ok: true, active: true, join_url: "https://jam" });
    await act(async () => {
      await jamRes.current.handleOpenJamModal();
    });
    expect(setJamModalOpen).toHaveBeenCalledWith(true);

    mockRpc.startSpotifyJam.mockResolvedValueOnce({ ok: false, error: "JamErr" });
    await act(async () => {
      await jamRes.current.handleOpenJamModal();
    });
    expect(setJamSession).toHaveBeenCalledWith({ active: false, error: "JamErr" });

    mockRpc.startSpotifyJam.mockRejectedValueOnce(new Error("net"));
    await act(async () => {
      await jamRes.current.handleOpenJamModal();
    });
    expect(setJamSession).toHaveBeenCalledWith({ active: false, error: "Failed to start Spotify Jam." });

    mockRpc.endSpotifyJam.mockResolvedValueOnce({ ok: true });
    await act(async () => {
      await jamRes.current.handleEndJam();
    });
    expect(showToast).toHaveBeenCalledWith("Ended Spotify Jam");

    mockRpc.endSpotifyJam.mockResolvedValueOnce({ ok: false, error: "EndErr" });
    await act(async () => {
      await jamRes.current.handleEndJam();
    });
    expect(showToast).toHaveBeenCalledWith("EndErr");

    mockRpc.endSpotifyJam.mockRejectedValueOnce(new Error("net"));
    await act(async () => {
      await jamRes.current.handleEndJam();
    });
    expect(showToast).toHaveBeenCalledWith("Failed to end Spotify Jam.");

    mockRpc.switchAudioBackend.mockResolvedValueOnce({ ok: false, error: "SwErr" });
    await act(async () => {
      await jamRes.current.handleSwitchToSpotifyClientAndStartJam();
    });
    expect(showToast).toHaveBeenCalledWith("SwErr");

    mockRpc.switchAudioBackend.mockResolvedValueOnce({ ok: true });
    mockRpc.startSpotifyJam.mockResolvedValueOnce({ ok: true, active: true });
    await act(async () => {
      await jamRes.current.handleSwitchToSpotifyClientAndStartJam();
    });
    expect(refreshStatus).toHaveBeenCalled();

    mockRpc.switchAudioBackend.mockResolvedValueOnce({ ok: true });
    mockRpc.startSpotifyJam.mockResolvedValueOnce({ ok: false, error: "StartErr" });
    await act(async () => {
      await jamRes.current.handleSwitchToSpotifyClientAndStartJam();
    });
    expect(showToast).toHaveBeenCalledWith("StartErr");
  });
});
