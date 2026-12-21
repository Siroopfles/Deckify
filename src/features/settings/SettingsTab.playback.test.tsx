import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, act } from "@testing-library/react";

const mocks = vi.hoisted(() => ({
  setSetting: vi.fn().mockResolvedValue({ ok: true }),
  setSleepTimer: vi.fn().mockResolvedValue({ ok: true }),
  removeAllOfflineDownloads: vi.fn().mockResolvedValue({ ok: true, success: true }),
  addEventListener: vi.fn(() => "listener-token"),
  removeEventListener: vi.fn(),
}));

vi.mock("../../core/rpcClient", () => ({
  rpcClient: {
    setSetting: mocks.setSetting,
    setSleepTimer: mocks.setSleepTimer,
    getOfflineDownloadsList: vi.fn().mockResolvedValue({ ok: true, items: [], disk: { free_gb: 24.5, min_free_gb: 3.0 } }),
    toggleOfflineDownload: vi.fn().mockResolvedValue({ ok: true, success: true }),
    removeAllOfflineDownloads: mocks.removeAllOfflineDownloads,
    setOfflineStoragePath: vi.fn().mockResolvedValue({ ok: true, success: true, path: "/run/media/mmcblk0p1/SpotifyOffline" }),
    setTravelMode: vi.fn().mockResolvedValue({ ok: true, travel_mode_enabled: true }),
    listAudioSinks: vi.fn().mockResolvedValue({ ok: true, sinks: [] }),
    getEqPresets: vi.fn().mockResolvedValue({ ok: true, presets: [] }),
    getEcoStatus: vi.fn().mockResolvedValue({ ok: true, animations_suspended: false }),
    getDockStatus: vi.fn().mockResolvedValue({ ok: true }),
    getMprisStatus: vi.fn().mockResolvedValue({ ok: true }),
    getBluetoothProfiles: vi.fn().mockResolvedValue({ ok: true, profiles: [] }),
    getDeprecationWarnings: vi.fn().mockResolvedValue({ ok: true, warnings: [] }),
    getSpotifyFlatpakStatus: vi.fn().mockResolvedValue({ ok: true, state: "idle", installed: false, scope: "none", flatpak_available: true, running: false }),
  },
}));

vi.mock("@decky/api", () => ({
  callable: () => vi.fn().mockResolvedValue({ ok: true }),
  addEventListener: (...args: unknown[]) => (mocks.addEventListener as (...a: unknown[]) => unknown)(...args),
  removeEventListener: (...args: unknown[]) => (mocks.removeEventListener as (...a: unknown[]) => unknown)(...args),
}));

vi.mock("@decky/ui", async () => {
  const { createDeckyUiMock } = await import("../../test/deckyUiMock");
  return createDeckyUiMock();
});

import {
  renderSettingsCategory,
  createSettingsStatus,
} from "../../test/settingsRenderHelper";
import { CrossfadeSettingRow, OfflineTravelSection, BulkDeleteConfirmModal } from "./SettingsTab";
import { setUiLanguage } from "../../i18n";

beforeEach(() => {
  vi.clearAllMocks();
  setUiLanguage("en");
});

describe("SettingsTab - Playback Engine (Sleep Timer, Crossfade, Offline)", () => {
  it("renders Sleep Timer Fade Out controls and hides slider when disabled", async () => {
    const { rerender } = renderSettingsCategory({ category: "playback_engine" });
    expect(screen.getByLabelText("Gentle Fade Out")).toBeTruthy();
    const slider = screen.getByLabelText("Fade Out Duration (Seconds)") as HTMLInputElement;
    expect(slider.min).toBe("5");
    expect(slider.max).toBe("120");

    fireEvent.change(slider, { target: { value: "45" } });
    await waitFor(() => {
      expect(mocks.setSetting).toHaveBeenCalledWith("sleep_timer_fade_duration", 45);
    });

    rerender(<div />);
    renderSettingsCategory({
      category: "playback_engine",
      status: createSettingsStatus({ settings: { sleep_timer_fade_enabled: false } }),
    });
    expect(screen.queryByLabelText("Fade Out Duration (Seconds)")).toBeNull();
  });

  it("displays 'Fading out...' when sleep_timer.fading is true", () => {
    renderSettingsCategory({
      category: "playback_engine",
      status: createSettingsStatus({
        sleep_timer: { active: true, remaining_seconds: 15, shutdown_on_finish: false, fading: true },
      }),
    });
    expect(screen.getByText(/Fading out\.\.\./)).toBeTruthy();
  });

  it("Power-Off toggle never starts a hidden timer when inactive and preserves end_of_track when active", async () => {
    renderSettingsCategory({ category: "playback_engine" });
    fireEvent.click(screen.getByText(/Power off Steam Deck/i));
    expect(mocks.setSleepTimer).not.toHaveBeenCalled();

    renderSettingsCategory({
      category: "playback_engine",
      status: createSettingsStatus({
        sleep_timer: { active: true, remaining_seconds: 0, shutdown_on_finish: false, end_of_track: true },
      }),
    });
    const rows = screen.getAllByText(/Power off Steam Deck/i);
    fireEvent.click(rows[rows.length - 1]);
    await waitFor(() => {
      expect(mocks.setSleepTimer).toHaveBeenCalledWith(null, true, true);
    });
  });

  it("debounces CrossfadeSettingRow by 300ms and disables when audioBackend is librespot", async () => {
    vi.useFakeTimers();
    try {
      const { rerender } = render(
        <CrossfadeSettingRow audioBackend="librespot" initialValue={0} showToast={vi.fn()} refreshStatus={vi.fn()} />,
      );
      expect(screen.getByText(/Official Spotify Client/i)).toBeTruthy();

      rerender(
        <CrossfadeSettingRow audioBackend="spotify_client" initialValue={0} showToast={vi.fn()} refreshStatus={vi.fn()} />,
      );
      const slider = screen.getByRole("slider") as HTMLInputElement;
      fireEvent.change(slider, { target: { value: "6" } });
      expect(mocks.setSetting).not.toHaveBeenCalled();

      await act(async () => {
        vi.advanceTimersByTime(350);
      });
      expect(mocks.setSetting).toHaveBeenCalledWith("crossfade_seconds", 6);
    } finally {
      vi.useRealTimers();
    }
  });

  it("renders OfflineTravelSection and BulkDeleteConfirmModal safely", () => {
    const onCancel = vi.fn();
    const onConfirm = vi.fn();
    render(
      <>
        <OfflineTravelSection
          travelModeEnabled={false}
          travelModeAutoEnabled={false}
          offlineMinFreeGb={3}
          offlineStoragePath=""
          onUpdateSetting={vi.fn().mockResolvedValue(undefined)}
          showToast={vi.fn()}
          refreshStatus={vi.fn()}
        />
        <BulkDeleteConfirmModal
          count={3}
          isBusy={false}
          onCancel={onCancel}
          onConfirm={onConfirm}
        />
      </>,
    );
    expect(screen.getByText(/Offline & Travel Mode/i)).toBeTruthy();
    fireEvent.click(screen.getByText("Cancel"));
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(mocks.removeAllOfflineDownloads).not.toHaveBeenCalled();
  });
});
