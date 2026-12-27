import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ChordBindingsMap, EcoStatusInfo, StatusResponse } from "../../contracts/types";
import { DEFAULT_CHORD_BINDINGS } from "../../core/chords";
import { useTranslation } from "../../i18n";
import type { useSettingsTabController } from "./settingsCards";

vi.mock("@decky/ui", async () => {
  const { createDeckyUiMock } = await import("../../test/deckyUiMock");
  return createDeckyUiMock();
});

const mockEvents = new Map<string, (...args: unknown[]) => void>();

vi.mock("@decky/api", () => ({
  toaster: { toast: vi.fn() },
  callable: () => async () => ({}),
  addEventListener: (event: string, cb: (...args: unknown[]) => void) => {
    mockEvents.set(event, cb);
    return { event, cb };
  },
  removeEventListener: (event: string) => {
    mockEvents.delete(event);
  },
}));

const mockRpc = vi.hoisted(() => ({
  setSetting: vi.fn(),
  setSinkLatencyOffset: vi.fn(),
  getVoiceSearchStatus: vi.fn(),
  listVoiceSources: vi.fn(),
  downloadVoiceModel: vi.fn(),
  deleteVoiceModel: vi.fn(),
  getProfiles: vi.fn(),
  getSteamUsers: vi.fn(),
  getLocalLibrary: vi.fn(),
  addLocalMusicFolder: vi.fn(),
  removeLocalMusicFolder: vi.fn(),
  scanLocalMusic: vi.fn(),
  getAudioSinks: vi.fn(),
  setAudioSink: vi.fn(),
  saveCurrentBtDeviceProfile: vi.fn(),
  deleteBtAudioProfile: vi.fn(),
  setEqBands: vi.fn(),
  setEqPreamp: vi.fn(),
  resetListeningStats: vi.fn(),
  getFeatureStatuses: vi.fn(),
  setFeatureEnabled: vi.fn(),
}));

vi.mock("../../core/rpcClient", () => ({
  rpcClient: {
    setSetting: (...args: unknown[]) => mockRpc.setSetting(...args),
    setSinkLatencyOffset: (...args: unknown[]) => mockRpc.setSinkLatencyOffset(...args),
    getVoiceSearchStatus: (...args: unknown[]) => mockRpc.getVoiceSearchStatus(...args),
    listVoiceSources: (...args: unknown[]) => mockRpc.listVoiceSources(...args),
    downloadVoiceModel: (...args: unknown[]) => mockRpc.downloadVoiceModel(...args),
    deleteVoiceModel: (...args: unknown[]) => mockRpc.deleteVoiceModel(...args),
    getProfiles: (...args: unknown[]) => mockRpc.getProfiles(...args),
    getSteamUsers: (...args: unknown[]) => mockRpc.getSteamUsers(...args),
    getLocalLibrary: (...args: unknown[]) => mockRpc.getLocalLibrary(...args),
    addLocalMusicFolder: (...args: unknown[]) => mockRpc.addLocalMusicFolder(...args),
    removeLocalMusicFolder: (...args: unknown[]) => mockRpc.removeLocalMusicFolder(...args),
    scanLocalMusic: (...args: unknown[]) => mockRpc.scanLocalMusic(...args),
    getAudioSinks: (...args: unknown[]) => mockRpc.getAudioSinks(...args),
    setAudioSink: (...args: unknown[]) => mockRpc.setAudioSink(...args),
    saveCurrentBtDeviceProfile: (...args: unknown[]) => mockRpc.saveCurrentBtDeviceProfile(...args),
    deleteBtAudioProfile: (...args: unknown[]) => mockRpc.deleteBtAudioProfile(...args),
    setEqBands: (...args: unknown[]) => mockRpc.setEqBands(...args),
    setEqPreamp: (...args: unknown[]) => mockRpc.setEqPreamp(...args),
    resetListeningStats: (...args: unknown[]) => mockRpc.resetListeningStats(...args),
    getFeatureStatuses: (...args: unknown[]) => mockRpc.getFeatureStatuses(...args),
    setFeatureEnabled: (...args: unknown[]) => mockRpc.setFeatureEnabled(...args),
  },
}));

import { AppearanceHudCategory, buildAppearanceHudEntries } from "./AppearanceHudCategory";
import { AudioDspCategory, buildAudioDspEntries } from "./AudioDspCategory";
import { ControlsChordsCategory, buildControlsChordsEntries } from "./ControlsChordsCategory";
import { GeneralCategory, buildGeneralEntries } from "./GeneralCategory";

type Controller = ReturnType<typeof useSettingsTabController>;
type TFn = ReturnType<typeof useTranslation>["t"];

const fakeT = ((key: string, params?: Record<string, unknown>) => {
  if (!params) return key;
  return `${key}:${JSON.stringify(params)}`;
}) as unknown as TFn;

function makeController(overrides?: Partial<Controller>): Controller {
  const base = {
    localSettings: {},
    updateSetting: vi.fn(async () => {}),
    effectiveFeatureStatuses: [
      { feature_id: "eco", enabled: true, quarantined: false },
      { feature_id: "equalizer", enabled: true, quarantined: false },
      { feature_id: "dock", enabled: true, quarantined: false },
      { feature_id: "input_chords", enabled: true, quarantined: false },
      { feature_id: "stats", enabled: true, quarantined: false },
    ],
    liveEcoStatus: null,
    liveGameOverride: null,
    audioSinks: [],
    loadAudioSinks: vi.fn(async () => {}),
    btProfiles: [],
    loadBtProfiles: vi.fn(async () => {}),
    handleSaveCurrentBtProfile: vi.fn(async () => {}),
    handleDeleteBtProfile: vi.fn(async () => {}),
    steamMenuPos: 1,
    setSteamMenuPos: vi.fn(),
    showResetStatsModal: false,
    setShowResetStatsModal: vi.fn(),
    resettingStats: false,
    setResettingStats: vi.fn(),
    eq: {
      localEqPreset: "flat",
      localBands: [0, 0, 0, 0, 0],
      preampMode: "auto",
      preampDb: 0,
      handleSelectPreset: vi.fn(async () => {}),
      handleBandChange: vi.fn(async () => {}),
      handlePreampModeChange: vi.fn(async () => {}),
      handlePreampDbChange: vi.fn(async () => {}),
    },
  };
  return { ...base, ...overrides } as unknown as Controller;
}

describe("settingsCategoriesR5Gap50", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockEvents.clear();
    mockRpc.setSetting.mockResolvedValue({ ok: true });
    mockRpc.setSinkLatencyOffset.mockResolvedValue({ ok: true });
    mockRpc.getVoiceSearchStatus.mockResolvedValue({ ok: true, engine: "whisper-cpp", model_installed: true });
    mockRpc.listVoiceSources.mockResolvedValue({
      ok: true,
      sources: [
        { name: "mic-1", description: "Deck Mic", is_default: true },
        { name: "mic-2" },
        { name: "" },
      ],
    });
    mockRpc.downloadVoiceModel.mockResolvedValue({ ok: true });
    mockRpc.deleteVoiceModel.mockResolvedValue({ ok: true });
    mockRpc.getProfiles.mockResolvedValue({ ok: true, profiles: [], active_profile_id: null, max_profiles: 5 });
    mockRpc.getSteamUsers.mockResolvedValue({ ok: true, users: [] });
    mockRpc.getLocalLibrary.mockResolvedValue({ ok: true, folders: [], tracks: [] });
  });

  describe("AppearanceHudCategory", () => {
    it("omits eco entry when eco feature is inactive and renders core cards", () => {
      const c = makeController({
        effectiveFeatureStatuses: [
          { feature_id: "eco", enabled: false, quarantined: false },
        ] as unknown as Controller["effectiveFeatureStatuses"],
      });
      const onPhase21 = vi.fn();
      const entries = buildAppearanceHudEntries({
        status: { settings: {} } as unknown as StatusResponse,
        c,
        showToast: vi.fn(),
        refreshStatus: vi.fn(),
        onSelectAccentTheme: vi.fn(),
        onPhase21,
      });
      expect(entries.some((e) => e.id === "appearance-eco-mode")).toBe(false);
      expect(entries.map((e) => e.id)).toContain("appearance-tv-mini-hud");
      expect(entries.map((e) => e.id)).toContain("appearance-spotify-canvas");
      expect(entries.map((e) => e.id)).toContain("appearance-audio-features-lyrics");
    });

    it("renders all cards and updates TvMiniHud, Canvas, and AudioFeaturesLyrics settings", () => {
      const onPhase21 = vi.fn();
      const ecoStatus = { active: true, reason: "idle" } as unknown as EcoStatusInfo;
      const c = makeController({
        localSettings: {
          tv_mini_hud_mode: "auto",
          tv_mini_hud_always_visible: false,
          canvas_enabled: true,
          canvas_overlay_enabled: false,
          audio_features_badges_enabled: true,
          audio_features_key_format: "camelot",
          audio_features_external_fallback: false,
          lyrics_translation_enabled: false,
        },
      });
      const status = {
        settings: {},
        tv_context: { is_tv_connected: true, hardware_label: "OLED TV" },
        eco_status: ecoStatus,
      } as unknown as StatusResponse;

      render(
        <AppearanceHudCategory
          status={status}
          ecoStatus={ecoStatus}
          c={c}
          showToast={vi.fn()}
          refreshStatus={vi.fn()}
          onSelectAccentTheme={vi.fn()}
          onPhase21={onPhase21}
        />,
      );

      expect(screen.getByTestId("settings-tv-mini-hud-card")).toBeTruthy();
      fireEvent.click(screen.getByTestId("settings-tv-mini-hud-mode-on"));
      expect(onPhase21).toHaveBeenCalledWith("tv_mini_hud_mode", "on");
      fireEvent.click(screen.getByTestId("settings-tv-mini-hud-mode-off"));
      expect(onPhase21).toHaveBeenCalledWith("tv_mini_hud_mode", "off");
      fireEvent.click(screen.getByLabelText("Always Visible"));
      expect(onPhase21).toHaveBeenCalledWith("tv_mini_hud_always_visible", true);

      fireEvent.click(screen.getByLabelText("Enable Spotify Canvas"));
      expect(onPhase21).toHaveBeenCalledWith("canvas_enabled", false);
      fireEvent.click(screen.getByLabelText("Show Canvas in HUD Overlay"));
      expect(onPhase21).toHaveBeenCalledWith("canvas_overlay_enabled", true);

      fireEvent.click(screen.getByTestId("settings-key-format-standard"));
      expect(onPhase21).toHaveBeenCalledWith("audio_features_key_format", "standard");
      fireEvent.click(screen.getByTestId("settings-key-format-camelot"));
      expect(onPhase21).toHaveBeenCalledWith("audio_features_key_format", "camelot");
      fireEvent.click(screen.getByLabelText("Show BPM, Energy & Key Badges"));
      expect(onPhase21).toHaveBeenCalledWith("audio_features_badges_enabled", false);
      fireEvent.click(screen.getByLabelText("External Audio-Features Fallback"));
      expect(onPhase21).toHaveBeenCalledWith("audio_features_external_fallback", true);
      fireEvent.click(screen.getByLabelText("Show Translated Lyrics by Default"));
      expect(onPhase21).toHaveBeenCalledWith("lyrics_translation_enabled", true);
    });

    it("disables canvas overlay toggle and key format buttons when parent flags are false", () => {
      const c = makeController({
        localSettings: {
          canvas_enabled: false,
          canvas_overlay_enabled: true,
          audio_features_badges_enabled: false,
          audio_features_key_format: "standard",
        },
      });
      render(
        <AppearanceHudCategory
          status={{ settings: {} } as unknown as StatusResponse}
          c={c}
          showToast={vi.fn()}
          refreshStatus={vi.fn()}
          onSelectAccentTheme={vi.fn()}
          onPhase21={vi.fn()}
        />,
      );
      expect((screen.getByLabelText("Show Canvas in HUD Overlay") as HTMLInputElement).disabled).toBe(true);
      expect((screen.getByTestId("settings-key-format-standard") as HTMLButtonElement).disabled).toBe(true);
      expect((screen.getByTestId("settings-key-format-camelot") as HTMLButtonElement).disabled).toBe(true);
    });
  });

  describe("AudioDspCategory", () => {
    it("filters optional entries and includes audio sinks when present", () => {
      const c = makeController({
        effectiveFeatureStatuses: [
          { feature_id: "equalizer", enabled: false, quarantined: false },
          { feature_id: "dock", enabled: false, quarantined: false },
        ] as unknown as Controller["effectiveFeatureStatuses"],
        audioSinks: [{ name: "s1", description: "Headphones", is_default: true }] as unknown as Controller["audioSinks"],
      });
      const entries = buildAudioDspEntries({
        status: { settings: { audio_latency_offset_ms: 45 } } as unknown as StatusResponse,
        c,
        t: fakeT,
        showToast: vi.fn(),
        refreshStatus: vi.fn(),
      });
      const ids = entries.map((e) => e.id);
      expect(ids).not.toContain("audio-equalizer");
      expect(ids).not.toContain("audio-dock");
      expect(ids).toContain("audio-sinks");
      expect(ids).toContain("audio-ducking");
      expect(ids).toContain("audio-smart-ducking");
      expect(ids).toContain("audio-latency-calibration");
    });

    it("delegates calibration to external callback when provided", () => {
      const onOpenCalibration = vi.fn();
      const c = makeController({
        btProfiles: [
          { prefix: "bt-1", display_name: "", latency_offset_ms: 120 },
        ] as unknown as Controller["btProfiles"],
      });
      render(
        <AudioDspCategory
          status={{ effective_latency_offset_ms: 30, settings: {} } as unknown as StatusResponse}
          c={c}
          t={fakeT}
          showToast={vi.fn()}
          refreshStatus={vi.fn()}
          onOpenCalibration={onOpenCalibration}
        />,
      );
      fireEvent.click(screen.getByTestId("latency-calibration-launch-btn"));
      expect(onOpenCalibration).toHaveBeenCalledWith({
        sinkKey: null,
        targetLabel: "audioDsp.latencyGlobalFallback",
        initialOffsetMs: 30,
      });
      fireEvent.click(screen.getByTestId("bt-profile-calibrate-bt-1"));
      expect(onOpenCalibration).toHaveBeenCalledWith({
        sinkKey: "bt-1",
        targetLabel: "bt-1",
        initialOffsetMs: 120,
      });
    });

    it("opens internal LatencyCalibrationModal, saves global offset, handles failure and close", async () => {
      const showToast = vi.fn();
      const refreshStatus = vi.fn();
      const c = makeController({ localSettings: { audio_latency_offset_ms: 20 } });
      render(
        <AudioDspCategory
          status={{ settings: {} } as unknown as StatusResponse}
          c={c}
          t={fakeT}
          showToast={showToast}
          refreshStatus={refreshStatus}
        />,
      );

      fireEvent.click(screen.getByTestId("latency-calibration-launch-btn"));
      expect(screen.getByTestId("latency-calibration-modal")).toBeTruthy();

      fireEvent.click(screen.getByTestId("latency-save-btn"));
      await waitFor(() => {
        expect(mockRpc.setSinkLatencyOffset).toHaveBeenCalledWith("global", 20);
      });
      expect(showToast).toHaveBeenCalledWith("Latency offset saved (+20 ms)");
      expect(refreshStatus).toHaveBeenCalled();

      // Test success path with negative offset (no leading '+')
      mockRpc.setSinkLatencyOffset.mockResolvedValueOnce({ ok: true });
      fireEvent.click(screen.getByTestId("latency-calibration-launch-btn"));
      fireEvent.change(screen.getByTestId("latency-offset-slider"), { target: { value: "-25" } });
      fireEvent.click(screen.getByTestId("latency-save-btn"));
      await waitFor(() => {
        expect(mockRpc.setSinkLatencyOffset).toHaveBeenCalledWith("global", -25);
      });
      expect(showToast).toHaveBeenCalledWith("Latency offset saved (-25 ms)");

      // Test failure path with negative offset
      mockRpc.setSinkLatencyOffset.mockResolvedValueOnce({ ok: false });
      await new Promise((r) => setTimeout(r, 100));
      fireEvent.click(screen.getByTestId("latency-calibration-launch-btn"));
      fireEvent.change(screen.getByTestId("latency-offset-slider"), { target: { value: "-40" } });
      fireEvent.click(screen.getByTestId("latency-save-btn"));
      await waitFor(() => {
        expect(showToast).toHaveBeenCalledWith("Failed to save latency offset");
      });

      // Test cancel closes modal
      await new Promise((r) => setTimeout(r, 100));
      fireEvent.click(screen.getByTestId("latency-calibration-launch-btn"));
      fireEvent.click(screen.getByTestId("latency-cancel-btn"));
      expect(screen.queryByTestId("latency-calibration-modal")).toBeNull();
    });

    it("reloads BT profiles after saving latency offset for a BT profile sink", async () => {
      const loadBtProfiles = vi.fn(async () => {});
      const c = makeController({
        loadBtProfiles,
        btProfiles: [
          { prefix: "bt-1", display_name: "AirPods", latency_offset_ms: 80 },
        ] as unknown as Controller["btProfiles"],
      });
      render(
        <AudioDspCategory
          status={{ settings: {} } as unknown as StatusResponse}
          c={c}
          t={fakeT}
          showToast={vi.fn()}
          refreshStatus={vi.fn()}
        />,
      );
      const calibrateBtn = screen.getByTestId("bt-profile-calibrate-bt-1");
      fireEvent.click(calibrateBtn);
      await waitFor(() => {
        expect(screen.getByTestId("latency-calibration-modal")).toBeTruthy();
      });
      fireEvent.click(screen.getByTestId("latency-save-btn"));
      await waitFor(() => {
        expect(mockRpc.setSinkLatencyOffset).toHaveBeenCalledWith("bt-1", 80);
        expect(loadBtProfiles).toHaveBeenCalled();
      });
    });
  });

  describe("ControlsChordsCategory", () => {
    it("builds entries and interacts with VoiceSearchSettingsCard controls", async () => {
      const updateSetting = vi.fn(async () => {});
      const showToast = vi.fn();
      const c = makeController({
        updateSetting,
        localSettings: {
          voice_search_enabled: true,
          voice_search_model: "small",
          voice_search_language: "auto",
          voice_search_mic_source: "",
          voice_search_binary_path: "/usr/bin/whisper",
        },
      });
      const bindings = { ...DEFAULT_CHORD_BINDINGS } as ChordBindingsMap;
      const entries = buildControlsChordsEntries({
        status: { settings: {} } as unknown as StatusResponse,
        c,
        t: fakeT,
        currentChordBindings: bindings,
        handleSaveChordBindings: vi.fn(async () => true),
        showToast,
        refreshStatus: vi.fn(),
      });
      expect(entries.map((e) => e.id)).toEqual([
        "controls-chords",
        "controls-controller-nav",
        "controls-voice-search",
      ]);

      render(
        <ControlsChordsCategory
          status={{ settings: {} } as unknown as StatusResponse}
          c={c}
          t={fakeT}
          currentChordBindings={bindings}
          handleSaveChordBindings={vi.fn(async () => true)}
          showToast={showToast}
          refreshStatus={vi.fn()}
        />,
      );

      await waitFor(() => {
        expect(screen.getByTestId("voice-search-engine-status").textContent).toContain("whisper-cpp");
      });
      expect(screen.getByTestId("voice-model-small-warning")).toBeTruthy();

      fireEvent.click(screen.getByLabelText("voiceSearch.enableLabel"));
      expect(updateSetting).toHaveBeenCalledWith("voice_search_enabled", false);

      fireEvent.change(screen.getByLabelText("voiceSearch.customBinaryLabel"), {
        target: { value: "/opt/whisper" },
      });
      expect(updateSetting).toHaveBeenCalledWith("voice_search_binary_path", "/opt/whisper");

      fireEvent.click(screen.getByTestId("voice-model-pill-tiny"));
      expect(updateSetting).toHaveBeenCalledWith("voice_search_model", "tiny");

      fireEvent.change(screen.getByLabelText("voiceSearch.languageLabel"), {
        target: { value: "en" },
      });
      expect(updateSetting).toHaveBeenCalledWith("voice_search_language", "en");

      fireEvent.change(screen.getByLabelText("voiceSearch.micLabel"), {
        target: { value: "mic-1" },
      });
      expect(updateSetting).toHaveBeenCalledWith("voice_search_mic_source", "mic-1");

      // Download success & delete success
      fireEvent.click(screen.getByTestId("voice-model-download-btn"));
      await waitFor(() => {
        expect(mockRpc.downloadVoiceModel).toHaveBeenCalledWith("small");
      });
      fireEvent.click(screen.getByTestId("voice-model-delete-btn"));
      await waitFor(() => {
        expect(mockRpc.deleteVoiceModel).toHaveBeenCalledWith("small");
      });
    });

    it("handles voice search RPC errors and model action failures", async () => {
      mockRpc.getVoiceSearchStatus.mockRejectedValueOnce(new Error("boom"));
      mockRpc.listVoiceSources.mockRejectedValueOnce(new Error("boom"));
      mockRpc.downloadVoiceModel.mockResolvedValueOnce({ ok: false, error: "no disk" });
      mockRpc.deleteVoiceModel.mockRejectedValueOnce(new Error("net"));
      const showToast = vi.fn();

      render(
        <ControlsChordsCategory
          status={{ settings: {} } as unknown as StatusResponse}
          c={makeController()}
          t={fakeT}
          currentChordBindings={{ ...DEFAULT_CHORD_BINDINGS } as ChordBindingsMap}
          handleSaveChordBindings={vi.fn(async () => true)}
          showToast={showToast}
          refreshStatus={vi.fn()}
        />,
      );

      await waitFor(() => {
        expect(screen.getByTestId("voice-search-engine-status").textContent).toContain("voiceSearch.engineMissing");
      });

      fireEvent.click(screen.getByTestId("voice-model-download-btn"));
      await waitFor(() => {
        expect(showToast).toHaveBeenCalledWith("no disk");
      });

      fireEvent.click(screen.getByTestId("voice-model-delete-btn"));
      await waitFor(() => {
        expect(showToast).toHaveBeenCalledWith("voiceSearch.unavailableHint");
      });

      mockRpc.downloadVoiceModel.mockResolvedValueOnce({ ok: false, error: 123 });
      fireEvent.click(screen.getByTestId("voice-model-download-btn"));
      await waitFor(() => {
        expect(showToast).toHaveBeenCalledTimes(3);
      });
      expect(showToast).toHaveBeenLastCalledWith("voiceSearch.unavailableHint");
    });
  });

  describe("GeneralCategory", () => {
    it("omits stats and wizard when inactive / omitted", () => {
      const c = makeController({
        effectiveFeatureStatuses: [
          { feature_id: "stats", enabled: false, quarantined: false },
        ] as unknown as Controller["effectiveFeatureStatuses"],
      });
      const entries = buildGeneralEntries({
        status: { settings: {} } as unknown as StatusResponse,
        c,
        t: fakeT,
        showToast: vi.fn(),
      });
      const ids = entries.map((e) => e.id);
      expect(ids).not.toContain("general-stats");
      expect(ids).not.toContain("general-setup-wizard");
      expect(ids).toContain("general-accounts");
      expect(ids).toContain("general-local-music-folders");
    });

    it("renders stats and triggers setup wizard callback", async () => {
      const onLaunchOnboarding = vi.fn();
      render(
        <GeneralCategory
          status={{ settings: { ui_language: "en" } } as unknown as StatusResponse}
          c={makeController({ localSettings: { ui_language: "en" } })}
          t={fakeT}
          showToast={vi.fn()}
          onLaunchOnboarding={onLaunchOnboarding}
        />,
      );
      await waitFor(() => {
        expect(screen.getByTestId("accounts-card")).toBeTruthy();
      });
      fireEvent.click(screen.getByTestId("run-setup-wizard-btn"));
      expect(onLaunchOnboarding).toHaveBeenCalledTimes(1);
    });
  });
});
