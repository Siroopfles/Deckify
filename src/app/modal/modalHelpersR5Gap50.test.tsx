import { act, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type {
  JamSessionStatus,
  PlaylistItem,
  StatusResponse,
  TrackItem,
  TvLayoutOverride,
  ViewMode,
} from "../../contracts/types";
import { setUiLanguage } from "../../i18n";

const apiListeners = new Map<string, Array<(...args: unknown[]) => void>>();

vi.mock("@decky/api", () => ({
  callable: () => vi.fn().mockResolvedValue({ ok: true }),
  addEventListener: vi.fn((event: string, cb: (...args: unknown[]) => void) => {
    const list = apiListeners.get(event) ?? [];
    list.push(cb);
    apiListeners.set(event, list);
    return cb;
  }),
  removeEventListener: vi.fn((event: string, cb: (...args: unknown[]) => void) => {
    const list = apiListeners.get(event) ?? [];
    apiListeners.set(event, list.filter((x) => x !== cb));
  }),
  toaster: { toast: vi.fn() },
}));

vi.mock("@decky/ui", async () => {
  const { createDeckyUiMock } = await import("../../test/deckyUiMock");
  return createDeckyUiMock();
});

const mockRpc = {
  setTvModeActive: vi.fn().mockResolvedValue({ ok: true }),
  setSetting: vi.fn().mockResolvedValue({ ok: true }),
  startSpotifyJam: vi.fn(),
  endSpotifyJam: vi.fn(),
  switchAudioBackend: vi.fn(),
};

vi.mock("../../core/rpcClient", () => ({
  rpcClient: {
    setTvModeActive: (...args: unknown[]) => mockRpc.setTvModeActive(...args),
    setSetting: (...args: unknown[]) => mockRpc.setSetting(...args),
    startSpotifyJam: (...args: unknown[]) => mockRpc.startSpotifyJam(...args),
    endSpotifyJam: (...args: unknown[]) => mockRpc.endSpotifyJam(...args),
    switchAudioBackend: (...args: unknown[]) => mockRpc.switchAudioBackend(...args),
  },
}));

vi.mock("../../core/themeBus", () => ({
  useAccentTheme: () => ({ accent: "#1DB954", animationsSuspended: false }),
  getThemeCssVars: () => ({}),
  registerThemeDocument: () => vi.fn(),
}));

const mockFeatureStatusesRef: { current: Array<{ feature_id: string; enabled: boolean; quarantined?: boolean }> } = {
  current: [
    { feature_id: "stats", enabled: true },
    { feature_id: "soundtrack", enabled: true },
  ],
};

vi.mock("../../shared/hooks/useFeatureStatuses", () => ({
  useFeatureStatuses: () => ({
    featureStatuses: mockFeatureStatusesRef.current,
    setFeatureStatuses: vi.fn(),
  }),
}));

const mockStatusRef: { current: StatusResponse | null } = {
  current: {
    authenticated: true,
    is_playing: true,
    volume: 55,
    audio_backend: "librespot",
    settings: { onboarding_completed: false },
  } as unknown as StatusResponse,
};

vi.mock("../../shared/hooks/usePlaybackStatus", () => ({
  usePlaybackStatus: () => ({
    status: mockStatusRef.current,
    refreshStatus: vi.fn(),
    currentPositionMs: 1500,
    fsmState: "playing",
    reason: null,
    clock: { scrubTo: vi.fn(), scrubDelta: vi.fn() },
  }),
}));

vi.mock("../../shared/components/Sidebar", () => ({
  Sidebar: () => <div data-testid="mock-sidebar" />,
}));

vi.mock("../tv/TvSplitView", () => ({
  TvSplitView: () => <div data-testid="mock-tv-split" />,
}));

vi.mock("../../shared/components/JamQrModal", () => ({
  JamQrModal: (props: { onClose: () => void }) => (
    <div data-testid="mock-jam-qr">
      <button onClick={props.onClose}>CloseJam</button>
    </div>
  ),
}));

vi.mock("../../shared/components/CollectionActionModal", () => ({
  CollectionActionModal: (p: {
    collection: { uri: string; name: string; type: "playlist" | "album" | "liked_songs" };
    isPinned: boolean;
    atLimit: boolean;
    onClose: () => void;
    onPlay: (c: unknown) => void;
    onTogglePin: (c: unknown) => void;
    onToggleOfflineDownload: (c: unknown) => void;
    onMoveToFolder: (c: unknown) => void;
    onEditPlaylist: (c: unknown) => void;
    onDeletePlaylist: (c: unknown) => void;
  }) => (
    <div data-testid="mock-collection-action" data-pinned={String(p.isPinned)} data-limit={String(p.atLimit)}>
      <button onClick={() => p.onPlay(p.collection)}>PlayCol</button>
      <button onClick={() => p.onTogglePin(p.collection)}>PinCol</button>
      <button onClick={() => p.onToggleOfflineDownload(p.collection)}>DlCol</button>
      <button onClick={() => p.onMoveToFolder(p.collection)}>MoveCol</button>
      <button onClick={() => p.onEditPlaylist(p.collection)}>EditCol</button>
      <button onClick={() => p.onDeletePlaylist(p.collection)}>DelCol</button>
      <button onClick={p.onClose}>CloseCol</button>
    </div>
  ),
}));

vi.mock("../../shared/components/TrackActionModal", () => ({
  TrackActionModal: () => <div data-testid="mock-track-action" />,
}));

vi.mock("../../shared/components/FolderPickerModal", () => ({
  FolderPickerModal: (props: {
    onSelectMove: (id: string | null) => Promise<void>;
    onCreateAndMove: (name: string) => Promise<void>;
    onClose: () => void;
  }) => (
    <div data-testid="mock-folder-picker">
      <button onClick={() => void props.onSelectMove("f1")}>MoveToF1</button>
      <button onClick={() => void props.onSelectMove(null)}>MoveToRoot</button>
      <button onClick={() => void props.onCreateAndMove("NewF")}>CreateAndMove</button>
      <button onClick={props.onClose}>ClosePicker</button>
    </div>
  ),
  movePlaylistToFolder: vi.fn().mockResolvedValue({ ok: true }),
}));

vi.mock("../../features/onboarding/OnboardingWizardModal", () => ({
  OnboardingWizardModal: () => <div data-testid="mock-onboarding" />,
}));

vi.mock("./modalDataHelpers", async () => {
  const actual = await vi.importActual<typeof import("./modalDataHelpers")>("./modalDataHelpers");
  return {
    ...actual,
    ModalRootAny: ({ children }: { children: React.ReactNode }) => (
      <div data-testid="mock-modal-root">{children}</div>
    ),
    resolveTvModeActive: (override: string) => override === "tv",
    shouldAutoShowOnboarding: (st: StatusResponse | null | undefined) =>
      st?.settings?.onboarding_completed === false,
  };
});

vi.mock("./modalCoreHooks", () => ({
  useModalCoreRefs: (init: Record<string, unknown>) => ({
    ...init,
    contentPaneRef: { current: null },
    activePlaylistRef: { current: null },
    activeAlbumRef: { current: null },
    activeArtistRef: { current: null },
    activeShowRef: { current: null },
    actionTrackRef: { current: null },
    actionCollectionRef: { current: null },
    focusedTrackRef: { current: null },
    focusedCollectionRef: { current: null },
  }),
}));

import {
  applyLyricsResponse,
  applyOptimisticTrackLike,
  findLocalDeckDevice,
  getErrorMessage,
  toJamSessionState,
} from "./modalDataHelpers";
import {
  renderCollectionActionOverlay,
  renderJamQrOverlay,
  renderModalActionLegend,
  renderModalEngineSwitchDialog,
  renderModalMainLayout,
  renderModalPillsOverlay,
  renderModalShellRoot,
  renderTvSplitSection,
  resolveLyricsAndTvMeta,
  resolveModalBackend,
  shouldShowTravelPill,
  useModalJamHandlers,
  useModalSearchHistory,
  useModalTvEnvironmentSync,
  useModalTvHandlers,
} from "./modalOverlays";
import { useModalCoreState, useModalFeatureModes } from "./modalTabRenderer";
import { imgMemoryCache } from "../../shared/components/imagePipeline";
import { createRef, useState } from "react";

describe("modalDataHelpers", () => {
  it("getErrorMessage handles Error and non-Error values", () => {
    expect(getErrorMessage(new Error("boom"))).toBe("boom");
    expect(getErrorMessage("raw")).toBe("raw");
    expect(getErrorMessage(42)).toBe("42");
  });

  it("toJamSessionState normalizes jam payloads", () => {
    expect(
      toJamSessionState({ join_url: "https://jam.test", guest_count: 3, is_host: true }),
    ).toEqual({
      active: true,
      join_url: "https://jam.test",
      guest_count: 3,
      is_host: true,
      guests: undefined,
      error: undefined,
    });
    expect(toJamSessionState({ join_url: "https://jam.test", active: false, guest_count: null, is_host: null })).toEqual({
      active: false,
      join_url: "https://jam.test",
      guest_count: undefined,
      is_host: undefined,
      guests: undefined,
      error: undefined,
    });
    expect(toJamSessionState({ error: "nope" }).active).toBe(false);
  });

  it("findLocalDeckDevice matches exact target name or deck fallback", () => {
    const devices = [
      { id: "d1", name: "Living Room" },
      { id: "d2", name: "My Deckify" },
      { id: "d3", name: "Target Box" },
      { id: "d4", name: null },
    ];
    expect(findLocalDeckDevice(devices, "  target box ")?.id).toBe("d3");
    expect(findLocalDeckDevice(devices, "missing")?.id).toBe("d2");
    expect(findLocalDeckDevice(devices, "")?.id).toBe("d2");
    expect(findLocalDeckDevice([{ id: "x", name: "Phone" }], "TV")).toBeUndefined();
  });

  it("applyOptimisticTrackLike handles null, full, and minimal status", () => {
    expect(applyOptimisticTrackLike(null, true)).toBeNull();
    const full = {
      is_liked: false,
      track: { name: "A", is_liked: false },
      track_meta: { name: "A", is_liked: false },
    } as unknown as StatusResponse;
    expect(applyOptimisticTrackLike(full, true)).toEqual({
      is_liked: true,
      track: { name: "A", is_liked: true },
      track_meta: { name: "A", is_liked: true },
    });
    const minimal = { is_liked: true } as unknown as StatusResponse;
    expect(applyOptimisticTrackLike(minimal, false)).toEqual({
      is_liked: false,
      track: undefined,
      track_meta: undefined,
    });
  });

  it("applyLyricsResponse covers failure, synced, romanized, plain, and empty branches", () => {
    const makeSetters = () => ({
      setLyricsSource: vi.fn(),
      setLyricsCached: vi.fn(),
      setSyncedLyrics: vi.fn(),
      setPlainLyrics: vi.fn(),
      setPlainRomanizedLines: vi.fn(),
      showToast: vi.fn(),
    });

    const s1 = makeSetters();
    applyLyricsResponse({ ok: false }, true, s1);
    expect(s1.showToast).toHaveBeenCalledTimes(1);

    const s2 = makeSetters();
    applyLyricsResponse({ ok: false }, false, s2);
    expect(s2.setSyncedLyrics).toHaveBeenCalledWith([]);
    expect(s2.setLyricsCached).toHaveBeenCalledWith(false);

    const s3 = makeSetters();
    applyLyricsResponse({ ok: true, synced_lyrics: "[00:01.00]Hello", romanized_lines: [{ time_ms: 1000, text: "H" }] }, false, s3);
    expect(s3.setLyricsSource).toHaveBeenCalledWith("Auto");
    expect(s3.setSyncedLyrics).toHaveBeenCalledWith([{ time_ms: 1000, text: "H" }]);
    const s4 = makeSetters();
    applyLyricsResponse({ ok: true, source: "LRCLIB", cached: true, synced_lyrics: "[00:02.00]Hi" }, false, s4);
    expect(s4.setLyricsSource).toHaveBeenCalledWith("LRCLIB");
    expect(s4.setLyricsCached).toHaveBeenCalledWith(true);
    expect(s4.setSyncedLyrics).toHaveBeenCalledTimes(1);
    const s5 = makeSetters();
    applyLyricsResponse({ ok: true, plain_lyrics: "Plain text", romanized_plain: ["R1"] }, false, s5);
    expect(s5.setPlainLyrics).toHaveBeenCalledWith("Plain text");
    expect(s5.setPlainRomanizedLines).toHaveBeenCalledWith(["R1"]);
    const s6 = makeSetters();
    applyLyricsResponse({ ok: true, plain_lyrics: "Plain only" }, false, s6);
    expect(s6.setPlainRomanizedLines).toHaveBeenCalledWith(null);
    const s7 = makeSetters();
    applyLyricsResponse({ ok: true }, true, s7);
    expect(s7.showToast).toHaveBeenCalledTimes(1);
    const s8 = makeSetters();
    applyLyricsResponse({ ok: true }, false, s8);
    expect(s8.setSyncedLyrics).toHaveBeenCalledWith([]);
    expect(s8.setPlainLyrics).toHaveBeenCalledWith(null);
  });
});

describe("modalOverlays helpers and renderers", () => {
  beforeEach(() => {
    setUiLanguage("en");
    apiListeners.clear();
    mockRpc.setTvModeActive.mockClear();
    mockRpc.setSetting.mockClear();
    mockRpc.startSpotifyJam.mockReset();
    mockRpc.endSpotifyJam.mockReset();
    mockRpc.switchAudioBackend.mockReset();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("shouldShowTravelPill, resolveModalBackend, and resolveLyricsAndTvMeta", () => {
    expect(shouldShowTravelPill(true, null)).toBe(true);
    expect(
      shouldShowTravelPill(false, { resilience_status: { network_online: false } } as unknown as StatusResponse),
    ).toBe(true);
    expect(
      shouldShowTravelPill(false, { travel_mode_show_when_online: true } as unknown as StatusResponse),
    ).toBe(true);
    expect(
      shouldShowTravelPill(false, { settings: { travel_mode_show_when_online: true } } as unknown as StatusResponse),
    ).toBe(true);
    expect(shouldShowTravelPill(false, {} as unknown as StatusResponse)).toBe(false);

    expect(resolveModalBackend({ audio_backend: "spotify_client" } as unknown as StatusResponse)).toBe("spotify_client");
    expect(
      resolveModalBackend({ settings: { audio_backend: "spotify_client" } } as unknown as StatusResponse),
    ).toBe("spotify_client");
    expect(resolveModalBackend(null)).toBe("librespot");

    const meta = resolveLyricsAndTvMeta(
      { name: "Song", artist: "Art", album: "Al", duration_ms: 123400 },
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
      artistName: "Art",
      durationSec: 123,
      romanizeEnabled: true,
      romanizeDisplayStyle: "romanized_only",
      tvVisualizerEnabled: false,
      tvVisualizerStyle: "mirrored_bars",
      tvBurnInGuardEnabled: true,
    });
  });

  it("renders shell root, pills, action legend, jam overlay, and tv split", () => {
    imgMemoryCache.set("https://img.test/a.jpg", "data:image/jpeg;base64,AA==");
    render(
      <div>
        {renderModalShellRoot({
          attachNav: () => undefined,
          mode: "now_playing",
          tvModeActive: false,
          accent: { hex: "#1DB954", rgb: "29, 185, 84" } as unknown as Parameters<typeof renderModalShellRoot>[0]["accent"],
          animationsSuspended: false,
          artwork: "https://img.test/a.jpg",
          children: [
            renderModalPillsOverlay({ pillMsg: "LB", toastMsg: "Saved", showHints: true }),
            renderModalPillsOverlay({ pillMsg: "RB", toastMsg: null, showHints: false }),
          ],
        })}
        {renderJamQrOverlay({ open: false, audioBackend: "librespot", jamSession: null, loading: false, onClose: vi.fn() })}
        {renderJamQrOverlay({ open: true, audioBackend: "librespot", jamSession: null, loading: false, onClose: vi.fn() })}
        {renderTvSplitSection({
          blocked: true, t: (k: string) => k, status: null, currentPositionMs: 0, queueTracks: [],
          syncedLyrics: [], plainLyrics: null, loadingLyrics: false, currentLineIndex: -1,
          romanizeEnabled: false, romanizeDisplayStyle: "dual", visualizerEnabled: true,
          visualizerStyle: "left_bars", burnInGuardEnabled: false, jamSession: null,
          onControl: vi.fn(), onToggleLike: vi.fn(), onSeek: vi.fn(), onSeekDelta: vi.fn(),
          onPlayQueueItem: vi.fn(), onToggleRomanize: vi.fn(), onToggleVisualizer: vi.fn(),
          onCycleVisualizerStyle: vi.fn(), onOpenJamModal: vi.fn(), onExitTvMode: vi.fn(),
          activeTab: "now_playing", featureStatuses: [],
        })}
      </div>,
    );
    expect(screen.getByTestId("deckify-modal-shell")).toBeTruthy();
    expect(screen.getByText("Saved")).toBeTruthy();
    expect(screen.getByTestId("mock-jam-qr")).toBeTruthy();
    expect(screen.getByTestId("mock-tv-split")).toBeTruthy();
  });

  it("renders collection action overlay and invokes all callbacks", () => {
    const setActionCollection = vi.fn();
    const setFolderPickerCollection = vi.fn();
    const setMode = vi.fn();
    const setPendingEditPlaylist = vi.fn();
    const setPendingDeletePlaylist = vi.fn();
    const onPlayTrack = vi.fn();
    const onTogglePin = vi.fn();
    const onToggleOfflineDownload = vi.fn();
    const playlists: PlaylistItem[] = [{ id: "p1", uri: "spotify:playlist:p1", name: "My List" }];

    expect(
      renderCollectionActionOverlay({
        actionCollection: null, pinnedUris: new Set(), pinnedCount: 0, offlineDownloads: {},
        allUserPlaylists: playlists, setActionCollection, setFolderPickerCollection, setMode,
        setPendingEditPlaylist, setPendingDeletePlaylist, onPlayTrack, onTogglePin, onToggleOfflineDownload,
      }),
    ).toBeNull();
    render(
      <div>
        {renderCollectionActionOverlay({
          actionCollection: { uri: "spotify:playlist:p1", name: "My List", type: "playlist" },
          pinnedUris: new Set(["spotify:playlist:p1"]), pinnedCount: 4,
          offlineDownloads: { "spotify:playlist:p1": { uri: "spotify:playlist:p1", name: "My List", type: "playlist", offline_state: "downloaded", offline_progress: 100 } },
          allUserPlaylists: playlists, setActionCollection, setFolderPickerCollection, setMode,
          setPendingEditPlaylist, setPendingDeletePlaylist, onPlayTrack, onTogglePin, onToggleOfflineDownload,
        })}
      </div>,
    );
    fireEvent.click(screen.getByText("PlayCol"));
    fireEvent.click(screen.getByText("PinCol"));
    fireEvent.click(screen.getByText("DlCol"));
    fireEvent.click(screen.getByText("MoveCol"));
    fireEvent.click(screen.getByText("EditCol"));
    fireEvent.click(screen.getByText("DelCol"));
    fireEvent.click(screen.getByText("CloseCol"));
    expect(onPlayTrack).toHaveBeenCalledWith("", "spotify:playlist:p1");
    expect(onToggleOfflineDownload).toHaveBeenCalledWith(expect.objectContaining({ type: "playlist", isDownloaded: true }));
    expect(setFolderPickerCollection).toHaveBeenCalled();
    expect(setPendingEditPlaylist).toHaveBeenCalledWith(playlists[0]);
    expect(setPendingDeletePlaylist).toHaveBeenCalledWith(playlists[0]);
  });

  it("renders main layout status bar travel pill and engine switch / legend controls", () => {
    const onToggleTravel = vi.fn();
    const onStay = vi.fn();
    const onConfirm = vi.fn();
    const onToggleTvMode = vi.fn();

    const Harness = () => {
      const [travelFocused, setTravelFocused] = useState(false);
      const [focusedBtn, setFocusedBtn] = useState<string | null>(null);
      const contentRef = createRef<HTMLDivElement>();
      const idxRef = { current: 0 };
      return (
        <div>
          {renderModalMainLayout({
            blocked: false, mode: "now_playing", status: null, onSelectMode: vi.fn(),
            onFocusTrack: vi.fn(), onOpenActions: vi.fn(), featureStatuses: [],
            contentPaneRef: contentRef, focusedIndexRef: idxRef, t: (k: string) => k,
            statusBar: {
              fsmState: "offline", fsmReason: "no net", refreshStatus: vi.fn(),
              travelModeEnabled: true, travelPillFocused: travelFocused,
              setTravelPillFocused: setTravelFocused, showTravelPill: true, onToggleTravel,
            },
            tabs: [<div key="t">TabBody</div>],
          })}
          {renderModalEngineSwitchDialog({
            modalRef: createRef<HTMLDivElement>(), focusedModalBtn: focusedBtn,
            setFocusedModalBtn: setFocusedBtn, onStay, onConfirm,
          })}
          {renderModalActionLegend({
            showHints: true, legendItems: [], tvModeActive: true, focusedModalBtn: focusedBtn,
            setFocusedModalBtn: setFocusedBtn, onToggleTvMode, t: (k: string) => k,
          })}
          {renderModalActionLegend({
            showHints: false, legendItems: [], tvModeActive: false, focusedModalBtn: null,
            setFocusedModalBtn: vi.fn(), onToggleTvMode, t: (k: string) => k,
          })}
        </div>
      );
    };

    render(<Harness />);
    const pill = screen.getByTestId("travel-mode-header-pill");
    fireEvent.focus(pill);
    fireEvent.blur(pill);
    fireEvent.click(pill);
    expect(onToggleTravel).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByTestId("engine-switch-stay-btn"));
    fireEvent.click(screen.getByTestId("engine-switch-download-btn"));
    expect(onStay).toHaveBeenCalledTimes(1);
    expect(onConfirm).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByTestId("modal-tv-toggle-btn"));
    expect(onToggleTvMode).toHaveBeenCalledTimes(1);
  });

  it("useModalTvHandlers toggles TV mode, visualizer, and handles errors", async () => {
    const showToast = vi.fn();
    const refreshStatus = vi.fn();
    const setTvLayoutOverride = vi.fn<React.Dispatch<React.SetStateAction<TvLayoutOverride>>>();
    const tvModeActiveRef = { current: false };
    const { result, rerender } = renderHook(
      (props: { tvActive: boolean }) =>
        useModalTvHandlers({
          tvModeActive: props.tvActive,
          tvModeActiveRef,
          tvVisualizerEnabled: true,
          tvVisualizerStyle: "left_bars",
          contentPaneRef: createRef<HTMLDivElement>(),
          focusedIndexRef: { current: 0 },
          setTvLayoutOverride,
          refreshStatus,
          showToast,
        }),
      { initialProps: { tvActive: true } },
    );

    rerender({ tvActive: false });
    act(() => result.current.handleToggleTvMode());
    expect(setTvLayoutOverride).toHaveBeenCalledWith("tv");

    tvModeActiveRef.current = true;
    act(() => result.current.handleToggleTvMode());
    expect(setTvLayoutOverride).toHaveBeenCalledWith("handheld");

    mockRpc.setSetting.mockResolvedValueOnce({ ok: true }).mockRejectedValueOnce(new Error("e1"));
    await act(async () => {
      await result.current.handleToggleTvVisualizer();
      await result.current.handleToggleTvVisualizer();
    });
    expect(refreshStatus).toHaveBeenCalledTimes(1);
    expect(showToast).toHaveBeenCalledWith("Failed to toggle visualizer");

    mockRpc.setSetting.mockResolvedValueOnce({ ok: true }).mockRejectedValueOnce(new Error("e2"));
    await act(async () => {
      await result.current.handleCycleTvVisualizerStyle();
      await result.current.handleCycleTvVisualizerStyle();
    });
    expect(showToast).toHaveBeenCalledWith("Failed to update visualizer style");
  });

  it("useModalTvEnvironmentSync handles settings_changed, resize, and dock_audio_switched", () => {
    const setTvLayoutOverride = vi.fn();
    const setViewportWidth = vi.fn();
    const setDockAudioSwitched = vi.fn();
    renderHook(() =>
      useModalTvEnvironmentSync({
        tvLayoutOverrideSetting: "tv",
        setTvLayoutOverride,
        setViewportWidth,
        setDockAudioSwitched,
      }),
    );
    expect(setTvLayoutOverride).toHaveBeenCalledWith("tv");

    act(() => {
      apiListeners.get("settings_changed")?.forEach((cb) => cb({ tv_layout_override: "handheld" }));
      apiListeners.get("dock_audio_switched")?.forEach((cb) => cb({ action: "docked" }));
      apiListeners.get("dock_audio_switched")?.forEach((cb) => cb({ action: "undocked" }));
    });
    expect(setTvLayoutOverride).toHaveBeenCalledWith("handheld");
    expect(setDockAudioSwitched).toHaveBeenCalledWith(true);
    expect(setDockAudioSwitched).toHaveBeenCalledWith(false);
  });

  it("useModalSearchHistory persists, focuses, and removes history queries", async () => {
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const setSearchHistory = vi.fn();
    const setFocusedHistoryQuery = vi.fn();
    const searchHistoryRef = { current: ["rock", "jazz"] };
    const focusedHistoryQueryRef: React.MutableRefObject<string | null> = { current: "rock" };
    const { result } = renderHook(() =>
      useModalSearchHistory({
        persistedHistory: ["rock", "jazz"],
        searchHistoryRef,
        focusedHistoryQueryRef,
        setSearchHistory,
        setFocusedHistoryQuery,
      }),
    );
    expect(setSearchHistory).toHaveBeenCalledWith(["rock", "jazz"]);
    act(() => result.current.handleFocusHistoryPill("jazz"));
    expect(focusedHistoryQueryRef.current).toBe("jazz");

    mockRpc.setSetting.mockRejectedValueOnce(new Error("fail"));
    await act(async () => {
      result.current.handleRemoveHistoryQuery("rock");
    });
    expect(setSearchHistory).toHaveBeenCalledWith(["jazz"]);
    expect(errSpy).toHaveBeenCalled();
  });

  it("useModalJamHandlers covers open, end, and switch-and-start paths", async () => {
    const setJamSession = vi.fn<React.Dispatch<React.SetStateAction<JamSessionStatus | null>>>();
    const setJamModalOpen = vi.fn();
    const setJamLoading = vi.fn();
    const refreshStatus = vi.fn();
    const showToast = vi.fn();

    const { result, rerender } = renderHook(
      (props: { backend: string }) =>
        useModalJamHandlers({
          audioBackend: props.backend,
          setJamSession,
          setJamModalOpen,
          setJamLoading,
          refreshStatus,
          showToast,
        }),
      { initialProps: { backend: "librespot" } },
    );

    await act(async () => { await result.current.handleOpenJamModal(); });
    expect(mockRpc.startSpotifyJam).not.toHaveBeenCalled();

    rerender({ backend: "spotify_client" });
    mockRpc.startSpotifyJam
      .mockResolvedValueOnce({ ok: true, join_url: "https://jam.test" })
      .mockResolvedValueOnce({ ok: false, error: "jam err" })
      .mockRejectedValueOnce(new Error("boom"));
    await act(async () => {
      await result.current.handleOpenJamModal();
      await result.current.handleOpenJamModal();
      await result.current.handleOpenJamModal();
    });
    expect(setJamSession).toHaveBeenCalledWith(expect.objectContaining({ active: true }));
    expect(setJamSession).toHaveBeenCalledWith({ active: false, error: "jam err" });

    mockRpc.endSpotifyJam
      .mockResolvedValueOnce({ ok: true })
      .mockResolvedValueOnce({ ok: false, error: "end err" })
      .mockRejectedValueOnce(new Error("boom"));
    await act(async () => {
      await result.current.handleEndJam();
      await result.current.handleEndJam();
      await result.current.handleEndJam();
    });
    expect(showToast).toHaveBeenCalledWith("Ended Spotify Jam");
    expect(showToast).toHaveBeenCalledWith("end err");

    mockRpc.switchAudioBackend
      .mockResolvedValueOnce({ ok: false, error: "sw err" })
      .mockResolvedValueOnce({ ok: true })
      .mockResolvedValueOnce({ ok: true })
      .mockRejectedValueOnce(new Error("boom"));
    mockRpc.startSpotifyJam
      .mockResolvedValueOnce({ ok: true, join_url: "https://jam.test" })
      .mockResolvedValueOnce({ ok: false, error: "sj err" });
    await act(async () => {
      await result.current.handleSwitchToSpotifyClientAndStartJam();
      await result.current.handleSwitchToSpotifyClientAndStartJam();
      await result.current.handleSwitchToSpotifyClientAndStartJam();
      await result.current.handleSwitchToSpotifyClientAndStartJam();
    });
    expect(showToast).toHaveBeenCalledWith("sw err");
    expect(showToast).toHaveBeenCalledWith("sj err");
  });
});

describe("modalTabRenderer hooks", () => {
  it("useModalFeatureModes filters inactive modes and resets active mode", () => {
    mockFeatureStatusesRef.current = [
      { feature_id: "stats", enabled: false },
      { feature_id: "soundtrack", enabled: false },
    ];
    const setMode = vi.fn();
    const availableModesRef = { current: { list: [] as ViewMode[] } };
    const { result } = renderHook(() => useModalFeatureModes("stats", setMode, availableModesRef));
    expect(result.current.availableModes).not.toContain("stats");
    expect(result.current.availableModes).not.toContain("soundtracks");
    expect(setMode).toHaveBeenCalledWith("now_playing");
  });

  it("useModalCoreState initializes onboarding flag and computes synced lyric line index", () => {
    const { result } = renderHook(() => useModalCoreState());
    expect(result.current.ui.showOnboarding).toBe(true);
    act(() => {
      result.current.lyr.setSyncedLyrics([
        { time_ms: 0, text: "Line 0" },
        { time_ms: 1000, text: "Line 1" },
        { time_ms: 3000, text: "Line 2" },
      ]);
    });
    expect(result.current.lyr.currentLineIndex).toBe(1);
    act(() => {
      result.current.lyr.setSyncedLyrics([]);
      result.current.drill.setActionTrack({ id: "t1", uri: "spotify:track:t1", name: "T1" } as TrackItem);
    });
    expect(result.current.lyr.currentLineIndex).toBe(-1);
  });
});
