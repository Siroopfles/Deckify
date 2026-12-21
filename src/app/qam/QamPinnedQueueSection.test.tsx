import { act, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@decky/api", () => ({
  toaster: { toast: vi.fn() },
}));

vi.mock("@decky/ui", async () => {
  const { createDeckyUiMock } = await import("../../test/deckyUiMock");
  return {
    ...createDeckyUiMock(),
    Router: { MainRunningApp: null },
  };
});

vi.mock("../../core/pluginRuntime", () => ({
  runtimeState: { cachedContextUri: null },
  backendBindCurrentMusicToGame: vi.fn(),
  backendClearOfflineOutbox: vi.fn(),
  backendConfirmPendingClientId: vi.fn(),
  backendControlPlayback: vi.fn(),
  backendGetDevices: vi.fn(),
  backendQuickPlayPinned: vi.fn(),
  backendRejectPendingClientId: vi.fn(),
  backendReplayOfflineMutations: vi.fn(),
  backendRestoreBookmark: vi.fn(),
  backendSetPlaybackSpeed: vi.fn(),
  backendSetSetting: vi.fn(),
  backendSetTravelMode: vi.fn(),
  backendStart: vi.fn(),
  backendStartOAuth: vi.fn(),
  backendStop: vi.fn(),
  backendTransferPlayback: vi.fn(),
}));

import { toaster } from "@decky/api";
import { Router } from "@decky/ui";
import {
  backendBindCurrentMusicToGame,
  backendClearOfflineOutbox,
  backendConfirmPendingClientId,
  backendControlPlayback,
  backendGetDevices,
  backendQuickPlayPinned,
  backendRejectPendingClientId,
  backendReplayOfflineMutations,
  backendRestoreBookmark,
  backendSetPlaybackSpeed,
  backendSetSetting,
  backendSetTravelMode,
  backendStart,
  backendStartOAuth,
  backendStop,
  backendTransferPlayback,
} from "../../core/pluginRuntime";
import {
  gamepadFocusProps,
  QamOfflineOutboxCard,
  QamPinnedStrip,
  useQamEngineActions,
  useQamOutboxAndSettingsActions,
} from "./QamPinnedQueueSection";

function makeQamState(overrides: Record<string, unknown> = {}) {
  return {
    ecoStatus: null,
    setEcoStatus: vi.fn(),
    toggling: false,
    setToggling: vi.fn(),
    error: null,
    setError: vi.fn(),
    switchingToDeck: false,
    setSwitchingToDeck: vi.fn(),
    devices: [],
    setDevices: vi.fn(),
    localDeviceName: "Deckify",
    setLocalDeviceName: vi.fn(),
    activeDeviceId: null,
    setActiveDeviceId: vi.fn(),
    settings: { device_name: "Deckify", tv_mini_hud_mode: "auto" },
    setSettings: vi.fn(),
    outboxBusy: false,
    setOutboxBusy: vi.fn(),
    pendingClientIdConfirmedRef: { current: false },
    setPendingClientId: vi.fn(),
    setQrUrl: vi.fn(),
    setOptimisticContextUri: vi.fn(),
    setContextUri: vi.fn(),
    setResilienceStatus: vi.fn(),
    activeGameAppId: 1234,
    playbackSpeed: 1.0,
    setPlaybackSpeed: vi.fn(),
    setTravelModeEnabled: vi.fn(),
    ...overrides,
  } as any;
}

describe("QamPinnedQueueSection", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("gamepadFocusProps updates focus state and returns style", () => {
    const setFocusedKey = vi.fn();
    const props = gamepadFocusProps("sync", "sync", setFocusedKey, { fontSize: 12 });
    expect(props.style.fontSize).toBe(12);
    props.onGamepadFocus();
    expect(setFocusedKey).toHaveBeenCalledWith("sync");
    props.onGamepadBlur();
    const updater = setFocusedKey.mock.calls[1][0];
    expect(updater("sync")).toBeNull();
    expect(updater("other")).toBe("other");
  });

  it("QamOfflineOutboxCard hides when counts are 0 and renders pending/failed states", () => {
    const onSync = vi.fn();
    const onClear = vi.fn();
    const { rerender, container } = render(
      <QamOfflineOutboxCard pendingCount={0} failedCount={0} busy={false} onSync={onSync} onClear={onClear} />,
    );
    expect(container.innerHTML).toBe("");

    rerender(
      <QamOfflineOutboxCard pendingCount={3} failedCount={0} busy={false} onSync={onSync} onClear={onClear} />,
    );
    expect(screen.getByTestId("qam-offline-outbox")).toBeTruthy();
    fireEvent.click(screen.getByTestId("qam-outbox-sync-btn"));
    fireEvent.click(screen.getByTestId("qam-outbox-clear-btn"));
    expect(onSync).toHaveBeenCalledTimes(1);
    expect(onClear).toHaveBeenCalledTimes(1);

    rerender(
      <QamOfflineOutboxCard pendingCount={0} failedCount={2} busy={true} onSync={onSync} onClear={onClear} />,
    );
    expect(screen.getByTestId("qam-offline-outbox")).toBeTruthy();
  });

  it("QamPinnedStrip hides when empty and triggers quick play for all pill types", () => {
    const onQuickPlay = vi.fn();
    const { rerender, container } = render(
      <QamPinnedStrip pinnedPlaylists={[]} activeContextUri={null} onQuickPlayPinned={onQuickPlay} />,
    );
    expect(container.innerHTML).toBe("");

    const pills = [
      { uri: "spotify:collection", name: "Liked", type: "liked_songs" as const },
      { uri: "spotify:album:1", name: "Album", type: "album" as const },
      { uri: "spotify:playlist:1", name: "Playlist", type: "playlist" as const },
    ];
    rerender(
      <QamPinnedStrip pinnedPlaylists={pills} activeContextUri="spotify:album:1" onQuickPlayPinned={onQuickPlay} />,
    );
    fireEvent.click(screen.getByText("Liked"));
    expect(onQuickPlay).toHaveBeenCalledWith(pills[0]);

    // Rapid double click within 80ms is debounced
    fireEvent.click(screen.getByText("Liked"));
    expect(onQuickPlay).toHaveBeenCalledTimes(1);
  });

  it("useQamEngineActions handles wake, toggle engine, switch to deck, and transfer", async () => {
    const s = makeQamState();
    const refreshStatus = vi.fn().mockResolvedValue(undefined);
    const refreshDevices = vi.fn().mockResolvedValue(undefined);
    const showActionError = vi.fn();

    const { result } = renderHook(() =>
      useQamEngineActions(s, refreshStatus, refreshDevices, showActionError),
    );

    vi.mocked(backendControlPlayback).mockResolvedValueOnce({ ok: true } as any);
    await act(async () => {
      await result.current.handleWakeAndPlay();
    });
    expect(refreshStatus).toHaveBeenCalledTimes(1);

    vi.mocked(backendControlPlayback).mockResolvedValueOnce({ ok: false } as any);
    await act(async () => {
      await result.current.handleWakeAndPlay();
    });
    expect(toaster.toast).toHaveBeenCalled();

    vi.mocked(backendControlPlayback).mockRejectedValueOnce(new Error("fail"));
    await act(async () => {
      await result.current.handleWakeAndPlay();
    });

    // Engine start/stop success & failure
    vi.mocked(backendStart).mockResolvedValueOnce({ ok: true } as any);
    await act(async () => {
      await result.current.handleToggleEngine(true);
    });
    vi.mocked(backendStart).mockResolvedValueOnce({ ok: false, error: "no start" } as any);
    await act(async () => {
      await result.current.handleToggleEngine(true);
    });
    expect(s.setError).toHaveBeenCalledWith("no start");

    vi.mocked(backendStop).mockResolvedValueOnce({ ok: true } as any);
    await act(async () => {
      await result.current.handleToggleEngine(false);
    });
    vi.mocked(backendStop).mockResolvedValueOnce({ ok: false, error: "no stop" } as any);
    await act(async () => {
      await result.current.handleToggleEngine(false);
    });
    expect(s.setError).toHaveBeenCalledWith("no stop");

    // Switch to deck when no devices returned
    vi.mocked(backendGetDevices).mockResolvedValueOnce({ ok: true, devices: [] } as any);
    await act(async () => {
      await result.current.handleSwitchToDeck();
    });
    expect(showActionError).toHaveBeenCalledWith("Local Deck device is not available");

    // Switch to deck success
    vi.mocked(backendGetDevices).mockResolvedValueOnce({
      ok: true,
      local_device_name: "Steam Deck",
      devices: [{ id: "deck-1", name: "Steam Deck", is_active: false }],
    } as any);
    vi.mocked(backendTransferPlayback).mockResolvedValueOnce({ ok: true } as any);
    await act(async () => {
      await result.current.handleSwitchToDeck();
    });
    expect(s.setActiveDeviceId).toHaveBeenCalledWith("deck-1");

    // Transfer device
    vi.mocked(backendTransferPlayback).mockResolvedValueOnce({ ok: true } as any);
    await act(async () => {
      await result.current.handleTransfer({ data: "dev-2", label: "TV" });
    });
    expect(s.setActiveDeviceId).toHaveBeenCalledWith("dev-2");
    expect(refreshDevices).toHaveBeenCalled();
  });

  it("useQamOutboxAndSettingsActions covers outbox, bookmark, bind, pinned, speed, oauth, travel, tv, pocket", async () => {
    const s = makeQamState();
    const refreshStatus = vi.fn().mockResolvedValue(undefined);
    const refreshOutboxState = vi.fn().mockResolvedValue(undefined);

    const { result } = renderHook(() =>
      useQamOutboxAndSettingsActions(s, refreshStatus, refreshOutboxState),
    );

    // Sync & clear outbox
    vi.mocked(backendReplayOfflineMutations).mockResolvedValueOnce({ ok: true, replayed: 2 } as any);
    await act(async () => {
      await result.current.handleSyncOutboxNow();
    });
    vi.mocked(backendReplayOfflineMutations).mockResolvedValueOnce({ ok: false, error: "err" } as any);
    await act(async () => {
      await result.current.handleSyncOutboxNow();
    });
    vi.mocked(backendClearOfflineOutbox).mockResolvedValueOnce({ ok: true } as any);
    await act(async () => {
      await result.current.handleClearOutbox();
    });

    // Restore bookmark
    vi.mocked(backendRestoreBookmark).mockResolvedValueOnce({ ok: true } as any);
    await act(async () => {
      await result.current.handleRestoreBookmark();
    });
    vi.mocked(backendRestoreBookmark).mockResolvedValueOnce({ ok: false, error: "no bm" } as any);
    await act(async () => {
      await result.current.handleRestoreBookmark();
    });

    // Quick bind to game
    (Router as any).MainRunningApp = { appid: 1234, display_name: "Hades" };
    vi.mocked(backendBindCurrentMusicToGame).mockResolvedValueOnce({ ok: true } as any);
    await act(async () => {
      await result.current.handleQuickBind();
    });
    expect(backendBindCurrentMusicToGame).toHaveBeenCalledWith(1234, "Hades");

    // Quick play pinned success & fail
    vi.mocked(backendQuickPlayPinned).mockResolvedValueOnce({ ok: true } as any);
    await act(async () => {
      await result.current.handleQuickPlayPinned({ uri: "spotify:playlist:1", name: "P", type: "playlist" });
    });
    vi.mocked(backendQuickPlayPinned).mockResolvedValueOnce({ ok: false, error: "nope" } as any);
    await act(async () => {
      await result.current.handleQuickPlayPinned({ uri: "spotify:playlist:2", name: "P2", type: "playlist" });
    });

    // Cycle speed
    vi.mocked(backendSetPlaybackSpeed).mockResolvedValueOnce({ ok: true, speed: 1.25 } as any);
    await act(async () => {
      await result.current.handleCycleSpeed();
    });
    vi.mocked(backendSetPlaybackSpeed).mockResolvedValueOnce({ ok: false, unsupported_backend: true } as any);
    await act(async () => {
      await result.current.handleCycleSpeed();
    });
    vi.mocked(backendSetPlaybackSpeed).mockResolvedValueOnce({ ok: false, error: "bad speed" } as any);
    await act(async () => {
      await result.current.handleCycleSpeed();
    });

    // OAuth QR start (safe & unsafe)
    vi.mocked(backendStartOAuth).mockResolvedValueOnce({ ok: true, landing_url: "https://example.com/auth" } as any);
    await act(async () => {
      await result.current.handleStartLogin();
    });
    expect(s.setQrUrl).toHaveBeenCalledWith("https://example.com/auth");

    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.mocked(backendStartOAuth).mockResolvedValueOnce({ ok: true, landing_url: "javascript:alert(1)" } as any);
    await act(async () => {
      await result.current.handleStartLogin();
    });
    warnSpy.mockRestore();

    // Confirm / reject pending client id
    vi.mocked(backendConfirmPendingClientId).mockResolvedValueOnce({ ok: true } as any);
    await act(async () => {
      await result.current.handleConfirmPendingClientId();
    });
    vi.mocked(backendConfirmPendingClientId).mockResolvedValueOnce({ ok: false } as any);
    await act(async () => {
      await result.current.handleConfirmPendingClientId();
    });
    vi.mocked(backendRejectPendingClientId).mockResolvedValueOnce({ ok: true } as any);
    await act(async () => {
      await result.current.handleRejectPendingClientId();
    });

    // Travel mode, TV override, TV mini HUD, pocket mode
    vi.mocked(backendSetTravelMode).mockResolvedValueOnce({ ok: false } as any);
    await act(async () => {
      await result.current.handleTravelModeChange(true);
    });
    vi.mocked(backendSetSetting).mockResolvedValue({ ok: true } as any);
    await act(async () => {
      await result.current.handleSelectTvOverride("tv");
      await result.current.handleToggleTvMiniHud();
    });
    expect(backendSetSetting).toHaveBeenCalledWith("overlay.tv_layout_override", "tv");
    expect(backendSetSetting).toHaveBeenCalledWith("tv_mini_hud_mode", "on");

    const evtSpy = vi.fn();
    window.addEventListener("deckify:pocket_mode_toggle", evtSpy);
    result.current.handleEnterPocketMode();
    expect(evtSpy).toHaveBeenCalledTimes(1);
    window.removeEventListener("deckify:pocket_mode_toggle", evtSpy);
  });
});
