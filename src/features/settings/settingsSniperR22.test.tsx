import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import type { StatusResponse } from "../../contracts/types";
import { DEFAULT_CHORD_BINDINGS, GAMEPAD_BUTTON } from "../../core/chords";

vi.mock("@decky/ui", async () => {
  const { createDeckyUiMock } = await import("../../test/deckyUiMock");
  return createDeckyUiMock();
});

vi.mock("@decky/api", () => ({
  toaster: { toast: vi.fn() },
  callable: () => async () => ({}),
  addEventListener: vi.fn((_event: string, fn: (...args: unknown[]) => void) => fn),
  removeEventListener: vi.fn(),
}));

const mockRpc = vi.hoisted(() => ({
  setSetting: vi.fn(),
  setEqBands: vi.fn(),
  setEqPreamp: vi.fn(),
  setAudioSink: vi.fn(),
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

import { ChordBindingsCard } from "./ChordBindingsCard";
import {
  useSettingsEqState,
  renderAudiophileFeaturesCard,
  renderSmartDuckingCard,
} from "./settingsAudioCards";
import { LatencyCalibrationModal, BEAT_INTERVAL_MS } from "./LatencyCalibrationModal";

const tStub = ((key: string, params?: Record<string, unknown>) =>
  params ? `${key}:${JSON.stringify(params)}` : key) as Parameters<
  typeof renderAudiophileFeaturesCard
>[0]["t"];

describe("settingsSniperR22", () => {
  let origDateNow: typeof Date.now;
  let origAudioContext: unknown;
  let origWebkitAudioContext: unknown;
  let origGamepadNavTree: unknown;
  let origFocusNavController: unknown;

  beforeEach(() => {
    vi.clearAllMocks();
    origDateNow = Date.now;
    const win = window as unknown as Record<string, unknown>;
    origAudioContext = win.AudioContext;
    origWebkitAudioContext = win.webkitAudioContext;
    origGamepadNavTree = win.GamepadNavTree;
    origFocusNavController = win.FocusNavController;

    delete win.GamepadNavTree;
    delete win.FocusNavController;
    mockRpc.setSetting.mockResolvedValue({ ok: true });
    mockRpc.setEqBands.mockResolvedValue({ ok: true });
    mockRpc.setEqPreamp.mockResolvedValue({ ok: true });
    mockRpc.setAudioSink.mockResolvedValue({ ok: true });
  });

  afterEach(() => {
    Date.now = origDateNow;
    vi.useRealTimers();
    const win = window as unknown as Record<string, unknown>;
    if (origAudioContext === undefined) delete win.AudioContext;
    else win.AudioContext = origAudioContext;
    if (origWebkitAudioContext === undefined) delete win.webkitAudioContext;
    else win.webkitAudioContext = origWebkitAudioContext;
    if (origGamepadNavTree === undefined) delete win.GamepadNavTree;
    else win.GamepadNavTree = origGamepadNavTree;
    if (origFocusNavController === undefined) delete win.FocusNavController;
    else win.FocusNavController = origFocusNavController;
    vi.restoreAllMocks();
  });

  describe("ChordBindingsCard gaps", () => {
    it("falls back to FocusNavController when GamepadNavTree is absent and handles timeout with held buttons", () => {
      vi.useFakeTimers();
      let downCb: ((btn: number) => void) | null = null;
      const win = window as unknown as Record<string, unknown>;
      win.FocusNavController = {
        m_rgGamepadInputSources: [
          {
            RegisterForGamepadButtonDown: (cb: (btn: number) => void) => {
              downCb = cb;
              return vi.fn();
            },
            RegisterForGamepadButtonUp: () => vi.fn(),
          },
        ],
      };

      const onSaveBindings = vi.fn().mockResolvedValue(true);
      render(
        <ChordBindingsCard
          silentBannerEnabled={false}
          chordsEnabled={true}
          bindings={DEFAULT_CHORD_BINDINGS}
          onToggleSilentBanner={vi.fn()}
          onSaveBindings={onSaveBindings}
        />,
      );

      // Start recording on first action
      const recordButtons = screen.getAllByText("Record Chord");
      fireEvent.click(recordButtons[0]);
      expect(downCb).not.toBeNull();

      // Press a button (without releasing) so peakSet.size > 0 when timeout fires
      act(() => {
        downCb?.(GAMEPAD_BUTTON.REAR_LEFT_UPPER);
      });

      // Advance past 5s: countdown hits prev === 1 branch (line 169) and timeout sees hadButtons === true (line 174)
      act(() => {
        vi.advanceTimersByTime(5000);
      });

      expect(screen.queryByText("No buttons detected — recording cancelled.")).toBeNull();
      expect(screen.getAllByText("Record Chord").length).toBeGreaterThan(0);
    });

    it("handles gamepad input source missing RegisterForGamepadButtonDown and RegisterForGamepadButtonUp", () => {
      vi.useFakeTimers();
      const win = window as unknown as Record<string, unknown>;
      win.FocusNavController = {
        m_rgGamepadInputSources: [{}],
      };

      render(
        <ChordBindingsCard
          silentBannerEnabled={false}
          chordsEnabled={true}
          bindings={DEFAULT_CHORD_BINDINGS}
          onToggleSilentBanner={vi.fn()}
          onSaveBindings={vi.fn()}
        />,
      );

      const recordButtons = screen.getAllByText("Record Chord");
      fireEvent.click(recordButtons[0]);
      expect(screen.getByText("Cancel Recording")).toBeTruthy();

      act(() => {
        vi.advanceTimersByTime(5000);
      });

      expect(screen.getByText("No buttons detected — recording cancelled.")).toBeTruthy();
    });
  });

  describe("settingsAudioCards gaps", () => {
    it("covers initial unknown EQ preset fallback and syncFromSettings custom preset branch", () => {
      const showToast = vi.fn();
      const refreshStatus = vi.fn();
      const initialStatus = {
        settings: { eq_preset: "nonexistent_preset" },
      } as unknown as StatusResponse;

      const { result } = renderHook(() =>
        useSettingsEqState(initialStatus, showToast, refreshStatus),
      );

      // Line 71: unknown preset falls back to EQ_PRESET_CURVES.flat (all zeros)
      expect(result.current.localBands.every((b) => b === 0)).toBe(true);

      // Line 55: syncFromSettings with eq_preset === "custom" uses nextCustom
      const customBands = [1, 2, 3, 4, 5, 4, 3, 2, 1, 0];
      act(() => {
        result.current.syncFromSettings({
          eq_preset: "custom",
          eq_custom_bands: customBands,
          eq_preamp_mode: "auto",
          eq_preamp_db: 0,
        });
      });
      expect(result.current.localEqPreset).toBe("custom");
      expect(result.current.localBands).toEqual(customBands);
    });

    it("covers Volume Normalisation toggle off branch and onClick handler", async () => {
      const showToast = vi.fn();
      const refreshStatus = vi.fn();
      const status = {
        settings: { normalisation: false },
      } as unknown as StatusResponse;

      render(
        <div>
          {renderAudiophileFeaturesCard({
            t: tStub,
            status,
            localSettings: {},
            audioBackend: "librespot",
            updateSetting: vi.fn(),
            showToast,
            refreshStatus,
          })}
        </div>,
      );

      fireEvent.click(screen.getByText("Volume Normalisation"));
      await waitFor(() => {
        expect(mockRpc.setSetting).toHaveBeenCalledWith("normalisation", true);
        expect(showToast).toHaveBeenCalledWith("Volume Normalisation enabled");
      });
      expect(refreshStatus).toHaveBeenCalled();
    });

    it("covers SmartDuckingCard enabling overlay auto-mute and cutscene auto-pause toasts", async () => {
      const showToast = vi.fn();
      const updateSetting = vi.fn().mockResolvedValue(undefined);
      const status = {
        settings: {
          auto_mute_on_overlay: false,
          cutscene_auto_pause_enabled: false,
        },
      } as unknown as StatusResponse;

      render(
        <div>
          {renderSmartDuckingCard({
            status,
            localSettings: {},
            updateSetting,
            showToast,
            t: tStub,
          })}
        </div>,
      );

      const overlayToggle = screen.getByTestId("overlay-auto-mute-toggle");
      fireEvent.click(overlayToggle.querySelector("button, [role='button'], div") ?? overlayToggle);
      fireEvent.click(screen.getByText("audioDsp.overlayAutoMuteToggle"));
      fireEvent.click(screen.getByText("audioDsp.cutsceneEnabledToggle"));

      await waitFor(() => {
        expect(showToast).toHaveBeenCalledWith("Overlay auto-mute enabled");
        expect(showToast).toHaveBeenCalledWith("Cutscene auto-pause enabled");
      });
    });
  });

  describe("LatencyCalibrationModal gaps", () => {
    it("handles playClickTone error gracefully and snaps tap delta to nextBeat when closer", async () => {
      let currentNow = 10_000;
      vi.spyOn(performance, "now").mockImplementation(() => currentNow);
      Date.now = () => currentNow;

      const win = window as unknown as Record<string, unknown>;
      win.AudioContext = class MockThrowingAudioContext {
        state = "running";
        currentTime = 0;
        destination = {};
        createOscillator() {
          throw new Error("oscillator boom");
        }
        createGain() {
          return {
            gain: { setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() },
            connect: vi.fn(),
          };
        }
        close() {
          this.state = "closed";
          return Promise.resolve();
        }
      };

      const onSave = vi.fn().mockResolvedValue(undefined);
      const onClose = vi.fn();
      render(
        <LatencyCalibrationModal
          isOpen={true}
          sinkKey="test-sink"
          initialOffsetMs={0}
          onSave={onSave}
          onClose={onClose}
        />,
      );

      // Visual fallback note should be shown because playClickTone threw and returned false
      expect(screen.getByTestId("latency-visual-fallback-note")).toBeTruthy();

      // Advance past midpoint of beat interval so nextBeat is closer than prevBeat (line 148)
      currentNow += BEAT_INTERVAL_MS - 100;
      fireEvent.click(screen.getByTestId("latency-tap-btn"));

      await waitFor(() => {
        expect(screen.getByTestId("latency-offset-value").textContent).toBe("-100 ms");
      });
    });
  });
});
