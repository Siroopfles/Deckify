import { callable } from "@decky/api";
import * as v from "valibot";
import { withAbortSignal } from "../coalesce";
import type { GenericOkResult } from "../../contracts/rpc";
import {
  FeatureStatusSchema,
  FeatureStatusesResultSchema,
  GenericOkResultSchema,
  ImageResultSchema,
} from "../../contracts/validators";

export type RpcBackupSource = "backups" | "downloads";
export type RpcBackupScope = "full" | "layout";

export interface RpcLayoutKeyDiff {
  key: string;
  current: unknown;
  incoming: unknown;
}

export interface RpcProfileBackupPreviewResult extends GenericOkResult {
  filename?: string;
  source?: RpcBackupSource;
  scope?: RpcBackupScope;
  source_device?: string;
  schema_version?: unknown;
  checksum_valid?: boolean;
  version_mismatch?: boolean;
  created_at?: string;
  deckify_version?: string;
  changed_layout_keys?: RpcLayoutKeyDiff[];
  protected_local_keys?: string[];
  ui_state?: Record<string, unknown>;
  summary?: {
    profiles?: number;
    pinned?: number;
    offsets?: number;
    stats_hours?: number;
    [key: string]: unknown;
  };
  diff?: {
    added_profiles?: number;
    updated_profiles?: number;
    added_pinned?: number;
    added_offsets?: number;
    [key: string]: unknown;
  };
}

export interface RpcSafeModeCheck {
  id: string;
  name: string;
  ok: boolean;
  status: "ok" | "warn" | "fail";
  detail: string;
  affected_features: string[];
  evidence: string[];
}

export interface RpcSafeModeDiagnosticsResult extends GenericOkResult {
  healthy?: boolean;
  checks?: RpcSafeModeCheck[];
  failing_features?: string[];
  safe_mode_active?: boolean;
  has_snapshot?: boolean;
  snapshot_features?: Record<string, boolean>;
}

export interface RpcSafeModeStatusResult extends GenericOkResult {
  safe_mode_active?: boolean;
  has_snapshot?: boolean;
  snapshot_features?: Record<string, boolean>;
  quarantined_features?: string[];
}

export class RpcValidationError extends Error {
  public readonly method: string;
  public readonly issues: v.BaseIssue<unknown>[];

  constructor(method: string, issues: v.BaseIssue<unknown>[]) {
    const summary = issues
      .slice(0, 3)
      .map((issue) => {
        const path = issue.path?.map((p) => String(p.key)).join(".") || "<root>";
        return `${path}: ${issue.message}`;
      })
      .join("; ");
    super(`RPC validation failed for "${method}": ${summary}`);
    this.name = "RpcValidationError";
    this.method = method;
    this.issues = issues;
  }
}

let strictOverride: boolean | null = null;

export const setStrictValidationOverride = (override: boolean | null): void => {
  strictOverride = override;
};

export const isStrictValidationEnv = (): boolean => {
  if (strictOverride !== null) {
    return strictOverride;
  }
  const metaEnv = (import.meta as unknown as { env?: Record<string, unknown> })?.env;
  if (metaEnv?.MODE === "test" || metaEnv?.DEV === true) {
    return true;
  }
  if (typeof process !== "undefined" && process.env) {
    if (process.env.VITEST === "true" || process.env.NODE_ENV === "test") {
      return true;
    }
    if (process.env.NODE_ENV && process.env.NODE_ENV !== "production") {
      return true;
    }
  }
  return false;
};

export async function invokeValidated<TArgs extends unknown[], TReturn>(
  method: string,
  schema: v.BaseSchema<unknown, TReturn, v.BaseIssue<unknown>>,
  ...args: TArgs
): Promise<TReturn> {
  const fn = callable<TArgs, unknown>(method);
  const raw = await fn(...args);
  const parsed = v.safeParse(schema, raw);
  if (parsed.success) {
    return parsed.output;
  }
  if (isStrictValidationEnv()) {
    throw new RpcValidationError(method, parsed.issues);
  }
  console.warn(`[Deckify RPC] Validation warning for ${method}:`, parsed.issues);
  return raw as TReturn;
}

export async function invokeValidatedWithSignal<TArgs extends unknown[], TReturn>(
  method: string,
  schema: v.BaseSchema<unknown, TReturn, v.BaseIssue<unknown>>,
  signal: AbortSignal | undefined,
  ...args: TArgs
): Promise<TReturn> {
  return withAbortSignal(invokeValidated(method, schema, ...args), signal);
}

export const invokeOk = <TArgs extends unknown[], TReturn = GenericOkResult>(
  method: string,
  ...args: TArgs
): Promise<TReturn> =>
  invokeValidated<TArgs, TReturn>(
    method,
    GenericOkResultSchema as unknown as v.BaseSchema<unknown, TReturn, v.BaseIssue<unknown>>,
    ...args,
  );

export const FeatureStatusesUnionSchema = v.union([
  v.array(FeatureStatusSchema),
  FeatureStatusesResultSchema,
]);

export const ImageResultUnionSchema = v.union([
  ImageResultSchema,
  v.string(),
  v.null(),
]);

export const InstalledGamesSchema = v.union([
  v.array(v.record(v.string(), v.unknown())),
  GenericOkResultSchema,
]);

export const SoundtrackProfilesSchema = v.record(v.string(), v.unknown());

export const SettingsDictSchema = v.record(v.string(), v.unknown());
