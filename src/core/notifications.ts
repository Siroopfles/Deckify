import { toaster } from "@decky/api";
import { emitBanner, notifyToast, type BannerAction, type BannerPriority, type BannerTone } from "./bannerBus";

export type NotificationEventType =
  | "track_change"
  | "chord_action"
  | "offline_sync"
  | "audio_sink"
  | "bt_profile_switch"
  | "playback_error";

export type NotificationChannel = "silent_banner" | "toast" | "off";

export type NotificationChannelPrefs = Partial<Record<NotificationEventType, NotificationChannel>>;

export const NOTIFICATION_EVENT_LABELS: Record<NotificationEventType, string> = {
  track_change: "Track Changes",
  chord_action: "Gamepad Chord Actions",
  offline_sync: "Offline Sync Prompts",
  audio_sink: "Audio Output Changes",
  bt_profile_switch: "Bluetooth Profile Switch",
  playback_error: "Playback Errors",
};

export const DEFAULT_NOTIFICATION_CHANNELS: Record<NotificationEventType, NotificationChannel> = {
  track_change: "silent_banner",
  chord_action: "silent_banner",
  offline_sync: "silent_banner",
  audio_sink: "toast",
  bt_profile_switch: "silent_banner",
  playback_error: "toast",
};

export interface NotificationDispatchRequest {
  type: NotificationEventType;
  key?: string;
  title?: string;
  text: string;
  secondaryText?: string;
  tone?: BannerTone;
  priority?: BannerPriority;
  replace?: boolean;
  duration?: number;
  imageUrl?: string | null;
  playSound?: boolean;
  sound?: number;
  onClick?: () => void;
  action?: BannerAction;
  logo?: unknown;
  onBannerChime?: () => void;
}

export interface NotificationDispatchResult {
  channel: NotificationChannel;
  delivered: boolean;
}

let channelPrefs: Record<NotificationEventType, NotificationChannel> = {
  ...DEFAULT_NOTIFICATION_CHANNELS,
};

function isValidChannel(value: unknown): value is NotificationChannel {
  return value === "silent_banner" || value === "toast" || value === "off";
}

export function getNotificationChannel(type: NotificationEventType): NotificationChannel {
  /* v8 ignore start -- defensive fallback for unknown notification event type */
  return channelPrefs[type] ?? DEFAULT_NOTIFICATION_CHANNELS[type] ?? "silent_banner";
  /* v8 ignore stop -- end defensive fallback for unknown notification event type */
}

export function getNotificationChannelPrefs(): Record<NotificationEventType, NotificationChannel> {
  return { ...channelPrefs };
}

export function setNotificationChannel(
  type: NotificationEventType,
  channel: NotificationChannel,
): void {
  if (!isValidChannel(channel)) return;
  channelPrefs[type] = channel;
}

export function syncNotificationChannelPrefs(
  prefs?: unknown,
  legacySilentBannerEnabled?: boolean,
): void {
  const next: Record<NotificationEventType, NotificationChannel> = {
    ...DEFAULT_NOTIFICATION_CHANNELS,
  };
  if (legacySilentBannerEnabled === false) {
    next.track_change = "toast";
    next.chord_action = "toast";
    next.offline_sync = "toast";
    next.bt_profile_switch = "toast";
  }
  if (prefs && typeof prefs === "object") {
    const raw = prefs as Record<string, unknown>;
    (Object.keys(DEFAULT_NOTIFICATION_CHANNELS) as NotificationEventType[]).forEach((eventType) => {
      if (isValidChannel(raw[eventType])) {
        next[eventType] = raw[eventType] as NotificationChannel;
      }
    });
  }
  channelPrefs = next;
}

export function resetNotificationPrefsForTests(): void {
  channelPrefs = { ...DEFAULT_NOTIFICATION_CHANNELS };
}

/**
 * Single-channel notification router (FE-CORE-19, D-13).
 * Routes every event through AT MOST ONE channel:
 * - "silent_banner" -> emitBanner(...) only
 * - "toast"         -> notifyToast(..., toaster.toast) only
 * - "off"           -> suppressed (neither channel)
 */
export function dispatchNotification(req: NotificationDispatchRequest): NotificationDispatchResult {
  const channel = getNotificationChannel(req.type);
  if (channel === "off") {
    return { channel, delivered: false };
  }

  const tone: BannerTone = req.tone ?? "accent";
  const priority: BannerPriority = req.priority ?? (tone === "error" ? "critical" : "normal");
  const dedupKey = req.key ?? `${req.type}:${tone}:${req.text}`;

  if (channel === "silent_banner") {
    const emitted = emitBanner({
      key: dedupKey,
      text: req.text,
      secondaryText: req.secondaryText,
      imageUrl: req.imageUrl,
      tone,
      priority,
      replace: req.replace,
      action: req.action,
    });
    if (emitted && req.onBannerChime) {
      try {
        req.onBannerChime();
      } catch {
        /* ignore chime failure */
      }
    }
    return { channel, delivered: emitted !== null };
  }

  // channel === "toast"
  let delivered = false;
  notifyToast(
    dedupKey,
    () => {
      try {
        const toastPayload: Record<string, unknown> = {
          title: req.title ?? "Deckify",
          body: req.secondaryText ? `${req.text} — ${req.secondaryText}` : req.text,
          duration: req.duration ?? 3000,
        };
        if (req.playSound !== undefined) {
          toastPayload.playSound = Boolean(req.playSound);
        }
        if (typeof req.sound === "number") {
          toastPayload.sound = req.sound;
        }
        if (req.onClick) {
          toastPayload.onClick = req.onClick;
        }
        if (req.logo !== undefined) {
          toastPayload.logo = req.logo;
        }
        toaster.toast(toastPayload as unknown as Parameters<typeof toaster.toast>[0]);
        delivered = true;
      } catch (err) {
        console.debug("Deckify: dispatchNotification toast failed:", err);
      }
    },
    priority,
  );
  return { channel, delivered };
}
