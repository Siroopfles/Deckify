/**
 * Shared client-side input validators enforced before RPC dispatch (FE-CORE-25, D-11).
 *
 * These helpers are designed to be reused by both `src/core/rpc/*` wrappers and
 * UI form fields for immediate feedback before sending requests to Python.
 */

export interface ClientValidationSuccess {
  ok: true;
  value: string;
}

export interface ClientValidationFailure {
  ok: false;
  error: string;
}

export type ClientValidationResult = ClientValidationSuccess | ClientValidationFailure;

export interface SafeUrlOptions {
  /** Defaults to `["https:", "http:"]`. */
  allowedProtocols?: ReadonlyArray<string>;
}

const SHA256_HEX_RE = /^[a-fA-F0-9]{64}$/;
// Matches ASCII C0 control characters and DEL (U+0000..U+001F, U+007F).
// eslint-disable-next-line no-control-regex
const CONTROL_CHARS_RE = /[\u0000-\u001f\u007f]/;

const DEFAULT_ALLOWED_PROTOCOLS: ReadonlyArray<string> = ["https:", "http:"];

/**
 * Validates that a URL is well-formed and uses an allowed protocol (`https:` / `http:` by default).
 * Rejects `javascript:`, `data:`, `file:`, control characters, and malformed URLs.
 */
export function validateSafeUrl(
  value: string,
  options: SafeUrlOptions = {},
): ClientValidationResult {
  if (typeof value !== "string") {
    return { ok: false, error: "URL must be a string." };
  }
  const trimmed = value.trim();
  if (!trimmed) {
    return { ok: false, error: "URL must not be empty." };
  }
  if (CONTROL_CHARS_RE.test(trimmed)) {
    return { ok: false, error: "URL must not contain control characters." };
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, error: "URL is malformed." };
  }
  const allowed = options.allowedProtocols ?? DEFAULT_ALLOWED_PROTOCOLS;
  if (!allowed.includes(parsed.protocol)) {
    return {
      ok: false,
      error: `URL protocol "${parsed.protocol}" is not allowed.`,
    };
  }
  return { ok: true, value: trimmed };
}

/**
 * Validates a SHA-256 hex digest (exactly 64 hexadecimal characters).
 */
export function validateSha256(value: string): ClientValidationResult {
  if (typeof value !== "string") {
    return { ok: false, error: "SHA-256 checksum must be a string." };
  }
  const trimmed = value.trim();
  if (!SHA256_HEX_RE.test(trimmed)) {
    return {
      ok: false,
      error: "SHA-256 checksum must be exactly 64 hexadecimal characters.",
    };
  }
  return { ok: true, value: trimmed.toLowerCase() };
}

/**
 * Validates a bare filename against path traversal and control-character injection.
 * Rejects empty strings, `.`, `..`, `/`, `\`, any `..` sequence, null bytes, and control chars.
 */
export function validateSafeFilename(value: string): ClientValidationResult {
  if (typeof value !== "string") {
    return { ok: false, error: "Filename must be a string." };
  }
  if (!value || value.trim().length === 0) {
    return { ok: false, error: "Filename must not be empty." };
  }
  if (CONTROL_CHARS_RE.test(value)) {
    return { ok: false, error: "Filename must not contain control characters or null bytes." };
  }
  if (value.includes("/") || value.includes("\\")) {
    return { ok: false, error: "Filename must not contain path separators." };
  }
  if (value === "." || value === ".." || value.includes("..")) {
    return { ok: false, error: "Filename must not contain parent directory traversal ('..')." };
  }
  return { ok: true, value };
}

/**
 * Helper for returning a structured fail-closed RPC validation error before dispatch.
 */
export function createClientValidationError(message: string): {
  ok: false;
  error: { code: "validation_error"; message: string; retryable: false };
} {
  return {
    ok: false,
    error: {
      code: "validation_error",
      message,
      retryable: false,
    },
  };
}
