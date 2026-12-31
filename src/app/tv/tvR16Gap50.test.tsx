import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";

const h = vi.hoisted(() => {
  const listeners: Record<string, Array<(payload: unknown) => void>> = {};
  const themeState = {
    accent: { hex: "#1DB954", rgb: "29, 185, 84" },
    animationsSuspended: false,
  };
  const scrubRef: { handleSeekDelta: ((sec: number) => void) | null } = { handleSeekDelta: null };
  const canvasHookRef: { url: string | null } = { url: null };
  const rpcMocks = {
    setSetting: vi.fn().mockResolvedValue({ ok: true }), setVolume: vi.fn().mockResolvedValue({ ok: true }),
    startOAuth: vi.fn().mockResolvedValue({ ok: true }),
    getSpotifyFlatpakStatus: vi.fn().mockResolvedValue({ ok: true, installed: false, flatpak_available: true, state: "idle", running: false }),
    startSpotifyFlatpakInstall: vi.fn().mockResolvedValue({ ok: true }),
    cancelSpotifyFlatpakInstall: vi.fn().mockResolvedValue({ ok: true }),
  };
  const rpcClient = new Proxy(rpcMocks as Record<string, unknown>, {
    get(target, prop: string) {
      if (!(prop in target)) target[prop] = vi.fn().mockResolvedValue({ ok: true });
      return target[prop];
    },
  });
  return {
    listeners, themeState, scrubRef, canvasHookRef, rpcMocks, rpcClient, syncRuntimeStatus: vi.fn(),
  };
});

vi.mock("@decky/api", () => ({
  addEventListener: vi.fn((event: string, cb: (payload: unknown) => void) => {
    if (!h.listeners[event]) h.listeners[event] = [];
    h.listeners[event].push(cb);
    return cb;
  }),
  removeEventListener: vi.fn((event: string, token: unknown) => {
    if (!h.listeners[event]) return;
    h.listeners[event] = h.listeners[event].filter((fn) => fn !== token);
  }),
  call: vi.fn().mockResolvedValue({ ok: true }),
}));

vi.mock("@decky/ui", async () => {
  const { createDeckyUiMock } = await import("../../test/deckyUiMock");
  return createDeckyUiMock();
});

vi.mock("../../core/rpcClient", () => ({ rpcClient: h.rpcClient }));
vi.mock("../../core/themeBus", () => ({ useAccentTheme: () => h.themeState }));
vi.mock("../../core/pluginRuntime", () => ({ syncRuntimeStatus: h.syncRuntimeStatus }));
vi.mock("../../shared/components/DeckifyImage", () => ({
  DeckifyImage: ({ src }: { src?: string | null }) => <div data-testid="mock-deckify-image" data-src={src ?? ""} />,
}));
vi.mock("../../features/playback/NowPlayingTab", () => ({
  ProgressScrubBar: (props: { handleSeekDelta?: (sec: number) => void; durationMs?: number }) => {
    h.scrubRef.handleSeekDelta = props.handleSeekDelta ?? null;
    return <div data-testid="mock-progress-scrub-bar" data-duration={String(props.durationMs ?? 0)} />;
  },
}));
vi.mock("../../shared/hooks/useTrackCanvasUrl", () => ({ useTrackCanvasUrl: () => h.canvasHookRef.url }));

import { SpectrumVisualizer, getVisualizerStyleLabel } from "./tvShared";
import { TvLeftPane, TvTopBar, TvUpNextPane, useBurnInGuard } from "./SpectrumVisualizerLeaf";
import { TvSplitView, TvSplitViewProps } from "./TvSplitView";
import {
  StatusHandlers,
  applyMetadataSnapshot,
  applyPlaybackSnapshot,
  applyStatusSnapshot,
  findLocalDeckDevice,
  getErrorMessage,
} from "../qam/qamSnapshotHelpers";
import {
  OnboardingWizardModal,
  OnboardingWizardModalProps,
  clampVolumePercent,
  persistOnboardingCompleted,
} from "../../features/onboarding/OnboardingWizardModal";
import type { EngineSettings, SpotifyDevice, StatusResponse, SyncedLine, TrackItem } from "../../contracts/types";
import { setUiLanguage } from "../../i18n";

function emitEvent(name: string, payload: unknown) {
  act(() => {
    for (const cb of [...(h.listeners[name] ?? [])]) cb(payload);
  });
}

function makeStatus(overrides: Partial<StatusResponse> = {}): StatusResponse {
  return {
    authenticated: true,
    librespot_running: true,
    play_state: "playing",
    is_playing: true,
    position_ms: 15000,
    duration_ms: 180000,
    volume: 75,
    is_liked: false,
    track: {
      track_id: "trk1",
      name: "Midnight City",
      artist: "M83",
      album: "Hurry Up",
      artwork_url: "https://i.scdn.co/image/abc",
      duration_ms: 180000,
      is_liked: false,
    },
    ...overrides,
  };
}

function makeTvProps(overrides: Partial<TvSplitViewProps> = {}): TvSplitViewProps {
  return {
    status: makeStatus(),
    currentPositionMs: 15000,
    queueTracks: [{ id: "q1", uri: "spotify:track:q1", name: "Next 1", artist: "Artist 1" }],
    syncedLyrics: [
      { time_ms: 10000, text: "Line one", romanized: "Ichi" },
      { time_ms: 20000, text: "Line two", romanized: "Ni" },
    ],
    plainLyrics: null,
    plainRomanizedLines: null,
    loadingLyrics: false,
    currentLineIndex: 0,
    romanizeEnabled: true,
    romanizeDisplayStyle: "dual",
    visualizerEnabled: true,
    visualizerStyle: "left_bars",
    burnInGuardEnabled: false,
    jamSession: null,
    onControl: vi.fn(),
    onToggleLike: vi.fn(),
    onSeek: vi.fn(),
    onPlayQueueItem: vi.fn(),
    onToggleRomanize: vi.fn(),
    onToggleVisualizer: vi.fn(),
    onCycleVisualizerStyle: vi.fn(),
    onOpenJamModal: vi.fn(),
    onExitTvMode: vi.fn(),
    ...overrides,
  };
}

function makeHandlers(): StatusHandlers {
  return {
    setFsmState: vi.fn(), setFsmReason: vi.fn(), setDeviceScope: vi.fn(), setRemoteDeviceName: vi.fn(),
    setRunning: vi.fn(), setSettings: vi.fn(), setTrackMeta: vi.fn(), setIsPlaying: vi.fn(),
    setServerPositionMs: vi.fn(), setDurationMs: vi.fn(), setVolume: vi.fn(), setShuffleState: vi.fn(),
    setRepeatState: vi.fn(), setIsLiked: vi.fn(), setContextUri: vi.fn(), setAudioStreamInfo: vi.fn(),
    setResilienceStatus: vi.fn(), setEcoStatus: vi.fn(), setPlaybackSpeed: vi.fn(),
    setTravelModeEnabled: vi.fn(), setActiveDeviceId: vi.fn(),
  };
}

function makeOnboardingProps(overrides: Partial<OnboardingWizardModalProps> = {}): OnboardingWizardModalProps {
  return { isAuthenticated: false, onClose: vi.fn(), onCompleted: vi.fn(), showToast: vi.fn(), ...overrides };
}

function setDocumentHidden(value: boolean) {
  Object.defineProperty(document, "hidden", { configurable: true, get: () => value });
}

describe("tvR16Gap50", () => {
  beforeEach(() => {
    setUiLanguage("en");
    h.themeState.animationsSuspended = false;
    h.scrubRef.handleSeekDelta = null;
    h.canvasHookRef.url = null;
    for (const k of Object.keys(h.listeners)) delete h.listeners[k];
    h.syncRuntimeStatus.mockReset();
    h.rpcMocks.setSetting.mockReset().mockResolvedValue({ ok: true });
    h.rpcMocks.setVolume.mockReset().mockResolvedValue({ ok: true });
    h.rpcMocks.startOAuth.mockReset().mockResolvedValue({ ok: true });
    h.rpcMocks.getSpotifyFlatpakStatus.mockReset().mockResolvedValue({
      ok: true, installed: false, flatpak_available: true, state: "idle", running: false,
    });
    h.rpcMocks.startSpotifyFlatpakInstall.mockReset().mockResolvedValue({ ok: true });
    h.rpcMocks.cancelSpotifyFlatpakInstall.mockReset().mockResolvedValue({ ok: true });
    setDocumentHidden(false);
  });

  afterEach(() => {
    setDocumentHidden(false);
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  describe("tvShared", () => {
    it("labels all visualizer styles and returns null when disabled", () => {
      expect(getVisualizerStyleLabel("bottom_strip")).toBe("Bottom Strip");
      expect(getVisualizerStyleLabel("mirrored_bars")).toBe("Mirrored Bars");
      expect(getVisualizerStyleLabel("left_bars")).toBe("Left Bars");

      const { container } = render(
        <SpectrumVisualizer isPlaying enabled={false} styleMode="left_bars" animationsSuspended={false} />,
      );
      expect(container.firstChild).toBeNull();
    });

    it("handles eco throttle, non-finite bands, hidden guard, paused reason, and visibilitychange reset", () => {
      let now = 1000;
      vi.spyOn(Date, "now").mockImplementation(() => now);

      const { unmount } = render(
        <SpectrumVisualizer isPlaying enabled styleMode="bottom_strip" animationsSuspended={false} />,
      );

      // Falsy payload & hidden guard inside handler are ignored
      emitEvent("spectrum_bands", null);
      setDocumentHidden(true);
      emitEvent("spectrum_bands", { bands: [0.9], reason: "playing" });
      expect(screen.getAllByTestId("spectrum-bar")[0].style.transform).toBe("scaleY(0.04)");

      // Visible again: non-finite & out-of-range values normalized
      setDocumentHidden(false);
      emitEvent("spectrum_bands", { bands: [Number.NaN, Infinity, -0.4, 1.8, 0.5] });
      let bars = screen.getAllByTestId("spectrum-bar");
      expect(bars[0].style.transform).toBe("scaleY(0.04)");
      expect(bars[1].style.transform).toBe("scaleY(0.04)");
      expect(bars[3].style.transform).toBe("scaleY(1)");
      expect(bars[4].style.transform).toBe("scaleY(0.5)");

      // Eco mode raises throttle interval to 66ms
      emitEvent("spectrum_bands", { reason: "eco_mode" });
      expect(screen.getByTestId("tv-status-pill").textContent).toContain("Eco-Mode active");

      now = 1030; // < 66ms -> throttled
      emitEvent("spectrum_bands", { bands: [0.8], reason: "playing" });
      expect(screen.getAllByTestId("spectrum-bar")[0].style.transform).toBe("scaleY(0.04)");

      now = 1100; // >= 66ms -> accepted
      emitEvent("spectrum_bands", { bands: [0.75], reason: "playing" });
      expect(screen.getAllByTestId("spectrum-bar")[0].style.transform).toBe("scaleY(0.75)");

      // visibilitychange while visible keeps values; while hidden clears bands to 0
      act(() => {
        document.dispatchEvent(new Event("visibilitychange"));
      });
      expect(screen.getAllByTestId("spectrum-bar")[0].style.transform).toBe("scaleY(0.75)");

      setDocumentHidden(true);
      act(() => {
        document.dispatchEvent(new Event("visibilitychange"));
      });
      expect(screen.getAllByTestId("spectrum-bar")[0].style.transform).toBe("scaleY(0.04)");

      // paused reason keeps idle scale
      setDocumentHidden(false);
      emitEvent("spectrum_bands", { reason: "paused" });
      bars = screen.getAllByTestId("spectrum-bar");
      expect(bars[0].style.transform).toBe("scaleY(0.04)");
      expect(screen.getByTestId("tv-spectrum-container").style.height).toBe("36px");

      unmount();

      // Mounting while document.hidden skips listener registration
      setDocumentHidden(true);
      const beforeCount = (h.listeners["spectrum_bands"] ?? []).length;
      const hiddenView = render(
        <SpectrumVisualizer isPlaying enabled styleMode="mirrored_bars" animationsSuspended={false} />,
      );
      expect((h.listeners["spectrum_bands"] ?? []).length).toBe(beforeCount);
      hiddenView.unmount();
    });
  });

  describe("SpectrumVisualizerLeaf", () => {
    it("covers TvTopBar hidden flags and jam active without guest count", () => {
      const { rerender } = render(
        <TvTopBar
          romanizeEnabled={false} visualizerEnabled={false} visualizerStyle="left_bars"
          romanizeActive={false} spectrumActive={false} jamSession={{ active: true }}
          onToggleRomanize={vi.fn()} onToggleVisualizer={vi.fn()} onCycleVisualizerStyle={vi.fn()}
          onOpenJamModal={vi.fn()} onExitTvMode={vi.fn()}
        />,
      );
      expect(screen.queryByTestId("tv-romanize-btn")).toBeNull();
      expect(screen.queryByTestId("tv-visualizer-btn")).toBeNull();
      expect(screen.getByTestId("tv-jam-btn").textContent).toContain("Jam Active");
      expect(screen.getByTestId("tv-jam-btn").textContent).not.toContain("·");

      rerender(
        <TvTopBar
          romanizeEnabled visualizerEnabled visualizerStyle="mirrored_bars" jamSession={null}
          onToggleRomanize={vi.fn()} onToggleVisualizer={vi.fn()} onCycleVisualizerStyle={vi.fn()}
          onOpenJamModal={vi.fn()} onExitTvMode={vi.fn()}
        />,
      );
      expect(screen.getByTestId("tv-jam-btn").textContent).toContain("Jam QR");
    });

    it("covers TvLeftPane default handleSeekDelta, track_meta/id/image_url/duration fallbacks, and TvUpNextPane fallbacks", () => {
      const onSeek = vi.fn();
      const onToggleLike = vi.fn();
      const onControl = vi.fn();
      const onPlayQueueItem = vi.fn();

      const { rerender } = render(
        <TvLeftPane
          status={makeStatus({
            is_playing: false,
            is_liked: true,
            duration_ms: 0,
            track: undefined,
            track_meta: {
              id: "id-fallback",
              name: "Meta Track",
              artist: "Meta Artist",
              image_url: "https://i.scdn.co/image/meta",
              duration_ms: 0,
            } as unknown as StatusResponse["track"],
          })}
          currentPositionMs={5000}
          visualizerEnabled
          visualizerStyle="bottom_strip"
          animationsSuspended={false}
          onControl={onControl}
          onToggleLike={onToggleLike}
          onSeek={onSeek}
        />,
      );

      expect(screen.getByTestId("mock-deckify-image").getAttribute("data-src")).toBe(
        "https://i.scdn.co/image/meta",
      );
      expect(screen.getByTestId("mock-progress-scrub-bar").getAttribute("data-duration")).toBe("0");
      expect(h.scrubRef.handleSeekDelta).toBeTypeOf("function");

      h.scrubRef.handleSeekDelta?.(10);
      h.scrubRef.handleSeekDelta?.(-20);
      expect(onSeek).toHaveBeenNthCalledWith(1, 15000);
      expect(onSeek).toHaveBeenNthCalledWith(2, 0);

      fireEvent.click(screen.getByLabelText("Play"));
      fireEvent.click(screen.getByLabelText("Unlike track"));
      expect(onControl).toHaveBeenCalledWith("play_pause");
      expect(onToggleLike).toHaveBeenCalledWith("id-fallback");

      // Explicit onSeekDelta bypasses default wrapper
      const customSeekDelta = vi.fn();
      rerender(
        <TvLeftPane
          status={makeStatus({ duration_ms: 120000, track: { name: "Only", artist: "Art" } as unknown as StatusResponse["track"] })}
          currentPositionMs={3000}
          visualizerEnabled
          visualizerStyle="left_bars"
          animationsSuspended={false}
          onControl={onControl}
          onToggleLike={onToggleLike}
          onSeek={onSeek}
          onSeekDelta={customSeekDelta}
        />,
      );
      h.scrubRef.handleSeekDelta?.(5);
      expect(customSeekDelta).toHaveBeenCalledWith(5);

      const items: TrackItem[] = [
        { _rowKey: "rk-1" } as unknown as TrackItem,
        { id: "id-2", name: "Named 2", artist: "Art 2" },
      ];
      render(<TvUpNextPane visibleQueue={items} fullHeight={false} onPlayQueueItem={onPlayQueueItem} />);
      const rows = screen.getAllByTestId("tv-up-next-row");
      expect(rows[0].textContent).toContain("Unknown Track");
      expect(screen.getByTestId("tv-up-next-pane").style.flex).toBe("0 0 40%");
    });

    it("covers useBurnInGuard enabled=false and timer reset on window events", () => {
      vi.useFakeTimers();
      const Probe = ({ enabled }: { enabled: boolean }) => {
        const { isIdleDimmed } = useBurnInGuard(enabled);
        return <div data-testid="guard-state">{String(isIdleDimmed)}</div>;
      };
      const { rerender, unmount } = render(<Probe enabled />);
      act(() => {
        vi.advanceTimersByTime(1000);
        window.dispatchEvent(new Event("mousemove"));
        vi.advanceTimersByTime(300_000);
      });
      expect(screen.getByTestId("guard-state").textContent).toBe("true");

      rerender(<Probe enabled={false} />);
      expect(screen.getByTestId("guard-state").textContent).toBe("false");
      act(() => {
        vi.advanceTimersByTime(300_000);
      });
      expect(screen.getByTestId("guard-state").textContent).toBe("false");
      unmount();
    });
  });

  describe("TvSplitView", () => {
    it("covers clockController active line computation, inline karaoke words, romanized_only, and inline translation", () => {
      const subscribers = new Set<() => void>();
      const clockController = {
        positionMs: 2500,
        subscribe: (cb: () => void) => {
          subscribers.add(cb);
          return () => subscribers.delete(cb);
        },
      };
      const scrollMock = vi.fn();
      Element.prototype.scrollIntoView = scrollMock;

      const synced: SyncedLine[] = [
        {
          time_ms: 1000,
          text: "Hello world",
          romanized: "Haroo",
          words: [
            { start_ms: 1000, duration_ms: 500, text: "Hel" },
            { start_ms: 1500, duration_ms: 2000, text: "lo " },
            { start_ms: 5000, duration_ms: 0, text: "world" },
          ],
          translation: "Inline bonjour",
        } as unknown as SyncedLine,
        { time_ms: 10000, text: "Second", romanized: "Ni" },
      ];

      h.themeState.animationsSuspended = true;
      const { rerender } = render(
        <TvSplitView
          {...makeTvProps({
            clockController,
            trackOffsetMs: 0,
            syncedLyrics: synced,
            romanizeDisplayStyle: "dual",
            karaokeEnabled: true,
            translationEnabled: true,
          })}
        />,
      );

      expect(screen.getAllByTestId("tv-klyric-word")).toHaveLength(3);
      expect(screen.getByTestId("tv-romanized-line").textContent).toBe("Haroo");
      expect(screen.getByTestId("tv-tlyric-line").textContent).toBe("Inline bonjour");
      expect(scrollMock).toHaveBeenCalledWith({ block: "center", behavior: "auto" });

      // romanized_only hides dual romanized under karaoke and renders romanized-only for plain lyrics
      rerender(
        <TvSplitView
          {...makeTvProps({
            syncedLyrics: synced,
            romanizeDisplayStyle: "romanized_only",
            karaokeEnabled: true,
            currentLineIndex: 0,
          })}
        />,
      );
      expect(screen.queryByTestId("tv-romanized-line")).toBeNull();

      // Plain lyrics with romanized_only & dual
      rerender(
        <TvSplitView
          {...makeTvProps({
            syncedLyrics: [],
            plainLyrics: "Plain one\nPlain two",
            plainRomanizedLines: ["P1", null],
            romanizeDisplayStyle: "romanized_only",
          })}
        />,
      );
      expect(screen.getByTestId("tv-lyrics-pane").textContent).toContain("P1");
      expect(screen.getByTestId("tv-lyrics-pane").textContent).toContain("Plain two");
    });

    it("covers keyboard exit (Escape/Backspace), pointer/focus handlers, featureStatuses, and canvas hook fallback", () => {
      const onExitTvMode = vi.fn();
      h.canvasHookRef.url = "https://canvaz.scdn.co/upload/hook.mp4";
      const { rerender } = render(
        <TvSplitView
          {...makeTvProps({
            burnInGuardEnabled: true,
            canvasEnabled: true,
            canvasUrl: undefined,
            status: makeStatus({
              track: {
                uri: "spotify:track:uri-1",
                name: "Canvas Track",
                artist: "Artist",
                duration_ms: 100000,
              } as unknown as StatusResponse["track"],
            }),
            onExitTvMode,
          })}
        />,
      );

      expect(screen.getByTestId("tv-canvas-video")).toBeTruthy();

      const view = screen.getByTestId("tv-split-view");
      fireEvent.pointerDown(view);
      fireEvent.focus(view);
      fireEvent.keyDown(view, { key: "ArrowDown" });
      expect(onExitTvMode).not.toHaveBeenCalled();

      fireEvent.keyDown(view, { key: "Escape" });
      fireEvent.keyDown(view, { key: "Backspace" });
      expect(onExitTvMode).toHaveBeenCalledTimes(2);

      // Whitespace-only plain/klyric hides lyrics region; disabled features hide pills
      rerender(
        <TvSplitView
          {...makeTvProps({
            syncedLyrics: [],
            plainLyrics: "   ",
            klyricRaw: "   ",
            visualizerStyle: "bottom_strip",
            featureStatuses: [
              { feature_id: "spectrum", enabled: false, quarantined: false } as unknown as NonNullable<TvSplitViewProps["featureStatuses"]>[number],
              { feature_id: "romanize", enabled: false, quarantined: false } as unknown as NonNullable<TvSplitViewProps["featureStatuses"]>[number],
            ],
          })}
        />,
      );
      expect(screen.queryByTestId("tv-lyrics-pane")).toBeNull();
      expect(screen.queryByTestId("tv-romanize-btn")).toBeNull();
      expect(screen.queryByTestId("tv-spectrum-container")).toBeNull();
    });
  });

  describe("qamSnapshotHelpers", () => {
    it("covers getErrorMessage, applyPlaybackSnapshot, applyMetadataSnapshot, applyStatusSnapshot, and findLocalDeckDevice", () => {
      expect(getErrorMessage(new Error("boom"))).toBe("boom");
      expect(getErrorMessage("raw")).toBe("raw");

      const hdl = makeHandlers();
      // Remote device, track_meta fallback, no volume, no running flags, error_message set
      applyPlaybackSnapshot(
        {
          device_scope: "remote",
          error_message: "oops",
          active_device: { id: "d1", name: "Speaker" },
          track_meta: { name: "Meta", duration_ms: 90000 },
          is_playing: true,
        } as unknown as StatusResponse,
        hdl,
      );
      expect(hdl.setDeviceScope).toHaveBeenCalledWith("remote");
      expect(hdl.setFsmReason).toHaveBeenCalledWith("oops");
      expect(hdl.setRemoteDeviceName).toHaveBeenCalledWith("Speaker");
      expect(hdl.setRunning).toHaveBeenCalledWith(false);
      expect(hdl.setDurationMs).toHaveBeenCalledWith(90000);
      expect(hdl.setVolume).not.toHaveBeenCalled();

      // Playing with no track leaves trackMeta untouched; stopped clears it
      const hdl2 = makeHandlers();
      applyPlaybackSnapshot({ is_playing: true } as StatusResponse, hdl2);
      expect(hdl2.setTrackMeta).not.toHaveBeenCalled();
      expect(hdl2.setDurationMs).toHaveBeenCalledWith(0);

      applyStatusSnapshot(
        {
          is_playing: false,
          volume: 55,
          device_name: "Deck",
          settings: { auto_ducking: true } as unknown as EngineSettings,
          shuffle_state: true,
          repeat_state: "track",
          is_liked: true,
          context_uri: "spotify:playlist:1",
          audio_stream_info: { bitrate: 320 } as unknown as StatusResponse["audio_stream_info"],
          resilience_status: null,
          eco_status: null,
          playback_speed: 1.25,
          travel_mode_enabled: true,
          active_device: null,
        } as unknown as StatusResponse,
        hdl2,
      );
      expect(hdl2.setTrackMeta).toHaveBeenCalledWith(null);
      expect(hdl2.setVolume).toHaveBeenCalledWith(55);
      expect(hdl2.setActiveDeviceId).toHaveBeenCalledWith(null);
      expect(hdl2.setPlaybackSpeed).toHaveBeenCalledWith(1.25);
      expect(hdl2.setTravelModeEnabled).toHaveBeenCalledWith(true);

      const updater = vi.mocked(hdl2.setSettings).mock.calls[0][0] as (prev: EngineSettings) => EngineSettings;
      expect(updater({ ui_language: "en" } as EngineSettings)).toMatchObject({
        ui_language: "en",
        auto_ducking: true,
      });

      // Active device with id
      const hdl3 = makeHandlers();
      applyMetadataSnapshot(
        { active_device: { id: "dev-99", name: "Deck" } } as unknown as StatusResponse,
        hdl3,
      );
      expect(hdl3.setActiveDeviceId).toHaveBeenCalledWith("dev-99");
      expect(hdl3.setSettings).not.toHaveBeenCalled();
      expect(hdl3.setResilienceStatus).not.toHaveBeenCalled();
      expect(hdl3.setEcoStatus).not.toHaveBeenCalled();

      const devices = [
        { id: "1", name: undefined },
        { id: "2", name: "  Steam Deck OLED  " },
        { id: "3", name: "Living Room" },
      ] as unknown as SpotifyDevice[];
      expect(findLocalDeckDevice(devices, "living room")?.id).toBe("3");
      expect(findLocalDeckDevice(devices, "   ")?.id).toBe("2");
      expect(findLocalDeckDevice(devices, "missing")?.id).toBe("2");
      expect(findLocalDeckDevice([{ id: "3", name: "Phone" }] as SpotifyDevice[], "missing")).toBeUndefined();
    });
  });

  describe("OnboardingWizardModal", () => {
    it("covers clampVolumePercent and persistOnboardingCompleted outcomes", async () => {
      expect(clampVolumePercent(Number.NaN)).toBe(70);
      expect(clampVolumePercent(-5)).toBe(0);
      expect(clampVolumePercent(150)).toBe(100);
      expect(clampVolumePercent(42.6)).toBe(43);

      h.rpcMocks.setSetting.mockResolvedValueOnce({ ok: true });
      expect(await persistOnboardingCompleted()).toBe(true);
      h.rpcMocks.setSetting.mockResolvedValueOnce({ ok: false });
      expect(await persistOnboardingCompleted()).toBe(false);
      h.rpcMocks.setSetting.mockRejectedValueOnce(new Error("net"));
      expect(await persistOnboardingCompleted()).toBe(false);
    });

    it("covers focus restore, vgp_oncancel, Escape/other key, flatpak progress/errors/cancel, and all 4 steps", async () => {
      const prevBtn = document.createElement("button");
      document.body.appendChild(prevBtn);
      prevBtn.focus();
      const rafSpy = vi.spyOn(window, "requestAnimationFrame").mockReturnValue(0);

      const props = makeOnboardingProps({ isAuthenticated: false });
      const { unmount } = render(<OnboardingWizardModal {...props} />);

      // Step 1: locale & dynamic glow with rejected RPC
      h.rpcMocks.setSetting.mockRejectedValueOnce(new Error("save fail"));
      fireEvent.click(screen.getByTestId("onboarding-locale-de"));
      h.rpcMocks.setSetting.mockRejectedValueOnce(new Error("glow fail"));
      fireEvent.click(screen.getByTestId("onboarding-dynamic-glow-toggle"));

      // Step 2: login opens shared OAuthQrModal when onStartLogin omitted
      fireEvent.click(screen.getByTestId("onboarding-next-btn"));
      h.rpcMocks.startOAuth.mockRejectedValueOnce(new Error("oauth fail"));
      fireEvent.click(screen.getByTestId("onboarding-login-btn"));
      expect(screen.getByTestId("oauth-qr-modal")).toBeTruthy();
      expect(h.rpcMocks.startOAuth).toHaveBeenCalledWith("qr", "login");
      fireEvent.click(screen.getByTestId("oauth-qr-close-btn"));

      // Step 3: flatpak installer events, install error branches, cancel
      fireEvent.click(screen.getByTestId("onboarding-next-btn"));
      await waitFor(() => expect(screen.getByTestId("onboarding-flatpak-installer")).toBeTruthy());

      // Ignored non-object payload
      emitEvent("flatpak_install_progress", null);

      // Install returning ok:false with no error, then rejecting with Error, then non-Error
      h.rpcMocks.startSpotifyFlatpakInstall.mockResolvedValueOnce({ ok: false });
      fireEvent.click(screen.getByTestId("onboarding-flatpak-install-btn"));
      await waitFor(() => expect(props.showToast).toHaveBeenCalledTimes(1));

      h.rpcMocks.startSpotifyFlatpakInstall.mockRejectedValueOnce(new Error("install boom"));
      fireEvent.click(screen.getByTestId("onboarding-flatpak-install-btn"));
      await waitFor(() => expect(props.showToast).toHaveBeenCalledTimes(2));

      h.rpcMocks.startSpotifyFlatpakInstall.mockRejectedValueOnce("raw err");
      fireEvent.click(screen.getByTestId("onboarding-flatpak-install-btn"));
      await waitFor(() => expect(props.showToast).toHaveBeenCalledTimes(3));

      // Installing progress with non-finite percent & no step/speed
      emitEvent("flatpak_install_progress", { state: "installing", percent: Number.NaN });
      expect(screen.getByTestId("onboarding-flatpak-progress-meta").textContent).toBe("0%");
      fireEvent.click(screen.getByTestId("onboarding-flatpak-cancel-btn"));
      await waitFor(() => expect(h.rpcMocks.cancelSpotifyFlatpakInstall).toHaveBeenCalled());

      // Progress completed triggers refresh (rejection swallowed)
      h.rpcMocks.getSpotifyFlatpakStatus.mockRejectedValueOnce(new Error("refresh fail"));
      emitEvent("flatpak_install_progress", { state: "completed", percent: 100 });

      fireEvent.click(screen.getByTestId("onboarding-engine-spotify_client"));

      // Step 4: volume, quality, ducking, finish (all RPCs rejected to cover .catch branches)
      fireEvent.click(screen.getByTestId("onboarding-next-btn"));
      h.rpcMocks.setVolume.mockRejectedValue(new Error("vol fail"));
      h.rpcMocks.setSetting.mockRejectedValue(new Error("set fail"));
      fireEvent.click(screen.getByTestId("onboarding-volume-down"));
      fireEvent.click(screen.getByTestId("onboarding-volume-up"));
      fireEvent.click(screen.getByTestId("onboarding-quality-lossless"));
      fireEvent.click(screen.getByTestId("onboarding-ducking-toggle"));
      fireEvent.click(screen.getByTestId("onboarding-back-btn"));
      fireEvent.click(screen.getByTestId("onboarding-next-btn"));
      fireEvent.click(screen.getByTestId("onboarding-finish-btn"));
      await waitFor(() => expect(props.onClose).toHaveBeenCalled());

      // Non-Escape key does nothing; Escape & vgp_oncancel close
      fireEvent.keyDown(window, { key: "Enter" });
      fireEvent.keyDown(window, { key: "Escape" });
      const backdrop = screen.getByTestId("onboarding-wizard-backdrop");
      const cancelEv = new Event("vgp_oncancel", { cancelable: true });
      act(() => {
        backdrop.dispatchEvent(cancelEv);
      });
      expect(cancelEv.defaultPrevented).toBe(true);
      expect(props.onClose).toHaveBeenCalledTimes(3);

      unmount();
      expect(document.activeElement).toBe(prevBtn);
      rafSpy.mockRestore();
      prevBtn.remove();
    });

    it("covers skip flow, authenticated badge, onStartLogin prop, and initial flatpak rejection", async () => {
      h.rpcMocks.getSpotifyFlatpakStatus.mockRejectedValueOnce(new Error("init fail"));
      const onStartLogin = vi.fn();
      const props = makeOnboardingProps({ isAuthenticated: true, onStartLogin });
      render(<OnboardingWizardModal {...props} />);
      fireEvent.click(screen.getByTestId("onboarding-next-btn"));
      expect(screen.getByTestId("onboarding-authenticated-badge")).toBeTruthy();
      fireEvent.click(screen.getByTestId("onboarding-skip-btn"));
      await waitFor(() => expect(props.onCompleted).toHaveBeenCalled());
      expect(props.onClose).toHaveBeenCalled();
    });
  });
});
