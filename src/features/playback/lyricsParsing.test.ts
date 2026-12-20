import { describe, expect, it } from "vitest";
import {
  buildLyricLineKey,
  matchTlyricLine,
  parseKlyric,
  parseTlyric,
  readKlyricWords,
  readTranslationText,
} from "./lyricsParsing";

describe("lyricsParsing", () => {
  it("parses NetEase klyric lines with word timings and falls back to LRC", () => {
    expect(parseKlyric("")).toEqual([]);
    const parsed = parseKlyric(
      [
        "[1000,2000](0,500,0)Hel(500,500,0)lo",
        "[00:04.50]Fallback line",
        "   ",
        "[00:06.123]Millis line",
      ].join("\n"),
    );
    expect(parsed).toHaveLength(3);
    expect(parsed[0]).toEqual({
      timeMs: 1000,
      durationMs: 2000,
      text: "Hello",
      words: [
        { start_ms: 1000, duration_ms: 500, text: "Hel" },
        { start_ms: 1500, duration_ms: 500, text: "lo" },
      ],
    });
    expect(parsed[1].timeMs).toBe(4500);
    expect(parsed[1].text).toBe("Fallback line");
    expect(parsed[2].timeMs).toBe(6123);
  });

  it("parses tlyric and matches nearest line within tolerance", () => {
    expect(parseTlyric("")).toEqual([]);
    const tlines = parseTlyric("[00:01.00]Bonjour\n[00:05.00]Bonsoir\n[00:08.00]");
    expect(tlines).toEqual([
      { timeMs: 1000, text: "Bonjour" },
      { timeMs: 5000, text: "Bonsoir" },
    ]);
    expect(matchTlyricLine(tlines, 1200)).toBe("Bonjour");
    expect(matchTlyricLine(tlines, 3000)).toBeNull();
    expect(matchTlyricLine(tlines, 5400, 500)).toBe("Bonsoir");
  });

  it("reads inline klyric words and translation text safely", () => {
    expect(
      readKlyricWords({
        time_ms: 0,
        text: "Hi",
        words: [{ startMs: 100, durationMs: 200, text: "Hi" }, null, { start_ms: "bad", text: "" }],
      } as never),
    ).toEqual([{ start_ms: 100, duration_ms: 200, text: "Hi" }]);
    expect(readKlyricWords({ time_ms: 0, text: "Hi" } as never)).toEqual([]);
    expect(readTranslationText({ time_ms: 0, text: "Hi", translation: "  Salut  " } as never)).toBe("Salut");
    expect(readTranslationText({ time_ms: 0, text: "Hi", translation: "   " } as never)).toBeNull();
  });

  it("builds stable lyric line keys", () => {
    expect(buildLyricLineKey(1200, "Hello world, this is a long lyric", 0)).toBe("1200-Hello world,-0");
  });
});
