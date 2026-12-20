import * as v from "valibot";
import type { AudioSinkInfo } from "../../contracts/types";
import type {
  DuckingMutationResult,
  DuckingState,
  GenericOkResult,
  LatencyOffsetResult,
} from "../../contracts/rpc";
import {
  DuckingMutationResultSchema,
  DuckingStateSchema,
  GenericOkResultSchema,
  LatencyOffsetResultSchema,
} from "../../contracts/validators";
import { invokeValidated } from "./base";

const asSchema = <T>(schema: v.BaseSchema<unknown, unknown, v.BaseIssue<unknown>>) =>
  schema as unknown as v.BaseSchema<unknown, T, v.BaseIssue<unknown>>;

export const audioRpc = {
  triggerDucking: (...args: [boolean, string?, number?]): Promise<DuckingMutationResult> =>
    invokeValidated<[boolean, string?, number?], DuckingMutationResult>(
      "trigger_ducking",
      DuckingMutationResultSchema,
      ...args,
    ),

  getDuckingState: (): Promise<DuckingState> =>
    invokeValidated<[], DuckingState>("get_ducking_state", DuckingStateSchema),

  switchAudioBackend: (backend: string): Promise<GenericOkResult> =>
    invokeValidated<[string], GenericOkResult>(
      "switch_audio_backend",
      GenericOkResultSchema,
      backend,
    ),

  setEqBands: (bands: number[]): Promise<GenericOkResult> =>
    invokeValidated<[number[]], GenericOkResult>("set_eq_bands", GenericOkResultSchema, bands),

  previewEqBands: (bands: number[]): Promise<GenericOkResult> =>
    invokeValidated<[number[]], GenericOkResult>("preview_eq_bands", GenericOkResultSchema, bands),

  clearEqPreview: (): Promise<GenericOkResult & { restored?: boolean }> =>
    invokeValidated<[], GenericOkResult & { restored?: boolean }>(
      "clear_eq_preview",
      asSchema<GenericOkResult & { restored?: boolean }>(GenericOkResultSchema),
    ),

  getAudioSinks: (): Promise<GenericOkResult & { sinks?: AudioSinkInfo[] }> =>
    invokeValidated<[], GenericOkResult & { sinks?: AudioSinkInfo[] }>(
      "get_audio_sinks",
      asSchema<GenericOkResult & { sinks?: AudioSinkInfo[] }>(GenericOkResultSchema),
    ),

  setAudioSink: (sinkName: string): Promise<GenericOkResult> =>
    invokeValidated<[string], GenericOkResult>("set_audio_sink", GenericOkResultSchema, sinkName),

  // ── Phase 42: Audio DSP 2.0, Bluetooth Profiles & Smart Ducking ──

  getBtAudioProfiles: (): Promise<GenericOkResult & Record<string, unknown>> =>
    invokeValidated<[], GenericOkResult & Record<string, unknown>>(
      "get_bt_audio_profiles",
      asSchema<GenericOkResult & Record<string, unknown>>(GenericOkResultSchema),
    ),

  saveBtAudioProfile: (
    sinkOrPrefix: string,
    profile: Record<string, unknown>,
  ): Promise<GenericOkResult & Record<string, unknown>> =>
    invokeValidated<[string, Record<string, unknown>], GenericOkResult & Record<string, unknown>>(
      "save_bt_audio_profile",
      asSchema<GenericOkResult & Record<string, unknown>>(GenericOkResultSchema),
      sinkOrPrefix,
      profile,
    ),

  deleteBtAudioProfile: (prefix: string): Promise<GenericOkResult & Record<string, unknown>> =>
    invokeValidated<[string], GenericOkResult & Record<string, unknown>>(
      "delete_bt_audio_profile",
      asSchema<GenericOkResult & Record<string, unknown>>(GenericOkResultSchema),
      prefix,
    ),

  saveCurrentBtDeviceProfile: (
    sinkName: string,
    displayName = "",
  ): Promise<GenericOkResult & Record<string, unknown>> =>
    invokeValidated<[string, string], GenericOkResult & Record<string, unknown>>(
      "save_current_bt_device_profile",
      asSchema<GenericOkResult & Record<string, unknown>>(GenericOkResultSchema),
      sinkName,
      displayName,
    ),

  setEqPreamp: (
    mode: "auto" | "manual",
    preampDb: number,
  ): Promise<GenericOkResult & Record<string, unknown>> =>
    invokeValidated<[string, number], GenericOkResult & Record<string, unknown>>(
      "set_eq_preamp",
      asSchema<GenericOkResult & Record<string, unknown>>(GenericOkResultSchema),
      mode,
      preampDb,
    ),

  setOverlayMuted: (active: boolean): Promise<GenericOkResult & Record<string, unknown>> =>
    invokeValidated<[boolean], GenericOkResult & Record<string, unknown>>(
      "set_overlay_muted",
      asSchema<GenericOkResult & Record<string, unknown>>(GenericOkResultSchema),
      active,
    ),

  setSinkLatencyOffset: (
    sinkKey: string,
    offsetMs: number,
  ): Promise<GenericOkResult & Record<string, unknown>> =>
    invokeValidated<[string, number], GenericOkResult & Record<string, unknown>>(
      "set_sink_latency_offset",
      asSchema<GenericOkResult & Record<string, unknown>>(GenericOkResultSchema),
      sinkKey,
      offsetMs,
    ),

  getEffectiveLatencyOffset: (
    sinkName: string | null = null,
  ): Promise<LatencyOffsetResult & Record<string, unknown>> =>
    invokeValidated<[string | null], LatencyOffsetResult & Record<string, unknown>>(
      "get_effective_latency_offset",
      asSchema<LatencyOffsetResult & Record<string, unknown>>(LatencyOffsetResultSchema),
      sinkName,
    ),
};
