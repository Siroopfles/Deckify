import { http, HttpResponse, type RequestHandler } from "msw";
import { setupServer, type SetupServer } from "msw/node";

const SCRUB_KEYS = new Set([
  "access_token",
  "refresh_token",
  "client_secret",
  "authorization",
]);

/**
 * Recursively scrubs OAuth tokens and secrets from JSON payloads before assertions or fixture storage.
 */
export function scrubTokenPayload<T>(obj: T): T {
  if (Array.isArray(obj)) {
    return obj.map((item) => scrubTokenPayload(item)) as unknown as T;
  }
  if (obj !== null && typeof obj === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(obj as Record<string, unknown>)) {
      if (SCRUB_KEYS.has(key.toLowerCase())) {
        out[key] = "REDACTED";
      } else {
        out[key] = scrubTokenPayload(value);
      }
    }
    return out as T;
  }
  return obj;
}

export const defaultHandlers: RequestHandler[] = [
  http.get("https://api.spotify.com/v1/me/player", () => {
    return HttpResponse.json({
      is_playing: true,
      progress_ms: 42000,
      item: {
        id: "track_vcr_001",
        name: "Offline Cassette Track",
        duration_ms: 195000,
        artists: [{ name: "Deckify Test Artist" }],
        album: { name: "VCR Fixtures" },
      },
      device: {
        id: "device_steam_deck",
        name: "Steam Deck",
        volume_percent: 65,
      },
    });
  }),

  http.post("https://accounts.spotify.com/api/token", () => {
    return HttpResponse.json(
      scrubTokenPayload({
        access_token: "live-token-should-never-appear",
        refresh_token: "live-refresh-should-never-appear",
        token_type: "Bearer",
        expires_in: 3600,
      }),
    );
  }),

  http.get("https://lrclib.net/api/get", () => {
    return HttpResponse.json({
      id: 1001,
      trackName: "Offline Cassette Track",
      artistName: "Deckify Test Artist",
      syncedLyrics: "[00:01.00] First offline line\n[00:05.50] Second offline line",
      plainLyrics: "First offline line\nSecond offline line",
    });
  }),

  http.get("http://127.0.0.1:8080/json", () => {
    return HttpResponse.json([
      {
        id: "cdp_page_deck_ui",
        title: "Steam Big Picture Mode",
        type: "page",
        url: "https://steamloopback.host/index.html",
        webSocketDebuggerUrl: "ws://127.0.0.1:8080/devtools/page/cdp_page_deck_ui",
      },
    ]);
  }),
];

export interface VcrServerHandle {
  server: SetupServer;
  listen: () => void;
  reset: () => void;
  close: () => void;
}

/**
 * Creates an MSW Node server with strict `onUnhandledRequest: "error"` / `onUnhandledFrame: "error"` offline enforcement.
 */
export function createVcrServer(
  handlers: RequestHandler[] = defaultHandlers,
): VcrServerHandle {
  const server = setupServer(...handlers);
  return {
    server,
    listen: () =>
      server.listen({
        onUnhandledFrame: "error",
        onUnhandledRequest: "error",
      }),
    reset: () => server.resetHandlers(),
    close: () => server.close(),
  };
}
