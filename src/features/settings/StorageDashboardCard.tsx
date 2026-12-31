import { FC, useCallback, useEffect, useRef, useState } from "react";
import { Focusable } from "@decky/ui";
import { rpcClient } from "../../core/rpcClient";
import { useTranslation } from "../../i18n";
import { DeckifyPillButton } from "../../shared/components/InteractiveRow";
import { useVgpOnCancel } from "../../shared/hooks/useVgpOnCancel";
import { COMPACT_BTN_STYLE, useEscapeAndRestoreFocus } from "./settingsCards";

type StorageUsage = Awaited<ReturnType<typeof rpcClient.getStorageUsage>> & {
  profiles_breakdown?: Array<{ profile_id?: string; label: string; bytes: number }>;
  voice_models?: {
    bytes?: number;
    files?: number;
    path?: string;
    models?: Array<{ id?: string; model_id?: string; name?: string; bytes?: number }>;
  };
};
type ConfirmTarget = "all" | "spotify" | "voice_models" | null;

const ALLOWED_VOICE_MODEL_IDS = new Set<"tiny" | "base" | "small">(["tiny", "base", "small"]);

export function normalizeVoiceModelId(rawId: string): "tiny" | "base" | "small" | null {
  const cleaned = rawId.trim().toLowerCase().replace(/^ggml-/, "").replace(/\.bin$/, "");
  return ALLOWED_VOICE_MODEL_IDS.has(cleaned as "tiny" | "base" | "small")
    ? (cleaned as "tiny" | "base" | "small")
    : null;
}

export const CARD_STYLE = {
  marginBottom: 20,
  padding: 14,
  borderRadius: 10,
  background: "var(--deckify-surface, rgba(255,255,255,0.04))",
} as const;

const DANGER_BTN_STYLE = {
  ...COMPACT_BTN_STYLE,
  borderRadius: 4,
  background: "rgba(255, 85, 85, 0.2)",
  color: "#FF5555",
  border: "1px solid rgba(255, 85, 85, 0.5)",
} as const;

export function formatStorageBytes(bytes: number | undefined | null): string {
  const value = Number.isFinite(bytes) ? Math.max(0, Number(bytes)) : 0;
  if (value >= 1024 ** 3) return `${(value / 1024 ** 3).toFixed(2)} GB`;
  if (value >= 1024 ** 2) return `${(value / 1024 ** 2).toFixed(1)} MB`;
  if (value >= 1024) return `${(value / 1024).toFixed(0)} KB`;
  return `${Math.round(value)} B`;
}

interface StorageRow {
  id: "image" | "lyrics" | "spotify" | "offline" | "voice_models";
  label: string;
  bytes: number;
  detail: string;
  color: string;
}

export const StorageClearConfirmModal: FC<{
  title: string;
  body: string;
  confirmLabel: string;
  cancelLabel: string;
  isBusy: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}> = ({ title, body, confirmLabel, cancelLabel, isBusy, onCancel, onConfirm }) => {
  const modalRef = useRef<HTMLDivElement | null>(null);
  useEscapeAndRestoreFocus(modalRef, onCancel);
  useVgpOnCancel(modalRef, onCancel);
  return (
    <div
      ref={modalRef}
      data-testid="storage-clear-confirm-modal"
      style={{
        position: "fixed", inset: 0, background: "rgba(0,0,0,0.85)",
        display: "flex", alignItems: "center", justifyContent: "center", zIndex: 200,
      }}
    >
      <Focusable
        flow-children="column"
        onCancelButton={() => onCancel()}
        style={{
          background: "#1C1C1C", border: "1px solid rgba(255,255,255,0.15)", borderRadius: 14,
          padding: 24, width: 420, maxWidth: "90%", display: "flex", flexDirection: "column", gap: 14,
        }}
      >
        <h3 style={{ margin: 0, fontSize: 16, fontWeight: 700, color: "#FF5555" }}>{title}</h3>
        <p style={{ margin: 0, fontSize: 14, lineHeight: 1.5, opacity: 0.9 }}>{body}</p>
        <Focusable flow-children="horizontal" style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
          {/* Cancel first so it receives default focus (D-16, FE-FEAT-19). */}
          <DeckifyPillButton
            data-testid="storage-clear-cancel-btn"
            data-default-focus="true"
            disabled={isBusy}
            onClick={() => onCancel()}
            style={{ ...COMPACT_BTN_STYLE, borderRadius: 4 }}
          >
            {cancelLabel}
          </DeckifyPillButton>
          <DeckifyPillButton
            data-testid="storage-clear-confirm-btn"
            disabled={isBusy}
            onClick={() => onConfirm()}
            style={DANGER_BTN_STYLE}
          >
            {confirmLabel}
          </DeckifyPillButton>
        </Focusable>
      </Focusable>
    </div>
  );
};

function formatStorageRow(input: {
  id: StorageRow["id"];
  label: string;
  bucket?: { bytes?: number; files?: number; count?: number };
  color: string;
  t: ReturnType<typeof useTranslation>["t"];
}): StorageRow {
  const count = input.bucket?.files ?? input.bucket?.count ?? 0;
  return {
    id: input.id,
    label: input.label,
    bytes: input.bucket?.bytes ?? 0,
    detail: input.t("storageDashboard.filesCount", { count }),
    color: input.color,
  };
}

function buildStorageRows(usage: StorageUsage | null, t: ReturnType<typeof useTranslation>["t"]): StorageRow[] {
  return [
    formatStorageRow({ id: "image", label: t("storageDashboard.imageCache"), bucket: usage?.image_cache, color: "var(--deckify-accent, #1DB954)", t }),
    formatStorageRow({ id: "lyrics", label: t("storageDashboard.lyricsCache"), bucket: usage?.lyrics_cache, color: "#1A9FFF", t }),
    formatStorageRow({ id: "spotify", label: t("storageDashboard.spotifyCache"), bucket: usage?.spotify_cache, color: "#F5A623", t }),
    formatStorageRow({ id: "offline", label: t("storageDashboard.offlineSummary"), bucket: usage?.offline_summary, color: "#B07CFF", t }),
    formatStorageRow({ id: "voice_models", label: t("voiceSearch.storageLabel"), bucket: usage?.voice_models, color: "#2DD4BF", t }),
  ];
}

function getVoiceModelId(model: { id?: string; model_id?: string; name?: string }): string {
  return normalizeVoiceModelId(model.id || model.model_id || model.name || "") || "";
}

async function deleteAllVoiceModels(usage: StorageUsage | null) {
  let freed = 0;
  let ok = true;
  const models = usage?.voice_models?.models ?? [];
  for (const model of models) {
    const normalized = getVoiceModelId(model);
    if (!normalized) continue;
    const res = await rpcClient.deleteVoiceModel(normalized);
    if (res?.ok === false) ok = false;
    else if (typeof res?.freed_bytes === "number") freed += res.freed_bytes;
  }
  return { ok, freed_bytes: freed || usage?.voice_models?.bytes || 0 };
}

function renderStorageRowAction({
  rowId,
  isBusy,
  voiceModelsCount,
  runClear,
  setConfirmTarget,
  t,
}: {
  rowId: StorageRow["id"];
  isBusy: boolean;
  voiceModelsCount: number;
  runClear: (action: () => Promise<{ ok?: boolean; freed_bytes?: number }>) => Promise<void>;
  setConfirmTarget: (target: ConfirmTarget) => void;
  t: ReturnType<typeof useTranslation>["t"];
}) {
  if (rowId === "image") {
    return (
      <DeckifyPillButton data-testid="storage-clear-image-btn" disabled={isBusy} onClick={() => void runClear(() => rpcClient.clearImageCache())} style={COMPACT_BTN_STYLE}>
        {t("storageDashboard.clear")}
      </DeckifyPillButton>
    );
  }
  if (rowId === "lyrics") {
    return (
      <DeckifyPillButton data-testid="storage-clear-lyrics-btn" disabled={isBusy} onClick={() => void runClear(() => rpcClient.clearLyricsCache() as Promise<{ ok?: boolean; freed_bytes?: number }>)} style={COMPACT_BTN_STYLE}>
        {t("storageDashboard.clear")}
      </DeckifyPillButton>
    );
  }
  if (rowId === "spotify") {
    return (
      <DeckifyPillButton data-testid="storage-clear-spotify-btn" disabled={isBusy} onClick={() => setConfirmTarget("spotify")} style={COMPACT_BTN_STYLE}>
        {t("storageDashboard.clear")}
      </DeckifyPillButton>
    );
  }
  if (rowId === "voice_models") {
    return (
      <Focusable flow-children="horizontal" style={{ display: "flex", gap: 6 }}>
        <DeckifyPillButton data-testid="storage-clear-voice-models-btn" disabled={isBusy || voiceModelsCount === 0} onClick={() => setConfirmTarget("voice_models")} style={COMPACT_BTN_STYLE}>
          {t("voiceSearch.modelDelete")}
        </DeckifyPillButton>
      </Focusable>
    );
  }
  return null;
}

function renderProfileBreakdown(
  breakdown: NonNullable<StorageUsage["profiles_breakdown"]>,
  t: ReturnType<typeof useTranslation>["t"],
) {
  return (
    <div data-testid="storage-profile-breakdown" style={{ marginTop: 12, paddingTop: 10, borderTop: "1px solid rgba(255,255,255,0.08)", display: "flex", flexDirection: "column", gap: 4 }}>
      <span style={{ fontSize: 12, fontWeight: 600, color: "var(--deckify-text-muted, #B8BCBF)" }}>{t("storageDashboard.byAccountTitle")}</span>
      {breakdown.map((entry, idx) => (
        <div key={entry.profile_id || `${entry.label}-${idx}`} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, fontSize: 12 }}>
          <span style={{ color: "var(--deckify-text, #FFFFFF)", minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{entry.label}</span>
          <span style={{ color: "var(--deckify-text-muted, #B8BCBF)", fontVariantNumeric: "tabular-nums", flexShrink: 0 }}>{formatStorageBytes(entry.bytes)}</span>
        </div>
      ))}
    </div>
  );
}

function getConfirmModalCopy(
  target: Exclude<ConfirmTarget, null>,
  usage: StorageUsage | null,
  t: ReturnType<typeof useTranslation>["t"],
) {
  if (target === "all") {
    return { title: t("storageDashboard.confirmClearAllTitle"), body: t("storageDashboard.confirmClearAllBody"), confirmLabel: t("storageDashboard.clearAll") };
  }
  if (target === "voice_models") {
    return { title: t("voiceSearch.modelDelete"), body: `${t("voiceSearch.storageLabel")}: ${formatStorageBytes(usage?.voice_models?.bytes)}`, confirmLabel: t("voiceSearch.modelDelete") };
  }
  return { title: t("storageDashboard.confirmClearSpotifyTitle"), body: t("storageDashboard.confirmClearSpotifyBody"), confirmLabel: t("storageDashboard.clear") };
}

function useStorageClearRunner(
  showToast: (msg: string) => void,
  t: ReturnType<typeof useTranslation>["t"],
  loadUsage: () => Promise<void>,
  setConfirmTarget: (target: ConfirmTarget) => void,
) {
  const [isBusy, setIsBusy] = useState(false);
  const runClear = useCallback(
    async (action: () => Promise<{ ok?: boolean; freed_bytes?: number }>) => {
      setIsBusy(true);
      try {
        const res = await action();
        showToast(res && res.ok === false ? t("storageDashboard.clearFailedToast") : t("storageDashboard.clearedToast", { size: formatStorageBytes(res?.freed_bytes) }));
      } catch {
        showToast(t("storageDashboard.clearFailedToast"));
      } finally {
        setIsBusy(false);
        setConfirmTarget(null);
        void loadUsage();
      }
    },
    [loadUsage, setConfirmTarget, showToast, t],
  );
  return { isBusy, runClear };
}

export const StorageDashboardCard: FC<{ showToast: (msg: string) => void }> = ({ showToast }) => {
  const { t } = useTranslation();
  const [usage, setUsage] = useState<StorageUsage | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [confirmTarget, setConfirmTarget] = useState<ConfirmTarget>(null);

  const loadUsage = useCallback(async () => {
    setIsLoading(true);
    try {
      const res = await rpcClient.getStorageUsage();
      if (res?.ok !== false) setUsage(res ?? null);
    } catch (err) {
      console.debug("[StorageDashboardCard] Failed to load storage usage:", err);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadUsage();
  }, [loadUsage]);

  const { isBusy, runClear } = useStorageClearRunner(showToast, t, loadUsage, setConfirmTarget);

  const handleConfirm = useCallback(() => {
    if (confirmTarget === "all") void runClear(() => rpcClient.clearAllCache());
    else if (confirmTarget === "spotify") void runClear(() => rpcClient.clearSpotifyCache());
    /* v8 ignore start -- modal is only mounted for the three valid confirm targets */
    else if (confirmTarget === "voice_models") void runClear(() => deleteAllVoiceModels(usage));
    /* v8 ignore stop -- end modal is only mounted for the three valid confirm targets */
  }, [confirmTarget, runClear, usage]);

  const rows = buildStorageRows(usage, t);
  const usedBytes = rows.reduce((sum, row) => sum + row.bytes, 0);
  const totalBytes = usage?.disk?.total_bytes ?? 0;
  const barDenominator = totalBytes > 0 ? totalBytes : Math.max(usedBytes, 1);
  const modalCopy = confirmTarget ? getConfirmModalCopy(confirmTarget, usage, t) : null;

  return (
    <div data-testid="storage-dashboard-card" style={CARD_STYLE}>
      <h3 style={{ fontSize: 14, fontWeight: 700, color: "var(--deckify-accent, #1DB954)", marginBottom: 6 }}>{t("storageDashboard.title")}</h3>
      {isLoading && !usage ? <p style={{ fontSize: 12, color: "var(--deckify-text-muted, #B8BCBF)", marginBottom: 10 }}>{t("storageDashboard.loading")}</p> : null}
      <div data-testid="storage-usage-bar" style={{ display: "flex", height: 10, borderRadius: 5, overflow: "hidden", marginBottom: 8, background: "rgba(255,255,255,0.08)" }}>
        {rows.map((row) => <div key={row.id} data-testid={`storage-bar-segment-${row.id}`} style={{ width: `${Math.min(100, (row.bytes / barDenominator) * 100)}%`, background: row.color }} />)}
      </div>
      <p style={{ fontSize: 12, color: "var(--deckify-text-muted, #B8BCBF)", marginBottom: 10 }}>
        {totalBytes > 0 ? t("storageDashboard.usedOfTotal", { size: formatStorageBytes(usedBytes), total: formatStorageBytes(totalBytes) }) : formatStorageBytes(usedBytes)}
        {usage?.disk ? ` · ${t("storageDashboard.freeDisk", { size: formatStorageBytes(usage.disk.free_bytes) })}` : ""}
      </p>
      {rows.map((row) => (
        <div key={row.id} data-testid={`storage-row-${row.id}`} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, padding: "6px 0" }}>
          <div style={{ display: "flex", flexDirection: "column", minWidth: 0 }}>
            <span style={{ fontSize: 13, fontWeight: 600 }}>
              <span style={{ display: "inline-block", width: 8, height: 8, borderRadius: 4, marginRight: 8, background: row.color }} />
              {row.label}
            </span>
            <span style={{ fontSize: 11, color: "var(--deckify-text-muted, #B8BCBF)" }}>{`${formatStorageBytes(row.bytes)} · ${row.detail}`}</span>
            {row.id === "offline" ? <span style={{ fontSize: 11, color: "var(--deckify-text-muted, #B8BCBF)" }}>{t("storageDashboard.offlineManageHint")}</span> : null}
          </div>
          {renderStorageRowAction({ rowId: row.id, isBusy, voiceModelsCount: usage?.voice_models?.files ?? 0, runClear, setConfirmTarget, t })}
        </div>
      ))}
      <Focusable flow-children="horizontal" style={{ display: "flex", gap: 8, marginTop: 10 }}>
        <DeckifyPillButton data-testid="storage-refresh-btn" disabled={isLoading} onClick={() => void loadUsage()} style={COMPACT_BTN_STYLE}>{t("storageDashboard.refresh")}</DeckifyPillButton>
        <DeckifyPillButton data-testid="storage-clear-all-btn" disabled={isBusy} onClick={() => setConfirmTarget("all")} style={DANGER_BTN_STYLE}>{t("storageDashboard.clearAll")}</DeckifyPillButton>
      </Focusable>
      {usage?.profiles_breakdown && usage.profiles_breakdown.length >= 2 ? renderProfileBreakdown(usage.profiles_breakdown, t) : null}
      {modalCopy ? (
        <StorageClearConfirmModal
          title={modalCopy.title}
          body={modalCopy.body}
          confirmLabel={modalCopy.confirmLabel}
          cancelLabel={t("common.cancel")}
          isBusy={isBusy}
          onCancel={() => setConfirmTarget(null)}
          onConfirm={handleConfirm}
        />
      ) : null}
    </div>
  );
};
