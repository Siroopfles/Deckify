import { FC, useCallback, useEffect, useRef, useState } from "react";
import { Focusable } from "@decky/ui";
import { toaster } from "@decky/api";
import { FaExclamationTriangle, FaFolder, FaMusic, FaPlay, FaPlus, FaRedo, FaSync, FaTrash } from "react-icons/fa";
import { rpcClient } from "../../core/rpcClient";
import { useTranslation } from "../../i18n";
import { DeckifyImage } from "../../shared/components/DeckifyImage";
import { DeckifyPillButton } from "../../shared/components/InteractiveRow";
import { COMPACT_BTN_STYLE, useEscapeAndRestoreFocus } from "../settings/settingsCards";

import { DANGER_BTN_STYLE, LocalFolderRecord, LocalTrackRecord, SURFACE_CARD_STYLE, getCoverSrc, getFolderDisplayName, getParentFolder, getTrackDisplayTitle } from "./LocalMusicTab";

export function normalizeFolders(raw: unknown): LocalFolderRecord[] {
  if (!Array.isArray(raw)) return [];
  const out: LocalFolderRecord[] = [];
  for (const entry of raw) {
    if (typeof entry === "string") {
      out.push({ path: entry, is_default: false, exists: true });
    } else if (entry && typeof entry === "object") {
      const obj = entry as Record<string, unknown>;
      const path = String(obj.path ?? "").trim();
      if (path) {
        out.push({
          path,
          is_default: Boolean(obj.is_default),
          exists: obj.exists !== false,
        });
      }
    }
  }
  return out;
}

export function emitToast(message: string, showToast?: (msg: string) => void): void {
  if (showToast) {
    showToast(message);
    return;
  }
  try {
    toaster.toast({ title: "Deckify", body: message, duration: 3000 });
  } catch {
    // ignore toast errors in headless test environments
  }
}

interface ConfirmRemoveFolderModalProps {
  folderPath: string;
  isBusy: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}

const ConfirmRemoveFolderModal: FC<ConfirmRemoveFolderModalProps> = ({
  folderPath,
  isBusy,
  onCancel,
  onConfirm,
}) => {
  const { t } = useTranslation();
  const modalRef = useRef<HTMLDivElement | null>(null);
  useEscapeAndRestoreFocus(modalRef, onCancel);

  return (
    <div
      ref={modalRef}
      data-testid="local-folder-remove-modal"
      style={{
        position: "fixed",
        inset: 0,
        background: "rgba(0,0,0,0.85)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        zIndex: 220,
      }}
    >
      <Focusable
        flow-children="column"
        onCancelButton={onCancel}
        {...({ vgp_oncancel: onCancel } as Record<string, unknown>)}
        style={{
          background: "#1C1C1C",
          border: "1px solid rgba(255,255,255,0.15)",
          borderRadius: 14,
          padding: 24,
          width: 420,
          maxWidth: "90%",
          display: "flex",
          flexDirection: "column",
          gap: 14,
        }}
      >
        <h3
          style={{
            margin: 0,
            fontSize: 16,
            fontWeight: 600,
            color: "var(--deckify-danger, #E5484D)",
          }}
        >
          {t("localMusic.foldersRemoveTitle")}
        </h3>
        <p style={{ margin: 0, fontSize: 14, lineHeight: 1.5, opacity: 0.9 }}>
          {t("localMusic.foldersRemoveBody", { path: folderPath })}
        </p>
        <Focusable
          flow-children="horizontal"
          style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}
        >
          {/* Cancel first so it receives default focus */}
          <DeckifyPillButton
            data-testid="local-folder-remove-cancel-btn"
            disabled={isBusy}
            onClick={onCancel}
            style={{ ...COMPACT_BTN_STYLE, borderRadius: 4 }}
          >
            {t("common.cancel")}
          </DeckifyPillButton>
          <DeckifyPillButton
            data-testid="local-folder-remove-confirm-btn"
            disabled={isBusy}
            onClick={onConfirm}
            style={DANGER_BTN_STYLE}
          >
            {t("accounts.removeBtn")}
          </DeckifyPillButton>
        </Focusable>
      </Focusable>
    </div>
  );
};

interface TrackActionModalProps {
  track: LocalTrackRecord;
  showPathInfo: boolean;
  onClose: () => void;
  onPlayNext: () => void;
  onRevealPath: () => void;
  onRefreshMetadata: () => void;
}

export const LocalTrackActionModal: FC<TrackActionModalProps> = ({
  track,
  showPathInfo,
  onClose,
  onPlayNext,
  onRevealPath,
  onRefreshMetadata,
}) => {
  const { t } = useTranslation();
  const modalRef = useRef<HTMLDivElement | null>(null);
  useEscapeAndRestoreFocus(modalRef, onClose);
  const title = getTrackDisplayTitle(track);

  return (
    <div
      ref={modalRef}
      data-testid="local-track-action-modal"
      style={{
        position: "fixed",
        inset: 0,
        background: "rgba(0,0,0,0.85)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        zIndex: 220,
      }}
    >
      <Focusable
        flow-children="column"
        onCancelButton={onClose}
        {...({ vgp_oncancel: onClose } as Record<string, unknown>)}
        style={{
          background: "#1C1C1C",
          border: "1px solid rgba(255,255,255,0.15)",
          borderRadius: 14,
          padding: 24,
          width: 440,
          maxWidth: "90%",
          display: "flex",
          flexDirection: "column",
          gap: 12,
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <DeckifyImage
            src={getCoverSrc(track)}
            width={40}
            height={40}
            style={{ borderRadius: 6, flexShrink: 0 }}
            fallback={<FaMusic size={16} color="var(--deckify-text-muted, #B8BCBF)" />}
          />
          <div style={{ minWidth: 0, flex: 1 }}>
            <div
              style={{
                fontSize: 16,
                fontWeight: 600,
                color: "var(--deckify-text, #FFFFFF)",
                whiteSpace: "nowrap",
                overflow: "hidden",
                textOverflow: "ellipsis",
              }}
            >
              {title}
            </div>
            <div
              style={{
                fontSize: 12,
                color: "var(--deckify-text-muted, #B8BCBF)",
                whiteSpace: "nowrap",
                overflow: "hidden",
                textOverflow: "ellipsis",
              }}
            >
              {track.artist || getFolderDisplayName(getParentFolder(track.path))}
            </div>
          </div>
        </div>

        {showPathInfo ? (
          <div
            data-testid="local-track-reveal-path-box"
            style={{
              padding: 12,
              borderRadius: 8,
              background: "rgba(255,255,255,0.06)",
              border: "1px solid rgba(255,255,255,0.1)",
              display: "flex",
              flexDirection: "column",
              gap: 4,
            }}
          >
            <span
              style={{
                fontSize: 12,
                fontWeight: 600,
                color: "var(--deckify-text-muted, #B8BCBF)",
              }}
            >
              {t("localMusic.revealPathTitle")}
            </span>
            <code
              style={{
                fontSize: 12,
                color: "var(--deckify-text, #FFFFFF)",
                wordBreak: "break-all",
              }}
            >
              {track.path}
            </code>
          </div>
        ) : null}

        <Focusable
          flow-children="column"
          style={{ display: "flex", flexDirection: "column", gap: 8 }}
        >
          <DeckifyPillButton
            data-testid="local-action-play-next-btn"
            onClick={onPlayNext}
            style={{ width: "100%", justifyContent: "flex-start", gap: 8 }}
          >
            <FaPlay size={12} />
            <span>{t("localMusic.actionPlayNext")}</span>
          </DeckifyPillButton>
          <DeckifyPillButton
            data-testid="local-action-reveal-path-btn"
            onClick={onRevealPath}
            style={{ width: "100%", justifyContent: "flex-start", gap: 8 }}
          >
            <FaFolder size={12} />
            <span>{t("localMusic.actionRevealPath")}</span>
          </DeckifyPillButton>
          <DeckifyPillButton
            data-testid="local-action-refresh-meta-btn"
            onClick={onRefreshMetadata}
            style={{ width: "100%", justifyContent: "flex-start", gap: 8 }}
          >
            <FaRedo size={12} />
            <span>{t("localMusic.actionRefreshMetadata")}</span>
          </DeckifyPillButton>
          <DeckifyPillButton
            data-testid="local-action-close-btn"
            onClick={onClose}
            style={{ width: "100%", justifyContent: "center" }}
          >
            {t("common.close")}
          </DeckifyPillButton>
        </Focusable>
      </Focusable>
    </div>
  );
};

export interface LocalMusicFoldersCardProps {
  showToast: (msg: string) => void;
}

export const LocalMusicFoldersCard: FC<LocalMusicFoldersCardProps> = ({ showToast }) => {
  const { t } = useTranslation();
  const [folders, setFolders] = useState<LocalFolderRecord[]>([]);
  const [newPath, setNewPath] = useState("");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const [isScanning, setIsScanning] = useState(false);
  const [removeTarget, setRemoveTarget] = useState<string | null>(null);

  const loadFolders = useCallback(async () => {
    try {
      const res = await rpcClient.getLocalLibrary("folders", "");
      if (res?.ok !== false) {
        setFolders(normalizeFolders(res?.folders));
      }
    } catch {
      // keep existing folder list
    }
  }, []);

  useEffect(() => {
    void loadFolders();
  }, [loadFolders]);

  const handleAdd = useCallback(async () => {
    const trimmed = newPath.trim();
    if (!trimmed) {
      setErrorMsg("Enter a valid folder path.");
      return;
    }
    if (folders.some((f) => f.path === trimmed)) {
      setErrorMsg("Folder is already configured.");
      return;
    }
    setIsBusy(true);
    setErrorMsg(null);
    try {
      const res = await rpcClient.addLocalMusicFolder(trimmed);
      if (res?.ok === false) {
        setErrorMsg(String(res.error || "Could not add folder."));
        return;
      }
      setNewPath("");
      if (res?.folders) {
        setFolders(normalizeFolders(res.folders));
      } else {
        await loadFolders();
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setIsBusy(false);
    }
  }, [folders, loadFolders, newPath]);

  const handleConfirmRemove = useCallback(async () => {
    if (!removeTarget) return;
    setIsBusy(true);
    try {
      const res = await rpcClient.removeLocalMusicFolder(removeTarget);
      if (res?.ok === false) {
        showToast(String(res.error || "Could not remove folder."));
      } else if (res?.folders) {
        setFolders(normalizeFolders(res.folders));
      } else {
        await loadFolders();
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : String(err));
    } finally {
      setIsBusy(false);
      setRemoveTarget(null);
    }
  }, [loadFolders, removeTarget, showToast]);

  const handleScan = useCallback(async () => {
    setIsScanning(true);
    try {
      const res = await rpcClient.scanLocalMusic(true);
      if (res?.ok === false) {
        showToast(t("localMusic.scanFailedError"));
      }
      await loadFolders();
    } catch {
      showToast(t("localMusic.scanFailedError"));
    } finally {
      setIsScanning(false);
    }
  }, [loadFolders, showToast, t]);

  return (
    <div
      data-testid="local-music-folders-card"
      style={{ ...SURFACE_CARD_STYLE, marginBottom: 20 }}
    >
      <h3
        style={{
          fontSize: 14,
          fontWeight: 700,
          color: "var(--deckify-accent, #1DB954)",
          margin: "0 0 8px 0",
        }}
      >
        {t("localMusic.foldersTitle")}
      </h3>

      <div style={{ display: "flex", flexDirection: "column", gap: 6, marginBottom: 12 }}>
        {folders.map((folder) => (
          <div
            key={folder.path}
            data-testid={
              folder.is_default ? "local-folder-default-row" : "local-folder-extra-row"
            }
            style={{
              display: "flex",
              alignItems: "center",
              gap: 8,
              padding: "6px 8px",
              borderRadius: 6,
              background: "rgba(255,255,255,0.03)",
              minWidth: 0,
            }}
          >
            <FaFolder size={12} color="var(--deckify-text-muted, #B8BCBF)" style={{ flexShrink: 0 }} />
            <span
              style={{
                flex: 1,
                minWidth: 0,
                fontSize: 12,
                color: "var(--deckify-text, #FFFFFF)",
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
              }}
            >
              {folder.path}
            </span>
            {folder.is_default ? (
              <span
                style={{
                  fontSize: 12,
                  fontWeight: 600,
                  padding: "2px 6px",
                  borderRadius: 4,
                  background: "rgba(255,255,255,0.08)",
                  color: "var(--deckify-text-muted, #B8BCBF)",
                  flexShrink: 0,
                }}
              >
                {t("localMusic.folderDefaultBadge")}
              </span>
            ) : null}
            {folder.exists === false ? (
              <span
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 4,
                  fontSize: 12,
                  fontWeight: 600,
                  padding: "2px 6px",
                  borderRadius: 4,
                  background: "rgba(229, 72, 77, 0.16)",
                  color: "var(--deckify-danger, #E5484D)",
                  flexShrink: 0,
                }}
              >
                <FaExclamationTriangle size={10} />
                <span>{t("localMusic.folderMissingBadge")}</span>
              </span>
            ) : null}
            {!folder.is_default ? (
              <DeckifyPillButton
                data-testid="local-folder-remove-btn"
                disabled={isBusy}
                onClick={() => setRemoveTarget(folder.path)}
                style={DANGER_BTN_STYLE}
              >
                <FaTrash size={10} />
                <span>{t("accounts.removeBtn")}</span>
              </DeckifyPillButton>
            ) : null}
          </div>
        ))}
      </div>

      <Focusable
        flow-children="horizontal"
        style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 8 }}
      >
        <input
          type="text"
          data-testid="local-folder-input"
          value={newPath}
          onChange={(e) => {
            setNewPath(e.target.value);
            if (errorMsg) setErrorMsg(null);
          }}
          placeholder={t("localMusic.foldersAddPlaceholder")}
          style={{
            flex: 1,
            minWidth: 0,
            padding: "8px 10px",
            borderRadius: 6,
            border: "1px solid rgba(255,255,255,0.14)",
            background: "rgba(0,0,0,0.35)",
            color: "var(--deckify-text, #FFFFFF)",
            fontSize: 14,
          }}
        />
        <DeckifyPillButton
          data-testid="local-folder-add-btn"
          disabled={isBusy}
          onClick={() => void handleAdd()}
          style={{ ...COMPACT_BTN_STYLE, gap: 6 }}
        >
          <FaPlus size={10} />
          <span>{t("localMusic.foldersAddBtn")}</span>
        </DeckifyPillButton>
      </Focusable>

      {errorMsg ? (
        <p
          style={{
            margin: "0 0 8px 0",
            fontSize: 12,
            color: "var(--deckify-danger, #E5484D)",
          }}
        >
          {errorMsg}
        </p>
      ) : null}

      <Focusable flow-children="horizontal" style={{ display: "flex", gap: 8 }}>
        <DeckifyPillButton
          data-testid="local-folders-scan-btn"
          disabled={isScanning}
          onClick={() => void handleScan()}
          style={{ ...COMPACT_BTN_STYLE, gap: 6 }}
        >
          <FaSync size={11} />
          <span>
            {isScanning ? t("localMusic.scanning") : t("localMusic.scanRefresh")}
          </span>
        </DeckifyPillButton>
      </Focusable>

      {removeTarget ? (
        <ConfirmRemoveFolderModal
          folderPath={removeTarget}
          isBusy={isBusy}
          onCancel={() => setRemoveTarget(null)}
          onConfirm={() => void handleConfirmRemove()}
        />
      ) : null}
    </div>
  );
};
