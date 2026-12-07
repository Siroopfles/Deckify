import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { createVcrServer, scrubTokenPayload } from "./mswServer";

const vcrServer = createVcrServer();

beforeAll(() => {
  vcrServer.listen();
});

afterEach(() => {
  vcrServer.reset();
});

afterAll(() => {
  vcrServer.close();
});

describe("Offline MSW VCR integration (TEST-04, D-02)", () => {
  it("replays Spotify Web API playback state offline", async () => {
    const res = await fetch("https://api.spotify.com/v1/me/player", {
      headers: { Authorization: "Bearer REDACTED" },
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      is_playing: boolean;
      item: { id: string; name: string };
    };
    expect(body.is_playing).toBe(true);
    expect(body.item.id).toBe("track_vcr_001");
  });

  it("scrubs OAuth tokens in Spotify token responses", async () => {
    const res = await fetch("https://accounts.spotify.com/api/token", {
      method: "POST",
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      access_token: string;
      refresh_token: string;
      token_type: string;
    };
    expect(body.access_token).toBe("REDACTED");
    expect(body.refresh_token).toBe("REDACTED");
    expect(body.token_type).toBe("Bearer");
  });

  it("replays LRCLIB synced lyrics offline", async () => {
    const res = await fetch(
      "https://lrclib.net/api/get?artist_name=Deckify+Test+Artist&track_name=Offline+Cassette+Track",
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as { id: number; syncedLyrics: string };
    expect(body.id).toBe(1001);
    expect(body.syncedLyrics).toContain("[00:01.00]");
  });

  it("replays Steam CDP /json target list offline", async () => {
    const res = await fetch("http://127.0.0.1:8080/json");
    expect(res.status).toBe(200);
    const targets = (await res.json()) as Array<{
      id: string;
      webSocketDebuggerUrl: string;
    }>;
    expect(targets).toHaveLength(1);
    expect(targets[0].id).toBe("cdp_page_deck_ui");
  });

  it("recursively scrubs access_token, refresh_token, client_secret, and authorization", () => {
    const scrubbed = scrubTokenPayload({
      access_token: "secret-a",
      refresh_token: "secret-r",
      client_secret: "secret-c",
      Authorization: "Bearer secret-auth",
      nested: [{ access_token: "nested-secret", keep: "ok" }],
    });
    expect(scrubbed).toEqual({
      access_token: "REDACTED",
      refresh_token: "REDACTED",
      client_secret: "REDACTED",
      Authorization: "REDACTED",
      nested: [{ access_token: "REDACTED", keep: "ok" }],
    });
  });

  it("rejects unrecorded requests via onUnhandledRequest='error'", async () => {
    await expect(
      fetch("https://api.spotify.com/v1/unrecorded-endpoint"),
    ).rejects.toThrow();
  });
});
