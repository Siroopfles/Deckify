import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import type {
  AudioSinkInfo,
  EcoStatusInfo,
  FeatureStatus,
  MprisStatusInfo,
  StatusResponse,
} from "../../contracts/types";

vi.mock("@decky/ui", async () => {
  const { createDeckyUiMock } = await import("../../test/deckyUiMock");
  return createDeckyUiMock();
});

vi.mock("@decky/api", () => ({
  toaster: { toast: vi.fn() },
  callable: () => async () => ({}),
  addEventListener: vi.fn(() => () => undefined),
  removeEventListener: vi.fn(),
}));

const mockRpc = vi.hoisted(() => ({
  setSetting: vi.fn(),
  clearLyricsCache: vi.fn(),
  resetListeningStats: vi.fn(),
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

import {
  EcoModeCard,
  TvSettingsCard,
  getDockBadgeInfo,
  getEcoBadgeInfo,
  getMprisBadgeInfo,
  renderAccentThemeCard,
  renderControllerNavCard,
  renderDockAudioCard,
  renderDockTargetSinkList,
  renderEcoModeCard,
  renderModulesAdvancedCard,
  renderMprisSettingsCard,
  renderNotificationsChordsCard,
  renderOverlayHudSettingsCard,
  renderStatsSettingsCard,
  renderSteamMenuPositionCard,
  renderTvPillGroup,
  useChordBindingsSave,
} from "./settingsIntegrationCards";
import { DEFAULT_CHORD_BINDINGS, GAMEPAD_BUTTON } from "../../core/chords";

const mockT = (key: string, params?: Record<string, unknown>) =>
  params ? `${key}:${JSON.stringify(params)}` : key;

function makeBaseStatus(overrides?: Record<string, unknown>): StatusResponse {
  return {
    authenticated: true,
    is_playing: false,
    repeat_state: "off",
    shuffle_state: false,
    audio_backend: "librespot",
    settings: {
      mpris_enabled: true,
      mpris_auto_proxy: true,
      dock_auto_switch_enabled: false,
      dock_target_sink: "auto",
      overlay_enabled: false,
      overlay_position: "top-right",
      overlay_autohide: false,
      overlay_autohide_duration_s: 6,
      overlay_show_progress: false,
      toast_enabled: true,
      toast_sound_enabled: false,
      gamepad_chords_enabled: true,
    },
    ...overrides,
  } as unknown as StatusResponse;
}

describe("settingsIntegrationCards", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    mockRpc.setSetting.mockResolvedValue({ ok: true });
    mockRpc.clearLyricsCache.mockResolvedValue({ ok: true });
    mockRpc.resetListeningStats.mockResolvedValue({ ok: true });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("renders TvSettingsCard and renderTvPillGroup across connected/disconnected states", () => {
    const onUpdateSetting = vi.fn();
    const { rerender } = render(
      <TvSettingsCard
        autoActivateMode="off"
        visualizerEnabled={true}
        visualizerStyle="left_bars"
        burnInGuardEnabled={false}
        tvConnected={false}
        onUpdateSetting={onUpdateSetting}
      />,
    );

    expect(screen.getByText("Handheld / Internal")).toBeTruthy();
    fireEvent.click(screen.getByTestId("tv-auto-hotplug-btn"));
    expect(onUpdateSetting).toHaveBeenCalledWith("tv_auto_activate_mode", "live_hotplug");

    fireEvent.click(screen.getByTestId("tv-style-mirrored-bars-btn"));
    expect(onUpdateSetting).toHaveBeenCalledWith("tv_visualizer_style", "mirrored_bars");

    const switches = screen.getAllByRole("switch");
    fireEvent.click(switches[0]);
    expect(onUpdateSetting).toHaveBeenCalledWith("tv_visualizer_enabled", false);
    fireEvent.click(switches[1]);
    expect(onUpdateSetting).toHaveBeenCalledWith("tv_burnin_guard_enabled", true);

    rerender(
      <TvSettingsCard
        autoActivateMode="on_open"
        visualizerEnabled={false}
        visualizerStyle="bottom_strip"
        burnInGuardEnabled={true}
        tvConnected={true}
        hardwareLabel="LG OLED TV"
        onUpdateSetting={onUpdateSetting}
      />,
    );
    expect(screen.getByText("LG OLED TV")).toBeTruthy();
    expect((screen.getByTestId("tv-style-left-bars-btn") as HTMLButtonElement).disabled).toBe(true);

    rerender(
      <TvSettingsCard
        autoActivateMode="on_open"
        visualizerEnabled={true}
        visualizerStyle="bottom_strip"
        burnInGuardEnabled={true}
        tvConnected={true}
        hardwareLabel={null}
        onUpdateSetting={onUpdateSetting}
      />,
    );
    expect(screen.getByText("TV / Dock Connected")).toBeTruthy();

    const onSelect = vi.fn();
    render(
      <div>
        {renderTvPillGroup({
          title: "Custom Pills",
          options: [{ id: "a", label: "Opt A", testId: "pill-a" }],
          activeId: "a",
          onSelect,
        })}
      </div>,
    );
    fireEvent.click(screen.getByTestId("pill-a"));
    expect(onSelect).toHaveBeenCalledWith("a");
  });

  it("handles MPRIS badge states and card toggles", () => {
    expect(getMprisBadgeInfo(false, null).label).toBe("Disabled");
    expect(
      getMprisBadgeInfo(true, { bus_registered: true, proxy_running: true } as unknown as MprisStatusInfo).label,
    ).toBe("Active (Bluetooth Ready)");
    expect(
      getMprisBadgeInfo(true, { bus_registered: true, proxy_running: false } as unknown as MprisStatusInfo).label,
    ).toBe("D-Bus Active (mpris-proxy unavailable)");

    const updateSetting = vi.fn().mockResolvedValue(undefined);
    const showToast = vi.fn();
    const { rerender } = render(
      <div>
        {renderMprisSettingsCard({
          t: mockT as never,
          status: makeBaseStatus(),
          localSettings: { mpris_enabled: true, mpris_auto_proxy: true },
          mprisStatus: { bus_registered: true, proxy_running: true } as unknown as MprisStatusInfo,
          updateSetting,
          showToast,
        })}
      </div>,
    );

    const switches = screen.getAllByRole("switch");
    fireEvent.click(switches[0]);
    expect(updateSetting).toHaveBeenCalledWith("mpris_enabled", false);
    expect(showToast).toHaveBeenCalledWith("MPRIS2 media controls disabled");

    fireEvent.click(switches[1]);
    expect(updateSetting).toHaveBeenCalledWith("mpris_auto_proxy", false);
    expect(showToast).toHaveBeenCalledWith("Auto mpris-proxy disabled");

    rerender(
      <div>
        {renderMprisSettingsCard({
          t: mockT as never,
          status: makeBaseStatus(),
          localSettings: { mpris_enabled: false },
          mprisStatus: null,
          updateSetting,
          showToast,
        })}
      </div>,
    );
    expect(screen.getAllByRole("switch")).toHaveLength(1);
    fireEvent.click(screen.getByRole("switch"));
    expect(showToast).toHaveBeenLastCalledWith("MPRIS2 media controls enabled");
  });

  it("handles Dock badge states, target sink list, and dock audio toggles", () => {
    expect(getDockBadgeInfo(false, undefined).label).toBe("Disabled");
    expect(
      getDockBadgeInfo(true, { status: "docked", active_sink_label: "USB DAC" } as unknown as StatusResponse["dock_status"]).label,
    ).toBe("Docked: USB DAC");
    expect(
      getDockBadgeInfo(true, { status: "docked", active_sink: "alsa_output.usb-1" } as unknown as StatusResponse["dock_status"]).label,
    ).toBe("Docked: alsa_output.usb-1");
    expect(
      getDockBadgeInfo(true, { status: "docked" } as unknown as StatusResponse["dock_status"]).label,
    ).toBe("Docked: External");
    expect(
      getDockBadgeInfo(true, { status: "bluetooth_held" } as unknown as StatusResponse["dock_status"]).label,
    ).toBe("Bluetooth Held");
    expect(
      getDockBadgeInfo(true, { status: "manual_override" } as unknown as StatusResponse["dock_status"]).label,
    ).toBe("Manual Override");
    expect(
      getDockBadgeInfo(true, { status: "monitoring" } as unknown as StatusResponse["dock_status"]).label,
    ).toBe("Monitoring");

    const updateSetting = vi.fn().mockResolvedValue(undefined);
    const showToast = vi.fn();
    const sinks: AudioSinkInfo[] = [
      { name: "alsa_output.pci-0000_04_00.1.hdmi-stereo", description: "TV HDMI" },
      { name: "bluez_output.12_34", description: "" },
    ] as unknown as AudioSinkInfo[];

    const { rerender } = render(
      <div>
        {renderDockAudioCard({
          t: mockT as never,
          status: makeBaseStatus(),
          localSettings: { dock_auto_switch_enabled: true, dock_target_sink: "auto" },
          audioSinks: [],
          updateSetting,
          showToast,
        })}
      </div>,
    );
    expect(screen.getByText("No External Dock / DAC Sinks Detected")).toBeTruthy();

    rerender(
      <div>
        {renderDockAudioCard({
          t: mockT as never,
          status: makeBaseStatus(),
          localSettings: { dock_auto_switch_enabled: false, dock_target_sink: "bluez_output.12_34" },
          audioSinks: sinks,
          updateSetting,
          showToast,
        })}
      </div>,
    );
    expect(screen.queryByText("No External Dock / DAC Sinks Detected")).toBeNull();

    const switches = screen.getAllByRole("switch");
    switches.forEach((sw) => fireEvent.click(sw));
    expect(updateSetting).toHaveBeenCalledWith("dock_auto_switch_enabled", true);
    expect(updateSetting).toHaveBeenCalledWith("dock_respect_bluetooth", false);
    expect(updateSetting).toHaveBeenCalledWith("dock_pause_on_undock", true);
    expect(updateSetting).toHaveBeenCalledWith("auto_pause_on_sink_loss", false);
    expect(updateSetting).toHaveBeenCalledWith("dock_toast_enabled", false);

    fireEvent.click(screen.getByText("Auto (USB-DAC / HDMI)"));
    expect(updateSetting).toHaveBeenCalledWith("dock_target_sink", "auto");
    fireEvent.click(screen.getByText("TV HDMI"));
    expect(updateSetting).toHaveBeenCalledWith("dock_target_sink", "alsa_output.pci-0000_04_00.1.hdmi-stereo");

    const onSelect = vi.fn();
    render(
      <div>
        {renderDockTargetSinkList({
          audioSinks: sinks,
          dockTargetSink: "bluez_output.12_34",
          onSelect,
        })}
      </div>,
    );
    fireEvent.click(screen.getAllByText("bluez_output.12_34")[1]);
    expect(onSelect).toHaveBeenCalledWith("bluez_output.12_34", "bluez_output.12_34");
  });

  it("handles Overlay HUD card controls and clear lyrics cache outcomes", async () => {
    const updateSetting = vi.fn().mockResolvedValue(undefined);
    const showToast = vi.fn();
    const refreshStatus = vi.fn();

    mockRpc.clearLyricsCache
      .mockResolvedValueOnce({ ok: true })
      .mockResolvedValueOnce({ ok: false })
      .mockRejectedValueOnce(new Error("fs err"));

    render(
      <div>
        {renderOverlayHudSettingsCard({
          status: makeBaseStatus({
            settings: {
              overlay_enabled: true,
              overlay_position: "top-right",
              overlay_autohide: false,
              overlay_autohide_duration_s: 6,
              overlay_show_progress: false,
            },
          }),
          localSettings: {
            overlay_lyrics_enabled: false,
            romanize_lyrics_enabled: false,
            romanize_overlay_enabled: false,
            romanize_display_style: "dual",
          },
          updateSetting,
          showToast,
          refreshStatus,
        })}
      </div>,
    );

    fireEvent.click(screen.getByText("Mini Overlay HUD"));
    await waitFor(() => {
      expect(mockRpc.setSetting).toHaveBeenCalledWith("overlay_enabled", false);
      expect(refreshStatus).toHaveBeenCalled();
    });

    fireEvent.click(screen.getByText("bottom left"));
    await waitFor(() => {
      expect(mockRpc.setSetting).toHaveBeenCalledWith("overlay_position", "bottom-left");
    });

    fireEvent.click(screen.getByText("Auto-Hide Overlay (6s)"));
    await waitFor(() => {
      expect(mockRpc.setSetting).toHaveBeenCalledWith("overlay_autohide", true);
    });

    fireEvent.click(screen.getByText("Show Progress Bar (2px)"));
    await waitFor(() => {
      expect(mockRpc.setSetting).toHaveBeenCalledWith("overlay_show_progress", true);
    });

    fireEvent.click(screen.getByText("Overlay Lyrics"));
    await waitFor(() => {
      expect(updateSetting).toHaveBeenCalledWith("overlay_lyrics_enabled", true);
    });

    fireEvent.click(screen.getByText("Romanize CJK Lyrics"));
    fireEvent.click(screen.getByText("Romanized Only"));
    fireEvent.click(screen.getByText("Romanize In-Game Overlay"));
    expect(updateSetting).toHaveBeenCalledWith("romanize_lyrics_enabled", true);
    expect(updateSetting).toHaveBeenCalledWith("romanize_display_style", "romanized_only");
    expect(updateSetting).toHaveBeenCalledWith("romanize_overlay_enabled", true);

    const clearBtn = screen.getByText("Clear Lyrics Cache");
    fireEvent.click(clearBtn);
    await waitFor(() => {
      expect(showToast).toHaveBeenCalledWith("Lyrics cache cleared.");
    });
    fireEvent.click(clearBtn);
    await waitFor(() => {
      expect(showToast).toHaveBeenCalledWith("Failed to clear lyrics cache — check filesystem permissions.");
    });
    fireEvent.click(clearBtn);
    await waitFor(() => {
      expect(mockRpc.clearLyricsCache).toHaveBeenCalledTimes(3);
    });
  });

  it("handles Notifications & Chords card, notification channel rows, and chord save hook", async () => {
    const updateSetting = vi.fn().mockResolvedValue(undefined);
    const showToast = vi.fn();
    const refreshStatus = vi.fn();
    const handleSaveChordBindings = vi.fn().mockResolvedValue(true);

    mockRpc.setSetting
      .mockResolvedValueOnce({ ok: true })
      .mockResolvedValueOnce({ ok: true })
      .mockResolvedValueOnce({ ok: true })
      .mockResolvedValueOnce({ ok: true })
      .mockResolvedValueOnce({ ok: false })
      .mockRejectedValueOnce(new Error("net err"));

    render(
      <div>
        {renderNotificationsChordsCard({
          t: mockT as never,
          status: makeBaseStatus(),
          localSettings: {
            silent_banner_position: "top-right",
            silent_banner_enabled: true,
            gamepad_chords_enabled: true,
            desktop_chords_opt_in: false,
            notification_channels: { track_change: "silent_banner" },
          },
          chordsActive: true,
          currentChordBindings: { ...DEFAULT_CHORD_BINDINGS },
          handleSaveChordBindings,
          updateSetting,
          showToast,
          refreshStatus,
        })}
      </div>,
    );

    fireEvent.click(screen.getByText("Track Change Notifications"));
    fireEvent.click(screen.getByText("Notification Sound"));
    fireEvent.click(screen.getByText("Gamepad Quick Chords"));
    fireEvent.click(screen.getByText("bottom right"));

    await waitFor(() => {
      expect(mockRpc.setSetting).toHaveBeenCalledWith("toast_enabled", false);
      expect(mockRpc.setSetting).toHaveBeenCalledWith("toast_sound_enabled", true);
      expect(mockRpc.setSetting).toHaveBeenCalledWith("gamepad_chords_enabled", false);
      expect(updateSetting).toHaveBeenCalledWith("silent_banner_position", "bottom-right");
    });

    const toastButtons = screen.getAllByText("Toast");
    fireEvent.click(toastButtons[0]);
    await waitFor(() => {
      expect(mockRpc.setSetting).toHaveBeenCalledWith(
        "notification_channels",
        expect.objectContaining({ track_change: "toast" }),
      );
    });

    fireEvent.click(toastButtons[1]);
    await waitFor(() => {
      expect(showToast).toHaveBeenCalledWith("Failed to save notification channel — please try again.");
    });

    fireEvent.click(toastButtons[2]);
    await waitFor(() => {
      expect(mockRpc.setSetting).toHaveBeenCalledTimes(6);
    });

    fireEvent.click(screen.getByLabelText("settings.desktopChordsOptIn"));
    expect(updateSetting).toHaveBeenCalledWith("desktop_chords_opt_in", true);

    fireEvent.click(screen.getByLabelText("Silent HUD Banner"));
    expect(updateSetting).toHaveBeenCalledWith("silent_banner_enabled", false);

    // useChordBindingsSave hook
    mockRpc.setSetting
      .mockResolvedValueOnce({ ok: true })
      .mockResolvedValueOnce({ ok: false })
      .mockRejectedValueOnce(new Error("chord fail"));

    const setLocalSettings = vi.fn();
    const { result } = renderHook(() =>
      useChordBindingsSave({
        localSettings: {},
        status: makeBaseStatus(),
        setLocalSettings,
        refreshStatus,
        showToast,
      }),
    );

    let saved = false;
    await act(async () => {
      saved = await result.current.handleSaveChordBindings({
        ...DEFAULT_CHORD_BINDINGS,
        play_pause: [GAMEPAD_BUTTON.REAR_LEFT_UPPER],
      });
    });
    expect(saved).toBe(true);

    await act(async () => {
      saved = await result.current.handleSaveChordBindings({
        ...DEFAULT_CHORD_BINDINGS,
        next: [GAMEPAD_BUTTON.REAR_RIGHT_UPPER],
      });
    });
    expect(saved).toBe(false);
    expect(showToast).toHaveBeenCalledWith("Failed to save chord bindings — try again.");

    await act(async () => {
      saved = await result.current.handleSaveChordBindings({
        ...DEFAULT_CHORD_BINDINGS,
        previous: [GAMEPAD_BUTTON.REAR_LEFT_LOWER],
      });
    });
    expect(saved).toBe(false);
  });

  it("handles Stats, Controller Nav, Modules Advanced, Steam Menu Position, Accent Theme, and Eco Mode cards", async () => {
    const updateSetting = vi.fn().mockResolvedValue(undefined);
    const showToast = vi.fn();
    const setShowResetStatsModal = vi.fn();
    const setResettingStats = vi.fn();
    const setSteamMenuPos = vi.fn();
    const onToggleFeature = vi.fn();
    const onSelectTheme = vi.fn();

    mockRpc.resetListeningStats
      .mockResolvedValueOnce({ ok: true })
      .mockResolvedValueOnce({ ok: false, error: "busy" })
      .mockRejectedValueOnce(new Error("boom"));

    const features: FeatureStatus[] = [
      { feature_id: "stats", label: "Stats", running: true, enabled: true, quarantined: false },
      { feature_id: "backup", label: "", running: false, enabled: true, quarantined: false },
      { feature_id: "eco", label: "Eco", running: false, enabled: false, quarantined: false },
      { feature_id: "mpris", label: "MPRIS", running: false, enabled: false, quarantined: true, last_error: "Crash" },
    ];

    const { rerender } = render(
      <div>
        {renderStatsSettingsCard({
          status: makeBaseStatus(),
          localSettings: { stats_tracking_enabled: true },
          showResetStatsModal: true,
          setShowResetStatsModal,
          resettingStats: false,
          setResettingStats,
          updateSetting,
          showToast,
        })}
        {renderControllerNavCard({
          status: makeBaseStatus(),
          localSettings: { trigger_nav_enabled: true, show_controller_hints: true },
          updateSetting,
          showToast,
        })}
        {renderModulesAdvancedCard({ featureStatuses: [], onToggleFeature })}
        {renderSteamMenuPositionCard({ steamMenuPos: 3, setSteamMenuPos, showToast })}
        {renderAccentThemeCard("dynamic_album", onSelectTheme)}
        <EcoModeCard
          ecoStatus={{ engine_sleeping: true } as unknown as EcoStatusInfo}
          ecoEnabled={true}
          timeoutMinutes={15}
          sleepSpotifyClient={false}
          onUpdateSetting={updateSetting}
        />
      </div>,
    );

    expect(screen.getByTestId("modules-empty-state")).toBeTruthy();
    expect(screen.getByText(/Adapts to the active track/i)).toBeTruthy();
    expect(screen.getByText("Engine Sleeping")).toBeTruthy();

    fireEvent.click(screen.getByLabelText("Track Deck Wrapped Listening Stats"));
    expect(showToast).toHaveBeenCalledWith("Deck Wrapped tracking paused");

    fireEvent.click(screen.getByTestId("open-reset-stats-btn"));
    expect(setShowResetStatsModal).toHaveBeenCalledWith(true);

    const confirmResetBtn = screen.getByTestId("confirm-reset-stats-btn");
    fireEvent.click(confirmResetBtn);
    await waitFor(() => {
      expect(showToast).toHaveBeenCalledWith("Listening stats reset");
    });

    // Controller nav toggles
    fireEvent.click(screen.getByLabelText("L2/R2 Trigger Navigation"));
    expect(showToast).toHaveBeenCalledWith("L2/R2 trigger navigation disabled");
    fireEvent.click(screen.getByLabelText("Controller Hint Bar"));
    expect(updateSetting).toHaveBeenCalledWith("show_controller_hints", false);

    // Steam menu position (success + storage failure)
    fireEvent.click(screen.getByText("5"));
    expect(setSteamMenuPos).toHaveBeenCalledWith(5);
    expect(localStorage.getItem("DECKIFY_MENU_POSITION")).toBe("5");
    vi.spyOn(Storage.prototype, "setItem").mockImplementationOnce(() => {
      throw new Error("quota");
    });
    fireEvent.click(screen.getByText("7"));
    expect(setSteamMenuPos).toHaveBeenCalledWith(7);

    // Eco mode controls
    fireEvent.click(screen.getByLabelText("Enable Battery Eco-Mode"));
    expect(updateSetting).toHaveBeenCalledWith("eco_mode_enabled", false);
    fireEvent.change(screen.getByLabelText("Inactivity Sleep Timeout"), { target: { value: "20" } });
    expect(updateSetting).toHaveBeenCalledWith("eco_timeout_minutes", 20);
    fireEvent.click(screen.getByLabelText("Sleep Official Spotify Client"));
    expect(updateSetting).toHaveBeenCalledWith("eco_sleep_spotify_client", true);

    // Modules non-empty + Eco badge variants
    expect(getEcoBadgeInfo({ enabled: true, on_battery: true, is_docked: false } as unknown as EcoStatusInfo).label).toBe("On Battery — Active");
    expect(getEcoBadgeInfo(null).label).toBe("Bypassed (AC / Docked / Desktop)");

    rerender(
      <div>
        {renderModulesAdvancedCard({ featureStatuses: features, onToggleFeature })}
        {renderEcoModeCard({
          ecoStatus: { status: "on_battery_active" } as unknown as EcoStatusInfo,
          ecoEnabled: false,
          timeoutMinutes: 10,
          sleepSpotifyClient: true,
          onUpdateSetting: updateSetting,
          t: mockT as never,
        })}
      </div>,
    );
    expect(screen.getByTestId("module-quarantine-mpris").textContent).toContain("Crash");
    const modSwitches = screen.getAllByRole("switch");
    fireEvent.click(modSwitches[0]);
    expect(onToggleFeature).toHaveBeenCalledWith("stats", false);
  });
});

