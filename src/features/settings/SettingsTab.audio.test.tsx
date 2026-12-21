import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";

const mocks = vi.hoisted(() => ({
  setSetting: vi.fn().mockResolvedValue({ ok: true }),
  setEqBands: vi.fn().mockResolvedValue({ ok: true }),
  addEventListener: vi.fn(() => "listener-token"),
  removeEventListener: vi.fn(),
}));

vi.mock("../../core/rpcClient", () => ({
  rpcClient: {
    setSetting: mocks.setSetting,
    setEqBands: mocks.setEqBands,
    listAudioSinks: vi.fn().mockResolvedValue({ ok: true, sinks: [] }),
    getEqPresets: vi.fn().mockResolvedValue({ ok: true, presets: [] }),
    getEcoStatus: vi.fn().mockResolvedValue({ ok: true, animations_suspended: false }),
    getDockStatus: vi.fn().mockResolvedValue({ ok: true }),
    getMprisStatus: vi.fn().mockResolvedValue({ ok: true }),
    getBluetoothProfiles: vi.fn().mockResolvedValue({ ok: true, profiles: [] }),
    getDeprecationWarnings: vi.fn().mockResolvedValue({ ok: true, warnings: [] }),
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
import {
  renderBluetoothProfilesCard,
  renderEqualizerSettingsCard,
  renderLatencyCalibrationCard,
  renderSmartDuckingCard,
} from "./settingsCards";
import { setUiLanguage } from "../../i18n";

beforeEach(() => {
  vi.clearAllMocks();
  setUiLanguage("en");
});

describe("SettingsTab - Audio & DSP (Ducking, Equalizer, Docked Audio)", () => {
  it("renders Smooth Audio Ducking Engine heading, sliders, and persists slider changes", async () => {
    renderSettingsCategory({ category: "audio_dsp" });
    expect(screen.getByText("Smooth Audio Ducking Engine")).toBeTruthy();
    expect(screen.getByText("Game Audio Ducking")).toBeTruthy();
    expect(screen.getByText("Voice Chat Ducking (Discord / Steam Voice)")).toBeTruthy();

    const fadeDown = screen.getByLabelText("Fade Down Speed (s)") as HTMLInputElement;
    const fadeUp = screen.getByLabelText("Fade Up Speed (s)") as HTMLInputElement;
    const hold = screen.getByLabelText("Silence Hold Delay (s)") as HTMLInputElement;
    expect(fadeDown.min).toBe("0.5");
    expect(fadeDown.max).toBe("3");
    expect(fadeUp.value).toBe("1.5");
    expect(hold.value).toBe("1.2");

    fireEvent.change(fadeDown, { target: { value: "0.5" } });
    fireEvent.change(fadeUp, { target: { value: "2.5" } });
    fireEvent.change(hold, { target: { value: "1.6" } });
    await waitFor(() => {
      expect(mocks.setSetting).toHaveBeenCalledWith("duck_fade_down_duration", 0.5);
      expect(mocks.setSetting).toHaveBeenCalledWith("duck_fade_up_duration", 2.5);
      expect(mocks.setSetting).toHaveBeenCalledWith("voice_ducking_hold_delay", 1.6);
    });
  });

  it("renders Fixed Target Volume slider when ducking_mode is fixed", async () => {
    const { showToast } = renderSettingsCategory({
      category: "audio_dsp",
      status: createSettingsStatus({ settings: { ducking_mode: "fixed", auto_ducking_volume: 30 } }),
    });
    const fixedSlider = screen.getByLabelText("Fixed Target Volume (%)") as HTMLInputElement;
    expect(fixedSlider.value).toBe("30");
    expect(showToast).not.toHaveBeenCalled();
  });

  it("switches ducking_mode to fixed when clicking Fixed Level pill", async () => {
    const { showToast } = renderSettingsCategory({ category: "audio_dsp" });
    fireEvent.click(screen.getByText(/Fixed Level/i));
    await waitFor(() => {
      expect(mocks.setSetting).toHaveBeenCalledWith("ducking_mode", "fixed");
      expect(showToast).toHaveBeenCalledWith("Ducking mode: Fixed Level (25%)");
    });
  });

  it("hides ducking options when Game Audio Ducking is disabled", () => {
    renderSettingsCategory({
      category: "audio_dsp",
      status: createSettingsStatus({ settings: { auto_ducking: false } }),
    });
    expect(screen.getByText("Smooth Audio Ducking Engine")).toBeTruthy();
    expect(screen.queryByText(/Fade Down Speed/i)).toBeNull();
    expect(screen.queryByText(/Voice Chat Ducking/i)).toBeNull();
  });

  it("renders Equalizer preset pills in horizontal rows with no flow-children='row'", () => {
    const { container } = renderSettingsCategory({ category: "audio_dsp" });
    expect(container.querySelector('[flow-children="row"]')).toBeNull();
    expect(screen.getByText("Flat")).toBeTruthy();
    expect(screen.getByText("Bass Boost")).toBeTruthy();
    expect(screen.getByText("Vocal Clarity")).toBeTruthy();
    expect(screen.getByText("Gaming Balance")).toBeTruthy();
    expect(screen.getByText("TV / Soundbar")).toBeTruthy();
    expect(screen.getByText("Late Night")).toBeTruthy();
    expect(screen.getByText("Custom")).toBeTruthy();
  });

  it("renders all 10 vertical ISO graphic EQ sliders with +/-12 dB range", () => {
    renderSettingsCategory({ category: "audio_dsp" });
    const sliders = screen.getAllByRole("slider").filter((el) => el.getAttribute("aria-valuemin") === "-12");
    expect(sliders).toHaveLength(10);
    expect(sliders.map((s) => s.getAttribute("aria-label"))).toEqual([
      "31 Hz", "62 Hz", "125 Hz", "250 Hz", "500 Hz",
      "1 kHz", "2 kHz", "4 kHz", "8 kHz", "16 kHz",
    ]);
  });

  it("persists EQ preset selection and band adjustments while preserving curve", async () => {
    renderSettingsCategory({
      category: "audio_dsp",
      status: createSettingsStatus({ settings: { eq_preset: "bass" } }),
    });
    fireEvent.click(screen.getByText("Vocal Clarity"));
    await waitFor(() => {
      expect(mocks.setSetting).toHaveBeenCalledWith("eq_preset", "vocal");
    });
    fireEvent.click(screen.getByLabelText("Increase 31 Hz"));
    await waitFor(() => {
      expect(mocks.setEqBands).toHaveBeenCalledTimes(1);
    });
    expect(mocks.setEqBands.mock.calls[0][0]).toHaveLength(10);
  });

  it("shows Bypass (0.0 dB) for flat and Active Game EQ Override badge when present", () => {
    const { rerender } = render(
      <>
        {renderEqualizerSettingsCard({
          localEqPreset: "flat",
          localBands: Array(10).fill(0),
          liveGameOverride: null,
          onSelectPreset: vi.fn(),
          onBandChange: vi.fn(),
          hasAcp5x: false,
        })}
      </>,
    );
    expect(screen.getByText(/Bypass \(0\.0 dB\)/)).toBeTruthy();
    expect(screen.queryByText(/Deck Speakers/)).toBeNull();
    expect(screen.queryByTestId("active-game-eq-override-badge")).toBeNull();

    rerender(
      <>
        {renderEqualizerSettingsCard({
          localEqPreset: "bass",
          localBands: Array(10).fill(0),
          liveGameOverride: { app_id: 1091500, app_name: "Cyberpunk 2077", eq_preset: "gaming" },
          onSelectPreset: vi.fn(),
          onBandChange: vi.fn(),
          hasAcp5x: true,
          preampMode: "manual",
          preampDb: 2,
        })}
      </>,
    );
    expect(screen.getByText(/Deck Speakers/)).toBeTruthy();
    expect(screen.getByTestId("active-game-eq-override-badge")).toBeTruthy();
    expect(screen.getByTestId("eq-clip-warning")).toBeTruthy();
  });

  it("renders BluetoothProfilesCard with save, calibrate, and delete actions", () => {
    const onSaveCurrent = vi.fn();
    const onDelete = vi.fn();
    const onCalibrateProfile = vi.fn();
    render(
      <>
        {renderBluetoothProfilesCard({
          profiles: [
            {
              prefix: "bluez_output.AA_BB_CC_DD_EE_FF",
              display_name: "WH-1000XM5",
              target_volume: 65,
              eq_preamp_db: -2,
              latency_offset_ms: 120,
            },
          ],
          audioSinks: [
            { name: "bluez_output.AA_BB_CC_DD_EE_FF.1", description: "WH-1000XM5", is_active: true, is_default: true },
          ],
          onSaveCurrent,
          onDelete,
          onCalibrateProfile,
          showToast: vi.fn(),
        })}
      </>,
    );
    fireEvent.click(screen.getByTestId("bt-profile-save-current"));
    expect(onSaveCurrent).toHaveBeenCalledWith("bluez_output.AA_BB_CC_DD_EE_FF.1", "WH-1000XM5");
    fireEvent.click(screen.getByTestId("bt-profile-calibrate-bluez_output.AA_BB_CC_DD_EE_FF"));
    expect(onCalibrateProfile).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByTestId("bt-profile-delete-bluez_output.AA_BB_CC_DD_EE_FF"));
    expect(onDelete).toHaveBeenCalledWith("bluez_output.AA_BB_CC_DD_EE_FF");
  });

  it("renders SmartDuckingCard and LatencyCalibrationCard with zero flow-children='row'", () => {
    const onLaunch = vi.fn();
    const { container } = render(
      <>
        {renderSmartDuckingCard({
          status: createSettingsStatus(),
          localSettings: { auto_mute_on_overlay: true, cutscene_auto_pause_enabled: true, cutscene_action: "duck" },
          updateSetting: vi.fn().mockResolvedValue(undefined),
          showToast: vi.fn(),
        })}
        {renderLatencyCalibrationCard({ effectiveOffsetMs: 45, onLaunch })}
      </>,
    );
    expect(screen.getByTestId("overlay-auto-mute-toggle")).toBeTruthy();
    expect(screen.getByTestId("cutscene-auto-pause-toggle")).toBeTruthy();
    expect(container.querySelector('[flow-children="row"]')).toBeNull();
    fireEvent.click(screen.getByTestId("latency-calibration-launch-btn"));
    expect(onLaunch).toHaveBeenCalledTimes(1);
  });

  it("renders Docked Audio-Switching card and cleans up dock_audio_switched listener on unmount", () => {
    const { unmount } = renderSettingsCategory({
      category: "audio_dsp",
      status: createSettingsStatus({ settings: { dock_auto_switch_enabled: false, auto_pause_on_sink_loss: true } }),
    });
    expect(screen.getByText(/Docked Audio-Switching/i)).toBeTruthy();
    const calls = (mocks.addEventListener.mock.calls as unknown[][]).filter((c) => c[0] === "dock_audio_switched");
    expect(calls.length).toBeGreaterThan(0);

    unmount();
    const removed = (mocks.removeEventListener.mock.calls as unknown[][]).filter((c) => c[0] === "dock_audio_switched");
    expect(removed.length).toBeGreaterThan(0);
  });
});
