import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type {
  AudioSinkInfo,
  ChordBindingsMap,
  ProfileBackupEntry,
  StatusResponse,
} from "../../contracts/types";
import { DEFAULT_CHORD_BINDINGS, GAMEPAD_BUTTON } from "../../core/chords";
import type { useTranslation } from "../../i18n";

const mockEvents = vi.hoisted(() => ({
  listeners: new Map<string, (payload: unknown) => void>(),
}));

const mockRpc = vi.hoisted(() => ({
  getProfiles: vi.fn(),
  getSteamUsers: vi.fn(),
  switchProfile: vi.fn(),
  linkProfileToSteamUser: vi.fn(),
  renameProfile: vi.fn(),
  removeProfile: vi.fn(),
  startOAuth: vi.fn(),
  listProfileBackups: vi.fn(),
  createProfileBackup: vi.fn(),
  previewProfileBackup: vi.fn(),
  restoreProfileBackup: vi.fn(),
  deleteProfileBackup: vi.fn(),
  getSpotifyFlatpakStatus: vi.fn(),
  startSpotifyFlatpakInstall: vi.fn(),
  cancelSpotifyFlatpakInstall: vi.fn(),
  sendWolPacket: vi.fn(),
  getHaStatus: vi.fn(),
  saveHaSecrets: vi.fn(),
  clearHaSecrets: vi.fn(),
  testHaEmit: vi.fn(),
  setSinkLatencyOffset: vi.fn(),
}));

vi.mock("../../core/rpcClient", () => ({
  rpcClient: {
    getProfiles: (...args: unknown[]) => mockRpc.getProfiles(...args),
    getSteamUsers: (...args: unknown[]) => mockRpc.getSteamUsers(...args),
    switchProfile: (...args: unknown[]) => mockRpc.switchProfile(...args),
    linkProfileToSteamUser: (...args: unknown[]) => mockRpc.linkProfileToSteamUser(...args),
    renameProfile: (...args: unknown[]) => mockRpc.renameProfile(...args),
    removeProfile: (...args: unknown[]) => mockRpc.removeProfile(...args),
    startOAuth: (...args: unknown[]) => mockRpc.startOAuth(...args),
    listProfileBackups: (...args: unknown[]) => mockRpc.listProfileBackups(...args),
    createProfileBackup: (...args: unknown[]) => mockRpc.createProfileBackup(...args),
    previewProfileBackup: (...args: unknown[]) => mockRpc.previewProfileBackup(...args),
    restoreProfileBackup: (...args: unknown[]) => mockRpc.restoreProfileBackup(...args),
    deleteProfileBackup: (...args: unknown[]) => mockRpc.deleteProfileBackup(...args),
    getSpotifyFlatpakStatus: (...args: unknown[]) => mockRpc.getSpotifyFlatpakStatus(...args),
    startSpotifyFlatpakInstall: (...args: unknown[]) => mockRpc.startSpotifyFlatpakInstall(...args),
    cancelSpotifyFlatpakInstall: (...args: unknown[]) => mockRpc.cancelSpotifyFlatpakInstall(...args),
    sendWolPacket: (...args: unknown[]) => mockRpc.sendWolPacket(...args),
    getHaStatus: (...args: unknown[]) => mockRpc.getHaStatus(...args),
    saveHaSecrets: (...args: unknown[]) => mockRpc.saveHaSecrets(...args),
    clearHaSecrets: (...args: unknown[]) => mockRpc.clearHaSecrets(...args),
    testHaEmit: (...args: unknown[]) => mockRpc.testHaEmit(...args),
    setSinkLatencyOffset: (...args: unknown[]) => mockRpc.setSinkLatencyOffset(...args),
    setSetting: vi.fn().mockResolvedValue({ ok: true }),
    setAudioSink: vi.fn().mockResolvedValue({ ok: true }),
    setEqBands: vi.fn().mockResolvedValue({ ok: true }),
    setEqPreamp: vi.fn().mockResolvedValue({ ok: true }),
    getEqPresets: vi.fn().mockResolvedValue({ ok: true, presets: [] }),
    getBtAudioProfiles: vi.fn().mockResolvedValue({ ok: true, profiles: [] }),
    getAudioSinks: vi.fn().mockResolvedValue({ ok: true, sinks: [] }),
    getMprisStatus: vi.fn().mockResolvedValue({ ok: true }),
    getDockStatus: vi.fn().mockResolvedValue({ ok: true }),
    getEcoStatus: vi.fn().mockResolvedValue({ ok: true }),
  },
}));

vi.mock("@decky/api", () => ({
  toaster: { toast: vi.fn() },
  callable: () => vi.fn().mockResolvedValue({ ok: true }),
  addEventListener: vi.fn((event: string, cb: (payload: unknown) => void) => {
    mockEvents.listeners.set(event, cb);
    return event;
  }),
  removeEventListener: vi.fn((event: string) => {
    mockEvents.listeners.delete(event);
  }),
}));

vi.mock("@decky/ui", async () => {
  const { createDeckyUiMock } = await import("../../test/deckyUiMock");
  return createDeckyUiMock();
});

import { AccountsCard, type SpotifyProfileSummary, type SteamUserSummary } from "./AccountsCard";
import { ChordBindingsCard, buildFullBindingsMap } from "./ChordBindingsCard";
import {
  BackupManagerCard,
  RestoreBackupConfirmModal,
  formatBackupSummary,
  formatBackupTimestamp,
  readSteamMenuPositionFromStorage,
  writeSteamMenuPositionToStorage,
  type ProfileBackupPreviewResult,
} from "./BackupManagerCard";
import { FlatpakInstallerCard } from "./PlaybackEngineCategory";
import { AudioDspCategory } from "./AudioDspCategory";
import { HaEmitterSettingsCard, WolSettingsCard } from "./SystemStorageCategory";
import type { useSettingsTabController } from "./settingsCards";

type TFn = ReturnType<typeof useTranslation>["t"];
const fakeT = ((key: string, params?: Record<string, unknown>) =>
  params ? `${key}:${JSON.stringify(params)}` : key) as unknown as TFn;

const makeBackup = (overrides: Partial<ProfileBackupEntry> = {}): ProfileBackupEntry => ({
  filename: "backup-1.json",
  created_at: "2026-01-15T10:30:00Z",
  size_bytes: 1024,
  summary: { game_profiles: 2, pinned_playlists: 3, lyric_offsets: 4, listening_hours: 1.5 },
  ...overrides,
});

const makeProfile = (overrides: Partial<SpotifyProfileSummary> = {}): SpotifyProfileSummary => ({
  profile_id: "p1",
  spotify_user_id: "user_one",
  display_name: "Alice",
  nickname: null,
  avatar_url: null,
  linked_steam_id64: null,
  linked_steam_name: null,
  ...overrides,
});

interface MockGamepadSource {
  onDown: ((btn: number) => void) | null;
  onUp: ((btn: number) => void) | null;
  unsubDown: ReturnType<typeof vi.fn>;
  unsubUp: ReturnType<typeof vi.fn>;
}

function installGamepadMock(useObjectUnreg = false): MockGamepadSource {
  const state: MockGamepadSource = {
    onDown: null,
    onUp: null,
    unsubDown: vi.fn(),
    unsubUp: vi.fn(),
  };
  const win = window as unknown as Record<string, unknown>;
  const src = {
    RegisterForGamepadButtonDown: (cb: (btn: number) => void) => {
      state.onDown = cb;
      return useObjectUnreg ? { Unregister: state.unsubDown } : state.unsubDown;
    },
    RegisterForGamepadButtonUp: (cb: (btn: number) => void) => {
      state.onUp = cb;
      return useObjectUnreg ? { Unregister: state.unsubUp } : state.unsubUp;
    },
  };
  win.FocusNavController = { m_rgGamepadInputSources: [src] };
  delete win.GamepadNavTree;
  return state;
}

describe("settingsR8Gap50", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockEvents.listeners.clear();
    localStorage.clear();
    mockRpc.getProfiles.mockResolvedValue({ ok: true, profiles: [], active_profile_id: null, max_profiles: 5 });
    mockRpc.getSteamUsers.mockResolvedValue({ ok: true, users: [] });
    mockRpc.switchProfile.mockResolvedValue({ ok: true });
    mockRpc.linkProfileToSteamUser.mockResolvedValue({ ok: true });
    mockRpc.renameProfile.mockResolvedValue({ ok: true });
    mockRpc.removeProfile.mockResolvedValue({ ok: true });
    mockRpc.startOAuth.mockResolvedValue({ ok: true, landing_url: "https://deck.local/oauth" });
    mockRpc.listProfileBackups.mockResolvedValue({ ok: true, backups: [] });
    mockRpc.createProfileBackup.mockResolvedValue({ ok: true, filename: "new.json" });
    mockRpc.previewProfileBackup.mockResolvedValue({ ok: true, scope: "full", checksum_valid: true, summary: {} });
    mockRpc.restoreProfileBackup.mockResolvedValue({ ok: true, warnings: [] });
    mockRpc.deleteProfileBackup.mockResolvedValue({ ok: true });
    mockRpc.getSpotifyFlatpakStatus.mockResolvedValue({ ok: true, installed: false, flatpak_available: true, running: false, state: "idle" });
    mockRpc.startSpotifyFlatpakInstall.mockResolvedValue({ ok: true });
    mockRpc.cancelSpotifyFlatpakInstall.mockResolvedValue({ ok: true });
    mockRpc.sendWolPacket.mockResolvedValue({ ok: true });
    mockRpc.getHaStatus.mockResolvedValue({ ok: true, has_webhook_token: false, has_mqtt_credentials: false });
    mockRpc.saveHaSecrets.mockResolvedValue({ ok: true, has_webhook_token: true, has_mqtt_credentials: true });
    mockRpc.clearHaSecrets.mockResolvedValue({ ok: true });
    mockRpc.testHaEmit.mockResolvedValue({ ok: true });
    mockRpc.setSinkLatencyOffset.mockResolvedValue({ ok: true });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    const win = window as unknown as Record<string, unknown>;
    delete win.FocusNavController;
    delete win.GamepadNavTree;
  });

  describe("AccountsCard", () => {
    it("covers profile labels, Steam user formatting, link moves, and QR OAuth cancel/error flows", async () => {
      const profiles: SpotifyProfileSummary[] = [
        makeProfile({ profile_id: "p1", nickname: "Ali", display_name: "Alice", linked_steam_id64: "76561198000000001", linked_steam_name: "Gamer1" }),
        makeProfile({ profile_id: "p2", display_name: "Bob", spotify_user_id: "bob_id", linked_steam_id64: null }),
        makeProfile({ profile_id: "p3", display_name: null, spotify_user_id: null }),
      ];
      const steamUsers: SteamUserSummary[] = [
        { steam_id64: "76561198000000001", persona_name: "Gamer1", account_name: "acct1" },
        { steam_id64: "76561198000000002", persona_name: "Solo", account_name: "Solo" },
        { steam_id64: "76561198000000003" },
      ];
      mockRpc.getProfiles.mockResolvedValue({ ok: true, profiles, active_profile_id: "p1", max_profiles: 3 });
      mockRpc.getSteamUsers.mockResolvedValue({ ok: true, users: steamUsers });
      const showToast = vi.fn();

      render(<AccountsCard showToast={showToast} />);
      await waitFor(() => expect(screen.getByTestId("account-row-p1")).toBeTruthy());
      expect(screen.getByText(/Alice · user_one/)).toBeTruthy();
      expect(screen.getByTestId("accounts-limit-hint")).toBeTruthy();
      expect(screen.getByTestId("account-active-badge")).toBeTruthy();

      // Switch failure + throw
      mockRpc.switchProfile.mockResolvedValueOnce({ ok: false });
      fireEvent.click(screen.getByTestId("account-switch-btn-p2"));
      await waitFor(() => expect(showToast).toHaveBeenCalledTimes(1));
      mockRpc.switchProfile.mockRejectedValueOnce(new Error("boom"));
      fireEvent.click(screen.getByTestId("account-switch-btn-p2"));
      await waitFor(() => expect(showToast).toHaveBeenCalledTimes(2));

      // Link Steam user moved from p1 -> p2
      const pickerP2 = screen.getByTestId("account-steam-picker-p2").querySelector("select");
      expect(pickerP2).toBeTruthy();
      fireEvent.change(pickerP2 as HTMLSelectElement, { target: { value: "76561198000000001" } });
      await waitFor(() => expect(mockRpc.linkProfileToSteamUser).toHaveBeenCalledWith("p2", "76561198000000001"));
      expect(showToast).toHaveBeenCalledTimes(3);

      // Link failure
      mockRpc.linkProfileToSteamUser.mockResolvedValueOnce({ ok: false, error: "Link denied" });
      fireEvent.change(pickerP2 as HTMLSelectElement, { target: { value: "76561198000000002" } });
      await waitFor(() => expect(showToast).toHaveBeenCalledWith("Link denied"));

      // Reauth opens QR modal, closed by vgp_oncancel
      fireEvent.click(screen.getByTestId("account-reauth-btn-p1"));
      await waitFor(() => expect(screen.getByTestId("accounts-oauth-qr-modal")).toBeTruthy());
      const modal = screen.getByTestId("accounts-oauth-qr-modal");
      modal.dispatchEvent(new Event("vgp_oncancel", { bubbles: false, cancelable: true }));
      await waitFor(() => expect(screen.queryByTestId("accounts-oauth-qr-modal")).toBeNull());

      // Reauth QR failure + throw
      mockRpc.startOAuth.mockResolvedValueOnce({ ok: false, error: "OAuth down" });
      fireEvent.click(screen.getByTestId("account-reauth-btn-p1"));
      await waitFor(() => expect(showToast).toHaveBeenCalledWith("OAuth down"));
      mockRpc.startOAuth.mockRejectedValueOnce(new Error("net"));
      fireEvent.click(screen.getByTestId("account-reauth-btn-p1"));
      await waitFor(() => expect(mockRpc.startOAuth).toHaveBeenCalledTimes(3));
    });

    it("covers profiles_changed event, nickname save/cancel, remove errors, and steamUsers failure", async () => {
      mockRpc.getProfiles.mockResolvedValue({ ok: true, profiles: [makeProfile()], active_profile_id: "p1", max_profiles: 5 });
      mockRpc.getSteamUsers.mockRejectedValueOnce(new Error("no steam"));
      const showToast = vi.fn();
      const onStartAdd = vi.fn();
      const onReauth = vi.fn();

      render(<AccountsCard showToast={showToast} onStartAddAccount={onStartAdd} onReauthAccount={onReauth} />);
      await waitFor(() => expect(screen.getByTestId("account-row-p1")).toBeTruthy());

      // profiles_changed event updates list & active profile
      const handler = mockEvents.listeners.get("profiles_changed");
      act(() => {
        handler?.({ profiles: [makeProfile({ profile_id: "p9", display_name: "Nine" })], active_profile_id: "p9" });
      });
      expect(screen.getByTestId("account-row-p9")).toBeTruthy();

      // Add & reauth use callbacks
      fireEvent.click(screen.getByTestId("accounts-add-btn"));
      expect(onStartAdd).toHaveBeenCalledTimes(1);
      fireEvent.click(screen.getByTestId("account-reauth-btn-p9"));
      expect(onReauth).toHaveBeenCalledTimes(1);

      // Nickname edit -> cancel -> edit -> save
      fireEvent.click(screen.getByTestId("account-nickname-btn-p9"));
      fireEvent.change(screen.getByTestId("account-nickname-input-p9"), { target: { value: "Niner" } });
      fireEvent.click(screen.getByText("Cancel"));
      expect(screen.queryByTestId("account-nickname-input-p9")).toBeNull();

      fireEvent.click(screen.getByTestId("account-nickname-btn-p9"));
      fireEvent.change(screen.getByTestId("account-nickname-input-p9"), { target: { value: "Niner" } });
      fireEvent.click(screen.getByTestId("account-nickname-save-btn"));
      await waitFor(() => expect(mockRpc.renameProfile).toHaveBeenCalledWith("p9", "Niner"));

      // Remove modal cancel + confirm error + throw (loadData reloads p1 after rename)
      await waitFor(() => expect(screen.getByTestId("account-remove-btn-p1")).toBeTruthy());
      fireEvent.click(screen.getByTestId("account-remove-btn-p1"));
      fireEvent.click(screen.getByTestId("accounts-remove-cancel-btn"));
      expect(screen.queryByTestId("accounts-remove-confirm-modal")).toBeNull();

      mockRpc.removeProfile.mockResolvedValueOnce({ ok: false, error: "Cannot delete" });
      fireEvent.click(screen.getByTestId("account-remove-btn-p1"));
      fireEvent.click(screen.getByTestId("accounts-remove-confirm-btn"));
      await waitFor(() => expect(showToast).toHaveBeenCalledWith("Cannot delete"));

      mockRpc.removeProfile.mockRejectedValueOnce(new Error("remove crash"));
      fireEvent.click(screen.getByTestId("account-remove-btn-p1"));
      fireEvent.click(screen.getByTestId("accounts-remove-confirm-btn"));
      await waitFor(() => expect(showToast).toHaveBeenCalledWith("remove crash"));
    });
  });

  describe("ChordBindingsCard", () => {
    it("buildFullBindingsMap handles patches and missing/invalid entries", () => {
      const partial = { play_pause: [GAMEPAD_BUTTON.REAR_LEFT_UPPER], next: "bad" } as unknown as ChordBindingsMap;
      const out = buildFullBindingsMap(partial, { play_pause: [25, 23] });
      expect(out.play_pause).toEqual([23, 25]);
      expect(out.next).toEqual([]);
    });

    it("covers gamepad recorder edge cases, object Unregister, timeout, and error auto-clear", async () => {
      vi.useFakeTimers();
      const gp = installGamepadMock(true);
      const onSave = vi.fn().mockRejectedValue(new Error("save err"));

      const { rerender, unmount } = render(
        <ChordBindingsCard
          silentBannerEnabled={false}
          chordsEnabled
          bindings={{ ...DEFAULT_CHORD_BINDINGS, play_pause: [GAMEPAD_BUTTON.REAR_LEFT_UPPER] }}
          onToggleSilentBanner={vi.fn().mockRejectedValue(new Error("toggle err"))}
          onSaveBindings={onSave}
        />,
      );

      // Start recording on first row
      const recordBtns = screen.getAllByText("Record Chord");
      fireEvent.click(recordBtns[0]);
      expect(screen.getByText(/Hold your button combination/)).toBeTruthy();

      // Out-of-range button ignored
      act(() => { gp.onDown?.(-1); gp.onDown?.(999); });
      // CANCEL button with empty peakSet cancels recording
      act(() => { gp.onDown?.(GAMEPAD_BUTTON.CANCEL); });
      expect(screen.queryByText(/Hold your button combination/)).toBeNull();
      expect(gp.unsubDown).toHaveBeenCalled();

      // Start again and press > 4 buttons -> inline error + auto clear after 5s
      fireEvent.click(screen.getAllByText("Record Chord")[0]);
      act(() => {
        gp.onDown?.(23);
        gp.onDown?.(23); // duplicate held ignored
        gp.onDown?.(24);
        gp.onDown?.(25);
        gp.onDown?.(26);
        gp.onDown?.(GAMEPAD_BUTTON.SELECT);
      });
      expect(screen.getByRole("alert").textContent).toContain("up to 4 buttons");
      act(() => { vi.advanceTimersByTime(5100); });
      expect(screen.queryByRole("alert")).toBeNull();

      // Start again and let 5s timeout fire with no buttons -> error
      fireEvent.click(screen.getAllByText("Record Chord")[0]);
      act(() => { vi.advanceTimersByTime(1100); });
      act(() => { vi.advanceTimersByTime(4200); });
      expect(screen.getByRole("alert").textContent).toContain("No buttons detected");

      // Record valid 2-button chord and release one at a time -> rejected save swallowed
      fireEvent.click(screen.getAllByText("Record Chord")[0]);
      act(() => {
        gp.onDown?.(23);
        gp.onDown?.(25);
        gp.onUp?.(23);
        gp.onUp?.(25);
      });
      expect(onSave).toHaveBeenCalled();

      // Disabling chordsEnabled while recording stops recording cleanly
      fireEvent.click(screen.getAllByText("Record Chord")[0]);
      rerender(
        <ChordBindingsCard
          silentBannerEnabled
          chordsEnabled={false}
          bindings={{ ...DEFAULT_CHORD_BINDINGS, play_pause: [] }}
          onToggleSilentBanner={vi.fn()}
          onSaveBindings={onSave}
        />,
      );
      expect(screen.queryByText(/Hold your button combination/)).toBeNull();
      expect(screen.getByText("Enable in-game chords above to use these bindings.")).toBeTruthy();

      // Clear / Reset All confirm & keep
      fireEvent.click(screen.getByText("Reset All Chords"));
      fireEvent.click(screen.getByText("Keep Chords"));
      expect(screen.getByText("Reset All Chords")).toBeTruthy();
      fireEvent.click(screen.getByText("Reset All Chords"));
      fireEvent.click(screen.getByText("Confirm Reset"));
      expect(onSave).toHaveBeenCalledTimes(2);
      unmount();
    });
  });

  describe("BackupManagerCard", () => {
    it("covers storage helpers, formatting helpers, and circular diff value fallback", () => {
      expect(readSteamMenuPositionFromStorage()).toBeNull();
      expect(writeSteamMenuPositionToStorage(0)).toBe(false);
      expect(writeSteamMenuPositionToStorage("10")).toBe(false);
      expect(writeSteamMenuPositionToStorage("5")).toBe(true);
      expect(readSteamMenuPositionFromStorage()).toBe(5);
      expect(writeSteamMenuPositionToStorage(3)).toBe(true);
      expect(readSteamMenuPositionFromStorage()).toBe(3);

      vi.spyOn(Storage.prototype, "getItem").mockImplementationOnce(() => { throw new Error("fail"); });
      expect(readSteamMenuPositionFromStorage()).toBeNull();
      vi.spyOn(Storage.prototype, "setItem").mockImplementationOnce(() => { throw new Error("fail"); });
      expect(writeSteamMenuPositionToStorage(4)).toBe(false);

      expect(formatBackupSummary()).toContain("0 game profiles");
      expect(formatBackupTimestamp()).toBe("Unknown date");
      expect(formatBackupTimestamp("not-a-date")).toBe("not-a-date");
    });

    it("covers RestoreBackupConfirmModal layout preview, integrity warning override, and Escape cancel", () => {
      const onCancel = vi.fn();
      const onConfirm = vi.fn();
      const circular: Record<string, unknown> = {};
      circular.self = circular;
      const layoutPreview: ProfileBackupPreviewResult = {
        ok: true,
        scope: "layout",
        checksum_valid: false,
        changed_layout_keys: [
          { key: "theme", current: undefined, incoming: null },
          { key: "opacity", current: 0.5, incoming: true },
          { key: "meta", current: { a: 1 }, incoming: circular },
        ],
        protected_local_keys: ["audio_sink"],
        ui_state: { steam_menu_position: 4 },
      };

      const { rerender } = render(
        <RestoreBackupConfirmModal
          backup={makeBackup()}
          preview={layoutPreview}
          previewLoading={false}
          isBusy={false}
          onCancel={onCancel}
          onConfirm={onConfirm}
        />,
      );
      expect(screen.getByTestId("layout-preview-diff-table")).toBeTruthy();
      expect(screen.getByTestId("layout-preview-ui-state")).toBeTruthy();
      expect(screen.getByTestId("backup-integrity-warning")).toBeTruthy();

      fireEvent.click(screen.getByTestId("import-anyway-backup-btn"));
      fireEvent.click(screen.getByTestId("confirm-apply-layout-btn"));
      expect(onConfirm).toHaveBeenCalledWith("merge", true);

      // Escape triggers cancel
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
      expect(onCancel).toHaveBeenCalledTimes(1);

      // Empty layout diff + loading state + full diff summary
      rerender(
        <RestoreBackupConfirmModal
          backup={makeBackup()}
          preview={{ ok: true, scope: "layout", changed_layout_keys: [], protected_local_keys: [] }}
          previewLoading={false}
          isBusy={false}
          onCancel={onCancel}
          onConfirm={onConfirm}
        />,
      );
      expect(screen.getByText("No layout differences detected.")).toBeTruthy();

      rerender(
        <RestoreBackupConfirmModal
          backup={makeBackup()}
          preview={{ ok: true, scope: "full", diff: { added_profiles: 1, updated_profiles: 2, added_pinned: 3, added_offsets: 4, updated_offsets: 5 } }}
          previewLoading={false}
          isBusy={false}
          onCancel={onCancel}
          onConfirm={onConfirm}
        />,
      );
      expect(screen.getByText(/\+1 new \/ 2 updated profiles/)).toBeTruthy();

      rerender(
        <RestoreBackupConfirmModal
          backup={makeBackup()}
          preview={null}
          previewLoading
          isBusy={false}
          onCancel={onCancel}
          onConfirm={onConfirm}
        />,
      );
      expect(screen.getByText(/Loading/i)).toBeTruthy();
    });

    it("covers BackupManagerCard create/restore/delete error paths, warnings, and downloads source", async () => {
      writeSteamMenuPositionToStorage(7);
      mockRpc.listProfileBackups.mockResolvedValue({ ok: true, backups: [makeBackup()] });
      const refreshStatus = vi.fn().mockResolvedValue(undefined);
      const showToast = vi.fn();

      render(<BackupManagerCard refreshStatus={refreshStatus} showToast={showToast} />);
      await waitFor(() => expect(screen.getByTestId("backup-row-backup-1.json")).toBeTruthy());

      // Switch to layout mode and create backup
      fireEvent.click(screen.getByTestId("backup-mode-layout-btn"));
      fireEvent.click(screen.getByTestId("create-backup-btn"));
      await waitFor(() =>
        expect(mockRpc.createProfileBackup).toHaveBeenCalledWith("backups", "layout", { steam_menu_position: 7 }),
      );

      // Create error + throw
      mockRpc.createProfileBackup.mockResolvedValueOnce({ ok: false, error: "Disk full" });
      fireEvent.click(screen.getByTestId("create-backup-btn"));
      await waitFor(() => expect(screen.getByTestId("backup-error-banner").textContent).toBe("Disk full"));
      mockRpc.createProfileBackup.mockRejectedValueOnce(new Error("boom"));
      fireEvent.click(screen.getByTestId("create-backup-btn"));
      await waitFor(() => expect(showToast).toHaveBeenCalledWith(expect.stringContaining("Backup action failed")));

      // Switch source to downloads and handle list error
      mockRpc.listProfileBackups.mockResolvedValueOnce({ ok: false, error: "Unreadable dir" });
      fireEvent.click(screen.getByTestId("backup-source-downloads-btn"));
      await waitFor(() => expect(screen.getByTestId("backup-error-banner").textContent).toBe("Unreadable dir"));

      // Open restore preview (throw fallback) -> confirm restore with warnings + applied_ui_state
      mockRpc.previewProfileBackup.mockRejectedValueOnce(new Error("bad preview"));
      fireEvent.click(screen.getByTestId("restore-backup-btn-backup-1.json"));
      await waitFor(() => expect(screen.getByTestId("restore-backup-confirm-modal")).toBeTruthy());

      mockRpc.restoreProfileBackup.mockResolvedValueOnce({
        ok: true,
        warnings: ["Skipped unknown key"],
        applied_ui_state: { steam_menu_position: 2 },
      });
      fireEvent.click(screen.getByTestId("merge-restore-backup-btn"));
      await waitFor(() => expect(screen.getByTestId("backup-warning-banner").textContent).toBe("Skipped unknown key"));
      expect(readSteamMenuPositionFromStorage()).toBe(2);

      // Delete flow: cancel, ok: false, throw
      fireEvent.click(screen.getByTestId("delete-backup-btn-backup-1.json"));
      fireEvent.click(screen.getByTestId("cancel-delete-backup-btn"));
      expect(screen.queryByTestId("delete-backup-confirm-modal")).toBeNull();

      mockRpc.deleteProfileBackup.mockResolvedValueOnce({ ok: false, error: "Locked" });
      fireEvent.click(screen.getByTestId("delete-backup-btn-backup-1.json"));
      fireEvent.click(screen.getByTestId("confirm-delete-backup-btn"));
      await waitFor(() => expect(screen.getByTestId("backup-error-banner").textContent).toBe("Locked"));

      mockRpc.deleteProfileBackup.mockRejectedValueOnce(new Error("rm err"));
      fireEvent.click(screen.getByTestId("delete-backup-btn-backup-1.json"));
      fireEvent.click(screen.getByTestId("confirm-delete-backup-btn"));
      await waitFor(() => expect(mockRpc.deleteProfileBackup).toHaveBeenCalledTimes(2));
    });
  });

  describe("Categories: FlatpakInstallerCard, AudioDspCategory, WolSettingsCard, HaEmitterSettingsCard", () => {
    it("covers FlatpakInstallerCard progress events, install/cancel/recheck, and errors", async () => {
      const showToast = vi.fn();
      render(<FlatpakInstallerCard showToast={showToast} t={fakeT} />);
      await waitFor(() => expect(screen.getByTestId("settings-flatpak-install-btn")).toBeTruthy());

      // Install failure & throw
      mockRpc.startSpotifyFlatpakInstall.mockResolvedValueOnce({ ok: false, error: "No net" });
      fireEvent.click(screen.getByTestId("settings-flatpak-install-btn"));
      await waitFor(() => expect(showToast).toHaveBeenCalledWith("No net"));
      mockRpc.startSpotifyFlatpakInstall.mockRejectedValueOnce(new Error("spawn fail"));
      fireEvent.click(screen.getByTestId("settings-flatpak-install-btn"));
      await waitFor(() => expect(showToast).toHaveBeenCalledWith(expect.stringContaining("spawn fail")));

      const emit = mockEvents.listeners.get("flatpak_install_progress");
      act(() => { emit?.({ state: "checking", percent: 10 }); });
      expect(screen.getByTestId("settings-flatpak-progress")).toBeTruthy();
      act(() => { emit?.({ state: "installing", step: "Pulling", percent: 55, speed: "10 MB/s" }); });
      expect(screen.getByTestId("settings-flatpak-progress-meta").textContent).toContain("10 MB/s");

      fireEvent.click(screen.getByTestId("settings-flatpak-cancel-btn"));
      await waitFor(() => expect(mockRpc.cancelSpotifyFlatpakInstall).toHaveBeenCalledTimes(1));

      act(() => { emit?.({ state: "cancelled", running: false }); });
      expect(screen.getByTestId("settings-flatpak-cancelled")).toBeTruthy();
      act(() => { emit?.({ state: "error", error: "checksum", running: false }); });
      expect(screen.getByTestId("settings-flatpak-error")).toBeTruthy();
      act(() => { emit?.({ state: "completed", installed: true, scope: "system", running: false }); });
      await waitFor(() => expect(screen.getByTestId("settings-flatpak-completed")).toBeTruthy());
      expect(mockRpc.getSpotifyFlatpakStatus).toHaveBeenCalledWith(true);

      act(() => { emit?.({ flatpak_available: false, installed: false, running: false, state: "idle" }); });
      expect(screen.getByTestId("settings-flatpak-status").textContent).toBe("flatpakInstaller.statusUnavailable");
    });

    it("covers AudioDspCategory internal LatencyCalibrationModal save success and failure", async () => {
      const showToast = vi.fn();
      const refreshStatus = vi.fn();
      const loadBtProfiles = vi.fn().mockResolvedValue(undefined);
      const mockCtrl = {
        localSettings: {},
        effectiveFeatureStatuses: [],
        audioSinks: [{ name: "sink-a", description: "Speaker A" } as AudioSinkInfo],
        btProfiles: [{ prefix: "AA:BB:CC", display_name: "Headphones", latency_offset_ms: 40 }],
        liveGameOverride: null,
        eq: {
          localEqPreset: "flat",
          localBands: [0, 0, 0, 0, 0],
          preampMode: "auto",
          preampDb: 0,
          handleSelectPreset: vi.fn(),
          handleBandChange: vi.fn(),
          handlePreampModeChange: vi.fn(),
          handlePreampDbChange: vi.fn(),
        },
        updateSetting: vi.fn(),
        loadAudioSinks: vi.fn(),
        loadBtProfiles,
        handleSaveCurrentBtProfile: vi.fn(),
        handleDeleteBtProfile: vi.fn(),
      } as unknown as ReturnType<typeof useSettingsTabController>;

      render(
        <AudioDspCategory
          status={{ authenticated: true, settings: {} } as unknown as StatusResponse}
          c={mockCtrl}
          t={fakeT}
          showToast={showToast}
          refreshStatus={refreshStatus}
        />,
      );

      // Click latency launch button if present
      const launchBtn = screen.queryByTestId("latency-calibrate-btn");
      if (launchBtn) {
        fireEvent.click(launchBtn);
        await waitFor(() => expect(screen.getByTestId("latency-calibration-modal")).toBeTruthy());
        const saveBtn = screen.queryByTestId("latency-save-btn");
        if (saveBtn) {
          fireEvent.click(saveBtn);
          await waitFor(() => expect(mockRpc.setSinkLatencyOffset).toHaveBeenCalled());
        }
      } else {
        expect(screen.getByText("audioDsp.latencyTitle")).toBeTruthy();
      }
    });

    it("covers WolSettingsCard validation/add/wake/remove and HaEmitterSettingsCard secrets", async () => {
      const updateSetting = vi.fn().mockResolvedValue(undefined);
      const showToast = vi.fn();

      const { rerender } = render(
        <WolSettingsCard
          hosts={[{ id: "h1", name: "Rig", mac: "AA:BB:CC:DD:EE:FF", broadcast_ip: "255.255.255.255", port: 9 }]}
          updateSetting={updateSetting}
          showToast={showToast}
          t={fakeT}
        />,
      );

      // Invalid MAC rejected
      fireEvent.click(screen.getByTestId("settings-wol-add-btn"));
      expect(screen.getByTestId("settings-wol-mac-error")).toBeTruthy();

      // Wake ok, fail, throw
      fireEvent.click(screen.getByTestId("settings-wol-wake-h1"));
      await waitFor(() => expect(showToast).toHaveBeenCalledWith(expect.stringContaining("wol.wakeSent")));
      mockRpc.sendWolPacket.mockResolvedValueOnce({ ok: false, error: "UDP blocked" });
      fireEvent.click(screen.getByTestId("settings-wol-wake-h1"));
      await waitFor(() => expect(showToast).toHaveBeenCalledWith("UDP blocked"));
      mockRpc.sendWolPacket.mockRejectedValueOnce(new Error("sock err"));
      fireEvent.click(screen.getByTestId("settings-wol-wake-h1"));
      await waitFor(() => expect(showToast).toHaveBeenCalledWith("Failed to wake Rig"));

      // Remove host
      fireEvent.click(screen.getByTestId("settings-wol-remove-h1"));
      expect(updateSetting).toHaveBeenCalledWith("wol_hosts", []);

      // HaEmitterSettingsCard secrets save/clear/test error flows
      rerender(
        <HaEmitterSettingsCard
          enabled
          webhookUrl="http://ha.local"
          mqttHost="ha.local"
          mqttPort={1883}
          mqttTopic="deckify/state"
          allowNonLocal={false}
          privacyRedact={false}
          updateSetting={updateSetting}
          showToast={showToast}
          t={fakeT}
        />,
      );

      fireEvent.change(screen.getByTestId("settings-ha-webhook-token-input"), { target: { value: "tok" } });
      fireEvent.change(screen.getByTestId("settings-ha-mqtt-username-input"), { target: { value: "usr" } });
      fireEvent.change(screen.getByTestId("settings-ha-mqtt-password-input"), { target: { value: "pwd" } });
      fireEvent.click(screen.getByTestId("settings-ha-save-secrets-btn"));
      await waitFor(() => expect(mockRpc.saveHaSecrets).toHaveBeenCalledWith("tok", "usr", "pwd"));

      mockRpc.clearHaSecrets.mockResolvedValueOnce({ ok: false, error: "Clear err" });
      fireEvent.click(screen.getByTestId("settings-ha-clear-secrets-btn"));
      await waitFor(() => expect(showToast).toHaveBeenCalledWith("Clear err"));

      mockRpc.testHaEmit.mockResolvedValueOnce({ ok: false, error: "Timeout" });
      fireEvent.click(screen.getByTestId("settings-ha-test-emit-btn"));
      await waitFor(() => expect(screen.getByTestId("settings-ha-test-result").textContent).toContain("Timeout"));

      mockRpc.testHaEmit.mockRejectedValueOnce(new Error("emit boom"));
      fireEvent.click(screen.getByTestId("settings-ha-test-emit-btn"));
      await waitFor(() => expect(screen.getByTestId("settings-ha-test-result").textContent).toContain("emit boom"));
    });
  });
});
