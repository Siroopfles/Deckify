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
  LatencyOffsetResultSchema,
} from "../../contracts/validators";
import { invokeOk, invokeValidated } from "./base";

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
    invokeOk("switch_audio_backend", backend),

  setEqBands: (bands: number[]): Promise<GenericOkResult> =>
    invokeOk("set_eq_bands", bands),

  previewEqBands: (bands: number[]): Promise<GenericOkResult> =>
    invokeOk("preview_eq_bands", bands),

  clearEqPreview: (): Promise<GenericOkResult & { restored?: boolean }> =>
    invokeOk("clear_eq_preview"),

  getAudioSinks: (): Promise<GenericOkResult & { sinks?: AudioSinkInfo[] }> =>
    invokeOk("get_audio_sinks"),

  setAudioSink: (sinkName: string): Promise<GenericOkResult> =>
    invokeOk("set_audio_sink", sinkName),

  // ── Phase 42: Audio DSP 2.0, Bluetooth Profiles & Smart Ducking ──

  getBtAudioProfiles: (): Promise<GenericOkResult & Record<string, unknown>> =>
    invokeOk("get_bt_audio_profiles"),

  saveBtAudioProfile: (
    sinkOrPrefix: string,
    profile: Record<string, unknown>,
  ): Promise<GenericOkResult & Record<string, unknown>> =>
    invokeOk("save_bt_audio_profile", sinkOrPrefix, profile),

  deleteBtAudioProfile: (prefix: string): Promise<GenericOkResult & Record<string, unknown>> =>
    invokeOk("delete_bt_audio_profile", prefix),

  saveCurrentBtDeviceProfile: (
    sinkName: string,
    displayName = "",
  ): Promise<GenericOkResult & Record<string, unknown>> =>
    invokeOk("save_current_bt_device_profile", sinkName, displayName),

  setEqPreamp: (
    mode: "auto" | "manual",
    preampDb: number,
  ): Promise<GenericOkResult & Record<string, unknown>> =>
    invokeOk("set_eq_preamp", mode, preampDb),

  setOverlayMuted: (active: boolean): Promise<GenericOkResult & Record<string, unknown>> =>
    invokeOk("set_overlay_muted", active),

  setSinkLatencyOffset: (
    sinkKey: string,
    offsetMs: number,
  ): Promise<GenericOkResult & Record<string, unknown>> =>
    invokeOk("set_sink_latency_offset", sinkKey, offsetMs),

  getEffectiveLatencyOffset: (
    sinkName: string | null = null,
  ): Promise<LatencyOffsetResult & Record<string, unknown>> =>
    invokeValidated(
      "get_effective_latency_offset",
      LatencyOffsetResultSchema as unknown as v.BaseSchema<
        unknown,
        LatencyOffsetResult & Record<string, unknown>,
        v.BaseIssue<unknown>
      >,
      sinkName,
    ),
};
