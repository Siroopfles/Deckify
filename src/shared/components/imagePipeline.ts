import { rpcClient } from "../../core/rpcClient";

export const backendGetImage = rpcClient.getImage;

// --- Strict image/URL validation (47-05: FE-CORE-17, APP-03/22/25, SH-03/05) ---
// Defense-in-depth in the CEF renderer: never trust prefix checks such as
// startsWith("http://127.0.0.1") (127.0.0.1.evil.com bypass) or broad
// startsWith("data:") (data:text/html / data:image/svg+xml XSS).

export const SAFE_RASTER_DATA_URI_RE =
  /^data:image\/(png|jpe?g|gif|webp|avif|bmp);base64,[A-Za-z0-9+/=\s]+$/i;

const LOCAL_COVER_RE = /^local-cover:\/\/[0-9a-f]{64}$/;

// Exact remote image hosts the backend Base64 proxy accepts (mirrors
// py_modules/integrations/images/proxy.py ALLOWED_IMAGE_HOSTS, INT-16).
// Exact-host only: no suffix matching, so lookalike subdomains never pass.
// Steam cover hosts stay included for zero feature loss (game covers use
// the same proxy).
export const ALLOWED_REMOTE_IMAGE_HOSTS: ReadonlySet<string> = new Set([
  "i.scdn.co",
  "mosaic.scdn.co",
  "image-cdn-ak.spotifycdn.com",
  "image-cdn-fa.spotifycdn.com",
  "image-cdn-ak.spotifycdn.net",
  "image-cdn-fa.spotifycdn.net",
  "wrapped-images.spotifycdn.com",
  "seed-mix-image.spotifycdn.com",
  "seeded-session-images.scdn.co",
  "pickasso.spotifycdn.com",
  "charts-images.scdn.co",
  "lineup-images.scdn.co",
  "newjams-images.scdn.co",
  "thisis-images.spotifycdn.com",
  "lexicon-assets.spotifycdn.com",
  "daily-mix.scdn.co",
  "t.scdn.co",
  "canvaz.scdn.co",
  "cdn.cloudflare.steamstatic.com",
  "shared.fastly.steamstatic.com",
  "shared.akamai.steamstatic.com",
  "steamcdn-a.akamaihd.net",
  "store.steampowered.com",
  "cdn.steampowered.com",
]);

function hasUnsafeUrlChars(raw: string): boolean {
  // Backslashes and control chars (incl. CR/LF) can smuggle a different
  // origin past URL parsing or break out of CSS url("...") quoting.
  // eslint-disable-next-line no-control-regex -- SH-03/SH-05: control chars in a URL are exactly what this guard rejects
  return /[\\\u0000-\u001f\u007f]/.test(raw);
}

function parseUrl(raw: unknown): URL | null {
  if (typeof raw !== "string" || raw.length === 0 || hasUnsafeUrlChars(raw)) return null;
  try {
    return new URL(raw);
  } catch {
    return null;
  }
}

export function isSafeImageDataUri(raw: unknown): boolean {
  return typeof raw === "string" && SAFE_RASTER_DATA_URI_RE.test(raw);
}

export function isSafeLoopbackImageUrl(raw: unknown): boolean {
  const url = parseUrl(raw);
  if (!url) return false;
  if (url.protocol !== "http:" && url.protocol !== "https:") return false;
  if (url.username || url.password) return false;
  return url.hostname === "127.0.0.1" || url.hostname === "localhost";
}

/** URLs safe to hand directly to <img src> / CSS in GamepadUI (CSP-safe). */
export function isSafeDirectImageUrl(raw: unknown): boolean {
  return isSafeImageDataUri(raw) || isSafeLoopbackImageUrl(raw);
}

export function resolveSafeDirectImageUrl(raw?: string | null): string | null {
  return isSafeDirectImageUrl(raw) ? (raw as string) : null;
}

/** Remote URLs safe to send to the backend Base64 proxy (never rendered raw). */
export function isSafeRemoteImageUrl(raw: unknown): boolean {
  const url = parseUrl(raw);
  if (!url) return false;
  if (url.protocol !== "https:") return false;
  if (url.username || url.password) return false;
  return ALLOWED_REMOTE_IMAGE_HOSTS.has(url.hostname);
}

export function isSafeLocalCoverUrl(raw: unknown): boolean {
  return typeof raw === "string" && LOCAL_COVER_RE.test(raw);
}

/** Anything the image pipeline may resolve through the backend proxy. */
export function isSafeFetchableImageUrl(raw: unknown): boolean {
  return isSafeRemoteImageUrl(raw) || isSafeLocalCoverUrl(raw);
}

/**
 * Artwork value safe to pass onward: direct CSP-safe URLs as-is, allowlisted
 * remote/local-cover URLs for DeckifyImage/backend proxying. Everything else
 * (prefix-bypass loopback, SVG/HTML data URIs, arbitrary hosts) is dropped.
 */
export function resolveSafeArtworkUrl(raw?: string | null): string | null {
  if (typeof raw !== "string" || raw.length === 0) return null;
  return isSafeDirectImageUrl(raw) || isSafeFetchableImageUrl(raw) ? raw : null;
}

/** Spotify Canvas video URL: https + exact scdn.co host family only (APP-22). */
export function isValidCanvasUrl(raw: unknown): boolean {
  const url = parseUrl(raw);
  if (!url) return false;
  if (url.protocol !== "https:") return false;
  if (url.username || url.password) return false;
  return url.hostname === "scdn.co" || url.hostname.endsWith(".scdn.co");
}

/**
 * Quoted CSS backgroundImage value for artwork, or undefined when unsafe.
 * Only CSP-safe direct URLs are interpolated (validated + quoted, rejecting
 * quotes/backslashes/control chars); allowlisted remote artwork is used
 * only via its already-proxied cached data URI, never as a raw external URL.
 */
export function safeCssBackgroundImage(
  artwork?: string | null,
  cachedDataUrl?: string | null,
): string | undefined {
  const direct = resolveSafeDirectImageUrl(artwork);
  const candidate =
    direct ??
    (isSafeFetchableImageUrl(artwork) ? resolveSafeDirectImageUrl(cachedDataUrl) : null);
  if (!candidate || /["'()]/.test(candidate)) return undefined;
  return `url("${candidate}")`;
}

export class ImageLruCache {
  private map = new Map<string, string>();
  constructor(private capacity: number = 150) {}

  get(key: string): string | undefined {
    const val = this.map.get(key);
    if (val !== undefined) {
      this.map.delete(key);
      this.map.set(key, val);
    }
    return val;
  }

  set(key: string, value: string): void {
    if (this.map.has(key)) {
      this.map.delete(key);
    } else if (this.map.size >= this.capacity) {
      const oldestKey = this.map.keys().next().value;
      /* v8 ignore start -- capacity >= 1 guarantees an oldest key exists when full */
      if (oldestKey !== undefined) {
      /* v8 ignore stop -- end capacity >= 1 guarantees an oldest key exists when full */
        this.map.delete(oldestKey);
      }
    }
    this.map.set(key, value);
  }

  has(key: string): boolean {
    return this.map.has(key);
  }

  clear(): void {
    this.map.clear();
  }

  get size(): number {
    return this.map.size;
  }
}

function makeAbortError(): Error {
  const err = new Error("Image request aborted");
  err.name = "AbortError";
  return err;
}

export class ImageRequestQueue {
  private activeCount = 0;
  private queue: Array<() => void> = [];

  constructor(private maxConcurrent: number = 4) {}

  /**
   * SH-05: queued (not yet started) requests can be cancelled via
   * AbortSignal so scrolled-past VirtualList items never head-of-line
   * block the FIFO queue. Already-running tasks finish normally; callers
   * ignore their result after aborting.
   */
  enqueue<T>(task: () => Promise<T>, signal?: AbortSignal): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      if (signal?.aborted) {
        reject(makeAbortError());
        return;
      }
      let started = false;
      const onAbort = () => {
        /* v8 ignore start -- defensive race guard if abort fires after task started */
        if (started) return;
        /* v8 ignore stop -- end defensive race guard if abort fires after task started */
        const idx = this.queue.indexOf(run);
        /* v8 ignore start -- queued task is always present until started */
        if (idx >= 0) {
        /* v8 ignore stop -- end queued task is always present until started */
          this.queue.splice(idx, 1);
          reject(makeAbortError());
        }
      };
      const run = () => {
        started = true;
        signal?.removeEventListener("abort", onAbort);
        this.activeCount++;
        let promise: Promise<T>;
        try {
          promise = Promise.resolve(task());
        } catch (err) {
          promise = Promise.reject(err);
        }
        promise
          .then(resolve)
          .catch(reject)
          .finally(() => {
            this.activeCount--;
            this.next();
          });
      };

      if (this.activeCount < this.maxConcurrent) {
        run();
      } else {
        this.queue.push(run);
        signal?.addEventListener("abort", onAbort, { once: true });
      }
    });
  }

  private next(): void {
    while (this.queue.length > 0 && this.activeCount < this.maxConcurrent) {
      const nextTask = this.queue.shift();
      /* v8 ignore start -- loop guard guarantees queue is non-empty */
      if (nextTask) nextTask();
      /* v8 ignore stop -- end loop guard guarantees queue is non-empty */
    }
  }

  get pending(): number {
    return this.queue.length;
  }

  get active(): number {
    return this.activeCount;
  }
}

export const imgMemoryCache = new ImageLruCache(150);
export const imgRequestQueue = new ImageRequestQueue(4);
export const imgPending = new Map<string, Promise<string | null>>();

export function clearImageCache(): void {
  imgMemoryCache.clear();
  imgPending.clear();
}

export function fetchWithQueueAndCache(
  src: string,
  options?: { signal?: AbortSignal },
): Promise<string | null> {
  // SH-05: only allowlisted remote/local-cover URLs reach the backend
  // proxy; non-https, prefix-bypass and non-raster data URIs are rejected
  // locally. Raster data URIs are already CSP-safe and returned as-is.
  if (isSafeImageDataUri(src)) {
    return Promise.resolve(src);
  }
  if (!isSafeFetchableImageUrl(src)) {
    return Promise.resolve(null);
  }
  const signal = options?.signal;
  if (signal?.aborted) {
    return Promise.resolve(null);
  }
  const cached = imgMemoryCache.get(src);
  if (cached !== undefined) {
    return Promise.resolve(cached);
  }
  let promise = imgPending.get(src);
  if (!promise) {
    // 54-03 (D-04, UX-03): Never bind the first caller's AbortSignal to the
    // shared queued/in-flight task; otherwise aborting caller A would reject
    // or cancel sibling callers awaiting the same imgPending entry.
    promise = imgRequestQueue
      .enqueue(() => backendGetImage(src))
      .then((res) => {
        // Defense-in-depth: only cache/render raster data URIs from the proxy.
        if (res && res.ok && res.data_url && isSafeImageDataUri(res.data_url)) {
          imgMemoryCache.set(src, res.data_url);
          return res.data_url;
        }
        return null;
      })
      .catch(() => null)
      .finally(() => {
        imgPending.delete(src);
      });
    imgPending.set(src, promise);
  }
  if (signal) {
    // Per-caller abort isolation: aborting this caller resolves null for it
    // without cancelling or poisoning the shared fetch other consumers await.
    const shared = promise;
    return new Promise<string | null>((resolve) => {
      const onAbort = () => resolve(null);
      signal.addEventListener("abort", onAbort, { once: true });
      void shared.then((value) => {
        signal.removeEventListener("abort", onAbort);
        resolve(signal.aborted ? null : value);
      });
    });
  }
  return promise;
}
