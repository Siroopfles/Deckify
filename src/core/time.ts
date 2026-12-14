/**
 * Monotonic timestamp helper returning milliseconds since an arbitrary origin.
 * Falls back to Date.now() when performance.now() is unavailable.
 */
export function nowMs(): number {
  return typeof performance !== "undefined" && typeof performance.now === "function"
    ? performance.now()
    : Date.now();
}
