import { describe, it, expect } from "vitest";
import { formatMs, parseLrc } from "./utils";

describe("Frontend Utilities", () => {
  describe("formatMs", () => {
    it("formats 0, negative, and non-finite numbers as 0:00", () => {
      expect(formatMs(0)).toBe("0:00");
      expect(formatMs(-500)).toBe("0:00");
      expect(formatMs(Number.NaN)).toBe("0:00");
      expect(formatMs(Number.POSITIVE_INFINITY)).toBe("0:00");
    });

    it("formats seconds with leading zeros", () => {
      expect(formatMs(65000)).toBe("1:05");
    });

    it("formats minutes and seconds properly", () => {
      expect(formatMs(185000)).toBe("3:05");
      expect(formatMs(240000)).toBe("4:00");
      expect(formatMs(75000)).toBe("1:15");
    });
  });

  describe("parseLrc", () => {
    it("returns empty array for empty input", () => {
      expect(parseLrc("")).toEqual([]);
    });

    it("parses synchronized LRC lines including optional fractional seconds", () => {
      const lrc = `
[00:12.50]First line of lyrics
[00:15.80]Second line of lyrics
[01:05.120]Chorus starts here
[01:10]Line without ms
`;
      const parsed = parseLrc(lrc);
      expect(parsed).toHaveLength(4);
      expect(parsed[0]).toEqual({ time_ms: 12500, text: "First line of lyrics" });
      expect(parsed[1]).toEqual({ time_ms: 15800, text: "Second line of lyrics" });
      expect(parsed[2]).toEqual({ time_ms: 65120, text: "Chorus starts here" });
      expect(parsed[3]).toEqual({ time_ms: 70000, text: "Line without ms" });
    });

    it("sorts unsorted LRC entries in chronological order", () => {
      const lrc = `
[00:20.00]Line 2
[00:10.00]Line 1
`;
      const parsed = parseLrc(lrc);
      expect(parsed).toHaveLength(2);
      expect(parsed[0].text).toBe("Line 1");
      expect(parsed[1].text).toBe("Line 2");
    });

    it("ignores empty, whitespace, metadata, and blank-lyric lines", () => {
      const lrc = `
[ar:Artist Name]
[ti:Track Title]
Just some plain text
   
[00:04.00]   
[00:05.00]Valid line
`;
      const parsed = parseLrc(lrc);
      expect(parsed).toHaveLength(1);
      expect(parsed[0]).toEqual({ time_ms: 5000, text: "Valid line" });
    });
  });
});
