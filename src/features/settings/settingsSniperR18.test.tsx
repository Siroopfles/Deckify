import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import type {
  FeatureStatus,
  ProfileBackupEntry,
  StatusResponse,
} from "../../contracts/types";

const capturedCancels = vi.hoisted(() => [] as Array<{ onCancelButton?: () => void; vgp_oncancel?: () => void }>);

vi.mock("@decky/ui", async () => {
  const { createDeckyUiMock } = await import("../../test/deckyUiMock");
  const base = createDeckyUiMock();
  const OrigFocusable = base.Focusable;
  const WrappedFocusable = React.forwardRef<
    HTMLDivElement,
    React.ComponentProps<typeof OrigFocusable> & { onCancelButton?: () => void; vgp_oncancel?: () => void }
  >((props, ref) => {
    if (props.onCancelButton || props.vgp_oncancel) {
      capturedCancels.push({
        onCancelButton: props.onCancelButton,
        vgp_oncancel: props.vgp_oncancel,
      });
    }
    return <OrigFocusable ref={ref} {...props} />;
  });
  WrappedFocusable.displayName = "WrappedFocusable";
  return { ...base, Focusable: WrappedFocusable };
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
const mockToasterToast = vi.hoisted(() => vi.fn());

vi.mock("@decky/api", () => ({
  toaster: { toast: mockToasterToast },
  callable: () => async () => ({}),
  addEventListener: mockAddEventListener,
  removeEventListener: mockRemoveEventListener,
}));

const mockRpc = vi.hoisted(() => ({
  clearAllCache: vi.fn(),
  replayOfflineMutations: vi.fn(),
  clearOfflineOutbox: vi.fn(),
  dismissFailedOutboxItems: vi.fn(),
  getCacheUsage: vi.fn(),
  getOfflineOutboxState: vi.fn(),
  getAudioSinks: vi.fn(),
  getBtAudioProfiles: vi.fn(),
  getSpotifyClientAuthStatus: vi.fn(),
  getDeprecationWarnings: vi.fn(),
  setFeatureEnabled: vi.fn(),
  getFeatureStatuses: vi.fn(),
  setSetting: vi.fn(),
  listProfileBackups: vi.fn(),
  createProfileBackup: vi.fn(),
  previewProfileBackup: vi.fn(),
  restoreProfileBackup: vi.fn(),
  deleteProfileBackup: vi.fn(),
  getProfiles: vi.fn(),
  switchProfile: vi.fn(),
  notifyActiveSteamUser: vi.fn(),
  startOAuth: vi.fn(),
  transferPlayback: vi.fn(),
  startEngine: vi.fn(),
  controlPlayback: vi.fn(),
  setVolume: vi.fn(),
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

const mockRuntime = vi.hoisted(() => ({
  backendGetAuthStatus: vi.fn(),
  backendGetDevices: vi.fn(),
  backendGetDuckingState: vi.fn().mockResolvedValue(null),
  backendGetOfflineOutboxState: vi.fn(),
  backendGetPendingClientId: vi.fn(),
  backendStartOAuth: vi.fn(),
  backendConfirmPendingClientId: vi.fn(),
  backendRejectPendingClientId: vi.fn(),
  backendGetStatus: vi.fn(),
  backendSeekPlayback: vi.fn(),
  openExpandedView: vi.fn(),
  runtimeState: { qamOpen: false, currentRunningAppId: 12345 as number | null },
}));

vi.mock("../../core/pluginRuntime", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../core/pluginRuntime")>();
  return { ...actual, ...mockRuntime };
});

import {
  BulkDeleteConfirmModal,
  resolveOfflineProps,
  useEscapeAndRestoreFocus,
  useOfflineOutboxActions,
  useSettingsEventListeners,
  useSettingsTabController,
} from "./settingsSystemCards";
import {
  BackupManagerCard,
  RestoreBackupConfirmModal,
  DeleteBackupConfirmModal,
  readSteamMenuPositionFromStorage,
  writeSteamMenuPositionToStorage,
} from "./BackupManagerCard";
// eslint-disable-next-line no-restricted-imports -- R18 sniper test explicitly targets QuickAccessMenu.tsx
import { QuickAccessMenu } from "../../app/qam/QuickAccessMenu";
import { setUiLanguage } from "../../i18n";

function emitEvent(name: string, payload: unknown) {
  const listeners = mockEventListeners.get(name);
  if (!listeners) return;
  for (const cb of Array.from(listeners)) cb(payload);
}

function makeBackupEntry(filename = "backup-1.json"): ProfileBackupEntry {
  return {
    filename,
    created_at: "2026-12-01T12:00:00Z",
    summary: { game_profiles: 2, pinned_playlists: 1, lyric_offsets: 3, listening_hours: 4.5 },
  } as unknown as ProfileBackupEntry;
}

function makeStatus(overrides?: Record<string, unknown>): StatusResponse {
  return {
    seq: 1,
    boot_id: "boot-1",
    running: true,
    is_playing: true,
    volume: 60,
    settings: {
      audio_backend: "librespot",
      audio_quality: "320",
      bitrate: 320,
      normalisation: true,
      gapless: true,
      autoplay: true,
      pinned_playlists: [],
    },
    ...overrides,
  } as unknown as StatusResponse;
}

function deferred<T>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => { resolve = r; });
  return { promise, resolve };
}

beforeEach(() => {
  vi.clearAllMocks();
  mockEventListeners.clear();
  capturedCancels.length = 0;
  setUiLanguage("en");
  localStorage.clear();
  mockRuntime.runtimeState.qamOpen = false;
  mockRuntime.runtimeState.currentRunningAppId = 12345;
  mockRpc.getCacheUsage.mockResolvedValue({ ok: true, used_mb: 10, quota_mb: 500 });
  mockRpc.getOfflineOutboxState.mockResolvedValue({ pending_count: 0, failed_count: 0, pending: [], failed: [] });
  mockRpc.getAudioSinks.mockResolvedValue({ ok: true, sinks: [] });
  mockRpc.getBtAudioProfiles.mockResolvedValue({ ok: true, profiles: [] });
  mockRpc.getSpotifyClientAuthStatus.mockResolvedValue({ ok: true, running: false, logged_in: false });
  mockRpc.getDeprecationWarnings.mockResolvedValue({ ok: true, warnings: [] });
  mockRpc.getFeatureStatuses.mockResolvedValue({ ok: true, features: [] });
  mockRpc.setFeatureEnabled.mockResolvedValue({ ok: true });
  mockRpc.setSetting.mockResolvedValue({ ok: true });
  mockRpc.listProfileBackups.mockResolvedValue({ ok: true, backups: [] });
  mockRpc.getProfiles.mockResolvedValue({ ok: true, profiles: [], active_profile_id: "" });
  mockRpc.notifyActiveSteamUser.mockResolvedValue({ ok: true, switched: false });
  mockRpc.switchProfile.mockResolvedValue({ ok: true });
  mockRpc.transferPlayback.mockResolvedValue({ ok: true });
  mockRpc.startEngine.mockResolvedValue({ ok: true });
  mockRpc.controlPlayback.mockResolvedValue({ ok: true });
  mockRpc.setVolume.mockResolvedValue({ ok: true });
  mockRuntime.backendGetAuthStatus.mockResolvedValue({ authenticated: true, needs_reauth: false });
  mockRuntime.backendGetDevices.mockResolvedValue({ ok: true, devices: [] });
  mockRuntime.backendGetOfflineOutboxState.mockResolvedValue({ pending_count: 0, failed_count: 0 });
  mockRuntime.backendGetPendingClientId.mockResolvedValue({ pending: false });
  mockRuntime.backendStartOAuth.mockResolvedValue({ ok: true, landing_url: "https://accounts.spotify.com/authorize?test=1" });
  mockRuntime.backendConfirmPendingClientId.mockResolvedValue({ ok: true });
  mockRuntime.backendRejectPendingClientId.mockResolvedValue({ ok: true });
  mockRuntime.backendGetStatus.mockResolvedValue(makeStatus());
  mockRuntime.backendSeekPlayback.mockResolvedValue({ ok: true });
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("settingsSystemCards exact gaps", () => {
  it("invokes BulkDeleteConfirmModal onCancelButton and vgp_oncancel", () => {
    const onCancel = vi.fn();
    render(<BulkDeleteConfirmModal count={3} isBusy={false} onCancel={onCancel} onConfirm={vi.fn()} />);
    expect(capturedCancels.length).toBeGreaterThan(0);
    const last = capturedCancels[capturedCancels.length - 1];
    last.onCancelButton?.();
    act(() => {
      screen.getByTestId("bulk-delete-confirm-modal").dispatchEvent(
        new Event("vgp_oncancel", { bubbles: true, cancelable: true }),
      );
    });
    expect(onCancel).toHaveBeenCalledTimes(2);
  });

  it("handles useEscapeAndRestoreFocus when requestAnimationFrame is unavailable", () => {
    const origRaf = globalThis.requestAnimationFrame;
    const origCaf = globalThis.cancelAnimationFrame;
    Object.defineProperty(globalThis, "requestAnimationFrame", { value: undefined, configurable: true, writable: true });
    Object.defineProperty(globalThis, "cancelAnimationFrame", { value: undefined, configurable: true, writable: true });
    try {
      const ref = { current: document.createElement("div") };
      const { unmount } = renderHook(() => useEscapeAndRestoreFocus(ref, vi.fn()));
      unmount();
    } finally {
      Object.defineProperty(globalThis, "requestAnimationFrame", { value: origRaf, configurable: true, writable: true });
      Object.defineProperty(globalThis, "cancelAnimationFrame", { value: origCaf, configurable: true, writable: true });
    }
  });

  it("guards concurrent clearAllCache and handles missing cleared_entries / missing error", async () => {
    const showToast = vi.fn();
    const d = deferred<{ ok: boolean; cleared_entries?: number }>();
    mockRpc.clearAllCache.mockReturnValueOnce(d.promise);
    const { result } = renderHook(() =>
      useOfflineOutboxActions({
        cacheQuotaMb: 500,
        setCacheUsage: vi.fn(),
        setOutboxState: vi.fn(),
        showToast,
        refreshStatus: vi.fn(),
      }),
    );

    let p1!: Promise<void>;
    await act(async () => {
      p1 = result.current.handleClearAllCache();
    });
    await act(async () => {
      await result.current.handleClearAllCache();
    });
    expect(mockRpc.clearAllCache).toHaveBeenCalledTimes(1);
    await act(async () => {
      d.resolve({ ok: true });
      await p1;
    });
    expect(showToast).toHaveBeenCalled();

    mockRpc.clearAllCache.mockResolvedValueOnce({ ok: false });
    await act(async () => {
      await result.current.handleClearAllCache();
    });
    expect(showToast).toHaveBeenCalledWith("Failed to clear cache");
  });

  it("guards concurrent outbox actions and handles fallback counts", async () => {
    const showToast = vi.fn();
    const d = deferred<{ ok: boolean; replayed?: number }>();
    mockRpc.replayOfflineMutations.mockReturnValueOnce(d.promise);
    mockRpc.clearOfflineOutbox.mockResolvedValueOnce({ ok: true });
    mockRpc.dismissFailedOutboxItems.mockResolvedValueOnce({ ok: true });
    const { result } = renderHook(() =>
      useOfflineOutboxActions({
        cacheQuotaMb: 500,
        setCacheUsage: vi.fn(),
        setOutboxState: vi.fn(),
        showToast,
        refreshStatus: vi.fn(),
      }),
    );

    let p1!: Promise<void>;
    await act(async () => {
      p1 = result.current.handleSyncNowOutbox();
      await result.current.handleClearOutbox();
    });
    expect(mockRpc.replayOfflineMutations).toHaveBeenCalledTimes(1);
    expect(mockRpc.clearOfflineOutbox).not.toHaveBeenCalled();
    await act(async () => {
      d.resolve({ ok: true });
      await p1;
    });
    expect(showToast).toHaveBeenCalledWith("Synced 0 offline change(s)");

    await act(async () => {
      await result.current.handleClearOutbox();
      await result.current.handleDismissFailedOutbox();
    });
    expect(showToast).toHaveBeenCalledWith("Cleared 0 queued item(s)");
    expect(showToast).toHaveBeenCalledWith("Dismissed 0 failed item(s)");
  });

  it("handles game_audio_override_changed event without app_id/app_name and inactive", () => {
    const setLiveGameOverride = vi.fn();
    renderHook(() =>
      useSettingsEventListeners({
        refreshStatus: vi.fn(),
        loadAudioSinks: vi.fn(),
        setLocalSettings: vi.fn(),
        setLiveResilienceStatus: vi.fn(),
        setLiveMprisStatus: vi.fn(),
        setLiveGameOverride,
        setLiveEcoStatus: vi.fn(),
      }),
    );
    emitEvent("game_audio_override_changed", { active: true, eq_preset: "rock" });
    expect(setLiveGameOverride).toHaveBeenCalledWith({ app_id: null, app_name: "", eq_preset: "rock" });
    emitEvent("game_audio_override_changed", { active: false });
    expect(setLiveGameOverride).toHaveBeenCalledWith(null);
  });

  it("covers useSettingsTabController localStorage catch, status sync, and toggle feature errors/fallbacks", async () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("storage blocked");
    });
    const showToast = vi.fn();
    const onFeatureToggled = vi.fn();
    const initialFeatures = [
      { feature_id: "lyrics", enabled: true, quarantined: true },
      { feature_id: "canvas", enabled: false, quarantined: true },
    ] as unknown as FeatureStatus[];
    const status = makeStatus({
      settings: { dev_mode: true },
      resilience_status: undefined,
      mpris_status: undefined,
      active_game_override: undefined,
    });

    const { result, rerender } = renderHook(
      ({ st }) =>
        useSettingsTabController({
          status: st,
          refreshStatus: vi.fn(),
          showToast,
          featureStatuses: initialFeatures,
          onFeatureToggled,
        }),
      { initialProps: { st: status } },
    );
    expect(result.current.steamMenuPos).toBe(5);
    expect(result.current.isDevMode).toBe(true);

    rerender({
      st: makeStatus({
        resilience_status: null,
        mpris_status: null,
        active_game_override: null,
      }),
    });
    expect(result.current.liveResilienceStatus).toBeNull();
    expect(result.current.liveMprisStatus).toBeNull();

    // setFeatureEnabled returns ok: false without error
    mockRpc.setFeatureEnabled.mockResolvedValueOnce({ ok: false });
    await act(async () => {
      await result.current.handleToggleFeature("lyrics", false);
    });
    expect(showToast).toHaveBeenCalledWith("Failed to toggle lyrics");

    // setFeatureEnabled succeeds, getFeatureStatuses returns empty -> fallback map
    mockRpc.setFeatureEnabled.mockResolvedValueOnce({ ok: true });
    mockRpc.getFeatureStatuses.mockResolvedValueOnce({ ok: true, features: [] });
    await act(async () => {
      await result.current.handleToggleFeature("lyrics", true);
    });
    expect(onFeatureToggled).toHaveBeenCalled();

    // setFeatureEnabled rejects -> catch toast
    mockRpc.setFeatureEnabled.mockRejectedValueOnce(new Error("boom"));
    await act(async () => {
      await result.current.handleToggleFeature("canvas", true);
    });
    expect(showToast).toHaveBeenCalledWith("Failed to toggle canvas");

    const resolved = resolveOfflineProps(
      { status: makeStatus(), refreshStatus: vi.fn(), showToast },
      {},
      undefined,
    );
    expect(resolved.cacheQuotaMb).toBeGreaterThan(0);
  });
});

describe("BackupManagerCard exact gaps", () => {
  it("returns null/false when window.localStorage is missing", () => {
    const desc = Object.getOwnPropertyDescriptor(window, "localStorage");
    Object.defineProperty(window, "localStorage", { value: undefined, configurable: true });
    try {
      expect(readSteamMenuPositionFromStorage()).toBeNull();
      expect(writeSteamMenuPositionToStorage(3)).toBe(false);
    } finally {
      if (desc) Object.defineProperty(window, "localStorage", desc);
    }
  });

  it("handles RestoreBackupConfirmModal preferredFocusRef, cancel button, and onCancelButton/vgp_oncancel", async () => {
    const origRaf = globalThis.requestAnimationFrame;
    const rafCbs: FrameRequestCallback[] = [];
    Object.defineProperty(globalThis, "requestAnimationFrame", {
      value: (cb: FrameRequestCallback) => {
        rafCbs.push(cb);
        return rafCbs.length;
      },
      configurable: true,
      writable: true,
    });
    const onCancel = vi.fn();
    try {
      render(
        <RestoreBackupConfirmModal
          backup={makeBackupEntry("warn.json")}
          preview={{
            ok: true,
            checksum_valid: false,
            scope: "layout",
            changed_layout_keys: undefined as unknown as [],
            protected_local_keys: [],
          }}
          isBusy={false}
          onCancel={onCancel}
          onConfirm={vi.fn()}
        />,
      );
      act(() => {
        rafCbs.forEach((cb) => cb(0));
      });
      fireEvent.click(screen.getByTestId("cancel-restore-backup-btn"));
      const last = capturedCancels[capturedCancels.length - 1];
      last.onCancelButton?.();
      act(() => {
        screen.getByTestId("restore-backup-confirm-modal").dispatchEvent(
          new Event("vgp_oncancel", { bubbles: true, cancelable: true }),
        );
      });
      expect(onCancel).toHaveBeenCalledTimes(3);
    } finally {
      Object.defineProperty(globalThis, "requestAnimationFrame", { value: origRaf, configurable: true, writable: true });
    }
  });

  it("handles DeleteBackupConfirmModal onCancelButton and vgp_oncancel", () => {
    const onCancel = vi.fn();
    render(
      <DeleteBackupConfirmModal
        backup={makeBackupEntry("del.json")}
        isBusy={false}
        onCancel={onCancel}
        onConfirm={vi.fn()}
      />,
    );
    const last = capturedCancels[capturedCancels.length - 1];
    last.onCancelButton?.();
    act(() => {
      screen.getByTestId("delete-backup-confirm-modal").dispatchEvent(
        new Event("vgp_oncancel", { bubbles: true, cancelable: true }),
      );
    });
    expect(onCancel).toHaveBeenCalledTimes(2);
  });

  it("renders RestoreBackupConfirmModal diff summary with empty diff object", () => {
    render(
      <RestoreBackupConfirmModal
        backup={makeBackupEntry("diff.json")}
        preview={{ ok: true, scope: "full", diff: {} }}
        isBusy={false}
        onCancel={vi.fn()}
        onConfirm={vi.fn()}
      />,
    );
    expect(screen.getByText(/\+0 new \/ 0 updated profiles/)).toBeTruthy();
  });

  it("covers BackupManagerCard create/restore/delete guards, non-array backups, warnings, and error branches", async () => {
    const showToast = vi.fn();
    const refreshStatus = vi.fn();

    // Non-array backups response
    mockRpc.listProfileBackups.mockResolvedValueOnce({ ok: true, backups: null });
    render(<BackupManagerCard refreshStatus={refreshStatus} showToast={showToast} />);
    await waitFor(() => expect(screen.getByTestId("backup-empty-state")).toBeTruthy());

    // Create backup: concurrent guard + missing filename
    const createDeferred = deferred<{ ok: boolean; filename?: string }>();
    mockRpc.createProfileBackup.mockReturnValueOnce(createDeferred.promise);
    const createBtn = screen.getByTestId("create-backup-btn");
    fireEvent.click(createBtn);
    fireEvent.click(createBtn);
    expect(mockRpc.createProfileBackup).toHaveBeenCalledTimes(1);
    mockRpc.listProfileBackups.mockResolvedValueOnce({ ok: true, backups: [makeBackupEntry("b1.json")] });
    await act(async () => {
      createDeferred.resolve({ ok: true });
      await createDeferred.promise;
    });
    expect(showToast).toHaveBeenCalledWith("Backup saved: snapshot");

    // Create backup fails with ok: false
    mockRpc.createProfileBackup.mockResolvedValueOnce({ ok: false, error: "disk full" });
    fireEvent.click(createBtn);
    await waitFor(() => expect(showToast).toHaveBeenCalledWith("disk full"));

    // Preview returns undefined -> null
    mockRpc.previewProfileBackup.mockResolvedValueOnce(undefined);
    fireEvent.click(screen.getByTestId("restore-backup-btn-b1.json"));
    await waitFor(() => expect(screen.getByTestId("restore-backup-confirm-modal")).toBeTruthy());

    // Restore: ok: false reports error
    mockRpc.restoreProfileBackup.mockResolvedValueOnce({ ok: false, error: "bad archive" });
    fireEvent.click(screen.getByTestId("merge-restore-backup-btn"));
    await waitFor(() => expect(showToast).toHaveBeenCalledWith("bad archive"));

    // Restore: concurrent guard + warnings banner
    const restoreDeferred = deferred<{ ok: boolean; warnings?: string[] }>();
    mockRpc.restoreProfileBackup.mockReturnValueOnce(restoreDeferred.promise);
    const mergeBtn = screen.getByTestId("merge-restore-backup-btn");
    fireEvent.click(mergeBtn);
    fireEvent.click(mergeBtn);
    expect(mockRpc.restoreProfileBackup).toHaveBeenCalledTimes(2);
    await act(async () => {
      restoreDeferred.resolve({ ok: true, warnings: ["Partial restore"] });
      await restoreDeferred.promise;
    });
    await waitFor(() => expect(screen.getByTestId("backup-warning-banner")).toBeTruthy());

    // Delete: concurrent guard
    const delDeferred = deferred<{ ok: boolean }>();
    mockRpc.deleteProfileBackup.mockReturnValueOnce(delDeferred.promise);
    fireEvent.click(screen.getByTestId("delete-backup-btn-b1.json"));
    const confirmDel = screen.getByTestId("confirm-delete-backup-btn");
    fireEvent.click(confirmDel);
    fireEvent.click(confirmDel);
    expect(mockRpc.deleteProfileBackup).toHaveBeenCalledTimes(1);
    mockRpc.listProfileBackups.mockResolvedValueOnce({ ok: true, backups: [] });
    await act(async () => {
      delDeferred.resolve({ ok: true });
      await delDeferred.promise;
    });
  });

  it("covers layout scope restore toast when there are no warnings", async () => {
    const showToast = vi.fn();
    mockRpc.listProfileBackups.mockResolvedValueOnce({ ok: true, backups: [makeBackupEntry("layout.json")] });
    mockRpc.previewProfileBackup.mockResolvedValueOnce({
      ok: true,
      scope: "layout",
      changed_layout_keys: [],
      protected_local_keys: [],
    });
    mockRpc.restoreProfileBackup.mockResolvedValueOnce({ ok: true, warnings: [] });
    render(<BackupManagerCard refreshStatus={vi.fn()} showToast={showToast} />);
    await waitFor(() => expect(screen.getByTestId("restore-backup-btn-layout.json")).toBeTruthy());
    fireEvent.click(screen.getByTestId("restore-backup-btn-layout.json"));
    await waitFor(() => expect(screen.getByTestId("confirm-apply-layout-btn")).toBeTruthy());
    fireEvent.click(screen.getByTestId("confirm-apply-layout-btn"));
    await waitFor(() => expect(showToast).toHaveBeenCalled());
  });
});

describe("QuickAccessMenu exact gaps", () => {
  it("exercises QAM status banner actions, pending client ID, outbox actions, mini player seek/prev/next, eco toggle, expand, and profile switch", async () => {
    vi.useFakeTimers({
      shouldAdvanceTime: true,
      toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"],
    });
    (window as unknown as { SteamClient?: { User?: { CurrentUser?: { strSteamID?: string } } } }).SteamClient = {
      User: { CurrentUser: { strSteamID: "76561198000000001" } },
    };

    mockRpc.getProfiles.mockResolvedValue({
      ok: true,
      active_profile_id: "p1",
      profiles: [
        { profile_id: "p1", spotify_user_id: "user1" },
        { profile_id: "p2" },
      ],
    });
    mockRpc.notifyActiveSteamUser.mockRejectedValueOnce(new Error("offline"));
    mockRuntime.backendGetOfflineOutboxState.mockResolvedValue({ pending_count: 2, failed_count: 0 });
    mockRuntime.backendGetStatus.mockResolvedValue(
      makeStatus({
        seq: 1,
        boot_id: "b1",
        fsm_state: "ready",
        device_scope: "remote",
        remote_device_name: "Living Room",
        active_device: { id: "r1", name: "Living Room", type: "Speaker" },
        is_local_device: false,
        is_playing: false,
        position_ms: 10000,
        duration_ms: 180000,
        track_meta: { id: "t1", name: "Track One", artist: "Artist", duration_ms: 180000 },
        settings: {
          audio_backend: "",
          audio_quality: "320",
          bitrate: 320,
          normalisation: true,
          gapless: true,
          autoplay: true,
          pinned_playlists: [],
          tv_mini_hud_mode: "auto",
        },
      }),
    );

    render(<QuickAccessMenu />);
    await waitFor(() => expect(screen.getByTestId("qam-switch-to-deck-btn")).toBeTruthy());

    // Switch to deck action (triggers onSwitchToDeck & error toast with default message when ok:false without error)
    mockRpc.transferPlayback.mockResolvedValueOnce({ ok: false });
    fireEvent.click(screen.getByTestId("qam-switch-to-deck-btn"));
    await waitFor(() => expect(mockToasterToast).toHaveBeenCalled());

    // Offline outbox sync & clear
    await waitFor(() => expect(screen.getByTestId("qam-offline-outbox")).toBeTruthy());
    fireEvent.click(screen.getByTestId("qam-outbox-sync-btn"));
    fireEvent.click(screen.getByTestId("qam-outbox-clear-btn"));

    // Mini player Prev / Next
    fireEvent.click(screen.getByLabelText("Previous"));
    fireEvent.click(screen.getByLabelText("Next"));

    // Seek commit (success & catch)
    const slider = document.querySelector('input[type="range"]') as HTMLInputElement | null;
    if (slider) {
      fireEvent.change(slider, { target: { value: "30" } });
      await act(async () => {
        vi.advanceTimersByTime(600);
      });
      mockRuntime.backendSeekPlayback.mockRejectedValueOnce(new Error("seek failed"));
      fireEvent.change(slider, { target: { value: "60" } });
      await act(async () => {
        vi.advanceTimersByTime(600);
      });
    }

    // TV Mini HUD toggle
    fireEvent.click(screen.getByTestId("qam-tv-mini-hud-toggle"));

    // Profile switch dropdown -> triggers handleProfileSwitched
    const profileSelect = screen.getByTestId("qam-profile-dropdown").querySelector("select") as HTMLSelectElement;
    fireEvent.change(profileSelect, { target: { value: "p2" } });
    await waitFor(() => expect(mockRpc.switchProfile).toHaveBeenCalledWith("p2"));

    // Trigger pending client id sync while QR URL is active (bump seq so shouldAcceptSeq accepts)
    let pollSeq = 2;
    mockRuntime.backendGetStatus.mockImplementation(async () =>
      makeStatus({ seq: pollSeq++, boot_id: "b1", fsm_state: "ready", settings: { audio_backend: "", pinned_playlists: [] } }),
    );
    mockRuntime.backendGetAuthStatus.mockResolvedValue({ authenticated: false, needs_reauth: true });
    mockRuntime.backendGetPendingClientId.mockResolvedValue({ pending: true, masked_client_id: "1234...5678", expires_in_seconds: 120 });
    await act(async () => { vi.advanceTimersByTime(5100); });
    const loginQrBtn = await waitFor(() => screen.getByRole("button", { name: "Show Login QR Code" }));
    fireEvent.click(loginQrBtn);
    await waitFor(() => expect(mockRuntime.backendStartOAuth).toHaveBeenCalledWith("qr"));
    await act(async () => { vi.advanceTimersByTime(5100); });
    await waitFor(() => expect(screen.getByTestId("qam-pending-client-id-banner")).toBeTruthy());
    fireEvent.click(screen.getByTestId("qam-pending-client-id-confirm"));
    fireEvent.click(screen.getByTestId("qam-pending-client-id-reject"));

    // Now auth completes while qrUrl is set -> clears qrUrl & pendingClientId
    mockRuntime.backendGetAuthStatus.mockResolvedValue({ authenticated: true, needs_reauth: false });
    await act(async () => { vi.advanceTimersByTime(3100); });

    // Degraded FSM offline -> onRefreshStatus, then error -> onStartEngine
    mockRuntime.backendGetStatus.mockResolvedValue(
      makeStatus({ seq: 100, boot_id: "b1", fsm_state: "offline", settings: { audio_backend: "", pinned_playlists: [] } }),
    );
    await act(async () => { vi.advanceTimersByTime(3100); });
    const retryBtn = screen.queryByRole("button", { name: /retry|refresh|start/i });
    if (retryBtn) fireEvent.click(retryBtn);

    mockRuntime.backendGetStatus.mockResolvedValue(
      makeStatus({ seq: 101, boot_id: "b1", fsm_state: "error", settings: { audio_backend: "librespot", pinned_playlists: [] } }),
    );
    await act(async () => { vi.advanceTimersByTime(3100); });
    const startRetry = screen.queryByRole("button", { name: /retry|start/i });
    if (startRetry) fireEvent.click(startRetry);

    delete (window as unknown as { SteamClient?: unknown }).SteamClient;
  });

  it("handles notifyActiveSteamUser switched: true with fallback display_name", async () => {
    (window as unknown as { SteamClient?: { User?: { CurrentUser?: { strSteamID?: string } } } }).SteamClient = {
      User: { CurrentUser: { strSteamID: "76561198000000002" } },
    };
    mockRpc.notifyActiveSteamUser.mockResolvedValueOnce({
      ok: true,
      switched: true,
      display_name: "Deck User",
    });
    mockRpc.getProfiles.mockResolvedValue({ ok: true, profiles: [], active_profile_id: null });
    render(<QuickAccessMenu />);
    await waitFor(() =>
      expect(mockToasterToast).toHaveBeenCalledWith(
        expect.objectContaining({ title: "Deckify" }),
      ),
    );
    delete (window as unknown as { SteamClient?: unknown }).SteamClient;
  });
});
