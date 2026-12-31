import { act, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { EngineSettings, PinnedPlaylistItem, ResilienceStatusInfo, SpotifyDevice } from "../../contracts/types";
import { setUiLanguage } from "../../i18n";

vi.mock("@decky/api", () => ({
  callable: () => vi.fn().mockResolvedValue({ ok: true }),
  addEventListener: vi.fn(),
  removeEventListener: vi.fn(),
  toaster: { toast: vi.fn() },
}));

const mockRouter = vi.hoisted(() => ({
  MainRunningApp: undefined as { appid?: number; display_name?: string } | undefined,
}));
vi.mock("@decky/ui", async () => {
  const { createDeckyUiMock } = await import("../../test/deckyUiMock");
  return { ...createDeckyUiMock(), Router: mockRouter };
});

const mockBackend = vi.hoisted(() => ({
  getDevices: vi.fn().mockResolvedValue({ ok: true, devices: [] }),
  controlPlayback: vi.fn().mockResolvedValue({ ok: true }),
  start: vi.fn().mockResolvedValue({ ok: true }),
  stop: vi.fn().mockResolvedValue({ ok: true }),
  transferPlayback: vi.fn().mockResolvedValue({ ok: true }),
  replayOfflineMutations: vi.fn().mockResolvedValue({ ok: true, replayed: 2 }),
  clearOfflineOutbox: vi.fn().mockResolvedValue({ ok: true }),
  startOAuth: vi.fn().mockResolvedValue({ ok: true, landing_url: "https://example.com/login" }),
  confirmPendingClientId: vi.fn().mockResolvedValue({ ok: true }),
  rejectPendingClientId: vi.fn().mockResolvedValue({ ok: true }),
  restoreBookmark: vi.fn().mockResolvedValue({ ok: true }),
  bindCurrentMusicToGame: vi.fn().mockResolvedValue({ ok: true }),
  quickPlayPinned: vi.fn().mockResolvedValue({ ok: true }),
  setPlaybackSpeed: vi.fn().mockResolvedValue({ ok: true, speed: 1.5 }),
  setTravelMode: vi.fn().mockResolvedValue({ ok: true }),
  setSetting: vi.fn().mockResolvedValue({ ok: true }),
}));

vi.mock("../../core/pluginRuntime", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../core/pluginRuntime")>();
  return {
    ...actual,
    backendGetDevices: () => mockBackend.getDevices(),
    backendControlPlayback: (...args: unknown[]) => mockBackend.controlPlayback(...args),
    backendStart: () => mockBackend.start(),
    backendStop: () => mockBackend.stop(),
    backendTransferPlayback: (...args: unknown[]) => mockBackend.transferPlayback(...args),
    backendReplayOfflineMutations: () => mockBackend.replayOfflineMutations(),
    backendClearOfflineOutbox: (...args: unknown[]) => mockBackend.clearOfflineOutbox(...args),
    backendStartOAuth: (...args: unknown[]) => mockBackend.startOAuth(...args),
    backendConfirmPendingClientId: () => mockBackend.confirmPendingClientId(),
    backendRejectPendingClientId: () => mockBackend.rejectPendingClientId(),
    backendRestoreBookmark: () => mockBackend.restoreBookmark(),
    backendBindCurrentMusicToGame: (...args: unknown[]) => mockBackend.bindCurrentMusicToGame(...args),
    backendQuickPlayPinned: (...args: unknown[]) => mockBackend.quickPlayPinned(...args),
    backendSetPlaybackSpeed: (...args: unknown[]) => mockBackend.setPlaybackSpeed(...args),
    backendSetTravelMode: (...args: unknown[]) => mockBackend.setTravelMode(...args),
    backendSetSetting: (...args: unknown[]) => mockBackend.setSetting(...args),
  };
});

vi.mock("qrcode.react", () => ({
  QRCodeSVG: ({ value }: { value: string }) => <div data-testid="mock-qr">{value}</div>,
}));

import { runtimeState } from "../../core/pluginRuntime";
import type { QamState } from "./QuickAccessMenu";
import { QamAuthAndAlerts, QamOverlayControls, QamStatusBanner, QamTvLayoutOverride } from "./QamQrLoginPanel";
import {
  QamOfflineOutboxCard,
  QamPinnedStrip,
  gamepadFocusProps,
  useQamEngineActions,
  useQamOutboxAndSettingsActions,
} from "./QamPinnedQueueSection";

function makeQamState(overrides?: Partial<QamState>): QamState {
  const settings: EngineSettings = {
    audio_backend: "librespot", audio_quality: "320", bitrate: 320,
    normalisation: true, gapless: true, autoplay: true,
    device_name: "Deckify", tv_mini_hud_mode: "auto", tv_layout_override: "auto",
  };
  return {
    running: true, setRunning: vi.fn(), toggling: false, setToggling: vi.fn(),
    error: null, setError: vi.fn(), audioStreamInfo: null, setAudioStreamInfo: vi.fn(),
    trackMeta: null, setTrackMeta: vi.fn(), isPlaying: false, setIsPlaying: vi.fn(),
    serverPositionMs: 0, setServerPositionMs: vi.fn(), durationMs: 0, setDurationMs: vi.fn(),
    volume: 50, setVolume: vi.fn(), devices: [], setDevices: vi.fn(),
    activeDeviceId: null, setActiveDeviceId: vi.fn(), shuffleState: false, setShuffleState: vi.fn(),
    repeatState: "off", setRepeatState: vi.fn(), isLiked: false, setIsLiked: vi.fn(),
    authenticated: true, setAuthenticated: vi.fn(), needsReauth: false, setNeedsReauth: vi.fn(),
    qrUrl: null, setQrUrl: vi.fn(), addAccountModalOpen: false, setAddAccountModalOpen: vi.fn(),
    authExpiredToastShownRef: { current: false }, pendingClientId: null, setPendingClientId: vi.fn(),
    pendingClientIdConfirmedRef: { current: false }, isDucked: false, setIsDucked: vi.fn(),
    effectiveVolume: 50, setEffectiveVolume: vi.fn(), hasGameOverride: false, setHasGameOverride: vi.fn(),
    activeGameAppId: null, setActiveGameAppId: vi.fn(), contextUri: null, setContextUri: vi.fn(),
    optimisticContextUri: null, setOptimisticContextUri: vi.fn(), controlsExpanded: false, setControlsExpanded: vi.fn(),
    settings, setSettings: vi.fn(), resilienceStatus: null, setResilienceStatus: vi.fn(),
    ecoStatus: null, setEcoStatus: vi.fn(), playbackSpeed: 1.0, setPlaybackSpeed: vi.fn(),
    travelModeEnabled: false, setTravelModeEnabled: vi.fn(), outboxPendingCount: 0, setOutboxPendingCount: vi.fn(),
    outboxFailedCount: 0, setOutboxFailedCount: vi.fn(), outboxBusy: false, setOutboxBusy: vi.fn(),
    fsmState: "idle", setFsmState: vi.fn(), fsmReason: null, setFsmReason: vi.fn(),
    deviceScope: "local", setDeviceScope: vi.fn(), remoteDeviceName: null, setRemoteDeviceName: vi.fn(),
    localDeviceName: "Deckify", setLocalDeviceName: vi.fn(), switchingToDeck: false, setSwitchingToDeck: vi.fn(),
    ...overrides,
  };
}

describe("qamR12Gap50B", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setUiLanguage("en");
    mockRouter.MainRunningApp = undefined;
    runtimeState.cachedOverlayLyricsEnabled = false;
    runtimeState.cachedContextUri = null;
    mockBackend.getDevices.mockResolvedValue({ ok: true, devices: [] });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  describe("QamQrLoginPanel", () => {
    it("QamOverlayControls and QamTvLayoutOverride handle all changes and focus states", async () => {
      let currentSettings: EngineSettings = {
        audio_backend: "librespot",
        audio_quality: "320",
        bitrate: 320,
        normalisation: true,
        gapless: true,
        autoplay: true,
        overlay_enabled: true,
        overlay_position: "top-right",
        overlay_autohide: false,
        overlay_show_progress: false,
        overlay_lyrics_enabled: false,
      };
      const setSettings = vi.fn((updater: React.SetStateAction<EngineSettings>) => {
        currentSettings = typeof updater === "function" ? updater(currentSettings) : updater;
      });
      const { rerender } = render(<QamOverlayControls settings={currentSettings} setSettings={setSettings} />);

      const posSelect = screen.getByLabelText("Overlay Position");
      fireEvent.change(posSelect, { target: { value: "bottom-left" } });
      expect(mockBackend.setSetting).toHaveBeenCalledWith("overlay_position", "bottom-left");

      fireEvent.click(screen.getByRole("switch", { name: /Auto-Hide Overlay/i }));
      expect(mockBackend.setSetting).toHaveBeenCalledWith("overlay_autohide", true);

      fireEvent.click(screen.getByRole("switch", { name: "Show Progress Bar" }));
      expect(mockBackend.setSetting).toHaveBeenCalledWith("overlay_show_progress", true);

      fireEvent.click(screen.getByRole("switch", { name: "Overlay Lyrics" }));
      expect(mockBackend.setSetting).toHaveBeenCalledWith("overlay_lyrics_enabled", true);
      expect(runtimeState.cachedOverlayLyricsEnabled).toBe(true);

      fireEvent.click(screen.getByRole("switch", { name: "In-Game Overlay (HUD)" }));
      expect(mockBackend.setSetting).toHaveBeenCalledWith("overlay_enabled", false);

      rerender(<QamOverlayControls settings={{ ...currentSettings, overlay_enabled: false }} setSettings={setSettings} />);
      expect(screen.queryByLabelText("Overlay Position")).toBeNull();

      const onSelect = vi.fn();
      render(<QamTvLayoutOverride currentOverride="tv" onSelect={onSelect} />);
      const tvBtn = screen.getByTestId("qam-tv-override-tv");
      const autoBtn = screen.getByTestId("qam-tv-override-auto");
      fireEvent.focus(tvBtn);
      fireEvent.blur(tvBtn);
      fireEvent.click(autoBtn);
      expect(onSelect).toHaveBeenCalledWith("auto");
    });

    it("QamStatusBanner covers rate_limited, offline/spotify_client retry, remote switch, and error", () => {
      const onRefreshStatus = vi.fn();
      const onStartEngine = vi.fn();
      const onSwitchToDeck = vi.fn();

      const { rerender } = render(
        <QamStatusBanner
          fsmState="reconnecting"
          fsmReason="rate_limited"
          deviceScope="local"
          remoteDeviceName={null}
          activeBackend="librespot"
          switchingToDeck={false}
          error="Something broke"
          onRefreshStatus={onRefreshStatus}
          onStartEngine={onStartEngine}
          onSwitchToDeck={onSwitchToDeck}
        />,
      );
      expect(screen.getByText("Something broke")).toBeTruthy();

      rerender(
        <QamStatusBanner
          fsmState="offline"
          fsmReason="network"
          deviceScope="local"
          remoteDeviceName={null}
          activeBackend="librespot"
          switchingToDeck={false}
          error={null}
          onRefreshStatus={onRefreshStatus}
          onStartEngine={onStartEngine}
          onSwitchToDeck={onSwitchToDeck}
        />,
      );
      const offlineRetry = screen.queryByRole("button");
      if (offlineRetry) {
        fireEvent.click(offlineRetry);
        expect(onRefreshStatus).toHaveBeenCalled();
      }

      rerender(
        <QamStatusBanner
          fsmState="error"
          fsmReason="crashed"
          deviceScope="local"
          remoteDeviceName={null}
          activeBackend="librespot"
          switchingToDeck={false}
          error={null}
          onRefreshStatus={onRefreshStatus}
          onStartEngine={onStartEngine}
          onSwitchToDeck={onSwitchToDeck}
        />,
      );
      const errRetry = screen.queryByRole("button");
      if (errRetry) {
        fireEvent.click(errRetry);
        expect(onStartEngine).toHaveBeenCalled();
      }

      rerender(
        <QamStatusBanner
          fsmState="playing"
          fsmReason={null}
          deviceScope="remote"
          remoteDeviceName="Living Room TV"
          activeBackend="librespot"
          switchingToDeck={false}
          error={null}
          onRefreshStatus={onRefreshStatus}
          onStartEngine={onStartEngine}
          onSwitchToDeck={onSwitchToDeck}
        />,
      );
      const switchBtn = screen.getByTestId("qam-switch-to-deck-btn");
      fireEvent.focus(switchBtn);
      fireEvent.blur(switchBtn);
      fireEvent.click(switchBtn);
      expect(onSwitchToDeck).toHaveBeenCalledTimes(1);

      rerender(
        <QamStatusBanner
          fsmState="playing"
          fsmReason={null}
          deviceScope="remote"
          remoteDeviceName="Living Room TV"
          activeBackend="librespot"
          switchingToDeck={true}
          error={null}
          onRefreshStatus={onRefreshStatus}
          onStartEngine={onStartEngine}
          onSwitchToDeck={onSwitchToDeck}
        />,
      );
      expect((screen.getByTestId("qam-switch-to-deck-btn") as HTMLButtonElement).disabled).toBe(true);
    });

    it("QamAuthAndAlerts covers auth prompts, pending client ID banner, bookmark variants, and eco-sleep", () => {
      const onStartLogin = vi.fn();
      const onConfirm = vi.fn();
      const onReject = vi.fn();
      const onRestore = vi.fn();
      const onWake = vi.fn();

      const { rerender } = render(
        <QamAuthAndAlerts
          authenticated={true}
          needsReauth={true}
          qrUrl="https://example.com/reauth"
          onStartLogin={onStartLogin}
          pendingClientId={{ maskedClientId: "12***99", expiresInSeconds: 60 }}
          onConfirmPendingClientId={onConfirm}
          onRejectPendingClientId={onReject}
          resilienceStatus={{ held_bookmark: { track_name: "Saved Song", artist: "Artist" }, held_reason: null } as ResilienceStatusInfo}
          resiliencePromptHeldEnabled={true}
          onRestoreBookmark={onRestore}
          ecoSleepVisible={true}
          onWakeAndPlay={onWake}
        />,
      );
      expect(screen.getByText(/Spotify permissions updated/)).toBeTruthy();
      expect(screen.getByTestId("mock-qr")).toBeTruthy();
      fireEvent.click(screen.getByTestId("qam-pending-client-id-confirm"));
      fireEvent.click(screen.getByTestId("qam-pending-client-id-reject"));
      expect(onConfirm).toHaveBeenCalledTimes(1);
      expect(onReject).toHaveBeenCalledTimes(1);

      const bookmarkBtn = screen.getByRole("button", { name: "Resume Bookmark" });
      expect(bookmarkBtn.getAttribute("description")).toBe("Saved Song — Artist");
      fireEvent.click(bookmarkBtn);
      expect(onRestore).toHaveBeenCalledTimes(1);

      const wakeBtn = screen.getByRole("button", { name: /Wake & Play/i });
      fireEvent.focus(wakeBtn);
      fireEvent.blur(wakeBtn);
      fireEvent.click(wakeBtn);
      expect(onWake).toHaveBeenCalledTimes(1);

      rerender(
        <QamAuthAndAlerts
          authenticated={false}
          needsReauth={true}
          qrUrl={null}
          onStartLogin={onStartLogin}
          pendingClientId={null}
          onConfirmPendingClientId={onConfirm}
          onRejectPendingClientId={onReject}
          resilienceStatus={{ held_bookmark: {}, held_reason: "remote_active" } as ResilienceStatusInfo}
          resiliencePromptHeldEnabled={true}
          onRestoreBookmark={onRestore}
          ecoSleepVisible={false}
          onWakeAndPlay={onWake}
        />,
      );
      expect(screen.getByText(/Session expired/)).toBeTruthy();
      expect(screen.getByRole("button", { name: "Resume Bookmark" }).getAttribute("description")).toBe(
        "Yielded to active remote device",
      );
      fireEvent.click(screen.getByRole("button", { name: "Show Login QR Code" }));
      expect(onStartLogin).toHaveBeenCalledTimes(1);
    });
  });

  describe("QamPinnedQueueSection", () => {
    it("gamepadFocusProps only clears focusedKey when keys match", () => {
      const setFocusedKey = vi.fn();
      const props = gamepadFocusProps("a", "a", setFocusedKey, { color: "red" });
      props.onGamepadFocus();
      expect(setFocusedKey).toHaveBeenCalledWith("a");
      props.onGamepadBlur();
      const updater = setFocusedKey.mock.calls[1][0] as (k: string | null) => string | null;
      expect(updater("a")).toBeNull();
      expect(updater("b")).toBe("b");
    });

    it("PinnedPill debounces rapid clicks and tracks focus state on active and inactive pills", () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date("2026-12-25T12:00:00Z"));
      const onQuickPlay = vi.fn();
      const playlists: PinnedPlaylistItem[] = [
        { uri: "spotify:playlist:1", name: "Liked", type: "liked_songs" },
        { uri: "spotify:album:2", name: "Album", type: "album" },
        { uri: "spotify:playlist:3", name: "Mix", type: "playlist" },
      ];

      render(
        <QamPinnedStrip
          pinnedPlaylists={playlists}
          activeContextUri="spotify:playlist:1"
          onQuickPlayPinned={onQuickPlay}
        />,
      );

      const pills = document.querySelectorAll("[data-deckify-pinned-pill='true']");
      expect(pills.length).toBe(3);

      fireEvent.focus(pills[0]);
      expect(pills[0].getAttribute("data-focused")).toBe("true");
      fireEvent.blur(pills[0]);
      expect(pills[0].getAttribute("data-focused")).toBe("false");

      fireEvent.focus(pills[1]);
      fireEvent.blur(pills[1]);

      // Rapid double click within 80ms fires once
      fireEvent.click(pills[0]);
      vi.advanceTimersByTime(40);
      fireEvent.click(pills[0]);
      expect(onQuickPlay).toHaveBeenCalledTimes(1);

      // Click after 80ms fires again
      vi.advanceTimersByTime(100);
      fireEvent.click(pills[0]);
      expect(onQuickPlay).toHaveBeenCalledTimes(2);
    });

    it("QamOfflineOutboxCard covers hidden, pending, failed, busy, and focus states", () => {
      const onSync = vi.fn();
      const onClear = vi.fn();

      const { rerender, container } = render(
        <QamOfflineOutboxCard pendingCount={0} failedCount={0} busy={false} onSync={onSync} onClear={onClear} />,
      );
      expect(container.firstChild).toBeNull();

      rerender(
        <QamOfflineOutboxCard pendingCount={3} failedCount={0} busy={false} onSync={onSync} onClear={onClear} />,
      );
      const syncBtn = screen.getByTestId("qam-outbox-sync-btn");
      const clearBtn = screen.getByTestId("qam-outbox-clear-btn");
      fireEvent.focus(syncBtn);
      fireEvent.blur(syncBtn);
      fireEvent.focus(clearBtn);
      fireEvent.blur(clearBtn);
      fireEvent.click(syncBtn);
      fireEvent.click(clearBtn);
      expect(onSync).toHaveBeenCalledTimes(1);
      expect(onClear).toHaveBeenCalledTimes(1);

      rerender(
        <QamOfflineOutboxCard pendingCount={0} failedCount={2} busy={true} onSync={onSync} onClear={onClear} />,
      );
      expect((screen.getByTestId("qam-outbox-sync-btn") as HTMLButtonElement).disabled).toBe(true);
      expect((screen.getByTestId("qam-outbox-clear-btn") as HTMLButtonElement).disabled).toBe(true);
    });

    it("useQamEngineActions covers wake, toggle, switchToDeck, and transfer error/success paths", async () => {
      const s = makeQamState({
        devices: [],
        localDeviceName: "My Deck",
      });
      const refreshStatus = vi.fn().mockResolvedValue(undefined);
      const refreshDevices = vi.fn().mockResolvedValue(undefined);
      const showActionError = vi.fn();

      const { result } = renderHook(() => useQamEngineActions(s, refreshStatus, refreshDevices, showActionError));

      // Wake ok (also covers updater with null prev)
      mockBackend.controlPlayback.mockResolvedValueOnce({ ok: true });
      await act(async () => {
        await result.current.handleWakeAndPlay();
      });
      const ecoUpdater = (s.setEcoStatus as ReturnType<typeof vi.fn>).mock.calls[0][0] as (
        prev: { engine_sleeping?: boolean } | null,
      ) => { engine_sleeping?: boolean } | null;
      expect(ecoUpdater(null)).toBeNull();
      expect(ecoUpdater({ engine_sleeping: true })).toEqual({ engine_sleeping: false });

      // Wake ok: false and reject
      mockBackend.controlPlayback.mockResolvedValueOnce({ ok: false });
      await act(async () => {
        await result.current.handleWakeAndPlay();
      });
      mockBackend.controlPlayback.mockRejectedValueOnce(new Error("wake boom"));
      await act(async () => {
        await result.current.handleWakeAndPlay();
      });

      // Toggle start fail without error msg, stop fail without error msg, stop success
      mockBackend.start.mockResolvedValueOnce({ ok: false });
      await act(async () => {
        await result.current.handleToggleEngine(true);
      });
      mockBackend.stop.mockResolvedValueOnce({ ok: false });
      await act(async () => {
        await result.current.handleToggleEngine(false);
      });
      mockBackend.stop.mockResolvedValueOnce({ ok: true });
      await act(async () => {
        await result.current.handleToggleEngine(false);
      });

      // switchToDeck when no local device found after fetch
      mockBackend.getDevices.mockResolvedValueOnce({
        ok: true,
        local_device_name: "Deckify",
        devices: [{ id: "r1", name: "Phone", is_active: true } as SpotifyDevice],
      });
      await act(async () => {
        await result.current.handleSwitchToDeck();
      });
      expect(showActionError).toHaveBeenCalledWith("Local Deck device is not available");

      // switchToDeck transfer ok: false and reject and success
      mockBackend.getDevices.mockResolvedValueOnce({
        ok: true,
        local_device_name: "Steam Deck",
        devices: [{ id: "deck-1", name: "Steam Deck", is_active: false } as SpotifyDevice],
      });
      mockBackend.transferPlayback.mockResolvedValueOnce({ ok: false, error: "busy" });
      await act(async () => {
        await result.current.handleSwitchToDeck();
      });
      expect(showActionError).toHaveBeenCalledWith("busy");

      mockBackend.getDevices.mockResolvedValueOnce({
        ok: true,
        devices: [{ id: "deck-1", name: "My Deck", is_active: false } as SpotifyDevice],
      });
      mockBackend.transferPlayback.mockRejectedValueOnce(new Error("net err"));
      await act(async () => {
        await result.current.handleSwitchToDeck();
      });
      expect(showActionError).toHaveBeenCalledWith("net err");

      mockBackend.getDevices.mockResolvedValueOnce({
        ok: true,
        devices: [{ id: "deck-1", name: "My Deck", is_active: false } as SpotifyDevice],
      });
      mockBackend.transferPlayback.mockResolvedValueOnce({ ok: true });
      await act(async () => {
        await result.current.handleSwitchToDeck();
      });
      expect(s.setActiveDeviceId).toHaveBeenCalledWith("deck-1");

      // transfer
      await act(async () => {
        await result.current.handleTransfer({ data: "d9", label: "TV" });
      });
      expect(s.setActiveDeviceId).toHaveBeenCalledWith("d9");
      expect(refreshDevices).toHaveBeenCalled();

      // switchToDeck early return when already switching
      const busyState = makeQamState({ switchingToDeck: true });
      const busyHook = renderHook(() => useQamEngineActions(busyState, refreshStatus, refreshDevices, showActionError));
      await act(async () => {
        await busyHook.result.current.handleSwitchToDeck();
      });
      expect(busyState.setSwitchingToDeck).not.toHaveBeenCalled();
    });

    it("useQamOutboxAndSettingsActions covers all success, fallback, and error branches", async () => {
      const s = makeQamState({
        activeGameAppId: 1145360,
        playbackSpeed: 1.0,
        settings: {
          audio_backend: "librespot",
          audio_quality: "320",
          bitrate: 320,
          normalisation: true,
          gapless: true,
          autoplay: true,
          tv_mini_hud_mode: "off",
        },
      });
      const refreshStatus = vi.fn().mockResolvedValue(undefined);
      const refreshOutboxState = vi.fn().mockResolvedValue(undefined);

      const { result } = renderHook(() => useQamOutboxAndSettingsActions(s, refreshStatus, refreshOutboxState));

      // Outbox sync ok/error/reject
      mockBackend.replayOfflineMutations.mockResolvedValueOnce({ ok: true });
      await act(async () => {
        await result.current.handleSyncOutboxNow();
      });
      mockBackend.replayOfflineMutations.mockResolvedValueOnce({ ok: false, error: "sync err" });
      await act(async () => {
        await result.current.handleSyncOutboxNow();
      });
      mockBackend.replayOfflineMutations.mockRejectedValueOnce(new Error("sync boom"));
      await act(async () => {
        await result.current.handleSyncOutboxNow();
      });

      // Clear outbox ok / reject
      mockBackend.clearOfflineOutbox.mockResolvedValueOnce({ ok: true });
      await act(async () => {
        await result.current.handleClearOutbox();
      });
      mockBackend.clearOfflineOutbox.mockRejectedValueOnce(new Error("clear boom"));
      await act(async () => {
        await result.current.handleClearOutbox();
      });

      // Busy early returns
      const busyState = makeQamState({ outboxBusy: true, activeGameAppId: null });
      const busyHook = renderHook(() => useQamOutboxAndSettingsActions(busyState, refreshStatus, refreshOutboxState));
      await act(async () => {
        await busyHook.result.current.handleSyncOutboxNow();
        await busyHook.result.current.handleClearOutbox();
        await busyHook.result.current.handleQuickBind();
      });
      expect(busyState.setOutboxBusy).not.toHaveBeenCalled();

      // Restore bookmark ok / ok:false / reject
      mockBackend.restoreBookmark.mockResolvedValueOnce({ ok: true });
      await act(async () => {
        await result.current.handleRestoreBookmark();
      });
      const resUpdater = (s.setResilienceStatus as ReturnType<typeof vi.fn>).mock.calls[0][0] as (
        prev: ResilienceStatusInfo | null,
      ) => ResilienceStatusInfo | null;
      expect(resUpdater(null)).toBeNull();
      expect(
        resUpdater({ held_bookmark: { track_name: "X" }, held_reason: "r" } as unknown as ResilienceStatusInfo),
      ).toEqual({
        held_bookmark: null,
        held_reason: null,
      });

      mockBackend.restoreBookmark.mockResolvedValueOnce({ ok: false, error: "no bm" });
      await act(async () => {
        await result.current.handleRestoreBookmark();
      });
      mockBackend.restoreBookmark.mockRejectedValueOnce(new Error("bm boom"));
      await act(async () => {
        await result.current.handleRestoreBookmark();
      });

      // Quick bind matching app / non-matching / ok:false / reject
      mockRouter.MainRunningApp = { appid: 1145360, display_name: " Hades " };
      mockBackend.bindCurrentMusicToGame.mockResolvedValueOnce({ ok: true });
      await act(async () => {
        await result.current.handleQuickBind();
      });
      expect(mockBackend.bindCurrentMusicToGame).toHaveBeenCalledWith(1145360, "Hades");

      mockRouter.MainRunningApp = { appid: 999, display_name: "Other" };
      mockBackend.bindCurrentMusicToGame.mockResolvedValueOnce({ ok: false });
      await act(async () => {
        await result.current.handleQuickBind();
      });
      expect(mockBackend.bindCurrentMusicToGame).toHaveBeenLastCalledWith(1145360, "");

      mockBackend.bindCurrentMusicToGame.mockRejectedValueOnce(new Error("bind boom"));
      await act(async () => {
        await result.current.handleQuickBind();
      });

      // Quick play pinned ok / ok:false / reject
      const pill: PinnedPlaylistItem = { uri: "spotify:playlist:p9", name: "Focus", type: "playlist" };
      mockBackend.quickPlayPinned.mockResolvedValueOnce({ ok: true });
      await act(async () => {
        await result.current.handleQuickPlayPinned(pill);
      });
      expect(runtimeState.cachedContextUri).toBe("spotify:playlist:p9");

      mockBackend.quickPlayPinned.mockResolvedValueOnce({ ok: false });
      await act(async () => {
        await result.current.handleQuickPlayPinned(pill);
      });
      mockBackend.quickPlayPinned.mockRejectedValueOnce(new Error("pin boom"));
      await act(async () => {
        await result.current.handleQuickPlayPinned(pill);
      });

      // Cycle speed ok (no speed field) / unsupported / fail / reject
      mockBackend.setPlaybackSpeed.mockResolvedValueOnce({ ok: true });
      await act(async () => {
        await result.current.handleCycleSpeed();
      });
      mockBackend.setPlaybackSpeed.mockResolvedValueOnce({ ok: false, unsupported_backend: true });
      await act(async () => {
        await result.current.handleCycleSpeed();
      });
      mockBackend.setPlaybackSpeed.mockResolvedValueOnce({ ok: false });
      await act(async () => {
        await result.current.handleCycleSpeed();
      });
      mockBackend.setPlaybackSpeed.mockRejectedValueOnce(new Error("spd boom"));
      await act(async () => {
        await result.current.handleCycleSpeed();
      });

      // Start login safe / unsafe / reject
      mockBackend.startOAuth.mockResolvedValueOnce({ ok: true, landing_url: "https://example.com/ok" });
      await act(async () => {
        await result.current.handleStartLogin();
      });
      expect(s.setQrUrl).toHaveBeenCalledWith("https://example.com/ok");

      const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
      mockBackend.startOAuth.mockResolvedValueOnce({ ok: true, landing_url: "javascript:alert(1)" });
      await act(async () => {
        await result.current.handleStartLogin();
      });
      expect(warnSpy).toHaveBeenCalled();
      warnSpy.mockRestore();

      mockBackend.startOAuth.mockRejectedValueOnce(new Error("oauth boom"));
      await act(async () => {
        await result.current.handleStartLogin();
      });

      // Confirm / reject pending client ID
      mockBackend.confirmPendingClientId.mockResolvedValueOnce({ ok: true });
      await act(async () => {
        await result.current.handleConfirmPendingClientId();
      });
      expect(s.pendingClientIdConfirmedRef.current).toBe(true);

      mockBackend.confirmPendingClientId.mockResolvedValueOnce({ ok: false });
      await act(async () => {
        await result.current.handleConfirmPendingClientId();
      });
      mockBackend.confirmPendingClientId.mockRejectedValueOnce(new Error("confirm boom"));
      await act(async () => {
        await result.current.handleConfirmPendingClientId();
      });

      mockBackend.rejectPendingClientId.mockRejectedValueOnce(new Error("reject boom"));
      await act(async () => {
        await result.current.handleRejectPendingClientId();
      });
      expect(s.setQrUrl).toHaveBeenLastCalledWith(null);

      // Travel mode ok / ok:false / reject
      mockBackend.setTravelMode.mockResolvedValueOnce({ ok: true });
      await act(async () => {
        await result.current.handleTravelModeChange(true);
      });
      mockBackend.setTravelMode.mockResolvedValueOnce({ ok: false });
      await act(async () => {
        await result.current.handleTravelModeChange(true);
      });
      mockBackend.setTravelMode.mockRejectedValueOnce(new Error("travel boom"));
      await act(async () => {
        await result.current.handleTravelModeChange(false);
      });

      // TV override, TV mini HUD toggle (off -> on), pocket mode
      await act(async () => {
        await result.current.handleSelectTvOverride("handheld");
        await result.current.handleToggleTvMiniHud();
      });
      expect(mockBackend.setSetting).toHaveBeenCalledWith("overlay.tv_layout_override", "handheld");
      expect(mockBackend.setSetting).toHaveBeenCalledWith("tv_mini_hud_mode", "on");

      const pocketSpy = vi.fn();
      window.addEventListener("deckify:pocket_mode_toggle", pocketSpy);
      result.current.handleEnterPocketMode();
      expect(pocketSpy).toHaveBeenCalledTimes(1);
      window.removeEventListener("deckify:pocket_mode_toggle", pocketSpy);
    });
  });
});
