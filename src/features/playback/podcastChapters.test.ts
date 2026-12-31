import { describe, expect, it } from "vitest";
import {
  getActiveChapterIndex,
  getSmartNextChapterTarget,
  getSmartPrevChapterTarget,
  parsePodcastChapters,
  stripHtmlToText,
} from "./podcastChapters";

describe("stripHtmlToText", () => {
  it("strips tags, converts block/break tags to newlines, and decodes common entities", () => {
    const html = "<p>00:00 Intro &amp; Welcome</p><div>01:30 Q&amp;A &lt;Live&gt; &quot;Special&quot; &#39;Guest&#39;&#x21;<br/>03:00&nbsp;Wrap&#32;Up</div>";
    const text = stripHtmlToText(html);
    expect(text).toBe("00:00 Intro & Welcome\n01:30 Q&A <Live> \"Special\" 'Guest'!\n03:00 Wrap Up\n");
  });

  it("handles empty and non-string inputs safely", () => {
    expect(stripHtmlToText("")).toBe("");
    expect(stripHtmlToText(null as unknown as string)).toBe("");
  });
});

describe("parsePodcastChapters", () => {
  it("parses line-start timestamps from HTML descriptions with calculated durations", () => {
    const html = [
      "<p>Episode notes about our talk.</p>",
      "<ul>",
      "<li>00:00 - Intro &amp; Setup</li>",
      "<li>[01:30] Deep Dive</li>",
      "<li>• (1:02:03): Hour Mark</li>",
      "</ul>",
    ].join("");
    const chapters = parsePodcastChapters(html, 4000000);
    expect(chapters).toEqual([
      { startMs: 0, label: "Intro & Setup", timestampLabel: "00:00", durationMs: 90000 },
      { startMs: 90000, label: "Deep Dive", timestampLabel: "01:30", durationMs: 3633000 },
      { startMs: 3723000, label: "Hour Mark", timestampLabel: "1:02:03", durationMs: 277000 },
    ]);
  });

  it("rejects mid-sentence timestamps to prevent false positives", () => {
    const text = [
      "We met at 12:30 yesterday for coffee.",
      "Ratio 3:14 is cool and 05:20 was our departure.",
      "Talked until 1:05:00 about Steam Deck.",
    ].join("\n");
    expect(parsePodcastChapters(text, 7200000)).toEqual([]);
  });

  it("rejects invalid minutes/seconds (>= 60), out-of-bounds times, and deduplicates startMs", () => {
    const text = [
      "00:00 Start",
      "00:00 Duplicate",
      "65:00 Invalid Minutes",
      "01:60 Invalid Seconds",
      "1:65:00 Invalid Hour Minutes",
      "1:02:60 Invalid Hour Seconds",
      "10:00 Past Duration",
      "02:00 Valid End",
    ].join("\n");
    const chapters = parsePodcastChapters(text, 300000);
    expect(chapters).toEqual([
      { startMs: 0, label: "Start", timestampLabel: "00:00", durationMs: 120000 },
      { startMs: 120000, label: "Valid End", timestampLabel: "02:00", durationMs: 180000 },
    ]);
  });

  it("returns [] when fewer than 2 valid chapters exist", () => {
    expect(parsePodcastChapters("", 600000)).toEqual([]);
    expect(parsePodcastChapters("00:00 Only one", 600000)).toEqual([]);
  });

  it("omits final chapter durationMs when episode duration is 0", () => {
    const chapters = parsePodcastChapters("00:00 Intro\n01:00 Main", 0);
    expect(chapters[0].durationMs).toBe(60000);
    expect(chapters[1].durationMs).toBeUndefined();
  });
});

describe("getActiveChapterIndex and 3s-smart skip math", () => {
  const chapters = [
    { startMs: 0, label: "Intro", timestampLabel: "0:00", durationMs: 60000 },
    { startMs: 60000, label: "Topic", timestampLabel: "1:00", durationMs: 60000 },
    { startMs: 120000, label: "Outro", timestampLabel: "2:00", durationMs: 60000 },
  ];

  it("returns -1 / null for empty chapter lists", () => {
    expect(getActiveChapterIndex([], 5000)).toBe(-1);
    expect(getSmartPrevChapterTarget([], 5000)).toBeNull();
    expect(getSmartNextChapterTarget([], 5000)).toBeNull();
  });

  it("computes active chapter index accurately across boundaries", () => {
    expect(getActiveChapterIndex(chapters, 0)).toBe(0);
    expect(getActiveChapterIndex(chapters, 59999)).toBe(0);
    expect(getActiveChapterIndex(chapters, 60000)).toBe(1);
    expect(getActiveChapterIndex(chapters, 180000)).toBe(2);
  });

  it("applies 3s-smart prev logic (restart current if >3s into chapter, else jump previous)", () => {
    expect(getSmartPrevChapterTarget(chapters, 2000)).toBe(0);
    expect(getSmartPrevChapterTarget(chapters, 60000)).toBe(0);
    expect(getSmartPrevChapterTarget(chapters, 63000)).toBe(0);
    expect(getSmartPrevChapterTarget(chapters, 63001)).toBe(60000);
    expect(getSmartPrevChapterTarget(chapters, 125000)).toBe(120000);
  });

  it("computes next chapter target and returns null on final chapter", () => {
    expect(getSmartNextChapterTarget(chapters, 0)).toBe(60000);
    expect(getSmartNextChapterTarget(chapters, 65000)).toBe(120000);
    expect(getSmartNextChapterTarget(chapters, 120000)).toBeNull();
  });
});
