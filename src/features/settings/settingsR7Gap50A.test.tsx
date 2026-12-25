import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { OfflineDownloadItem, ResilienceStatusInfo, StatusResponse } from "../../contracts/types";
import { GAMEPAD_BUTTON } from "../../core/chords";
import { setUiLanguage, useTranslation } from "../../i18n";

const mockTheme = vi.hoisted(() => ({ syncThemeFromState: vi.fn().mockResolvedValue(undefined) }));
vi.mock("../../core/themeBus", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../core/themeBus")>();
  return { ...actual, syncThemeFromState: (...args: unknown[]) => mockTheme.syncThemeFromState(...args) };
});

const mockRpc = vi.hoisted(() => ({
  setSetting: vi.fn().mockResolvedValue({ ok: true }),
  setAudioSink: vi.fn().mockResolvedValue({ ok: true }),
  setEqBands: vi.fn().mockResolvedValue({ ok: true }),
  setEqPreamp: vi.fn().mockResolvedValue({ ok: true }),
  setSleepTimer: vi.fn().mockResolvedValue({ ok: true }),
  restoreBookmark: vi.fn().mockResolvedValue({ ok: true }),
  dismissBookmark: vi.fn().mockResolvedValue({ ok: true }),
  clearLyricsCache: vi.fn().mockResolvedValue({ ok: true }),
  resetListeningStats: vi.fn().mockResolvedValue({ ok: true }),
  setTravelMode: vi.fn().mockResolvedValue({ ok: true }),
  toggleOfflineDownload: vi.fn().mockResolvedValue({ ok: true }),
  removeAllOfflineDownloads: vi.fn().mockResolvedValue({ ok: true }),
  setOfflineStoragePath: vi.fn().mockResolvedValue({ ok: true, path: "/mnt/sd/deckify" }),
  getOfflineDownloadsList: vi.fn().mockResolvedValue({ ok: true, items: [], disk: { free_gb: 20.5, min_free_gb: 2.0 } }),
  getOfflineCacheUsage: vi.fn().mockResolvedValue({ ok: true, used_mb: 10, quota_mb: 500 }),
  clearOfflineCache: vi.fn().mockResolvedValue({ ok: true }),
  getOutboxQueue: vi.fn().mockResolvedValue({ ok: true, pending: [], failed: [] }),
  dismissFailedOutbox: vi.fn().mockResolvedValue({ ok: true }),
  clearOutbox: vi.fn().mockResolvedValue({ ok: true }),
  syncOutboxNow: vi.fn().mockResolvedValue({ ok: true }),
  getStorageUsage: vi.fn().mockResolvedValue({ ok: true, image_cache: { bytes: 0, files: 0, path: "" }, lyrics_cache: { bytes: 0, files: 0, path: "" }, spotify_cache: { bytes: 0, files: 0, path: "" }, offline_summary: { bytes: 0, count: 0 }, disk: { free_bytes: 1024, total_bytes: 2048, path: "/tmp" } }),
  getDeckyHealth: vi.fn().mockResolvedValue({ ok: true, decky_version: "3.1.0", plugin_runtime_ok: true, cef_cdp_reachable: true, cef_port: 9229 }),
  getDeprecationWarnings: vi.fn().mockResolvedValue({ ok: true, warnings: [] }),
  getAudioSinks: vi.fn().mockResolvedValue({ ok: true, sinks: [] }),
  getBtAudioProfiles: vi.fn().mockResolvedValue({ ok: true, profiles: [] }),
  getSpotifyClientAuthStatus: vi.fn().mockResolvedValue({ ok: true, running: false, logged_in: false }),
}));

vi.mock("../../core/rpcClient", () => ({
  rpcClient: {
    setSetting: (...args: unknown[]) => mockRpc.setSetting(...args),
    setAudioSink: (...args: unknown[]) => mockRpc.setAudioSink(...args),
    setEqBands: (...args: unknown[]) => mockRpc.setEqBands(...args),
    setEqPreamp: (...args: unknown[]) => mockRpc.setEqPreamp(...args),
    setSleepTimer: (...args: unknown[]) => mockRpc.setSleepTimer(...args),
    restoreBookmark: (...args: unknown[]) => mockRpc.restoreBookmark(...args),
    dismissBookmark: (...args: unknown[]) => mockRpc.dismissBookmark(...args),
    clearLyricsCache: (...args: unknown[]) => mockRpc.clearLyricsCache(...args),
    resetListeningStats: (...args: unknown[]) => mockRpc.resetListeningStats(...args),
    setTravelMode: (...args: unknown[]) => mockRpc.setTravelMode(...args),
    toggleOfflineDownload: (...args: unknown[]) => mockRpc.toggleOfflineDownload(...args),
    removeAllOfflineDownloads: (...args: unknown[]) => mockRpc.removeAllOfflineDownloads(...args),
    setOfflineStoragePath: (...args: unknown[]) => mockRpc.setOfflineStoragePath(...args),
    getOfflineDownloadsList: (...args: unknown[]) => mockRpc.getOfflineDownloadsList(...args),
    getOfflineCacheUsage: (...args: unknown[]) => mockRpc.getOfflineCacheUsage(...args),
    clearOfflineCache: (...args: unknown[]) => mockRpc.clearOfflineCache(...args),
    getOutboxQueue: (...args: unknown[]) => mockRpc.getOutboxQueue(...args),
    dismissFailedOutbox: (...args: unknown[]) => mockRpc.dismissFailedOutbox(...args),
    clearOutbox: (...args: unknown[]) => mockRpc.clearOutbox(...args),
    syncOutboxNow: (...args: unknown[]) => mockRpc.syncOutboxNow(...args),
    getStorageUsage: (...args: unknown[]) => mockRpc.getStorageUsage(...args),
    getDeckyHealth: (...args: unknown[]) => mockRpc.getDeckyHealth(...args),
    getDeprecationWarnings: (...args: unknown[]) => mockRpc.getDeprecationWarnings(...args),
    getAudioSinks: (...args: unknown[]) => mockRpc.getAudioSinks(...args),
    listAudioSinks: vi.fn().mockResolvedValue({ ok: true, sinks: [] }),
    getBtAudioProfiles: (...args: unknown[]) => mockRpc.getBtAudioProfiles(...args),
    getSpotifyClientAuthStatus: (...args: unknown[]) => mockRpc.getSpotifyClientAuthStatus(...args),
    getEqPresets: vi.fn().mockResolvedValue({ ok: true, presets: [] }),
    getEcoStatus: vi.fn().mockResolvedValue({ ok: true, animations_suspended: false }),
    getDockStatus: vi.fn().mockResolvedValue({ ok: true }),
    getMprisStatus: vi.fn().mockResolvedValue({ ok: true }),
    getBluetoothProfiles: vi.fn().mockResolvedValue({ ok: true, profiles: [] }),
    listProfileBackups: vi.fn().mockResolvedValue({ ok: true, backups: [] }),
    getHaStatus: vi.fn().mockResolvedValue({ ok: true, has_webhook_token: false, has_mqtt_credentials: false }),
    getSpotifyFlatpakStatus: vi.fn().mockResolvedValue({ ok: true, state: "idle", installed: false, scope: "none", flatpak_available: true, running: false }),
    getSafeModeStatus: vi.fn().mockResolvedValue({ ok: true, safe_mode_active: false, has_snapshot: false, snapshot_features: {}, quarantined_features: [] }),
    getProfiles: vi.fn().mockResolvedValue({ ok: true, profiles: [], active_profile_id: null, max_profiles: 5 }),
    getSteamUsers: vi.fn().mockResolvedValue({ ok: true, users: [] }),
    getResilienceStatus: vi.fn().mockResolvedValue({ ok: true }),
    getFeatureStatuses: vi.fn().mockResolvedValue({ ok: true, features: [] }),
  },
}));

vi.mock("@decky/api", () => ({
  toaster: { toast: vi.fn() },
  callable: () => vi.fn().mockResolvedValue({ ok: true }),
  addEventListener: vi.fn(() => "tok-r7"),
  removeEventListener: vi.fn(),
}));

const capturedFocusHandlers = vi.hoisted(() => ({ buttonDown: [] as Array<(e: unknown) => void> }));
vi.mock("@decky/ui", async () => {
  const { createDeckyUiMock, MockFocusable } = await import("../../test/deckyUiMock");
  const base = createDeckyUiMock() as Record<string, unknown>;
  return {
    ...base,
    Focusable: (props: Record<string, unknown>) => {
      if (typeof props.onButtonDown === "function") capturedFocusHandlers.buttonDown.push(props.onButtonDown as (e: unknown) => void);
      return <MockFocusable {...(props as Record<string, unknown>)} />;
    },
  };
});

import {
  SETTINGS_CATEGORIES, cycleSettingsCategory, filterSettingsEntries, getLastSettingsCategory,
  isSettingsCategoryId, matchesSearch, setLastSettingsCategory, type SettingsCategoryId, type SettingsEntry,
} from "./settingsRegistry";
import { SettingsTab, type SettingsTabProps } from "./SettingsTab";
import {
  CrossfadeSettingRow, OfflineTravelSection, __resetPendingSleepShutdownPref, applyOfflineStoragePath,
  formatSleepRemaining, renderHeldBookmarkBanner, renderMetaSlider, renderOfflineDownloadsList,
  renderOfflineStorageCard, renderOfflineSyncQueueCard, renderOfflineTravelModeCard,
  renderPlaybackEngineCard, renderResilienceSettingsCard, renderSleepTimerSettingsCard,
} from "./settingsPlaybackCards";

type TFn = ReturnType<typeof useTranslation>["t"];
const fakeT = ((key: string, params?: Record<string, unknown>) =>
  params ? `${key}:${JSON.stringify(params)}` : key) as unknown as TFn;
const waitDedup = () => new Promise((r) => setTimeout(r, 110));
const sampleStatus = (settings: Record<string, unknown> = {}, extra: Record<string, unknown> = {}) =>
  ({ authenticated: true, audio_backend: "librespot", settings, ...extra }) as unknown as StatusResponse;

function makeTabProps(overrides: Partial<SettingsTabProps> = {}): SettingsTabProps {
  return {
    status: sampleStatus({ accent_theme: "spotify_green", eq_preset: "flat", mpris_enabled: true, overlay_enabled: false, gamepad_chords_enabled: true, trigger_nav_enabled: true }),
    ecoStatus: { enabled: true, on_battery: true, is_docked: false, animations_suspended: false, engine_sleeping: false, status: "on_battery_active" } as unknown as SettingsTabProps["ecoStatus"],
    refreshStatus: vi.fn(),
    showToast: vi.fn(),
    onLaunchOnboarding: vi.fn(),
    ...overrides,
  };
}

describe("settingsR7Gap50A", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    capturedFocusHandlers.buttonDown = [];
    setUiLanguage("en");
    setLastSettingsCategory("general");
    __resetPendingSleepShutdownPref();
    mockRpc.setSetting.mockResolvedValue({ ok: true });
    mockRpc.setSleepTimer.mockResolvedValue({ ok: true });
    mockRpc.restoreBookmark.mockResolvedValue({ ok: true });
    mockRpc.dismissBookmark.mockResolvedValue({ ok: true });
    mockRpc.setTravelMode.mockResolvedValue({ ok: true });
    mockRpc.toggleOfflineDownload.mockResolvedValue({ ok: true });
    mockRpc.removeAllOfflineDownloads.mockResolvedValue({ ok: true });
    mockRpc.setOfflineStoragePath.mockResolvedValue({ ok: true, path: "/mnt/sd/deckify" });
    mockRpc.getOfflineDownloadsList.mockResolvedValue({ ok: true, items: [], disk: { free_gb: 20.5, min_free_gb: 2.0 } });
    mockRpc.getOfflineCacheUsage.mockResolvedValue({ ok: true, used_mb: 10, quota_mb: 500 });
    mockRpc.clearOfflineCache.mockResolvedValue({ ok: true });
    mockRpc.getOutboxQueue.mockResolvedValue({ ok: true, pending: [], failed: [] });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  describe("settingsRegistry", () => {
    it("validates category ids and ignores invalid values in setLastSettingsCategory", () => {
      expect(isSettingsCategoryId("general")).toBe(true);
      expect(isSettingsCategoryId("audio_dsp")).toBe(true);
      expect(isSettingsCategoryId("invalid_cat")).toBe(false);
      expect(isSettingsCategoryId(null)).toBe(false);
      expect(isSettingsCategoryId(123)).toBe(false);

      setLastSettingsCategory("audio_dsp");
      expect(getLastSettingsCategory()).toBe("audio_dsp");
      setLastSettingsCategory("not_a_category" as SettingsCategoryId);
      expect(getLastSettingsCategory()).toBe("audio_dsp");
    });

    it("cycles forward and backward with wrap-around and handles unknown current id", () => {
      const first = SETTINGS_CATEGORIES[0].id;
      const second = SETTINGS_CATEGORIES[1].id;
      const last = SETTINGS_CATEGORIES[SETTINGS_CATEGORIES.length - 1].id;

      expect(cycleSettingsCategory(first, 1)).toBe(second);
      expect(cycleSettingsCategory(first, -1)).toBe(last);
      expect(cycleSettingsCategory(last, 1)).toBe(first);
      expect(cycleSettingsCategory(second, -1)).toBe(first);
      // Unknown current falls back to index 0
      expect(cycleSettingsCategory("unknown" as SettingsCategoryId, 1)).toBe(second);
      expect(cycleSettingsCategory("unknown" as SettingsCategoryId, -1)).toBe(last);
    });

    it("matches search queries with empty string, missing keywords, and multi-token matching", () => {
      const entryNoKw = { title: "Equalizer Preset" };
      const entryWithKw = { title: "Eco Mode", keywords: "battery power sleep" };

      expect(matchesSearch(entryNoKw, "")).toBe(true);
      expect(matchesSearch(entryNoKw, "   ")).toBe(true);
      expect(matchesSearch(entryNoKw, "equalizer")).toBe(true);
      expect(matchesSearch(entryNoKw, "equalizer missing")).toBe(false);
      expect(matchesSearch(entryWithKw, "eco sleep")).toBe(true);
      expect(matchesSearch(entryWithKw, "BATTERY power")).toBe(true);

      const entries: SettingsEntry[] = [
        { id: "a", categoryId: "audio_dsp", title: "Equalizer", node: null },
        { id: "b", categoryId: "general", title: "Eco Mode", keywords: "battery", node: null },
      ];
      expect(filterSettingsEntries(entries, "battery").map((e) => e.id)).toEqual(["b"]);
      expect(filterSettingsEntries(entries, "").length).toBe(2);
    });
  });

  describe("SettingsTab trigger navigation and artwork branches", () => {
    it("handles L2/R2, TRIGGER_LEFT/RIGHT, SECONDARY_LEFT/RIGHT, and ignores unknown buttons", () => {
      render(<SettingsTab {...makeTabProps({ status: null, ecoStatus: null })} />);
      const handler = capturedFocusHandlers.buttonDown[capturedFocusHandlers.buttonDown.length - 1];
      expect(handler).toBeTypeOf("function");

      const pd = vi.fn();
      const sp = vi.fn();

      // Unknown / missing button -> no-op
      act(() => handler(undefined));
      act(() => handler({ detail: {} }));
      act(() => handler({ detail: { button: "A" }, preventDefault: pd, stopPropagation: sp }));
      expect(pd).not.toHaveBeenCalled();
      expect(getLastSettingsCategory()).toBe("general");

      // Forward variants
      act(() => handler({ detail: { button: GAMEPAD_BUTTON.TRIGGER_RIGHT }, preventDefault: pd, stopPropagation: sp }));
      expect(getLastSettingsCategory()).toBe("playback_engine");
      act(() => handler({ detail: { button: "R2" }, preventDefault: pd, stopPropagation: sp }));
      expect(getLastSettingsCategory()).toBe("audio_dsp");
      act(() => handler({ detail: { button: "TRIGGER_RIGHT" }, preventDefault: pd, stopPropagation: sp }));
      expect(getLastSettingsCategory()).toBe("appearance_hud");
      act(() => handler({ detail: { button: "SECONDARY_RIGHT" }, preventDefault: pd, stopPropagation: sp }));
      expect(getLastSettingsCategory()).toBe("controls_chords");

      // Backward variants
      act(() => handler({ detail: { button: GAMEPAD_BUTTON.TRIGGER_LEFT }, preventDefault: pd, stopPropagation: sp }));
      expect(getLastSettingsCategory()).toBe("appearance_hud");
      act(() => handler({ detail: { button: "L2" }, preventDefault: pd, stopPropagation: sp }));
      expect(getLastSettingsCategory()).toBe("audio_dsp");
      act(() => handler({ detail: { button: "TRIGGER_LEFT" }, preventDefault: pd, stopPropagation: sp }));
      expect(getLastSettingsCategory()).toBe("playback_engine");
      act(() => handler({ detail: { button: "SECONDARY_LEFT" }, preventDefault: pd, stopPropagation: sp }));
      expect(getLastSettingsCategory()).toBe("general");

      expect(pd).toHaveBeenCalledTimes(8);
      expect(sp).toHaveBeenCalledTimes(8);
    });

    it("resolves artwork from track.image_url and renders search matches across categories", async () => {
      render(
        <SettingsTab
          {...makeTabProps({
            status: sampleStatus({ accent_theme: "spotify_green" }, { track: { image_url: "https://ex/i.jpg" } }),
          })}
        />,
      );
      const searchBox = screen.getByTestId("settings-search-input");
      const input = (searchBox.tagName === "INPUT"
        ? searchBox
        : searchBox.querySelector("input") ?? screen.getByRole("textbox")) as HTMLInputElement;

      fireEvent.change(input, { target: { value: "eco" } });
      await waitFor(() => {
        expect(screen.getByTestId("settings-search-results")).toBeTruthy();
        expect(screen.queryByTestId("settings-search-empty")).toBeNull();
      });
    });
  });

  describe("settingsPlaybackCards", () => {
    it("saves crossfade on spotify_client, clears debounce timer on rapid changes, and handles thrown error", async () => {
      vi.useFakeTimers();
      const showToast = vi.fn();
      const refreshStatus = vi.fn();
      const { unmount } = render(
        <CrossfadeSettingRow initialValue={1} audioBackend="spotify_client" showToast={showToast} refreshStatus={refreshStatus} />,
      );

      const slider = screen.getByRole("slider");
      // Rapid changes should clear previous timer
      fireEvent.change(slider, { target: { value: "4" } });
      fireEvent.change(slider, { target: { value: "6" } });
      await act(async () => {
        vi.advanceTimersByTime(320);
      });
      expect(mockRpc.setSetting).toHaveBeenCalledTimes(1);
      expect(mockRpc.setSetting).toHaveBeenCalledWith("crossfade_seconds", 6);
      expect(refreshStatus).toHaveBeenCalledTimes(1);

      // Thrown error rolls back
      mockRpc.setSetting.mockRejectedValueOnce(new Error("rpc fail"));
      fireEvent.change(slider, { target: { value: "9" } });
      await act(async () => {
        vi.advanceTimersByTime(320);
      });
      expect(showToast).toHaveBeenCalledWith("Failed to save Crossfade setting — please try again.");
      expect((screen.getByRole("slider") as HTMLInputElement).value).toBe("1");

      // Pending timer cleared on unmount
      fireEvent.change(slider, { target: { value: "3" } });
      unmount();
      await act(async () => {
        vi.advanceTimersByTime(500);
      });
      expect(mockRpc.setSetting).toHaveBeenCalledTimes(2);
    });

    it("covers PlaybackEngine switching, lossless disabled/enabled, and client status labels", async () => {
      const checkClient = vi.fn();
      const showToast = vi.fn();
      const refreshStatus = vi.fn();

      const { rerender } = render(
        renderPlaybackEngineCard({
          t: fakeT,
          audioBackend: "librespot",
          audioQuality: "160",
          officialClientStatus: null,
          checkOfficialClient: checkClient,
          showToast,
          refreshStatus,
        }),
      );
      fireEvent.click(screen.getByText("Librespot (Built-in)"));
      await waitFor(() => expect(mockRpc.setSetting).toHaveBeenCalledWith("audio_backend", "librespot"));

      // lossless disabled under librespot
      mockRpc.setSetting.mockClear();
      fireEvent.click(screen.getByText("FLAC Lossless"));
      expect(mockRpc.setSetting).not.toHaveBeenCalled();

      fireEvent.click(screen.getByText("Official Spotify Client"));
      await waitFor(() => {
        expect(mockRpc.setSetting).toHaveBeenCalledWith("audio_backend", "spotify_client");
        expect(checkClient).toHaveBeenCalled();
      });

      rerender(
        renderPlaybackEngineCard({
          t: fakeT,
          audioBackend: "spotify_client",
          audioQuality: "320",
          officialClientStatus: { running: true, logged_in: false },
          checkOfficialClient: checkClient,
          showToast,
          refreshStatus,
        }),
      );
      expect(screen.getByText("Running (Awaiting Login/Zeroconf link)")).toBeTruthy();
      await waitDedup();
      fireEvent.click(screen.getByText("FLAC Lossless"));
      await waitFor(() => expect(mockRpc.setSetting).toHaveBeenCalledWith("audio_quality", "lossless"));
      expect(showToast).toHaveBeenCalledWith("Quality set to FLAC Lossless");

      rerender(
        renderPlaybackEngineCard({
          t: fakeT,
          audioBackend: "spotify_client",
          audioQuality: "320",
          officialClientStatus: null,
          checkOfficialClient: checkClient,
          showToast,
          refreshStatus,
        }),
      );
      expect(screen.getByText("Not detected / starting")).toBeTruthy();
    });

    it("covers HeldBookmarkBanner variants and ResilienceSettingsCard toggles + error paths", async () => {
      const updateSetting = vi.fn().mockResolvedValue(undefined);
      const showToast = vi.fn();
      const refreshStatus = vi.fn();
      const setLiveRes = vi.fn();

      const { rerender } = render(
        renderHeldBookmarkBanner({
          bookmark: { track_uri: "spotify:track:9", track_name: "Solo Track" } as never,
          reasonLabel: "Expired",
          onResume: vi.fn(),
          onDismiss: vi.fn(),
        }),
      );
      expect(screen.getByText(/Solo Track/)).toBeTruthy();

      rerender(
        renderHeldBookmarkBanner({
          bookmark: { track_uri: "spotify:track:uri-only" } as never,
          reasonLabel: "Expired",
          onResume: vi.fn(),
          onDismiss: vi.fn(),
        }),
      );
      expect(screen.getByText(/spotify:track:uri-only/)).toBeTruthy();

      const resFallback: ResilienceStatusInfo = {
        onevent_healthy: false,
        polling_mode: "poll",
        held_reason: "expired",
        held_bookmark: { track_uri: "spotify:track:1", track_name: "Song A", artist: "Artist B" },
      } as unknown as ResilienceStatusInfo;

      rerender(
        renderResilienceSettingsCard({
          t: fakeT,
          status: sampleStatus({ resilience_bookmark_never_expires: false }),
          localSettings: {},
          resilienceStatus: resFallback,
          setLiveResilienceStatus: setLiveRes,
          updateSetting,
          showToast,
          refreshStatus,
        }),
      );
      expect(screen.getByText("Fallback Poll (3s)")).toBeTruthy();
      expect(screen.getByText("Bookmark expired")).toBeTruthy();

      // Toggle all resilience switches and slider
      const switches = screen.getAllByRole("switch");
      for (const sw of switches) {
        fireEvent.click(sw);
      }
      expect(updateSetting).toHaveBeenCalledWith("resilience_auto_resume", false);
      expect(updateSetting).toHaveBeenCalledWith("resilience_bookmark_never_expires", true);
      expect(updateSetting).toHaveBeenCalledWith("resilience_toast_enabled", false);
      expect(updateSetting).toHaveBeenCalledWith("resilience_prompt_held_enabled", false);

      fireEvent.change(screen.getByRole("slider"), { target: { value: "6" } });
      expect(updateSetting).toHaveBeenCalledWith("resilience_bookmark_expiry_hours", 6);

      // restoreBookmark error branches
      mockRpc.restoreBookmark.mockResolvedValueOnce({ ok: false, error: "expired_err" });
      fireEvent.click(screen.getByText("Resume Bookmark"));
      await waitFor(() => expect(showToast).toHaveBeenCalledWith("expired_err"));

      mockRpc.restoreBookmark.mockResolvedValueOnce({ ok: false });
      fireEvent.click(screen.getByText("Resume Bookmark"));
      await waitFor(() => expect(showToast).toHaveBeenCalledWith("Failed to restore bookmark"));

      // setLiveResilienceStatus updater called on success
      mockRpc.restoreBookmark.mockResolvedValueOnce({ ok: true });
      fireEvent.click(screen.getByText("Resume Bookmark"));
      await waitFor(() => expect(setLiveRes).toHaveBeenCalled());
      const updater = setLiveRes.mock.calls[0][0] as (prev: ResilienceStatusInfo | null) => ResilienceStatusInfo | null;
      expect(updater(null)).toBeNull();
      expect(updater(resFallback)?.held_bookmark).toBeNull();
    });

    it("covers SleepTimer pending preference, end_of_track preservation, preset buttons, and fade slider", async () => {
      const updateSetting = vi.fn().mockResolvedValue(undefined);
      const showToast = vi.fn();
      const refreshStatus = vi.fn();

      expect(formatSleepRemaining({ active: true, fading: false, remaining_seconds: 0, shutdown_on_finish: false })).toBe(
        "Remaining: 0 min",
      );

      // Inactive timer: toggling power-off stores pending pref only, does NOT call setSleepTimer
      const { rerender } = render(
        renderSleepTimerSettingsCard({
          status: sampleStatus({ sleep_timer_fade_enabled: true }),
          localSettings: {},
          updateSetting,
          showToast,
          refreshStatus,
        }),
      );
      fireEvent.click(screen.getByText("Power off Steam Deck when timer finishes"));
      await waitFor(() => expect(showToast).toHaveBeenCalledWith("Power off Deck enabled"));
      expect(mockRpc.setSleepTimer).not.toHaveBeenCalled();

      // Re-render (simulating refreshStatus) so pendingSleepShutdownPref is read
      rerender(
        renderSleepTimerSettingsCard({
          status: sampleStatus({ sleep_timer_fade_enabled: true }),
          localSettings: {},
          updateSetting,
          showToast,
          refreshStatus,
        }),
      );
      // Starting 30m applies pendingShutdownPref=true
      fireEvent.click(screen.getByText("30m"));
      await waitFor(() => expect(mockRpc.setSleepTimer).toHaveBeenCalledWith(30, true, false));

      fireEvent.click(screen.getByText("Off"));
      await waitFor(() => expect(mockRpc.setSleepTimer).toHaveBeenCalledWith(null, false, false));

      fireEvent.click(screen.getByRole("switch"));
      await waitFor(() => expect(updateSetting).toHaveBeenCalledWith("sleep_timer_fade_enabled", false));

      fireEvent.change(screen.getByRole("slider"), { target: { value: "45" } });
      await waitFor(() => expect(updateSetting).toHaveBeenCalledWith("sleep_timer_fade_duration", 45));

      // Active end_of_track timer preserves end_of_track when toggling power-off
      rerender(
        renderSleepTimerSettingsCard({
          status: sampleStatus({}, { sleep_timer: { active: true, end_of_track: true, remaining_seconds: 0, shutdown_on_finish: true } }),
          localSettings: {},
          updateSetting,
          showToast,
          refreshStatus,
        }),
      );
      await waitDedup();
      fireEvent.click(screen.getByText("Power off Steam Deck when timer finishes"));
      await waitFor(() => expect(mockRpc.setSleepTimer).toHaveBeenCalledWith(null, false, true));
    });

    it("covers renderMetaSlider tenths mode, applyOfflineStoragePath branches, and OfflineStorageCard", async () => {
      const updateSetting = vi.fn().mockResolvedValue(undefined);
      const { rerender } = render(
        renderMetaSlider({
          label: "Step",
          metaKey: "nonexistent.key",
          fallback: [0, 5, 0.1, 1],
          localSettings: {},
          remoteSettings: undefined,
          settingKey: "step_val",
          tenths: true,
          updateSetting,
        }),
      );
      fireEvent.change(screen.getByRole("slider"), { target: { value: "2.34" } });
      await waitFor(() => expect(updateSetting).toHaveBeenCalledWith("step_val", 2.3));

      const showToast = vi.fn();
      const loadDownloads = vi.fn().mockResolvedValue(undefined);
      const onReload = vi.fn();
      const refreshStatus = vi.fn();
      const setApplying = vi.fn();

      mockRpc.setOfflineStoragePath.mockResolvedValueOnce({ ok: true, path: "/mnt/sd/new" });
      await applyOfflineStoragePath({
        pathInput: "/mnt/sd/new",
        setIsApplyingPath: setApplying,
        showToast,
        loadDownloads,
        onReloadOfflineDownloads: onReload,
        refreshStatus,
      });
      expect(onReload).toHaveBeenCalled();
      expect(showToast).toHaveBeenCalledWith("Offline storage path updated: /mnt/sd/new");

      mockRpc.setOfflineStoragePath.mockResolvedValueOnce({ ok: false });
      await applyOfflineStoragePath({
        pathInput: "/bad",
        setIsApplyingPath: setApplying,
        showToast,
        loadDownloads,
        refreshStatus,
      });
      expect(showToast).toHaveBeenCalledWith("Failed to update offline storage path");

      mockRpc.setOfflineStoragePath.mockRejectedValueOnce(new Error("io"));
      await applyOfflineStoragePath({
        pathInput: "/boom",
        setIsApplyingPath: setApplying,
        showToast,
        loadDownloads,
        refreshStatus,
      });
      expect(showToast).toHaveBeenCalledWith("Failed to update offline storage path");

      const onChangeQuota = vi.fn();
      const onChangePath = vi.fn();
      const onApplyPath = vi.fn();
      const onClearCache = vi.fn();
      const onOpenBulk = vi.fn();

      rerender(
        renderOfflineStorageCard({
          t: fakeT,
          items: [{ uri: "u1", name: "Album", type: "album", offline_state: "downloaded", offline_progress: 100 } as OfflineDownloadItem],
          freeGb: null,
          offlineMinFreeGb: 3,
          offlineStoragePath: "/mnt/sd",
          cacheQuotaMb: 500,
          cacheUsage: { usedMb: 12.3, quotaMb: 500 },
          isClearingCache: false,
          pathInput: "/mnt/sd",
          isApplyingPath: false,
          onChangePathInput: onChangePath,
          onApplyPath,
          onClearCache,
          onUpdateSetting: updateSetting,
          onChangeQuotaLocal: onChangeQuota,
          onRemoveSingle: vi.fn(),
          onOpenBulkDelete: onOpenBulk,
        }),
      );
      expect(screen.getByText(/Checking disk/)).toBeTruthy();
      const sliders = screen.getAllByRole("slider");
      fireEvent.change(sliders[0], { target: { value: "5" } });
      expect(updateSetting).toHaveBeenCalledWith("offline_min_free_gb", 5);
      fireEvent.change(sliders[1], { target: { value: "640" } });
      expect(onChangeQuota).toHaveBeenCalled();

      fireEvent.change(screen.getByRole("textbox"), { target: { value: "/new/path" } });
      expect(onChangePath).toHaveBeenCalledWith("/new/path");
      fireEvent.click(screen.getByTestId("apply-storage-path-btn"));
      expect(onApplyPath).toHaveBeenCalled();
      fireEvent.click(screen.getByTestId("clear-cache-btn"));
      expect(onClearCache).toHaveBeenCalled();
      fireEvent.click(screen.getByTestId("remove-all-offline-btn"));
      expect(onOpenBulk).toHaveBeenCalled();

      rerender(
        renderOfflineTravelModeCard({
          travelModeEnabled: false,
          travelModeAutoEnabled: false,
          travelModeShowWhenOnline: false,
          onToggleTravel: vi.fn(),
          onToggleAutoTravel: vi.fn(),
          onToggleShowOnline: vi.fn(),
          t: fakeT,
        }),
      );
      expect(screen.getAllByRole("switch")).toHaveLength(3);

      rerender(
        renderOfflineDownloadsList({
          items: [{ uri: "u2", name: "Track", type: "album", offline_state: "downloaded", offline_progress: 100 } as OfflineDownloadItem],
          onRemoveSingle: vi.fn(),
        }),
      );
      expect(screen.getByText("album")).toBeTruthy();

      const onDismiss = vi.fn();
      const onClear = vi.fn();
      const onSync = vi.fn();
      rerender(
        renderOfflineSyncQueueCard({
          t: fakeT,
          outboxState: {
            pendingCount: 2,
            failedCount: 1,
            pending: [],
            failed: [{ id: "f1", mutation_type: "unlike", target_uri: "u1" }] as never,
          },
          isSyncingOutbox: false,
          onDismissFailed: onDismiss,
          onClear,
          onSyncNow: onSync,
        }),
      );
      fireEvent.click(screen.getByTestId("dismiss-failed-outbox-btn"));
      fireEvent.click(screen.getByTestId("clear-outbox-btn"));
      fireEvent.click(screen.getByTestId("sync-now-outbox-btn"));
      expect(onDismiss).toHaveBeenCalled();
      expect(onClear).toHaveBeenCalled();
      expect(onSync).toHaveBeenCalled();
    });

    it("covers OfflineTravelSection travel toggles, remove single, and bulk delete error/success paths", async () => {
      const showToast = vi.fn();
      const refreshStatus = vi.fn();
      const onUpdate = vi.fn().mockResolvedValue(undefined);
      const onReload = vi.fn();
      const items: OfflineDownloadItem[] = [
        { uri: "spotify:pl:1", name: "Roadtrip", type: "playlist", offline_state: "downloaded", offline_progress: 100, size_bytes: 2048 } as OfflineDownloadItem,
      ];
      mockRpc.getOfflineDownloadsList.mockResolvedValue({
        ok: true,
        items,
        disk: { free_gb: 12.0, min_free_gb: 2.0 },
      });

      const { rerender } = render(
        <OfflineTravelSection
          travelModeEnabled={false}
          travelModeAutoEnabled={false}
          offlineMinFreeGb={2}
          offlineStoragePath="/mnt/sd"
          onUpdateSetting={onUpdate}
          onReloadOfflineDownloads={onReload}
          showToast={showToast}
          refreshStatus={refreshStatus}
        />,
      );
      await waitFor(() => expect(screen.getByTestId("remove-offline-item-spotify:pl:1")).toBeTruthy());

      // Toggle travel mode without callback -> rpcClient.setTravelMode
      const switches = screen.getAllByRole("switch");
      fireEvent.click(switches[0]);
      await waitFor(() => expect(mockRpc.setTravelMode).toHaveBeenCalledWith(true, true));
      fireEvent.click(switches[1]);
      await waitFor(() => expect(onUpdate).toHaveBeenCalledWith("travel_mode_auto_enabled", true));
      fireEvent.click(switches[2]);
      expect(onUpdate).toHaveBeenCalledWith("travel_mode_show_when_online", true);

      // Remove single: failure then thrown then success
      mockRpc.toggleOfflineDownload.mockResolvedValueOnce({ ok: false, error: "busy" });
      fireEvent.click(screen.getByTestId("remove-offline-item-spotify:pl:1"));
      await waitFor(() => expect(showToast).toHaveBeenCalledWith("busy"));

      mockRpc.toggleOfflineDownload.mockRejectedValueOnce(new Error("fail"));
      fireEvent.click(screen.getByTestId("remove-offline-item-spotify:pl:1"));
      await waitFor(() => expect(showToast).toHaveBeenCalledWith("Failed to remove Roadtrip"));

      mockRpc.toggleOfflineDownload.mockResolvedValueOnce({ ok: true });
      fireEvent.click(screen.getByTestId("remove-offline-item-spotify:pl:1"));
      await waitFor(() => expect(showToast).toHaveBeenCalledWith("Removed offline download: Roadtrip"));

      // Bulk delete modal cancel & confirm error/success
      fireEvent.click(screen.getByTestId("remove-all-offline-btn"));
      const cancelBtn = screen.getByRole("button", { name: /cancel/i });
      fireEvent.click(cancelBtn);
      expect(screen.queryByRole("heading", { name: /Remove All/i })).toBeNull();

      fireEvent.click(screen.getByTestId("remove-all-offline-btn"));
      mockRpc.removeAllOfflineDownloads.mockResolvedValueOnce({ ok: false, error: "locked" });
      fireEvent.click(screen.getByTestId("confirm-bulk-delete-btn"));
      await waitFor(() => expect(showToast).toHaveBeenCalledWith("locked"));

      mockRpc.removeAllOfflineDownloads.mockResolvedValueOnce({ ok: true });
      fireEvent.click(screen.getByTestId("confirm-bulk-delete-btn"));
      await waitFor(() => expect(showToast).toHaveBeenCalledWith("All offline downloads removed"));

      // With onToggleTravelMode prop
      const onToggleTravel = vi.fn().mockResolvedValue(undefined);
      rerender(
        <OfflineTravelSection
          travelModeEnabled
          travelModeAutoEnabled
          offlineMinFreeGb={2}
          offlineStoragePath="/mnt/sd"
          onToggleTravelMode={onToggleTravel}
          onUpdateSetting={onUpdate}
          showToast={showToast}
          refreshStatus={refreshStatus}
        />,
      );
      const sw2 = screen.getAllByRole("switch");
      fireEvent.click(sw2[0]);
      await waitFor(() => expect(onToggleTravel).toHaveBeenCalledWith(false, true));
      fireEvent.click(sw2[1]);
      await waitFor(() => expect(onToggleTravel).toHaveBeenCalledWith(true, false, false));
    });
  });

});
