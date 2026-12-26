import type { SyncedLine } from "../../contracts/types";

export interface KlyricWord {
  start_ms: number;
  duration_ms: number;
  text: string;
}

export interface KlyricLine {
  timeMs: number;
  durationMs: number;
  text: string;
  words: KlyricWord[];
}

export interface TlyricLine {
  timeMs: number;
  text: string;
}

const KLYRIC_LINE_RE = /^\[(\d+),(\d+)\](.*)$/;
const KLYRIC_WORD_RE = /\((\d+),(\d+)(,\d+)?\)(.*?)(?=\(\d+,\d+(?:,\d+)?\)|$)/g;
const LRC_TIMESTAMP_RE = /^\[(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?\](.*)$/;

function parseLrcTimestampLine(line: string): { timeMs: number; text: string } | null {
  const m = LRC_TIMESTAMP_RE.exec(line.trim());
  if (!m) return null;
  const min = Number(m[1]);
  const sec = Number(m[2]);
  const fracRaw = m[3] ?? "0";
  const fracMs =
    fracRaw.length === 3
      ? Number(fracRaw)
      : fracRaw.length === 2
        ? Number(fracRaw) * 10
        : Number(fracRaw) * 100;
  /* v8 ignore start -- defensive guard for non-finite regex-parsed timestamp digits */
  if (!Number.isFinite(min) || !Number.isFinite(sec) || !Number.isFinite(fracMs)) return null;
  /* v8 ignore stop -- end defensive guard for non-finite regex-parsed timestamp digits */
  /* v8 ignore start -- defensive nullish fallback on optional lyric text group */
  return { timeMs: (min * 60 + sec) * 1000 + fracMs, text: (m[4] ?? "").trim() };
  /* v8 ignore stop -- end defensive nullish fallback on optional lyric text group */
}

export function parseKlyric(raw: string): KlyricLine[] {
  if (!raw || typeof raw !== "string") return [];
  const results: KlyricLine[] = [];
  for (const rawLine of raw.split(/\r?\n/)) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;
    const km = KLYRIC_LINE_RE.exec(trimmed);
    if (km) {
      const startMs = Number(km[1]);
      const durMs = Number(km[2]);
      /* v8 ignore start -- defensive nullish fallback on klyric body capture group */
      const body = km[3] ?? "";
      /* v8 ignore stop -- end defensive nullish fallback on klyric body capture group */
      const rawWords: Array<{ rawStart: number; duration_ms: number; text: string; hasThirdField: boolean }> = [];
      KLYRIC_WORD_RE.lastIndex = 0;
      let wm: RegExpExecArray | null;
      while ((wm = KLYRIC_WORD_RE.exec(body)) !== null) {
        rawWords.push({
          rawStart: Number(wm[1]),
          duration_ms: Number(wm[2]),
          /* v8 ignore start -- defensive nullish fallback on klyric word capture group */
          text: wm[4] ?? "",
          /* v8 ignore stop -- end defensive nullish fallback on klyric word capture group */
          hasThirdField: Boolean(wm[3]),
        });
      }
      // NetEase YRC lines carry absolute timestamps (>= line startMs), while
      // classic KLYRIC lines carry relative offsets starting at 0.
      const isAbsoluteYrc =
        rawWords.length > 0 &&
        startMs > 0 &&
        rawWords[0].rawStart >= startMs &&
        (rawWords.every((w) => w.rawStart >= startMs) || rawWords.some((w) => w.hasThirdField));
      const words: KlyricWord[] = rawWords.map((w) => ({
        start_ms: isAbsoluteYrc ? w.rawStart : startMs + w.rawStart,
        duration_ms: w.duration_ms,
        text: w.text,
      }));
      const text = words.length > 0 ? words.map((w) => w.text).join("") : body.trim();
      results.push({ timeMs: startMs, durationMs: durMs, text, words });
      continue;
    }
    const fallback = parseLrcTimestampLine(trimmed);
    if (fallback) {
      results.push({ timeMs: fallback.timeMs, durationMs: 0, text: fallback.text, words: [] });
    }
  }
  return results.sort((a, b) => a.timeMs - b.timeMs);
}

export function parseTlyric(raw: string): TlyricLine[] {
  if (!raw || typeof raw !== "string") return [];
  const results: TlyricLine[] = [];
  for (const rawLine of raw.split(/\r?\n/)) {
    const parsed = parseLrcTimestampLine(rawLine);
    if (parsed && parsed.text) results.push(parsed);
  }
  return results.sort((a, b) => a.timeMs - b.timeMs);
}

export function matchTlyricLine(
  tlyricLines: TlyricLine[],
  timeMs: number,
  toleranceMs = 500,
): string | null {
  let bestText: string | null = null;
  let bestDiff = toleranceMs + 1;
  for (const entry of tlyricLines) {
    const diff = Math.abs(entry.timeMs - timeMs);
    if (diff <= toleranceMs && diff < bestDiff) {
      bestDiff = diff;
      bestText = entry.text;
    }
  }
  return bestText;
}

export function readKlyricWords(line: SyncedLine): KlyricWord[] {
  const raw = (line as { words?: unknown }).words;
  if (!Array.isArray(raw)) return [];
  const words: KlyricWord[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== "object") continue;
    const obj = entry as Record<string, unknown>;
    const startMs = Number(obj.start_ms ?? obj.startMs ?? 0);
    const durationMs = Number(obj.duration_ms ?? obj.durationMs ?? 0);
    const text = typeof obj.text === "string" ? obj.text : "";
    if (Number.isFinite(startMs) && Number.isFinite(durationMs) && text) {
      words.push({ start_ms: startMs, duration_ms: durationMs, text });
    }
  }
  return words;
}

export function readTranslationText(line: SyncedLine): string | null {
  const raw = (line as { translation?: unknown }).translation;
  return typeof raw === "string" && raw.trim().length > 0 ? raw.trim() : null;
}

/**
 * Generates a stable React key for a synced or plain lyric line.
 */
export function buildLyricLineKey(timeMs: number, text: string, fallbackIndex: number): string {
  const snippet = (text || "").slice(0, 12);
  return `${timeMs}-${snippet}-${fallbackIndex}`;
}
