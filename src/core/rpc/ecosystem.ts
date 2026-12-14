import * as v from "valibot";
import type {
  GenericOkResult,
  HaSecretsResult,
  HaStatusResult,
  PocketModeStatusResult,
  TrackCanvasResult,
  VoiceSearchStatusResult,
} from "../../contracts/rpc";
import {
  HaSecretsResultSchema,
  HaStatusResultSchema,
  PocketModeStatusResultSchema,
  SafeModeDiagnosticsResultSchema,
  SafeModeStatusResultSchema,
  TrackCanvasResultSchema,
  VoiceSearchStatusResultSchema,
} from "../../contracts/validators";
import {
  invokeOk,
  invokeValidated,
  type RpcSafeModeDiagnosticsResult,
  type RpcSafeModeStatusResult,
} from "./base";

export const ecosystemRpc = {
  // Phase 43: Offline Voice Search (VOICE-01)
  getVoiceSearchStatus: (): Promise<VoiceSearchStatusResult & Record<string, unknown>> =>
    invokeValidated(
      "get_voice_search_status",
      VoiceSearchStatusResultSchema as unknown as v.BaseSchema<
        unknown,
        VoiceSearchStatusResult & Record<string, unknown>,
        v.BaseIssue<unknown>
      >,
    ),

  listVoiceSources: (): Promise<GenericOkResult & Record<string, unknown>> =>
    invokeOk("list_voice_sources"),

  startVoiceSearch: (
    triggerSource = "ui",
  ): Promise<GenericOkResult & Record<string, unknown>> =>
    invokeOk("start_voice_search", triggerSource),

  stopVoiceSearch: (): Promise<GenericOkResult & Record<string, unknown>> =>
    invokeOk("stop_voice_search"),

  downloadVoiceModel: (
    modelId: string,
  ): Promise<GenericOkResult & Record<string, unknown>> =>
    invokeOk("download_voice_model", modelId),

  deleteVoiceModel: (
    modelId: string,
  ): Promise<GenericOkResult & Record<string, unknown>> =>
    invokeOk("delete_voice_model", modelId),

  installVoiceBinary: (
    url: string,
    sha256: string,
  ): Promise<GenericOkResult & Record<string, unknown>> =>
    invokeOk("install_voice_binary", url, sha256),

  // Phase 44: TV Immersion, Canvas, Pocket Mode & Ecosystem Integrations (ECO-01..ECO-06)
  getTrackCanvas: (
    trackUri: string,
  ): Promise<TrackCanvasResult & { canvas_url?: string; fallback?: boolean; reason?: string }> =>
    invokeValidated<[string], TrackCanvasResult & { canvas_url?: string; fallback?: boolean; reason?: string }>(
      "get_track_canvas",
      TrackCanvasResultSchema as unknown as v.BaseSchema<
        unknown,
        TrackCanvasResult & { canvas_url?: string; fallback?: boolean; reason?: string },
        v.BaseIssue<unknown>
      >,
      trackUri,
    ),

  enterPocketMode: (
    autoTriggered = false,
  ): Promise<GenericOkResult & Record<string, unknown>> =>
    invokeOk("enter_pocket_mode", autoTriggered),

  exitPocketMode: (): Promise<GenericOkResult & Record<string, unknown>> =>
    invokeOk("exit_pocket_mode"),

  getPocketModeStatus: (): Promise<PocketModeStatusResult & Record<string, unknown>> =>
    invokeValidated(
      "get_pocket_mode_status",
      PocketModeStatusResultSchema as unknown as v.BaseSchema<
        unknown,
        PocketModeStatusResult & Record<string, unknown>,
        v.BaseIssue<unknown>
      >,
    ),

  sendWolPacket: (
    mac: string,
    broadcastIp = "255.255.255.255",
    port = 9,
  ): Promise<GenericOkResult & Record<string, unknown>> =>
    invokeOk("send_wol_packet", mac, broadcastIp, port),

  checkWolHostStatus: (
    host: string,
    checkPort = 22,
  ): Promise<GenericOkResult & Record<string, unknown>> =>
    invokeOk("check_wol_host_status", host, checkPort),

  saveHaSecrets: (
    webhookToken: string | null = null,
    mqttUsername: string | null = null,
    mqttPassword: string | null = null,
  ): Promise<HaSecretsResult> =>
    invokeValidated<[string | null, string | null, string | null], HaSecretsResult>(
      "save_ha_secrets",
      HaSecretsResultSchema,
      webhookToken,
      mqttUsername,
      mqttPassword,
    ),

  clearHaSecrets: (): Promise<HaSecretsResult> =>
    invokeValidated<[], HaSecretsResult>("clear_ha_secrets", HaSecretsResultSchema),

  getHaStatus: (): Promise<HaStatusResult> =>
    invokeValidated<[], HaStatusResult>("get_ha_status", HaStatusResultSchema),

  testHaEmit: (): Promise<GenericOkResult & Record<string, unknown>> =>
    invokeOk("test_ha_emit"),

  getSpotifyFlatpakStatus: (
    refresh = false,
  ): Promise<GenericOkResult & Record<string, unknown>> =>
    invokeOk("get_spotify_flatpak_status", refresh),

  startSpotifyFlatpakInstall: (): Promise<GenericOkResult & Record<string, unknown>> =>
    invokeOk("start_spotify_flatpak_install"),

  cancelSpotifyFlatpakInstall: (): Promise<GenericOkResult & Record<string, unknown>> =>
    invokeOk("cancel_spotify_flatpak_install"),

  // Phase 45: Diagnostic-Gated Safe Mode Recovery (SAFE-01)
  runSafeModeDiagnostics: (): Promise<RpcSafeModeDiagnosticsResult> =>
    invokeValidated<[], RpcSafeModeDiagnosticsResult>(
      "run_safe_mode_diagnostics",
      SafeModeDiagnosticsResultSchema as unknown as v.BaseSchema<
        unknown,
        RpcSafeModeDiagnosticsResult,
        v.BaseIssue<unknown>
      >,
    ),

  activateSafeMode: (
    featureIds: string[],
    allowOverride = false,
  ): Promise<
    GenericOkResult & {
      blocked?: boolean;
      reason?: string;
      failing_features?: string[];
      safe_mode_active?: boolean;
      disabled_features?: string[];
      has_snapshot?: boolean;
      snapshot_features?: Record<string, boolean>;
    }
  > => invokeOk("activate_safe_mode", featureIds, allowOverride),

  restoreSafeModeSnapshot: (): Promise<
    GenericOkResult & {
      restored?: boolean;
      restored_features?: string[];
      safe_mode_active?: boolean;
    }
  > => invokeOk("restore_safe_mode_snapshot"),

  getSafeModeStatus: (): Promise<RpcSafeModeStatusResult> =>
    invokeValidated<[], RpcSafeModeStatusResult>(
      "get_safe_mode_status",
      SafeModeStatusResultSchema as unknown as v.BaseSchema<
        unknown,
        RpcSafeModeStatusResult,
        v.BaseIssue<unknown>
      >,
    ),
};
