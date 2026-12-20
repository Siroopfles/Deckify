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
  GenericOkResultSchema,
  HaSecretsResultSchema,
  HaStatusResultSchema,
  PocketModeStatusResultSchema,
  SafeModeDiagnosticsResultSchema,
  SafeModeStatusResultSchema,
  TrackCanvasResultSchema,
  VoiceSearchStatusResultSchema,
} from "../../contracts/validators";
import {
  invokeValidated,
  type RpcSafeModeDiagnosticsResult,
  type RpcSafeModeStatusResult,
} from "./base";
import { createClientValidationError, validateSafeFilename } from "./validators";

const asSchema = <T>(schema: v.BaseSchema<unknown, unknown, v.BaseIssue<unknown>>) =>
  schema as unknown as v.BaseSchema<unknown, T, v.BaseIssue<unknown>>;

export const ecosystemRpc = {
  // Phase 43: Offline Voice Search (VOICE-01)
  getVoiceSearchStatus: (): Promise<VoiceSearchStatusResult & Record<string, unknown>> =>
    invokeValidated<[], VoiceSearchStatusResult & Record<string, unknown>>(
      "get_voice_search_status",
      asSchema<VoiceSearchStatusResult & Record<string, unknown>>(VoiceSearchStatusResultSchema),
    ),

  listVoiceSources: (): Promise<GenericOkResult & Record<string, unknown>> =>
    invokeValidated<[], GenericOkResult & Record<string, unknown>>(
      "list_voice_sources",
      asSchema<GenericOkResult & Record<string, unknown>>(GenericOkResultSchema),
    ),

  startVoiceSearch: (
    triggerSource = "ui",
  ): Promise<GenericOkResult & Record<string, unknown>> =>
    invokeValidated<[string], GenericOkResult & Record<string, unknown>>(
      "start_voice_search",
      asSchema<GenericOkResult & Record<string, unknown>>(GenericOkResultSchema),
      triggerSource,
    ),

  stopVoiceSearch: (): Promise<GenericOkResult & Record<string, unknown>> =>
    invokeValidated<[], GenericOkResult & Record<string, unknown>>(
      "stop_voice_search",
      asSchema<GenericOkResult & Record<string, unknown>>(GenericOkResultSchema),
    ),

  downloadVoiceModel: (
    modelId: string,
  ): Promise<GenericOkResult & Record<string, unknown>> => {
    const check = validateSafeFilename(modelId);
    if (!check.ok) {
      return Promise.resolve(
        createClientValidationError(check.error) as unknown as GenericOkResult & Record<string, unknown>,
      );
    }
    return invokeValidated<[string], GenericOkResult & Record<string, unknown>>(
      "download_voice_model",
      asSchema<GenericOkResult & Record<string, unknown>>(GenericOkResultSchema),
      check.value,
    );
  },

  deleteVoiceModel: (
    modelId: string,
  ): Promise<GenericOkResult & Record<string, unknown>> => {
    const check = validateSafeFilename(modelId);
    if (!check.ok) {
      return Promise.resolve(
        createClientValidationError(check.error) as unknown as GenericOkResult & Record<string, unknown>,
      );
    }
    return invokeValidated<[string], GenericOkResult & Record<string, unknown>>(
      "delete_voice_model",
      asSchema<GenericOkResult & Record<string, unknown>>(GenericOkResultSchema),
      check.value,
    );
  },

  installVoiceBinary: (): Promise<GenericOkResult & Record<string, unknown>> =>
    invokeValidated<[], GenericOkResult & Record<string, unknown>>(
      "install_voice_binary",
      asSchema<GenericOkResult & Record<string, unknown>>(GenericOkResultSchema),
    ),

  // Phase 44: TV Immersion, Canvas, Pocket Mode & Ecosystem Integrations (ECO-01..ECO-06)
  getTrackCanvas: (
    trackUri: string,
  ): Promise<TrackCanvasResult & { canvas_url?: string; fallback?: boolean; reason?: string }> =>
    invokeValidated<[string], TrackCanvasResult & { canvas_url?: string; fallback?: boolean; reason?: string }>(
      "get_track_canvas",
      asSchema<TrackCanvasResult & { canvas_url?: string; fallback?: boolean; reason?: string }>(
        TrackCanvasResultSchema,
      ),
      trackUri,
    ),

  enterPocketMode: (
    autoTriggered = false,
  ): Promise<GenericOkResult & Record<string, unknown>> =>
    invokeValidated<[boolean], GenericOkResult & Record<string, unknown>>(
      "enter_pocket_mode",
      asSchema<GenericOkResult & Record<string, unknown>>(GenericOkResultSchema),
      autoTriggered,
    ),

  exitPocketMode: (): Promise<GenericOkResult & Record<string, unknown>> =>
    invokeValidated<[], GenericOkResult & Record<string, unknown>>(
      "exit_pocket_mode",
      asSchema<GenericOkResult & Record<string, unknown>>(GenericOkResultSchema),
    ),

  getPocketModeStatus: (): Promise<PocketModeStatusResult & Record<string, unknown>> =>
    invokeValidated<[], PocketModeStatusResult & Record<string, unknown>>(
      "get_pocket_mode_status",
      asSchema<PocketModeStatusResult & Record<string, unknown>>(PocketModeStatusResultSchema),
    ),

  sendWolPacket: (
    mac: string,
    broadcastIp = "255.255.255.255",
    port = 9,
  ): Promise<GenericOkResult & Record<string, unknown>> =>
    invokeValidated<[string, string, number], GenericOkResult & Record<string, unknown>>(
      "send_wol_packet",
      asSchema<GenericOkResult & Record<string, unknown>>(GenericOkResultSchema),
      mac,
      broadcastIp,
      port,
    ),

  checkWolHostStatus: (
    host: string,
    checkPort = 22,
  ): Promise<GenericOkResult & Record<string, unknown>> =>
    invokeValidated<[string, number], GenericOkResult & Record<string, unknown>>(
      "check_wol_host_status",
      asSchema<GenericOkResult & Record<string, unknown>>(GenericOkResultSchema),
      host,
      checkPort,
    ),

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
    invokeValidated<[], GenericOkResult & Record<string, unknown>>(
      "test_ha_emit",
      asSchema<GenericOkResult & Record<string, unknown>>(GenericOkResultSchema),
    ),

  getSpotifyFlatpakStatus: (
    refresh = false,
  ): Promise<GenericOkResult & Record<string, unknown>> =>
    invokeValidated<[boolean], GenericOkResult & Record<string, unknown>>(
      "get_spotify_flatpak_status",
      asSchema<GenericOkResult & Record<string, unknown>>(GenericOkResultSchema),
      refresh,
    ),

  startSpotifyFlatpakInstall: (): Promise<GenericOkResult & Record<string, unknown>> =>
    invokeValidated<[], GenericOkResult & Record<string, unknown>>(
      "start_spotify_flatpak_install",
      asSchema<GenericOkResult & Record<string, unknown>>(GenericOkResultSchema),
    ),

  cancelSpotifyFlatpakInstall: (): Promise<GenericOkResult & Record<string, unknown>> =>
    invokeValidated<[], GenericOkResult & Record<string, unknown>>(
      "cancel_spotify_flatpak_install",
      asSchema<GenericOkResult & Record<string, unknown>>(GenericOkResultSchema),
    ),

  // Phase 45: Diagnostic-Gated Safe Mode Recovery (SAFE-01)
  runSafeModeDiagnostics: (): Promise<RpcSafeModeDiagnosticsResult> =>
    invokeValidated<[], RpcSafeModeDiagnosticsResult>(
      "run_safe_mode_diagnostics",
      asSchema<RpcSafeModeDiagnosticsResult>(SafeModeDiagnosticsResultSchema),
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
  > =>
    invokeValidated<
      [string[], boolean],
      GenericOkResult & {
        blocked?: boolean;
        reason?: string;
        failing_features?: string[];
        safe_mode_active?: boolean;
        disabled_features?: string[];
        has_snapshot?: boolean;
        snapshot_features?: Record<string, boolean>;
      }
    >(
      "activate_safe_mode",
      asSchema(GenericOkResultSchema),
      featureIds,
      allowOverride,
    ),

  restoreSafeModeSnapshot: (): Promise<
    GenericOkResult & {
      restored?: boolean;
      restored_features?: string[];
      safe_mode_active?: boolean;
    }
  > =>
    invokeValidated<
      [],
      GenericOkResult & {
        restored?: boolean;
        restored_features?: string[];
        safe_mode_active?: boolean;
      }
    >(
      "restore_safe_mode_snapshot",
      asSchema(GenericOkResultSchema),
    ),

  getSafeModeStatus: (): Promise<RpcSafeModeStatusResult> =>
    invokeValidated<[], RpcSafeModeStatusResult>(
      "get_safe_mode_status",
      asSchema<RpcSafeModeStatusResult>(SafeModeStatusResultSchema),
    ),
};
