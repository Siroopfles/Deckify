import { callable } from "@decky/api";
import * as v from "valibot";
import type { StatusResponse } from "../contracts/rpc";
import { StatusResponseSchema } from "../contracts/validators";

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

export const rpcClient = {
  getStatus: (): Promise<StatusResponse> =>
    invokeValidated<[], StatusResponse>("get_status", StatusResponseSchema),
};
