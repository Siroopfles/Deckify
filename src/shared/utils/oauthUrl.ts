/**
 * Strict allowlist validator for OAuth QR landing URLs.
 *
 * Allows only `https:`, `http://127.0.0.1`, and `http://localhost`.
 * Rejects empty/non-string values, backslashes, ASCII control characters,
 * embedded credentials (userinfo), and schemes like `javascript:` or `data:`.
 */
export function isSafeQrLandingUrl(raw: unknown): boolean {
  if (typeof raw !== "string" || raw.length === 0) return false;
  // eslint-disable-next-line no-control-regex
  if (/[\\\u0000-\u001f\u007f]/.test(raw)) return false;
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return false;
  }
  if (parsed.username || parsed.password) return false;
  if (parsed.protocol === "https:") return true;
  if (
    parsed.protocol === "http:" &&
    (parsed.hostname === "127.0.0.1" || parsed.hostname === "localhost")
  ) {
    return true;
  }
  return false;
}
