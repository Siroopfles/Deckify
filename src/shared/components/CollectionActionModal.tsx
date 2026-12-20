import { FC, useEffect, useRef } from "react";
import { Focusable } from "@decky/ui";
import {
  FaBroom,
  FaCheckCircle,
  FaCompactDisc,
  FaDownload,
  FaEdit,
  FaFolderOpen,
  FaHeart,
  FaListUl,
  FaPlay,
  FaThumbtack,
  FaTrash,
} from "react-icons/fa";
import { useTranslation } from "../../i18n";
import { OfflineState, PinnedPlaylistItem } from "../../contracts/types";
import { DeckifyImage } from "./DeckifyImage";
import { InteractiveRow } from "./InteractiveRow";
import { clampOfflineProgress } from "./OfflineStatusUI";

export type CollectionActionItem = PinnedPlaylistItem & {
  id?: string;
  description?: string;
  is_editable?: boolean;
};

export interface CollectionActionModalProps {
  collection: CollectionActionItem;
  isPinned: boolean;
  atLimit: boolean;
  offlineState?: OfflineState;
  offlineProgress?: number;
  onClose: () => void;
  onPlay: (collection: CollectionActionItem) => void;
  onTogglePin: (collection: CollectionActionItem) => void;
  onToggleOfflineDownload?: (collection: CollectionActionItem) => void;
  onMoveToFolder?: (collection: CollectionActionItem) => void;
  onCleanPlaylist?: (collection: CollectionActionItem) => void;
  onEditPlaylist?: (collection: CollectionActionItem) => void;
  onDeletePlaylist?: (collection: CollectionActionItem) => void;
  returnFocusTarget?: HTMLElement | null;
  onAfterCloseRestoreFocus?: () => void;
}

const TYPE_LABELS: Record<PinnedPlaylistItem["type"], string> = {
  playlist: "Playlist",
  album: "Album",
  liked_songs: "Liked Songs",
};

function renderFallbackIcon(type: PinnedPlaylistItem["type"]) {
  if (type === "album") return <FaCompactDisc size={18} color="#b3b3b3" />;
  if (type === "liked_songs") return <FaHeart size={18} color="var(--deckify-accent, #1DB954)" />;
  return <FaListUl size={18} color="#b3b3b3" />;
}

function renderCollectionHeader(collection: CollectionActionItem) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 8 }}>
      {collection.image_url ? (
        <DeckifyImage src={collection.image_url} width={44} height={44} style={{ borderRadius: 6, flexShrink: 0 }} />
      ) : (
        <div
          style={{
            width: 44,
            height: 44,
            borderRadius: 6,
            background: "rgba(255,255,255,0.08)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            flexShrink: 0,
          }}
        >
          {renderFallbackIcon(collection.type)}
        </div>
      )}
      <div style={{ overflow: "hidden", flex: 1 }}>
        <div style={{ fontSize: 14, fontWeight: 700, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
          {collection.name}
        </div>
        <div style={{ fontSize: 12, opacity: 0.6 }}>{TYPE_LABELS[collection.type] || "Collection"}</div>
      </div>
    </div>
  );
}

function useModalFocusRestore(
  modalContainerRef: React.RefObject<HTMLDivElement | null>,
  returnFocusTarget?: HTMLElement | null,
  onAfterCloseRestoreFocus?: () => void,
): void {
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const afterCloseRef = useRef(onAfterCloseRestoreFocus);
  afterCloseRef.current = onAfterCloseRestoreFocus;

  useEffect(() => {
    previousFocusRef.current =
      returnFocusTarget ??
      (typeof document !== "undefined" ? (document.activeElement as HTMLElement | null) : null);
    const rafId =
      typeof requestAnimationFrame === "function"
        ? requestAnimationFrame(() => {
            const target = modalContainerRef.current?.querySelector('[tabindex="0"]') as HTMLElement | null;
            target?.focus?.();
          })
        : 0;
    return () => {
      if (rafId && typeof cancelAnimationFrame === "function") {
        cancelAnimationFrame(rafId);
      }
      const target = previousFocusRef.current;
      previousFocusRef.current = null;
      target?.focus?.();
      afterCloseRef.current?.();
    };
  }, [modalContainerRef, returnFocusTarget]);
}

function getCollectionOfflineLabel(
  offlineState: CollectionActionModalProps["offlineState"],
  offlineProgress?: number,
): string {
  if (offlineState === "downloaded") return "Remove Download";
  if (offlineState === "downloading") return `Downloading ${clampOfflineProgress(offlineProgress)}% — Cancel`;
  return "Download for Offline";
}

function renderCollectionActionRows(params: {
  collection: CollectionActionItem;
  isPinned: boolean;
  atLimit: boolean;
  isDownloaded: boolean;
  isDownloading: boolean;
  isPlaylist: boolean;
  isEditablePlaylist: boolean;
  canCleanPlaylist: boolean;
  pinLabel: string;
  offlineLabel: string;
  moveToFolderLabel: string;
  cleanPlaylistLabel: string;
  closeLabel: string;
  onClose: () => void;
  onPlay: (c: CollectionActionItem) => void;
  onTogglePin: (c: CollectionActionItem) => void;
  onToggleOfflineDownload?: (c: CollectionActionItem) => void;
  onMoveToFolder?: (c: CollectionActionItem) => void;
  onCleanPlaylist?: (c: CollectionActionItem) => void;
  onEditPlaylist?: (c: CollectionActionItem) => void;
  onDeletePlaylist?: (c: CollectionActionItem) => void;
}) {
  const {
    collection, isPinned, atLimit, isDownloaded, isDownloading, isPlaylist,
    isEditablePlaylist, canCleanPlaylist, pinLabel, offlineLabel, moveToFolderLabel,
    cleanPlaylistLabel, closeLabel, onClose, onPlay,
    onTogglePin, onToggleOfflineDownload, onMoveToFolder, onCleanPlaylist, onEditPlaylist, onDeletePlaylist,
  } = params;
  return (
    <Focusable
      flow-children="column"
      onCancelButton={onClose}
      style={{
        background: "#1c1c1c", border: "1px solid rgba(255,255,255,0.15)", borderRadius: 14,
        padding: 20, width: 380, maxWidth: "90%", display: "flex", flexDirection: "column", gap: 8,
      }}
    >
      {renderCollectionHeader(collection)}
      <InteractiveRow tabIndex={0} onClick={() => { onPlay(collection); onClose(); }} style={{ gap: 10 }}>
        <FaPlay size={12} color="var(--deckify-accent, #1DB954)" />
        <span>Play</span>
      </InteractiveRow>
      <InteractiveRow
        onClick={() => { onTogglePin(collection); onClose(); }}
        style={{ gap: 10, color: isPinned ? "var(--deckify-accent, #1DB954)" : atLimit ? "rgba(255,255,255,0.55)" : "#fff" }}
      >
        <FaThumbtack size={12} color={isPinned ? "var(--deckify-accent, #1DB954)" : undefined} />
        <span>{pinLabel}</span>
      </InteractiveRow>
      {onToggleOfflineDownload && (
        <InteractiveRow
          data-testid="collection-offline-toggle"
          onClick={() => { onToggleOfflineDownload(collection); onClose(); }}
          style={{ gap: 10, color: isDownloaded ? "var(--deckify-accent, #1DB954)" : "#fff" }}
        >
          {isDownloaded ? (
            <FaCheckCircle size={12} color="var(--deckify-accent, #1DB954)" />
          ) : (
            <FaDownload size={12} color={isDownloading ? "var(--deckify-accent, #1DB954)" : undefined} />
          )}
          <span>{offlineLabel}</span>
        </InteractiveRow>
      )}
      {isPlaylist && onMoveToFolder && (
        <InteractiveRow
          data-testid="collection-move-to-folder"
          onClick={() => { onMoveToFolder(collection); onClose(); }}
          style={{ gap: 10 }}
        >
          <FaFolderOpen size={12} />
          <span>{moveToFolderLabel}</span>
        </InteractiveRow>
      )}
      {canCleanPlaylist && onCleanPlaylist && (
        <InteractiveRow
          data-testid="collection-action-clean-playlist"
          onClick={() => { onCleanPlaylist(collection); onClose(); }}
          style={{ gap: 10 }}
        >
          <FaBroom size={12} />
          <span>{cleanPlaylistLabel}</span>
        </InteractiveRow>
      )}
      {isEditablePlaylist && (
        <InteractiveRow onClick={() => { onEditPlaylist?.(collection); onClose(); }} style={{ gap: 10 }}>
          <FaEdit size={12} />
          <span>Edit Playlist Details</span>
        </InteractiveRow>
      )}
      {isPlaylist && (
        <InteractiveRow onClick={() => { onDeletePlaylist?.(collection); onClose(); }} style={{ gap: 10, color: "#FF5555" }}>
          <FaTrash size={12} color="#FF5555" />
          <span>{isEditablePlaylist ? "Delete Playlist" : "Unfollow Playlist"}</span>
        </InteractiveRow>
      )}
      <InteractiveRow onClick={onClose} style={{ justifyContent: "center", marginTop: 4 }}>
        <span>{`${closeLabel} (B)`}</span>
      </InteractiveRow>
    </Focusable>
  );
}

export const CollectionActionModal: FC<CollectionActionModalProps> = ({
  collection,
  isPinned,
  atLimit,
  offlineState,
  offlineProgress,
  onClose,
  onPlay,
  onTogglePin,
  onToggleOfflineDownload,
  onMoveToFolder,
  onCleanPlaylist,
  onEditPlaylist,
  onDeletePlaylist,
  returnFocusTarget,
  onAfterCloseRestoreFocus,
}) => {
  const { t } = useTranslation();
  const modalContainerRef = useRef<HTMLDivElement | null>(null);
  useModalFocusRestore(modalContainerRef, returnFocusTarget, onAfterCloseRestoreFocus);

  const pinLabel = isPinned ? "Unpin from QAM" : atLimit ? "Max 4 Pinned — Unpin One First" : "Pin to QAM";
  const isPlaylist = collection.type === "playlist";
  const isEditablePlaylist = isPlaylist && collection.is_editable !== false;
  const canCleanPlaylist = isPlaylist && collection.is_editable === true;
  const isDownloaded = offlineState === "downloaded";
  const isDownloading = offlineState === "downloading";
  const offlineLabel = getCollectionOfflineLabel(offlineState, offlineProgress);

  return (
    <div
      ref={modalContainerRef}
      data-testid="collection-action-modal"
      style={{
        position: "absolute", top: 0, left: 0, right: 0, bottom: 38,
        background: "rgba(0,0,0,0.85)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 100,
      }}
    >
      {renderCollectionActionRows({
        collection, isPinned, atLimit, isDownloaded, isDownloading, isPlaylist,
        isEditablePlaylist, canCleanPlaylist, pinLabel, offlineLabel,
        moveToFolderLabel: t("folderPicker.moveToFolder"),
        cleanPlaylistLabel: t("playlistCleaner.menuEntry"),
        closeLabel: t("common.close"),
        onClose, onPlay, onTogglePin, onToggleOfflineDownload, onMoveToFolder, onCleanPlaylist, onEditPlaylist, onDeletePlaylist,
      })}
    </div>
  );
};
