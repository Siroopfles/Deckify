import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import type { ChordBindingsMap, FeatureStatus, StatusResponse } from "../../contracts/types";

const capturedDialogButtons = vi.hoisted(
  () => [] as Array<{ label: string; onClick?: () => void; onGamepadFocus?: () => void; onGamepadBlur?: () => void }>,
);

vi.mock("@decky/ui", async () => {
  const { createDeckyUiMock } = await import("../../test/deckyUiMock");
  const base = createDeckyUiMock();
  const OrigDialogButton = base.DialogButton;
  const WrappedDialogButton = React.forwardRef<
    HTMLButtonElement,
    React.ComponentProps<typeof OrigDialogButton> & {
      onGamepadFocus?: () => void;
      onGamepadBlur?: () => void;
      "data-testid"?: string;
    }
  >((props, ref) => {
    const label = typeof props.children === "string" ? props.children : String(props["data-testid"] ?? "");
    capturedDialogButtons.push({
      label,
      onClick: props.onClick as (() => void) | undefined,
      onGamepadFocus: props.onGamepadFocus,
      onGamepadBlur: props.onGamepadBlur,
    });
    return <OrigDialogButton ref={ref} {...props} />;
  });
  WrappedDialogButton.displayName = "WrappedDialogButton";
  return { ...base, DialogButton: WrappedDialogButton };
});

const mockEventListeners = vi.hoisted(() => new Map<string, Set<(payload: unknown) => void>>());
const mockAddEventListener = vi.hoisted(() =>
  vi.fn((event: string, cb: (payload: unknown) => void) => {
    const set = mockEventListeners.get(event) ?? new Set();
    set.add(cb);
    mockEventListeners.set(event, set);
    return cb;
  }),
);
const mockRemoveEventListener = vi.hoisted(() =>
  vi.fn((event: string, cb: (payload: unknown) => void) => {
    mockEventListeners.get(event)?.delete(cb);
  }),
);

vi.mock("@decky/api", () => ({
  toaster: { toast: vi.fn() },
  callable: () => async () => ({}),
  addEventListener: mockAddEventListener,
  removeEventListener: mockRemoveEventListener,
}));

const mockRpc = vi.hoisted(() => ({
  setSetting: vi.fn(),
  resetListeningStats: vi.fn(),
  getHaStatus: vi.fn(),
  saveHaSecrets: vi.fn(),
  clearHaSecrets: vi.fn(),
  testHaEmit: vi.fn(),
  sendWolPacket: vi.fn(),
  setTravelMode: vi.fn(),
  getOfflineDownloadsList: vi.fn(),
  toggleOfflineDownload: vi.fn(),
  removeAllOfflineDownloads: vi.fn(),
  setOfflineStoragePath: vi.fn(),
  getCacheUsage: vi.fn(),
  clearAllCache: vi.fn(),
  getOfflineOutboxState: vi.fn(),
  replayOfflineMutations: vi.fn(),
  clearOfflineOutbox: vi.fn(),
  dismissFailedOutboxItems: vi.fn(),
  getProfiles: vi.fn(),
  getSteamUsers: vi.fn(),
  switchProfile: vi.fn(),
  linkProfileToSteamUser: vi.fn(),
  startOAuth: vi.fn(),
  renameProfile: vi.fn(),
  removeProfile: vi.fn(),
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

import { ChordBindingsCard } from "./ChordBindingsCard";
import {
  renderModulesAdvancedCard,
  renderStatsSettingsCard,
  useChordBindingsSave,
} from "./settingsIntegrationCards";
import {
  WolSettingsCard,
  HaEmitterSettingsCard,
  buildSystemStorageEntries,
  type SystemStorageCategoryProps,
} from "./SystemStorageCategory";
import { OfflineTravelSection } from "./settingsPlaybackCards";
import { AccountsCard } from "./AccountsCard";
import { DEFAULT_CHORD_BINDINGS } from "../../core/chords";

describe("settingsSniperR19", () => {
  let fakeNow = 10_000;
  let nowSpy: ReturnType<typeof vi.spyOn>;

  const bumpNow = (ms = 150) => {
    fakeNow += ms;
  };

  const makeT = () =>
    ((key: string, params?: Record<string, string>) =>
      params ? `${key}:${JSON.stringify(params)}` : key) as unknown as SystemStorageCategoryProps["t"];

  beforeEach(() => {
    vi.clearAllMocks();
    capturedDialogButtons.length = 0;
    mockEventListeners.clear();
    fakeNow = 10_000;
    nowSpy = vi.spyOn(Date, "now").mockImplementation(() => fakeNow);

    mockRpc.setSetting.mockResolvedValue({ ok: true });
    mockRpc.getHaStatus.mockResolvedValue({ ok: true, has_webhook_token: false, has_mqtt_credentials: false });
    mockRpc.getOfflineDownloadsList.mockResolvedValue({ ok: true, items: [], disk: { free_gb: 25.0 } });
    mockRpc.getCacheUsage.mockResolvedValue({ ok: true, used_mb: 120.5, quota_mb: 500 });
    mockRpc.getOfflineOutboxState.mockResolvedValue({ ok: true, pending_count: 0, failed_count: 0, pending: [], failed: [] });
    mockRpc.getProfiles.mockResolvedValue({ ok: true, profiles: [], active_profile_id: null, max_profiles: 5 });
    mockRpc.getSteamUsers.mockResolvedValue({ ok: true, users: [] });
  });

  afterEach(() => {
    nowSpy.mockRestore();
    const w = window as unknown as Record<string, unknown>;
    delete w.GamepadNavTree;
    delete w.FocusNavController;
  });

  describe("ChordBindingsCard", () => {
    it("covers FocusNavController fallback, stale listeners, focus/blur handlers, and reset/clear paths", async () => {
      let savedDown: ((btn: number) => void) | null = null;
      let savedUp: ((btn: number) => void) | null = null;
      const w = window as unknown as Record<string, unknown>;
      delete w.GamepadNavTree;
      w.FocusNavController = {
        m_rgGamepadInputSources: [
          {
            RegisterForGamepadButtonDown: (cb: (btn: number) => void) => {
              savedDown = cb;
              return () => {};
            },
            RegisterForGamepadButtonUp: (cb: (btn: number) => void) => {
              savedUp = cb;
              return () => {};
            },
          },
        ],
      };

      const onSaveBindings = vi.fn().mockRejectedValue(new Error("save boom"));
      const bindings: ChordBindingsMap = {
        ...DEFAULT_CHORD_BINDINGS,
        // Assign a chord to previous so Clear Chord[0] is enabled, and next collides with play_pause's temp default.
        previous: [3, 4],
        next: [10, 11],
        play_pause: [1, 2],
      };

      render(
        <ChordBindingsCard
          silentBannerEnabled={false}
          chordsEnabled={true}
          bindings={bindings}
          onToggleSilentBanner={vi.fn().mockResolvedValue(undefined)}
          onSaveBindings={onSaveBindings}
        />,
      );

      // Focus & blur all row DialogButtons + default Reset All Chords button
      const buttons = screen.getAllByRole("button");
      for (const btn of buttons) {
        fireEvent.focus(btn);
        fireEvent.blur(btn);
      }

      // Open Reset All confirm footer and focus/blur Confirm Reset & Keep Chords
      fireEvent.click(screen.getByText("Reset All Chords"));
      const confirmBtn = screen.getByText("Confirm Reset");
      const keepBtn = screen.getByText("Keep Chords");
      fireEvent.focus(confirmBtn);
      fireEvent.blur(confirmBtn);
      fireEvent.focus(keepBtn);
      fireEvent.blur(keepBtn);
      fireEvent.click(keepBtn);

      // Start recording on first row to attach listeners via FocusNavController fallback, then cancel
      const recordBtns = screen.getAllByText("Record Chord");
      fireEvent.click(recordBtns[0]);
      expect(savedDown).toBeTypeOf("function");
      expect(savedUp).toBeTypeOf("function");
      fireEvent.click(screen.getByText("Cancel Recording"));

      // Invoke stale button down/up callbacks after recording stopped (L132, L152)
      act(() => {
        savedDown?.(9);
        savedUp?.(9);
      });

      // Clear chord triggers rejecting onSaveBindings (.catch branch L694)
      const clearBtns = screen.getAllByText("Clear Chord");
      fireEvent.click(clearBtns[0]);
      await waitFor(() => expect(onSaveBindings).toHaveBeenCalledTimes(1));

      // Reset action whose default collides with another binding triggers conflict error (L701-703)
      const prevDefault = DEFAULT_CHORD_BINDINGS.play_pause;
      DEFAULT_CHORD_BINDINGS.play_pause = [10, 11];
      try {
        const resetBtns = screen.getAllByText("Reset Chord");
        const playPauseIdx = resetBtns.length > 2 ? 2 : 0;
        fireEvent.click(resetBtns[playPauseIdx]);
        expect(screen.getByRole("alert")).toBeTruthy();
      } finally {
        DEFAULT_CHORD_BINDINGS.play_pause = prevDefault;
      }

      // Reset an action whose default does not conflict -> hits rejecting .catch (L706)
      const resetBtns = screen.getAllByText("Reset Chord");
      fireEvent.click(resetBtns[resetBtns.length - 1]);
      await waitFor(() => expect(onSaveBindings).toHaveBeenCalledTimes(2));
    });

    it("guards startRecording when chordsEnabled is false (L267)", () => {
      const { rerender } = render(
        <ChordBindingsCard
          silentBannerEnabled={true}
          chordsEnabled={true}
          bindings={DEFAULT_CHORD_BINDINGS}
          onToggleSilentBanner={vi.fn()}
          onSaveBindings={vi.fn()}
        />,
      );
      capturedDialogButtons.length = 0;
      rerender(
        <ChordBindingsCard
          silentBannerEnabled={true}
          chordsEnabled={false}
          bindings={DEFAULT_CHORD_BINDINGS}
          onToggleSilentBanner={vi.fn()}
          onSaveBindings={vi.fn()}
        />,
      );
      const recordBtn = capturedDialogButtons.find((b) => b.label === "Record Chord");
      expect(recordBtn?.onClick).toBeTypeOf("function");
      act(() => {
        recordBtn?.onClick?.();
      });
      expect(screen.queryByText("Cancel Recording")).toBeNull();
    });
  });

  describe("settingsIntegrationCards", () => {
    it("covers ResetStatsConfirmModal cancel, error response with/without error message, and reject", async () => {
      const showToast = vi.fn();
      const setShowResetStatsModal = vi.fn();
      const setResettingStats = vi.fn();
      const updateSetting = vi.fn().mockResolvedValue(undefined);
      const status = { settings: {} } as unknown as StatusResponse;

      const { rerender } = render(
        renderStatsSettingsCard({
          status,
          localSettings: {},
          showResetStatsModal: true,
          setShowResetStatsModal,
          resettingStats: false,
          setResettingStats,
          updateSetting,
          showToast,
        }),
      );

      // Cancel button (L420)
      bumpNow();
      fireEvent.click(screen.getByTestId("cancel-reset-stats-btn"));
      expect(setShowResetStatsModal).toHaveBeenCalledWith(false);

      // ok:false with explicit error
      mockRpc.resetListeningStats.mockResolvedValueOnce({ ok: false, error: "stats locked" });
      bumpNow();
      fireEvent.click(screen.getByTestId("confirm-reset-stats-btn"));
      await waitFor(() => expect(showToast).toHaveBeenCalledWith("stats locked"));

      // ok:false without error message (fallback)
      mockRpc.resetListeningStats.mockResolvedValueOnce({ ok: false });
      bumpNow();
      fireEvent.click(screen.getByTestId("confirm-reset-stats-btn"));
      await waitFor(() => expect(showToast).toHaveBeenCalledWith("Failed to reset listening stats"));

      // rejection
      mockRpc.resetListeningStats.mockRejectedValueOnce(new Error("boom"));
      bumpNow();
      fireEvent.click(screen.getByTestId("confirm-reset-stats-btn"));
      await waitFor(() => expect(showToast).toHaveBeenCalledTimes(3));

      // Rerender closed modal path
      rerender(
        renderStatsSettingsCard({
          status,
          localSettings: {},
          showResetStatsModal: false,
          setShowResetStatsModal,
          resettingStats: false,
          setResettingStats,
          updateSetting,
          showToast,
        }),
      );
      expect(screen.queryByTestId("confirm-reset-stats-btn")).toBeNull();
    });

    it("covers useChordBindingsSave optimistic update, rollback on !ok, and rollback on reject", async () => {
      const refreshStatus = vi.fn();
      const showToast = vi.fn();
      const status = { settings: { gamepad_chord_bindings: DEFAULT_CHORD_BINDINGS } } as unknown as StatusResponse;

      const { result } = renderHook(() => {
        const [localSettings, setLocalSettings] = React.useState<Record<string, unknown>>({});
        const save = useChordBindingsSave({ localSettings, status, setLocalSettings, refreshStatus, showToast });
        return { localSettings, ...save };
      });

      const next: ChordBindingsMap = { ...DEFAULT_CHORD_BINDINGS, play_pause: [5, 6] };

      // !res?.ok rollback (L545, L548)
      mockRpc.setSetting.mockResolvedValueOnce({ ok: false });
      let ok = true;
      await act(async () => {
        ok = await result.current.handleSaveChordBindings(next);
      });
      expect(ok).toBe(false);
      expect(showToast).toHaveBeenCalledWith("Failed to save chord bindings — try again.");

      // rejected RPC rollback (L551)
      mockRpc.setSetting.mockRejectedValueOnce(new Error("net down"));
      await act(async () => {
        ok = await result.current.handleSaveChordBindings(next);
      });
      expect(ok).toBe(false);

      // success path
      mockRpc.setSetting.mockResolvedValueOnce({ ok: true });
      await act(async () => {
        ok = await result.current.handleSaveChordBindings(next);
      });
      expect(ok).toBe(true);
      expect(refreshStatus).toHaveBeenCalledTimes(1);
    });

    it("covers renderModulesAdvancedCard empty and quarantined/status variants", () => {
      const onToggleFeature = vi.fn();
      const { rerender } = render(renderModulesAdvancedCard({ featureStatuses: [], onToggleFeature }));
      expect(screen.getByTestId("modules-empty-state")).toBeTruthy();

      const features = [
        { feature_id: "lyrics", label: "", enabled: true, running: true, quarantined: false },
        { feature_id: "backup", label: "Backup", enabled: true, running: false, quarantined: false },
        { feature_id: "eq", label: "EQ", enabled: false, running: false, quarantined: true, last_error: "crash" },
      ] as unknown as FeatureStatus[];
      rerender(renderModulesAdvancedCard({ featureStatuses: features, onToggleFeature }));
      expect(screen.getByTestId("module-quarantine-eq")).toBeTruthy();
    });
  });

  describe("SystemStorageCategory", () => {
    it("covers normalizeWolHostList non-array and sparse items via buildSystemStorageEntries", () => {
      const t = makeT();
      const baseProps: SystemStorageCategoryProps = {
        props: {} as unknown as SystemStorageCategoryProps["props"],
        status: { settings: { wol_hosts: "not-an-array" } } as unknown as StatusResponse,
        c: {
          localSettings: {},
          effectiveFeatureStatuses: [],
          isDevMode: false,
          deprecationWarnings: [],
          liveResilienceStatus: null,
          setLiveResilienceStatus: vi.fn(),
          updateSetting: vi.fn(),
          handleToggleFeature: vi.fn(),
        } as unknown as SystemStorageCategoryProps["c"],
        t,
        showToast: vi.fn(),
        refreshStatus: vi.fn(),
      };

      const entriesNonArr = buildSystemStorageEntries(baseProps);
      expect(entriesNonArr.some((e) => e.id === "system-wol-hosts")).toBe(true);

      const entriesSparse = buildSystemStorageEntries({
        ...baseProps,
        status: {
          settings: {
            wol_hosts: [
              null,
              { mac: "" },
              { mac: "AA:BB:CC:DD:EE:FF", name: "  ", broadcast_ip: "", port: Number.NaN, id: "" },
            ],
          },
        } as unknown as StatusResponse,
      });
      const wolEntry = entriesSparse.find((e) => e.id === "system-wol-hosts");
      expect(wolEntry).toBeTruthy();
    });

    it("covers WolSettingsCard macError clear on typing and sendWolPacket error/reject", async () => {
      const t = makeT();
      const updateSetting = vi.fn().mockResolvedValue(undefined);
      const showToast = vi.fn();

      render(
        <WolSettingsCard
          hosts={[{ id: "h1", name: "DeckPC", mac: "AA:BB:CC:DD:EE:FF", broadcast_ip: "255.255.255.255", port: 9 }]}
          updateSetting={updateSetting}
          showToast={showToast}
          t={t}
        />,
      );

      // Submit invalid MAC to set macError
      bumpNow();
      fireEvent.click(screen.getByTestId("settings-wol-add-btn"));
      expect(screen.getByTestId("settings-wol-mac-error")).toBeTruthy();

      // Typing in MAC field clears macError (L155)
      fireEvent.change(screen.getByLabelText("wol.macAddress"), { target: { value: "AA-BB-CC-DD-EE-01" } });
      expect(screen.queryByTestId("settings-wol-mac-error")).toBeNull();

      // Submit valid dash-separated MAC
      bumpNow();
      fireEvent.click(screen.getByTestId("settings-wol-add-btn"));
      await waitFor(() => expect(updateSetting).toHaveBeenCalledTimes(1));

      // Wake error response and reject
      mockRpc.sendWolPacket.mockResolvedValueOnce({ ok: false });
      bumpNow();
      fireEvent.click(screen.getByTestId("settings-wol-wake-h1"));
      await waitFor(() => expect(showToast).toHaveBeenCalledWith("Failed to wake DeckPC"));

      mockRpc.sendWolPacket.mockRejectedValueOnce(new Error("udp fail"));
      bumpNow();
      fireEvent.click(screen.getByTestId("settings-wol-wake-h1"));
      await waitFor(() => expect(showToast).toHaveBeenCalledTimes(2));
    });

    it("covers HaEmitterSettingsCard getHaStatus rejection catch (L229)", async () => {
      mockRpc.getHaStatus.mockRejectedValueOnce(new Error("ha offline"));
      const t = makeT();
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
          showToast={vi.fn()}
          t={t}
        />,
      );
      await waitFor(() => expect(mockRpc.getHaStatus).toHaveBeenCalledTimes(1));
    });
  });

  describe("settingsPlaybackCards", () => {
    it("covers OfflineTravelSection bulk delete catch, outbox actions, quota slider, remove single, and show online toggle", async () => {
      const onUpdateSetting = vi.fn().mockResolvedValue(undefined);
      const showToast = vi.fn();
      const refreshStatus = vi.fn();
      const onReloadOfflineDownloads = vi.fn();

      mockRpc.getOfflineDownloadsList.mockResolvedValue({
        ok: true,
        disk: { free_gb: 12.5 },
        items: [{ uri: "spotify:playlist:1", name: "Roadtrip", size_bytes: 5 * 1024 * 1024 }],
      });
      mockRpc.getOfflineOutboxState.mockResolvedValue({
        ok: true,
        pending_count: 1,
        failed_count: 1,
        pending: [{ id: "p1", op: "like", uri: "spotify:track:1" }],
        failed: [{ id: "f1", op: "like", uri: "spotify:track:2", error: "403" }],
      });
      mockRpc.removeAllOfflineDownloads.mockRejectedValueOnce(new Error("disk busy"));
      mockRpc.toggleOfflineDownload.mockResolvedValueOnce({ ok: false });
      mockRpc.dismissFailedOutboxItems.mockResolvedValueOnce({ ok: true });
      mockRpc.clearOfflineOutbox.mockResolvedValueOnce({ ok: true });
      mockRpc.replayOfflineMutations.mockResolvedValueOnce({ ok: true });
      mockRpc.setTravelMode.mockResolvedValueOnce({ ok: false });

      render(
        <OfflineTravelSection
          travelModeEnabled={false}
          travelModeAutoEnabled={false}
          travelModeShowWhenOnline={false}
          offlineMinFreeGb={5}
          offlineStoragePath="/home/deck/offline"
          cacheQuotaMb={500}
          onUpdateSetting={onUpdateSetting}
          onReloadOfflineDownloads={onReloadOfflineDownloads}
          showToast={showToast}
          refreshStatus={refreshStatus}
        />,
      );

      await waitFor(() => expect(screen.getByText("Roadtrip")).toBeTruthy());

      // onToggleShowOnline (L684:351)
      const switches = screen.getAllByRole("switch");
      fireEvent.click(switches[switches.length - 1]);
      expect(onUpdateSetting).toHaveBeenCalledWith("travel_mode_show_when_online", true);

      // onChangeQuotaLocal (L684:502)
      const sliders = screen.getAllByRole("slider");
      fireEvent.change(sliders[1], { target: { value: "640" } });
      expect(onUpdateSetting).toHaveBeenCalledWith("cache_quota_mb", expect.any(Number));

      // Outbox actions (L685:126, L685:182, L685:232)
      bumpNow();
      fireEvent.click(screen.getByTestId("dismiss-failed-outbox-btn"));
      await waitFor(() => expect(mockRpc.dismissFailedOutboxItems).toHaveBeenCalled());

      bumpNow();
      fireEvent.click(screen.getByTestId("clear-outbox-btn"));
      await waitFor(() => expect(mockRpc.clearOfflineOutbox).toHaveBeenCalled());

      bumpNow();
      fireEvent.click(screen.getByTestId("sync-now-outbox-btn"));
      await waitFor(() => expect(mockRpc.replayOfflineMutations).toHaveBeenCalled());

      // onRemoveSingle (L684:598) with ok:false no error fallback
      bumpNow();
      fireEvent.click(screen.getByTestId("remove-offline-item-spotify:playlist:1"));
      await waitFor(() => expect(showToast).toHaveBeenCalledWith("Failed to remove Roadtrip"));

      // onOpenBulkDelete (L684:623) + bulk delete rejection catch (L677)
      bumpNow();
      fireEvent.click(screen.getByTestId("remove-all-offline-btn"));
      bumpNow();
      fireEvent.click(screen.getByTestId("confirm-bulk-delete-btn"));
      await waitFor(() => expect(showToast).toHaveBeenCalledWith("Failed to remove all offline downloads"));
    });
  });

  describe("AccountsCard", () => {
    it("covers max-accounts guard in handleAddAccount (L486) and fallback label / error branches", async () => {
      const showToast = vi.fn();
      mockRpc.getProfiles.mockResolvedValue({
        ok: true,
        active_profile_id: "p1",
        max_profiles: 1,
        profiles: [
          {
            profile_id: "p1",
            spotify_user_id: "",
            display_name: "",
            nickname: "",
            linked_steam_id64: null,
          },
        ],
      });
      mockRpc.getSteamUsers.mockResolvedValue({
        ok: true,
        users: [{ steam_id64: "76561198000000001", account_name: "deckuser", persona_name: "" }],
      });
      mockRpc.linkProfileToSteamUser.mockResolvedValueOnce({ ok: true, unlinked_profile_id: "p2" });
      mockRpc.startOAuth.mockResolvedValueOnce({ ok: false });

      render(<AccountsCard showToast={showToast} />);
      await waitFor(() => expect(screen.getAllByText("p1")[0]).toBeTruthy());

      // Invoke Add Account button's onClick while at limit (L486:52, L486:97)
      const addEntry = [...capturedDialogButtons]
        .reverse()
        .find((b) => b.label.includes("accounts-add") || b.label === "accounts.addAccount");
      expect(addEntry?.onClick).toBeTypeOf("function");
      await act(async () => {
        addEntry?.onClick?.();
      });
      expect(showToast).toHaveBeenCalledWith(
        "Maximum of 5 Spotify accounts reached. Remove an account first.",
      );

      // Trigger reauth without onReauthAccount -> startQrOAuthFlow error fallback
      bumpNow();
      fireEvent.click(screen.getByTestId("account-reauth-btn-p1"));
      await waitFor(() => expect(mockRpc.startOAuth).toHaveBeenCalledWith("qr", "add_account"));
    });
  });
});
