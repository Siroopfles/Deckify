import { FC, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { Focusable } from "@decky/ui";
import { toaster } from "@decky/api";
import {
  FaChevronLeft,
  FaChevronRight,
  FaCog,
  FaCompactDisc,
  FaEllipsisV,
  FaExclamationTriangle,
  FaFolder,
  FaMusic,
  FaPlay,
  FaPlus,
  FaRedo,
  FaSearch,
  FaSync,
  FaTimes,
  FaTrash,
  FaUser,
} from "react-icons/fa";
import { rpcClient } from "../../core/rpcClient";
import { useTranslation } from "../../i18n";
import { DeckifyImage } from "../../shared/components/DeckifyImage";
import {
  DeckifyPillButton,
  InteractiveRow,
  formatMs,
} from "../../shared/components/InteractiveRow";
import { COMPACT_BTN_STYLE, useEscapeAndRestoreFocus } from "../settings/settingsCards";

export interface LocalTrackRecord {
  path: string;
  title?: string | null;
  artist?: string | null;
  album?: string | null;
  album_artist?: string | null;
  track_number?: number | null;
  year?: number | null;
  duration_ms?: number | null;
  format?: string | null;
  cover_key?: string | null;
  artwork_url?: string | null;
  folder_path?: string | null;
}

export interface LocalFolderRecord {
  path: string;
  is_default?: boolean;
  exists?: boolean;
}

export interface LocalArtistGroup {
  name: string;
  track_count: number;
  album_count?: number;
  artwork_url?: string | null;
}

export interface LocalAlbumGroup {
  name: string;
  artist: string;
  year?: number | null;
  track_count: number;
  artwork_url?: string | null;
}

export type LocalFilterMode = "all" | "albums" | "artists" | "folders";

export interface LocalMusicTabProps {
  onOpenSettingsFolders?: () => void;
  showToast?: (msg: string) => void;
  activeLocalPath?: string | null;
  onFocusTrack?: (track: LocalTrackRecord | null) => void;
}

const SURFACE_CARD_STYLE = {
  borderRadius: 10,
  padding: 14,
  background: "var(--deckify-surface, rgba(255,255,255,0.04))",
} as const;

const DANGER_BTN_STYLE = {
  ...COMPACT_BTN_STYLE,
  borderRadius: 4,
  background: "rgba(229, 72, 77, 0.2)",
  color: "var(--deckify-danger, #E5484D)",
  border: "1px solid rgba(229, 72, 77, 0.5)",
} as const;

function getTrackDisplayTitle(track: LocalTrackRecord): string {
  const title = (track.title || "").trim();
  if (title) return title;
  const parts = track.path.replace(/\\/g, "/").split("/");
  const file = parts[parts.length - 1] || track.path;
  return file.replace(/\.[^.]+$/, "") || file;
}

function getParentFolder(path: string): string {
  const norm = path.replace(/\\/g, "/");
  const idx = norm.lastIndexOf("/");
  if (idx <= 0) return norm;
  return norm.slice(0, idx);
}

function getFolderDisplayName(path: string): string {
  const norm = path.replace(/\\/g, "/").replace(/\/+$/, "");
  const parts = norm.split("/");
  return parts[parts.length - 1] || norm;
}

function getTrackFormatLabel(track: LocalTrackRecord): string {
  const fmt = (track.format || "").trim().toUpperCase();
  if (fmt) return fmt;
  const match = /\.([a-z0-9]+)$/i.exec(track.path);
  return match ? match[1].toUpperCase() : "AUDIO";
}

export function isSafeLocalCoverValue(raw: string): boolean {
  if (!raw || raw.length > 512) return false;
  if (raw.includes("..") || raw.includes("\\") || raw.includes("?") || raw.includes("#")) return false;
  if (raw.startsWith("/")) return false;
  for (let i = 0; i < raw.length; i++) {
    const code = raw.charCodeAt(i);
    if (code < 0x20 || code === 0x7f) return false;
  }
  return true;
}

export function getCoverSrc(track: LocalTrackRecord): string | null {
  if (track.cover_key) {
    const key = track.cover_key.trim();
    if (!isSafeLocalCoverValue(key)) return null;
    return `local-cover://${key}`;
  }
  if (track.artwork_url && track.artwork_url.startsWith("local-cover://")) {
    const rest = track.artwork_url.slice("local-cover://".length);
    if (!isSafeLocalCoverValue(rest)) return null;
    return track.artwork_url;
  }
  return null;
}

const VirtualizedLocalTrackList: FC<{
  tracks: LocalTrackRecord[];
  renderRow: (track: LocalTrackRecord, queueContext: LocalTrackRecord[]) => React.ReactNode;
}> = ({ tracks, renderRow }) => {
  const parentRef = useRef<HTMLDivElement | null>(null);
  const virtualizer = useVirtualizer({
    count: tracks.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => 58,
    overscan: 8,
  });
  const virtualItems = virtualizer.getVirtualItems();
  if (tracks.length <= 40 || virtualItems.length === 0) {
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
        {tracks.map((track) => renderRow(track, tracks))}
      </div>
    );
  }
  return (
    <div
      ref={parentRef}
      data-testid="local-tracks-virtual-list"
      style={{ maxHeight: "62vh", overflowY: "auto", position: "relative" }}
    >
      <div style={{ height: virtualizer.getTotalSize(), position: "relative", width: "100%" }}>
        {virtualItems.map((item) => {
          const track = tracks[item.index];
          if (!track) return null;
          return (
            <div
              key={track.path || item.key}
              style={{
                position: "absolute",
                top: 0,
                left: 0,
                width: "100%",
                transform: `translateY(${item.start}px)`,
                paddingBottom: 6,
                boxSizing: "border-box",
              }}
            >
              {renderRow(track, tracks)}
            </div>
          );
        })}
      </div>
    </div>
  );
};

function normalizeFolders(raw: unknown): LocalFolderRecord[] {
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

function emitToast(message: string, showToast?: (msg: string) => void): void {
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

const LocalTrackActionModal: FC<TrackActionModalProps> = ({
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

export const LocalMusicTab: FC<LocalMusicTabProps> = ({
  onOpenSettingsFolders,
  showToast,
  activeLocalPath,
  onFocusTrack,
}) => {
  const { t } = useTranslation();
  const [filterMode, setFilterMode] = useState<LocalFilterMode>("all");
  const [query, setQuery] = useState("");
  const [tracks, setTracks] = useState<LocalTrackRecord[]>([]);
  const [artists, setArtists] = useState<LocalArtistGroup[]>([]);
  const [albums, setAlbums] = useState<LocalAlbumGroup[]>([]);
  const [folders, setFolders] = useState<LocalFolderRecord[]>([]);
  const [isScanning, setIsScanning] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);
  const [drillGroup, setDrillGroup] = useState<{
    kind: "album" | "artist" | "folder";
    key: string;
    label: string;
  } | null>(null);
  const [actionTrack, setActionTrack] = useState<LocalTrackRecord | null>(null);
  const [revealPathOpen, setRevealPathOpen] = useState(false);

  const loadLibrary = useCallback(async (searchText: string) => {
    try {
      const res = await rpcClient.getLocalLibrary("all", searchText);
      if (res?.ok === false) {
        setScanError(String(res.error || ""));
        return;
      }
      setTracks(Array.isArray(res?.tracks) ? (res.tracks as LocalTrackRecord[]) : []);
      setArtists(Array.isArray(res?.artists) ? (res.artists as LocalArtistGroup[]) : []);
      setAlbums(Array.isArray(res?.albums) ? (res.albums as LocalAlbumGroup[]) : []);
      setFolders(normalizeFolders(res?.folders));
    } catch {
      setScanError(t("localMusic.scanFailedError"));
    }
  }, [t]);

  const runScan = useCallback(
    async (force: boolean) => {
      setIsScanning(true);
      setScanError(null);
      try {
        const res = await rpcClient.scanLocalMusic(force);
        if (res?.ok === false) {
          const msg = t("localMusic.scanFailedError");
          setScanError(msg);
          emitToast(msg, showToast);
        }
      } catch {
        const msg = t("localMusic.scanFailedError");
        setScanError(msg);
        emitToast(msg, showToast);
      } finally {
        await loadLibrary(query);
        setIsScanning(false);
      }
    },
    [loadLibrary, query, showToast, t],
  );

  // Lazy scan on tab mount (D-08)
  useEffect(() => {
    void loadLibrary("");
    void runScan(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Re-query library when search changes
  useEffect(() => {
    void loadLibrary(query);
  }, [loadLibrary, query]);

  const handlePlayTrack = useCallback(
    async (track: LocalTrackRecord, list: LocalTrackRecord[]) => {
      const queuePaths = list.map((item) => item.path);
      try {
        const res = await rpcClient.playLocalTrack(track.path, queuePaths);
        if (res?.ok === false) {
          const fmt = getTrackFormatLabel(track);
          const errText = String(res.error || "");
          if (/decoder|mpv|ffplay|gstreamer/i.test(errText)) {
            emitToast(t("localMusic.decoderMissingError", { format: fmt }), showToast);
          } else {
            emitToast(errText || t("localMusic.scanFailedError"), showToast);
          }
        }
      } catch {
        emitToast(t("localMusic.scanFailedError"), showToast);
      }
    },
    [showToast, t],
  );

  const handleLikeDisabled = useCallback(() => {
    emitToast(t("localMusic.likeUnavailableToast"), showToast);
  }, [showToast, t]);

  const handleOpenActions = useCallback((track: LocalTrackRecord) => {
    setRevealPathOpen(false);
    setActionTrack(track);
  }, []);

  const handlePlayNext = useCallback(async () => {
    if (!actionTrack) return;
    try {
      await rpcClient.queueLocalTrackNext(actionTrack.path);
    } catch {
      emitToast(t("localMusic.scanFailedError"), showToast);
    } finally {
      setActionTrack(null);
      setRevealPathOpen(false);
    }
  }, [actionTrack, showToast, t]);

  const handleRefreshMetadata = useCallback(async () => {
    if (!actionTrack) return;
    try {
      await rpcClient.refreshLocalTrackMetadata(actionTrack.path);
      await loadLibrary(query);
    } catch {
      emitToast(t("localMusic.scanFailedError"), showToast);
    } finally {
      setActionTrack(null);
      setRevealPathOpen(false);
    }
  }, [actionTrack, loadLibrary, query, showToast, t]);

  const handleFilterChange = (next: LocalFilterMode) => {
    setFilterMode(next);
    setDrillGroup(null);
  };

  const formatTrackCount = (count: number) =>
    count === 1
      ? t("localMusic.trackCount_one", { count })
      : t("localMusic.trackCount_other", { count });

  const folderGroups = useMemo(() => {
    const map = new Map<string, { path: string; name: string; count: number; cover: string | null }>();
    for (const track of tracks) {
      const folderPath = track.folder_path || getParentFolder(track.path);
      const existing = map.get(folderPath);
      if (existing) {
        existing.count += 1;
        if (!existing.cover) existing.cover = getCoverSrc(track);
      } else {
        map.set(folderPath, {
          path: folderPath,
          name: getFolderDisplayName(folderPath),
          count: 1,
          cover: getCoverSrc(track),
        });
      }
    }
    return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name));
  }, [tracks]);

  const visibleTracks = useMemo(() => {
    if (!drillGroup) return tracks;
    if (drillGroup.kind === "album") {
      return tracks.filter(
        (tr) => (tr.album || "Unknown Album") === drillGroup.key,
      );
    }
    if (drillGroup.kind === "artist") {
      return tracks.filter(
        (tr) => (tr.artist || "Unknown Artist") === drillGroup.key,
      );
    }
    return tracks.filter(
      (tr) => (tr.folder_path || getParentFolder(tr.path)) === drillGroup.key,
    );
  }, [drillGroup, tracks]);

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLDivElement>) => {
      if (e.key === "Escape" || e.key === "Backspace") {
        const tag = (e.target as HTMLElement | null)?.tagName;
        if (tag === "INPUT") return;
        if (drillGroup && !actionTrack) {
          e.preventDefault();
          e.stopPropagation();
          setDrillGroup(null);
        }
      }
    },
    [actionTrack, drillGroup],
  );

  const renderTrackRow = (track: LocalTrackRecord, list: LocalTrackRecord[]) => {
    const isActive = Boolean(activeLocalPath && activeLocalPath === track.path);
    const title = getTrackDisplayTitle(track);
    const subtitleParts = [
      track.artist || getFolderDisplayName(getParentFolder(track.path)),
      track.album || "",
    ].filter(Boolean);
    const subtitle = subtitleParts.join(" · ");
    const formatLabel = getTrackFormatLabel(track);

    return (
      <InteractiveRow
        key={track.path}
        data-testid="local-track-row"
        data-deckify-list-item="true"
        data-deckify-label={title}
        onFocus={() => onFocusTrack?.(track)}
        onBlur={() => onFocusTrack?.(null)}
        onClick={() => void handlePlayTrack(track, list)}
        style={{
          display: "flex",
          alignItems: "center",
          gap: 12,
          padding: "8px 12px",
          borderRadius: 8,
          background: isActive
            ? "rgba(var(--deckify-accent-rgb, 29, 185, 84), 0.14)"
            : "var(--deckify-surface, rgba(255,255,255,0.04))",
        }}
      >
        <DeckifyImage
          src={getCoverSrc(track)}
          width={36}
          height={36}
          style={{ borderRadius: 6, flexShrink: 0 }}
          fallback={<FaMusic size={14} color="var(--deckify-text-muted, #B8BCBF)" />}
        />
        <div style={{ flex: 1, minWidth: 0 }}>
          <div
            style={{
              fontSize: 14,
              fontWeight: 600,
              color: isActive
                ? "var(--deckify-accent, #1DB954)"
                : "var(--deckify-text, #FFFFFF)",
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
              fontWeight: 400,
              color: "var(--deckify-text-muted, #B8BCBF)",
              whiteSpace: "nowrap",
              overflow: "hidden",
              textOverflow: "ellipsis",
            }}
          >
            {subtitle}
          </div>
        </div>
        <span
          style={{
            fontSize: 12,
            fontWeight: 600,
            padding: "2px 6px",
            borderRadius: 4,
            border: "1px solid rgba(255,255,255,0.16)",
            color: "var(--deckify-text-muted, #B8BCBF)",
            flexShrink: 0,
          }}
        >
          {t("localMusic.formatBadge", { format: formatLabel })}
        </span>
        <span
          style={{
            fontSize: 12,
            fontWeight: 400,
            color: "var(--deckify-text-muted, #B8BCBF)",
            fontVariantNumeric: "tabular-nums",
            minWidth: 36,
            textAlign: "right",
            flexShrink: 0,
          }}
        >
          {formatMs(track.duration_ms ?? 0)}
        </span>
        <DeckifyPillButton
          data-testid="local-track-like-btn"
          aria-label={t("localMusic.likeUnavailableToast")}
          onClick={(e) => {
            e?.stopPropagation?.();
            handleLikeDisabled();
          }}
          style={{ ...COMPACT_BTN_STYLE, padding: "4px 6px", opacity: 0.55 }}
        >
          <span style={{ fontSize: 12, fontWeight: 600 }}>X</span>
        </DeckifyPillButton>
        <DeckifyPillButton
          data-testid="local-track-options-btn"
          aria-label="Options"
          onClick={(e) => {
            e?.stopPropagation?.();
            handleOpenActions(track);
          }}
          style={{ ...COMPACT_BTN_STYLE, padding: "4px 6px" }}
        >
          <FaEllipsisV size={12} />
        </DeckifyPillButton>
      </InteractiveRow>
    );
  };

  const isEmptyLibrary = !isScanning && tracks.length === 0 && !query.trim();
  const isSearchEmpty = !isScanning && tracks.length === 0 && Boolean(query.trim());

  const filterOptions: Array<{ id: LocalFilterMode; label: string; testId: string }> = [
    { id: "all", label: t("localMusic.filter.all"), testId: "local-filter-all" },
    { id: "albums", label: t("localMusic.filter.albums"), testId: "local-filter-albums" },
    { id: "artists", label: t("localMusic.filter.artists"), testId: "local-filter-artists" },
    { id: "folders", label: t("localMusic.filter.folders"), testId: "local-filter-folders" },
  ];

  return (
    <Focusable
      flow-children="column"
      onKeyDown={handleKeyDown}
      onCancelButton={
        drillGroup && !actionTrack
          ? () => setDrillGroup(null)
          : undefined
      }
      {...(drillGroup && !actionTrack
        ? ({ vgp_oncancel: () => setDrillGroup(null) } as Record<string, unknown>)
        : {})}
      style={{
        display: "flex",
        flexDirection: "column",
        gap: 8,
        padding: 16,
        paddingBottom: 64,
        minHeight: "100%",
        background: "var(--deckify-bg, #0E141B)",
      }}
    >
      {/* Header & Controls */}
      <div style={{ display: "flex", flexDirection: "column", gap: 8, marginBottom: 8 }}>
        {/* Row 1: Title & Refresh */}
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
          <h2
            style={{
              margin: 0,
              fontSize: 20,
              fontWeight: 600,
              lineHeight: 1.2,
              color: "var(--deckify-text, #FFFFFF)",
            }}
          >
            {t("localMusic.tabTitle")}
          </h2>
          <DeckifyPillButton
            data-testid="local-scan-btn"
            disabled={isScanning}
            onClick={() => void runScan(true)}
            style={{ ...COMPACT_BTN_STYLE, gap: 6, minHeight: 36 }}
          >
            <FaSync size={12} />
            <span>{isScanning ? t("localMusic.scanning") : t("localMusic.scanRefresh")}</span>
          </DeckifyPillButton>
        </div>

        {/* Row 2: Horizontal Filter Pills (strictly flow-children="horizontal") */}
        <Focusable
          flow-children="horizontal"
          style={{ display: "flex", gap: 8, overflowX: "auto", paddingBottom: 2 }}
        >
          {filterOptions.map((opt) => {
            const active = filterMode === opt.id;
            return (
              <DeckifyPillButton
                key={opt.id}
                data-testid={opt.testId}
                onClick={() => handleFilterChange(opt.id)}
                style={{
                  ...COMPACT_BTN_STYLE,
                  padding: "6px 12px",
                  borderRadius: 16,
                  fontSize: 12,
                  fontWeight: 600,
                  border: active
                    ? "1px solid var(--deckify-accent, #1DB954)"
                    : "1px solid rgba(255,255,255,0.12)",
                  background: active
                    ? "rgba(var(--deckify-accent-rgb, 29, 185, 84), 0.2)"
                    : "var(--deckify-surface, rgba(255,255,255,0.04))",
                  color: active
                    ? "var(--deckify-accent, #1DB954)"
                    : "var(--deckify-text, #FFFFFF)",
                }}
              >
                {opt.label}
              </DeckifyPillButton>
            );
          })}
        </Focusable>

        {/* Row 3: Compact Search Bar (strictly NO autoFocus) */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 8,
            padding: "6px 12px",
            borderRadius: 8,
            background: "var(--deckify-surface, rgba(255,255,255,0.04))",
            border: "1px solid rgba(255,255,255,0.1)",
          }}
        >
          <FaSearch size={12} color="var(--deckify-text-muted, #B8BCBF)" style={{ flexShrink: 0 }} />
          <input
            type="text"
            data-testid="local-search-input"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t("localMusic.searchPlaceholder")}
            style={{
              flex: 1,
              minWidth: 0,
              border: "none",
              outline: "none",
              background: "transparent",
              color: "var(--deckify-text, #FFFFFF)",
              fontSize: 14,
            }}
          />
          {query.length > 0 ? (
            <DeckifyPillButton
              data-testid="local-search-clear-btn"
              aria-label="Clear search"
              onClick={() => setQuery("")}
              style={{ ...COMPACT_BTN_STYLE, padding: 4 }}
            >
              <FaTimes size={12} />
            </DeckifyPillButton>
          ) : null}
        </div>
      </div>

      {scanError ? (
        <div
          data-testid="local-scan-error"
          style={{
            padding: 12,
            borderRadius: 8,
            background: "rgba(229, 72, 77, 0.14)",
            border: "1px solid rgba(229, 72, 77, 0.35)",
            color: "var(--deckify-danger, #E5484D)",
            fontSize: 14,
          }}
        >
          {scanError}
        </div>
      ) : null}

      {isEmptyLibrary ? (
        <div
          data-testid="local-empty-state"
          style={{
            ...SURFACE_CARD_STYLE,
            padding: 24,
            marginTop: 8,
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            gap: 12,
            textAlign: "center",
          }}
        >
          <FaFolder size={32} color="var(--deckify-text-muted, #B8BCBF)" />
          <h3
            style={{
              margin: 0,
              fontSize: 16,
              fontWeight: 600,
              color: "var(--deckify-text, #FFFFFF)",
            }}
          >
            {t("localMusic.emptyHeading")}
          </h3>
          <p
            style={{
              margin: 0,
              fontSize: 14,
              color: "var(--deckify-text-muted, #B8BCBF)",
              maxWidth: 460,
              lineHeight: 1.5,
            }}
          >
            {t("localMusic.emptyBody")}
          </p>

          {folders.length > 0 ? (
            <div
              data-testid="local-empty-folders-list"
              style={{
                display: "flex",
                flexDirection: "column",
                gap: 4,
                width: "100%",
                maxWidth: 460,
                textAlign: "left",
              }}
            >
              <span
                style={{
                  fontSize: 12,
                  fontWeight: 600,
                  color: "var(--deckify-text-muted, #B8BCBF)",
                }}
              >
                {t("localMusic.scannedFolders")}
              </span>
              {folders.map((folder) => (
                <div
                  key={folder.path}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 8,
                    padding: "4px 8px",
                    borderRadius: 6,
                    background: "rgba(255,255,255,0.05)",
                    fontSize: 12,
                  }}
                >
                  <code
                    style={{
                      flex: 1,
                      minWidth: 0,
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      whiteSpace: "nowrap",
                      color: "var(--deckify-text-muted, #B8BCBF)",
                    }}
                  >
                    {folder.path}
                  </code>
                  {folder.exists === false ? (
                    <span
                      style={{
                        color: "var(--deckify-danger, #E5484D)",
                        fontWeight: 600,
                        flexShrink: 0,
                      }}
                    >
                      {t("localMusic.folderMissingBadge")}
                    </span>
                  ) : folder.is_default ? (
                    <span
                      style={{
                        color: "var(--deckify-text-muted, #B8BCBF)",
                        fontWeight: 600,
                        flexShrink: 0,
                      }}
                    >
                      {t("localMusic.folderDefaultBadge")}
                    </span>
                  ) : null}
                </div>
              ))}
            </div>
          ) : null}

          <Focusable
            flow-children="horizontal"
            style={{ display: "flex", gap: 8, marginTop: 4 }}
          >
            <DeckifyPillButton
              data-testid="local-empty-scan-btn"
              disabled={isScanning}
              onClick={() => void runScan(true)}
              style={{
                ...COMPACT_BTN_STYLE,
                minHeight: 44,
                padding: "0 16px",
                gap: 6,
                border: "1px solid var(--deckify-accent, #1DB954)",
                color: "var(--deckify-accent, #1DB954)",
              }}
            >
              <FaSync size={12} />
              <span>{isScanning ? t("localMusic.scanning") : t("localMusic.scanRefresh")}</span>
            </DeckifyPillButton>
            <DeckifyPillButton
              data-testid="local-empty-settings-btn"
              onClick={() => onOpenSettingsFolders?.()}
              style={{
                ...COMPACT_BTN_STYLE,
                minHeight: 44,
                padding: "0 16px",
                gap: 6,
              }}
            >
              <FaCog size={12} />
              <span>{t("localMusic.configureFolders")}</span>
            </DeckifyPillButton>
          </Focusable>
        </div>
      ) : null}

      {isSearchEmpty ? (
        <div
          data-testid="local-search-empty"
          style={{
            ...SURFACE_CARD_STYLE,
            padding: 24,
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            gap: 12,
            textAlign: "center",
          }}
        >
          <p style={{ margin: 0, fontSize: 14, color: "var(--deckify-text-muted, #B8BCBF)" }}>
            {t("localMusic.searchEmpty", { query })}
          </p>
          <DeckifyPillButton onClick={() => setQuery("")} style={COMPACT_BTN_STYLE}>
            {t("settingsCategories.searchClear")}
          </DeckifyPillButton>
        </div>
      ) : null}

      {!isEmptyLibrary && !isSearchEmpty && drillGroup ? (
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <Focusable flow-children="horizontal" style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <DeckifyPillButton
              data-testid="local-drill-back-btn"
              onClick={() => setDrillGroup(null)}
              style={{ ...COMPACT_BTN_STYLE, gap: 6 }}
            >
              <FaChevronLeft size={10} />
              <span>{t("onboarding.back")}</span>
            </DeckifyPillButton>
            <span style={{ fontSize: 16, fontWeight: 600, color: "var(--deckify-text, #FFFFFF)" }}>
              {drillGroup.label}
            </span>
          </Focusable>
          <VirtualizedLocalTrackList tracks={visibleTracks} renderRow={renderTrackRow} />
        </div>
      ) : null}

      {!isEmptyLibrary && !isSearchEmpty && !drillGroup && filterMode === "all" ? (
        <VirtualizedLocalTrackList tracks={tracks} renderRow={renderTrackRow} />
      ) : null}

      {!isEmptyLibrary && !isSearchEmpty && !drillGroup && filterMode === "albums" ? (
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          {albums.map((album) => (
            <InteractiveRow
              key={`${album.name}-${album.artist}`}
              data-testid="local-album-row"
              data-deckify-list-item="true"
              data-deckify-label={album.name}
              onClick={() =>
                setDrillGroup({ kind: "album", key: album.name, label: album.name })
              }
              style={{
                display: "flex",
                alignItems: "center",
                gap: 12,
                padding: "8px 12px",
                borderRadius: 8,
                background: "var(--deckify-surface, rgba(255,255,255,0.04))",
              }}
            >
              <DeckifyImage
                src={album.artwork_url || null}
                width={36}
                height={36}
                style={{ borderRadius: 6, flexShrink: 0 }}
                fallback={<FaCompactDisc size={16} color="var(--deckify-text-muted, #B8BCBF)" />}
              />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 14, fontWeight: 600, color: "var(--deckify-text, #FFFFFF)" }}>
                  {album.name}
                </div>
                <div style={{ fontSize: 12, color: "var(--deckify-text-muted, #B8BCBF)" }}>
                  {`${album.artist} · ${formatTrackCount(album.track_count)}`}
                </div>
              </div>
              <FaChevronRight size={12} color="var(--deckify-text-muted, #B8BCBF)" />
            </InteractiveRow>
          ))}
        </div>
      ) : null}

      {!isEmptyLibrary && !isSearchEmpty && !drillGroup && filterMode === "artists" ? (
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          {artists.map((artist) => (
            <InteractiveRow
              key={artist.name}
              data-testid="local-artist-row"
              data-deckify-list-item="true"
              data-deckify-label={artist.name}
              onClick={() =>
                setDrillGroup({ kind: "artist", key: artist.name, label: artist.name })
              }
              style={{
                display: "flex",
                alignItems: "center",
                gap: 12,
                padding: "8px 12px",
                borderRadius: 8,
                background: "var(--deckify-surface, rgba(255,255,255,0.04))",
              }}
            >
              <DeckifyImage
                src={artist.artwork_url || null}
                width={36}
                height={36}
                style={{ borderRadius: 18, flexShrink: 0 }}
                fallback={<FaUser size={14} color="var(--deckify-text-muted, #B8BCBF)" />}
              />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 14, fontWeight: 600, color: "var(--deckify-text, #FFFFFF)" }}>
                  {artist.name}
                </div>
                <div style={{ fontSize: 12, color: "var(--deckify-text-muted, #B8BCBF)" }}>
                  {formatTrackCount(artist.track_count)}
                </div>
              </div>
              <FaChevronRight size={12} color="var(--deckify-text-muted, #B8BCBF)" />
            </InteractiveRow>
          ))}
        </div>
      ) : null}

      {!isEmptyLibrary && !isSearchEmpty && !drillGroup && filterMode === "folders" ? (
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          {folderGroups.map((folder) => (
            <InteractiveRow
              key={folder.path}
              data-testid="local-folder-row"
              data-deckify-list-item="true"
              data-deckify-label={folder.name}
              onClick={() =>
                setDrillGroup({ kind: "folder", key: folder.path, label: folder.name })
              }
              style={{
                display: "flex",
                alignItems: "center",
                gap: 12,
                padding: "8px 12px",
                borderRadius: 8,
                background: "var(--deckify-surface, rgba(255,255,255,0.04))",
              }}
            >
              <DeckifyImage
                src={folder.cover}
                width={36}
                height={36}
                style={{ borderRadius: 6, flexShrink: 0 }}
                fallback={<FaFolder size={14} color="var(--deckify-text-muted, #B8BCBF)" />}
              />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 14, fontWeight: 600, color: "var(--deckify-text, #FFFFFF)" }}>
                  {folder.name}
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
                  {`${formatTrackCount(folder.count)} · ${folder.path}`}
                </div>
              </div>
              <FaChevronRight size={12} color="var(--deckify-text-muted, #B8BCBF)" />
            </InteractiveRow>
          ))}
        </div>
      ) : null}

      {actionTrack ? (
        <LocalTrackActionModal
          track={actionTrack}
          showPathInfo={revealPathOpen}
          onClose={() => {
            setActionTrack(null);
            setRevealPathOpen(false);
          }}
          onPlayNext={() => void handlePlayNext()}
          onRevealPath={() => setRevealPathOpen(true)}
          onRefreshMetadata={() => void handleRefreshMetadata()}
        />
      ) : null}
    </Focusable>
  );
};
