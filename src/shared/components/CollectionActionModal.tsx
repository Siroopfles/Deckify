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

function renderCollectionHeader(collection: CollectionActionItem, typeLabel: string) {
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
        <div style={{ fontSize: 12, opacity: 0.6 }}>{typeLabel}</div>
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
      /* v8 ignore start -- SSR guard when document is unavailable */
      (typeof document !== "undefined" ? (document.activeElement as HTMLElement | null) : null);
      /* v8 ignore stop -- end SSR guard when document is unavailable */
    const rafId =
      typeof requestAnimationFrame === "function"
        ? requestAnimationFrame(() => {
            const target = modalContainerRef.current?.querySelector('[tabindex="0"]') as HTMLElement | null;
            target?.focus?.();
          })
        /* v8 ignore start -- SSR: fallback when requestAnimationFrame is unavailable */
        : 0;
        /* v8 ignore stop -- end SSR: fallback when requestAnimationFrame is unavailable */
    return () => {
      /* v8 ignore start -- SSR: skip cancelAnimationFrame when rAF was unavailable */
      if (rafId && typeof cancelAnimationFrame === "function") {
      /* v8 ignore stop -- end SSR: skip cancelAnimationFrame when rAF was unavailable */
        cancelAnimationFrame(rafId);
      }
      const target = previousFocusRef.current;
      previousFocusRef.current = null;
      target?.focus?.();
      afterCloseRef.current?.();
    };
  }, [modalContainerRef, returnFocusTarget]);
}

function renderFallbackIcon(type: PinnedPlaylistItem["type"]) {
  if (type === "album") return <FaCompactDisc size={18} color="#b3b3b3" />;
  if (type === "liked_songs") return <FaHeart size={18} color="var(--deckify-accent, #1DB954)" />;
  return <FaListUl size={18} color="#b3b3b3" />;
}

function renderPlaylistActionRows(params: {
  collection: CollectionActionItem;
  isPlaylist: boolean;
  isEditablePlaylist: boolean;
  canCleanPlaylist: boolean;
  moveToFolderLabel: string;
  cleanPlaylistLabel: string;
  editPlaylistLabel: string;
  deletePlaylistLabel: string;
  onClose: () => void;
  onMoveToFolder?: (c: CollectionActionItem) => void;
  onCleanPlaylist?: (c: CollectionActionItem) => void;
  onEditPlaylist?: (c: CollectionActionItem) => void;
  onDeletePlaylist?: (c: CollectionActionItem) => void;
}) {
  const {
    collection, isPlaylist, isEditablePlaylist, canCleanPlaylist,
    moveToFolderLabel, cleanPlaylistLabel, editPlaylistLabel, deletePlaylistLabel,
    onClose, onMoveToFolder, onCleanPlaylist, onEditPlaylist, onDeletePlaylist,
  } = params;
  return (
    <>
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
          <span>{editPlaylistLabel}</span>
        </InteractiveRow>
      )}
      {isPlaylist && (
        <InteractiveRow onClick={() => { onDeletePlaylist?.(collection); onClose(); }} style={{ gap: 10, color: "#FF5555" }}>
          <FaTrash size={12} color="#FF5555" />
          <span>{deletePlaylistLabel}</span>
        </InteractiveRow>
      )}
    </>
  );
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
  typeLabel: string;
  playLabel: string;
  pinLabel: string;
  offlineLabel: string;
  moveToFolderLabel: string;
  cleanPlaylistLabel: string;
  editPlaylistLabel: string;
  deletePlaylistLabel: string;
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
    collection, isPinned, atLimit, isDownloaded, isDownloading,
    typeLabel, playLabel, pinLabel, offlineLabel, closeLabel,
    onClose, onPlay, onTogglePin, onToggleOfflineDownload,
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
      {renderCollectionHeader(collection, typeLabel)}
      <InteractiveRow tabIndex={0} onClick={() => { onPlay(collection); onClose(); }} style={{ gap: 10 }}>
        <FaPlay size={12} color="var(--deckify-accent, #1DB954)" />
        <span>{playLabel}</span>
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
      {renderPlaylistActionRows(params)}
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

  const typeLabel =
    collection.type === "playlist"
      ? t("collectionAction.typePlaylist")
      : collection.type === "album"
        ? t("collectionAction.typeAlbum")
        : collection.type === "liked_songs"
          ? t("collectionAction.typeLikedSongs")
          : t("collectionAction.typeCollection");
  const pinLabel = isPinned
    ? t("collectionAction.unpinFromQam")
    : atLimit
      ? t("collectionAction.maxPinned")
      : t("collectionAction.pinToQam");
  const isPlaylist = collection.type === "playlist";
  const isEditablePlaylist = isPlaylist && collection.is_editable !== false;
  const canCleanPlaylist = isPlaylist && collection.is_editable === true;
  const isDownloaded = offlineState === "downloaded";
  const isDownloading = offlineState === "downloading";
  const offlineLabel =
    offlineState === "downloaded"
      ? t("collectionAction.removeDownload")
      : offlineState === "downloading"
        ? t("collectionAction.downloadingCancel", { progress: clampOfflineProgress(offlineProgress) })
        : t("collectionAction.downloadForOffline");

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
        isEditablePlaylist, canCleanPlaylist, typeLabel,
        playLabel: t("collectionAction.play"),
        pinLabel, offlineLabel,
        moveToFolderLabel: t("folderPicker.moveToFolder"),
        cleanPlaylistLabel: t("playlistCleaner.menuEntry"),
        editPlaylistLabel: t("collectionAction.editPlaylistDetails"),
        deletePlaylistLabel: isEditablePlaylist
          ? t("collectionAction.deletePlaylist")
          : t("collectionAction.unfollowPlaylist"),
        closeLabel: t("common.close"),
        onClose, onPlay, onTogglePin, onToggleOfflineDownload, onMoveToFolder, onCleanPlaylist, onEditPlaylist, onDeletePlaylist,
      })}
    </div>
  );
};
