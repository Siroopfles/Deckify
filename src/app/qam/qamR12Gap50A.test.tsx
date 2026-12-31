import { act, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SpotifyDevice, StatusResponse, TrackMeta } from "../../contracts/types";
import { setUiLanguage } from "../../i18n";
import {
  resetPlaybackStoreForTest,
  resetSettingsStoreForTest,
  resetStatusSyncForTest,
} from "../../core/stores";

const apiListeners = new Map<string, Array<(...args: unknown[]) => void>>();
const mockToasterToast = vi.hoisted(() => vi.fn());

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
  toaster: { toast: mockToasterToast },
}));

const mockRouter = vi.hoisted(() => ({
  MainRunningApp: undefined as { appid?: number; display_name?: string } | undefined,
}));

vi.mock("@decky/ui", async () => {
  const { createDeckyUiMock } = await import("../../test/deckyUiMock");
  return { ...createDeckyUiMock(), Router: mockRouter };
});

const mockRpc = vi.hoisted(() => ({
  getVoiceSearchStatus: vi.fn().mockResolvedValue({ available: false, enabled: false, state: "idle" }),
  startVoiceSearch: vi.fn().mockResolvedValue({ ok: true }),
  stopVoiceSearch: vi.fn().mockResolvedValue({ ok: true }),
  getProfiles: vi.fn().mockResolvedValue({ ok: true, profiles: [], active_profile_id: "" }),
  switchProfile: vi.fn().mockResolvedValue({ ok: true }),
  startOAuth: vi.fn().mockResolvedValue({ ok: true }),
  notifyActiveSteamUser: vi.fn().mockResolvedValue({ switched: false }),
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

const mockBackend = vi.hoisted(() => ({
  getStatus: vi.fn().mockResolvedValue(null),
  getAuthStatus: vi.fn().mockResolvedValue({ authenticated: true, needs_reauth: false }),
  getPendingClientId: vi.fn().mockResolvedValue({ pending: false }),
  getDevices: vi.fn().mockResolvedValue({ ok: true, devices: [] }),
  getDuckingState: vi.fn().mockResolvedValue({ is_ducked: false, has_game_override: false, effective_volume: 50 }),
  getOfflineOutboxState: vi.fn().mockResolvedValue({ pending_count: 0, failed_count: 0 }),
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
  seekPlayback: vi.fn().mockResolvedValue({ ok: true }),
  openExpandedView: vi.fn(),
}));

vi.mock("../../core/pluginRuntime", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../core/pluginRuntime")>();
  return {
    ...actual,
    backendGetStatus: () => mockBackend.getStatus(),
    backendGetAuthStatus: () => mockBackend.getAuthStatus(),
    backendGetPendingClientId: () => mockBackend.getPendingClientId(),
    backendGetDevices: () => mockBackend.getDevices(),
    backendGetDuckingState: () => mockBackend.getDuckingState(),
    backendGetOfflineOutboxState: () => mockBackend.getOfflineOutboxState(),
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
    backendSeekPlayback: (...args: unknown[]) => mockBackend.seekPlayback(...args),
    openExpandedView: () => mockBackend.openExpandedView(),
  };
});

const mockFeatureStatuses = vi.hoisted(() => ({
  items: [{ id: "eco", enabled: true, active: true, quarantined: false }],
}));

vi.mock("../../shared/hooks/useFeatureStatuses", () => ({
  useFeatureStatuses: () => ({ featureStatuses: mockFeatureStatuses.items }),
}));

vi.mock("qrcode.react", () => ({
  QRCodeSVG: ({ value }: { value: string }) => <div data-testid="mock-qr">{value}</div>,
}));

import { runtimeState } from "../../core/pluginRuntime";
import { QamProgressLeaf, QuickAccessMenu } from "./QuickAccessMenu";
import { isSafeQrLandingUrl, useQamEventSubscriptions } from "./QamQrLoginPanel";

function emitEvent(name: string, payload: unknown): void {
  for (const cb of apiListeners.get(name) ?? []) cb(payload);
}

async function flush(ticks = 6): Promise<void> {
  for (let i = 0; i < ticks; i += 1) await Promise.resolve();
}

function makeBaseStatus(overrides?: Partial<StatusResponse>): StatusResponse {
  return {
    seq: 1, boot_id: "boot-1", running: true, is_playing: true,
    position_ms: 15000, duration_ms: 180000, volume: 60,
    shuffle_state: false, repeat_state: "off", context_uri: null,
    fsm_state: "playing", fsm_reason: null, device_scope: "local",
    remote_device_name: null, travel_mode_enabled: false, playback_speed: 1.0,
    track: {
      id: "t1", uri: "spotify:track:t1", name: "Track One", artist: "Artist One",
      album: "Album One", duration_ms: 180000, is_liked: false,
    } as TrackMeta,
    settings: {
      audio_backend: "librespot", audio_quality: "320", bitrate: 320,
      normalisation: true, gapless: true, autoplay: true,
      tv_layout_override: "auto", tv_mini_hud_mode: "auto", pinned_playlists: [],
    },
    ...overrides,
  } as unknown as StatusResponse;
}

describe("qamR12Gap50A", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    apiListeners.clear();
    resetStatusSyncForTest();
    resetPlaybackStoreForTest();
    resetSettingsStoreForTest();
    setUiLanguage("en");
    mockFeatureStatuses.items = [{ id: "eco", enabled: true, active: true, quarantined: false }];
    mockRouter.MainRunningApp = undefined;
    runtimeState.currentRunningAppId = null;
    runtimeState.qamOpen = false;
    runtimeState.cachedAnimationsSuspended = false;
    runtimeState.cachedOverlayLyricsEnabled = false;
    runtimeState.cachedContextUri = null;
    delete (window as unknown as Record<string, unknown>).SteamClient;
    delete (window as unknown as Record<string, unknown>).App;
    mockBackend.getStatus.mockResolvedValue(null);
    mockBackend.getAuthStatus.mockResolvedValue({ authenticated: true, needs_reauth: false });
    mockBackend.getPendingClientId.mockResolvedValue({ pending: false });
    mockBackend.getDevices.mockResolvedValue({ ok: true, devices: [] });
    mockBackend.getDuckingState.mockResolvedValue({ is_ducked: false, has_game_override: false, effective_volume: 50 });
    mockBackend.getOfflineOutboxState.mockResolvedValue({ pending_count: 0, failed_count: 0 });
  });

  afterEach(() => {
    vi.useRealTimers();
    Object.defineProperty(document, "hidden", { configurable: true, value: false });
  });

  describe("QuickAccessMenu", () => {
    it("QamProgressLeaf covers DJ interlude, null zero-duration, slider scrub, and podcast delta", async () => {
      vi.useFakeTimers();
      const onSeekCommit = vi.fn().mockResolvedValue(undefined);
      const onCycleSpeed = vi.fn();

      const { rerender, container } = render(
        <QamProgressLeaf
          serverPositionMs={5000}
          isPlaying={false}
          durationMs={0}
          trackId="dj1"
          mediaType="dj_interlude"
          isPodcast={false}
          playbackSpeed={1}
          onSeekCommit={onSeekCommit}
          onCycleSpeed={onCycleSpeed}
        />,
      );
      expect(screen.getByText("DJ X")).toBeTruthy();

      rerender(
        <QamProgressLeaf
          serverPositionMs={0}
          isPlaying={false}
          durationMs={0}
          trackId="t0"
          isPodcast={false}
          playbackSpeed={1}
          onSeekCommit={onSeekCommit}
          onCycleSpeed={onCycleSpeed}
        />,
      );
      expect(container.firstChild).toBeNull();

      rerender(
        <QamProgressLeaf
          serverPositionMs={30000}
          isPlaying={true}
          durationMs={120000}
          trackId="pod1"
          isPodcast={true}
          playbackSpeed={1.25}
          onSeekCommit={onSeekCommit}
          onCycleSpeed={onCycleSpeed}
        />,
      );
      const slider = screen.getByRole("slider");
      fireEvent.change(slider, { target: { value: "60" } });
      await act(async () => {
        vi.advanceTimersByTime(250);
        await flush();
      });
      expect(onSeekCommit).toHaveBeenCalledWith(60000);

      const speedBtn = screen.getByText(/1\.25x/i);
      fireEvent.click(speedBtn);
      expect(onCycleSpeed).toHaveBeenCalledTimes(1);

      const buttons = screen.getAllByRole("button");
      for (const btn of buttons) {
        if (btn.textContent && (btn.textContent.includes("15") || btn.textContent.includes("30"))) {
          fireEvent.click(btn);
        }
      }
      await act(async () => {
        vi.advanceTimersByTime(250);
        await flush();
      });
    });

    it("handles profile switcher SteamID64, App fallback, throwing getter, and switch branches", async () => {
      mockRpc.getProfiles.mockResolvedValue({
        ok: true,
        active_profile_id: "p1",
        profiles: [
          { profile_id: "p1", nickname: "Main Deck" },
          { profile_id: "p2", display_name: "Partner" },
          { profile_id: "p3", spotify_user_id: "spotify_p3" },
        ],
      });
      (window as unknown as { SteamClient: unknown }).SteamClient = {
        User: { CurrentUser: { strSteamID: "76561198000000001" } },
      };
      mockRpc.notifyActiveSteamUser.mockResolvedValueOnce({
        switched: true,
        profile_name: "Main Deck",
      });

      const { unmount } = render(<QuickAccessMenu />);
      await act(async () => {
        await flush(10);
      });
      expect(mockRpc.notifyActiveSteamUser).toHaveBeenCalledWith("76561198000000001");
      expect(mockToasterToast).toHaveBeenCalled();

      const dropdown = screen.getByTestId("qam-profile-dropdown").querySelector("select");
      expect(dropdown).toBeTruthy();

      // Switch to same profile -> no-op
      fireEvent.change(dropdown!, { target: { value: "p1" } });
      await act(async () => {
        await flush();
      });
      expect(mockRpc.switchProfile).not.toHaveBeenCalled();

      // Add account option opens shared OAuthQrModal
      fireEvent.change(dropdown!, { target: { value: "__add_account__" } });
      await act(async () => {
        await flush();
      });
      expect(screen.getByTestId("oauth-qr-modal")).toBeTruthy();
      expect(mockRpc.startOAuth).toHaveBeenCalledWith("qr", "add_account");
      fireEvent.click(screen.getByTestId("oauth-qr-close-btn"));
      await act(async () => {
        await flush();
      });

      // Successful switch
      mockRpc.switchProfile.mockResolvedValueOnce({ ok: true });
      fireEvent.change(dropdown!, { target: { value: "p2" } });
      await act(async () => {
        await flush();
      });
      expect(mockRpc.switchProfile).toHaveBeenCalledWith("p2");

      // ok: false switch failure
      mockRpc.switchProfile.mockResolvedValueOnce({ ok: false });
      fireEvent.change(dropdown!, { target: { value: "p3" } });
      await act(async () => {
        await flush();
      });

      // rejected switch failure
      mockRpc.switchProfile.mockRejectedValueOnce(new Error("boom"));
      fireEvent.change(dropdown!, { target: { value: "p1" } });
      await act(async () => {
        await flush();
      });

      // profiles_changed event updates list to single profile
      act(() => {
        emitEvent("profiles_changed", {
          profiles: [{ profile_id: "only-one" }],
          active_profile_id: "only-one",
        });
      });
      const addBtn = screen.getByTestId("qam-add-account-btn");
      fireEvent.click(addBtn);
      expect(mockRpc.startOAuth).toHaveBeenCalledTimes(2);
      unmount();

      // App.GetCurrentUser fallback with steamid
      delete (window as unknown as Record<string, unknown>).SteamClient;
      (window as unknown as { App: unknown }).App = {
        GetCurrentUser: () => ({ steamid: "76561198000000002" }),
      };
      mockRpc.notifyActiveSteamUser.mockResolvedValueOnce({
        switched: false,
      });
      mockRpc.getProfiles.mockRejectedValueOnce(new Error("old backend"));
      const r2 = render(<QuickAccessMenu />);
      await act(async () => {
        await flush(8);
      });
      expect(mockRpc.notifyActiveSteamUser).toHaveBeenCalledWith("76561198000000002");
      r2.unmount();

      // Throwing SteamClient getter is swallowed safely
      Object.defineProperty(window, "SteamClient", {
        configurable: true,
        get: () => {
          throw new Error("no steamclient");
        },
      });
      const r3 = render(<QuickAccessMenu />);
      await act(async () => {
        await flush(6);
      });
      r3.unmount();
      delete (window as unknown as Record<string, unknown>).SteamClient;
    });

    it("covers refresh interval guards, catch paths, quarantine banner, quick actions, and idle card", async () => {
      vi.useFakeTimers();
      mockFeatureStatuses.items = [{ id: "eco", enabled: true, active: true, quarantined: true }];
      mockBackend.getStatus
        .mockResolvedValueOnce(
          makeBaseStatus({
            seq: 10,
            track: null as unknown as TrackMeta,
            settings: {
              audio_backend: "librespot",
              audio_quality: "320",
              bitrate: 320,
              normalisation: true,
              gapless: true,
              autoplay: true,
              tv_layout_override: "tv",
              tv_mini_hud_mode: "on",
            },
          }),
        )
        .mockRejectedValueOnce(new Error("status fail"))
        .mockResolvedValue(makeBaseStatus({ seq: 11, eco_status: { engine_sleeping: true } as StatusResponse["eco_status"] }));
      mockBackend.getDevices
        .mockResolvedValueOnce({
          ok: true,
          local_device_name: " My Deck ",
          devices: [{ id: "d1", name: "My Deck", is_active: true } as SpotifyDevice],
        });
      mockBackend.getOfflineOutboxState.mockResolvedValueOnce({
        pending_count: 1,
        failed_count: 0,
      });

      const { unmount } = render(<QuickAccessMenu />);
      await act(async () => {
        await flush(12);
      });

      expect(screen.getByTestId("qam-quarantine-banner")).toBeTruthy();
      fireEvent.click(screen.getByTestId("qam-quarantine-action-btn"));
      expect(mockBackend.openExpandedView).toHaveBeenCalledTimes(1);

      fireEvent.click(screen.getByTestId("qam-tv-mini-hud-toggle"));
      expect(mockBackend.setSetting).toHaveBeenCalledWith("tv_mini_hud_mode", "off");

      const pocketListener = vi.fn();
      window.addEventListener("deckify:pocket_mode_toggle", pocketListener);
      fireEvent.click(screen.getByTestId("qam-pocket-mode-btn"));
      expect(pocketListener).toHaveBeenCalledTimes(1);
      window.removeEventListener("deckify:pocket_mode_toggle", pocketListener);

      expect(screen.getByText("Playback Idle")).toBeTruthy();

      // Hidden document skips interval refresh
      Object.defineProperty(document, "hidden", { configurable: true, value: true });
      document.dispatchEvent(new Event("visibilitychange"));
      const callsBeforeHidden = mockBackend.getStatus.mock.calls.length;
      await act(async () => {
        vi.advanceTimersByTime(5100);
        await flush();
      });
      expect(mockBackend.getStatus.mock.calls.length).toBe(callsBeforeHidden);

      // Visible document triggers immediate refresh on visibilitychange (hits catch branch)
      Object.defineProperty(document, "hidden", { configurable: true, value: false });
      await act(async () => {
        document.dispatchEvent(new Event("visibilitychange"));
        await flush();
      });
      expect(mockBackend.getStatus.mock.calls.length).toBeGreaterThan(callsBeforeHidden);

      // Subsequent tick sets engine_sleeping -> skips next tick
      await act(async () => {
        vi.advanceTimersByTime(5100);
        await flush();
      });
      const callsBeforeSleep = mockBackend.getStatus.mock.calls.length;
      await act(async () => {
        vi.advanceTimersByTime(5100);
        await flush();
      });
      expect(mockBackend.getStatus.mock.calls.length).toBe(callsBeforeSleep);

      unmount();
      expect(runtimeState.qamOpen).toBe(false);
    });

    it("covers QR pending client ID polling and auth-clear branches in QuickAccessMenu", async () => {
      vi.useFakeTimers();
      mockBackend.getStatus.mockResolvedValue(makeBaseStatus({ seq: 1 }));
      mockBackend.getAuthStatus
        .mockResolvedValueOnce({ authenticated: false, needs_reauth: false })
        .mockResolvedValueOnce({ authenticated: false, needs_reauth: false })
        .mockResolvedValueOnce({ authenticated: false, needs_reauth: false })
        .mockResolvedValue({ authenticated: true, needs_reauth: false });
      mockBackend.getPendingClientId
        .mockResolvedValueOnce({ pending: true, masked_client_id: "ab***yz", expires_in_seconds: 90 })
        .mockResolvedValueOnce({ pending: false });
      mockBackend.startOAuth.mockResolvedValue({ ok: true, landing_url: "https://example.com/qr" });

      render(<QuickAccessMenu />);
      await act(async () => {
        await flush(10);
      });

      const qrBtn = screen.getByRole("button", { name: "Show Login QR Code" });
      await act(async () => {
        fireEvent.click(qrBtn);
        await flush(8);
      });
      expect(screen.getByTestId("mock-qr").textContent).toBe("https://example.com/qr");

      // Next interval sees pending: true
      await act(async () => {
        vi.advanceTimersByTime(5100);
        await flush(10);
      });
      expect(screen.getByTestId("qam-pending-client-id-banner")).toBeTruthy();

      // Next interval sees pending: false without confirm -> clears QR
      await act(async () => {
        vi.advanceTimersByTime(5100);
        await flush(10);
      });
      expect(screen.queryByTestId("mock-qr")).toBeNull();

      // Re-open QR while pending: false and pendingClientId is null (covers false branch of line 205)
      mockBackend.getAuthStatus.mockResolvedValue({ authenticated: false, needs_reauth: false });
      mockBackend.getPendingClientId.mockResolvedValue({ pending: false });
      const qrBtn2 = screen.getByRole("button", { name: "Show Login QR Code" });
      await act(async () => {
        fireEvent.click(qrBtn2);
        await flush(10);
        vi.advanceTimersByTime(5100);
        await flush(10);
        vi.advanceTimersByTime(5100);
        await flush(10);
      });
    });

    it("covers refreshDevices and refreshOutboxState catch blocks", async () => {
      mockBackend.getStatus.mockResolvedValue(makeBaseStatus({ seq: 2 }));
      mockBackend.getDevices.mockRejectedValueOnce(new Error("devices down"));
      mockBackend.getOfflineOutboxState.mockRejectedValueOnce(new Error("outbox down"));

      render(<QuickAccessMenu />);
      await act(async () => {
        await flush(10);
      });
      expect(mockBackend.getDevices).toHaveBeenCalledTimes(1);
      expect(mockBackend.getOfflineOutboxState).toHaveBeenCalledTimes(1);
    });

    it("covers non-ok getDevices response and status banner refresh callback", async () => {
      mockBackend.getStatus.mockResolvedValue(
        makeBaseStatus({ seq: 3, state: "offline", fsm_reason: "network" } as unknown as Partial<StatusResponse>),
      );
      mockBackend.getDevices.mockResolvedValueOnce({ ok: false, devices: [] });

      render(<QuickAccessMenu />);
      await act(async () => {
        await flush(10);
      });
      const beforeCalls = mockBackend.getStatus.mock.calls.length;
      const retryBtn = screen.getByRole("button", { name: /retry|refresh/i });
      await act(async () => {
        fireEvent.click(retryBtn);
        await flush(8);
      });
      expect(mockBackend.getStatus.mock.calls.length).toBeGreaterThan(beforeCalls);
      expect(mockBackend.getDevices).toHaveBeenCalledTimes(1);
    });
  });

  describe("QamQrLoginPanel", () => {
    it("isSafeQrLandingUrl validates all URL safety cases", () => {
      expect(isSafeQrLandingUrl("https://accounts.spotify.com/login")).toBe(true);
      expect(isSafeQrLandingUrl("http://127.0.0.1:8888/cb")).toBe(true);
      expect(isSafeQrLandingUrl("http://localhost:8888/cb")).toBe(true);
      expect(isSafeQrLandingUrl("http://example.com/cb")).toBe(false);
      expect(isSafeQrLandingUrl("https://user:pass@example.com")).toBe(false);
      expect(isSafeQrLandingUrl("javascript:alert(1)")).toBe(false);
      expect(isSafeQrLandingUrl("data:text/html,hi")).toBe(false);
      expect(isSafeQrLandingUrl("https://example.com\\path")).toBe(false);
      expect(isSafeQrLandingUrl("https://example.com/\u0007bad")).toBe(false);
      expect(isSafeQrLandingUrl("")).toBe(false);
      expect(isSafeQrLandingUrl(123)).toBe(false);
      expect(isSafeQrLandingUrl("not-a-url")).toBe(false);
    });

    it("useQamEventSubscriptions handles playback, system, outbox, and error branches", async () => {
      const dockToastEnabledRef = { current: true as boolean | undefined };
      const resilienceToastEnabledRef = { current: true as boolean | undefined };
      const handlers = {
        setIsDucked: vi.fn(),
        setHasGameOverride: vi.fn(),
        setEffectiveVolume: vi.fn(),
        setActiveGameAppId: vi.fn(),
        setIsPlaying: vi.fn(),
        setServerPositionMs: vi.fn(),
        setDurationMs: vi.fn(),
        setVolume: vi.fn(),
        setTrackMeta: vi.fn(),
        setIsLiked: vi.fn(),
        setResilienceStatus: vi.fn(),
        setEcoStatus: vi.fn(),
        setPlaybackSpeed: vi.fn(),
        setTravelModeEnabled: vi.fn(),
        setOutboxPendingCount: vi.fn(),
        setOutboxFailedCount: vi.fn(),
        dockToastEnabledRef,
        resilienceToastEnabledRef,
      };

      mockBackend.getDuckingState.mockRejectedValueOnce(new Error("duck fail"));
      const { unmount } = renderHook(() => useQamEventSubscriptions(handlers));
      await act(async () => {
        await flush();
      });

      // Null / invalid payloads ignored
      emitEvent("ducking_state_changed", null);
      emitEvent("librespot_event", null);
      emitEvent("track_metadata", null);
      emitEvent("playback_speed_changed", { speed: "bad" });
      emitEvent("travel_mode_changed", { travel_mode_enabled: "nope" });
      emitEvent("dock_audio_switched", null);
      emitEvent("resilience_status", null);
      emitEvent("eco_status_changed", null);
      emitEvent("session_restored", null);
      emitEvent("offline_outbox_ready", null);

      // Valid playback events
      emitEvent("ducking_state_changed", { is_ducked: true, has_game_override: true, effective_volume: 30 });
      expect(handlers.setIsDucked).toHaveBeenCalledWith(true);
      expect(handlers.setEffectiveVolume).toHaveBeenCalledWith(30);

      emitEvent("librespot_event", { event: "playing", position_ms: 100, duration_ms: 5000, volume: 75 });
      emitEvent("librespot_event", { event: "started" });
      emitEvent("librespot_event", { event: "paused" });
      emitEvent("librespot_event", { event: "stopped" });
      emitEvent("librespot_event", { event: "session_disconnected" });
      expect(handlers.setIsPlaying).toHaveBeenCalledWith(true);
      expect(handlers.setIsPlaying).toHaveBeenCalledWith(false);
      expect(handlers.setServerPositionMs).toHaveBeenCalledWith(100);
      expect(handlers.setDurationMs).toHaveBeenCalledWith(5000);
      expect(handlers.setVolume).toHaveBeenCalledWith(75);

      emitEvent("track_metadata", { name: "Meta", duration_ms: 4200, is_liked: true });
      emitEvent("track_metadata", { name: "MetaNoDur", duration_ms: 0 });
      expect(handlers.setTrackMeta).toHaveBeenCalledTimes(2);
      expect(handlers.setIsLiked).toHaveBeenCalledWith(true);

      emitEvent("playback_speed_changed", { speed: 1.5 });
      expect(handlers.setPlaybackSpeed).toHaveBeenCalledWith(1.5);
      emitEvent("travel_mode_changed", { travel_mode_enabled: true });
      expect(handlers.setTravelModeEnabled).toHaveBeenCalledWith(true);

      // dock_audio_switched variants
      emitEvent("dock_audio_switched", { action: "docked", sink_label: "HDMI" });
      emitEvent("dock_audio_switched", { action: "undocked", sink: "Speakers" });
      emitEvent("dock_audio_switched", { action: "error" });
      emitEvent("dock_audio_switched", { action: "unknown" });
      emitEvent("dock_audio_switched", { action: "docked", toast_enabled: false });
      dockToastEnabledRef.current = false;
      emitEvent("dock_audio_switched", { action: "docked" });
      dockToastEnabledRef.current = true;

      mockToasterToast.mockImplementationOnce(() => {
        throw new Error("toast crash");
      });
      emitEvent("dock_audio_switched", { action: "docked" });

      // soundtrack_prompt_switch with/without app_name and throwing toaster
      emitEvent("soundtrack_prompt_switch", { app_name: "Hades" });
      emitEvent("soundtrack_prompt_switch", {});
      mockToasterToast.mockImplementationOnce(() => {
        throw new Error("toast crash");
      });
      emitEvent("soundtrack_prompt_switch", { app_name: "Celeste" });

      // resilience & eco
      emitEvent("resilience_status", { held_reason: "remote_active" });
      expect(handlers.setResilienceStatus).toHaveBeenCalled();
      emitEvent("eco_status_changed", { animations_suspended: true });
      expect(runtimeState.cachedAnimationsSuspended).toBe(true);

      // session_restored variants
      emitEvent("session_restored", { track_name: "Song A", artist: "Artist A" });
      emitEvent("session_restored", { track_name: "Song B" });
      emitEvent("session_restored", {});
      emitEvent("session_restored", { toast_enabled: false });
      resilienceToastEnabledRef.current = false;
      emitEvent("session_restored", { track_name: "Muted" });
      resilienceToastEnabledRef.current = true;
      mockToasterToast.mockImplementationOnce(() => {
        throw new Error("toast crash");
      });
      emitEvent("session_restored", { track_name: "Boom" });

      // outbox events clamp negative counts
      emitEvent("offline_outbox_ready", { pending_count: -3, failed_count: 2 });
      emitEvent("offline_outbox_updated", { pending_count: 4, failed_count: -1 });
      expect(handlers.setOutboxPendingCount).toHaveBeenCalledWith(0);
      expect(handlers.setOutboxFailedCount).toHaveBeenCalledWith(2);
      expect(handlers.setOutboxPendingCount).toHaveBeenCalledWith(4);
      expect(handlers.setOutboxFailedCount).toHaveBeenCalledWith(0);

      unmount();
    });

  });
});
