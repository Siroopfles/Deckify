export type BannerTone = "accent" | "error" | "neutral";
export type BannerPriority = "critical" | "normal" | "low";

export const BANNER_DEDUP_WINDOW_MS = 4000;
export const MAX_RECENT_NOTIFICATION_KEYS = 100;

function monotonicNow(): number {
  if (typeof performance !== "undefined" && typeof performance.now === "function") {
    return performance.now();
  }
  return Date.now();
}

function pruneAndSetRecent(
  map: Map<string, { at: number; priority: number }>,
  key: string,
  entry: { at: number; priority: number },
  now: number,
): void {
  if (map.has(key)) {
    map.delete(key);
  }
  if (map.size >= MAX_RECENT_NOTIFICATION_KEYS) {
    for (const [k, v] of Array.from(map.entries())) {
      if (now - v.at >= BANNER_DEDUP_WINDOW_MS) {
        map.delete(k);
      }
    }
    while (map.size >= MAX_RECENT_NOTIFICATION_KEYS) {
      const oldest = map.keys().next().value;
      /* v8 ignore start -- defensive guard; map.size >= MAX ensures an oldest key exists */
      if (oldest === undefined) break;
      /* v8 ignore stop -- end oldest key guard */
      map.delete(oldest);
    }
  }
  map.set(key, entry);
}

const PRIORITY_RANK: Record<BannerPriority, number> = {
  low: 1,
  normal: 2,
  critical: 3,
};

export interface BannerAction {
  label: string;
  onAction: () => void;
}

export interface BannerPayload {
  id: number;
  text: string;
  secondaryText?: string;
  imageUrl?: string | null;
  tone?: BannerTone;
  key?: string;
  priority?: BannerPriority;
  replace?: boolean;
  action?: BannerAction;
}

const subscribers = new Set<(banner: BannerPayload) => void>();
const recentBannerKeys = new Map<string, { at: number; priority: number }>();
const recentToastKeys = new Map<string, { at: number; priority: number }>();
let activeBanner: { at: number; priority: number } | null = null;
let seq = 0;

export function emitBanner(
  input: string | Omit<BannerPayload, "id">,
): BannerPayload | null {
  const inputObj = typeof input === "string" ? { text: input } : input;
  const now = monotonicNow();
  const tone: BannerTone = inputObj.tone ?? "accent";
  const priority: BannerPriority =
    inputObj.priority ?? (tone === "error" ? "critical" : "normal");
  const rank = PRIORITY_RANK[priority];
  const dedupKey = inputObj.key ?? `${tone}:${inputObj.text}`;

  if (
    activeBanner &&
    activeBanner.priority >= PRIORITY_RANK.critical &&
    now - activeBanner.at < BANNER_DEDUP_WINDOW_MS &&
    rank < PRIORITY_RANK.normal
  ) {
    return null;
  }

  const recent = recentBannerKeys.get(dedupKey);
  if (
    recent &&
    now - recent.at < BANNER_DEDUP_WINDOW_MS &&
    !inputObj.replace &&
    rank <= recent.priority
  ) {
    return null;
  }

  pruneAndSetRecent(recentBannerKeys, dedupKey, { at: now, priority: rank }, now);
  activeBanner = { at: now, priority: rank };
  seq += 1;

  const payload: BannerPayload = {
    id: seq,
    text: inputObj.text,
    secondaryText: inputObj.secondaryText,
    imageUrl: inputObj.imageUrl,
    tone,
    key: dedupKey,
    priority,
    replace: inputObj.replace,
    action: inputObj.action,
  };
  subscribers.forEach((cb) => {
    cb(payload);
  });
  return payload;
}

export function notifyToast(
  key: string,
  fn: () => void,
  priority: BannerPriority = "normal",
): boolean {
  const now = monotonicNow();
  const rank = PRIORITY_RANK[priority];
  const recent = recentToastKeys.get(key);
  if (
    recent &&
    now - recent.at < BANNER_DEDUP_WINDOW_MS &&
    rank <= recent.priority
  ) {
    return false;
  }
  pruneAndSetRecent(recentToastKeys, key, { at: now, priority: rank }, now);
  fn();
  return true;
}

export function subscribeBanner(cb: (banner: BannerPayload) => void): () => void {
  subscribers.add(cb);
  return () => {
    subscribers.delete(cb);
  };
}

export function resetBannerBusForTests(): void {
  subscribers.clear();
  recentBannerKeys.clear();
  recentToastKeys.clear();
  activeBanner = null;
  seq = 0;
}
