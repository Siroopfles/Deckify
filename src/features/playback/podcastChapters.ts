export interface PodcastChapter {
  startMs: number;
  label: string;
  timestampLabel: string;
  durationMs?: number;
}

export const SMART_PREV_THRESHOLD_MS = 3000;

const BLOCK_BREAK_RE = /<\s*(?:br\s*\/?|\/\s*(?:p|div|li|h[1-6]))\s*>/gi;
const HTML_TAG_RE = /<[^>]*>/g;
const NUMERIC_HEX_ENTITY_RE = /&#x([0-9a-fA-F]+);/g;
const NUMERIC_DEC_ENTITY_RE = /&#(\d+);/g;

const STRICT_CHAPTER_LINE_RE =
  /^\s*(?:[-•*]\s+)?(?:\[|\()?((?:\d{1,2}:)?\d{1,2}:\d{2})(?:\]|\))?\s*[-–—:|•]?\s+(.+)$/;

const NAMED_HTML_ENTITIES: Record<string, string> = {
  "&amp;": "&",
  "&lt;": "<",
  "&gt;": ">",
  "&quot;": '"',
  "&#39;": "'",
  "&apos;": "'",
  "&nbsp;": " ",
};

const NAMED_ENTITY_RE = /&(?:amp|lt|gt|quot|#39|apos|nbsp);/gi;

function decodeHtmlEntities(text: string): string {
  return text
    .replace(NUMERIC_HEX_ENTITY_RE, (full, hex: string) => {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) && code >= 0 && code <= 0x10ffff ? String.fromCodePoint(code) : full;
    })
    .replace(NUMERIC_DEC_ENTITY_RE, (full, dec: string) => {
      const code = Number.parseInt(dec, 10);
      return Number.isFinite(code) && code >= 0 && code <= 0x10ffff ? String.fromCodePoint(code) : full;
    })
    .replace(NAMED_ENTITY_RE, (entity) => NAMED_HTML_ENTITIES[entity.toLowerCase()] ?? entity);
}

/**
 * Strips HTML tags to plain text, converting common block/break tags to newlines
 * and decoding common named and numeric entities without using DOM/innerHTML.
 */
export function stripHtmlToText(input: string): string {
  if (!input || typeof input !== "string") return "";
  const normalized = input.replace(/\r\n?/g, "\n");
  const withBreaks = normalized.replace(BLOCK_BREAK_RE, "\n");
  const withoutTags = withBreaks.replace(HTML_TAG_RE, "");
  return decodeHtmlEntities(withoutTags);
}

function parseChapterTimestampMs(rawTs: string): number {
  const parts = rawTs.split(":").map((p) => Number(p));
  if (parts.some((n) => !Number.isFinite(n) || n < 0)) return -1;
  if (parts.length === 2) {
    const [min, sec] = parts;
    return min < 60 && sec < 60 ? (min * 60 + sec) * 1000 : -1;
  }
  if (parts.length === 3) {
    const [hr, min, sec] = parts;
    return min < 60 && sec < 60 ? (hr * 3600 + min * 60 + sec) * 1000 : -1;
  }
  return -1;
}

/**
 * Strictly parses podcast chapter timestamps anchored to the start of each line.
 * Rejects mid-sentence times, invalid minutes/seconds (>= 60), out-of-bounds times,
 * and deduplicates identical startMs values. Returns [] when fewer than 2 chapters exist.
 */
export function parsePodcastChapters(description: string, durationMs: number): PodcastChapter[] {
  if (!description || typeof description !== "string") return [];
  const plainText = stripHtmlToText(description);
  const chaptersByMs = new Map<number, PodcastChapter>();

  for (const line of plainText.split("\n")) {
    const match = STRICT_CHAPTER_LINE_RE.exec(line);
    if (!match) continue;
    const rawTs = match[1];
    const rawLabel = (match[2] ?? "").trim();
    if (!rawLabel) continue;
    const startMs = parseChapterTimestampMs(rawTs);
    if (startMs < 0 || (durationMs > 0 && startMs >= durationMs)) continue;
    if (!chaptersByMs.has(startMs)) {
      chaptersByMs.set(startMs, { startMs, label: rawLabel, timestampLabel: rawTs });
    }
  }

  const sorted = Array.from(chaptersByMs.values()).sort((a, b) => a.startMs - b.startMs);
  if (sorted.length < 2) return [];

  return sorted.map((chapter, index) => {
    if (index < sorted.length - 1) {
      return { ...chapter, durationMs: sorted[index + 1].startMs - chapter.startMs };
    }
    if (durationMs > chapter.startMs) {
      return { ...chapter, durationMs: durationMs - chapter.startMs };
    }
    return chapter;
  });
}

export function getActiveChapterIndex(chapters: PodcastChapter[], positionMs: number): number {
  if (chapters.length === 0) return -1;
  let activeIndex = 0;
  for (let i = 1; i < chapters.length; i++) {
    if (positionMs >= chapters[i].startMs) activeIndex = i;
    else break;
  }
  return activeIndex;
}

export function getSmartPrevChapterTarget(chapters: PodcastChapter[], positionMs: number): number | null {
  if (chapters.length === 0) return null;
  const activeIndex = getActiveChapterIndex(chapters, positionMs);
  const active = chapters[activeIndex];
  if (positionMs - active.startMs > SMART_PREV_THRESHOLD_MS) {
    return active.startMs;
  }
  return chapters[Math.max(0, activeIndex - 1)].startMs;
}

export function getSmartNextChapterTarget(chapters: PodcastChapter[], positionMs: number): number | null {
  if (chapters.length === 0) return null;
  const activeIndex = getActiveChapterIndex(chapters, positionMs);
  if (activeIndex >= chapters.length - 1) return null;
  return chapters[activeIndex + 1].startMs;
}
