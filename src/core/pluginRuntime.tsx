import { showModal } from "@decky/ui";
import { addEventListener, removeEventListener } from "@decky/api";
import { rpcClient } from "./rpcClient";
import { FaSpotify } from "react-icons/fa";
// eslint-disable-next-line no-restricted-imports -- legacy core runtime opens app expanded modal via showModal (shrink-only allowlist, D-07)
import { DeckifyExpandedModal } from "../app/modal/DeckifyExpandedModal";
import { BannerTone } from "./bannerBus";
import {
  dispatchNotification,
  getNotificationChannel,
  resetNotificationPrefsForTests,
  syncNotificationChannelPrefs,
} from "./notifications";
import {
  CHORD_ACTIONS,
  DEFAULT_CHORD_BINDINGS,
  MAX_BUTTON_ID,
  MIN_BUTTON_ID,
  createChordMatcher,
  isChordRecordingActive,
  mapControllerInputButton,
  setChordRecordingActive,
  type ChordMatcher,
} from "./chords";
import {
  fetchWithQueueAndCache,
  imgMemoryCache,
  isSafeDirectImageUrl,
  isSafeFetchableImageUrl,
} from "../shared/components/imagePipeline";
import { DeckifyImage } from "../shared/components/DeckifyImage";
import { playNotificationChime } from "../shared/utils/chime";
import { syncThemeFromState } from "./themeBus";
import { setUiLanguage } from "../i18n";
import type {
  AccentThemeMode,
  ChordActionId,
  ChordBindingsMap,
  EngineSettings,
  PinnedPlaylistItem,
  StatusResponse,
  TrackMeta,
} from "../contracts/types";

export const runtimeState = {
  currentRunningAppId: null as number | null,
  bigOpen: false,
  qamOpen: false,
  cachedIsLiked: false,
  cachedVolume: 50,
  cachedContextUri: null as string | null,
  cachedOverlayLyricsEnabled: false,
  cachedArtworkUrl: null as string | null,
  cachedAnimationsSuspended: false,
  likeRequestSeq: 0,
  steamosMode: "gamepadui" as "gamepadui" | "desktop" | "headless",
};
export const backendStart = rpcClient.startLibrespot;
export const backendStop = rpcClient.stopLibrespot;
export const backendGetStatus = rpcClient.getStatus;
export const backendStartOAuth = rpcClient.startOAuth;
export const backendGetAuthStatus = rpcClient.getAuthStatus;
export const backendGetPendingClientId = rpcClient.getPendingClientId;
export const backendConfirmPendingClientId = rpcClient.confirmPendingClientId;
export const backendRejectPendingClientId = rpcClient.rejectPendingClientId;
export const backendControlPlayback = rpcClient.controlPlayback;
export const backendSetVolume = rpcClient.setVolume;
export const backendSeekPlayback = rpcClient.seekPlayback;
export const backendSetShuffle = rpcClient.setShuffle;
export const backendSetRepeat = rpcClient.setRepeat;
export const backendToggleLike = rpcClient.toggleLikeTrack;
export const backendGetDevices = rpcClient.getDevices;
export const backendTransferPlayback = rpcClient.transferPlayback;
export const backendSetSetting = rpcClient.setSetting;
export const backendTriggerDucking = rpcClient.triggerDucking;
export const backendGetDuckingState = rpcClient.getDuckingState;
export const backendHandleAppLifetimeEvent = rpcClient.handleAppLifetimeEvent;
export const backendBindCurrentMusicToGame = rpcClient.bindCurrentMusicToGame;
export const backendQuickPlayPinned = rpcClient.quickPlayPinned;
export const backendGetLyrics = rpcClient.getLyrics;
export const backendGetTrackLyricsOffset = rpcClient.getTrackLyricsOffset;
export const backendRestoreBookmark = rpcClient.restoreBookmark;
export const backendDismissBookmark = rpcClient.dismissBookmark;
export const backendSetPlaybackSpeed = rpcClient.setPlaybackSpeed;
export const backendSetTravelMode = rpcClient.setTravelMode;
export const backendReplayOfflineMutations = rpcClient.replayOfflineMutations;
export const backendClearOfflineOutbox = rpcClient.clearOfflineOutbox;
export const backendGetOfflineOutboxState = rpcClient.getOfflineOutboxState;
export const backendGetSteamosMode = rpcClient.getSteamosMode;
void backendDismissBookmark;

export const activeGameListeners = new Set<(appId: number | null) => void>();
export const setActiveGameState = (appId: number | null) => {
  runtimeState.currentRunningAppId = appId;
  activeGameListeners.forEach((cb) => cb(appId));
};

interface GamepadInputSourceLike {
  RegisterForGamepadButtonDown?: (cb: (btn: number) => void) => unknown;
  RegisterForGamepadButtonUp?: (cb: (btn: number) => void) => unknown;
}

const cloneDefaultBindings = (): ChordBindingsMap => {
  const copy: ChordBindingsMap = {};
  for (const action of CHORD_ACTIONS) {
    copy[action.id] = [...DEFAULT_CHORD_BINDINGS[action.id]];
  }
  return copy;
};

const mergeChordBindings = (raw?: ChordBindingsMap | null): ChordBindingsMap => {
  const next = cloneDefaultBindings();
  if (!raw || typeof raw !== "object") return next;
  for (const action of CHORD_ACTIONS) {
    if (Array.isArray(raw[action.id])) {
      next[action.id] = [...raw[action.id]!];
    }
  }
  return next;
};

export const modalOpenListeners = new Set<(open: boolean) => void>();
let activeChordMatcher: ChordMatcher | null = null;
export const setModalOpenState = (open: boolean) => {
  runtimeState.bigOpen = open;
  activeChordMatcher?.setSuppressed(open || isChordRecordingActive());
  modalOpenListeners.forEach((cb) => cb(open));
};
export const openExpandedView = () => {
  if (runtimeState.bigOpen) return;
  setModalOpenState(true);
  try {
    showModal(
      <DeckifyExpandedModal
        closeModal={() => {
          setModalOpenState(false);
        }}
      />
    );
  } catch (err) {
    setModalOpenState(false);
    console.warn("Deckify: failed to open expanded modal:", err);
  }
};

let toastEnabled = true;
let toastSoundEnabled = false;
let silentBannerEnabled = true;
let cachedChordsEnabled = true;
let cachedBindings: ChordBindingsMap = cloneDefaultBindings();
let cachedTrackMeta: TrackMeta | null = null;
let cachedIsPlaying = false;
let cachedPinnedPlaylists: PinnedPlaylistItem[] = [];
let cachedAccentTheme: AccentThemeMode = "spotify_green";
let lastPinnedIndex = -1;
let pinnedCycleSeq = 0;
let trackNotificationSeq = 0;
let lyricsToggleSeq = 0;
let lastThemeSyncKey = "";
let volumeChordChain: Promise<void> = Promise.resolve();
let lastToastTrackId = "";
let lastAudioSinkEventKey = "";
let lastAudioSinkEventAt = 0;

export const applyThemeBusSync = () => {
  const nextKey = `${cachedAccentTheme}|${runtimeState.cachedArtworkUrl ?? ""}|${runtimeState.cachedAnimationsSuspended ? 1 : 0}`;
  if (nextKey === lastThemeSyncKey) {
    return;
  }
  lastThemeSyncKey = nextKey;
  void syncThemeFromState({
    accentTheme: cachedAccentTheme,
    artworkUrl: runtimeState.cachedArtworkUrl,
    animationsSuspended: runtimeState.cachedAnimationsSuspended,
  }).catch((err) => {
    console.debug("Deckify: theme sync failed:", err);
  });
};

const syncBooleanNotificationSettings = (settings: Partial<EngineSettings>): void => {
  if (typeof settings.toast_enabled === "boolean") toastEnabled = settings.toast_enabled;
  if (typeof settings.toast_sound_enabled === "boolean") toastSoundEnabled = settings.toast_sound_enabled;
  if (typeof settings.silent_banner_enabled === "boolean") silentBannerEnabled = settings.silent_banner_enabled;
  if (typeof settings.gamepad_chords_enabled === "boolean") cachedChordsEnabled = settings.gamepad_chords_enabled;
  if (typeof settings.overlay_lyrics_enabled === "boolean") {
    runtimeState.cachedOverlayLyricsEnabled = settings.overlay_lyrics_enabled;
  }
};

export const syncNotificationSettings = (settings?: Partial<EngineSettings> | null) => {
  if (!settings || typeof settings !== "object") return;
  syncBooleanNotificationSettings(settings);
  syncNotificationChannelPrefs(
    (settings as { notification_channels?: unknown }).notification_channels,
    silentBannerEnabled,
  );
  if (Array.isArray(settings.pinned_playlists)) {
    cachedPinnedPlaylists = [...settings.pinned_playlists];
    if (lastPinnedIndex >= cachedPinnedPlaylists.length) {
      lastPinnedIndex = -1;
    }
  }
  if (settings.accent_theme === "spotify_green" || settings.accent_theme === "dynamic_album" || settings.accent_theme === "steamos_blue") {
    cachedAccentTheme = settings.accent_theme;
  }
  if (settings.gamepad_chord_bindings && typeof settings.gamepad_chord_bindings === "object") {
    cachedBindings = mergeChordBindings(settings.gamepad_chord_bindings);
    activeChordMatcher?.setBindings(cachedBindings);
  }
  if (typeof settings.ui_language === "string" && settings.ui_language.length > 0) {
    setUiLanguage(settings.ui_language);
  }
};

const extractTrackId = (t?: Partial<TrackMeta> | null): string =>
  String(t?.track_id ?? t?.id ?? t?.name ?? "");

const syncTrackFromStatus = (status: StatusResponse, syncLiked: boolean): void => {
  const t = status.track || status.track_meta;
  if (t && typeof t === "object") {
    cachedTrackMeta = t;
    runtimeState.cachedArtworkUrl = t.artwork_url || t.image_url || null;
    const initTrackId = extractTrackId(t);
    if (!lastToastTrackId && initTrackId) {
      lastToastTrackId = initTrackId;
    }
    if (syncLiked && typeof t.is_liked === "boolean") {
      runtimeState.cachedIsLiked = t.is_liked;
    }
  } else if (status.track === null) {
    runtimeState.cachedArtworkUrl = null;
  }
};

export const syncRuntimeStatus = (
  status?: StatusResponse | null,
  options?: { syncLiked?: boolean },
) => {
  if (!status || typeof status !== "object") return;
  if ((status as { ok?: unknown }).ok === false) return;
  if (status.settings) syncNotificationSettings(status.settings);
  const syncLiked = options?.syncLiked !== false;
  syncTrackFromStatus(status, syncLiked);
  if (status.eco_status && typeof status.eco_status === "object") {
    runtimeState.cachedAnimationsSuspended = Boolean(status.eco_status.animations_suspended);
  }
  if (syncLiked && typeof status.is_liked === "boolean") runtimeState.cachedIsLiked = status.is_liked;
  if (typeof status.is_playing === "boolean") cachedIsPlaying = status.is_playing;
  if (typeof status.volume === "number") runtimeState.cachedVolume = status.volume;
  if (status.context_uri !== undefined) runtimeState.cachedContextUri = status.context_uri ?? null;
  applyThemeBusSync();
};

export const syncLibrespotEvent = (ev: unknown): void => {
  if (!ev || typeof ev !== "object") return;
  const data = ev as { event?: unknown; volume?: unknown };
  if (data.event === "playing" || data.event === "started") {
    cachedIsPlaying = true;
  } else if (
    data.event === "paused" ||
    data.event === "stopped" ||
    data.event === "session_disconnected"
  ) {
    cachedIsPlaying = false;
  }
  if (typeof data.volume === "number") {
    runtimeState.cachedVolume = data.volume;
  }
};

export const notifyMessage = (text: string, tone: BannerTone = "accent") => {
  dispatchNotification({
    type: "chord_action",
    text,
    tone,
    replace: true,
    duration: 2500,
    playSound: false,
  });
};

export const resetModuleRuntimeState = () => {
  toastEnabled = true;
  toastSoundEnabled = false;
  silentBannerEnabled = true;
  cachedChordsEnabled = true;
  cachedBindings = cloneDefaultBindings();
  cachedTrackMeta = null;
  runtimeState.cachedIsLiked = false;
  cachedIsPlaying = false;
  runtimeState.cachedVolume = 50;
  runtimeState.cachedContextUri = null;
  cachedPinnedPlaylists = [];
  runtimeState.cachedOverlayLyricsEnabled = false;
  cachedAccentTheme = "spotify_green";
  runtimeState.cachedArtworkUrl = null;
  runtimeState.cachedAnimationsSuspended = false;
  lastAudioSinkEventKey = "";
  lastAudioSinkEventAt = 0;
  lastPinnedIndex = -1;
  runtimeState.likeRequestSeq = 0;
  pinnedCycleSeq = 0;
  trackNotificationSeq = 0;
  lyricsToggleSeq = 0;
  lastThemeSyncKey = "";
  volumeChordChain = Promise.resolve();
  lastToastTrackId = "";
  runtimeState.steamosMode = "gamepadui";
  resetNotificationPrefsForTests();
  setChordRecordingActive(false);
  setModalOpenState(false);
};

const handleVolumeChord = async (delta: number): Promise<void> => {
  const run = async () => {
    try {
      const status = await backendGetStatus().catch(() => null);
      if (status) syncRuntimeStatus(status);
      const base = typeof status?.volume === "number" ? status.volume : runtimeState.cachedVolume;
      const nv = delta > 0 ? Math.min(100, base + delta) : Math.max(0, base + delta);
      runtimeState.cachedVolume = nv;
      await backendSetVolume(nv).catch(() => {});
      notifyMessage(`🔊 Volume ${nv}%`, "accent");
    } catch (err) {
      console.debug("Deckify: volume chord failed:", err);
    }
  };
  volumeChordChain = volumeChordChain.then(run, run);
  await volumeChordChain;
};

async function safeRpc<T>(fn: () => Promise<T>): Promise<T | null> {
  try {
    return await fn();
  } catch {
    return null;
  }
}

const syncTrackMetadataCache = (meta: unknown): TrackMeta | null => {
  if (!meta || typeof meta !== "object") return null;
  const parsed = meta as TrackMeta;
  const prevTrackId = extractTrackId(cachedTrackMeta);
  const nextTrackId = extractTrackId(parsed);
  cachedTrackMeta = parsed;
  if (typeof parsed.is_liked === "boolean") {
    runtimeState.cachedIsLiked = parsed.is_liked;
  } else if (prevTrackId && nextTrackId && prevTrackId !== nextTrackId) {
    runtimeState.cachedIsLiked = false;
  }
  return parsed;
};

export const handleTrackMetadataNotification = async (meta: unknown): Promise<void> => {
  const parsed = syncTrackMetadataCache(meta);
  if (!parsed || !parsed.name) return;
  const dedupTrackId = String(parsed.track_id ?? parsed.id ?? parsed.name);
  if (dedupTrackId === lastToastTrackId) return;
  lastToastTrackId = dedupTrackId;
  const seq = ++trackNotificationSeq;
  const likeSeqAtStart = runtimeState.likeRequestSeq;
  const curStatus = await safeRpc(() => backendGetStatus());
  if (seq !== trackNotificationSeq) return;
  if (curStatus) {
    syncRuntimeStatus(curStatus, { syncLiked: likeSeqAtStart === runtimeState.likeRequestSeq });
  }
  if (toastEnabled === false) return;
  const channel = getNotificationChannel("track_change");
  if (channel === "off") return;
  const artwork = parsed.artwork_url || parsed.image_url;
  if (channel === "silent_banner") {
    dispatchNotification({
      type: "track_change",
      key: `track_change:${dedupTrackId}`,
      title: parsed.name,
      text: parsed.name,
      secondaryText: parsed.artist || undefined,
      imageUrl: resolveCachedArtworkSync(artwork),
      tone: "accent",
      onBannerChime: toastSoundEnabled
        ? () => playNotificationChime(runtimeState.cachedVolume)
        : undefined,
    });
    return;
  }
  const resolvedArtwork = await safeRpc(() => resolveProxiedArtworkAsync(artwork));
  if (seq !== trackNotificationSeq) return;
  dispatchNotification({
    type: "track_change",
    key: `track_change:${dedupTrackId}`,
    title: parsed.name,
    text: parsed.artist || "Deckify",
    duration: 3500,
    playSound: toastSoundEnabled,
    ...(toastSoundEnabled ? { sound: 1 } : {}),
    onClick: openExpandedView,
    logo: resolvedArtwork ? (
      <DeckifyImage
        src={resolvedArtwork}
        width={48}
        height={48}
        style={{ width: 48, height: 48, borderRadius: 6, objectFit: "cover", display: "block" }}
      />
    ) : (
      <FaSpotify color="var(--deckify-accent, #1DB954)" size={32} />
    ),
  });
};

const fetchTrackIdFromStatus = async (): Promise<string | undefined> => {
  const status = await safeRpc(() => backendGetStatus());
  if (status) syncRuntimeStatus(status);
  return cachedTrackMeta?.track_id || cachedTrackMeta?.id;
};

const commitLikeToggle = async (
  tid: string,
  prevLiked: boolean,
  nextLiked: boolean,
  seq: number,
): Promise<void> => {
  const res = await safeRpc(() => backendToggleLike(tid, nextLiked));
  if (seq !== runtimeState.likeRequestSeq) return;
  const currentTid = extractTrackId(cachedTrackMeta);
  // FE-CORE-18: do not roll back cachedIsLiked onto a different track if user skipped mid-flight
  if (currentTid && currentTid !== tid) return;
  if (!res?.ok) {
    runtimeState.cachedIsLiked = prevLiked;
    notifyMessage("Couldn't update Liked Songs — try again", "error");
    return;
  }
  runtimeState.cachedIsLiked = typeof res.is_liked === "boolean" ? res.is_liked : nextLiked;
};

const handleLikeChord = async (): Promise<void> => {
  const tid = cachedTrackMeta?.track_id || cachedTrackMeta?.id || (await fetchTrackIdFromStatus());
  if (!tid) {
    notifyMessage("Couldn't update Liked Songs — try again", "error");
    return;
  }
  const prevLiked = runtimeState.cachedIsLiked;
  const nextLiked = !prevLiked;
  const trackName = cachedTrackMeta?.name || "Track";
  const seq = ++runtimeState.likeRequestSeq;
  if (!lastToastTrackId) {
    lastToastTrackId = String(cachedTrackMeta?.track_id ?? tid);
  }
  runtimeState.cachedIsLiked = nextLiked;
  notifyMessage(
    nextLiked ? `♥ Liked: ${trackName}` : "♡ Removed from Liked",
    nextLiked ? "accent" : "neutral",
  );
  await commitLikeToggle(tid, prevLiked, nextLiked, seq);
};

const handlePinnedCycleChord = async (): Promise<void> => {
  const pinned = cachedPinnedPlaylists;
  if (pinned.length === 0) {
    notifyMessage("No pinned playlists", "neutral");
    return;
  }
  let activeIdx = runtimeState.cachedContextUri
    ? pinned.findIndex((p) => p.uri === runtimeState.cachedContextUri)
    : -1;
  if (activeIdx < 0 && lastPinnedIndex >= 0 && lastPinnedIndex < pinned.length) {
    activeIdx = lastPinnedIndex;
  }
  const nextIdx = activeIdx >= 0 ? (activeIdx + 1) % pinned.length : 0;
  const prevUri = runtimeState.cachedContextUri;
  const prevIdx = lastPinnedIndex;
  const seq = ++pinnedCycleSeq;
  const target = pinned[nextIdx];
  lastPinnedIndex = nextIdx;
  runtimeState.cachedContextUri = target.uri;
  const res = await safeRpc(() => backendQuickPlayPinned(target.uri, target.type));
  if (seq !== pinnedCycleSeq) return;
  if (res?.ok) {
    notifyMessage(`▶ Pinned ${nextIdx + 1}/${pinned.length}: ${target.name}`, "accent");
    return;
  }
  runtimeState.cachedContextUri = prevUri;
  lastPinnedIndex = prevIdx;
  notifyMessage("Couldn't start pinned playlist", "error");
};

const handleToggleLyricsChord = async (): Promise<void> => {
  const prevLyrics = runtimeState.cachedOverlayLyricsEnabled;
  const nextLyrics = !prevLyrics;
  const seq = ++lyricsToggleSeq;
  const res = await safeRpc(() => backendSetSetting("overlay_lyrics_enabled", nextLyrics));
  if (seq !== lyricsToggleSeq) return;
  if (res?.ok) {
    runtimeState.cachedOverlayLyricsEnabled = nextLyrics;
    notifyMessage(
      nextLyrics ? "Lyrics HUD On" : "Lyrics HUD Off",
      nextLyrics ? "accent" : "neutral",
    );
    return;
  }
  runtimeState.cachedOverlayLyricsEnabled = prevLyrics;
  notifyMessage("Couldn't save lyrics setting", "error");
};

const executeChordAction = async (actionId: ChordActionId): Promise<void> => {
  switch (actionId) {
    case "previous":
      void backendControlPlayback("previous", "").catch(() => {});
      notifyMessage("⏮ Previous", "accent");
      break;
    case "next":
      void backendControlPlayback("next", "").catch(() => {});
      notifyMessage("⏭ Next", "accent");
      break;
    case "play_pause": {
      const wasPlaying = cachedIsPlaying;
      cachedIsPlaying = !wasPlaying;
      void backendControlPlayback("play_pause", "").catch(() => {});
      notifyMessage(wasPlaying ? "⏸ Paused" : "⏯ Playing", "accent");
      break;
    }
    case "volume_up":
      await handleVolumeChord(5);
      break;
    case "volume_down":
      await handleVolumeChord(-5);
      break;
    case "toggle_like":
      await handleLikeChord();
      break;
    case "cycle_pinned":
      await handlePinnedCycleChord();
      break;
    case "toggle_lyrics":
      await handleToggleLyricsChord();
      break;
    case "voice_search": {
      // Non-focus-stealing chord trigger (T-43-10): SilentBanner only, no modal.
      try {
        const res = await rpcClient.startVoiceSearch("chord");
        if (res && res.ok === false) {
          notifyMessage(
            typeof res.error === "string" && res.error
              ? res.error
              : "Microphone or whisper-cli unavailable",
            "neutral",
          );
        } else if (res?.action === "stopping") {
          notifyMessage("Processing...", "neutral");
        }
      } catch {
        notifyMessage("Microphone or whisper-cli unavailable", "neutral");
      }
      break;
    }
    case "pocket_mode": {
      if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent("deckify:pocket_mode_toggle"));
      }
      break;
    }
  }
};

const getInputSource = (): GamepadInputSourceLike | null => {
  if (typeof window === "undefined") return null;
  const win = window as unknown as {
    GamepadNavTree?: { m_context?: { m_controller?: { m_rgGamepadInputSources?: GamepadInputSourceLike[] } } };
    FocusNavController?: { m_rgGamepadInputSources?: GamepadInputSourceLike[] };
  };
  const fc = win?.GamepadNavTree?.m_context?.m_controller || win?.FocusNavController;
  return fc?.m_rgGamepadInputSources?.[0] ?? null;
};

export const unregisterHandle = (handle: unknown): void => {
  if (typeof handle === "function") {
    (handle as () => void)();
  } else if (handle && typeof (handle as { unregister?: unknown }).unregister === "function") {
    (handle as { unregister: () => void }).unregister();
  } else if (handle && typeof (handle as { Unregister?: unknown }).Unregister === "function") {
    (handle as { Unregister: () => void }).Unregister();
  }
};

const CHORD_EVENT_DEDUP_MS = 50;

interface SteamInputWindow {
  SteamClient?: {
    Input?: {
      RegisterForControllerInputMessages?: (
        cb: (arg0: unknown, arg1?: unknown, arg2?: unknown) => void
      ) => unknown;
      RegisterForControllerStateChanges?: (cb: (states: unknown) => void) => unknown;
    };
    System?: {
      RegisterForOnResumeFromSuspend?: (cb: () => void) => unknown;
    };
  };
}

type ButtonEventHandler = (btn: number, isPressed: boolean, source: "frontend" | "backend") => void;

const subscribeControllerInputMessages = (
  win: SteamInputWindow | null,
  handleButtonEvent: ButtonEventHandler,
  frontendHandles: unknown[],
): boolean => {
  const registerControllerInput = win?.SteamClient?.Input?.RegisterForControllerInputMessages;
  if (typeof registerControllerInput !== "function") return false;
  try {
    const inputHandle = registerControllerInput((arg0: unknown, arg1?: unknown, arg2?: unknown) => {
      if (Array.isArray(arg0)) {
        for (const msg of arg0) {
          if (!msg || typeof msg !== "object") continue;
          const { nA, bS } = msg as { nA?: unknown; bS?: unknown };
          if (typeof nA !== "number" || typeof bS !== "boolean") continue;
          const mapped = mapControllerInputButton(nA);
          if (mapped !== null) handleButtonEvent(mapped, bS, "frontend");
        }
        return;
      }
      if (typeof arg1 !== "number" || typeof arg2 !== "boolean") return;
      const mapped = mapControllerInputButton(arg1);
      if (mapped !== null) handleButtonEvent(mapped, arg2, "frontend");
    });
    if (inputHandle != null) frontendHandles.push(inputHandle);
    return true;
  } catch (err) {
    console.debug("Deckify: RegisterForControllerInputMessages unavailable:", err);
    return false;
  }
};

const parseControllerButtons = (rawButtons: unknown): bigint | null => {
  if (typeof rawButtons !== "number" && typeof rawButtons !== "bigint" && typeof rawButtons !== "string") {
    return null;
  }
  try {
    return BigInt(rawButtons);
  } catch (err) {
    console.debug("Deckify: invalid controller button mask:", err);
    return null;
  }
};

const subscribeControllerStateChanges = (
  win: SteamInputWindow | null,
  handleButtonEvent: ButtonEventHandler,
  frontendHandles: unknown[],
): boolean => {
  const registerStateChanges = win?.SteamClient?.Input?.RegisterForControllerStateChanges;
  if (typeof registerStateChanges !== "function") return false;
  try {
    const prevButtonsByController = new Map<number, bigint>();
    const stateHandle = registerStateChanges((states: unknown) => {
      const list = Array.isArray(states) ? states : states ? [states] : [];
      for (const rawState of list) {
        if (!rawState || typeof rawState !== "object") continue;
        const st = rawState as { unControllerIndex?: unknown; nControllerIndex?: unknown; ulButtons?: unknown };
        const idx = typeof st.unControllerIndex === "number"
          ? st.unControllerIndex
          : typeof st.nControllerIndex === "number" ? st.nControllerIndex : 0;
        const curr = parseControllerButtons(st.ulButtons ?? 0);
        if (curr === null) continue;
        const prev = prevButtonsByController.get(idx) ?? 0n;
        const changed = curr ^ prev;
        if (changed === 0n) continue;
        prevButtonsByController.set(idx, curr);
        for (let btn = 1; btn <= MAX_BUTTON_ID; btn++) {
          const mask = 1n << BigInt(btn);
          if ((changed & mask) !== 0n) handleButtonEvent(btn, (curr & mask) !== 0n, "frontend");
        }
      }
    });
    if (stateHandle != null) frontendHandles.push(stateHandle);
    return true;
  } catch (err) {
    console.debug("Deckify: RegisterForControllerStateChanges unavailable:", err);
    return false;
  }
};

const subscribeInputSourceButtons = (
  handleButtonEvent: ButtonEventHandler,
  frontendHandles: unknown[],
): void => {
  try {
    const src = getInputSource();
    if (!src?.RegisterForGamepadButtonDown) return;
    const downHandle = src.RegisterForGamepadButtonDown((btn: number) => {
      handleButtonEvent(btn, true, "frontend");
    });
    const upHandle = src.RegisterForGamepadButtonUp
      ? src.RegisterForGamepadButtonUp((btn: number) => {
          handleButtonEvent(btn, false, "frontend");
        })
      : null;
    if (downHandle != null) frontendHandles.push(downHandle);
    if (upHandle != null) frontendHandles.push(upHandle);
  } catch (err) {
    console.debug("Deckify: FocusNavController input unavailable:", err);
  }
};

const createChordButtonHandler = (
  matcher: ReturnType<typeof createChordMatcher>,
  isDisposed: () => boolean,
): ButtonEventHandler => {
  // Bounded to at most (MAX_BUTTON_ID - MIN_BUTTON_ID + 1) * 2 <= 58 keys (T-20-17)
  const lastEventByKey = new Map<string, { ts: number; source: "frontend" | "backend" }>();

  return (btn, isPressed, source) => {
    if (!Number.isInteger(btn) || btn < MIN_BUTTON_ID || btn > MAX_BUTTON_ID || typeof isPressed !== "boolean") {
      return;
    }
    const now = Date.now();
    const dedupKey = `${btn}:${isPressed ? 1 : 0}`;
    const prev = lastEventByKey.get(dedupKey);
    if (prev !== undefined && prev.source !== source && now - prev.ts < CHORD_EVENT_DEDUP_MS) {
      return;
    }
    lastEventByKey.set(dedupKey, { ts: now, source });

    if (isPressed) {
      if (isDisposed() || !cachedChordsEnabled || runtimeState.bigOpen || isChordRecordingActive()) {
        matcher.reset();
        return;
      }
      matcher.onButtonDown(btn);
    } else if (!isDisposed()) {
      matcher.onButtonUp(btn);
    }
  };
};

const registerSteamResumeListener = (
  win: SteamInputWindow | null,
  onResume: () => void,
): unknown => {
  const registerOnResume = win?.SteamClient?.System?.RegisterForOnResumeFromSuspend;
  if (typeof registerOnResume !== "function") return null;
  try {
    return registerOnResume(onResume);
  } catch (err) {
    console.debug("Deckify: RegisterForOnResumeFromSuspend unavailable:", err);
    return null;
  }
};

export const setupChordListener = (): (() => void) | null => {
  try {
    const win = typeof window !== "undefined" ? (window as unknown as SteamInputWindow) : null;
    let disposed = false;
    const matcher = createChordMatcher(cachedBindings, {
      onFire: (actionId) => {
        if (disposed || !cachedChordsEnabled || runtimeState.bigOpen || isChordRecordingActive()) return;
        void executeChordAction(actionId).catch(() => {});
      },
    });
    activeChordMatcher = matcher;

    const handleButtonEvent = createChordButtonHandler(matcher, () => disposed);
    let frontendHandles: unknown[] = [];
    const teardownFrontendInput = () => {
      for (const h of frontendHandles) unregisterHandle(h);
      frontendHandles = [];
    };

    const subscribeFrontendInput = () => {
      teardownFrontendInput();
      if (disposed) return;
      if (subscribeControllerInputMessages(win, handleButtonEvent, frontendHandles)) return;
      if (subscribeControllerStateChanges(win, handleButtonEvent, frontendHandles)) return;
      subscribeInputSourceButtons(handleButtonEvent, frontendHandles);
    };

    subscribeFrontendInput();

    const backendInputSub = addEventListener<[unknown]>("controller_input", (ev: unknown) => {
      if (!ev || typeof ev !== "object") return;
      const { button, pressed } = ev as { button?: unknown; pressed?: unknown };
      if (typeof button !== "number" || !Number.isInteger(button) || button < 1 || button > MAX_BUTTON_ID || typeof pressed !== "boolean") {
        return;
      }
      handleButtonEvent(button, pressed, "backend");
    });

    const handleResume = () => {
      if (disposed) return;
      matcher.reset();
      subscribeFrontendInput();
    };
    const resumeEventSub = addEventListener<[unknown]>("deck_resumed", handleResume);
    const voiceStateSub = addEventListener<[{ state?: string; source?: string; action?: string; query?: string; reason?: string }]>("voice_search_state", (payload) => {
      if (disposed || !payload || typeof payload !== "object" || payload.source !== "chord") return;
      if (payload.state === "listening") {
        notifyMessage("Listening...", "accent");
      } else if (payload.state === "transcribing" || payload.state === "routing") {
        notifyMessage("Processing...", "neutral");
      } else if (payload.action === "empty") {
        notifyMessage("No speech detected", "neutral");
      } else if (payload.reason === "unavailable") {
        notifyMessage("Microphone or whisper-cli unavailable", "neutral");
      } else if (payload.action === "played") {
        notifyMessage(payload.query ? `Playing ${payload.query}` : "Playing", "accent");
      } else if (payload.action === "pause") {
        notifyMessage("Playback paused", "accent");
      } else if (payload.action === "resume") {
        notifyMessage("Playback resumed", "accent");
      } else if (payload.action === "next") {
        notifyMessage("Skipped to next track", "accent");
      } else if (payload.action === "previous") {
        notifyMessage("Returned to previous track", "accent");
      } else if (payload.action === "like") {
        notifyMessage("Added to Liked Songs", "accent");
      }
    });
    const steamResumeHandle = registerSteamResumeListener(win, handleResume);

    return () => {
      disposed = true;
      const runCleanup = (fn: () => void) => {
        try {
          fn();
        } catch (err) {
          console.debug("Deckify: chord listener cleanup error:", err);
        }
      };
      runCleanup(teardownFrontendInput);
      runCleanup(() => removeEventListener("controller_input", backendInputSub));
      runCleanup(() => removeEventListener("deck_resumed", resumeEventSub));
      runCleanup(() => removeEventListener("voice_search_state", voiceStateSub));
      runCleanup(() => unregisterHandle(steamResumeHandle));
      runCleanup(() => matcher.dispose());
      if (activeChordMatcher === matcher) activeChordMatcher = null;
    };
  } catch (e) {
    console.warn("Deckify: Gamepad chords setup error:", e);
    return null;
  }
};

export const resolveCachedArtworkSync = (artwork?: string | null): string | null => {
  if (typeof artwork !== "string" || artwork.length === 0) return null;
  // FE-CORE-17: exact-hostname loopback + raster data URIs only; prefix
  // bypasses (127.0.0.1.evil.com) and SVG/HTML data URIs are rejected,
  // never rendered and never sent to the backend proxy.
  if (isSafeDirectImageUrl(artwork)) {
    return artwork;
  }
  if (!isSafeFetchableImageUrl(artwork)) return null;
  const cached = imgMemoryCache.get(artwork);
  if (cached) return cached;
  void fetchWithQueueAndCache(artwork).catch(() => null);
  return null;
};

export const resolveProxiedArtworkAsync = async (
  artwork?: string | null,
): Promise<string | null> => {
  if (typeof artwork !== "string" || artwork.length === 0) return null;
  if (isSafeDirectImageUrl(artwork)) {
    return artwork;
  }
  if (!isSafeFetchableImageUrl(artwork)) return null;
  const cached = imgMemoryCache.get(artwork);
  if (cached) return cached;
  return fetchWithQueueAndCache(artwork).catch(() => null);
};

export const handleAudioSinkEvent = (payload: unknown) => {
  if (!payload || typeof payload !== "object") return;
  const ev = payload as { type?: unknown; sink?: unknown; sink_name?: unknown; message?: unknown };
  const eventType = typeof ev.type === "string" ? ev.type : "";
  const sink = typeof ev.sink === "string" ? ev.sink : "";
  const sinkName = typeof ev.sink_name === "string" ? ev.sink_name : "";
  const message =
    typeof ev.message === "string" && ev.message.trim()
      ? ev.message.trim()
      : eventType === "disconnected"
        ? "Audio output disconnected — paused"
        : eventType === "connected" && sinkName
          ? `Audio output connected (${sinkName}) — press Play to resume`
          : "";
  if (!message) return;

  const dedupeKey = `${eventType}|${sink}|${message}`;
  const now = Date.now();
  if (dedupeKey === lastAudioSinkEventKey && now - lastAudioSinkEventAt < 2000) {
    return;
  }
  lastAudioSinkEventKey = dedupeKey;
  lastAudioSinkEventAt = now;

  dispatchNotification({
    type: "audio_sink",
    key: `audio_sink:${dedupeKey}`,
    title: "Deckify",
    text: message,
    tone: eventType === "disconnected" ? "neutral" : "accent",
    duration: 3500,
    replace: true,
  });
};

export const steamosModeListeners = new Set<(mode: "gamepadui" | "desktop" | "headless") => void>();

export const handleOfflineOutboxReady = (payload: unknown): void => {
  if (!payload || typeof payload !== "object") return;
  const ev = payload as { pending_count?: unknown };
  const pendingCount =
    typeof ev.pending_count === "number" && Number.isFinite(ev.pending_count)
      ? Math.max(0, Math.floor(ev.pending_count))
      : 0;
  if (pendingCount <= 0) return;

  const promptText = `${pendingCount} offline changes ready to sync?`;
  const triggerSync = () => {
    void backendReplayOfflineMutations().catch(() => {});
  };

  // FE-CORE-19 (D-13): route strictly through ONE channel (never both banner and toast)
  dispatchNotification({
    type: "offline_sync",
    key: "offline_sync_prompt",
    title: "Deckify",
    text: promptText,
    secondaryText: "Sync",
    tone: "accent",
    priority: "normal",
    replace: true,
    duration: 5000,
    onClick: triggerSync,
    action: {
      label: "Sync",
      onAction: triggerSync,
    },
  });
};

export const handleSteamosModeChanged = (payload: unknown): void => {
  if (!payload || typeof payload !== "object") return;
  const rawMode = (payload as { mode?: unknown }).mode;
  if (rawMode !== "gamepadui" && rawMode !== "desktop" && rawMode !== "headless") return;
  runtimeState.steamosMode = rawMode;
  steamosModeListeners.forEach((cb) => cb(rawMode));
};
