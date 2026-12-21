import { FC, useEffect, useState } from "react";
import { addEventListener, removeEventListener } from "@decky/api";
import { Focusable } from "@decky/ui";
import type { AudioBackend, StatusResponse } from "../../contracts/types";
import { isFeatureActive } from "../../contracts/types";
import { rpcClient } from "../../core/rpcClient";
import { useTranslation } from "../../i18n";
import { DeckifyPillButton } from "../../shared/components/InteractiveRow";
import type { SettingsEntry } from "./settingsRegistry";
import {
  SettingsMap,
  firstDefined,
  getSettingMeta,
  readStrSetting,
  renderAudiophileFeaturesCard,
  renderMprisSettingsCard,
  renderPlaybackEngineCard,
  renderSleepTimerSettingsCard,
  useSettingsTabController,
} from "./settingsCards";

export interface FlatpakInstallerStatus {
  state?: string;
  step?: string | null;
  percent?: number;
  speed?: string | null;
  error?: string | null;
  installed?: boolean;
  scope?: string;
  app_id?: string;
  flatpak_available?: boolean;
  running?: boolean;
}

const FLATPAK_PROGRESS_EVENT = "flatpak_install_progress";

function renderFlatpakProgress(
  info: FlatpakInstallerStatus | null,
  percent: number,
  t: ReturnType<typeof useTranslation>["t"],
) {
  return (
    <div
      data-testid="settings-flatpak-progress"
      style={{ display: "flex", flexDirection: "column", gap: 6 }}
    >
      <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11, opacity: 0.85, gap: 8 }}>
        <span data-testid="settings-flatpak-progress-step">
          {info?.step || (info?.state === "checking" ? t("flatpakInstaller.stateChecking") : t("flatpakInstaller.stateInstalling"))}
        </span>
        <span data-testid="settings-flatpak-progress-meta">
          {`${percent}%${info?.speed ? ` · ${info.speed}` : ""}`}
        </span>
      </div>
      <div
        style={{
          width: "100%",
          height: 6,
          borderRadius: 999,
          background: "rgba(255,255,255,0.14)",
          overflow: "hidden",
        }}
      >
        <div
          style={{
            width: `${percent}%`,
            height: "100%",
            background: "var(--deckify-accent, #1DB954)",
            transition: "width 180ms ease",
          }}
        />
      </div>
    </div>
  );
}

function renderFlatpakStateBanner(
  info: FlatpakInstallerStatus | null,
  t: ReturnType<typeof useTranslation>["t"],
) {
  if (info?.state === "completed") {
    return (
      <div data-testid="settings-flatpak-completed" style={{ fontSize: 12, color: "var(--deckify-accent, #1DB954)" }}>
        {t("flatpakInstaller.stateCompleted")}
      </div>
    );
  }
  if (info?.state === "cancelled") {
    return (
      <div data-testid="settings-flatpak-cancelled" style={{ fontSize: 12, opacity: 0.78 }}>
        {t("flatpakInstaller.stateCancelled")}
      </div>
    );
  }
  if (info?.state === "error" && info?.error) {
    return (
      <div data-testid="settings-flatpak-error" style={{ fontSize: 12, color: "#FF7777" }}>
        {t("flatpakInstaller.stateError", { error: info.error })}
      </div>
    );
  }
  return null;
}

function useFlatpakInstallerState(
  showToast: (msg: string) => void,
  t: ReturnType<typeof useTranslation>["t"],
) {
  const [info, setInfo] = useState<FlatpakInstallerStatus | null>(null);
  const [busy, setBusy] = useState(false);

  const loadStatus = async (refresh: boolean) => {
    try {
      const res = await rpcClient.getSpotifyFlatpakStatus(refresh);
      if (res && typeof res === "object") setInfo(res as FlatpakInstallerStatus);
    } catch {
      // ignore transient RPC errors
    }
  };

  useEffect(() => {
    let cancelled = false;
    rpcClient
      .getSpotifyFlatpakStatus(false)
      .then((res) => {
        if (!cancelled && res && typeof res === "object") setInfo(res as FlatpakInstallerStatus);
      })
      .catch(() => undefined);

    const listener = addEventListener(FLATPAK_PROGRESS_EVENT, (payload: unknown) => {
      if (cancelled || !payload || typeof payload !== "object") return;
      const next = payload as FlatpakInstallerStatus;
      setInfo((prev) => ({ ...(prev ?? {}), ...next }));
      if (next.state === "completed") void loadStatus(true);
    });

    return () => {
      cancelled = true;
      removeEventListener(FLATPAK_PROGRESS_EVENT, listener);
    };
  }, []);

  const handleInstall = async () => {
    setBusy(true);
    try {
      const res = await rpcClient.startSpotifyFlatpakInstall();
      if (!res?.ok) showToast(String(res?.error || t("flatpakInstaller.stateError", { error: "failed" })));
    } catch (err) {
      showToast(t("flatpakInstaller.stateError", { error: err instanceof Error ? err.message : String(err) }));
    } finally {
      setBusy(false);
    }
  };

  const handleCancel = async () => {
    setBusy(true);
    try {
      await rpcClient.cancelSpotifyFlatpakInstall();
    } finally {
      setBusy(false);
    }
  };

  return { info, busy, loadStatus, handleInstall, handleCancel };
}

function getFlatpakStatusText(
  info: FlatpakInstallerStatus | null,
  flatpakAvailable: boolean,
  isInstalled: boolean,
  t: ReturnType<typeof useTranslation>["t"],
) {
  if (!flatpakAvailable) return { statusText: t("flatpakInstaller.statusUnavailable"), statusColor: "#FF7777" };
  if (isInstalled) return { statusText: t("flatpakInstaller.statusInstalled", { scope: info?.scope || "user" }), statusColor: "var(--deckify-accent, #1DB954)" };
  return { statusText: t("flatpakInstaller.statusMissing"), statusColor: "rgba(255,255,255,0.86)" };
}

function getFlatpakStatusMeta(
  info: FlatpakInstallerStatus | null,
  t: ReturnType<typeof useTranslation>["t"],
) {
  const state = info?.state;
  const isInstalling = Boolean(info?.running) || state === "installing" || state === "checking";
  const isInstalled = Boolean(info?.installed);
  const flatpakAvailable = info?.flatpak_available !== false;
  const percent = Math.max(0, Math.min(100, Math.round(Number(info?.percent ?? 0))));
  const { statusText, statusColor } = getFlatpakStatusText(info, flatpakAvailable, isInstalled, t);
  return { isInstalling, isInstalled, flatpakAvailable, percent, statusText, statusColor };
}

function renderFlatpakActions({
  isInstalled,
  flatpakAvailable,
  isInstalling,
  busy,
  handleInstall,
  handleCancel,
  loadStatus,
  t,
}: {
  isInstalled: boolean;
  flatpakAvailable: boolean;
  isInstalling: boolean;
  busy: boolean;
  handleInstall: () => Promise<void>;
  handleCancel: () => Promise<void>;
  loadStatus: (refresh: boolean) => Promise<void>;
  t: ReturnType<typeof useTranslation>["t"];
}) {
  return (
    <Focusable flow-children="horizontal" style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
      {!isInstalled && flatpakAvailable && !isInstalling && (
        <DeckifyPillButton data-testid="settings-flatpak-install-btn" active disabled={busy} onClick={() => void handleInstall()} style={{ width: "auto", minWidth: "auto", minHeight: 34, padding: "0 14px", fontSize: 12 }}>
          {t("flatpakInstaller.installButton")}
        </DeckifyPillButton>
      )}
      {isInstalling && (
        <DeckifyPillButton data-testid="settings-flatpak-cancel-btn" disabled={busy} onClick={() => void handleCancel()} style={{ width: "auto", minWidth: "auto", minHeight: 34, padding: "0 14px", fontSize: 12, background: "rgba(255,85,85,0.16)", color: "#FF7777" }}>
          {t("flatpakInstaller.cancelButton")}
        </DeckifyPillButton>
      )}
      <DeckifyPillButton data-testid="settings-flatpak-recheck-btn" disabled={busy || isInstalling} onClick={() => void loadStatus(true)} style={{ width: "auto", minWidth: "auto", minHeight: 34, padding: "0 14px", fontSize: 12 }}>
        {t("flatpakInstaller.recheckButton")}
      </DeckifyPillButton>
    </Focusable>
  );
}

export const FlatpakInstallerCard: FC<{
  showToast: (msg: string) => void;
  t: ReturnType<typeof useTranslation>["t"];
}> = ({ showToast, t }) => {
  const { info, busy, loadStatus, handleInstall, handleCancel } = useFlatpakInstallerState(showToast, t);
  const { isInstalling, isInstalled, flatpakAvailable, percent, statusText, statusColor } = getFlatpakStatusMeta(info, t);

  return (
    <div data-testid="settings-flatpak-installer-card" style={{ marginBottom: 20, padding: 14, borderRadius: 10, background: "var(--deckify-surface, rgba(255,255,255,0.04))", display: "flex", flexDirection: "column", gap: 10 }}>
      <div>
        <h3 style={{ fontSize: 14, fontWeight: 700, color: "var(--deckify-accent, #1DB954)", marginBottom: 4 }}>{t("flatpakInstaller.title")}</h3>
        <div style={{ fontSize: 12, opacity: 0.72 }}>{t("flatpakInstaller.desc")}</div>
      </div>
      <div data-testid="settings-flatpak-status" style={{ fontSize: 12, fontWeight: 600, color: statusColor }}>{statusText}</div>
      {isInstalling ? renderFlatpakProgress(info, percent, t) : renderFlatpakStateBanner(info, t)}
      {renderFlatpakActions({ isInstalled, flatpakAvailable, isInstalling, busy, handleInstall, handleCancel, loadStatus, t })}
    </div>
  );
};

export interface PlaybackEngineCategoryProps {
  status: StatusResponse | null;
  c: ReturnType<typeof useSettingsTabController>;
  t: ReturnType<typeof useTranslation>["t"];
  showToast: (msg: string) => void;
  refreshStatus: () => void;
}

function buildPlaybackCoreEntries(
  props: PlaybackEngineCategoryProps,
  audioBackend: AudioBackend,
  audioQuality: string,
): SettingsEntry[] {
  const { status, c, t, showToast, refreshStatus } = props;
  const ls = c.localSettings;
  return [
    {
      id: "playback-engine",
      categoryId: "playback_engine",
      title: "Playback Engine",
      keywords: "engine backend librespot spotifyd spotify client bitrate quality 320 160 96",
      node: renderPlaybackEngineCard({
        audioBackend,
        audioQuality,
        officialClientStatus: c.officialClientStatus,
        checkOfficialClient: () => void c.checkOfficialClient(),
        showToast,
        refreshStatus,
        t,
      }),
    },
    {
      id: "playback-flatpak-installer",
      categoryId: "playback_engine",
      title: t("flatpakInstaller.title"),
      keywords: "flatpak install spotify client flathub uid 1000 missing",
      node: <FlatpakInstallerCard showToast={showToast} t={t} />,
    },
    {
      id: "playback-audiophile",
      categoryId: "playback_engine",
      title: "Audiophile & Playback Features",
      keywords: "crossfade normalisation normalization gapless pre-gain volume audiophile fade",
      node: renderAudiophileFeaturesCard({ status, localSettings: ls, audioBackend, updateSetting: c.updateSetting, showToast, refreshStatus, t }),
    },
  ];
}

export function buildPlaybackEngineEntries(props: PlaybackEngineCategoryProps): SettingsEntry[] {
  const { status, c, t, showToast, refreshStatus } = props;
  const rs = status?.settings as SettingsMap | undefined;
  const ls = c.localSettings;
  const audioBackend = readStrSetting(ls, rs, "audio_backend", String(getSettingMeta("audio.audio_backend")?.default ?? "librespot")) as AudioBackend;
  const audioQuality = readStrSetting(ls, rs, "audio_quality", String(getSettingMeta("audio.audio_quality")?.default ?? "320"));

  const entries = buildPlaybackCoreEntries(props, audioBackend, audioQuality);
  entries.push({
    id: "playback-mpris",
    categoryId: "playback_engine",
    title: "MPRIS / Media Controls",
    keywords: "mpris dbus media controls desktop steam os lock screen",
    node: renderMprisSettingsCard({
      status,
      localSettings: ls,
      mprisStatus: firstDefined([c.liveMprisStatus, status?.mpris_status], null),
      updateSetting: c.updateSetting,
      showToast,
      t,
    }),
  });

  if (isFeatureActive(c.effectiveFeatureStatuses, "sleep_timer")) {
    entries.push({
      id: "playback-sleep-timer",
      categoryId: "playback_engine",
      title: "Sleep Timer",
      keywords: "sleep timer fade out stop playback countdown minutes",
      node: renderSleepTimerSettingsCard({
        status,
        localSettings: ls,
        updateSetting: c.updateSetting,
        showToast,
        refreshStatus,
      }),
    });
  }

  return entries;
}

export const PlaybackEngineCategory: FC<PlaybackEngineCategoryProps> = (props) => (
  <>
    {buildPlaybackEngineEntries(props).map((entry) => (
      <div key={entry.id}>{entry.node}</div>
    ))}
  </>
);
