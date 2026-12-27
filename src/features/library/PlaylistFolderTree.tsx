import { FC } from "react";
import { Focusable } from "@decky/ui";
import { FaCheck, FaEdit, FaFolder, FaFolderOpen, FaMusic, FaThumbtack, FaTimes, FaTrash } from "react-icons/fa";
import { FolderItem, OfflineDownloadItem, PinnedPlaylistItem, PlaylistItem, TrackItem } from "../../contracts/types";
import { DeckifyImage } from "../../shared/components/DeckifyImage";
import { InteractiveRow } from "../../shared/components/InteractiveRow";
import { OfflineBadge, getItemOfflineInfo } from "../../shared/components/OfflineStatusUI";

export const FolderPlaylistRow: FC<{
  pl: PlaylistItem;
  activePlaylistId?: string;
  pinnedUris?: Set<string>;
  offlineDownloads?: Record<string, OfflineDownloadItem>;
  onOpenPlaylist: (pl: PlaylistItem) => void;
  onFocusTrack?: (track: TrackItem) => void;
  onFocusCollection?: (item: PinnedPlaylistItem | null) => void;
}> = ({ pl, activePlaylistId, pinnedUris, offlineDownloads, onOpenPlaylist, onFocusTrack, onFocusCollection }) => {
  const offlineInfo = getItemOfflineInfo(pl, offlineDownloads);
  return (
    <InteractiveRow
      data-deckify-list-item="true"
      data-deckify-label={pl.name || ""}
      onClick={() => onOpenPlaylist(pl)}
      onFocus={() => {
        onFocusTrack?.(null as unknown as TrackItem);
        onFocusCollection?.({ uri: pl.uri, name: pl.name, type: "playlist", image_url: pl.image_url });
      }}
      active={activePlaylistId === pl.id}
      style={{ padding: "6px 10px", gap: 6 }}
    >
      {pl.image_url ? (
        <DeckifyImage src={pl.image_url} width={24} height={24} style={{ borderRadius: 4, marginRight: 2, flexShrink: 0 }} />
      ) : (
        <FaMusic size={12} color="#888" style={{ marginRight: 2, flexShrink: 0 }} />
      )}
      <span style={{ fontSize: 12, flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
        {pl.name}
      </span>
      <OfflineBadge state={offlineInfo.state} progress={offlineInfo.progress} />
      {pinnedUris?.has(pl.uri) && (
        <FaThumbtack size={12} color="var(--deckify-accent, #1DB954)" style={{ flexShrink: 0 }} title="Pinned to QAM" />
      )}
      {pl.is_mixed && (
        <span
          style={{
            fontSize: 10,
            background: "var(--deckify-accent, #1DB954)",
            color: "#000",
            padding: "1px 5px",
            borderRadius: 4,
            fontWeight: 700,
            flexShrink: 0,
          }}
        >
          MIX
        </span>
      )}
    </InteractiveRow>
  );
};

export const FolderRenameInline: FC<{
  value: string;
  onChange: (val: string) => void;
  onConfirm: () => void;
  onCancel: () => void;
}> = ({ value, onChange, onConfirm, onCancel }) => (
  <div style={{ display: "flex", gap: 6, alignItems: "center", marginLeft: 8 }} onClick={(e) => e.stopPropagation()}>
    <input
      value={value}
      onChange={(e) => onChange(e.target.value)}
      style={{
        background: "#222",
        border: "1px solid var(--deckify-accent, #1DB954)",
        color: "#fff",
        padding: "2px 6px",
        borderRadius: 4,
        fontSize: 12,
      }}
      autoFocus
    />
    <span onClick={onConfirm} style={{ cursor: "pointer", color: "var(--deckify-accent, #1DB954)" }}>
      <FaCheck size={12} />
    </span>
    <span onClick={onCancel} style={{ cursor: "pointer", color: "#888" }}>
      <FaTimes size={12} />
    </span>
  </div>
);

export const FolderTreeItem: FC<{
  folder: FolderItem;
  depth: number;
  isOpen: boolean;
  isRenaming: boolean;
  renameFolderName: string;
  activePlaylistId?: string;
  pinnedUris?: Set<string>;
  offlineDownloads?: Record<string, OfflineDownloadItem>;
  expandedFolderIds: Set<string>;
  isOverviewFiltered: boolean;
  renamingFolderId: string | null;
  onToggleFolder: (id: string) => void;
  onStartRename: (id: string, name: string) => void;
  onChangeRename: (val: string) => void;
  onConfirmRename: (id: string) => Promise<void>;
  onCancelRename: () => void;
  onDeleteFolder: (id: string, name: string) => Promise<void>;
  onOpenPlaylist: (pl: PlaylistItem) => void;
  onFocusTrack?: (track: TrackItem) => void;
  onFocusCollection?: (item: PinnedPlaylistItem | null) => void;
}> = (props) => {
  const { folder, depth, isOpen, isRenaming } = props;
  const isCustom = folder.id.startsWith("folder-");
  return (
    <div style={{ marginLeft: depth * 12, marginBottom: 4 }}>
      <Focusable flow-children="horizontal" style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 2 }}>
        <InteractiveRow
          data-deckify-list-item="true"
          data-deckify-label={folder.name || ""}
          onClick={() => props.onToggleFolder(folder.id)}
          style={{ flex: 1, minWidth: 0 }}
        >
          {isOpen ? <FaFolderOpen color="var(--deckify-accent, #1DB954)" size={14} /> : <FaFolder color="#aaa" size={14} />}
          {isRenaming ? (
            <FolderRenameInline
              value={props.renameFolderName}
              onChange={props.onChangeRename}
              onConfirm={() => void props.onConfirmRename(folder.id)}
              onCancel={props.onCancelRename}
            />
          ) : (
            <span style={{ fontSize: 13, fontWeight: 600, marginLeft: 8 }}>{folder.name}</span>
          )}
          <span style={{ fontSize: 11, opacity: 0.5, marginLeft: "auto" }}>{folder.playlists.length}</span>
        </InteractiveRow>
        {isCustom && !isRenaming && (
          <>
            <InteractiveRow
              aria-label="Rename folder"
              onClick={(e) => {
                e?.stopPropagation?.();
                props.onStartRename(folder.id, folder.name);
              }}
              style={{ width: "auto", minWidth: "auto", padding: "4px 6px", borderRadius: 4, flexShrink: 0 }}
            >
              <FaEdit size={11} color="#aaa" />
            </InteractiveRow>
            <InteractiveRow
              aria-label="Delete folder"
              onClick={(e) => {
                e?.stopPropagation?.();
                void props.onDeleteFolder(folder.id, folder.name);
              }}
              style={{ width: "auto", minWidth: "auto", padding: "4px 6px", borderRadius: 4, flexShrink: 0 }}
            >
              <FaTrash size={11} color="#ff5555" />
            </InteractiveRow>
          </>
        )}
      </Focusable>
      {isOpen && (
        <Focusable flow-children="column" style={{ paddingLeft: 8, display: "flex", flexDirection: "column", gap: 2 }}>
          {folder.subfolders?.map((sf) => (
            <FolderTreeItem
              key={sf.id}
              {...props}
              folder={sf}
              depth={depth + 1}
              isOpen={props.expandedFolderIds.has(sf.id) || props.isOverviewFiltered}
              isRenaming={props.renamingFolderId === sf.id}
            />
          ))}
          {folder.playlists.map((pl) => (
            <FolderPlaylistRow
              key={pl.id}
              pl={pl}
              activePlaylistId={props.activePlaylistId}
              pinnedUris={props.pinnedUris}
              offlineDownloads={props.offlineDownloads}
              onOpenPlaylist={props.onOpenPlaylist}
              onFocusTrack={props.onFocusTrack}
              onFocusCollection={props.onFocusCollection}
            />
          ))}
        </Focusable>
      )}
    </div>
  );
};
