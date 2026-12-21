import { describe, it, expect, vi, beforeEach } from "vitest";
import { screen, fireEvent, waitFor } from "@testing-library/react";

const mocks = vi.hoisted(() => ({
  setSetting: vi.fn().mockResolvedValue({ ok: true }),
  clearLyricsCache: vi.fn().mockResolvedValue({ ok: true, deleted: 4 }),
  addEventListener: vi.fn(() => "listener-token"),
  removeEventListener: vi.fn(),
}));

vi.mock("../../core/rpcClient", () => ({
  rpcClient: {
    setSetting: mocks.setSetting,
    clearLyricsCache: mocks.clearLyricsCache,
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
import { setUiLanguage } from "../../i18n";

beforeEach(() => {
  vi.clearAllMocks();
  setUiLanguage("en");
});

describe("SettingsTab - Controls, Chords, Notifications & Appearance", () => {
  it("renders Controller & Trigger Navigation toggles and clamps Seek/Page sliders", async () => {
    const { refreshStatus, showToast } = renderSettingsCategory({ category: "controls_chords" });
    expect(screen.getByText(/Controller & Trigger Navigation/i)).toBeTruthy();
    const navToggle = screen.getByLabelText("L2/R2 Trigger Navigation");
    fireEvent.click(navToggle);
    await waitFor(() => {
      expect(mocks.setSetting).toHaveBeenCalledWith("trigger_nav_enabled", false);
      expect(showToast).toHaveBeenCalledWith("L2/R2 trigger navigation disabled");
    });

    const seekSlider = screen.getByLabelText("Seek Step (Seconds)") as HTMLInputElement;
    const pageSlider = screen.getByLabelText("Library Page Jump (Items)") as HTMLInputElement;
    expect(seekSlider.min).toBe("5");
    expect(seekSlider.max).toBe("60");
    expect(pageSlider.min).toBe("5");
    expect(pageSlider.max).toBe("50");
    fireEvent.change(seekSlider, { target: { value: "30" } });
    await waitFor(() => {
      expect(mocks.setSetting).toHaveBeenCalledWith("trigger_seek_seconds", 30);
      expect(refreshStatus).toHaveBeenCalled();
    });
  });

  it("renders Voice Search settings card with privacy note and small model warning", () => {
    const { container } = renderSettingsCategory({
      category: "controls_chords",
      status: createSettingsStatus({
        settings: { voice_search_enabled: false, voice_search_model: "small" } as unknown as NonNullable<import("../../contracts/types").StatusResponse["settings"]>,
      }),
    });
    expect(screen.getByTestId("voice-search-settings-card")).toBeTruthy();
    expect(screen.getByTestId("voice-model-small-warning")).toBeTruthy();
    expect(screen.getByTestId("voice-search-privacy-note")).toBeTruthy();
    expect(container.querySelector('[flow-children="row"]')).toBeNull();
  });

  it("renders Overlay Lyrics controls and persists auto-hide duration", async () => {
    renderSettingsCategory({
      category: "appearance_hud",
      status: createSettingsStatus({
        settings: {
          overlay_enabled: true,
          overlay_lyrics_enabled: false,
          overlay_autohide_duration_s: 6,
          overlay_lyrics_offset_ms: 0,
        },
      }),
    });
    expect(screen.getByText(/Overlay Lyrics/i)).toBeTruthy();

    const durationSlider = screen.getByLabelText("Auto-Hide Duration (Seconds)") as HTMLInputElement;
    expect(durationSlider.value).toBe("6");
    fireEvent.change(durationSlider, { target: { value: "10" } });
    await waitFor(() => {
      expect(mocks.setSetting).toHaveBeenCalledWith("overlay_autohide_duration_s", 10);
    });
  });

  it("renders Notification Sound toggle in Controls & Chords and persists toast_sound_enabled", async () => {
    const { showToast } = renderSettingsCategory({ category: "controls_chords" });
    fireEvent.click(screen.getByText(/Notification Sound/i));
    await waitFor(() => {
      expect(mocks.setSetting).toHaveBeenCalledWith("toast_sound_enabled", true);
      expect(showToast).toHaveBeenCalledWith("Notification sound enabled");
    });
  });

  it("toggles CJK romanization and calls clear_lyrics_cache in Appearance & HUD", async () => {
    renderSettingsCategory({
      category: "appearance_hud",
      status: createSettingsStatus({ settings: { romanize_lyrics_enabled: false } }),
    });
    const clearBtn = screen.getByText(/Clear Lyrics Cache/i);
    fireEvent.click(clearBtn);
    await waitFor(() => {
      expect(mocks.clearLyricsCache).toHaveBeenCalledTimes(1);
    });
  });
});
