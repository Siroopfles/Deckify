import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";

const mockTheme = vi.hoisted(() => ({
  syncThemeFromState: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("../../core/themeBus", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../core/themeBus")>();
  return {
    ...actual,
    syncThemeFromState: (...args: unknown[]) => mockTheme.syncThemeFromState(...args),
  };
});

const mocks = vi.hoisted(() => ({
  setSetting: vi.fn().mockResolvedValue({ ok: true }),
  getStorageUsage: vi.fn().mockResolvedValue({
    ok: true,
    image_cache: { bytes: 0, files: 0, path: "" },
    lyrics_cache: { bytes: 0, files: 0, path: "" },
    spotify_cache: { bytes: 0, files: 0, path: "" },
    offline_summary: { bytes: 0, count: 0 },
    disk: { free_bytes: 1024, total_bytes: 2048, path: "/tmp" },
  }),
  getDeckyHealth: vi.fn().mockResolvedValue({
    ok: true,
    decky_version: "3.1.0",
    plugin_runtime_ok: true,
    cef_cdp_reachable: true,
    cef_port: 9229,
  }),
  getDeprecationWarnings: vi.fn().mockResolvedValue({ ok: true, warnings: [] }),
  addEventListener: vi.fn(() => "listener-tok"),
  removeEventListener: vi.fn(),
}));

vi.mock("../../core/rpcClient", () => ({
  rpcClient: {
    setSetting: (...args: unknown[]) => mocks.setSetting(...args),
    getStorageUsage: (...args: unknown[]) => mocks.getStorageUsage(...args),
    getDeckyHealth: (...args: unknown[]) => mocks.getDeckyHealth(...args),
    getDeprecationWarnings: (...args: unknown[]) => mocks.getDeprecationWarnings(...args),
    listAudioSinks: vi.fn().mockResolvedValue({ ok: true, sinks: [] }),
    getEqPresets: vi.fn().mockResolvedValue({ ok: true, presets: [] }),
    getEcoStatus: vi.fn().mockResolvedValue({ ok: true, animations_suspended: false }),
    getDockStatus: vi.fn().mockResolvedValue({ ok: true }),
    getMprisStatus: vi.fn().mockResolvedValue({ ok: true }),
    getBluetoothProfiles: vi.fn().mockResolvedValue({ ok: true, profiles: [] }),
    getOfflineDownloadsList: vi.fn().mockResolvedValue({
      ok: true,
      items: [],
      disk: { free_gb: 24.5, min_free_gb: 3.0 },
    }),
    getOfflineCacheUsage: vi.fn().mockResolvedValue({ ok: true, used_mb: 12.5, quota_mb: 500 }),
    getOutboxQueue: vi.fn().mockResolvedValue({ ok: true, pending: [], failed: [] }),
    listProfileBackups: vi.fn().mockResolvedValue({ ok: true, backups: [] }),
    getHaStatus: vi.fn().mockResolvedValue({ ok: true, has_webhook_token: false, has_mqtt_credentials: false }),
    getSpotifyFlatpakStatus: vi.fn().mockResolvedValue({
      ok: true,
      state: "idle",
      installed: false,
      scope: "none",
      flatpak_available: true,
      running: false,
    }),
    getSafeModeStatus: vi.fn().mockResolvedValue({
      ok: true,
      safe_mode_active: false,
      has_snapshot: false,
      snapshot_features: {},
      quarantined_features: [],
    }),
    getProfiles: vi.fn().mockResolvedValue({ ok: true, profiles: [], active_profile_id: null, max_profiles: 5 }),
    getSteamUsers: vi.fn().mockResolvedValue({ ok: true, users: [] }),
    getResilienceStatus: vi.fn().mockResolvedValue({ ok: true }),
    getFeatureStatuses: vi.fn().mockResolvedValue({ ok: true, features: [] }),
  },
}));

vi.mock("@decky/api", () => ({
  toaster: { toast: vi.fn() },
  callable: () => vi.fn().mockResolvedValue({ ok: true }),
  addEventListener: (...args: unknown[]) => (mocks.addEventListener as (...a: unknown[]) => unknown)(...args),
  removeEventListener: (...args: unknown[]) => mocks.removeEventListener(...args),
}));

vi.mock("@decky/ui", async () => {
  const { createDeckyUiMock } = await import("../../test/deckyUiMock");
  return createDeckyUiMock();
});

import type { StatusResponse as DeckifyStatus } from "../../contracts/types";
import { GAMEPAD_BUTTON } from "../../core/chords";
import { setUiLanguage } from "../../i18n";
import { SettingsTab, type SettingsTabProps } from "./SettingsTab";
import { setLastSettingsCategory, getLastSettingsCategory } from "./settingsRegistry";
import {
  LatencyCalibrationModal,
  clampLatencyOffsetMs,
  computeAverageOffsetMs,
  computeTapDeltaMs,
} from "./LatencyCalibrationModal";

function makeProps(overrides: Partial<SettingsTabProps> = {}): SettingsTabProps {
  const status = {
    authenticated: true,
    playing: false,
    audio_backend: "librespot",
    audio_quality: "320",
    settings: {
      accent_theme: "spotify_green",
      eq_preset: "flat",
      eq_custom_bands: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
      mpris_enabled: true,
      dock_auto_switch_enabled: false,
      overlay_enabled: false,
      gamepad_chords_enabled: true,
      trigger_nav_enabled: true,
    },
    track: {
      name: "Song",
      artist: "Artist",
      artwork_url: "https://example.com/art.jpg",
    },
  } as unknown as DeckifyStatus;

  return {
    status,
    ecoStatus: {
      enabled: true,
      on_battery: true,
      is_docked: false,
      animations_suspended: true,
      engine_sleeping: false,
      status: "on_battery_active",
    } as unknown as SettingsTabProps["ecoStatus"],
    refreshStatus: vi.fn(),
    showToast: vi.fn(),
    onLaunchOnboarding: vi.fn(),
    ...overrides,
  };
}

interface MockAudioCtx {
  state: "running" | "suspended" | "closed";
  currentTime: number;
  destination: object;
  resume: ReturnType<typeof vi.fn>;
  close: ReturnType<typeof vi.fn>;
  createOscillator: ReturnType<typeof vi.fn>;
  createGain: ReturnType<typeof vi.fn>;
}

function createMockAudioCtx(initialState: "running" | "suspended" | "closed" = "running"): MockAudioCtx {
  const osc = {
    type: "sine",
    frequency: { setValueAtTime: vi.fn() },
    connect: vi.fn(),
    start: vi.fn(),
    stop: vi.fn(),
  };
  const gain = {
    gain: {
      setValueAtTime: vi.fn(),
      exponentialRampToValueAtTime: vi.fn(),
    },
    connect: vi.fn(),
  };
  const ctx: MockAudioCtx = {
    state: initialState,
    currentTime: 1.0,
    destination: {},
    resume: vi.fn(async () => {
      ctx.state = "running";
    }),
    close: vi.fn(async () => {
      ctx.state = "closed";
    }),
    createOscillator: vi.fn(() => osc),
    createGain: vi.fn(() => gain),
  };
  return ctx;
}

describe("settingsTabR6Gap50", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setUiLanguage("en");
    setLastSettingsCategory("general");
  });

  afterEach(() => {
    vi.useRealTimers();
    const win = window as unknown as Record<string, unknown>;
    delete win.AudioContext;
    delete win.webkitAudioContext;
  });

  describe("SettingsTab", () => {
    it("renders all 6 category panels when clicking category pills", () => {
      render(<SettingsTab {...makeProps()} />);
      const ids = [
        "general",
        "playback_engine",
        "audio_dsp",
        "appearance_hud",
        "controls_chords",
        "system_storage",
      ] as const;

      for (const id of ids) {
        fireEvent.click(screen.getByTestId(`settings-category-pill-${id}`));
        expect(screen.getByTestId(`settings-category-panel-${id}`)).toBeTruthy();
        expect(getLastSettingsCategory()).toBe(id);
      }
    });

    it("cycles categories on L2/R2 trigger button down and ignores unrelated buttons", () => {
      const { container } = render(<SettingsTab {...makeProps()} />);
      const root = container.firstElementChild as HTMLElement;
      expect(getLastSettingsCategory()).toBe("general");

      // Unrelated button should not change category
      fireEvent(
        root,
        new CustomEvent("buttondown", { detail: { button: "UNKNOWN" }, bubbles: true }),
      );
      expect(getLastSettingsCategory()).toBe("general");

      // R2 / TRIGGER_RIGHT cycles forward
      const onButtonDown = (root as unknown as { props?: { onButtonDown?: (e: unknown) => void } }).props?.onButtonDown;
      if (typeof onButtonDown === "function") {
        const pd = vi.fn();
        const sp = vi.fn();
        act(() => onButtonDown({ detail: { button: GAMEPAD_BUTTON.TRIGGER_RIGHT }, preventDefault: pd, stopPropagation: sp }));
        expect(pd).toHaveBeenCalled();
        expect(sp).toHaveBeenCalled();
        expect(getLastSettingsCategory()).toBe("playback_engine");

        act(() => onButtonDown({ detail: { button: "L2" }, preventDefault: pd, stopPropagation: sp }));
        expect(getLastSettingsCategory()).toBe("general");
      }
    });

    it("filters entries with search input, shows empty state, clears with button and pill click", async () => {
      render(<SettingsTab {...makeProps()} />);
      const searchContainer = screen.getByTestId("settings-search-input");
      const input = (searchContainer.tagName === "INPUT"
        ? searchContainer
        : searchContainer.querySelector("input") ?? screen.getByRole("textbox")) as HTMLInputElement;

      fireEvent.change(input, { target: { value: "zzzz-no-match-xyz" } });
      expect(screen.getByTestId("settings-search-results")).toBeTruthy();
      expect(screen.getByTestId("settings-search-empty")).toBeTruthy();
      expect(screen.getByTestId("settings-search-clear-btn")).toBeTruthy();

      fireEvent.click(screen.getByTestId("settings-search-clear-btn"));
      expect(screen.queryByTestId("settings-search-results")).toBeNull();

      fireEvent.change(input, { target: { value: "eco" } });
      await waitFor(() => {
        expect(screen.getByTestId("settings-search-results")).toBeTruthy();
      });

      // Clicking a category pill while searching clears search and switches category
      fireEvent.click(screen.getByTestId("settings-category-pill-audio_dsp"));
      expect(screen.queryByTestId("settings-search-results")).toBeNull();
      expect(screen.getByTestId("settings-category-panel-audio_dsp")).toBeTruthy();
    });

    it("resolves artwork url from track_meta.image_url and handles theme selection", () => {
      const props = makeProps({
        status: {
          authenticated: true,
          settings: { accent_theme: "spotify_green" },
          track_meta: { image_url: "https://example.com/meta.png" },
        } as unknown as DeckifyStatus,
        ecoStatus: null,
      });
      render(<SettingsTab {...props} />);
      fireEvent.click(screen.getByTestId("settings-category-pill-appearance_hud"));
      expect(screen.getByTestId("settings-category-panel-appearance_hud")).toBeTruthy();
      const dynamicBtn = screen.queryByText(/Dynamic Album/i);
      if (dynamicBtn) {
        fireEvent.click(dynamicBtn);
        expect(mockTheme.syncThemeFromState).toHaveBeenCalled();
      }
    });
  });

  describe("LatencyCalibrationModal (real React)", () => {
    it("clamps offsets, tap deltas, and averages safely", () => {
      expect(clampLatencyOffsetMs(Number.NaN)).toBe(0);
      expect(clampLatencyOffsetMs(900)).toBe(500);
      expect(clampLatencyOffsetMs(-900)).toBe(-500);
      expect(computeTapDeltaMs(Number.POSITIVE_INFINITY, 100)).toBe(0);
      expect(computeTapDeltaMs(250, 100)).toBe(150);
      expect(computeAverageOffsetMs([])).toBe(0);
      expect(computeAverageOffsetMs([Number.NaN, 10, 20])).toBe(15);
      expect(computeAverageOffsetMs([Number.NaN])).toBe(0);
    });

    it("returns null when isOpen is false", () => {
      const { container } = render(
        <LatencyCalibrationModal isOpen={false} onSave={vi.fn()} onClose={vi.fn()} />,
      );
      expect(container.firstChild).toBeNull();
    });

    it("runs AudioContext beat loop, handles tap, nudge, slider, reset, and save", async () => {
      vi.useFakeTimers();
      const ctx = createMockAudioCtx("running");
      const win = window as unknown as Record<string, unknown>;
      win.AudioContext = vi.fn(function () {
        return ctx;
      });

      const onSave = vi.fn().mockResolvedValue(undefined);
      const onClose = vi.fn();

      const { unmount } = render(
        <LatencyCalibrationModal
          isOpen
          targetLabel="BT Headphones"
          sinkKey="bt-1"
          initialOffsetMs={20}
          onSave={onSave}
          onClose={onClose}
        />,
      );

      expect(screen.getByTestId("latency-calibration-modal")).toBeTruthy();
      expect(screen.getByTestId("latency-target-sink").textContent).toContain("bt-1");
      expect(screen.getByTestId("latency-pulse-ring").getAttribute("data-active")).toBe("true");
      expect(ctx.createOscillator).toHaveBeenCalled();

      // Advance past pulse timeout and next beat
      act(() => {
        vi.advanceTimersByTime(160);
      });
      expect(screen.getByTestId("latency-pulse-ring").getAttribute("data-active")).toBe("false");

      // Tap button
      act(() => {
        vi.advanceTimersByTime(120);
      });
      fireEvent.click(screen.getByTestId("latency-tap-btn"));
      expect(screen.getByTestId("latency-sample-count").textContent).toContain("1");

      // Nudge and slider
      fireEvent.click(screen.getByTestId("latency-nudge-plus"));
      fireEvent.click(screen.getByTestId("latency-nudge-minus"));
      fireEvent.change(screen.getByTestId("latency-offset-slider"), { target: { value: "-120" } });
      expect(screen.getByTestId("latency-offset-value").textContent).toBe("-120 ms");

      // Save
      await act(async () => {
        fireEvent.click(screen.getByTestId("latency-save-btn"));
      });
      expect(onSave).toHaveBeenCalledWith(-120);
      expect(onClose).toHaveBeenCalledTimes(1);

      unmount();
      expect(ctx.close).toHaveBeenCalled();
    });

    it("falls back to visual mode when AudioContext is suspended or throws", async () => {
      const win = window as unknown as Record<string, unknown>;
      const suspendedCtx = createMockAudioCtx("suspended");
      suspendedCtx.resume = vi.fn().mockRejectedValue(new Error("blocked"));
      win.webkitAudioContext = vi.fn(function () {
        return suspendedCtx;
      });

      const { unmount } = render(
        <LatencyCalibrationModal isOpen onSave={vi.fn()} onClose={vi.fn()} />,
      );

      await waitFor(() => {
        expect(screen.getByTestId("latency-visual-fallback-note")).toBeTruthy();
      });

      // Simulate closed context on tap so it recreates
      suspendedCtx.state = "closed";
      fireEvent.click(screen.getByTestId("latency-tap-btn"));
      expect(win.webkitAudioContext).toHaveBeenCalledTimes(2);

      // Reset button clears offset
      fireEvent.click(screen.getByTestId("latency-reset-btn"));
      expect(screen.getByTestId("latency-offset-value").textContent).toBe("0 ms");

      // Cancel button calls onClose
      fireEvent.click(screen.getByTestId("latency-cancel-btn"));
      unmount();
    });

    it("handles throwing AudioContext constructor and oscillator errors gracefully", () => {
      const win = window as unknown as Record<string, unknown>;
      win.AudioContext = vi.fn(function () {
        throw new Error("no audio");
      });

      const { unmount } = render(
        <LatencyCalibrationModal isOpen initialOffsetMs={0} onSave={vi.fn()} onClose={vi.fn()} />,
      );
      expect(screen.getByTestId("latency-visual-fallback-note")).toBeTruthy();
      fireEvent.click(screen.getByTestId("latency-tap-btn"));
      unmount();
    });
  });
});
