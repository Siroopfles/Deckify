import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type {
  ChordBindingsMap,
  OfflineDownloadItem,
  ResilienceStatusInfo,
  StatusResponse,
} from "../../contracts/types";

vi.mock("@decky/ui", async () => {
  const { createDeckyUiMock } = await import("../../test/deckyUiMock");
  return createDeckyUiMock();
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
  restoreBookmark: vi.fn(),
  dismissBookmark: vi.fn(),
  setSleepTimer: vi.fn(),
  setOfflineStoragePath: vi.fn(),
  setTravelMode: vi.fn(),
  toggleOfflineDownload: vi.fn(),
  removeAllOfflineDownloads: vi.fn(),
  getOfflineDownloadsList: vi.fn(),
  getCacheUsage: vi.fn(),
  getOfflineOutboxState: vi.fn(),
  getProfiles: vi.fn(),
  getSteamUsers: vi.fn(),
  switchProfile: vi.fn(),
  linkProfileToSteamUser: vi.fn(),
  renameProfile: vi.fn(),
  removeProfile: vi.fn(),
  startOAuth: vi.fn(),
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

import { ChordBindingsCard, buildFullBindingsMap } from "./ChordBindingsCard";
import {
  CrossfadeSettingRow,
  OfflineTravelSection,
  __resetPendingSleepShutdownPref,
  applyOfflineStoragePath,
  formatSleepRemaining,
  renderHeldBookmarkBanner,
  renderMetaSlider,
  renderOfflineDownloadsList,
  renderOfflineStorageCard,
  renderOfflineSyncQueueCard,
  renderOfflineTravelModeCard,
  renderPlaybackEngineCard,
  renderResilienceSettingsCard,
  renderSleepTimerSettingsCard,
} from "./settingsPlaybackCards";
import {
  AccountsCard,
  type SpotifyProfileSummary,
  type SteamUserSummary,
} from "./AccountsCard";
import { DEFAULT_CHORD_BINDINGS, GAMEPAD_BUTTON } from "../../core/chords";

const mockT = (key: string, params?: Record<string, unknown>) =>
  params ? `${key}:${JSON.stringify(params)}` : key;

function emitEvent(name: string, payload: unknown) {
  const listeners = mockEventListeners.get(name);
  if (!listeners) return;
  for (const cb of Array.from(listeners)) {
    cb(payload);
  }
}

function makeBaseStatus(overrides?: Record<string, unknown>): StatusResponse {
  return {
    authenticated: true,
    is_playing: false,
    repeat_state: "off",
    shuffle_state: false,
    audio_backend: "librespot",
    settings: {},
    ...overrides,
  } as unknown as StatusResponse;
}

describe("ChordBindingsCard", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    delete (window as unknown as Record<string, unknown>).GamepadNavTree;
    delete (window as unknown as Record<string, unknown>).FocusNavController;
  });

  it("handles buildFullBindingsMap, clear/reset/reset-all, and disabled state", () => {
    const built = buildFullBindingsMap(
      { ...DEFAULT_CHORD_BINDINGS, next: "invalid" as unknown as number[] },
      { play_pause: [GAMEPAD_BUTTON.REAR_LEFT_UPPER, GAMEPAD_BUTTON.REAR_RIGHT_UPPER] },
    );
    expect(built.play_pause).toEqual([GAMEPAD_BUTTON.REAR_LEFT_UPPER, GAMEPAD_BUTTON.REAR_RIGHT_UPPER]);
    expect(built.next).toEqual([]);

    const onToggleSilentBanner = vi.fn().mockRejectedValue(new Error("silent fail"));
    const onSaveBindings = vi.fn().mockResolvedValue(true);

    const bindings: ChordBindingsMap = {
      ...DEFAULT_CHORD_BINDINGS,
      play_pause: [GAMEPAD_BUTTON.SELECT, GAMEPAD_BUTTON.START], // soft conflict
      next: [GAMEPAD_BUTTON.REAR_RIGHT_UPPER],
    };

    const { rerender } = render(
      <ChordBindingsCard
        silentBannerEnabled={true}
        chordsEnabled={true}
        bindings={bindings}
        onToggleSilentBanner={onToggleSilentBanner}
        onSaveBindings={onSaveBindings}
      />,
    );

    expect(screen.getByTestId("chord-warning-play_pause")).toBeTruthy();

    fireEvent.click(screen.getByLabelText("Silent HUD Banner"));
    expect(onToggleSilentBanner).toHaveBeenCalledWith(false);

    // Clear chord on play_pause (first action with Clear enabled)
    const clearButtons = screen.getAllByText("Clear Chord");
    fireEvent.click(clearButtons[1]); // next
    expect(onSaveBindings).toHaveBeenCalledWith(expect.objectContaining({ next: [] }));

    // Reset single chord
    const resetButtons = screen.getAllByText("Reset Chord");
    fireEvent.click(resetButtons[1]);
    expect(onSaveBindings).toHaveBeenCalled();

    // Reset all chords confirm & cancel
    fireEvent.click(screen.getByText("Reset All Chords"));
    fireEvent.click(screen.getByText("Keep Chords"));
    expect(screen.getByText("Reset All Chords")).toBeTruthy();

    fireEvent.click(screen.getByText("Reset All Chords"));
    fireEvent.click(screen.getByText("Confirm Reset"));
    expect(onSaveBindings).toHaveBeenCalledWith(DEFAULT_CHORD_BINDINGS);

    // Disabled state
    rerender(
      <ChordBindingsCard
        silentBannerEnabled={false}
        chordsEnabled={false}
        bindings={bindings}
        onToggleSilentBanner={onToggleSilentBanner}
        onSaveBindings={onSaveBindings}
      />,
    );
    expect(screen.getByText("Enable in-game chords above to use these bindings.")).toBeTruthy();
  });

  it("records chords via gamepad input source with validation, cancel, and timeout", () => {
    let downCb: ((btn: number) => void) | null = null;
    let upCb: ((btn: number) => void) | null = null;
    const unsubDown = vi.fn();
    const unsubUp = vi.fn();

    (window as unknown as Record<string, unknown>).GamepadNavTree = {
      m_context: {
        m_controller: {
          m_rgGamepadInputSources: [
            {
              RegisterForGamepadButtonDown: (cb: (btn: number) => void) => {
                downCb = cb;
                return unsubDown;
              },
              RegisterForGamepadButtonUp: (cb: (btn: number) => void) => {
                upCb = cb;
                return { Unregister: unsubUp };
              },
            },
          ],
        },
      },
    };

    const onSaveBindings = vi.fn().mockResolvedValue(true);
    const { rerender, unmount } = render(
      <ChordBindingsCard
        silentBannerEnabled={true}
        chordsEnabled={true}
        bindings={{ ...DEFAULT_CHORD_BINDINGS }}
        onToggleSilentBanner={vi.fn()}
        onSaveBindings={onSaveBindings}
      />,
    );

    const getRecordBtns = () => screen.getAllByText("Record Chord");

    // 1. Successful capture (ignoring invalid id and duplicate down)
    fireEvent.click(getRecordBtns()[0]);
    expect(screen.getByText("Recording…")).toBeTruthy();
    act(() => {
      downCb?.(0);
      downCb?.(999);
      downCb?.(GAMEPAD_BUTTON.REAR_LEFT_UPPER);
      downCb?.(GAMEPAD_BUTTON.REAR_LEFT_UPPER);
      downCb?.(GAMEPAD_BUTTON.REAR_RIGHT_UPPER);
      upCb?.(GAMEPAD_BUTTON.REAR_LEFT_UPPER);
      upCb?.(GAMEPAD_BUTTON.REAR_RIGHT_UPPER);
    });
    expect(onSaveBindings).toHaveBeenCalledWith(
      expect.objectContaining({
        previous: [GAMEPAD_BUTTON.REAR_LEFT_UPPER, GAMEPAD_BUTTON.REAR_RIGHT_UPPER],
      }),
    );
    expect(unsubDown).toHaveBeenCalled();
    expect(unsubUp).toHaveBeenCalled();

    // 2. Cancel via button B (CANCEL) when empty
    fireEvent.click(getRecordBtns()[0]);
    act(() => {
      downCb?.(GAMEPAD_BUTTON.CANCEL);
    });
    expect(screen.queryByText("Recording…")).toBeNull();

    // 3. Cancel via Cancel Recording button
    fireEvent.click(getRecordBtns()[0]);
    fireEvent.click(screen.getByText("Cancel Recording"));
    expect(screen.queryByText("Recording…")).toBeNull();

    // 4. Over 4 buttons error
    fireEvent.click(getRecordBtns()[0]);
    act(() => {
      downCb?.(GAMEPAD_BUTTON.REAR_LEFT_UPPER);
      downCb?.(GAMEPAD_BUTTON.REAR_LEFT_LOWER);
      downCb?.(GAMEPAD_BUTTON.REAR_RIGHT_UPPER);
      downCb?.(GAMEPAD_BUTTON.REAR_RIGHT_LOWER);
      downCb?.(GAMEPAD_BUTTON.OK);
    });
    expect(screen.getByRole("alert").textContent).toContain("up to 4 buttons");

    // Auto-clear error after 5s
    act(() => {
      vi.advanceTimersByTime(5000);
    });
    expect(screen.queryByRole("alert")).toBeNull();

    // 5. Reserved chord validation error
    fireEvent.click(getRecordBtns()[0]);
    act(() => {
      downCb?.(GAMEPAD_BUTTON.STEAM_GUIDE);
      upCb?.(GAMEPAD_BUTTON.STEAM_GUIDE);
    });
    expect(screen.getByRole("alert").textContent).toContain("reserved by SteamOS");

    // 6. Timeout with no buttons detected
    fireEvent.click(getRecordBtns()[0]);
    act(() => {
      vi.advanceTimersByTime(5000);
    });
    expect(screen.getByRole("alert").textContent).toContain("No buttons detected");

    // 7. Disabling chords while recording stops recording
    fireEvent.click(getRecordBtns()[0]);
    rerender(
      <ChordBindingsCard
        silentBannerEnabled={true}
        chordsEnabled={false}
        bindings={{ ...DEFAULT_CHORD_BINDINGS }}
        onToggleSilentBanner={vi.fn()}
        onSaveBindings={onSaveBindings}
      />,
    );
    expect(screen.queryByText("Recording…")).toBeNull();

    unmount();
  });
});

describe("settingsPlaybackCards", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    __resetPendingSleepShutdownPref();
    mockRpc.setSetting.mockResolvedValue({ ok: true });
    mockRpc.setSleepTimer.mockResolvedValue({ ok: true });
    mockRpc.restoreBookmark.mockResolvedValue({ ok: true });
    mockRpc.dismissBookmark.mockResolvedValue({ ok: true });
    mockRpc.setOfflineStoragePath.mockResolvedValue({ ok: true, path: "/new/path" });
    mockRpc.setTravelMode.mockResolvedValue({ ok: true });
    mockRpc.toggleOfflineDownload.mockResolvedValue({ ok: true });
    mockRpc.removeAllOfflineDownloads.mockResolvedValue({ ok: true });
    mockRpc.getOfflineDownloadsList.mockResolvedValue({
      ok: true,
      items: [
        { uri: "spotify:playlist:1", name: "Roadtrip", type: "playlist", offline_state: "downloading", offline_progress: 40, size_bytes: 1024 * 1024 * 50 },
      ],
      disk: { free_gb: 25.5 },
    });
    mockRpc.getCacheUsage.mockResolvedValue({ ok: true, used_mb: 10, quota_mb: 500 });
    mockRpc.getOfflineOutboxState.mockResolvedValue({
      pending_count: 1,
      failed_count: 1,
      pending: [{ id: 1, mutation_type: "like", target_uri: "spotify:track:1", created_at: 1 }],
      failed: [{ id: 2, mutation_type: "unlike", target_uri: "spotify:track:2", http_status: 500 }],
    });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("debounces CrossfadeSettingRow for spotify_client and disables for librespot", async () => {
    vi.useFakeTimers();
    const showToast = vi.fn();
    const refreshStatus = vi.fn();

    const { rerender, unmount } = render(
      <CrossfadeSettingRow initialValue={2} audioBackend="librespot" showToast={showToast} refreshStatus={refreshStatus} />,
    );
    const slider = screen.getByLabelText("Crossfade") as HTMLInputElement;
    expect(slider.disabled).toBe(true);
    fireEvent.change(slider, { target: { value: "5" } });
    vi.advanceTimersByTime(400);
    expect(mockRpc.setSetting).not.toHaveBeenCalled();

    rerender(
      <CrossfadeSettingRow initialValue={2} audioBackend="spotify_client" showToast={showToast} refreshStatus={refreshStatus} />,
    );

    mockRpc.setSetting
      .mockResolvedValueOnce({ ok: true })
      .mockResolvedValueOnce({ ok: false })
      .mockRejectedValueOnce(new Error("fail"));

    fireEvent.change(slider, { target: { value: "4" } });
    fireEvent.change(slider, { target: { value: "6" } });
    await act(async () => {
      vi.advanceTimersByTime(300);
    });
    expect(mockRpc.setSetting).toHaveBeenCalledWith("crossfade_seconds", 6);
    expect(refreshStatus).toHaveBeenCalledTimes(1);

    fireEvent.change(slider, { target: { value: "8" } });
    await act(async () => {
      vi.advanceTimersByTime(300);
    });
    expect(showToast).toHaveBeenCalledWith("Failed to save Crossfade setting — please try again.");

    fireEvent.change(slider, { target: { value: "9" } });
    await act(async () => {
      vi.advanceTimersByTime(300);
    });
    expect(mockRpc.setSetting).toHaveBeenCalledTimes(3);

    // Unmount with pending timer
    fireEvent.change(slider, { target: { value: "10" } });
    unmount();
  });

  it("renders playback engine, resilience/bookmark, sleep timer, and meta slider cards", async () => {
    const showToast = vi.fn();
    const refreshStatus = vi.fn();
    const checkOfficialClient = vi.fn();
    const updateSetting = vi.fn().mockResolvedValue(undefined);
    const setLiveResilienceStatus = vi.fn();

    expect(formatSleepRemaining({ fading: true } as unknown as StatusResponse["sleep_timer"])).toBe("Fading out...");
    expect(formatSleepRemaining({ fading: false, remaining_seconds: 121 } as unknown as StatusResponse["sleep_timer"])).toBe("Remaining: 3 min");

    mockRpc.restoreBookmark
      .mockResolvedValueOnce({ ok: true })
      .mockResolvedValueOnce({ ok: false, error: "expired" });

    const { rerender } = render(
      <div>
        {renderPlaybackEngineCard({
          t: mockT as never,
          audioBackend: "spotify_client",
          audioQuality: "320",
          officialClientStatus: { running: true, logged_in: true },
          checkOfficialClient,
          showToast,
          refreshStatus,
        })}
        {renderResilienceSettingsCard({
          t: mockT as never,
          status: makeBaseStatus(),
          localSettings: { resilience_bookmark_never_expires: false },
          resilienceStatus: {
            onevent_healthy: true,
            polling_mode: "onevent",
            held_reason: "remote_active",
            held_bookmark: { track_uri: "spotify:track:1", track_name: "Song A", artist: "Artist B" },
          } as unknown as ResilienceStatusInfo,
          setLiveResilienceStatus,
          updateSetting,
          showToast,
          refreshStatus,
        })}
        {renderHeldBookmarkBanner({
          bookmark: { track_uri: "spotify:track:2" } as unknown as NonNullable<ResilienceStatusInfo["held_bookmark"]>,
          reasonLabel: "Bookmark expired",
          onResume: vi.fn(),
          onDismiss: vi.fn(),
        })}
        {renderSleepTimerSettingsCard({
          status: makeBaseStatus({
            sleep_timer: { active: false, shutdown_on_finish: false, remaining_seconds: 0, end_of_track: false },
          }),
          localSettings: { sleep_timer_fade_enabled: true },
          updateSetting,
          showToast,
          refreshStatus,
        })}
        {renderMetaSlider({
          label: "Tenths Slider",
          metaKey: "missing.key",
          fallback: [0, 5, 0.1, 1.0],
          localSettings: {},
          remoteSettings: {},
          settingKey: "tenths_val",
          tenths: true,
          updateSetting,
        })}
      </div>,
    );

    expect(screen.getByText("Connected & Logged In via Spotify Connect")).toBeTruthy();
    fireEvent.click(screen.getByText("Librespot (Built-in)"));
    fireEvent.click(screen.getByText("Official Spotify Client"));
    fireEvent.click(screen.getByText("Check Status"));
    fireEvent.click(screen.getByText("FLAC Lossless"));
    await waitFor(() => {
      expect(checkOfficialClient).toHaveBeenCalledTimes(2);
    });

    // Resilience bookmark resume/dismiss
    fireEvent.click(screen.getAllByText("Resume Bookmark")[0]);
    await waitFor(() => {
      expect(showToast).toHaveBeenCalledWith("Bookmark restored");
    });
    fireEvent.click(screen.getAllByText("Resume Bookmark")[0]);
    await waitFor(() => {
      expect(showToast).toHaveBeenCalledWith("expired");
    });
    fireEvent.click(screen.getAllByText("Dismiss")[0]);
    await waitFor(() => {
      expect(showToast).toHaveBeenCalledWith("Bookmark dismissed");
    });

    // Sleep timer with no active timer: toggle shutdown pref, re-render to read updated module pref, then set 15m
    fireEvent.click(screen.getByText("Power off Steam Deck when timer finishes"));
    rerender(
      <div>
        {renderSleepTimerSettingsCard({
          status: makeBaseStatus({
            sleep_timer: { active: false, shutdown_on_finish: false, remaining_seconds: 0, end_of_track: false },
          }),
          localSettings: { sleep_timer_fade_enabled: true },
          updateSetting,
          showToast,
          refreshStatus,
        })}
        {renderMetaSlider({
          label: "Tenths Slider",
          metaKey: "missing.key",
          fallback: [0, 5, 0.1, 1.0],
          localSettings: {},
          remoteSettings: {},
          settingKey: "tenths_val",
          tenths: true,
          updateSetting,
        })}
      </div>,
    );
    fireEvent.click(screen.getByText("15m"));
    await waitFor(() => {
      expect(mockRpc.setSleepTimer).toHaveBeenCalledWith(15, true, false);
    });
    fireEvent.click(screen.getByText("End of Track"));
    fireEvent.click(screen.getByText("Off"));

    fireEvent.change(screen.getByLabelText("Tenths Slider"), { target: { value: "2.34" } });
    expect(updateSetting).toHaveBeenCalledWith("tenths_val", 2.3);
  });

  it("renders offline travel mode, downloads list, sync queue, storage path, and OfflineTravelSection", async () => {
    const showToast = vi.fn();
    const refreshStatus = vi.fn();
    const onUpdateSetting = vi.fn().mockResolvedValue(undefined);
    const onReloadOfflineDownloads = vi.fn();
    const loadDownloads = vi.fn().mockResolvedValue(undefined);
    const setIsApplyingPath = vi.fn();

    // applyOfflineStoragePath branches
    await applyOfflineStoragePath({ pathInput: "   ", setIsApplyingPath, showToast, loadDownloads, refreshStatus });
    expect(showToast).toHaveBeenCalledWith("Please enter a valid storage path");

    mockRpc.setOfflineStoragePath
      .mockResolvedValueOnce({ ok: true, path: "/sd/deckify" })
      .mockResolvedValueOnce({ ok: false, error: "readonly" })
      .mockRejectedValueOnce(new Error("io"));
    await applyOfflineStoragePath({ pathInput: "/sd/deckify", setIsApplyingPath, showToast, loadDownloads, onReloadOfflineDownloads, refreshStatus });
    await applyOfflineStoragePath({ pathInput: "/sd/deckify", setIsApplyingPath, showToast, loadDownloads, refreshStatus });
    await applyOfflineStoragePath({ pathInput: "/sd/deckify", setIsApplyingPath, showToast, loadDownloads, refreshStatus });
    expect(onReloadOfflineDownloads).toHaveBeenCalledTimes(1);

    const sampleItems: OfflineDownloadItem[] = [];
    render(
      <div>
        {renderOfflineTravelModeCard({
          travelModeEnabled: false,
          travelModeAutoEnabled: true,
          travelModeShowWhenOnline: false,
          onToggleTravel: vi.fn(),
          onToggleAutoTravel: vi.fn(),
          onToggleShowOnline: vi.fn(),
          t: mockT as never,
        })}
        {renderOfflineDownloadsList({ items: sampleItems, onRemoveSingle: vi.fn() })}
        {renderOfflineSyncQueueCard({
          t: mockT as never,
          outboxState: { pendingCount: 0, failedCount: 0, pending: [], failed: [] },
          isSyncingOutbox: false,
          onDismissFailed: vi.fn(),
          onClear: vi.fn(),
          onSyncNow: vi.fn(),
        })}
        {renderOfflineStorageCard({
          t: mockT as never,
          items: sampleItems,
          freeGb: null,
          offlineMinFreeGb: 2,
          offlineStoragePath: "/home/deck/.deckify",
          cacheQuotaMb: 500,
          cacheUsage: { usedMb: 10, quotaMb: 500 },
          isClearingCache: false,
          pathInput: "/home/deck/.deckify",
          isApplyingPath: false,
          onChangePathInput: vi.fn(),
          onApplyPath: vi.fn(),
          onClearCache: vi.fn(),
          onUpdateSetting,
          onChangeQuotaLocal: vi.fn(),
          onRemoveSingle: vi.fn(),
          onOpenBulkDelete: vi.fn(),
        })}
      </div>,
    );
    expect(screen.getAllByText("No offline downloads yet").length).toBeGreaterThanOrEqual(2);
    expect(screen.getByTestId("offline-sync-queue-empty")).toBeTruthy();

    // Full OfflineTravelSection
    render(
      <OfflineTravelSection
        travelModeEnabled={false}
        travelModeAutoEnabled={false}
        offlineMinFreeGb={2}
        offlineStoragePath="/home/deck/.deckify"
        onUpdateSetting={onUpdateSetting}
        onReloadOfflineDownloads={onReloadOfflineDownloads}
        showToast={showToast}
        refreshStatus={refreshStatus}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText("Roadtrip")).toBeTruthy();
    });

    fireEvent.click(screen.getByTestId("remove-offline-item-spotify:playlist:1"));
    await waitFor(() => {
      expect(mockRpc.toggleOfflineDownload).toHaveBeenCalledWith("spotify:playlist:1", false);
    });

    const allRemoveAllBtns = screen.getAllByTestId("remove-all-offline-btn");
    fireEvent.click(allRemoveAllBtns[allRemoveAllBtns.length - 1]);
    fireEvent.click(screen.getByTestId("confirm-bulk-delete-btn"));
    await waitFor(() => {
      expect(mockRpc.removeAllOfflineDownloads).toHaveBeenCalledTimes(1);
    });
  });
});

describe("AccountsCard", () => {
  const profiles: SpotifyProfileSummary[] = [
    {
      profile_id: "p1",
      spotify_user_id: "user1",
      display_name: "Alice",
      nickname: "Alice Deck",
      avatar_url: "https://img/a.png",
      linked_steam_id64: "76561198000000001",
      linked_steam_name: "AliceSteam",
    },
    {
      profile_id: "p2",
      spotify_user_id: "user2",
      display_name: "Bob",
      nickname: null,
      avatar_url: null,
      linked_steam_id64: null,
    },
  ];
  const steamUsers: SteamUserSummary[] = [
    { steam_id64: "76561198000000001", account_name: "alice_acc", persona_name: "AliceSteam" },
    { steam_id64: "76561198000000002", account_name: "bob_acc", persona_name: "bob_acc" },
  ];

  beforeEach(() => {
    vi.clearAllMocks();
    mockEventListeners.clear();
    mockRpc.getProfiles.mockResolvedValue({
      ok: true,
      profiles,
      active_profile_id: "p1",
      max_profiles: 5,
    });
    mockRpc.getSteamUsers.mockResolvedValue({ ok: true, users: steamUsers });
    mockRpc.switchProfile.mockResolvedValue({ ok: true });
    mockRpc.linkProfileToSteamUser.mockResolvedValue({ ok: true, unlinked_profile_id: "p1" });
    mockRpc.renameProfile.mockResolvedValue({ ok: true });
    mockRpc.removeProfile.mockResolvedValue({ ok: true });
    mockRpc.startOAuth.mockResolvedValue({ ok: true, landing_url: "https://deckify.local/oauth" });
  });

  it("renders profiles, switches, links Steam user, edits nickname, removes account, and handles QR OAuth", async () => {
    const showToast = vi.fn();

    render(<AccountsCard showToast={showToast} />);

    await waitFor(() => {
      expect(screen.getByTestId("account-row-p1")).toBeTruthy();
    });
    expect(screen.getByTestId("account-active-badge")).toBeTruthy();
    expect(screen.getByTestId("accounts-count-pill").textContent).toContain("2");

    // Switch profile (success + fail)
    mockRpc.switchProfile
      .mockResolvedValueOnce({ ok: true })
      .mockResolvedValueOnce({ ok: false });
    fireEvent.click(screen.getByTestId("account-switch-btn-p2"));
    await waitFor(() => {
      expect(showToast).toHaveBeenCalledWith(expect.stringContaining("Bob"));
    });

    // Link Steam user (moves from p1 to p2)
    const picker = screen.getAllByLabelText("Linked Steam User", { selector: "select" })[0];
    fireEvent.change(picker, { target: { value: "76561198000000002" } });
    await waitFor(() => {
      expect(mockRpc.linkProfileToSteamUser).toHaveBeenCalledWith("p1", "76561198000000002");
    });

    // Edit nickname: start -> type -> save
    fireEvent.click(screen.getByTestId("account-nickname-btn-p1"));
    const nickInput = screen.getByTestId("account-nickname-input-p1");
    fireEvent.change(nickInput, { target: { value: "Alice Pro" } });
    fireEvent.click(screen.getByTestId("account-nickname-save-btn"));
    await waitFor(() => {
      expect(mockRpc.renameProfile).toHaveBeenCalledWith("p1", "Alice Pro");
    });

    // Add account triggers QR OAuth modal
    fireEvent.click(screen.getByTestId("accounts-add-btn"));
    await waitFor(() => {
      expect(screen.getByTestId("accounts-oauth-qr-modal")).toBeTruthy();
    });
    expect(screen.getByTestId("accounts-oauth-qr-url").textContent).toBe("https://deckify.local/oauth");

    // Close QR modal via vgp_oncancel
    const qrModal = screen.getByTestId("accounts-oauth-qr-modal");
    act(() => {
      qrModal.dispatchEvent(new Event("vgp_oncancel", { bubbles: true, cancelable: true }));
    });
    expect(screen.queryByTestId("accounts-oauth-qr-modal")).toBeNull();

    // Remove account modal: open -> cancel -> open -> confirm
    fireEvent.click(screen.getByTestId("account-remove-btn-p2"));
    expect(screen.getByTestId("accounts-remove-confirm-modal")).toBeTruthy();
    fireEvent.click(screen.getByTestId("accounts-remove-cancel-btn"));
    expect(screen.queryByTestId("accounts-remove-confirm-modal")).toBeNull();

    fireEvent.click(screen.getByTestId("account-remove-btn-p2"));
    fireEvent.click(screen.getByTestId("accounts-remove-confirm-btn"));
    await waitFor(() => {
      expect(mockRpc.removeProfile).toHaveBeenCalledWith("p2");
    });

    // profiles_changed event updates list & closes modal
    act(() => {
      emitEvent("profiles_changed", { profiles: [profiles[0]], active_profile_id: "p1" });
    });
    expect(screen.queryByTestId("account-row-p2")).toBeNull();
  });

  it("handles max limit, callbacks, and RPC error branches", async () => {
    const showToast = vi.fn();
    const onStartAddAccount = vi.fn();
    const onReauthAccount = vi.fn();

    mockRpc.getProfiles.mockResolvedValueOnce({
      ok: true,
      profiles,
      active_profile_id: "p1",
      max_profiles: 2,
    });
    mockRpc.getSteamUsers.mockRejectedValueOnce(new Error("no steam"));
    mockRpc.removeProfile.mockRejectedValueOnce(new Error("cannot delete"));

    render(
      <AccountsCard
        showToast={showToast}
        onStartAddAccount={onStartAddAccount}
        onReauthAccount={onReauthAccount}
      />,
    );

    await waitFor(() => {
      expect(screen.getByTestId("accounts-limit-hint")).toBeTruthy();
    });
    expect((screen.getByTestId("accounts-add-btn") as HTMLButtonElement).disabled).toBe(true);

    fireEvent.click(screen.getByTestId("account-reauth-btn-p1"));
    expect(onReauthAccount).toHaveBeenCalledWith(profiles[0]);

    fireEvent.click(screen.getByTestId("account-remove-btn-p2"));
    fireEvent.click(screen.getByTestId("accounts-remove-confirm-btn"));
    await waitFor(() => {
      expect(showToast).toHaveBeenCalledWith("cannot delete");
    });
  });
});
