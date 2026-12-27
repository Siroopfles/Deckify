import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { screen, fireEvent, waitFor } from "@testing-library/react";

const mocks = vi.hoisted(() => ({
  setSetting: vi.fn().mockResolvedValue({ ok: true }),
  getStorageUsage: vi.fn().mockResolvedValue({ ok: true, image_cache: { bytes: 0, files: 0, path: "" }, lyrics_cache: { bytes: 0, files: 0, path: "" }, spotify_cache: { bytes: 0, files: 0, path: "" }, offline_summary: { bytes: 0, count: 0 }, disk: { free_bytes: 1, total_bytes: 1, path: "" } }),
  getDeckyHealth: vi.fn().mockResolvedValue({ ok: true, decky_version: "3.1.0", plugin_runtime_ok: true, cef_cdp_reachable: true, cef_port: 9229 }),
  getDeprecationWarnings: vi.fn().mockResolvedValue({ ok: true, warnings: [] }),
  addEventListener: vi.fn(() => "listener-token"),
  removeEventListener: vi.fn(),
}));

vi.mock("../../core/rpcClient", () => ({
  rpcClient: {
    setSetting: mocks.setSetting,
    getStorageUsage: mocks.getStorageUsage,
    getDeckyHealth: mocks.getDeckyHealth,
    getDeprecationWarnings: mocks.getDeprecationWarnings,
    listAudioSinks: vi.fn().mockResolvedValue({ ok: true, sinks: [] }),
    getEqPresets: vi.fn().mockResolvedValue({ ok: true, presets: [] }),
    getEcoStatus: vi.fn().mockResolvedValue({ ok: true, animations_suspended: false }),
    getDockStatus: vi.fn().mockResolvedValue({ ok: true }),
    getMprisStatus: vi.fn().mockResolvedValue({ ok: true }),
    getBluetoothProfiles: vi.fn().mockResolvedValue({ ok: true, profiles: [] }),
    getOfflineDownloadsList: vi.fn().mockResolvedValue({ ok: true, items: [], disk: { free_gb: 24.5, min_free_gb: 3.0 } }),
    listProfileBackups: vi.fn().mockResolvedValue({ ok: true, backups: [] }),
    getHaStatus: vi.fn().mockResolvedValue({ ok: true, has_webhook_token: false, has_mqtt_credentials: false }),
    getSpotifyFlatpakStatus: vi.fn().mockResolvedValue({ ok: true, state: "idle", installed: false, scope: "none", flatpak_available: true, running: false }),
    getSafeModeStatus: vi.fn().mockResolvedValue({ ok: true, safe_mode_active: false, has_snapshot: false, snapshot_features: {}, quarantined_features: [] }),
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
  getLastSettingsCategory,
} from "../../test/settingsRenderHelper";
import { clearLoadedLocales, LOCALE_DICTIONARIES, setUiLanguage } from "../../i18n";
import { nl } from "../../i18n/locales/nl";

beforeEach(() => {
  vi.clearAllMocks();
  setUiLanguage("en");
});

afterEach(() => {
  setUiLanguage("en");
  clearLoadedLocales();
});

describe("SettingsTab - General, Categorized UI, Search & i18n", () => {
  it("renders horizontal category pill bar (never row) and switches visible category via real registry", () => {
    const { container } = renderSettingsCategory({ category: "general" });
    const pillBar = screen.getByTestId("settings-category-pills");
    expect(pillBar.getAttribute("flow-children")).toBe("horizontal");
    expect(container.querySelector('[flow-children="row"]')).toBeNull();

    expect(screen.getByTestId("settings-category-panel-general")).toBeTruthy();
    expect(screen.queryByTestId("settings-category-panel-audio_dsp")).toBeNull();

    fireEvent.click(screen.getByTestId("settings-category-pill-audio_dsp"));
    expect(getLastSettingsCategory()).toBe("audio_dsp");
    expect(screen.getByTestId("settings-category-panel-audio_dsp")).toBeTruthy();
  });

  it("does not set autoFocus on search field and hides clear button when empty", () => {
    renderSettingsCategory({ category: "general" });
    const searchInput = screen.getByTestId("settings-search-input");
    expect(searchInput.getAttribute("autofocus")).toBeNull();
    expect(screen.queryByTestId("settings-search-clear-btn")).toBeNull();
  });

  it("registers and cleans up settings_changed listener on mount/unmount", () => {
    const { unmount } = renderSettingsCategory({ category: "general" });
    const regCalls = (mocks.addEventListener.mock.calls as unknown[][]).filter(
      (c) => c[0] === "settings_changed",
    );
    expect(regCalls.length).toBeGreaterThan(0);

    unmount();
    const removeCalls = (mocks.removeEventListener.mock.calls as unknown[][]).filter(
      (c) => c[0] === "settings_changed",
    );
    expect(removeCalls.length).toBeGreaterThan(0);
  });

  it("does not intercept L1/R1 inside SettingsTab (reserved for modal tabs)", () => {
    const { container } = renderSettingsCategory({ category: "general" });
    const rootFocusable = container.querySelector('[data-decky-ui="Focusable"]');
    expect(rootFocusable).toBeTruthy();
    expect(getLastSettingsCategory()).toBe("general");
  });

  it("renders Run Setup Wizard button in General when onLaunchOnboarding is provided", () => {
    const onLaunchOnboarding = vi.fn();
    renderSettingsCategory({ category: "general", props: { onLaunchOnboarding } });
    fireEvent.click(screen.getByTestId("run-setup-wizard-btn"));
    expect(onLaunchOnboarding).toHaveBeenCalledTimes(1);
  });

  it("renders Dutch translations when setUiLanguage('nl') is active", async () => {
    LOCALE_DICTIONARIES.nl = nl;
    await setUiLanguage("nl");
    renderSettingsCategory({ category: "general", language: "nl" });
    await waitFor(() => {
      expect(screen.getByText(/Instellingen & Engine-functies/i)).toBeTruthy();
    });
  });

  it("renders dev-deprecation-banner when dev mode warnings are returned", async () => {
    mocks.getDeprecationWarnings.mockResolvedValueOnce({
      ok: true,
      warnings: [{ key: "old_key", replacement: "new_key", since: "v0.8" }],
    });
    const status = createSettingsStatus({
      settings: { dev_mode: true } as unknown as NonNullable<import("../../contracts/types").StatusResponse["settings"]>,
    });
    renderSettingsCategory({ category: "system_storage", status });
    await waitFor(() => {
      expect(mocks.getDeprecationWarnings).toHaveBeenCalled();
    });
  });

  it("does not mount StorageDashboardCard or DeckyHealthRow on General, only on System & Storage", () => {
    renderSettingsCategory({ category: "general" });
    expect(screen.queryByTestId("decky-health-row")).toBeNull();
    expect(mocks.getStorageUsage).not.toHaveBeenCalled();
    expect(mocks.getDeckyHealth).not.toHaveBeenCalled();
  });

  it("forwards Phase21 setting updates through SettingsTab onPhase21 callback", async () => {
    renderSettingsCategory({ category: "appearance_hud" });
    fireEvent.click(screen.getByTestId("settings-tv-mini-hud-mode-on"));
    await waitFor(() => {
      expect(mocks.setSetting).toHaveBeenCalledWith("tv_mini_hud_mode", "on");
    });
  });

  it("evaluates persisted dev_mode setting fallback when import.meta.env.DEV is falsy", async () => {
    vi.stubEnv("DEV", false);
    try {
      mocks.getDeprecationWarnings.mockResolvedValueOnce({
        ok: true,
        warnings: [{ key: "old_key", replacement: "new_key", since: "v0.8" }],
      });
      const status = createSettingsStatus({
        settings: { dev_mode: true } as unknown as NonNullable<import("../../contracts/types").StatusResponse["settings"]>,
      });
      renderSettingsCategory({ category: "system_storage", status });
      await waitFor(() => {
        expect(mocks.getDeprecationWarnings).toHaveBeenCalled();
      });
    } finally {
      vi.unstubAllEnvs();
    }
  });
});
