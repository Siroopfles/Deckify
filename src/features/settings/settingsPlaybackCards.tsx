import { CSSProperties, FC, useState, useEffect, useCallback, useRef } from "react";
import { Focusable, SliderField, TextField, ToggleField } from "@decky/ui";
import { rpcClient } from "../../core/rpcClient";
import { FaClock, FaPowerOff, FaWifi, FaHdd } from "react-icons/fa";
import { AudioBackend, OfflineDownloadItem, ResilienceStatusInfo, StatusResponse } from "../../contracts/types";
import { useTranslation } from "../../i18n";
import { DeckifyPillButton, InteractiveRow } from "../../shared/components/InteractiveRow";
import { clampFromMeta, getSettingMeta } from "./settingsCardHelpers";

import { BulkDeleteConfirmModal, COMPACT_BTN_STYLE, OutboxStateView, SettingsMap, fetchOfflineDownloadsList, formatBytesMb, getTextFieldValue, readBoolSetting, readNumSetting, useOfflineOutboxActions } from "./settingsSystemCards";

export const CrossfadeSettingRow: FC<{
  initialValue: number;
  audioBackend?: AudioBackend;
  showToast: (msg: string) => void;
  refreshStatus: () => void;
}> = ({ initialValue, audioBackend = "librespot", showToast, refreshStatus }) => {
  const [localCrossfade, setLocalCrossfade] = useState<number>(initialValue);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isSpotifyClient = audioBackend === "spotify_client";

  useEffect(() => {
    setLocalCrossfade(initialValue);
  }, [initialValue]);

  useEffect(() => {
    return () => {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
      }
    };
  }, []);

  return (
    <div style={{ marginTop: 10, opacity: isSpotifyClient ? 1 : 0.6 }}>
      <SliderField
        label="Crossfade"
        description={
          isSpotifyClient
            ? "Smoothly blend between tracks (0s = Off). Syncs live with Official Spotify Client."
            : "Requires Official Spotify Client. librespot streams a single track at a time and does not support overlapping crossfade."
        }
        disabled={!isSpotifyClient}
        min={getSettingMeta("playback.crossfade_seconds")?.min ?? 0}
        max={getSettingMeta("playback.crossfade_seconds")?.max ?? 12}
        step={getSettingMeta("playback.crossfade_seconds")?.step ?? 1}
        showValue
        valueSuffix="s"
        value={localCrossfade}
        onChange={(val: number) => {
          if (!isSpotifyClient) {
            return;
          }
          const clamped = clampFromMeta("playback.crossfade_seconds", val);
          setLocalCrossfade(clamped);
          if (timerRef.current) {
            clearTimeout(timerRef.current);
          }
          timerRef.current = setTimeout(async () => {
            try {
              const res = await rpcClient.setSetting("crossfade_seconds", clamped);
              if (res?.ok) {
                refreshStatus();
              } else {
                setLocalCrossfade(initialValue);
                showToast("Failed to save Crossfade setting — please try again.");
              }
            } catch {
              setLocalCrossfade(initialValue);
              showToast("Failed to save Crossfade setting — please try again.");
            }
          }, 300);
        }}
      />
    </div>
  );
};

export function renderPlaybackEngineCard({ t, audioBackend, audioQuality, officialClientStatus, checkOfficialClient, showToast, refreshStatus }: {
  t: ReturnType<typeof useTranslation>["t"];
  audioBackend: AudioBackend;
  audioQuality: string;
  officialClientStatus: { running: boolean; logged_in: boolean } | null;
  checkOfficialClient: () => void;
  showToast: (msg: string) => void;
  refreshStatus: () => void;
}) {
  const clientDesc = officialClientStatus?.logged_in
    ? "Connected & Logged In via Spotify Connect"
    : officialClientStatus?.running
    ? "Running (Awaiting Login/Zeroconf link)"
    : "Not detected / starting";
  const qualities = getSettingMeta("audio.audio_quality")?.options ?? ["96", "160", "320", "lossless"];
  return (
    <div style={{ marginBottom: 20, padding: 14, borderRadius: 10, background: "rgba(255,255,255,0.04)" }}>
      <h3 style={{ fontSize: 14, fontWeight: 700, color: "var(--deckify-accent, #1DB954)", marginBottom: 8 }}>{t("settings.playbackEngine")}</h3>
      <Focusable flow-children="horizontal" style={{ display: "flex", gap: 10, marginBottom: 14 }}>
        <InteractiveRow
          onClick={async () => { await rpcClient.setSetting("audio_backend", "librespot"); showToast("Switched to Librespot"); refreshStatus(); }}
          active={audioBackend === "librespot"}
          style={{ flex: 1, justifyContent: "center", padding: "10px", fontWeight: 700 }}
        >
          Librespot (Built-in)
        </InteractiveRow>
        <InteractiveRow
          onClick={async () => { await rpcClient.setSetting("audio_backend", "spotify_client"); showToast("Switched to Official Spotify Client"); refreshStatus(); checkOfficialClient(); }}
          active={audioBackend === "spotify_client"}
          style={{ flex: 1, justifyContent: "center", padding: "10px", fontWeight: 700 }}
        >
          Official Spotify Client
        </InteractiveRow>
      </Focusable>
      {audioBackend === "spotify_client" && (
        <div style={{ marginBottom: 14, padding: 10, borderRadius: 8, background: "rgba(255,255,255,0.06)", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <div>
            <div style={{ fontSize: 12, fontWeight: 700 }}>Official Client Link</div>
            <div style={{ fontSize: 11, opacity: 0.6 }}>{clientDesc}</div>
          </div>
          <InteractiveRow onClick={checkOfficialClient} style={{ padding: "5px 12px", fontSize: 11, background: "var(--deckify-accent, #1DB954)", color: "#000", fontWeight: 700 }}>
            Check Status
          </InteractiveRow>
        </div>
      )}
      <h3 style={{ fontSize: 14, fontWeight: 700, color: "var(--deckify-accent, #1DB954)", marginBottom: 8 }}>{t("settings.audioQuality")}</h3>
      <Focusable flow-children="horizontal" style={{ display: "flex", gap: 8 }}>
        {qualities.map((q) => {
          const disabled = q === "lossless" && audioBackend !== "spotify_client";
          return (
            <InteractiveRow
              key={q}
              onClick={async () => {
                if (disabled) return;
                await rpcClient.setSetting("audio_quality", q);
                showToast(`Quality set to ${q === "lossless" ? "FLAC Lossless" : q + " kbps"}`);
                refreshStatus();
              }}
              active={audioQuality === q}
              style={{ flex: 1, justifyContent: "center", padding: "8px", fontWeight: 700, fontSize: 12, opacity: disabled ? 0.35 : 1 }}
            >
              {q === "lossless" ? "FLAC Lossless" : `${q}k`}
            </InteractiveRow>
          );
        })}
      </Focusable>
    </div>
  );
};

export function renderHeldBookmarkBanner({ bookmark, reasonLabel, onResume, onDismiss }: {
  bookmark: NonNullable<ResilienceStatusInfo["held_bookmark"]>;
  reasonLabel: string;
  onResume: () => void;
  onDismiss: () => void;
}) {
  return (
  <div style={{ marginTop: 12, padding: 10, borderRadius: 8, background: "rgba(var(--deckify-accent-rgb, 29, 185, 84), 0.08)", border: "1px solid rgba(var(--deckify-accent-rgb, 29, 185, 84), 0.25)" }}>
    <div style={{ fontSize: 12, fontWeight: 700, color: "var(--deckify-accent, #1DB954)", marginBottom: 4 }}>
      Held Session Bookmark:{" "}
      {bookmark.track_name ? `${bookmark.track_name}${bookmark.artist ? ` — ${bookmark.artist}` : ""}` : bookmark.track_uri}
    </div>
    <div style={{ fontSize: 12, opacity: 0.75, marginBottom: 8 }}>{reasonLabel}</div>
    <Focusable flow-children="horizontal" style={{ display: "flex", gap: 8 }}>
      <DeckifyPillButton
        style={{ minWidth: "auto", padding: "6px 12px", fontSize: 12, color: "var(--deckify-accent, #1DB954)" }}
        onClick={onResume}
      >
        Resume Bookmark
      </DeckifyPillButton>
      <DeckifyPillButton
        style={{ minWidth: "auto", padding: "6px 12px", fontSize: 12 }}
        onClick={onDismiss}
      >
        Dismiss
      </DeckifyPillButton>
    </Focusable>
  </div>
);
}

export function renderResilienceSettingsCard({ t, status, localSettings, resilienceStatus, setLiveResilienceStatus, updateSetting, showToast, refreshStatus }: {
  t: ReturnType<typeof useTranslation>["t"];
  status: StatusResponse | null;
  localSettings: SettingsMap;
  resilienceStatus: ResilienceStatusInfo | null;
  setLiveResilienceStatus: React.Dispatch<React.SetStateAction<ResilienceStatusInfo | null>>;
  updateSetting: (key: string, value: unknown) => Promise<void>;
  showToast: (msg: string) => void;
  refreshStatus: () => void;
}) {
  const rs = status?.settings as SettingsMap | undefined;
  const neverExpires = readBoolSetting(localSettings, rs, "resilience_bookmark_never_expires", false);
  const isOneventLive = Boolean(resilienceStatus?.onevent_healthy) && resilienceStatus?.polling_mode === "onevent";
  const badgeStyle: CSSProperties = isOneventLive ? { color: "var(--deckify-accent, #1DB954)" } : { opacity: 0.7 };
  const heldBookmark = resilienceStatus?.held_bookmark ?? null;
  const heldReasonLabel = resilienceStatus?.held_reason === "remote_active" ? "Yielded to another active device" : "Bookmark expired";
  const clearHeld = () => setLiveResilienceStatus((prev) => (prev ? { ...prev, held_bookmark: null, held_reason: null } : prev));
  return (
    <div style={{ marginBottom: 20, padding: 14, borderRadius: 10, background: "rgba(255,255,255,0.04)" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, marginBottom: 8 }}>
        <h3 style={{ fontSize: 14, fontWeight: 700, color: "var(--deckify-accent, #1DB954)", display: "flex", alignItems: "center", gap: 8, margin: 0 }}>Playback Resilience</h3>
        <span style={{ fontSize: 12, fontWeight: 700, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", ...badgeStyle }}>
          {isOneventLive ? "--onevent Live (20s poll)" : "Fallback Poll (3s)"}
        </span>
      </div>
      <Focusable flow-children="column" style={{ display: "flex", flexDirection: "column", gap: 4 }}>
        {/* v8 ignore start -- auto-resume enable toast branch */}
        <ToggleField label={t("settings.autoResumeWake")} description="Automatically restore active playback after Steam Deck sleep or Wi-Fi recovery." checked={readBoolSetting(localSettings, rs, "resilience_auto_resume", true)} onChange={(v: boolean) => { void updateSetting("resilience_auto_resume", v); showToast(v ? "Auto-resume enabled" : "Auto-resume disabled"); }} />
        {/* v8 ignore stop -- end auto-resume enable toast branch */}
        <ToggleField label="Never Expire Bookmark" description="Keep saved session bookmarks indefinitely regardless of how long the Deck slept." checked={neverExpires} onChange={(v: boolean) => void updateSetting("resilience_bookmark_never_expires", v)} />
        {!neverExpires && renderMetaSlider({ label: "Bookmark Expiry (Hours)", metaKey: "playback.resilience_bookmark_expiry_hours", fallback: [1, 24, 1, 12], localSettings: localSettings, remoteSettings: rs, settingKey: "resilience_bookmark_expiry_hours", updateSetting: updateSetting })}
        <ToggleField label="Restore Toast Notifications" description="Show a brief notification when Deckify automatically resumes a saved session." checked={readBoolSetting(localSettings, rs, "resilience_toast_enabled", true)} onChange={(v: boolean) => void updateSetting("resilience_toast_enabled", v)} />
        <ToggleField label="Prompt Held Bookmark in QAM" description="Show a compact Resume Bookmark button in the Quick Access Menu when a bookmark is held." checked={readBoolSetting(localSettings, rs, "resilience_prompt_held_enabled", true)} onChange={(v: boolean) => void updateSetting("resilience_prompt_held_enabled", v)} />
      </Focusable>
      {heldBookmark && renderHeldBookmarkBanner({ bookmark: heldBookmark, reasonLabel: heldReasonLabel, onResume: async () => {
            const res = await rpcClient.restoreBookmark();
            if (res?.ok) { clearHeld(); showToast("Bookmark restored"); refreshStatus(); }
            else showToast(res?.error || "Failed to restore bookmark");
          }, onDismiss: async () => { await rpcClient.dismissBookmark(); clearHeld(); showToast("Bookmark dismissed"); refreshStatus(); } })}
    </div>
  );
};

export function formatSleepRemaining(activeTimer: StatusResponse["sleep_timer"]): string {
  if (activeTimer?.fading) return "Fading out...";
  return `Remaining: ${Math.ceil((activeTimer?.remaining_seconds || 0) / 60)} min`;
}

// Power-off preference applied to the next timer the user explicitly starts (no timer active).
let pendingSleepShutdownPref = false;
export const __resetPendingSleepShutdownPref = (): void => { pendingSleepShutdownPref = false; };

export function renderSleepTimerSettingsCard({ status, localSettings, updateSetting, showToast, refreshStatus }: {
  status: StatusResponse | null;
  localSettings: SettingsMap;
  updateSetting: (key: string, value: unknown) => Promise<void>;
  showToast: (msg: string) => void;
  refreshStatus: () => void;
}) {
  const rs = status?.settings as SettingsMap | undefined;
  const fadeEnabled = readBoolSetting(localSettings, rs, "sleep_timer_fade_enabled", true);
  const shutdownOnFinish = status?.sleep_timer?.active ? Boolean(status.sleep_timer.shutdown_on_finish) : pendingSleepShutdownPref;
  const activeTimer = status?.sleep_timer;
  return (
    <div style={{ marginBottom: 20, padding: 14, borderRadius: 10, background: "rgba(255,255,255,0.04)" }}>
      <h3 style={{ fontSize: 14, fontWeight: 700, color: "var(--deckify-accent, #1DB954)", marginBottom: 6, display: "flex", alignItems: "center", gap: 8 }}>
        <FaClock /> Backend Sleep Timer
      </h3>
      <p style={{ fontSize: 12, opacity: 0.6, marginBottom: 10 }}>
        Timer runs reliably in Python background even if Steam Deck goes into sleep/standby.
        {activeTimer?.active && <b style={{ color: "var(--deckify-accent, #1DB954)", marginLeft: 6 }}>{formatSleepRemaining(activeTimer)}</b>}
      </p>
      <Focusable flow-children="horizontal" style={{ display: "flex", gap: 8, marginBottom: 10 }}>
        {[15, 30, 45, 60].map((mins) => (
          <InteractiveRow key={mins} onClick={async () => { await rpcClient.setSleepTimer(mins, shutdownOnFinish, false); showToast(`Sleep timer set to ${mins} minutes`); refreshStatus(); }} style={{ flex: 1, justifyContent: "center", fontSize: 12, fontWeight: 700 }}>
            {mins}m
          </InteractiveRow>
        ))}
        <InteractiveRow onClick={async () => { await rpcClient.setSleepTimer(null, shutdownOnFinish, true); showToast("Sleep timer: End of track"); refreshStatus(); }} style={{ padding: "8px 12px", fontSize: 11, fontWeight: 700 }}>End of Track</InteractiveRow>
        <InteractiveRow onClick={async () => { await rpcClient.setSleepTimer(null, false, false); showToast("Sleep timer cancelled"); refreshStatus(); }} style={{ padding: "8px 12px", fontSize: 12 }}>Off</InteractiveRow>
      </Focusable>
      <InteractiveRow
        onClick={async () => {
          const nextShutdown = !shutdownOnFinish;
          if (activeTimer?.active) {
            // Preserve end_of_track; never wipe it or invent a new duration.
            const eot = Boolean(activeTimer.end_of_track);
            const remaining = eot ? null : Math.max(1, Math.ceil((activeTimer.remaining_seconds || 0) / 60));
            await rpcClient.setSleepTimer(remaining, nextShutdown, eot);
          } else {
            // No active timer: remember the preference only; never start a hidden timer.
            pendingSleepShutdownPref = nextShutdown;
          }
          showToast(!shutdownOnFinish ? "Power off Deck enabled" : "Power off Deck disabled");
          refreshStatus();
        }}
        active={shutdownOnFinish}
        style={{ justifyContent: "space-between", marginTop: 8 }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <FaPowerOff color={shutdownOnFinish ? "var(--deckify-accent, #1DB954)" : "#888"} />
          <span style={{ fontSize: 13, fontWeight: 600 }}>Power off Steam Deck when timer finishes</span>
        </div>
        <span style={{ fontSize: 12, fontWeight: 700, color: shutdownOnFinish ? "var(--deckify-accent, #1DB954)" : "#888" }}>{shutdownOnFinish ? "ON" : "OFF"}</span>
      </InteractiveRow>
      <div style={{ marginTop: 10 }}>
        <ToggleField label="Gentle Fade Out" description="Smoothly fade playback volume to 0% before pausing" checked={fadeEnabled} onChange={async (val: boolean) => { await updateSetting("sleep_timer_fade_enabled", val); showToast(val ? "Gentle fade out enabled" : "Gentle fade out disabled"); }} />
        {fadeEnabled && renderMetaSlider({ label: "Fade Out Duration (Seconds)", metaKey: "playback.sleep_timer_fade_duration", fallback: [5, 120, 5, 30], localSettings: localSettings, remoteSettings: rs, settingKey: "sleep_timer_fade_duration", updateSetting: updateSetting })}
      </div>
    </div>
  );
};

export function renderMetaSlider(props: {
  label: string;
  metaKey: string;
  fallback: [number, number, number, number];
  localSettings: SettingsMap;
  remoteSettings: SettingsMap | undefined;
  settingKey: string;
  tenths?: boolean;
  updateSetting: (key: string, value: unknown) => Promise<void>;
}) {
  const { label, metaKey, fallback, localSettings, remoteSettings, settingKey, tenths = false, updateSetting } = props;
  const b = sliderBounds(metaKey, fallback[0], fallback[1], fallback[2]);
  const def = Number(getSettingMeta(metaKey)?.default ?? fallback[3]);
  return (
    <SliderField
      label={label}
      min={b.min} max={b.max} step={b.step} showValue
      value={readNumSetting(localSettings, remoteSettings, settingKey, def)}
      onChange={async (val: number) => {
        const next = tenths ? Math.round(val * 10) / 10 : val;
        await updateSetting(settingKey, clampFromMeta(metaKey, next, !tenths));
      }}
    />
  );
}

export function renderOfflineTravelModeCard({
  travelModeEnabled,
  travelModeAutoEnabled,
  travelModeShowWhenOnline,
  onToggleTravel,
  onToggleAutoTravel,
  onToggleShowOnline,
  t,
}: {
  travelModeEnabled: boolean;
  travelModeAutoEnabled: boolean;
  travelModeShowWhenOnline?: boolean;
  onToggleTravel: (val: boolean) => void;
  onToggleAutoTravel: (val: boolean) => void;
  onToggleShowOnline: (val: boolean) => void;
  t: ReturnType<typeof useTranslation>["t"];
}) {
  return (
  <div style={{ marginBottom: 20, padding: 14, borderRadius: 10, background: "rgba(255,255,255,0.04)" }}>
    <h3 style={{ fontSize: 16, fontWeight: 700, color: "var(--deckify-accent, #1DB954)", display: "flex", alignItems: "center", gap: 8, margin: "0 0 8px 0" }}>
      <FaWifi /> Offline &amp; Travel Mode
    </h3>
    <ToggleField
      label={t("settings.travelMode")}
      description="Filter library views to locally downloaded playlists, albums, and episodes"
      checked={travelModeEnabled}
      onChange={onToggleTravel}
    />
    <ToggleField
      label="Auto-Activate on Wi-Fi Disconnect"
      description="Automatically enter Travel Mode when Wi-Fi drops (respects a 10-second wake-from-suspend grace window)"
      checked={travelModeAutoEnabled}
      onChange={onToggleAutoTravel}
    />
    <ToggleField
      label="Show Travel Mode Button When Online"
      description="Display the quick Travel Mode pill in the modal header even when Wi-Fi is connected"
      checked={Boolean(travelModeShowWhenOnline)}
      onChange={onToggleShowOnline}
    />
  </div>
);
}

export function renderOfflineDownloadsList({ items, onRemoveSingle }: {
  items: OfflineDownloadItem[];
  onRemoveSingle: (item: OfflineDownloadItem) => void;
}) {
  if (items.length === 0) {
    return (
      <div style={{ padding: "12px 14px", borderRadius: 8, background: "rgba(255,255,255,0.03)", marginBottom: 12 }}>
        <div style={{ fontSize: 14, fontWeight: 700, marginBottom: 4 }}>No offline downloads yet</div>
        <div style={{ fontSize: 12, opacity: 0.72, lineHeight: 1.4 }}>
          Switch to Official Spotify Client and select &quot;Download for Offline&quot; on any playlist, album, or podcast episode to listen without Wi-Fi.
        </div>
      </div>
    );
  }
  return (
    <Focusable flow-children="column" style={{ display: "flex", flexDirection: "column", gap: 6, marginBottom: 12 }}>
      {items.map((item) => (
        <div
          key={item.uri}
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 8,
            padding: "8px 10px",
            borderRadius: 6,
            background: "rgba(255,255,255,0.03)",
          }}
        >
          <div style={{ minWidth: 0, flex: 1 }}>
            <div style={{ fontSize: 13, fontWeight: 700, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
              {item.name}
            </div>
            <div style={{ fontSize: 11, opacity: 0.65 }}>
              {`${item.type}${item.offline_state === "downloading" ? ` · ${item.offline_progress}%` : ""}${item.size_bytes ? ` · ${formatBytesMb(item.size_bytes)}` : ""}`}
            </div>
          </div>
          <DeckifyPillButton
            data-testid={`remove-offline-item-${item.uri}`}
            onClick={() => onRemoveSingle(item)}
            style={{ ...COMPACT_BTN_STYLE, borderRadius: 4, fontSize: 12, padding: "6px 12px" }}
          >
            Remove Download
          </DeckifyPillButton>
        </div>
      ))}
    </Focusable>
  );
};

export function renderOfflineSyncQueueCard({ t, outboxState, isSyncingOutbox, onDismissFailed, onClear, onSyncNow }: {
  t: ReturnType<typeof useTranslation>["t"];
  outboxState: OutboxStateView;
  isSyncingOutbox: boolean;
  onDismissFailed: () => void;
  onClear: () => void;
  onSyncNow: () => void;
}) {
  const isEmpty = outboxState.pendingCount === 0 && outboxState.failedCount === 0;
  return (
    <div
      data-testid="offline-sync-queue-card"
      style={{ marginBottom: 20, padding: 14, borderRadius: 10, background: "rgba(255,255,255,0.04)" }}
    >
      <h3 style={{ fontSize: 16, fontWeight: 700, color: "var(--deckify-accent, #1DB954)", margin: "0 0 8px 0" }}>
        {t("settings.offlineQueueTitle")}
      </h3>
      {isEmpty ? (
        <div data-testid="offline-sync-queue-empty" style={{ padding: "8px 0" }}>
          <div style={{ fontSize: 14, fontWeight: 700, marginBottom: 4 }}>{t("settings.offlineQueueEmptyHeading")}</div>
          <div style={{ fontSize: 12, opacity: 0.72, lineHeight: 1.45 }}>{t("settings.offlineQueueEmptyBody")}</div>
        </div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          {outboxState.pendingCount > 0 && (
            <div style={{ fontSize: 13, fontWeight: 600 }}>
              {t("settings.offlineQueuePendingSummary", { count: String(outboxState.pendingCount) })}
            </div>
          )}
          {outboxState.failedCount > 0 && (
            <div
              role="alert"
              data-testid="offline-sync-queue-failed"
              style={{ padding: "8px 10px", borderRadius: 8, background: "rgba(229, 72, 77, 0.14)", border: "1px solid rgba(229, 72, 77, 0.45)", color: "#FF8A8A", fontSize: 12, lineHeight: 1.45 }}
            >
              <div>{t("settings.offlineQueueFailedError", { count: String(outboxState.failedCount) })}</div>
              {outboxState.failed.slice(0, 4).map((item) => (
                <div key={item.id} style={{ marginTop: 4, opacity: 0.9 }}>
                  {`${item.mutation_type} · ${item.target_uri}${item.http_status ? ` (HTTP ${item.http_status})` : ""}`}
                </div>
              ))}
            </div>
          )}
          <Focusable flow-children="horizontal" style={{ display: "flex", gap: 8, justifyContent: "flex-end", flexWrap: "wrap" }}>
            {outboxState.failedCount > 0 && (
              <DeckifyPillButton
                data-testid="dismiss-failed-outbox-btn"
                disabled={isSyncingOutbox}
                onClick={onDismissFailed}
                style={{ ...COMPACT_BTN_STYLE, borderRadius: 4, minHeight: 44, padding: "8px 14px", fontSize: 12 }}
              >
                {t("settings.offlineQueueDismissFailed")}
              </DeckifyPillButton>
            )}
            <DeckifyPillButton
              data-testid="clear-outbox-btn"
              disabled={isSyncingOutbox}
              onClick={onClear}
              style={{ ...COMPACT_BTN_STYLE, borderRadius: 4, minHeight: 44, padding: "8px 14px", fontSize: 12, color: "#FF5555" }}
            >
              {t("settings.offlineQueueClear")}
            </DeckifyPillButton>
            <DeckifyPillButton
              data-testid="sync-now-outbox-btn"
              disabled={isSyncingOutbox || outboxState.pendingCount === 0}
              onClick={onSyncNow}
              style={{ ...COMPACT_BTN_STYLE, borderRadius: 4, minHeight: 44, padding: "8px 14px", fontSize: 12, border: "1px solid var(--deckify-accent, #1DB954)" }}
            >
              {isSyncingOutbox ? t("settings.offlineQueueSyncing") : t("settings.offlineQueueSyncNow")}
            </DeckifyPillButton>
          </Focusable>
        </div>
      )}
    </div>
  );
};

interface OfflineStorageCardProps {
  items: OfflineDownloadItem[];
  freeGb: number | null;
  offlineMinFreeGb: number;
  offlineStoragePath: string;
  cacheQuotaMb: number;
  cacheUsage: { usedMb: number; quotaMb: number };
  isClearingCache: boolean;
  pathInput: string;
  isApplyingPath: boolean;
  onChangePathInput: (val: string) => void;
  onApplyPath: () => void;
  onClearCache: () => void;
  onUpdateSetting: (key: string, value: unknown) => Promise<void>;
  onChangeQuotaLocal: (quota: number) => void;
  onRemoveSingle: (item: OfflineDownloadItem) => void;
  onOpenBulkDelete: () => void;
}

export function sliderBounds(key: string, min: number, max: number, step: number) {
  const meta = getSettingMeta(key);
  return { min: meta?.min ?? min, max: meta?.max ?? max, step: meta?.step ?? step };
}

export function renderOfflineStoragePathRow({ pathInput, isApplyingPath, onChangePathInput, onApplyPath }: {
  pathInput: string;
  isApplyingPath: boolean;
  onChangePathInput: (val: string) => void;
  onApplyPath: () => void;
}) {
  return (
  <Focusable flow-children="horizontal" style={{ display: "flex", alignItems: "flex-end", gap: 8, marginTop: 8, marginBottom: 12 }}>
    <div style={{ flex: 1, minWidth: 0 }}>
      <TextField label="Offline Storage Path" value={pathInput} onChange={(e: unknown) => onChangePathInput(getTextFieldValue(e))} />
    </div>
    <DeckifyPillButton data-testid="apply-storage-path-btn" disabled={isApplyingPath} onClick={onApplyPath} style={{ ...COMPACT_BTN_STYLE, borderRadius: 4 }}>
      {isApplyingPath ? "Applying..." : "Apply Storage Path"}
    </DeckifyPillButton>
  </Focusable>
);
}

export function renderOfflineCacheQuotaRow({ t, cacheQuotaMb, usedMb, isClearingCache, onChangeQuota, onClearCache }: {
  t: ReturnType<typeof useTranslation>["t"];
  cacheQuotaMb: number;
  usedMb: number;
  isClearingCache: boolean;
  onChangeQuota: (val: number) => void;
  onClearCache: () => void;
}) {
  const bounds = sliderBounds("features.cache_quota_mb", 250, 1024, 64);
  return (
    <div style={{ marginTop: 10, paddingTop: 10, borderTop: "1px solid rgba(255,255,255,0.08)" }}>
      <SliderField
        label={t("settings.cacheQuotaLabel")}
        description={getSettingMeta("features.cache_quota_mb")?.description}
        min={bounds.min} max={bounds.max} step={bounds.step} showValue valueSuffix=" MB" value={cacheQuotaMb}
        onChange={(val: number) => onChangeQuota(clampFromMeta("features.cache_quota_mb", val))}
      />
      <Focusable flow-children="horizontal" style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, marginBottom: 10 }}>
        <span data-testid="cache-usage-readout" style={{ fontSize: 12, opacity: 0.78 }}>
          {t("settings.cacheUsageReadout", { usedMb: usedMb.toFixed(1), quotaMb: String(cacheQuotaMb) })}
        </span>
        <DeckifyPillButton data-testid="clear-cache-btn" disabled={isClearingCache} onClick={onClearCache} style={{ ...COMPACT_BTN_STYLE, borderRadius: 4, minHeight: 44, padding: "8px 14px", fontSize: 12 }}>
          {isClearingCache ? t("common.loading") : t("settings.clearCacheBtn")}
        </DeckifyPillButton>
      </Focusable>
    </div>
  );
};

export function renderOfflineStorageCard(p: OfflineStorageCardProps & { t: ReturnType<typeof useTranslation>["t"] }) {
  const totalUsageStr = formatBytesMb(p.items.reduce((acc, it) => acc + (it.size_bytes || 0), 0));
  const freeReadout = p.freeGb !== null ? `${p.freeGb.toFixed(1)} GB free` : "Checking disk...";
  const minFreeBounds = sliderBounds("features.offline_min_free_gb", 0.5, 50, 0.5);
  return (
    <div style={{ marginBottom: 20, padding: 14, borderRadius: 10, background: "rgba(255,255,255,0.04)" }}>
      <h3 style={{ fontSize: 16, fontWeight: 700, color: "var(--deckify-accent, #1DB954)", display: "flex", alignItems: "center", gap: 8, margin: "0 0 8px 0" }}>
        <FaHdd /> Storage &amp; Offline Downloads Manager
      </h3>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, marginBottom: 10, fontSize: 12 }}>
        <span style={{ fontWeight: 700 }}>{`${freeReadout} · ${p.offlineMinFreeGb.toFixed(1)} GB minimum${totalUsageStr ? ` · ${totalUsageStr} used` : ""}`}</span>
        <span style={{ opacity: 0.7, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{p.offlineStoragePath}</span>
      </div>
      <SliderField
        label="Minimum Free Space Guardrail (GB)"
        min={minFreeBounds.min} max={minFreeBounds.max} step={minFreeBounds.step} showValue valueSuffix=" GB" value={p.offlineMinFreeGb}
        onChange={(val: number) => void p.onUpdateSetting("offline_min_free_gb", clampFromMeta("features.offline_min_free_gb", val, false))}
      />
      {renderOfflineCacheQuotaRow({ cacheQuotaMb: p.cacheQuotaMb, usedMb: p.cacheUsage.usedMb, isClearingCache: p.isClearingCache, onChangeQuota: (clamped) => { p.onChangeQuotaLocal(clamped); void p.onUpdateSetting("cache_quota_mb", clamped); }, onClearCache: p.onClearCache, t: p.t })}
      {renderOfflineStoragePathRow({ pathInput: p.pathInput, isApplyingPath: p.isApplyingPath, onChangePathInput: p.onChangePathInput, onApplyPath: p.onApplyPath })}
      {renderOfflineDownloadsList({ items: p.items, onRemoveSingle: p.onRemoveSingle })}
      <Focusable flow-children="horizontal" style={{ display: "flex", justifyContent: "flex-end" }}>
        <DeckifyPillButton data-testid="remove-all-offline-btn" disabled={p.items.length === 0} onClick={p.onOpenBulkDelete} style={{ ...COMPACT_BTN_STYLE, borderRadius: 4, color: "#FF5555" }}>
          Remove All Offline Downloads
        </DeckifyPillButton>
      </Focusable>
    </div>
  );
};

export async function applyOfflineStoragePath(opts: {
  pathInput: string;
  setIsApplyingPath: (v: boolean) => void;
  showToast: (msg: string) => void;
  loadDownloads: () => Promise<void>;
  onReloadOfflineDownloads?: () => void;
  refreshStatus: () => void;
}) {
  const trimmed = opts.pathInput.trim();
  if (!trimmed) { opts.showToast("Please enter a valid storage path"); return; }
  opts.setIsApplyingPath(true);
  try {
    const res = await rpcClient.setOfflineStoragePath(trimmed);
    if (res?.ok || res?.success) {
      opts.showToast(`Offline storage path updated: ${res.path || trimmed}`);
      await opts.loadDownloads();
      opts.onReloadOfflineDownloads?.();
      opts.refreshStatus();
    } else {
      opts.showToast(res?.error || "Failed to update offline storage path");
    }
  } catch {
    opts.showToast("Failed to update offline storage path");
  } finally {
    opts.setIsApplyingPath(false);
  }
}

export const OfflineTravelSection: FC<{
  travelModeEnabled: boolean;
  travelModeAutoEnabled: boolean;
  travelModeShowWhenOnline?: boolean;
  offlineMinFreeGb: number;
  offlineStoragePath: string;
  cacheQuotaMb?: number;
  onToggleTravelMode?: (enabled: boolean, manual?: boolean, autoEnabled?: boolean) => void | Promise<void>;
  onUpdateSetting: (key: string, value: unknown) => Promise<void>;
  onReloadOfflineDownloads?: () => void;
  showToast: (msg: string) => void;
  refreshStatus: () => void;
}> = ({
  travelModeEnabled, travelModeAutoEnabled, travelModeShowWhenOnline,
  offlineMinFreeGb, offlineStoragePath, cacheQuotaMb = 500,
  onToggleTravelMode, onUpdateSetting, onReloadOfflineDownloads, showToast, refreshStatus,
}) => {
  const { t } = useTranslation();
  const [state, setState] = useState<{ items: OfflineDownloadItem[]; freeGb: number | null; loaded: boolean }>({ items: [], freeGb: null, loaded: false });
  const [pathInput, setPathInput] = useState<string>(offlineStoragePath);
  const [isApplyingPath, setIsApplyingPath] = useState(false);
  const [showBulkDeleteModal, setShowBulkDeleteModal] = useState(false);
  const [isBulkDeleting, setIsBulkDeleting] = useState(false);
  const [cacheUsage, setCacheUsage] = useState<{ usedMb: number; quotaMb: number }>({ usedMb: 0, quotaMb: cacheQuotaMb });
  const [outboxState, setOutboxState] = useState<OutboxStateView>({ pendingCount: 0, failedCount: 0, pending: [], failed: [] });

  useEffect(() => { setPathInput(offlineStoragePath); }, [offlineStoragePath]);
  const loadDownloads = useCallback(() => fetchOfflineDownloadsList(setState), []);
  const outbox = useOfflineOutboxActions({ cacheQuotaMb, setCacheUsage, setOutboxState, showToast, refreshStatus });
  const { reload: reloadOutbox } = outbox;
  useEffect(() => { void loadDownloads(); void reloadOutbox(); }, [loadDownloads, reloadOutbox]);

  const handleTravelToggle = async (val: boolean) => {
    if (onToggleTravelMode) { await onToggleTravelMode(val, true); return; }
    const res = await rpcClient.setTravelMode(val, true);
    showToast(res?.ok ? (val ? "Offline Travel Mode enabled" : "Offline Travel Mode disabled") : (res?.error || "Failed to update Travel Mode"));
    refreshStatus();
  };

  const handleAutoTravelToggle = async (val: boolean) => {
    if (onToggleTravelMode) await onToggleTravelMode(travelModeEnabled, false, val);
    else await rpcClient.setTravelMode(travelModeEnabled, false, val);
    await onUpdateSetting("travel_mode_auto_enabled", val);
    showToast(val ? "Auto Travel Mode enabled" : "Auto Travel Mode disabled");
  };

  const handleRemoveSingle = async (item: OfflineDownloadItem) => {
    try {
      const res = await rpcClient.toggleOfflineDownload(item.uri, false);
      if (res?.ok || res?.success) { showToast(`Removed offline download: ${item.name}`); await loadDownloads(); onReloadOfflineDownloads?.(); }
      else showToast(res?.error || `Failed to remove ${item.name}`);
    } catch { showToast(`Failed to remove ${item.name}`); }
  };

  const handleConfirmBulkDelete = async () => {
    setIsBulkDeleting(true);
    try {
      const res = await rpcClient.removeAllOfflineDownloads();
      if (res?.ok || res?.success) { showToast("All offline downloads removed"); setShowBulkDeleteModal(false); await loadDownloads(); onReloadOfflineDownloads?.(); }
      else showToast(res?.error || "Failed to remove all offline downloads");
    } catch { showToast("Failed to remove all offline downloads"); }
    finally { setIsBulkDeleting(false); }
  };

  return (
    <>
      {renderOfflineTravelModeCard({ travelModeEnabled: travelModeEnabled, travelModeAutoEnabled: travelModeAutoEnabled, travelModeShowWhenOnline: travelModeShowWhenOnline, onToggleTravel: handleTravelToggle, onToggleAutoTravel: handleAutoTravelToggle, onToggleShowOnline: (v) => void onUpdateSetting("travel_mode_show_when_online", v), t })}
      {renderOfflineStorageCard({ items: state.items, freeGb: state.freeGb, offlineMinFreeGb: offlineMinFreeGb, offlineStoragePath: offlineStoragePath, cacheQuotaMb: cacheQuotaMb, cacheUsage: cacheUsage, isClearingCache: outbox.isClearingCache, pathInput: pathInput, isApplyingPath: isApplyingPath, onChangePathInput: setPathInput, onApplyPath: () => void applyOfflineStoragePath({ pathInput, setIsApplyingPath, showToast, loadDownloads, onReloadOfflineDownloads, refreshStatus }), onClearCache: () => void outbox.handleClearAllCache(), onUpdateSetting: onUpdateSetting, onChangeQuotaLocal: (q) => setCacheUsage((prev) => ({ ...prev, quotaMb: q })), onRemoveSingle: (item) => void handleRemoveSingle(item), onOpenBulkDelete: () => setShowBulkDeleteModal(true), t })}
      {renderOfflineSyncQueueCard({ outboxState: outboxState, isSyncingOutbox: outbox.isSyncingOutbox, onDismissFailed: () => void outbox.handleDismissFailedOutbox(), onClear: () => void outbox.handleClearOutbox(), onSyncNow: () => void outbox.handleSyncNowOutbox(), t })}
      {showBulkDeleteModal && (
        <BulkDeleteConfirmModal count={state.items.length} isBusy={isBulkDeleting} onCancel={() => setShowBulkDeleteModal(false)} onConfirm={() => void handleConfirmBulkDelete()} />
      )}
    </>
  );
};
