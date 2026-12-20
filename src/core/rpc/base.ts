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

export const asSchema = <T>(schema: v.BaseSchema<unknown, unknown, v.BaseIssue<unknown>>) =>
  schema as unknown as v.BaseSchema<unknown, T, v.BaseIssue<unknown>>;

export const DEFAULT_RPC_TIMEOUT_MS = 15000;

export class RpcTimeoutError extends Error {
  public readonly method: string;
  constructor(method: string, timeoutMs: number) {
    super(`RPC "${method}" timed out after ${timeoutMs}ms`);
    this.name = "RpcTimeoutError";
    this.method = method;
  }
}

export interface RpcValidationFailureEnvelope {
  ok: false;
  error: {
    code: "validation_error";
    message: string;
    retryable: false;
  };
}

export const isValidationFailureEnvelope = (
  value: unknown,
): value is RpcValidationFailureEnvelope => {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const rec = value as Record<string, unknown>;
  if (rec.ok !== false || !rec.error || typeof rec.error !== "object") return false;
  return (rec.error as Record<string, unknown>).code === "validation_error";
};

/** Safe issue metadata only: Valibot `.input` carries the raw RPC payload and must never be logged. */
export const redactIssues = (issues: ReadonlyArray<v.BaseIssue<unknown>>): Array<Record<string, unknown>> =>
  issues.slice(0, 10).map((issue) => ({
    path: issue.path?.map((p) => String(p.key)).join(".") || "<root>",
    kind: issue.kind,
    expected: issue.expected,
    message: String(issue.message).replace(/\s*but received[\s\S]*$/, ""), // strip embedded received value
  }));

const formatRedactedSummary = (redacted: ReadonlyArray<Record<string, unknown>>): string =>
  redacted
    .slice(0, 3)
    .map((issue) => `${String(issue.path)}: ${String(issue.message)}`)
    .join("; ");

export function invokeValidated<TArgs extends unknown[], TReturn>(
  method: string,
  schema: v.BaseSchema<unknown, TReturn, v.BaseIssue<unknown>>,
  ...args: TArgs
): Promise<TReturn> {
  const fn = callable<TArgs, unknown>(method);
  // The timeout wraps the whole call but resolves from inside the same async tick as the
  // validated result, so it adds no extra microtask hop for callers.
  return new Promise<TReturn>((resolve, reject) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      reject(new RpcTimeoutError(method, DEFAULT_RPC_TIMEOUT_MS));
    }, DEFAULT_RPC_TIMEOUT_MS);
    void (async () => {
      try {
        const raw = await fn(...args);
        if (settled) return;
        const parsed = v.safeParse(schema, raw);
        if (parsed.success) {
          settled = true;
          clearTimeout(timer);
          resolve(parsed.output);
          return;
        }
        // D-10: strictly fail-closed in all environments (production, dev, and test).
        // Never log raw `.input` payload values and never pass unvalidated data to the UI.
        const redacted = redactIssues(parsed.issues);
        console.warn(`[Deckify RPC] Validation failed for ${method}:`, redacted);
        const failure: RpcValidationFailureEnvelope = {
          ok: false,
          error: {
            code: "validation_error",
            message: `RPC validation failed for "${method}": ${formatRedactedSummary(redacted)}`,
            retryable: false,
          },
        };
        settled = true;
        clearTimeout(timer);
        resolve(failure as unknown as TReturn);
      } catch (err) {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        reject(err);
      }
    })();
  });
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
