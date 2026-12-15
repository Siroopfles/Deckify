import { FC, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toaster } from "@decky/api";
import { Focusable } from "@decky/ui";
import {
  FaCheckCircle,
  FaCheckSquare,
  FaExclamationTriangle,
  FaRegSquare,
} from "react-icons/fa";
import { rpcClient } from "../../core/rpcClient";
import { useTranslation } from "../../i18n";
import { InteractiveRow } from "../../shared/components/InteractiveRow";

export interface CleanerDuplicateItem {
  id?: string | null;
  uri: string;
  name: string;
  artist: string;
  duration_ms: number;
  position: number;
  keep_position?: number;
  match_type: "exact" | "fuzzy";
  selected: boolean;
}

export interface CleanerDeadItem {
  id?: string | null;
  uri: string;
  name: string;
  artist: string;
  duration_ms: number;
  position: number;
  reason: "unplayable" | "region_locked" | "missing" | "local" | string;
  is_local?: boolean;
  is_playable?: boolean;
  selected: boolean;
}

export interface PlaylistCleanerModalProps {
  playlistId: string;
  playlistName: string;
  onClose: () => void;
  onCleaned?: () => void;
  returnFocusTarget?: HTMLElement | null;
}

type CleanerTab = "duplicates" | "dead";
type KeepPolicy = "oldest" | "newest";

function itemKey(item: { uri: string; position: number }): string {
  return `${item.position}:${item.uri || "missing"}`;
}

export function parseValidPosition(raw: unknown): number | null {
  return typeof raw === "number" && Number.isInteger(raw) && raw >= 0 ? raw : null;
}

export function normalizeDuplicates(raw: unknown): CleanerDuplicateItem[] {
  if (!Array.isArray(raw)) return [];
  const out: CleanerDuplicateItem[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== "object") continue;
    const rec = entry as Record<string, unknown>;
    const position = parseValidPosition(rec.position);
    if (position === null) continue;
    out.push({
      id: (rec.id as string | null) ?? null,
      uri: String(rec.uri || ""),
      name: String(rec.name || "Unknown Track"),
      artist: String(rec.artist || ""),
      duration_ms: Number(rec.duration_ms || 0),
      position,
      keep_position:
        rec.keep_position != null ? parseValidPosition(rec.keep_position) ?? undefined : undefined,
      match_type: rec.match_type === "fuzzy" ? "fuzzy" : "exact",
      selected: rec.selected !== false,
    });
  }
  return out;
}

export function normalizeDeadTracks(raw: unknown): CleanerDeadItem[] {
  if (!Array.isArray(raw)) return [];
  const out: CleanerDeadItem[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== "object") continue;
    const rec = entry as Record<string, unknown>;
    const position = parseValidPosition(rec.position);
    if (position === null) continue;
    out.push({
      id: (rec.id as string | null) ?? null,
      uri: String(rec.uri || ""),
      name: String(rec.name || "Unavailable track"),
      artist: String(rec.artist || ""),
      duration_ms: Number(rec.duration_ms || 0),
      position,
      reason: String(rec.reason || "unplayable"),
      is_local: Boolean(rec.is_local),
      is_playable: Boolean(rec.is_playable),
      // D-03: Dead/unplayable tracks ALWAYS start unchecked by default.
      selected: false,
    });
  }
  return out;
}

export function collectSelectedCleanerItems(
  duplicates: CleanerDuplicateItem[],
  deadTracks: CleanerDeadItem[],
  selectedDupKeys: Set<string>,
  selectedDeadKeys: Set<string>,
): Array<{ uri: string; position: number }> {
  const seen = new Set<string>();
  const out: Array<{ uri: string; position: number }> = [];
  const pushUnique = (uri: string, position: number) => {
    const validPos = parseValidPosition(position);
    if (!uri || validPos === null) return;
    const key = `${validPos}:${uri}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ uri, position: validPos });
  };
  for (const dup of duplicates) {
    if (selectedDupKeys.has(itemKey(dup))) {
      pushUnique(dup.uri, dup.position);
    }
  }
  for (const dead of deadTracks) {
    if (selectedDeadKeys.has(itemKey(dead)) && !dead.is_local) {
      pushUnique(dead.uri, dead.position);
    }
  }
  return out;
}

function getDeadReasonLabel(reason: string, t: ReturnType<typeof useTranslation>["t"]): string {
  if (reason === "region_locked") return t("playlistCleaner.reasonRegionLocked");
  if (reason === "missing") return t("playlistCleaner.reasonMissing");
  return t("playlistCleaner.reasonUnplayable");
}

function useCleanerFocusRestore(
  containerRef: React.RefObject<HTMLDivElement | null>,
  onClose: () => void,
  returnFocusTarget?: HTMLElement | null,
): void {
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const latestOnCloseRef = useRef(onClose);
  latestOnCloseRef.current = onClose;

  useEffect(() => {
    previousFocusRef.current =
      returnFocusTarget ??
      (typeof document !== "undefined" ? (document.activeElement as HTMLElement | null) : null);
    const el = containerRef.current;
    const handleCancel = (e: Event) => {
      e.preventDefault();
      e.stopPropagation();
      (e as unknown as { stopImmediatePropagation?: () => void }).stopImmediatePropagation?.();
      latestOnCloseRef.current();
    };
    el?.addEventListener?.("vgp_oncancel", handleCancel);
    const rafId =
      typeof requestAnimationFrame === "function"
        ? requestAnimationFrame(() => {
            const keepBtn = containerRef.current?.querySelector(
              '[data-testid="cleaner-cancel-btn"]',
            ) as HTMLElement | null;
            keepBtn?.focus?.();
          })
        : 0;
    return () => {
      el?.removeEventListener?.("vgp_oncancel", handleCancel);
      if (rafId && typeof cancelAnimationFrame === "function") {
        cancelAnimationFrame(rafId);
      }
      const target = previousFocusRef.current;
      previousFocusRef.current = null;
      target?.focus?.();
    };
  }, [containerRef, returnFocusTarget]);
}

export const PlaylistCleanerModal: FC<PlaylistCleanerModalProps> = ({
  playlistId,
  playlistName,
  onClose,
  onCleaned,
  returnFocusTarget,
}) => {
  const { t } = useTranslation();
  const modalRef = useRef<HTMLDivElement | null>(null);
  useCleanerFocusRestore(modalRef, onClose, returnFocusTarget);

  const [activeTab, setActiveTab] = useState<CleanerTab>("duplicates");
  const [fuzzy, setFuzzy] = useState(false);
  const [keepPolicy, setKeepPolicy] = useState<KeepPolicy>("oldest");
  const [snapshotId, setSnapshotId] = useState("");
  const [duplicates, setDuplicates] = useState<CleanerDuplicateItem[]>([]);
  const [deadTracks, setDeadTracks] = useState<CleanerDeadItem[]>([]);
  const [selectedDupKeys, setSelectedDupKeys] = useState<Set<string>>(new Set());
  const [selectedDeadKeys, setSelectedDeadKeys] = useState<Set<string>>(new Set());
  const [isScanning, setIsScanning] = useState(true);
  const [isMutating, setIsMutating] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const scanSeqRef = useRef(0);

  const runScan = useCallback(
    async (nextFuzzy: boolean, nextKeepPolicy: KeepPolicy) => {
      const seq = ++scanSeqRef.current;
      setIsScanning(true);
      setErrorMsg(null);
      try {
        const res = await rpcClient.scanPlaylistIssues(playlistId, nextFuzzy, nextKeepPolicy);
        if (seq !== scanSeqRef.current) return;
        if (!res?.ok) {
          setErrorMsg(String(res?.error || t("playlistCleaner.errorFailed")));
          setDuplicates([]);
          setDeadTracks([]);
          return;
        }
        const nextDups = normalizeDuplicates(res.duplicates);
        const nextDead = normalizeDeadTracks(res.dead_tracks);
        setSnapshotId(String(res.snapshot_id || ""));
        setDuplicates(nextDups);
        setDeadTracks(nextDead);
        setSelectedDupKeys(new Set(nextDups.map(itemKey)));
        // D-03: Dead tracks always start unchecked by default.
        setSelectedDeadKeys(new Set());
      } catch {
        if (seq !== scanSeqRef.current) return;
        setErrorMsg(t("playlistCleaner.errorFailed"));
      } finally {
        if (seq === scanSeqRef.current) setIsScanning(false);
      }
    },
    [playlistId, t],
  );

  useEffect(() => {
    void runScan(fuzzy, keepPolicy);
  }, [fuzzy, keepPolicy, runScan]);

  const selectedItems = useMemo(
    () => collectSelectedCleanerItems(duplicates, deadTracks, selectedDupKeys, selectedDeadKeys),
    [duplicates, deadTracks, selectedDupKeys, selectedDeadKeys],
  );

  const selectedCount = selectedItems.length;
  const totalIssues = duplicates.length + deadTracks.length;

  const toggleDupSelection = (key: string) => {
    setSelectedDupKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const toggleDeadSelection = (key: string) => {
    setSelectedDeadKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const handleConfirmClean = async () => {
    if (selectedCount === 0 || isMutating || isScanning) return;
    setIsMutating(true);
    setErrorMsg(null);
    try {
      const res = await rpcClient.cleanPlaylistTracks(playlistId, selectedItems, snapshotId);
      if (!res?.ok) {
        setErrorMsg(t("playlistCleaner.errorFailed"));
        setIsMutating(false);
        return;
      }
      const removedCount = Number(res.removed_count ?? selectedCount);
      const undoId = String(res.undo_id || "");
      onCleaned?.();
      onClose();

      const successBody = t("playlistCleaner.successToast", {
        count: removedCount,
        name: playlistName,
      });

      const triggerUndo = async () => {
        if (!undoId) {
          toaster.toast({ title: "Deckify", body: t("playlistCleaner.undoFailedToast"), duration: 4000 });
          return;
        }
        try {
          const undoRes = await rpcClient.undoPlaylistClean(undoId);
          if (undoRes?.ok) {
            onCleaned?.();
            toaster.toast({
              title: "Deckify",
              body: t("playlistCleaner.undoSuccessToast", {
                count: Number(undoRes.restored_count ?? removedCount),
                name: playlistName,
              }),
              duration: 4000,
            });
          } else {
            toaster.toast({ title: "Deckify", body: t("playlistCleaner.undoFailedToast"), duration: 5000 });
          }
        } catch {
          toaster.toast({ title: "Deckify", body: t("playlistCleaner.undoFailedToast"), duration: 5000 });
        }
      };

      toaster.toast({
        title: "Deckify",
        body: successBody,
        duration: 8000,
        ...(undoId ? { onClick: () => void triggerUndo() } : {}),
      } as unknown as Parameters<typeof toaster.toast>[0]);
    } catch {
      setErrorMsg(t("playlistCleaner.errorFailed"));
      setIsMutating(false);
    }
  };

  return (
    <div
      ref={modalRef}
      data-testid="playlist-cleaner-modal"
      style={{
        position: "fixed",
        inset: 0,
        background: "rgba(0,0,0,0.72)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        zIndex: 250,
      }}
    >
      <Focusable
        flow-children="column"
        onCancelButton={onClose}
        style={{
          width: 520,
          maxWidth: "92vw",
          maxHeight: "82vh",
          padding: 24,
          borderRadius: 14,
          background: "#1c1c1c",
          border: "1px solid rgba(255,255,255,0.15)",
          display: "flex",
          flexDirection: "column",
          gap: 16,
        }}
      >
        {/* Header */}
        <div style={{ minWidth: 0 }}>
          <h3 style={{ margin: 0, fontSize: 16, fontWeight: 600, lineHeight: 1.2 }}>
            {t("playlistCleaner.title")}
          </h3>
          <div
            style={{
              marginTop: 4,
              fontSize: 12,
              color: "var(--deckify-text-muted, #B8BCBF)",
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
            }}
          >
            {playlistName}
          </div>
        </div>

        {/* Section Tabs */}
        <Focusable
          flow-children="horizontal"
          style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}
        >
          <InteractiveRow
            data-testid="cleaner-tab-duplicates"
            onClick={() => {
              if (!isMutating) setActiveTab("duplicates");
            }}
            style={{
              width: "auto",
              minWidth: "auto",
              minHeight: 36,
              padding: "8px 16px",
              borderRadius: 8,
              fontSize: 12,
              fontWeight: 600,
              fontVariantNumeric: "tabular-nums",
              opacity: isMutating ? 0.6 : 1,
              border:
                activeTab === "duplicates"
                  ? "1px solid var(--deckify-accent, #1DB954)"
                  : "1px solid rgba(255,255,255,0.1)",
              background:
                activeTab === "duplicates"
                  ? "rgba(var(--deckify-accent-rgb, 29, 185, 84), 0.16)"
                  : "rgba(255,255,255,0.06)",
              color:
                activeTab === "duplicates"
                  ? "var(--deckify-accent, #1DB954)"
                  : "var(--deckify-text, #FFFFFF)",
            }}
          >
            {t("playlistCleaner.tabDuplicates", { count: duplicates.length })}
          </InteractiveRow>

          <InteractiveRow
            data-testid="cleaner-tab-dead"
            onClick={() => {
              if (!isMutating) setActiveTab("dead");
            }}
            style={{
              width: "auto",
              minWidth: "auto",
              minHeight: 36,
              padding: "8px 16px",
              borderRadius: 8,
              fontSize: 12,
              fontWeight: 600,
              fontVariantNumeric: "tabular-nums",
              opacity: isMutating ? 0.6 : 1,
              border:
                activeTab === "dead"
                  ? "1px solid var(--deckify-accent, #1DB954)"
                  : "1px solid rgba(255,255,255,0.1)",
              background:
                activeTab === "dead"
                  ? "rgba(var(--deckify-accent-rgb, 29, 185, 84), 0.16)"
                  : "rgba(255,255,255,0.06)",
              color:
                activeTab === "dead"
                  ? "var(--deckify-accent, #1DB954)"
                  : "var(--deckify-text, #FFFFFF)",
            }}
          >
            {t("playlistCleaner.tabDead", { count: deadTracks.length })}
          </InteractiveRow>
        </Focusable>

        {/* Duplicates toggles */}
        {activeTab === "duplicates" && (
          <Focusable
            flow-children="horizontal"
            style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}
          >
            <InteractiveRow
              data-testid="cleaner-fuzzy-toggle"
              onClick={() => {
                if (!isScanning && !isMutating) setFuzzy((v) => !v);
              }}
              style={{
                width: "auto",
                minWidth: "auto",
                minHeight: 36,
                padding: "8px 12px",
                borderRadius: 8,
                gap: 6,
                fontSize: 12,
                fontWeight: 600,
                opacity: isScanning || isMutating ? 0.6 : 1,
                border: fuzzy
                  ? "1px solid var(--deckify-accent, #1DB954)"
                  : "1px solid rgba(255,255,255,0.12)",
                background: fuzzy
                  ? "rgba(var(--deckify-accent-rgb, 29, 185, 84), 0.14)"
                  : "rgba(255,255,255,0.04)",
                color: fuzzy ? "var(--deckify-accent, #1DB954)" : "var(--deckify-text, #FFFFFF)",
              }}
            >
              {fuzzy ? <FaCheckSquare size={12} /> : <FaRegSquare size={12} />}
              <span>{t("playlistCleaner.fuzzyToggle")}</span>
            </InteractiveRow>

            <InteractiveRow
              data-testid="cleaner-keep-toggle"
              onClick={() => {
                if (!isScanning && !isMutating) setKeepPolicy((p) => (p === "oldest" ? "newest" : "oldest"));
              }}
              style={{
                width: "auto",
                minWidth: "auto",
                minHeight: 36,
                padding: "8px 12px",
                borderRadius: 8,
                fontSize: 12,
                fontWeight: 600,
                opacity: isScanning || isMutating ? 0.6 : 1,
                border: "1px solid rgba(255,255,255,0.12)",
                background: "rgba(255,255,255,0.04)",
              }}
            >
              {keepPolicy === "oldest"
                ? t("playlistCleaner.keepFirst")
                : t("playlistCleaner.keepNewest")}
            </InteractiveRow>
          </Focusable>
        )}

        {/* Dead tracks warning banner */}
        {activeTab === "dead" && deadTracks.length > 0 && (
          <div
            data-testid="cleaner-dead-warning"
            style={{
              display: "flex",
              alignItems: "center",
              gap: 8,
              padding: "8px 12px",
              borderRadius: 8,
              background: "rgba(229, 72, 77, 0.12)",
              border: "1px solid rgba(229, 72, 77, 0.45)",
              color: "var(--deckify-danger, #E5484D)",
              fontSize: 12,
              fontWeight: 600,
            }}
          >
            <FaExclamationTriangle size={12} style={{ flexShrink: 0 }} />
            <span>{t("playlistCleaner.deadWarningBadge")}</span>
          </div>
        )}

        {errorMsg && (
          <div
            data-testid="cleaner-error"
            style={{
              fontSize: 12,
              color: "var(--deckify-danger, #E5484D)",
              fontWeight: 600,
            }}
          >
            {errorMsg}
          </div>
        )}

        {/* Track Preview List */}
        <div
          style={{
            flex: 1,
            minHeight: 160,
            overflowY: "auto",
            display: "flex",
            flexDirection: "column",
            gap: 4,
          }}
        >
          {isScanning ? (
            <div
              data-testid="cleaner-scanning"
              style={{
                padding: 24,
                textAlign: "center",
                fontSize: 14,
                color: "var(--deckify-text-muted, #B8BCBF)",
              }}
            >
              {t("playlistCleaner.scanning")}
            </div>
          ) : totalIssues === 0 ? (
            <div
              data-testid="cleaner-empty-clean"
              style={{
                padding: 24,
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                justifyContent: "center",
                gap: 12,
                textAlign: "center",
                fontSize: 14,
                color: "var(--deckify-text-muted, #B8BCBF)",
              }}
            >
              <FaCheckCircle size={28} color="var(--deckify-accent, #1DB954)" />
              <span>{t("playlistCleaner.emptyClean")}</span>
            </div>
          ) : activeTab === "duplicates" ? (
            duplicates.length === 0 ? (
              <div
                style={{
                  padding: 24,
                  textAlign: "center",
                  fontSize: 14,
                  color: "var(--deckify-text-muted, #B8BCBF)",
                }}
              >
                {t("playlistCleaner.tabDuplicates", { count: 0 })}
              </div>
            ) : (
              duplicates.map((item) => {
                const key = itemKey(item);
                const checked = selectedDupKeys.has(key);
                const badgeLabel =
                  item.match_type === "fuzzy"
                    ? t("playlistCleaner.reasonFuzzy")
                    : t("playlistCleaner.reasonExact");
                return (
                  <InteractiveRow
                    key={key}
                    onClick={() => {
                      if (!isMutating) toggleDupSelection(key);
                    }}
                    style={{
                      minHeight: 44,
                      padding: "8px 12px",
                      borderRadius: 8,
                      gap: 10,
                      justifyContent: "space-between",
                      opacity: isMutating ? 0.6 : 1,
                    }}
                  >
                    <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0, flex: 1 }}>
                      {checked ? (
                        <FaCheckSquare size={14} color="var(--deckify-accent, #1DB954)" style={{ flexShrink: 0 }} />
                      ) : (
                        <FaRegSquare size={14} color="var(--deckify-text-muted, #B8BCBF)" style={{ flexShrink: 0 }} />
                      )}
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div style={{ fontSize: 14, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                          {item.name}
                        </div>
                        <div
                          style={{
                            fontSize: 12,
                            color: "var(--deckify-text-muted, #B8BCBF)",
                            overflow: "hidden",
                            textOverflow: "ellipsis",
                            whiteSpace: "nowrap",
                          }}
                        >
                          {item.artist}
                        </div>
                      </div>
                    </div>
                    <span
                      style={{
                        fontSize: 12,
                        fontWeight: 600,
                        padding: "4px 8px",
                        borderRadius: 6,
                        background: "rgba(255,255,255,0.08)",
                        color: "var(--deckify-text-muted, #B8BCBF)",
                        fontVariantNumeric: "tabular-nums",
                        flexShrink: 0,
                      }}
                    >
                      {badgeLabel}
                    </span>
                  </InteractiveRow>
                );
              })
            )
          ) : deadTracks.length === 0 ? (
            <div
              style={{
                padding: 24,
                textAlign: "center",
                fontSize: 14,
                color: "var(--deckify-text-muted, #B8BCBF)",
              }}
            >
              {t("playlistCleaner.tabDead", { count: 0 })}
            </div>
          ) : (
            deadTracks.map((item) => {
              const key = itemKey(item);
              const checked = selectedDeadKeys.has(key);
              const canRemove = Boolean(item.uri && !item.is_local);
              return (
                <InteractiveRow
                  key={key}
                  onClick={() => {
                    if (!isMutating && canRemove) toggleDeadSelection(key);
                  }}
                  style={{
                    minHeight: 44,
                    padding: "8px 12px",
                    borderRadius: 8,
                    gap: 10,
                    justifyContent: "space-between",
                    opacity: canRemove && !isMutating ? 1 : 0.6,
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0, flex: 1 }}>
                    {checked ? (
                      <FaCheckSquare size={14} color="var(--deckify-danger, #E5484D)" style={{ flexShrink: 0 }} />
                    ) : (
                      <FaRegSquare size={14} color="var(--deckify-text-muted, #B8BCBF)" style={{ flexShrink: 0 }} />
                    )}
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div style={{ fontSize: 14, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                        {item.name}
                      </div>
                      <div
                        style={{
                          fontSize: 12,
                          color: "var(--deckify-text-muted, #B8BCBF)",
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                          whiteSpace: "nowrap",
                        }}
                      >
                        {item.artist}
                      </div>
                    </div>
                  </div>
                  <span
                    style={{
                      fontSize: 12,
                      fontWeight: 600,
                      padding: "4px 8px",
                      borderRadius: 6,
                      background: "rgba(229, 72, 77, 0.16)",
                      border: "1px solid rgba(229, 72, 77, 0.45)",
                      color: "var(--deckify-danger, #E5484D)",
                      fontVariantNumeric: "tabular-nums",
                      flexShrink: 0,
                    }}
                  >
                    {getDeadReasonLabel(item.reason, t)}
                  </span>
                </InteractiveRow>
              );
            })
          )}
        </div>

        {/* Footer */}
        <Focusable
          flow-children="horizontal"
          style={{
            display: "flex",
            gap: 8,
            justifyContent: "flex-end",
            alignItems: "center",
            flexWrap: "wrap",
          }}
        >
          <span
            data-testid="cleaner-selected-summary"
            style={{
              marginRight: "auto",
              fontSize: 12,
              color: "var(--deckify-text-muted, #B8BCBF)",
              fontVariantNumeric: "tabular-nums",
            }}
          >
            {t("playlistCleaner.selectedSummary", { count: selectedCount })}
          </span>

          {/* Keep Playlist MUST be first for safe default focus on destructive modal */}
          <InteractiveRow
            data-testid="cleaner-cancel-btn"
            tabIndex={0}
            onClick={onClose}
            style={{
              width: "auto",
              minWidth: "auto",
              minHeight: 44,
              padding: "8px 16px",
              borderRadius: 8,
              fontSize: 14,
              fontWeight: 600,
              background: "rgba(255,255,255,0.08)",
            }}
          >
            {t("playlistCleaner.cancelBtn")}
          </InteractiveRow>

          <InteractiveRow
            data-testid="cleaner-confirm-btn"
            onClick={() => void handleConfirmClean()}
            style={{
              width: "auto",
              minWidth: "auto",
              minHeight: 44,
              padding: "8px 16px",
              borderRadius: 8,
              fontSize: 14,
              fontWeight: 600,
              fontVariantNumeric: "tabular-nums",
              background:
                selectedCount === 0 || isMutating || isScanning
                  ? "rgba(229, 72, 77, 0.25)"
                  : "var(--deckify-danger, #E5484D)",
              color: "#fff",
              opacity: selectedCount === 0 || isMutating || isScanning ? 0.55 : 1,
              pointerEvents: selectedCount === 0 || isMutating || isScanning ? "none" : "auto",
            }}
          >
            {t("playlistCleaner.confirmBtn", { count: selectedCount })}
          </InteractiveRow>
        </Focusable>
      </Focusable>
    </div>
  );
};
