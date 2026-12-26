import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import type { FeatureStatus, StatusResponse } from "../../contracts/types";
import { DEFAULT_CHORD_BINDINGS } from "../../core/chords";

const captured = vi.hoisted(() => ({
  listeners: new Map<string, Set<(...args: unknown[]) => void>>(),
  dropdownOnChange: new Map<string, (opt: { data?: unknown }) => void>(),
  returnUndefinedMeta: false,
  returnEmptyLocaleLabels: false,
}));

vi.mock("@decky/ui", async () => {
  const { createDeckyUiMock } = await import("../../test/deckyUiMock");
  const base = createDeckyUiMock();
  const OrigDropdownItem = base.DropdownItem;
  const WrappedDropdownItem = (
    props: React.ComponentProps<typeof OrigDropdownItem> & { "data-testid"?: string },
  ) => {
    const id = props["data-testid"];
    if (id && typeof props.onChange === "function") {
      captured.dropdownOnChange.set(id, props.onChange as (opt: { data?: unknown }) => void);
    }
    return <OrigDropdownItem {...props} />;
  };
  return { ...base, DropdownItem: WrappedDropdownItem };
});

vi.mock("@decky/api", () => ({
  toaster: { toast: vi.fn() },
  callable: () => async () => ({}),
  addEventListener: vi.fn((event: string, fn: (...args: unknown[]) => void) => {
    let set = captured.listeners.get(event);
    if (!set) {
      set = new Set();
      captured.listeners.set(event, set);
    }
    set.add(fn);
    return fn;
  }),
  removeEventListener: vi.fn((event: string, fn: (...args: unknown[]) => void) => {
    captured.listeners.get(event)?.delete(fn);
  }),
}));

const mockRpc = vi.hoisted(() => ({
  setSetting: vi.fn(),
  sendWolPacket: vi.fn(),
  getHaStatus: vi.fn(),
  saveHaSecrets: vi.fn(),
  clearHaSecrets: vi.fn(),
  testHaEmit: vi.fn(),
  getProfiles: vi.fn(),
  getSteamUsers: vi.fn(),
  switchProfile: vi.fn(),
  linkProfileToSteamUser: vi.fn(),
  renameProfile: vi.fn(),
  removeProfile: vi.fn(),
  startOAuth: vi.fn(),
  getOfflineDownloadsList: vi.fn(),
  getCacheUsage: vi.fn(),
  getOfflineOutboxState: vi.fn(),
  clearAllCache: vi.fn(),
  replayOfflineMutations: vi.fn(),
  clearOfflineOutbox: vi.fn(),
  dismissFailedOutboxItems: vi.fn(),
  getAudioSinks: vi.fn(),
  getBtAudioProfiles: vi.fn(),
  getSpotifyClientAuthStatus: vi.fn(),
  setFeatureEnabled: vi.fn(),
  getFeatureStatuses: vi.fn(),
  getDeprecationWarnings: vi.fn(),
  getSpotifyFlatpakStatus: vi.fn(),
  startSpotifyFlatpakInstall: vi.fn(),
  cancelSpotifyFlatpakInstall: vi.fn(),
  getStorageUsage: vi.fn(),
  listProfileBackups: vi.fn(),
  getSafeModeStatus: vi.fn(),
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

vi.mock("../../core/pluginRuntime", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../core/pluginRuntime")>();
  return { ...actual };
});

vi.mock("./settingsCardHelpers", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./settingsCardHelpers")>();
  return {
    ...actual,
    getSettingMeta: (key: string) =>
      captured.returnUndefinedMeta ? undefined : actual.getSettingMeta(key),
    get LOCALE_LABELS() {
      return captured.returnEmptyLocaleLabels ? ({} as typeof actual.LOCALE_LABELS) : actual.LOCALE_LABELS;
    },
  };
});

import {
  HaEmitterSettingsCard,
  WolSettingsCard,
  buildSystemStorageEntries,
} from "./SystemStorageCategory";
import {
  renderDockAudioCard,
  renderEcoModeCard,
  renderMprisSettingsCard,
  renderNotificationsChordsCard,
  renderOverlayHudSettingsCard,
  renderStatsSettingsCard,
  renderControllerNavCard,
} from "./settingsIntegrationCards";
import { AccountsCard } from "./AccountsCard";
import {
  fetchOfflineDownloadsList,
  renderUiLanguageCard,
  resolveOfflineProps,
  useOfflineOutboxActions,
  useSettingsTabController,
} from "./settingsSystemCards";
import {
  FlatpakInstallerCard,
  PlaybackEngineCategory,
} from "./PlaybackEngineCategory";

const tStub = ((key: string, params?: Record<string, unknown>) =>
  params ? `${key}:${JSON.stringify(params)}` : key) as Parameters<
  typeof HaEmitterSettingsCard
>[0]["t"];

function emitEvent(name: string, ...args: unknown[]) {
  const set = captured.listeners.get(name);
  if (!set) return;
  for (const fn of [...set]) fn(...args);
}

describe("settingsSniperR21", () => {
  let fakeNow = 10_000;
  let origDateNow: typeof Date.now;

  beforeEach(() => {
    vi.clearAllMocks();
    captured.listeners.clear();
    captured.dropdownOnChange.clear();
    captured.returnUndefinedMeta = false;
    captured.returnEmptyLocaleLabels = false;
    fakeNow = 10_000;
    origDateNow = Date.now;
    Date.now = () => {
      fakeNow += 200;
      return fakeNow;
    };

    mockRpc.setSetting.mockResolvedValue({ ok: true });
    mockRpc.getHaStatus.mockResolvedValue({ ok: true, has_webhook_token: false, has_mqtt_credentials: false });
    mockRpc.saveHaSecrets.mockResolvedValue({ ok: true });
    mockRpc.clearHaSecrets.mockResolvedValue({ ok: true });
    mockRpc.testHaEmit.mockResolvedValue({ ok: true });
    mockRpc.getProfiles.mockResolvedValue({ ok: true, profiles: [], active_profile_id: null, max_profiles: 5 });
    mockRpc.getSteamUsers.mockResolvedValue({ ok: true, users: [] });
    mockRpc.linkProfileToSteamUser.mockResolvedValue({ ok: true });
    mockRpc.renameProfile.mockResolvedValue({ ok: true });
    mockRpc.removeProfile.mockResolvedValue({ ok: true });
    mockRpc.getOfflineDownloadsList.mockResolvedValue({ ok: true, items: [], disk: { free_gb: 20 } });
    mockRpc.getCacheUsage.mockResolvedValue({ ok: true, used_mb: 1, quota_mb: 500 });
    mockRpc.getOfflineOutboxState.mockResolvedValue({ ok: true, pending_count: 0, failed_count: 0, pending: [], failed: [] });
    mockRpc.replayOfflineMutations.mockResolvedValue({ ok: true, replayed: 0 });
    mockRpc.getAudioSinks.mockResolvedValue({ ok: true, sinks: [] });
    mockRpc.getBtAudioProfiles.mockResolvedValue({ ok: true, profiles: [] });
    mockRpc.getSpotifyClientAuthStatus.mockResolvedValue({ ok: true, running: false, logged_in: false });
    mockRpc.getFeatureStatuses.mockResolvedValue([]);
    mockRpc.setFeatureEnabled.mockResolvedValue({ ok: true });
    mockRpc.getDeprecationWarnings.mockResolvedValue({ ok: true, warnings: [] });
    mockRpc.getSpotifyFlatpakStatus.mockResolvedValue({ ok: true, installed: false, flatpak_available: true, state: "idle" });
    mockRpc.getStorageUsage.mockResolvedValue({ ok: true, disk: { total_bytes: 1000, free_bytes: 500 } });
    mockRpc.listProfileBackups.mockResolvedValue({ ok: true, backups: [] });
    mockRpc.getSafeModeStatus.mockResolvedValue({ ok: true, safe_mode_active: false, has_snapshot: false });
  });

  afterEach(() => {
    Date.now = origDateNow;
    vi.restoreAllMocks();
  });

  describe("SystemStorageCategory gaps", () => {
    it("normalizes full wol_hosts entries and skips non-string mac", () => {
      const controller = {
        localSettings: {
          wol_hosts: [
            { id: "pc-1", name: "Gaming PC", mac: "AA:BB:CC:DD:EE:FF", broadcast_ip: "192.168.1.255", port: 7 },
            { mac: 123 },
          ],
        },
        effectiveFeatureStatuses: [] as FeatureStatus[],
        isDevMode: false,
        deprecationWarnings: [],
        liveResilienceStatus: null,
        setLiveResilienceStatus: vi.fn(),
        updateSetting: vi.fn(),
        handleToggleFeature: vi.fn(),
      } as unknown as Parameters<typeof buildSystemStorageEntries>[0]["c"];

      const entries = buildSystemStorageEntries({
        props: { status: null, refreshStatus: vi.fn(), showToast: vi.fn() },
        status: null,
        c: controller,
        t: tStub,
        showToast: vi.fn(),
        refreshStatus: vi.fn(),
      });
      const wolEntry = entries.find((e) => e.id === "system-wol-hosts");
      expect(wolEntry).toBeTruthy();
      render(<>{wolEntry?.node}</>);
      expect(screen.getByText("Gaming PC")).toBeTruthy();
      expect(screen.getByText(/192\.168\.1\.255:7/)).toBeTruthy();
    });

    it("covers WolSettingsCard broadcastIp onChange and empty broadcast fallback", async () => {
      const updateSetting = vi.fn().mockResolvedValue(undefined);
      render(
        <WolSettingsCard hosts={[]} updateSetting={updateSetting} showToast={vi.fn()} t={tStub} />,
      );
      const macInput = screen.getByLabelText("wol.macAddress");
      const bcastInput = screen.getByLabelText("wol.broadcastIp");
      fireEvent.change(macInput, { target: { value: "AA:BB:CC:DD:EE:FF" } });
      fireEvent.change(bcastInput, { target: { value: "" } });
      fireEvent.click(screen.getByTestId("settings-wol-add-btn"));
      await waitFor(() => expect(updateSetting).toHaveBeenCalledTimes(1));
      const added = updateSetting.mock.calls[0][1][0];
      expect(added.broadcast_ip).toBe("255.255.255.255");
    });

    it("covers HaEmitterSettingsCard secret fallbacks, error fallbacks, and non-Error rejection", async () => {
      const showToast = vi.fn();
      render(
        <HaEmitterSettingsCard
          enabled={false}
          webhookUrl=""
          mqttHost=""
          mqttPort={1883}
          mqttTopic="deckify/state"
          allowNonLocal={false}
          privacyRedact={false}
          updateSetting={vi.fn()}
          showToast={showToast}
          t={tStub}
        />,
      );
      await waitFor(() => expect(mockRpc.getHaStatus).toHaveBeenCalled());

      // saveHaSecrets returns { ok: true } with no flags and empty inputs
      mockRpc.saveHaSecrets.mockResolvedValueOnce({ ok: true });
      fireEvent.click(screen.getByTestId("settings-ha-save-secrets-btn"));
      await waitFor(() => expect(showToast).toHaveBeenCalledWith("haEmitter.secretsSaved"));

      // saveHaSecrets returns { ok: false } without error
      mockRpc.saveHaSecrets.mockResolvedValueOnce({ ok: false });
      fireEvent.click(screen.getByTestId("settings-ha-save-secrets-btn"));
      await waitFor(() => expect(showToast).toHaveBeenCalledWith("Failed to save credentials"));

      // clearHaSecrets returns { ok: false } without error
      mockRpc.clearHaSecrets.mockResolvedValueOnce({ ok: false });
      fireEvent.click(screen.getByTestId("settings-ha-clear-secrets-btn"));
      await waitFor(() => expect(showToast).toHaveBeenCalledWith("Failed to clear credentials"));

      // testHaEmit returns { ok: false } without error
      mockRpc.testHaEmit.mockResolvedValueOnce({ ok: false });
      fireEvent.click(screen.getByTestId("settings-ha-test-emit-btn"));
      await waitFor(() =>
        expect(showToast).toHaveBeenCalledWith('haEmitter.testFailed:{"error":"error"}'),
      );

      // testHaEmit rejects with non-Error value
      mockRpc.testHaEmit.mockRejectedValueOnce("string boom");
      fireEvent.click(screen.getByTestId("settings-ha-test-emit-btn"));
      await waitFor(() =>
        expect(showToast).toHaveBeenCalledWith('haEmitter.testFailed:{"error":"string boom"}'),
      );
    });
  });

  describe("settingsIntegrationCards gaps", () => {
    it("covers opposite toggle branches across MPRIS, Dock, Overlay, Notifications, Stats, ControllerNav, and Eco", async () => {
      captured.returnUndefinedMeta = true;
      const showToast = vi.fn();
      const updateSetting = vi.fn().mockResolvedValue(undefined);
      const refreshStatus = vi.fn();

      const statusOff = {
        settings: {
          mpris_enabled: true,
          mpris_auto_proxy: false,
          dock_auto_switch_enabled: true,
          overlay_enabled: false,
          toast_enabled: false,
          toast_sound_enabled: true,
          gamepad_chords_enabled: false,
          silent_banner_enabled: false,
          stats_tracking_enabled: false,
          trigger_nav_enabled: false,
        },
      } as unknown as StatusResponse;

      const { unmount } = render(
        <div>
          {renderMprisSettingsCard({ t: tStub, status: statusOff, localSettings: {}, mprisStatus: null, updateSetting, showToast })}
          {renderDockAudioCard({ t: tStub, status: statusOff, localSettings: {}, audioSinks: [], updateSetting, showToast })}
          {renderOverlayHudSettingsCard({ status: statusOff, localSettings: {}, updateSetting, showToast, refreshStatus })}
          {renderNotificationsChordsCard({
            t: tStub,
            status: statusOff,
            localSettings: {},
            chordsActive: true,
            currentChordBindings: DEFAULT_CHORD_BINDINGS,
            handleSaveChordBindings: vi.fn().mockResolvedValue(true),
            updateSetting,
            showToast,
            refreshStatus,
          })}
          {renderStatsSettingsCard({
            status: statusOff,
            localSettings: {},
            showResetStatsModal: false,
            setShowResetStatsModal: vi.fn(),
            resettingStats: false,
            setResettingStats: vi.fn(),
            updateSetting,
            showToast,
          })}
          {renderControllerNavCard({ status: statusOff, localSettings: {}, updateSetting, showToast })}
          {renderEcoModeCard({
            ecoStatus: null,
            ecoEnabled: true,
            timeoutMinutes: 10,
            sleepSpotifyClient: false,
            onUpdateSetting: updateSetting,
            t: tStub,
          })}
        </div>,
      );

      fireEvent.click(screen.getByLabelText("settings.autoStartMprisProxy"));
      fireEvent.click(screen.getByLabelText("settings.autoSwitchDock"));
      fireEvent.click(screen.getByText("Mini Overlay HUD"));
      fireEvent.click(screen.getByText("Track Change Notifications"));
      fireEvent.click(screen.getByText("Notification Sound"));
      fireEvent.click(screen.getByText("Gamepad Quick Chords"));
      fireEvent.click(screen.getByLabelText("Silent HUD Banner"));
      fireEvent.click(screen.getByLabelText("Track Deck Wrapped Listening Stats"));
      fireEvent.click(screen.getByLabelText("L2/R2 Trigger Navigation"));

      await waitFor(() => {
        expect(showToast).toHaveBeenCalledWith("Auto mpris-proxy enabled");
        expect(showToast).toHaveBeenCalledWith("Docked audio-switching disabled");
        expect(showToast).toHaveBeenCalledWith("Overlay HUD enabled");
        expect(showToast).toHaveBeenCalledWith("Track change toasts enabled");
        expect(showToast).toHaveBeenCalledWith("Notification sound muted");
        expect(showToast).toHaveBeenCalledWith("Gamepad chords enabled");
        expect(showToast).toHaveBeenCalledWith("Silent HUD banner enabled");
        expect(showToast).toHaveBeenCalledWith("Deck Wrapped tracking enabled");
        expect(showToast).toHaveBeenCalledWith("L2/R2 trigger navigation enabled");
      });
      unmount();

      // Overlay enabled with autohide/progress/lyrics/romanize all TRUE -> toggle OFF
      showToast.mockClear();
      const statusOn = {
        settings: {
          overlay_enabled: true,
          overlay_autohide: true,
          overlay_show_progress: true,
          overlay_lyrics_enabled: true,
          romanize_lyrics_enabled: true,
          romanize_overlay_enabled: true,
        },
      } as unknown as StatusResponse;
      render(
        <div>
          {renderOverlayHudSettingsCard({ status: statusOn, localSettings: {}, updateSetting, showToast, refreshStatus })}
        </div>,
      );
      fireEvent.click(screen.getByText(/Auto-Hide Overlay/));
      fireEvent.click(screen.getByText("Show Progress Bar (2px)"));
      fireEvent.click(screen.getByText("Overlay Lyrics"));
      fireEvent.click(screen.getByText("Romanize CJK Lyrics"));
      fireEvent.click(screen.getByText("Romanize In-Game Overlay"));

      await waitFor(() => {
        expect(showToast).toHaveBeenCalledWith("Auto-hide disabled (Permanent)");
        expect(showToast).toHaveBeenCalledWith("Progress line disabled");
        expect(showToast).toHaveBeenCalledWith("Overlay lyrics disabled");
        expect(showToast).toHaveBeenCalledWith("CJK lyric romanization disabled");
        expect(showToast).toHaveBeenCalledWith("Overlay romanization disabled");
      });
    });
  });

  describe("AccountsCard gaps", () => {
    it("covers getProfiles ok:false and malformed profiles_changed event payload", async () => {
      mockRpc.getProfiles.mockResolvedValueOnce({ ok: false });
      render(<AccountsCard showToast={vi.fn()} />);
      await waitFor(() => expect(mockRpc.getProfiles).toHaveBeenCalled());
      act(() => {
        emitEvent("profiles_changed", {});
      });
      expect(screen.getByTestId("accounts-count-pill").textContent).toContain("0");
    });

    it("covers empty profile label, steam id fallback, steam link branches, rename ok:false, and remove errors", async () => {
      const showToast = vi.fn();
      mockRpc.getProfiles.mockResolvedValue({
        ok: true,
        active_profile_id: "",
        max_profiles: 5,
        profiles: [
          {
            profile_id: "",
            nickname: null,
            display_name: null,
            spotify_user_id: null,
            linked_steam_id64: "76561198000000001",
            linked_steam_name: null,
          },
          {
            profile_id: "p2",
            display_name: "Second",
            linked_steam_id64: null,
          },
        ],
      });
      mockRpc.getSteamUsers.mockResolvedValue({
        ok: true,
        users: [{ steam_id64: "76561198000000001", persona_name: "DeckUser" }],
      });

      render(<AccountsCard showToast={showToast} />);
      await screen.findByTestId("account-row-p2");

      // Fire dropdown onChange with undefined data -> hits opt.data ?? "" and cleanId = null
      const onChangeEmpty = captured.dropdownOnChange.get("account-steam-picker-");
      expect(onChangeEmpty).toBeDefined();
      mockRpc.linkProfileToSteamUser.mockResolvedValueOnce({ ok: true });
      await act(async () => {
        onChangeEmpty?.({ data: undefined });
      });
      expect(mockRpc.linkProfileToSteamUser).toHaveBeenCalledWith("", null);

      // linkProfileToSteamUser returns { ok: false } without error
      mockRpc.linkProfileToSteamUser.mockResolvedValueOnce({ ok: false });
      await act(async () => {
        onChangeEmpty?.({ data: "76561198000000001" });
      });
      expect(showToast).toHaveBeenCalledWith("Could not switch account. Your current session is unchanged.");

      // linkProfileToSteamUser returns { ok: true, unlinked_profile_id: "" } on p2 with no prevOwner
      const onChangeP2 = captured.dropdownOnChange.get("account-steam-picker-p2");
      mockRpc.linkProfileToSteamUser.mockResolvedValueOnce({ ok: true, unlinked_profile_id: "   " });
      await act(async () => {
        onChangeP2?.({ data: "76561198000000002" });
      });

      // renameProfile returns { ok: false } -> stays in editing mode
      fireEvent.click(screen.getByTestId("account-nickname-btn-p2"));
      const input = await screen.findByTestId("account-nickname-input-p2");
      fireEvent.change(input, { target: { value: "NewName" } });
      mockRpc.renameProfile.mockResolvedValueOnce({ ok: false });
      fireEvent.click(screen.getByTestId("account-nickname-save-btn"));
      await waitFor(() => expect(mockRpc.renameProfile).toHaveBeenCalledWith("p2", "NewName"));
      expect(screen.getByTestId("account-nickname-input-p2")).toBeTruthy();

      // removeProfile returns { ok: false } without error
      showToast.mockClear();
      fireEvent.click(screen.getByTestId("account-remove-btn-p2"));
      await screen.findByTestId("accounts-remove-confirm-modal");
      mockRpc.removeProfile.mockResolvedValueOnce({ ok: false });
      fireEvent.click(screen.getByTestId("accounts-remove-confirm-btn"));
      await waitFor(() =>
        expect(screen.queryByTestId("accounts-remove-confirm-modal")).toBeNull(),
      );
      expect(showToast).toHaveBeenCalledWith("Could not switch account. Your current session is unchanged.");

      // removeProfile rejects with non-Error
      showToast.mockClear();
      fireEvent.click(screen.getByTestId("account-remove-btn-p2"));
      await screen.findByTestId("accounts-remove-confirm-modal");
      mockRpc.removeProfile.mockRejectedValueOnce("remove boom");
      fireEvent.click(screen.getByTestId("accounts-remove-confirm-btn"));
      await waitFor(() =>
        expect(screen.queryByTestId("accounts-remove-confirm-modal")).toBeNull(),
      );
      expect(showToast).toHaveBeenCalledWith("Could not switch account. Your current session is unchanged.");
    });
  });

  describe("settingsSystemCards gaps", () => {
    it("covers fetchOfflineDownloadsList ok:false, outbox ok:false, LOCALE_LABELS fallback, and resolveOfflineProps meta fallback", async () => {
      mockRpc.getOfflineDownloadsList.mockResolvedValueOnce({ ok: false });
      const setOffline = vi.fn();
      await fetchOfflineDownloadsList(setOffline);
      expect(setOffline).not.toHaveBeenCalled();

      // useOfflineOutboxActions with ok: false
      const showToast = vi.fn();
      mockRpc.replayOfflineMutations.mockResolvedValueOnce({ ok: false });
      const { result: outboxHook } = renderHook(() =>
        useOfflineOutboxActions({
          cacheQuotaMb: 500,
          setCacheUsage: vi.fn(),
          setOutboxState: vi.fn(),
          showToast,
          refreshStatus: vi.fn(),
        }),
      );
      await act(async () => {
        await outboxHook.current.handleSyncNowOutbox();
      });
      expect(showToast).toHaveBeenCalledWith("Failed to sync offline queue");

      // LOCALE_LABELS missing fallback
      captured.returnEmptyLocaleLabels = true;
      render(
        <div>{renderUiLanguageCard({ t: tStub, currentUiLang: "auto", updateSetting: vi.fn() })}</div>,
      );
      expect(screen.getByTestId("ui-language-section")).toBeTruthy();

      // resolveOfflineProps with undefined getSettingMeta -> ?? 500
      captured.returnUndefinedMeta = true;
      const resolved = resolveOfflineProps(
        { status: null, refreshStatus: vi.fn(), showToast: vi.fn() },
        {},
        undefined,
      );
      expect(resolved.cacheQuotaMb).toBe(500);
    });

    it("covers useSettingsTabController non-object events, client auth ok:false, ecoStatus null, and other feature status", async () => {
      mockRpc.getSpotifyClientAuthStatus.mockResolvedValueOnce({ ok: false });
      mockRpc.getFeatureStatuses.mockResolvedValueOnce([]);
      const refreshStatus = vi.fn();
      const showToast = vi.fn();
      const stableStatus = { eco_status: null } as unknown as StatusResponse;
      const stableFeatures: FeatureStatus[] = [
        { feature_id: "eco", label: "Eco", enabled: true, running: true, quarantined: false },
        { feature_id: "stats", label: "Stats", enabled: true, running: true, quarantined: false },
      ];

      const { result } = renderHook(() =>
        useSettingsTabController({
          status: stableStatus,
          ecoStatus: undefined,
          refreshStatus,
          showToast,
          featureStatuses: stableFeatures,
        }),
      );

      await waitFor(() => expect(mockRpc.getSpotifyClientAuthStatus).toHaveBeenCalled());
      expect(result.current.liveEcoStatus).toBeNull();

      act(() => {
        emitEvent("settings_changed", null);
        emitEvent("resilience_status", null);
        emitEvent("mpris_status", null);
        emitEvent("game_audio_override_changed", null);
        emitEvent("eco_status_changed", null);
      });

      await act(async () => {
        await result.current.handleToggleFeature("lyrics", false);
      });
      expect(result.current.effectiveFeatureStatuses.find((f) => f.feature_id === "stats")?.enabled).toBe(true);
    });
  });

  describe("PlaybackEngineCategory gaps", () => {
    it("covers flatpak initial fetch rejection, null recheck, progress before status, and installed scope fallback", async () => {
      mockRpc.getSpotifyFlatpakStatus.mockRejectedValueOnce(new Error("flatpak offline"));
      const { unmount } = render(<FlatpakInstallerCard showToast={vi.fn()} t={tStub} />);

      // Fire progress event while info is still null -> prev ?? {}
      act(() => {
        emitEvent("flatpak_install_progress", { state: "installing", percent: 25, step: "Downloading" });
      });
      expect(screen.getByTestId("settings-flatpak-progress")).toBeTruthy();

      // Finish progress with installed: true and no scope -> scope || "user"
      mockRpc.getSpotifyFlatpakStatus.mockResolvedValueOnce({
        ok: true,
        installed: true,
        flatpak_available: true,
        state: "completed",
      });
      act(() => {
        emitEvent("flatpak_install_progress", { state: "completed", percent: 100 });
      });
      await waitFor(() =>
        expect(screen.getByTestId("settings-flatpak-status").textContent).toContain('"scope":"user"'),
      );

      // Recheck returning null -> skips setInfo
      mockRpc.getSpotifyFlatpakStatus.mockResolvedValueOnce(null);
      fireEvent.click(screen.getByTestId("settings-flatpak-recheck-btn"));
      await waitFor(() => expect(mockRpc.getSpotifyFlatpakStatus).toHaveBeenCalledWith(true));
      unmount();
    });

    it("covers PlaybackEngineCategory checkOfficialClient callback and getSettingMeta fallbacks", () => {
      captured.returnUndefinedMeta = true;
      const checkOfficialClient = vi.fn();
      const controller = {
        localSettings: { audio_backend: "spotify_client" },
        officialClientStatus: { running: true, logged_in: true },
        checkOfficialClient,
        liveMprisStatus: null,
        effectiveFeatureStatuses: [] as FeatureStatus[],
        updateSetting: vi.fn(),
      } as unknown as Parameters<typeof PlaybackEngineCategory>[0]["c"];

      render(
        <PlaybackEngineCategory
          status={null}
          c={controller}
          t={tStub}
          showToast={vi.fn()}
          refreshStatus={vi.fn()}
        />,
      );
      fireEvent.click(screen.getByText("Check Status"));
      expect(checkOfficialClient).toHaveBeenCalledTimes(1);
    });
  });
});
