import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import type {
  ActiveGameOverrideInfo,
  AudioSinkInfo,
  BluetoothAudioProfile,
  FeatureStatus,
  StatusResponse,
} from "../../contracts/types";
import type { useSettingsTabController } from "./settingsCards";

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
  setEqBands: vi.fn(),
  setEqPreamp: vi.fn(),
  setAudioSink: vi.fn(),
  exportDiagnosticsZip: vi.fn(),
  factoryReset: vi.fn(),
  getSafeModeStatus: vi.fn(),
  runSafeModeDiagnostics: vi.fn(),
  activateSafeMode: vi.fn(),
  restoreSafeModeSnapshot: vi.fn(),
  getStorageUsage: vi.fn(),
  clearImageCache: vi.fn(),
  clearLyricsCache: vi.fn(),
  clearSpotifyCache: vi.fn(),
  clearAllCache: vi.fn(),
  deleteVoiceModel: vi.fn(),
  getSpotifyFlatpakStatus: vi.fn(),
  startSpotifyFlatpakInstall: vi.fn(),
  cancelSpotifyFlatpakInstall: vi.fn(),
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
  renderAudioSinksCard,
  renderAudiophileFeaturesCard,
  renderBluetoothProfilesCard,
  renderEqualizerOverrideBanner,
  renderEqualizerSettingsCard,
  renderNormalisationDetails,
  renderSmartDuckingCard,
  useSettingsEqState,
} from "./settingsAudioCards";
import { PrivacyDiagnosticsCard } from "./PrivacyDiagnosticsCard";
import { SafeModeRecoveryCard } from "./SafeModeRecoveryCard";
import {
  StorageDashboardCard,
  formatStorageBytes,
  normalizeVoiceModelId,
} from "./StorageDashboardCard";
import {
  FlatpakInstallerCard,
  PlaybackEngineCategory,
  buildPlaybackEngineEntries,
} from "./PlaybackEngineCategory";
import { setUiLanguage } from "../../i18n";

const mockT = (key: string, params?: Record<string, string | number>) =>
  params ? `${key}:${JSON.stringify(params)}` : key;

const STABLE_EMPTY_SINKS: AudioSinkInfo[] = [];
const STABLE_EMPTY_PROFILES: BluetoothAudioProfile[] = [];
const STABLE_FEATURE_STATUSES: FeatureStatus[] = [
  { feature_id: "lyrics", enabled: true, quarantined: false } as unknown as FeatureStatus,
  { feature_id: "canvas", enabled: false, quarantined: true } as unknown as FeatureStatus,
  { feature_id: "sleep_timer", enabled: false, quarantined: false } as unknown as FeatureStatus,
];

function emitEvent(name: string, payload: unknown) {
  const listeners = mockEventListeners.get(name);
  if (!listeners) return;
  for (const cb of Array.from(listeners)) {
    cb(payload);
  }
}

function makeStatus(overrides?: Record<string, unknown>): StatusResponse {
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

function makeController(overrides?: Record<string, unknown>) {
  return {
    localSettings: {},
    officialClientStatus: null,
    checkOfficialClient: vi.fn(),
    updateSetting: vi.fn().mockResolvedValue(undefined),
    liveMprisStatus: null,
    effectiveFeatureStatuses: [],
    ...overrides,
  } as unknown as ReturnType<typeof useSettingsTabController>;
}

let fakeNow = 10_000;

beforeEach(() => {
  vi.clearAllMocks();
  mockEventListeners.clear();
  setUiLanguage("en");
  fakeNow = 10_000;
  vi.spyOn(Date, "now").mockImplementation(() => {
    fakeNow += 150;
    return fakeNow;
  });
  mockRpc.setSetting.mockResolvedValue({ ok: true });
  mockRpc.setEqBands.mockResolvedValue({ ok: true });
  mockRpc.setEqPreamp.mockResolvedValue({ ok: true });
  mockRpc.setAudioSink.mockResolvedValue({ ok: true });
  mockRpc.exportDiagnosticsZip.mockResolvedValue({ ok: true, path: "/tmp/diag.zip", size_bytes: 100, manifest: ["a.log"] });
  mockRpc.factoryReset.mockResolvedValue({ ok: true });
  mockRpc.getSafeModeStatus.mockResolvedValue({ ok: true, safe_mode_active: false, has_snapshot: false });
  mockRpc.runSafeModeDiagnostics.mockResolvedValue({ ok: true, checks: [], failing_features: [] });
  mockRpc.activateSafeMode.mockResolvedValue({ ok: true });
  mockRpc.restoreSafeModeSnapshot.mockResolvedValue({ ok: true });
  mockRpc.getStorageUsage.mockResolvedValue({ ok: true, image_cache: { bytes: 0, files: 0 } });
  mockRpc.clearImageCache.mockResolvedValue({ ok: true, freed_bytes: 512 });
  mockRpc.clearLyricsCache.mockResolvedValue({ ok: true, freed_bytes: 256 });
  mockRpc.clearSpotifyCache.mockResolvedValue({ ok: true, freed_bytes: 1024 });
  mockRpc.clearAllCache.mockResolvedValue({ ok: true, freed_bytes: 2048 });
  mockRpc.deleteVoiceModel.mockResolvedValue({ ok: true, freed_bytes: 4096 });
  mockRpc.getSpotifyFlatpakStatus.mockResolvedValue({ ok: true, state: "idle", installed: false, flatpak_available: true, running: false });
  mockRpc.startSpotifyFlatpakInstall.mockResolvedValue({ ok: true });
  mockRpc.cancelSpotifyFlatpakInstall.mockResolvedValue({ ok: true });
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("settingsAudioCards", () => {
  it("handles useSettingsEqState init edge cases, syncFromSettings, preset/band/preamp ok & failure", async () => {
    const showToast = vi.fn();
    const refreshStatus = vi.fn();
    const initStatus = makeStatus({
      settings: { eq_preset: "custom", eq_custom_bands: [1, 2, 0, 0, 0, 0, 0, 0, 0, 0], eq_preamp_mode: "manual", eq_preamp_db: "bad" },
    });
    const { result } = renderHook(() => useSettingsEqState(initStatus, showToast, refreshStatus));
    expect(result.current.localEqPreset).toBe("custom");
    expect(result.current.preampMode).toBe("manual");
    expect(result.current.preampDb).toBe(0);

    // Sync with valid preset and non-finite db
    act(() => {
      result.current.syncFromSettings({ eq_preset: "bass", eq_preamp_mode: "auto", eq_preamp_db: "NaN" });
    });
    expect(result.current.localEqPreset).toBe("bass");
    // Same signature early return
    act(() => {
      result.current.syncFromSettings({ eq_preset: "bass", eq_preamp_mode: "auto", eq_preamp_db: "NaN" });
    });
    // Sync with unknown preset falls back to flat
    act(() => {
      result.current.syncFromSettings({ eq_preset: "unknown_curve", eq_preamp_mode: "manual", eq_preamp_db: 10 });
    });
    expect(result.current.preampDb).toBe(6);

    // Band change failure + success
    mockRpc.setEqBands.mockResolvedValueOnce({ ok: false });
    await act(async () => {
      result.current.handleBandChange(0, 20);
      await new Promise((r) => setTimeout(r, 150));
    });
    expect(showToast).toHaveBeenCalledWith(expect.stringContaining("Equalizer engine unavailable"));
    // Dirty window skips sync
    act(() => {
      result.current.syncFromSettings({ eq_preset: "flat" });
    });
    expect(result.current.localEqPreset).toBe("custom");

    // Select custom & preset failure/success
    mockRpc.setSetting.mockResolvedValueOnce({ ok: false });
    await act(async () => {
      await result.current.handleSelectPreset({ id: "custom", label: "Custom" });
    });
    expect(showToast).toHaveBeenCalledWith(expect.stringContaining("Equalizer engine unavailable"));
    await act(async () => {
      await result.current.handleSelectPreset({ id: "flat", label: "Flat" });
    });
    expect(refreshStatus).toHaveBeenCalled();

    // Preamp mode & db failure/success
    mockRpc.setEqPreamp.mockResolvedValueOnce({ ok: false }).mockResolvedValueOnce({ ok: true });
    await act(async () => {
      await result.current.handlePreampModeChange("auto");
    });
    expect(showToast).toHaveBeenCalledWith("Equalizer engine unavailable — preamp not saved");
    await act(async () => {
      result.current.handlePreampDbChange(-15);
      await new Promise((r) => setTimeout(r, 150));
    });
    expect(result.current.preampDb).toBe(-12);
    mockRpc.setEqPreamp.mockResolvedValueOnce({ ok: false });
    await act(async () => {
      result.current.handlePreampDbChange(2);
      await new Promise((r) => setTimeout(r, 150));
    });
    expect(showToast).toHaveBeenCalledTimes(5);
  });

  it("renders audiophile card, normalisation details, and override banner fallbacks", async () => {
    const updateSetting = vi.fn().mockResolvedValue(undefined);
    const showToast = vi.fn();
    const refreshStatus = vi.fn();
    const { rerender } = render(
      <>
        {renderAudiophileFeaturesCard({
          t: mockT, status: makeStatus({ settings: { normalisation: true, bit_perfect_clock: false } }),
          localSettings: {}, audioBackend: "librespot", updateSetting, showToast, refreshStatus,
        })}
        {renderEqualizerOverrideBanner({
          liveGameOverride: { app_id: "42", app_name: "", eq_preset: "custom_x" } as unknown as ActiveGameOverrideInfo,
        })}
      </>,
    );
    expect(screen.getByText(/App 42/)).toBeTruthy();
    expect(screen.getByText(/the active game/)).toBeTruthy();
    fireEvent.click(screen.getByText("Bit-Perfect Output Clock"));
    await waitFor(() => expect(mockRpc.setSetting).toHaveBeenCalledWith("bit_perfect_clock", true));
    expect(showToast).toHaveBeenCalledWith("Bit-Perfect Clock enabled");
    fireEvent.click(screen.getByText("Gapless Playback"));
    await waitFor(() => expect(showToast).toHaveBeenCalledWith("Gapless playback disabled"));
    fireEvent.click(screen.getByText("+3 dB"));
    await waitFor(() => expect(showToast).toHaveBeenCalledWith("Pre-gain: +3 dB"));
    fireEvent.click(screen.getByText("0 dB"));
    await waitFor(() => expect(showToast).toHaveBeenCalledWith("Pre-gain: 0 dB"));
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "album" } });
    expect(updateSetting).toHaveBeenCalledWith("normalisation_gain_type", "album");

    rerender(
      renderNormalisationDetails({
        t: mockT, preGain: 3, localSettings: {}, remoteSettings: undefined, updateSetting, showToast, refreshStatus,
      }) as React.ReactElement,
    );
    expect(screen.getByText("+6 dB")).toBeTruthy();
  });

  it("renders equalizer card with default optional args, preamp modes, clip warning, and tv_soundbar", () => {
    const onSelectPreset = vi.fn();
    const onBandChange = vi.fn();
    const onPreampModeChange = vi.fn();
    const onPreampDbChange = vi.fn();
    const { rerender } = render(
      renderEqualizerSettingsCard({
        localEqPreset: "flat", localBands: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
        liveGameOverride: null, onSelectPreset, onBandChange, hasAcp5x: false,
      }) as React.ReactElement,
    );
    expect(screen.getByText("Bypass (0.0 dB)")).toBeTruthy();
    fireEvent.click(screen.getByTestId("eq-preamp-mode-manual"));
    fireEvent.change(screen.getByLabelText(/Preamp Gain/), { target: { value: "3" } });

    rerender(
      renderEqualizerSettingsCard({
        localEqPreset: "bass", localBands: [4, 0, 0, 0, 0, 0, 0, 0, 0, 0],
        liveGameOverride: { app_id: "10", app_name: "Portal", eq_preset: "flat" } as unknown as ActiveGameOverrideInfo,
        onSelectPreset, onBandChange, hasAcp5x: true,
        preampMode: "manual", preampDb: 2, onPreampModeChange, onPreampDbChange, t: mockT,
      }) as React.ReactElement,
    );
    expect(screen.getByTestId("eq-clip-warning")).toBeTruthy();
    expect(screen.getByText("Preamp: +2.0 dB")).toBeTruthy();
    fireEvent.click(screen.getByTestId("eq-preamp-mode-auto"));
    expect(onPreampModeChange).toHaveBeenCalledWith("auto");
    fireEvent.change(screen.getByLabelText(/audioDsp\.preampDbLabel/), { target: { value: "1.2" } });
    expect(onPreampDbChange).toHaveBeenCalledWith(1);
    fireEvent.click(screen.getByText(/presetTvSoundbar/i));
    expect(onSelectPreset).toHaveBeenCalled();
  });

  it("renders audio sinks, bluetooth profiles, and smart ducking fallbacks without t", async () => {
    const loadAudioSinks = vi.fn().mockResolvedValue(undefined);
    const refreshStatus = vi.fn();
    const showToast = vi.fn();
    const updateSetting = vi.fn().mockResolvedValue(undefined);
    const onSaveCurrent = vi.fn();
    const onDelete = vi.fn();
    const onCalibrateProfile = vi.fn();
    const sinks: AudioSinkInfo[] = [
      { name: "bluez_output.AA", description: "", is_default: false, is_active: true },
      { name: "alsa_speaker", description: "Speakers", is_default: true },
    ] as unknown as AudioSinkInfo[];
    const profiles: BluetoothAudioProfile[] = [
      { prefix: "bluez_output.AA", display_name: "", target_volume: 75, eq_preamp_db: -1.5, latency_offset_ms: 40 },
      { prefix: "bluez_output.BB", display_name: "AirPods", latency_offset_ms: -20 },
    ] as unknown as BluetoothAudioProfile[];

    const { rerender } = render(
      <>
        {renderAudioSinksCard({ audioSinks: sinks, loadAudioSinks, refreshStatus, showToast })}
        {renderBluetoothProfilesCard({ profiles, audioSinks: sinks, onSaveCurrent, onDelete, onCalibrateProfile, showToast })}
        {renderSmartDuckingCard({
          status: makeStatus({ settings: { auto_mute_on_overlay: true, cutscene_auto_pause_enabled: true, cutscene_action: "duck" } }),
          localSettings: {}, updateSetting, showToast,
        })}
      </>,
    );
    mockRpc.setAudioSink.mockResolvedValueOnce({ ok: false });
    fireEvent.click(screen.getAllByText("bluez_output.AA")[0]);
    await waitFor(() => expect(showToast).toHaveBeenCalledWith("Failed to switch audio output"));
    fireEvent.click(screen.getByText("Speakers"));
    await waitFor(() => expect(showToast).toHaveBeenCalledWith("Output set to Speakers"));

    fireEvent.click(screen.getByTestId("bt-profile-save-current"));
    expect(onSaveCurrent).toHaveBeenCalledWith("bluez_output.AA", "bluez_output.AA");
    fireEvent.click(screen.getByTestId("bt-profile-calibrate-bluez_output.AA"));
    expect(onCalibrateProfile).toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("bt-profile-delete-bluez_output.AA"));
    expect(onDelete).toHaveBeenCalledWith("bluez_output.AA");

    fireEvent.click(screen.getByText("Pause / Resume"));
    fireEvent.click(screen.getByText("Pause"));
    fireEvent.click(screen.getByText("Strong Duck"));
    fireEvent.change(screen.getByLabelText("Dialogue Threshold (dB)"), { target: { value: "-30" } });
    fireEvent.change(screen.getByLabelText("Hold Duration (ms)"), { target: { value: "2000" } });
    fireEvent.change(screen.getByLabelText("Auto-Resume Quiet Window (ms)"), { target: { value: "4000" } });
    fireEvent.change(screen.getByLabelText("Duck Attenuation (%)"), { target: { value: "70" } });
    fireEvent.click(screen.getByText("Auto-mute music when Steam Overlay opens"));
    fireEvent.click(screen.getByText("Auto-pause or duck music during cutscenes"));
    await waitFor(() => expect(updateSetting).toHaveBeenCalledWith("cutscene_duck_pct", 70));

    rerender(
      renderBluetoothProfilesCard({
        profiles: STABLE_EMPTY_PROFILES, audioSinks: STABLE_EMPTY_SINKS,
        onSaveCurrent, onDelete, onCalibrateProfile, showToast, t: mockT,
      }) as React.ReactElement,
    );
    fireEvent.click(screen.getByTestId("bt-profile-save-current"));
    expect(showToast).toHaveBeenCalledWith("audioDsp.btProfilesNoBtSink");
  });
});

describe("PrivacyDiagnosticsCard", () => {
  it("guards concurrent export/reset, handles non-Escape key, rAF focus, and error alongside result", async () => {
    const rafCb: FrameRequestCallback[] = [];
    vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb) => {
      rafCb.push(cb);
      return 1;
    });
    vi.spyOn(window, "cancelAnimationFrame").mockImplementation(() => undefined);

    let resolveExport!: (v: unknown) => void;
    mockRpc.exportDiagnosticsZip.mockReturnValueOnce(new Promise((r) => { resolveExport = r; }));
    const refreshStatus = vi.fn();
    const showToast = vi.fn();

    render(<PrivacyDiagnosticsCard refreshStatus={refreshStatus} showToast={showToast} />);
    const exportBtn = screen.getByTestId("export-diagnostics-zip-btn");
    fireEvent.click(exportBtn);
    expect(exportBtn.textContent).toContain("Exporting...");
    // Concurrent click ignored
    fireEvent.click(exportBtn);
    expect(mockRpc.exportDiagnosticsZip).toHaveBeenCalledTimes(1);
    await act(async () => {
      resolveExport({ ok: true, path: "/tmp/ok.zip", size_bytes: 42, manifest: ["m.json"] });
    });
    expect(screen.getByTestId("diagnostics-zip-result")).toBeTruthy();

    // Open modal, invoke rAF focus, ignore non-Escape key
    fireEvent.click(screen.getByTestId("open-factory-reset-btn"));
    act(() => {
      rafCb.forEach((cb) => cb(0));
    });
    fireEvent.keyDown(window, { key: "Enter" });
    expect(screen.getByTestId("factory-reset-confirm-modal")).toBeTruthy();

    // Fail factory reset without error message -> shows error alongside diagResult
    mockRpc.factoryReset.mockResolvedValueOnce({ ok: false });
    await act(async () => {
      fireEvent.click(screen.getByTestId("confirm-factory-reset-btn"));
    });
    expect(screen.getByTestId("privacy-diagnostics-error").textContent).toBe("Factory reset failed");
    expect(screen.getByTestId("diagnostics-zip-result")).toBeTruthy();
  });
});

describe("SafeModeRecoveryCard", () => {
  it("handles check labels, status badges, failing/healthy flows, errors, and non-ok RPCs", async () => {
    const showToast = vi.fn();
    const refreshStatus = vi.fn();
    mockRpc.getSafeModeStatus.mockRejectedValueOnce(new Error("offline"));
    mockRpc.runSafeModeDiagnostics.mockResolvedValueOnce({
      ok: true,
      safe_mode_active: true,
      has_snapshot: true,
      checks: [
        { id: "feature_registry", status: "pass", detail: "ok" },
        { id: "cdp_9229", status: "warn", detail: "slow" },
        { id: "pipewire", status: "fail", detail: "down" },
        { id: "sqlite_settings", status: "pass" },
        { id: "log_tail", status: "warn" },
        { id: "custom_check", name: "Custom", status: "pass" },
        { id: "fallback_id", status: "pass" },
      ],
      failing_features: ["lyrics"],
    });

    const { unmount } = render(
      <SafeModeRecoveryCard
        featureStatuses={STABLE_FEATURE_STATUSES}
        refreshStatus={refreshStatus}
        showToast={showToast}
      />,
    );
    fireEvent.click(screen.getByTestId("safe-mode-run-diagnostics-btn"));
    await waitFor(() => expect(screen.getByTestId("safe-mode-failing-panel")).toBeTruthy());
    expect(screen.getByTestId("safe-mode-check-custom_check").textContent).toContain("Custom");
    expect(screen.getByTestId("safe-mode-check-fallback_id").textContent).toContain("fallback_id");

    // Failing panel prepare -> cancel -> prepare -> confirm (error path)
    fireEvent.click(screen.getByTestId("safe-mode-prepare-disable-btn"));
    fireEvent.click(screen.getByTestId("safe-mode-cancel-disable-btn"));
    fireEvent.click(screen.getByTestId("safe-mode-prepare-disable-btn"));
    mockRpc.activateSafeMode.mockResolvedValueOnce({ ok: false });
    await act(async () => {
      fireEvent.click(screen.getByTestId("safe-mode-confirm-disable-btn"));
    });
    expect(screen.getByTestId("safe-mode-error").textContent).toBe("Failed to activate Safe Mode");

    // Restore snapshot error (non-Error throw) + success
    mockRpc.restoreSafeModeSnapshot.mockRejectedValueOnce("raw-err");
    await act(async () => {
      fireEvent.click(screen.getByTestId("safe-mode-restore-btn"));
    });
    expect(screen.getByTestId("safe-mode-error").textContent).toBe("raw-err");
    mockRpc.restoreSafeModeSnapshot.mockResolvedValueOnce({ ok: false });
    await act(async () => {
      fireEvent.click(screen.getByTestId("safe-mode-restore-btn"));
    });
    expect(screen.getByTestId("safe-mode-error").textContent).toBe("Failed to restore snapshot");
    mockRpc.restoreSafeModeSnapshot.mockResolvedValueOnce({ ok: true });
    await act(async () => {
      fireEvent.click(screen.getByTestId("safe-mode-restore-btn"));
    });
    expect(showToast).toHaveBeenCalledWith(expect.stringMatching(/restored/i));
    unmount();

    // Healthy panel + override flow + diagnostics error
    mockRpc.getSafeModeStatus.mockResolvedValueOnce({ ok: false });
    mockRpc.runSafeModeDiagnostics.mockResolvedValueOnce({ ok: false });
    render(<SafeModeRecoveryCard showToast={showToast} />);
    fireEvent.click(screen.getByTestId("safe-mode-run-diagnostics-btn"));
    await waitFor(() => expect(screen.getByTestId("safe-mode-error").textContent).toBe("Diagnostics failed"));

    mockRpc.runSafeModeDiagnostics.mockResolvedValueOnce({ ok: true });
    fireEvent.click(screen.getByTestId("safe-mode-run-diagnostics-btn"));
    await waitFor(() => expect(screen.getByTestId("safe-mode-healthy-panel")).toBeTruthy());
    fireEvent.click(screen.getByTestId("safe-mode-override-toggle-btn"));
    expect(screen.getByTestId("safe-mode-override-section")).toBeTruthy();

    // Re-render with features to exercise toggle/confirm override
    mockRpc.runSafeModeDiagnostics.mockResolvedValueOnce({ ok: true, checks: [], failing_features: [] });
    render(<SafeModeRecoveryCard featureStatuses={STABLE_FEATURE_STATUSES} showToast={showToast} />);
    const diagBtns = screen.getAllByTestId("safe-mode-run-diagnostics-btn");
    fireEvent.click(diagBtns[1]);
    await waitFor(() => expect(screen.getAllByTestId("safe-mode-override-toggle-btn").length).toBe(2));
    fireEvent.click(screen.getAllByTestId("safe-mode-override-toggle-btn")[1]);
    fireEvent.click(screen.getByTestId("safe-mode-override-opt-lyrics"));
    // Deselect then reselect
    fireEvent.click(screen.getByTestId("safe-mode-override-opt-lyrics"));
    fireEvent.click(screen.getByTestId("safe-mode-override-opt-lyrics"));
    fireEvent.click(screen.getByTestId("safe-mode-override-prepare-btn"));
    fireEvent.click(screen.getByTestId("safe-mode-override-cancel-btn"));
    fireEvent.click(screen.getByTestId("safe-mode-override-prepare-btn"));
    await act(async () => {
      fireEvent.click(screen.getByTestId("safe-mode-override-confirm-btn"));
    });
    expect(mockRpc.activateSafeMode).toHaveBeenCalledWith(["lyrics"], true);
  });
});

describe("StorageDashboardCard", () => {
  it("formats storage bytes and normalizes voice model ids", () => {
    expect(formatStorageBytes(NaN)).toBe("0 B");
    expect(formatStorageBytes(512)).toBe("512 B");
    expect(formatStorageBytes(2048)).toBe("2 KB");
    expect(formatStorageBytes(2 * 1024 ** 2)).toBe("2.0 MB");
    expect(formatStorageBytes(3 * 1024 ** 3)).toBe("3.00 GB");
    expect(normalizeVoiceModelId("ggml-base.bin")).toBe("base");
    expect(normalizeVoiceModelId("SMALL")).toBe("small");
    expect(normalizeVoiceModelId("invalid")).toBeNull();
  });

  it("loads usage, renders profile breakdown, handles clear actions, modals, and errors", async () => {
    const showToast = vi.fn();
    vi.spyOn(console, "debug").mockImplementation(() => undefined);
    mockRpc.getStorageUsage.mockResolvedValueOnce({
      ok: true,
      image_cache: { bytes: 1024, files: 2 },
      lyrics_cache: { bytes: 512, files: 1 },
      spotify_cache: { bytes: 2048, files: 3 },
      offline_summary: { bytes: 4096, count: 4 },
      voice_models: {
        bytes: 8192,
        files: 3,
        models: [{ id: "tiny" }, { model_id: "ggml-invalid.bin" }, { name: "base" }],
      },
      disk: { total_bytes: 100000, free_bytes: 50000 },
      profiles_breakdown: [
        { profile_id: "p1", label: "Alice", bytes: 1024 },
        { label: "Bob", bytes: 2048 },
      ],
    });
    mockRpc.deleteVoiceModel
      .mockResolvedValueOnce({ ok: false })
      .mockResolvedValueOnce({ ok: true, freed_bytes: 1234 });

    render(<StorageDashboardCard showToast={showToast} />);
    await waitFor(() => expect(screen.getByTestId("storage-profile-breakdown")).toBeTruthy());
    expect(screen.getByText("Alice")).toBeTruthy();
    expect(screen.getByText("Bob")).toBeTruthy();

    // Clear image cache (error response) & lyrics cache (throw)
    mockRpc.clearImageCache.mockResolvedValueOnce({ ok: false });
    await act(async () => {
      fireEvent.click(screen.getByTestId("storage-clear-image-btn"));
    });
    mockRpc.clearLyricsCache.mockRejectedValueOnce(new Error("boom"));
    await act(async () => {
      fireEvent.click(screen.getByTestId("storage-clear-lyrics-btn"));
    });
    expect(showToast).toHaveBeenCalled();

    // Spotify modal cancel + confirm
    fireEvent.click(screen.getByTestId("storage-clear-spotify-btn"));
    fireEvent.click(screen.getByTestId("storage-clear-cancel-btn"));
    expect(screen.queryByTestId("storage-clear-confirm-modal")).toBeNull();
    fireEvent.click(screen.getByTestId("storage-clear-spotify-btn"));
    await act(async () => {
      fireEvent.click(screen.getByTestId("storage-clear-confirm-btn"));
    });
    expect(mockRpc.clearSpotifyCache).toHaveBeenCalled();

    // Refresh populates voice models again so deleteVoiceModel runs
    mockRpc.getStorageUsage.mockResolvedValueOnce({
      ok: true,
      voice_models: { bytes: 8192, files: 2, models: [{ id: "tiny" }, { name: "invalid" }] },
    });
    await act(async () => {
      fireEvent.click(screen.getByTestId("storage-refresh-btn"));
    });
    fireEvent.click(screen.getByTestId("storage-clear-voice-models-btn"));
    await act(async () => {
      fireEvent.click(screen.getByTestId("storage-clear-confirm-btn"));
    });
    expect(mockRpc.deleteVoiceModel).toHaveBeenCalledWith("tiny");

    // Clear all modal
    fireEvent.click(screen.getByTestId("storage-clear-all-btn"));
    await act(async () => {
      fireEvent.click(screen.getByTestId("storage-clear-confirm-btn"));
    });
    expect(mockRpc.clearAllCache).toHaveBeenCalled();

    // Rejected loadUsage branch
    mockRpc.getStorageUsage.mockRejectedValueOnce(new Error("usage err"));
    await act(async () => {
      fireEvent.click(screen.getByTestId("storage-refresh-btn"));
    });
  });
});

describe("PlaybackEngineCategory", () => {
  it("handles FlatpakInstallerCard events, progress, completed/cancelled/error, install/cancel/recheck", async () => {
    const showToast = vi.fn();
    mockRpc.getSpotifyFlatpakStatus.mockResolvedValueOnce({
      ok: true, state: "idle", installed: false, flatpak_available: true, running: false,
    });
    const { unmount } = render(<FlatpakInstallerCard showToast={showToast} t={mockT} />);
    await waitFor(() => expect(screen.getByTestId("settings-flatpak-install-btn")).toBeTruthy());

    // Install failure without error + catch with non-Error
    mockRpc.startSpotifyFlatpakInstall.mockResolvedValueOnce({ ok: false });
    await act(async () => {
      fireEvent.click(screen.getByTestId("settings-flatpak-install-btn"));
    });
    expect(showToast).toHaveBeenCalledWith(expect.stringContaining("failed"));
    mockRpc.startSpotifyFlatpakInstall.mockRejectedValueOnce("install-boom");
    await act(async () => {
      fireEvent.click(screen.getByTestId("settings-flatpak-install-btn"));
    });
    expect(showToast).toHaveBeenCalledWith(expect.stringContaining("install-boom"));

    // Emit checking, installing with speed, invalid payload, cancelled, error, completed
    act(() => {
      emitEvent("flatpak_install_progress", null);
      emitEvent("flatpak_install_progress", { state: "checking", percent: 10 });
    });
    expect(screen.getByTestId("settings-flatpak-progress-step").textContent).toBe("flatpakInstaller.stateChecking");
    act(() => {
      emitEvent("flatpak_install_progress", { state: "installing", percent: 55, speed: "2 MB/s" });
    });
    expect(screen.getByTestId("settings-flatpak-progress-meta").textContent).toBe("55% · 2 MB/s");
    await act(async () => {
      fireEvent.click(screen.getByTestId("settings-flatpak-cancel-btn"));
    });
    expect(mockRpc.cancelSpotifyFlatpakInstall).toHaveBeenCalled();
    act(() => {
      emitEvent("flatpak_install_progress", { state: "cancelled", running: false });
    });
    expect(screen.getByTestId("settings-flatpak-cancelled")).toBeTruthy();
    act(() => {
      emitEvent("flatpak_install_progress", { state: "error", error: "network" });
    });
    expect(screen.getByTestId("settings-flatpak-error")).toBeTruthy();
    act(() => {
      emitEvent("flatpak_install_progress", { state: "completed", installed: true, scope: "user" });
    });
    expect(screen.getByTestId("settings-flatpak-completed")).toBeTruthy();

    // Unavailable flatpak + recheck error
    mockRpc.getSpotifyFlatpakStatus.mockRejectedValueOnce(new Error("rpc fail"));
    await act(async () => {
      fireEvent.click(screen.getByTestId("settings-flatpak-recheck-btn"));
    });
    unmount();
    expect(mockRemoveEventListener).toHaveBeenCalledWith("flatpak_install_progress", expect.any(Function));
  });

  it("handles flatpak unavailable status and PlaybackEngineCategory entries with/without sleep_timer", async () => {
    mockRpc.getSpotifyFlatpakStatus.mockResolvedValueOnce({
      ok: true, installed: false, flatpak_available: false, running: false,
    });
    const showToast = vi.fn();
    const refreshStatus = vi.fn();
    const c = makeController({
      effectiveFeatureStatuses: [{ feature_id: "sleep_timer", enabled: false, quarantined: false } as unknown as FeatureStatus],
    });
    const entries = buildPlaybackEngineEntries({
      status: makeStatus(), c, t: mockT, showToast, refreshStatus,
    });
    expect(entries.some((e) => e.id === "playback-sleep-timer")).toBe(false);

    render(<PlaybackEngineCategory status={makeStatus()} c={c} t={mockT} showToast={showToast} refreshStatus={refreshStatus} />);
    await waitFor(() => expect(screen.getByTestId("settings-flatpak-status").textContent).toBe("flatpakInstaller.statusUnavailable"));
  });
});
