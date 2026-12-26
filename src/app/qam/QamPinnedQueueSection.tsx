import { useState, useRef, FC, ReactNode, CSSProperties } from "react";
import { PanelSectionRow, Focusable, DialogButton, Router } from "@decky/ui";
import { toaster } from "@decky/api";
import { FaMusic, FaHeart, FaCompactDisc } from "react-icons/fa";
import { focusHalo } from "../../shared/components/InteractiveRow";
import { DeckifyImage } from "../../shared/components/DeckifyImage";
import { getNextCycleSpeed } from "../../shared/utils/playback";
import { useTranslation } from "../../i18n";
import { backendBindCurrentMusicToGame, backendClearOfflineOutbox, backendConfirmPendingClientId, backendControlPlayback, backendGetDevices, backendQuickPlayPinned, backendRejectPendingClientId, backendRestoreBookmark, backendSetPlaybackSpeed, backendSetSetting, backendSetTravelMode, backendStart, backendStartOAuth, backendStop, backendTransferPlayback, backendReplayOfflineMutations, runtimeState } from "../../core/pluginRuntime";
import { type PinnedPlaylistItem, type TvLayoutOverride } from "../../contracts/types";

import { isSafeQrLandingUrl } from "./QamQrLoginPanel";
import type { QamState } from "./QuickAccessMenu";

export type ButtonClickEvent = { currentTarget?: EventTarget | { blur?: () => void } | null } | undefined;

export function gamepadFocusProps(
  key: string,
  focusedKey: string | null,
  setFocusedKey: React.Dispatch<React.SetStateAction<string | null>>,
  baseStyle: CSSProperties,
) {
  return {
    onGamepadFocus: () => setFocusedKey(key),
    onGamepadBlur: () => setFocusedKey((k) => (k === key ? null : k)),
    style: { ...baseStyle, ...focusHalo(focusedKey === key) },
  };
}

import {
  findLocalDeckDevice,
  getErrorMessage,
} from "./qamSnapshotHelpers";

interface PinnedPillProps {
  pill: PinnedPlaylistItem;
  isActive: boolean;
  fallbackIcon: ReactNode;
  onClick: () => void;
}

export const QAM_CARD_STYLE: CSSProperties = {
  padding: "8px 10px",
  borderRadius: 10,
  background: "rgba(255, 255, 255, 0.05)",
  border: "1px solid rgba(255, 255, 255, 0.10)",
};

/**
 * Validates OAuth QR landing URLs (APP-27, T-49-21).
 * Permits https:// URLs and loopback http://127.0.0.1 / http://localhost URLs only.
 * Rejects javascript:, data:, file:, embedded credentials, control chars, and backslashes.
 */

const PinnedPill: FC<PinnedPillProps> = ({ pill, isActive, fallbackIcon, onClick }) => {
  const [focused, setFocused] = useState(false);
  const lastTriggerRef = useRef(0);
  const handleTrigger = () => {
    const now = Date.now();
    if (now - lastTriggerRef.current < 80) return;
    lastTriggerRef.current = now;
    onClick();
  };

  return (
    <Focusable
      noFocusRing
      onClick={handleTrigger}
      onActivate={handleTrigger}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      onGamepadFocus={() => setFocused(true)}
      onGamepadBlur={() => setFocused(false)}
      data-deckify-pinned-pill="true"
      data-focused={focused ? "true" : "false"}
      style={{
        ...focusHalo(focused),
        minHeight: 32,
        maxWidth: 132,
        minWidth: "auto",
        padding: "3px 8px",
        borderRadius: 14,
        gap: 6,
        display: "inline-flex",
        alignItems: "center",
        flexShrink: 0,
        cursor: "pointer",
        border: focused
          ? "1px solid var(--deckify-focus-ring, #fff)"
          : isActive
          ? "1px solid var(--deckify-accent, #1DB954)"
          : "1px solid rgba(255,255,255,0.12)",
        background: focused
          ? isActive
            ? "rgba(var(--deckify-accent-rgb, 29, 185, 84), 0.28)"
            : "rgba(255, 255, 255, 0.16)"
          : isActive
          ? "rgba(var(--deckify-accent-rgb, 29, 185, 84), 0.16)"
          : "rgba(255, 255, 255, 0.06)",
        color: isActive ? "var(--deckify-accent, #1DB954)" : "#fff",
        transition: "background 0.14s ease, border-color 0.14s ease",
      }}
    >
      <DeckifyImage
        src={pill.image_url}
        width={18}
        height={18}
        style={{ borderRadius: 4, flexShrink: 0 }}
        fallback={fallbackIcon}
      />
      <span
        style={{
          fontSize: 11,
          fontWeight: 700,
          lineHeight: 1.2,
          whiteSpace: "nowrap",
          overflow: "hidden",
          textOverflow: "ellipsis",
        }}
      >
        {pill.name}
      </span>
    </Focusable>
  );
};

interface QamOfflineOutboxCardProps {
  pendingCount: number;
  failedCount: number;
  busy: boolean;
  onSync: () => void;
  onClear: () => void;
}

export const QamOfflineOutboxCard: FC<QamOfflineOutboxCardProps> = ({
  pendingCount,
  failedCount,
  busy,
  onSync,
  onClear,
}) => {
  const { t } = useTranslation();
  const [focusedKey, setFocusedKey] = useState<string | null>(null);
  if (pendingCount <= 0 && failedCount <= 0) return null;
  return (
    <PanelSectionRow>
      <div
        data-testid="qam-offline-outbox"
        style={{
          ...QAM_CARD_STYLE,
          border: failedCount > 0
            ? "1px solid rgba(229, 72, 77, 0.45)"
            : "1px solid rgba(var(--deckify-accent-rgb, 29, 185, 84), 0.35)",
          display: "flex",
          flexDirection: "column",
          gap: 6,
          width: "100%",
        }}
      >
        <div style={{ fontSize: 13, fontWeight: 700, color: "var(--deckify-accent, #1DB954)" }}>
          {t("settings.offlineQueueTitle")}
        </div>
        <div style={{ fontSize: 12, opacity: 0.85 }}>
          {failedCount > 0
            ? t("settings.offlineQueueFailedError", { count: failedCount })
            : t("settings.offlineQueuePendingSummary", { count: pendingCount })}
        </div>
        <Focusable flow-children="horizontal" style={{ display: "flex", gap: 8, width: "100%" }}>
          <DialogButton
            data-testid="qam-outbox-sync-btn"
            disabled={busy || pendingCount === 0}
            onClick={onSync}
            {...gamepadFocusProps("sync", focusedKey, setFocusedKey, {
              flex: 1,
              minHeight: 38,
              fontSize: 12,
              fontWeight: 700,
              color: "var(--deckify-accent, #1DB954)",
            })}
          >
            {busy ? t("settings.offlineQueueSyncing") : t("settings.offlineQueueSyncNow")}
          </DialogButton>
          <DialogButton
            data-testid="qam-outbox-clear-btn"
            disabled={busy}
            onClick={onClear}
            {...gamepadFocusProps("clear", focusedKey, setFocusedKey, {
              minWidth: "auto",
              minHeight: 38,
              padding: "0 12px",
              fontSize: 12,
              fontWeight: 600,
            })}
          >
            {t("settings.offlineQueueClear")}
          </DialogButton>
        </Focusable>
      </div>
    </PanelSectionRow>
  );
};

interface QamPinnedStripProps {
  pinnedPlaylists: PinnedPlaylistItem[];
  activeContextUri: string | null;
  onQuickPlayPinned: (pill: PinnedPlaylistItem) => void;
}

export const QamPinnedStrip: FC<QamPinnedStripProps> = ({ pinnedPlaylists, activeContextUri, onQuickPlayPinned }) => {
  if (pinnedPlaylists.length === 0) return null;
  return (
    <PanelSectionRow>
      <Focusable
        flow-children="horizontal"
        style={{
          display: "flex",
          flexWrap: "wrap",
          alignItems: "center",
          gap: 6,
          padding: "2px 2px",
          width: "100%",
          maxWidth: "100%",
          minWidth: 0,
          boxSizing: "border-box",
        }}
      >
        {pinnedPlaylists.map((pill) => {
          const fallbackIcon =
            pill.type === "liked_songs" ? (
              <FaHeart size={12} color="var(--deckify-accent, #1DB954)" />
            ) : pill.type === "album" ? (
              <FaCompactDisc size={12} color="rgba(255,255,255,0.6)" />
            ) : (
              <FaMusic size={12} color="rgba(255,255,255,0.6)" />
            );
          return (
            <PinnedPill
              key={pill.uri}
              pill={pill}
              isActive={activeContextUri === pill.uri}
              fallbackIcon={fallbackIcon}
              onClick={() => onQuickPlayPinned(pill)}
            />
          );
        })}
      </Focusable>
    </PanelSectionRow>
  );
};

export function useQamEngineActions(
  s: QamState,
  refreshStatus: () => Promise<void>,
  refreshDevices: () => Promise<void>,
  showActionError: (msg?: string | null) => void,
) {
  const handleWakeAndPlay = async () => {
    try {
      const res = await backendControlPlayback("play", "");
      if (res?.ok === false) {
        toaster.toast({ title: "Deckify", body: "Could not wake playback engine — open Settings to check engine status.", duration: 3500 });
      } else {
        s.setEcoStatus((prev) => (prev ? { ...prev, engine_sleeping: false } : prev));
        await refreshStatus();
      }
    } catch {
      toaster.toast({ title: "Deckify", body: "Could not wake playback engine — open Settings to check engine status.", duration: 3500 });
    }
  };
  const handleToggleEngine = async (enable: boolean) => {
    s.setToggling(true);
    s.setError(null);
    try {
      if (enable) {
        const res = await backendStart();
        if (!res.ok) throw new Error(res.error || "Failed to start audio engine");
      } else {
        const res = await backendStop();
        if (res && res.ok === false) {
          throw new Error(res.error || "Failed to stop audio engine");
        }
      }
      await refreshStatus();
    } catch (err: unknown) {
      s.setError(getErrorMessage(err));
    } finally { s.setToggling(false); }
  };
  const handleSwitchToDeck = async () => {
    if (s.switchingToDeck) return;
    s.setSwitchingToDeck(true);
    try {
      let candidateDevices = s.devices;
      let targetName = s.localDeviceName || s.settings.device_name || "Deckify";
      if (!candidateDevices.length) {
        const devRes = await backendGetDevices();
        if (devRes.ok && devRes.devices) { candidateDevices = devRes.devices; s.setDevices(devRes.devices); }
        const devLocalName = (devRes as { local_device_name?: string }).local_device_name;
        if (typeof devLocalName === "string" && devLocalName.trim()) { targetName = devLocalName.trim(); s.setLocalDeviceName(targetName); }
      }
      const localDevice = findLocalDeckDevice(candidateDevices, targetName);
      if (!localDevice?.id) { showActionError("Local Deck device is not available"); return; }
      const res = await backendTransferPlayback(localDevice.id);
      if (res && res.ok === false) { showActionError(res.error); return; }
      s.setActiveDeviceId(localDevice.id);
      await refreshStatus();
      await refreshDevices();
    } catch (err: unknown) { showActionError(getErrorMessage(err)); }
    finally { s.setSwitchingToDeck(false); }
  };
  const handleTransfer = async (option: { data: string; label: string }) => {
    s.setActiveDeviceId(option.data);
    await backendTransferPlayback(option.data);
    refreshDevices();
  };
  return { handleWakeAndPlay, handleToggleEngine, handleSwitchToDeck, handleTransfer };
}

function useQamOutboxActions(s: QamState, refreshOutboxState: () => Promise<void>) {
  const handleSyncOutboxNow = async () => {
    if (s.outboxBusy) return;
    s.setOutboxBusy(true);
    try {
      const res = await backendReplayOfflineMutations();
      await refreshOutboxState();
      if (res?.ok) toaster.toast({ title: "Deckify", body: `Synced ${res.replayed ?? 0} change(s)`, duration: 3000 });
      else if (res?.error) toaster.toast({ title: "Deckify", body: res.error, duration: 3500 });
    } catch { toaster.toast({ title: "Deckify", body: "Offline sync failed", duration: 3000 }); }
    finally { s.setOutboxBusy(false); }
  };
  const handleClearOutbox = async () => {
    if (s.outboxBusy) return;
    s.setOutboxBusy(true);
    try { await backendClearOfflineOutbox(null); await refreshOutboxState(); }
    catch { toaster.toast({ title: "Deckify", body: "Failed to clear offline queue", duration: 3000 }); }
    finally { s.setOutboxBusy(false); }
  };
  return { handleSyncOutboxNow, handleClearOutbox };
}

async function executeStartOAuthQr(s: QamState): Promise<void> {
  try {
    const res = await backendStartOAuth("qr");
    if (res.ok && res.landing_url && isSafeQrLandingUrl(res.landing_url)) {
      s.pendingClientIdConfirmedRef.current = false;
      s.setPendingClientId(null);
      s.setQrUrl(res.landing_url);
    } else if (res.ok && res.landing_url) {
      console.warn("[Deckify QAM] rejected unsafe OAuth landing_url");
      toaster.toast({ title: "Deckify", body: "Invalid login URL received from backend.", duration: 3500 });
    }
  } catch (err: unknown) { console.debug("[Deckify QAM] startOAuth failed", err); }
}

async function executeConfirmPendingClientId(s: QamState): Promise<void> {
  try {
    const res = await backendConfirmPendingClientId();
    if (res.ok) {
      s.pendingClientIdConfirmedRef.current = true;
      s.setPendingClientId(null);
      toaster.toast({ title: "Deckify", body: "Client ID saved. Tap Continue on your phone to log in.", duration: 4000 });
    } else {
      s.setPendingClientId(null);
      toaster.toast({ title: "Deckify", body: "Client ID could not be saved. Start the login again.", duration: 4000 });
    }
  } catch (err: unknown) { console.debug("[Deckify QAM] confirmPendingClientId failed", err); }
}

async function executeQuickPlayPinned(
  s: QamState,
  pill: PinnedPlaylistItem,
  refreshStatus: () => Promise<void>,
): Promise<void> {
  s.setOptimisticContextUri(pill.uri);
  try {
    const res = await backendQuickPlayPinned(pill.uri, pill.type);
    if (!res?.ok) {
      s.setOptimisticContextUri(null);
      toaster.toast({ title: "Deckify", body: res?.error || "Failed to start pinned playlist — check Spotify connection or engine", duration: 3000 });
    } else {
      s.setContextUri(pill.uri);
      runtimeState.cachedContextUri = pill.uri;
      s.setOptimisticContextUri(null);
      refreshStatus();
    }
  } catch {
    s.setOptimisticContextUri(null);
    toaster.toast({ title: "Deckify", body: "Failed to start pinned playlist — check Spotify connection or engine", duration: 3000 });
  }
}

export function useQamOutboxAndSettingsActions(
  s: QamState,
  refreshStatus: () => Promise<void>,
  refreshOutboxState: () => Promise<void>,
) {
  const { handleSyncOutboxNow, handleClearOutbox } = useQamOutboxActions(s, refreshOutboxState);
  const handleRestoreBookmark = async () => {
    try {
      const res = await backendRestoreBookmark();
      if (res?.ok) {
        s.setResilienceStatus((prev) => (prev ? { ...prev, held_bookmark: null, held_reason: null } : prev));
        await refreshStatus();
      } else if (res?.error) toaster.toast({ title: "Deckify", body: res.error, duration: 3000 });
    } catch { toaster.toast({ title: "Deckify", body: "Failed to restore bookmark", duration: 3000 }); }
  };
  const handleQuickBind = async () => {
    if (!s.activeGameAppId) return;
    try {
      const mainApp = Router?.MainRunningApp;
      const runningAppName =
        Number(mainApp?.appid) === s.activeGameAppId && typeof mainApp?.display_name === "string"
          ? mainApp.display_name.trim()
          : "";
      const res = await backendBindCurrentMusicToGame(s.activeGameAppId, runningAppName);
      toaster.toast({ title: "Deckify", body: res?.ok ? "Music bound to current game!" : res?.error || "Failed to bind music to game", duration: 3000 });
    } catch { toaster.toast({ title: "Deckify", body: "Failed to bind music to game", duration: 3000 }); }
  };
  const handleQuickPlayPinned = (pill: PinnedPlaylistItem) => executeQuickPlayPinned(s, pill, refreshStatus);
  const handleCycleSpeed = async () => {
    const next = getNextCycleSpeed(s.playbackSpeed);
    try {
      const res = await backendSetPlaybackSpeed(next);
      if (res?.ok) s.setPlaybackSpeed(res.speed ?? next);
      else if (res?.unsupported_backend) toaster.toast({ title: "Deckify", body: "Playback speed requires the Official Spotify Client engine.", duration: 3000 });
      else toaster.toast({ title: "Deckify", body: res?.error || "Failed to change playback speed — please try again.", duration: 3000 });
    } catch { toaster.toast({ title: "Deckify", body: "Failed to change playback speed — please try again.", duration: 3000 }); }
  };
  const handleStartLogin = () => executeStartOAuthQr(s);
  const handleConfirmPendingClientId = () => executeConfirmPendingClientId(s);
  const handleRejectPendingClientId = async () => {
    try {
      await backendRejectPendingClientId();
    } catch (err: unknown) { console.debug("[Deckify QAM] rejectPendingClientId failed", err); }
    s.setPendingClientId(null);
    s.setQrUrl(null);
  };
  const handleTravelModeChange = async (val: boolean) => {
    s.setTravelModeEnabled(val);
    try { const res = await backendSetTravelMode(val, true); if (!res?.ok) s.setTravelModeEnabled((prev) => !prev); }
    catch { s.setTravelModeEnabled((prev) => !prev); }
  };
  const handleSelectTvOverride = async (optId: TvLayoutOverride) => {
    s.setSettings((prev) => ({ ...prev, tv_layout_override: optId }));
    await backendSetSetting("overlay.tv_layout_override", optId);
  };
  const handleToggleTvMiniHud = async () => {
    const current = s.settings.tv_mini_hud_mode ?? "auto";
    const next: "auto" | "on" | "off" = current === "on" ? "off" : "on";
    s.setSettings((prev) => ({ ...prev, tv_mini_hud_mode: next }));
    await backendSetSetting("tv_mini_hud_mode", next);
  };
  const handleEnterPocketMode = () => {
    /* v8 ignore start -- SSR/non-browser window guard */
    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("deckify:pocket_mode_toggle"));
    }
    /* v8 ignore stop -- end SSR/non-browser window guard */
  };
  return {
    handleRestoreBookmark, handleQuickBind, handleQuickPlayPinned, handleCycleSpeed,
    handleStartLogin, handleConfirmPendingClientId, handleRejectPendingClientId, handleSyncOutboxNow, handleClearOutbox, handleTravelModeChange, handleSelectTvOverride,
    handleToggleTvMiniHud, handleEnterPocketMode,
  };
}
