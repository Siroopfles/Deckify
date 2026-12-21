import { Dispatch, FC, MutableRefObject, SetStateAction, useEffect, useMemo, useRef, useState } from "react";
import { toaster } from "@decky/api";
import { Focusable, TextField } from "@decky/ui";
import { isAbortError, withAbortSignal } from "../../core/coalesce";
import { rpcClient } from "../../core/rpcClient";
import { AudioFeaturesFilterModal } from "./AudioFeaturesFilterModal";
import { PlaylistCleanerModal } from "./PlaylistCleanerModal";
import { FaCheck, FaEdit, FaFolder, FaFolderOpen, FaMusic, FaPlus, FaThumbtack, FaTimes, FaTrash } from "react-icons/fa";
import { assignStableRowKeys, useGrabMoveOrder } from "../../shared/hooks/useGrabMoveOrder";
import { AudioBackend, FolderItem, OfflineDownloadItem, PinnedPlaylistItem, PlaylistItem, TrackItem } from "../../contracts/types";
import { DeckifyImage } from "../../shared/components/DeckifyImage";
import { InteractiveRow } from "../../shared/components/InteractiveRow";
import { OfflineBadge, OfflineTogglePayload, TravelModeBanner, getItemOfflineInfo } from "../../shared/components/OfflineStatusUI";
import { useTranslation } from "../../i18n";
import { EmptyStateBox } from "../../shared/components/EmptyStateBox";
import { AudioFeaturesEntry, AudioFilterState, DEFAULT_AUDIO_FILTER, TrackSortDir, TrackSortField, extractTrackId, getSessionTrackSort, isAudioFilterActive, setSessionTrackSort } from "../../shared/components/TrackFilterSortBar";
import { VirtualList } from "../../shared/components/VirtualList";
import { useVirtualListJump } from "../../shared/hooks/useVirtualListJump";

import { PlaylistDeleteConfirmModal, PlaylistFormPanel, renderPlaylistDetailView, useGrabWiring } from "./PlaylistDetailView";

export { PlaylistDeleteConfirmModal } from "./PlaylistDetailView";

export interface PlaylistsTabProps {
  folders: FolderItem[];
  allUserPlaylists: PlaylistItem[];
  activePlaylist: PlaylistItem | null;
  playlistTracks: TrackItem[];
  loadingContent: boolean;
  audioBackend: AudioBackend;
  mixingBusy: boolean;
  onOpenPlaylist: (playlist: PlaylistItem) => void;
  onClosePlaylist: () => void;
  onPlayTrack: (uri: string, contextUri?: string, allUris?: string[], startIdx?: number) => void;
  onToggleMix: () => void;
  onToggleLike: (trackId?: string) => void;
  onOpenActions: (track: TrackItem) => void;
  onFocusTrack?: (track: TrackItem) => void;
  pinnedUris?: Set<string>;
  onTogglePin?: (item: PinnedPlaylistItem) => void;
  onFocusCollection?: (item: PinnedPlaylistItem | null) => void;
  onCreatePlaylist: (name: string, description?: string) => Promise<void>;
  onCreateFolder: (name: string) => Promise<void>;
  onRenameFolder: (folderId: string, newName: string) => Promise<void>;
  onDeleteFolder: (folderId: string, folderName: string) => Promise<void>;
  onUpdatePlaylistDetails?: (playlistId: string, name: string, description: string) => Promise<boolean>;
  onDeletePlaylist?: (playlist: PlaylistItem) => Promise<boolean>;
  onReorderPlaylistTrack?: (
    ...args: [
      playlistId: string,
      fromIndex: number,
      toIndex: number,
      nextTracks: TrackItem[],
      preGrabTracks?: TrackItem[],
    ]
  ) => Promise<boolean>;
  onRemovePlaylistTrack?: (playlistId: string, track: TrackItem, originalIndex: number) => Promise<void>;
  setPlaylistTracks?: Dispatch<SetStateAction<TrackItem[]>>;
  onGrabStateChange?: (grabbing: boolean) => void;
  grabTriggerRef?: MutableRefObject<((track: TrackItem) => void) | null>;
  grabCancelRef?: MutableRefObject<(() => boolean) | null>;
  grabCommitRef?: MutableRefObject<(() => Promise<void> | void) | null>;
  onModalStateChange?: (open: boolean) => void;
  pendingEditPlaylist?: PlaylistItem | null;
  pendingDeletePlaylist?: PlaylistItem | null;
  pendingCleanPlaylist?: PlaylistItem | null;
  onClearPendingPlaylistAction?: () => void;
  onRefreshPlaylist?: (playlist: PlaylistItem) => void;
  travelModeEnabled?: boolean;
  onExitTravelMode?: () => void;
  offlineDownloads?: Record<string, OfflineDownloadItem>;
  onToggleOfflineDownload?: (item: OfflineTogglePayload) => void;
  initialFocusedIndex?: number;
  onFocusedIndexChange?: (idx: number) => void;
}

type PlaylistMetaFilter = "all" | "editable" | "followed" | "collaborative" | "pinned";

export type TrackMetaFilter = "all" | "liked";

export type PlaylistTrackSort = TrackSortField;

const OVERVIEW_META_CHIPS: ReadonlyArray<{ id: PlaylistMetaFilter; label: string }> = [
  { id: "all", label: "All" },
  { id: "editable", label: "Editable" },
  { id: "followed", label: "Followed" },
  { id: "collaborative", label: "Collaborative" },
  { id: "pinned", label: "Pinned" },
];

export function renderMetaFilterBar<T extends string>({
  chips,
  activeId,
  onSelect,
  testId,
  onClear,
}: {
  chips: ReadonlyArray<{ id: T; label: string }>;
  activeId: T;
  onSelect: (id: T) => void;
  testId: string;
  onClear?: () => void;
}) {
  return (
    <Focusable
      flow-children="horizontal"
      data-testid={testId}
      style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 10 }}
    >
      {chips.map((chip) => {
        const active = activeId === chip.id;
        return (
          <InteractiveRow
            key={chip.id}
            active={active}
            onClick={() => onSelect(chip.id)}
            style={{
              width: "auto",
              minWidth: "auto",
              minHeight: 32,
              padding: "4px 12px",
              borderRadius: 6,
              fontSize: 12,
              fontWeight: active ? 700 : 500,
              color: active ? "var(--deckify-accent, #1DB954)" : "#fff",
            }}
          >
            {chip.label}
          </InteractiveRow>
        );
      })}
      {onClear && (
        <InteractiveRow
          onClick={onClear}
          style={{
            width: "auto",
            minWidth: "auto",
            minHeight: 32,
            padding: "4px 12px",
            borderRadius: 6,
            fontSize: 12,
            color: "#ccc",
          }}
        >
          Clear
        </InteractiveRow>
      )}
    </Focusable>
  );
}

function matchesQuery(text: string | undefined, query: string): boolean {
  if (!query) return true;
  return (text || "").toLowerCase().includes(query);
}

function matchesPlaylistMeta(
  pl: PlaylistItem,
  metaFilter: PlaylistMetaFilter,
  pinnedUris?: Set<string>,
): boolean {
  if (metaFilter === "editable") return pl.is_editable !== false;
  if (metaFilter === "followed") return pl.is_editable === false;
  if (metaFilter === "collaborative") return Boolean(pl.collaborative);
  if (metaFilter === "pinned") {
    const uri = pl.uri || (pl.id ? `spotify:playlist:${pl.id}` : "");
    return Boolean(pinnedUris?.has(uri));
  }
  return true;
}

interface PlaylistFilterOptions {
  query: string;
  metaFilter: PlaylistMetaFilter;
  pinnedUris?: Set<string>;
  travelModeEnabled?: boolean;
  offlineDownloads?: Record<string, OfflineDownloadItem>;
}

function matchesPlaylist(pl: PlaylistItem, opts: PlaylistFilterOptions): boolean {
  if (opts.travelModeEnabled && getItemOfflineInfo(pl, opts.offlineDownloads).state !== "downloaded") {
    return false;
  }
  if (!matchesPlaylistMeta(pl, opts.metaFilter, opts.pinnedUris)) return false;
  if (!opts.query) return true;
  return matchesQuery(pl.name, opts.query) || matchesQuery(pl.description, opts.query) || matchesQuery(pl.owner_id, opts.query);
}

function filterFolderTree(folder: FolderItem, opts: PlaylistFilterOptions): FolderItem | null {
  if (!opts.query && opts.metaFilter === "all" && !opts.travelModeEnabled) return folder;
  if (!opts.travelModeEnabled && opts.query && opts.metaFilter === "all" && matchesQuery(folder.name, opts.query)) {
    return folder;
  }
  const matchingPlaylists = (folder.playlists || []).filter((pl) => matchesPlaylist(pl, opts));
  const matchingSubfolders = (folder.subfolders || [])
    .map((sf) => filterFolderTree(sf, opts))
    .filter((sf): sf is FolderItem => sf !== null);
  if (matchingPlaylists.length === 0 && matchingSubfolders.length === 0) return null;
  return { ...folder, playlists: matchingPlaylists, subfolders: matchingSubfolders };
}

function collectCategorizedIds(folders: FolderItem[]): Set<string> {
  const ids = new Set<string>();
  const walk = (list: FolderItem[]) => {
    for (const f of list) {
      for (const pl of f.playlists || []) ids.add(pl.id);
      if (f.subfolders) walk(f.subfolders);
    }
  };
  walk(folders);
  return ids;
}

const FolderPlaylistRow: FC<{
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

const FolderRenameInline: FC<{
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

const FolderTreeItem: FC<{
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

const OverviewHeader: FC<{
  onToggleCreatePlaylist: () => void;
  onToggleCreateFolder: () => void;
}> = ({ onToggleCreatePlaylist, onToggleCreateFolder }) => (
  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 12 }}>
    <h2 style={{ fontSize: 20, fontWeight: 800, margin: 0 }}>Folders & Playlists</h2>
    <div style={{ display: "flex", gap: 8 }}>
      <InteractiveRow
        onClick={onToggleCreatePlaylist}
        style={{ padding: "6px 12px", background: "var(--deckify-accent, #1DB954)", color: "#000", fontWeight: 700, fontSize: 12, gap: 6 }}
      >
        <FaPlus size={10} /> New Playlist
      </InteractiveRow>
      <InteractiveRow
        onClick={onToggleCreateFolder}
        style={{ padding: "6px 12px", background: "rgba(255,255,255,0.12)", color: "#fff", fontWeight: 700, fontSize: 12, gap: 6 }}
      >
        <FaPlus size={10} /> New Folder
      </InteractiveRow>
    </div>
  </div>
);

const CreateFolderBar: FC<{
  value: string;
  onChange: (val: string) => void;
  onSave: () => Promise<void>;
  onCancel: () => void;
}> = ({ value, onChange, onSave, onCancel }) => (
  <div style={{ marginBottom: 16, padding: 12, borderRadius: 8, background: "rgba(255,255,255,0.06)", display: "flex", gap: 10, alignItems: "center" }}>
    <TextField label="Folder Name" value={value} onChange={(e) => onChange(e.target.value)} />
    <InteractiveRow onClick={() => void onSave()} style={{ background: "var(--deckify-accent, #1DB954)", color: "#000", fontWeight: 700, padding: "8px 14px" }}>
      Save
    </InteractiveRow>
    <InteractiveRow onClick={onCancel} style={{ padding: "8px 12px" }}>
      Cancel
    </InteractiveRow>
  </div>
);

function useOverviewFilters(opts: {
  folders: FolderItem[];
  allUserPlaylists: PlaylistItem[];
  pinnedUris: Set<string> | undefined;
  travelModeEnabled: boolean | undefined;
  offlineDownloads: Record<string, OfflineDownloadItem> | undefined;
}) {
  const { folders, allUserPlaylists, pinnedUris, travelModeEnabled, offlineDownloads } = opts;
  const [overviewFilter, setOverviewFilter] = useState("");
  const [overviewMetaFilter, setOverviewMetaFilter] = useState<PlaylistMetaFilter>("all");
  const overviewQuery = overviewFilter.trim().toLowerCase();
  const isOverviewFiltered = overviewQuery !== "" || overviewMetaFilter !== "all";
  const filterOpts: PlaylistFilterOptions = useMemo(
    () => ({ query: overviewQuery, metaFilter: overviewMetaFilter, pinnedUris, travelModeEnabled, offlineDownloads }),
    [overviewQuery, overviewMetaFilter, pinnedUris, travelModeEnabled, offlineDownloads],
  );
  const categorizedIds = useMemo(() => collectCategorizedIds(folders), [folders]);
  const filteredFolders = useMemo(
    () => folders.map((f) => filterFolderTree(f, filterOpts)).filter((f): f is FolderItem => f !== null),
    [folders, filterOpts],
  );
  const uncategorized = useMemo(
    () => allUserPlaylists.filter((pl) => !categorizedIds.has(pl.id) && matchesPlaylist(pl, filterOpts)),
    [allUserPlaylists, categorizedIds, filterOpts],
  );
  return { overviewFilter, setOverviewFilter, overviewMetaFilter, setOverviewMetaFilter, isOverviewFiltered, filteredFolders, uncategorized };
}

const PlaylistsOverview: FC<{
  folders: FolderItem[];
  allUserPlaylists: PlaylistItem[];
  pinnedUris?: Set<string>;
  editingPlaylist: PlaylistItem | null;
  travelModeEnabled?: boolean;
  offlineDownloads?: Record<string, OfflineDownloadItem>;
  onClearEditing: () => void;
  onCreatePlaylist: (name: string, description?: string) => Promise<void>;
  onUpdatePlaylistDetails?: (playlistId: string, name: string, description: string) => Promise<boolean>;
  onCreateFolder: (name: string) => Promise<void>;
  onRenameFolder: (folderId: string, newName: string) => Promise<void>;
  onDeleteFolder: (folderId: string, folderName: string) => Promise<void>;
  onOpenPlaylist: (playlist: PlaylistItem) => void;
  onFocusTrack?: (track: TrackItem) => void;
  onFocusCollection?: (item: PinnedPlaylistItem | null) => void;
  initialFocusedIndex?: number;
  onFocusedIndexChange?: (idx: number) => void;
  emptyHeading: string;
  emptyBody: string;
}> = (props) => {
  const [expandedFolderIds, setExpandedFolderIds] = useState<Set<string>>(new Set());
  const [creatingPlaylist, setCreatingPlaylist] = useState(false);
  const [creatingFolder, setCreatingFolder] = useState(false);
  const [newFolderName, setNewFolderName] = useState("");
  const [renamingFolderId, setRenamingFolderId] = useState<string | null>(null);
  const [renameFolderName, setRenameFolderName] = useState("");
  const filters = useOverviewFilters({
    folders: props.folders,
    allUserPlaylists: props.allUserPlaylists,
    pinnedUris: props.pinnedUris,
    travelModeEnabled: props.travelModeEnabled,
    offlineDownloads: props.offlineDownloads,
  });

  const toggleFolder = (id: string) =>
    setExpandedFolderIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  return (
    <div>
      <OverviewHeader onToggleCreatePlaylist={() => setCreatingPlaylist((v) => !v)} onToggleCreateFolder={() => setCreatingFolder((v) => !v)} />
      <div style={{ marginBottom: 8 }}>
        <TextField label="Filter playlists & folders" value={filters.overviewFilter} onChange={(e) => filters.setOverviewFilter(e.target.value)} />
      </div>
      {renderMetaFilterBar({
        chips: OVERVIEW_META_CHIPS,
        activeId: filters.overviewMetaFilter,
        onSelect: filters.setOverviewMetaFilter,
        testId: "overview-meta-filter-bar",
        onClear: filters.isOverviewFiltered
          ? () => { filters.setOverviewFilter(""); filters.setOverviewMetaFilter("all"); }
          : undefined,
      })}
      {creatingPlaylist && (
        <PlaylistFormPanel
          title="New Playlist" submitLabel="Create"
          onSubmit={async (name, description) => { await props.onCreatePlaylist(name, description); setCreatingPlaylist(false); }}
          onCancel={() => setCreatingPlaylist(false)}
        />
      )}
      {props.editingPlaylist && (
        <PlaylistFormPanel
          title={`Edit "${props.editingPlaylist.name}"`} submitLabel="Save Details"
          initialName={props.editingPlaylist.name} initialDescription={props.editingPlaylist.description || ""}
          onSubmit={async (name, description) => { await props.onUpdatePlaylistDetails?.(props.editingPlaylist!.id, name, description); props.onClearEditing(); }}
          onCancel={props.onClearEditing}
        />
      )}
      {creatingFolder && (
        <CreateFolderBar
          value={newFolderName} onChange={setNewFolderName}
          onSave={async () => { if (!newFolderName.trim()) return; await props.onCreateFolder(newFolderName.trim()); setNewFolderName(""); setCreatingFolder(false); }}
          onCancel={() => setCreatingFolder(false)}
        />
      )}
      <OverviewLists
        filteredFolders={filters.filteredFolders} uncategorized={filters.uncategorized}
        overviewFilter={filters.overviewFilter} isOverviewFiltered={filters.isOverviewFiltered}
        travelModeEnabled={props.travelModeEnabled} offlineDownloads={props.offlineDownloads}
        expandedFolderIds={expandedFolderIds} renamingFolderId={renamingFolderId} renameFolderName={renameFolderName} pinnedUris={props.pinnedUris}
        onToggleFolder={toggleFolder}
        onStartRename={(id, name) => { setRenamingFolderId(id); setRenameFolderName(name); }}
        onChangeRename={setRenameFolderName}
        onConfirmRename={async (id) => { if (renameFolderName.trim()) await props.onRenameFolder(id, renameFolderName.trim()); setRenamingFolderId(null); }}
        onCancelRename={() => setRenamingFolderId(null)}
        onDeleteFolder={props.onDeleteFolder} onOpenPlaylist={props.onOpenPlaylist} onFocusTrack={props.onFocusTrack} onFocusCollection={props.onFocusCollection}
        initialFocusedIndex={props.initialFocusedIndex} onFocusedIndexChange={props.onFocusedIndexChange}
        emptyHeading={props.emptyHeading} emptyBody={props.emptyBody}
      />
    </div>
  );
};

type OverviewEntry =
  | { kind: "folder"; folder: FolderItem; _rowKey: string; label: string }
  | { kind: "header"; count: number; _rowKey: string; label: string }
  | { kind: "playlist"; pl: PlaylistItem; _rowKey: string; label: string };

function buildOverviewEntries(filteredFolders: FolderItem[], uncategorized: PlaylistItem[]): OverviewEntry[] {
  return [
    ...filteredFolders.map((folder) => ({ kind: "folder" as const, folder, _rowKey: `folder:${folder.id}`, label: folder.name || "" })),
    ...(uncategorized.length > 0
      ? [
          { kind: "header" as const, count: uncategorized.length, _rowKey: "uncategorized-header", label: "Uncategorized Playlists" },
          ...uncategorized.map((pl) => ({ kind: "playlist" as const, pl, _rowKey: `pl:${pl.uri || pl.id}`, label: pl.name || "" })),
        ]
      : []),
  ];
}

const OverviewLists: FC<{
  filteredFolders: FolderItem[];
  uncategorized: PlaylistItem[];
  overviewFilter: string;
  isOverviewFiltered: boolean;
  travelModeEnabled?: boolean;
  offlineDownloads?: Record<string, OfflineDownloadItem>;
  expandedFolderIds: Set<string>;
  renamingFolderId: string | null;
  renameFolderName: string;
  pinnedUris?: Set<string>;
  onToggleFolder: (id: string) => void;
  onStartRename: (id: string, name: string) => void;
  onChangeRename: (val: string) => void;
  onConfirmRename: (id: string) => Promise<void>;
  onCancelRename: () => void;
  onDeleteFolder: (id: string, name: string) => Promise<void>;
  onOpenPlaylist: (pl: PlaylistItem) => void;
  onFocusTrack?: (track: TrackItem) => void;
  onFocusCollection?: (item: PinnedPlaylistItem | null) => void;
  initialFocusedIndex?: number;
  onFocusedIndexChange?: (idx: number) => void;
  emptyHeading: string;
  emptyBody: string;
}> = (props) => {
  const overviewEntries = buildOverviewEntries(props.filteredFolders, props.uncategorized);
  const overviewJump = useVirtualListJump({
    labels: overviewEntries.map((e) => e.label),
    enabled: overviewEntries.length > 0,
    initialFocusedIndex: props.initialFocusedIndex,
    onFocusedIndexChange: props.onFocusedIndexChange,
  });

  if (props.travelModeEnabled && overviewEntries.length === 0) {
    return (
      <div data-testid="travel-mode-empty" style={{ textAlign: "center", padding: "32px 16px", opacity: 0.7, fontSize: 13 }}>
        <div style={{ fontWeight: 700, marginBottom: 4 }}>No offline downloads yet</div>
        <div style={{ fontSize: 12, opacity: 0.75 }}>
          Switch to Official Spotify Client and select &quot;Download for Offline&quot; on any playlist, album, or podcast episode to listen without Wi-Fi.
        </div>
      </div>
    );
  }
  if (!props.travelModeEnabled && props.isOverviewFiltered && overviewEntries.length === 0) {
    return (
      <div data-testid="overview-filter-empty" style={{ textAlign: "center", padding: "32px 16px", opacity: 0.6, fontSize: 13 }}>
        No playlists or folders match{props.overviewFilter.trim() ? ` "${props.overviewFilter.trim()}"` : " this filter"}. Clear the filter to view all playlists.
      </div>
    );
  }

  return (
    <VirtualList
      ref={overviewJump.virtualListRef} items={overviewEntries} estimateSize={56} overscan={6} height={400}
      getItemKey={(entry, i) => entry._rowKey ?? i}
      focusedIndex={overviewJump.focusedIndex} onFocusedIndexChange={overviewJump.handleFocusedIndexChange}
      emptyState={<EmptyStateBox heading={props.emptyHeading} body={props.emptyBody} />}
      renderItem={(entry) => {
        if (entry.kind === "folder") {
          const f = entry.folder;
          return (
            <FolderTreeItem
              folder={f} depth={0}
              isOpen={props.expandedFolderIds.has(f.id) || props.isOverviewFiltered || Boolean(props.travelModeEnabled)}
              isRenaming={props.renamingFolderId === f.id} renameFolderName={props.renameFolderName}
              pinnedUris={props.pinnedUris} offlineDownloads={props.offlineDownloads}
              expandedFolderIds={props.expandedFolderIds} isOverviewFiltered={props.isOverviewFiltered}
              renamingFolderId={props.renamingFolderId} onToggleFolder={props.onToggleFolder}
              onStartRename={props.onStartRename} onChangeRename={props.onChangeRename}
              onConfirmRename={props.onConfirmRename} onCancelRename={props.onCancelRename}
              onDeleteFolder={props.onDeleteFolder} onOpenPlaylist={props.onOpenPlaylist}
              onFocusTrack={props.onFocusTrack} onFocusCollection={props.onFocusCollection}
            />
          );
        }
        if (entry.kind === "header") {
          return (
            <div style={{ marginTop: 14, fontSize: 12, fontWeight: 700, opacity: 0.5, textTransform: "uppercase", marginBottom: 6, letterSpacing: 0.8 }}>
              Uncategorized Playlists ({entry.count})
            </div>
          );
        }
        return (
          <FolderPlaylistRow
            pl={entry.pl} pinnedUris={props.pinnedUris} offlineDownloads={props.offlineDownloads}
            onOpenPlaylist={props.onOpenPlaylist} onFocusTrack={props.onFocusTrack} onFocusCollection={props.onFocusCollection}
          />
        );
      }}
    />
  );
};

function usePendingPlaylistEffects({
  activePlaylistId,
  pendingEditPlaylist,
  pendingDeletePlaylist,
  pendingCleanPlaylist,
  onClearPendingPlaylistAction,
  onModalStateChange,
  confirmDeletePlaylist,
  cleanerPlaylist,
  audioFilterModalOpen,
  setEditingPlaylist,
  setConfirmDeletePlaylist,
  setCleanerPlaylist,
  setTrackFilter,
  setTrackMetaFilter,
  setAudioFilter,
}: {
  activePlaylistId?: string;
  pendingEditPlaylist?: PlaylistItem | null;
  pendingDeletePlaylist?: PlaylistItem | null;
  pendingCleanPlaylist?: PlaylistItem | null;
  onClearPendingPlaylistAction?: () => void;
  onModalStateChange?: (open: boolean) => void;
  confirmDeletePlaylist: PlaylistItem | null;
  cleanerPlaylist: PlaylistItem | null;
  audioFilterModalOpen: boolean;
  setEditingPlaylist: Dispatch<SetStateAction<PlaylistItem | null>>;
  setConfirmDeletePlaylist: Dispatch<SetStateAction<PlaylistItem | null>>;
  setCleanerPlaylist: Dispatch<SetStateAction<PlaylistItem | null>>;
  setTrackFilter: Dispatch<SetStateAction<string>>;
  setTrackMetaFilter: Dispatch<SetStateAction<TrackMetaFilter>>;
  setAudioFilter: Dispatch<SetStateAction<AudioFilterState>>;
}) {
  useEffect(() => {
    if (pendingEditPlaylist && pendingEditPlaylist.is_editable !== false) {
      setEditingPlaylist(pendingEditPlaylist);
      onClearPendingPlaylistAction?.();
    }
  }, [pendingEditPlaylist, onClearPendingPlaylistAction, setEditingPlaylist]);

  useEffect(() => {
    if (pendingDeletePlaylist) {
      setConfirmDeletePlaylist(pendingDeletePlaylist);
      onClearPendingPlaylistAction?.();
    }
  }, [pendingDeletePlaylist, onClearPendingPlaylistAction, setConfirmDeletePlaylist]);

  useEffect(() => {
    if (pendingCleanPlaylist && pendingCleanPlaylist.is_editable === true) {
      setCleanerPlaylist(pendingCleanPlaylist);
      onClearPendingPlaylistAction?.();
    }
  }, [pendingCleanPlaylist, onClearPendingPlaylistAction, setCleanerPlaylist]);

  useEffect(() => {
    onModalStateChange?.(Boolean(confirmDeletePlaylist || cleanerPlaylist || audioFilterModalOpen));
  }, [confirmDeletePlaylist, cleanerPlaylist, audioFilterModalOpen, onModalStateChange]);

  // D-07: Reset search text & filters when switching playlists while PRESERVING session sort order & direction.
  useEffect(() => {
    setTrackFilter("");
    setTrackMetaFilter("all");
    setAudioFilter(DEFAULT_AUDIO_FILTER);
    setEditingPlaylist(null);
  }, [activePlaylistId, setTrackFilter, setTrackMetaFilter, setAudioFilter, setEditingPlaylist]);
}

function usePlaylistSortState() {
  const [trackSortBy, setTrackSortByState] = useState<PlaylistTrackSort>(() => getSessionTrackSort().sortBy);
  const [trackSortDir, setTrackSortDirState] = useState<TrackSortDir>(() => getSessionTrackSort().sortDir);
  const setTrackSortBy = (next: PlaylistTrackSort) => {
    setSessionTrackSort({ sortBy: next });
    setTrackSortByState(next);
  };
  const toggleTrackSortDir = () => {
    setTrackSortDirState((prev) => {
      const next: TrackSortDir = prev === "asc" ? "desc" : "asc";
      setSessionTrackSort({ sortDir: next });
      return next;
    });
  };
  return { trackSortBy, trackSortDir, setTrackSortBy, toggleTrackSortDir };
}

function useTabAbortController(activePlaylistId?: string, onReset?: () => void) {
  const tabAbortRef = useRef<AbortController | null>(null);
  useEffect(() => {
    tabAbortRef.current?.abort();
    const controller = new AbortController();
    tabAbortRef.current = controller;
    onReset?.();
    return () => controller.abort();
  }, [activePlaylistId]); // eslint-disable-line react-hooks/exhaustive-deps
  return tabAbortRef;
}

async function deletePlaylistWithAbort(opts: {
  confirmDeletePlaylist: PlaylistItem | null;
  onDeletePlaylist?: PlaylistsTabProps["onDeletePlaylist"];
  signal?: AbortSignal;
  onCleared: () => void;
}) {
  const { confirmDeletePlaylist, onDeletePlaylist, signal, onCleared } = opts;
  if (!confirmDeletePlaylist) return;
  try {
    if (onDeletePlaylist) await withAbortSignal(Promise.resolve(onDeletePlaylist(confirmDeletePlaylist)), signal);
    if (!signal?.aborted) onCleared();
  } catch (err) {
    if (signal?.aborted || isAbortError(err)) return;
    console.error("[Deckify PlaylistsTab] delete playlist failed:", err);
    toaster.toast({
      title: "Deckify",
      body: err instanceof Error && err.message ? err.message : "Failed to delete playlist. Please try again.",
      duration: 3500,
    });
  }
}

function usePlaylistsTabState(props: PlaylistsTabProps) {
  const { activePlaylist, playlistTracks } = props;
  const [editingPlaylist, setEditingPlaylist] = useState<PlaylistItem | null>(null);
  const [confirmDeletePlaylist, setConfirmDeletePlaylist] = useState<PlaylistItem | null>(null);
  const [cleanerPlaylist, setCleanerPlaylist] = useState<PlaylistItem | null>(null);
  const [trackFilter, setTrackFilter] = useState("");
  const [trackMetaFilter, setTrackMetaFilter] = useState<TrackMetaFilter>("all");
  const { trackSortBy, trackSortDir, setTrackSortBy, toggleTrackSortDir } = usePlaylistSortState();
  const [audioFilter, setAudioFilter] = useState<AudioFilterState>(DEFAULT_AUDIO_FILTER);
  const [audioFilterModalOpen, setAudioFilterModalOpen] = useState(false);
  const [featuresById, setFeaturesById] = useState<Record<string, AudioFeaturesEntry>>({});
  const [featuresCachedCount, setFeaturesCachedCount] = useState(0);
  const [smartShuffling, setSmartShuffling] = useState(false);
  const [smartShuffleActive, setSmartShuffleActive] = useState(false);
  const tabAbortRef = useTabAbortController(activePlaylist?.id, () => {
    setSmartShuffling(false);
    setSmartShuffleActive(false);
  });

  const stableTracks = useMemo(() => assignStableRowKeys(playlistTracks, "pl"), [playlistTracks]);
  const grab = useGrabMoveOrder({
    items: stableTracks, setItems: props.setPlaylistTracks,
    onCommit: (fromIndex, toIndex, nextTracks, preGrabSnapshot) =>
      !activePlaylist || !props.onReorderPlaylistTrack ? true : props.onReorderPlaylistTrack(activePlaylist.id, fromIndex, toIndex, nextTracks, preGrabSnapshot),
  });
  useGrabWiring({
    activePlaylist, isTrackFilterActive: trackFilter.trim() !== "" || trackMetaFilter !== "all" || isAudioFilterActive(audioFilter),
    trackSortBy, stableTracks, grabTriggerRef: props.grabTriggerRef, grabCancelRef: props.grabCancelRef,
    grabCommitRef: props.grabCommitRef, enterGrabMode: grab.enterGrabMode, cancelGrab: grab.cancelGrab,
    commitGrab: grab.commitGrab, grabbedKey: grab.grabbedKey, onGrabStateChange: props.onGrabStateChange,
  });
  const tracksJump = useVirtualListJump({
    labels: stableTracks.map((tr) => tr.name || ""),
    enabled: Boolean(activePlaylist) && !props.loadingContent && !grab.grabbedKey,
    initialFocusedIndex: props.initialFocusedIndex, onFocusedIndexChange: props.onFocusedIndexChange,
  });
  usePendingPlaylistEffects({
    activePlaylistId: activePlaylist?.id, pendingEditPlaylist: props.pendingEditPlaylist,
    pendingDeletePlaylist: props.pendingDeletePlaylist, pendingCleanPlaylist: props.pendingCleanPlaylist,
    onClearPendingPlaylistAction: props.onClearPendingPlaylistAction,
    onModalStateChange: props.onModalStateChange, confirmDeletePlaylist, cleanerPlaylist, audioFilterModalOpen,
    setEditingPlaylist, setConfirmDeletePlaylist, setCleanerPlaylist, setTrackFilter, setTrackMetaFilter, setAudioFilter,
  });

  const handleOpenAudioFilter = () => {
    setAudioFilterModalOpen(true);
    const ids = stableTracks.map(extractTrackId).filter(Boolean);
    if (ids.length === 0) return;
    void rpcClient
      .getAudioFeatures(ids)
      .then((res) => {
        if (!res?.ok || !res.features || typeof res.features !== "object") return;
        const map = res.features as Record<string, AudioFeaturesEntry>;
        setFeaturesById(map);
        setFeaturesCachedCount(Number(res.cached_count ?? Object.keys(map).length));
      })
      .catch(() => {
        // Graceful degradation per D-09
      });
  };

  const handleResetAllFilters = () => {
    setTrackFilter("");
    setTrackMetaFilter("all");
    setAudioFilter(DEFAULT_AUDIO_FILTER);
  };

  const handleConfirmDelete = () =>
    deletePlaylistWithAbort({
      confirmDeletePlaylist,
      onDeletePlaylist: props.onDeletePlaylist,
      signal: tabAbortRef.current?.signal,
      onCleared: () => setConfirmDeletePlaylist(null),
    });

  return {
    editingPlaylist, setEditingPlaylist, confirmDeletePlaylist, setConfirmDeletePlaylist,
    cleanerPlaylist, setCleanerPlaylist,
    trackFilter, setTrackFilter, trackMetaFilter, setTrackMetaFilter,
    trackSortBy, setTrackSortBy, trackSortDir, toggleTrackSortDir,
    audioFilter, setAudioFilter, audioFilterModalOpen, setAudioFilterModalOpen,
    featuresById, featuresCachedCount, handleOpenAudioFilter, handleResetAllFilters,
    smartShuffling, setSmartShuffling, smartShuffleActive, setSmartShuffleActive,
    stableTracks, grab, tracksJump, handleConfirmDelete, tabAbortRef,
  };
}

async function runPlaylistSmartShuffle(opts: {
  activePlaylist: PlaylistItem | null;
  playlistTracks: TrackItem[];
  smartShuffling: boolean;
  signal?: AbortSignal;
  setSmartShuffling: (v: boolean) => void;
  setSmartShuffleActive: (v: boolean) => void;
  t: ReturnType<typeof useTranslation>["t"];
}) {
  const { activePlaylist, playlistTracks, smartShuffling, signal, setSmartShuffling, setSmartShuffleActive, t } = opts;
  if (!activePlaylist || smartShuffling) return;
  setSmartShuffling(true);
  try {
    const uris = playlistTracks.map((tr) => tr.uri).filter((u): u is string => Boolean(u));
    const res = await rpcClient.smartShufflePlaylist(activePlaylist.id, uris, 86400, true);
    if (signal?.aborted) return;
    if (res?.ok) {
      setSmartShuffleActive(true);
      toaster.toast({
        title: "Deckify",
        body: res.used_fallback ? t("smartShuffle.fallbackToast") : t("smartShuffle.activeToast"),
        duration: 3500,
      });
    }
  } catch (err) {
    if (signal?.aborted) return;
    console.debug("[Deckify PlaylistsTab] smart shuffle failed:", err);
  } finally {
    if (!signal?.aborted) setSmartShuffling(false);
  }
}

export const PlaylistsTab: FC<PlaylistsTabProps> = (props) => {
  const { activePlaylist, playlistTracks, folders, allUserPlaylists } = props;
  const { t } = useTranslation();
  const s = usePlaylistsTabState(props);
  const playlistUri = activePlaylist ? activePlaylist.uri || (activePlaylist.id ? `spotify:playlist:${activePlaylist.id}` : "") : "";

  const handleSmartShuffle = () =>
    runPlaylistSmartShuffle({
      activePlaylist, playlistTracks, smartShuffling: s.smartShuffling, signal: s.tabAbortRef.current?.signal,
      setSmartShuffling: s.setSmartShuffling, setSmartShuffleActive: s.setSmartShuffleActive, t,
    });

  return (
    <div>
      {props.travelModeEnabled && <TravelModeBanner onExitTravelMode={props.onExitTravelMode} />}
      {!activePlaylist ? (
        <PlaylistsOverview
          folders={folders} allUserPlaylists={allUserPlaylists} pinnedUris={props.pinnedUris}
          editingPlaylist={s.editingPlaylist} onClearEditing={() => s.setEditingPlaylist(null)}
          travelModeEnabled={props.travelModeEnabled} offlineDownloads={props.offlineDownloads}
          onCreatePlaylist={props.onCreatePlaylist} onUpdatePlaylistDetails={props.onUpdatePlaylistDetails}
          onCreateFolder={props.onCreateFolder} onRenameFolder={props.onRenameFolder}
          onDeleteFolder={props.onDeleteFolder} onOpenPlaylist={props.onOpenPlaylist}
          onFocusTrack={props.onFocusTrack} onFocusCollection={props.onFocusCollection}
          initialFocusedIndex={props.initialFocusedIndex} onFocusedIndexChange={props.onFocusedIndexChange}
          emptyHeading={t("common.nothingHereYet")} emptyBody={t("common.emptyBody")}
        />
      ) : (
        renderPlaylistDetailView({
          activePlaylist, playlistUri, playlistTracks, stableTracks: s.stableTracks,
          loadingContent: props.loadingContent, audioBackend: props.audioBackend, mixingBusy: props.mixingBusy,
          pinnedUris: props.pinnedUris, trackFilter: s.trackFilter, trackMetaFilter: s.trackMetaFilter,
          trackSortBy: s.trackSortBy, trackSortDir: s.trackSortDir,
          audioFilter: s.audioFilter, featuresById: s.featuresById,
          smartShuffleActive: s.smartShuffleActive, smartShuffling: s.smartShuffling,
          smartShuffleLabel: t("smartShuffle.label"),
          emptyFilteredLabel: t("playlistFilter.emptyFiltered"),
          resetFiltersLabel: t("playlistFilter.resetFilters"),
          editingPlaylist: s.editingPlaylist, grabbedKey: s.grab.grabbedKey,
          onTrackFilterChange: s.setTrackFilter, onTrackMetaFilterChange: s.setTrackMetaFilter,
          onTrackSortChange: s.setTrackSortBy, onTrackSortDirToggle: s.toggleTrackSortDir,
          onOpenAudioFilter: s.handleOpenAudioFilter, onResetAllFilters: s.handleResetAllFilters,
          onSmartShuffle: () => void handleSmartShuffle(),
          onClosePlaylist: props.onClosePlaylist, onPlayTrack: props.onPlayTrack, onTogglePin: props.onTogglePin,
          onToggleMix: props.onToggleMix, onToggleLike: props.onToggleLike, onOpenActions: props.onOpenActions,
          onFocusTrack: props.onFocusTrack, onStartEdit: () => s.setEditingPlaylist(activePlaylist),
          onCancelEdit: () => s.setEditingPlaylist(null), onUpdatePlaylistDetails: props.onUpdatePlaylistDetails,
          onRequestDelete: () => s.setConfirmDeletePlaylist(activePlaylist),
          onGamepadDirection: s.grab.handleGamepadDirection,
          onGrabTrack: (track) => (s.grab.grabbedKey === track._rowKey ? void s.grab.commitGrab() : s.grab.enterGrabMode(track._rowKey || "")),
          onCommitGrab: () => { void s.grab.commitGrab(); },
          onRemovePlaylistTrack: props.onRemovePlaylistTrack, offlineDownloads: props.offlineDownloads,
          onToggleOfflineDownload: props.onToggleOfflineDownload, tracksListRef: s.tracksJump.virtualListRef,
          tracksFocusedIndex: s.tracksJump.focusedIndex, onTracksFocusedIndexChange: s.tracksJump.handleFocusedIndexChange,
          emptyHeading: t("common.nothingHereYet"), emptyBody: t("common.emptyBody"),
        })
      )}
      {s.confirmDeletePlaylist && (
        <PlaylistDeleteConfirmModal playlist={s.confirmDeletePlaylist} onConfirm={s.handleConfirmDelete} onCancel={() => s.setConfirmDeletePlaylist(null)} />
      )}
      {s.cleanerPlaylist && (
        <PlaylistCleanerModal
          playlistId={s.cleanerPlaylist.id}
          playlistName={s.cleanerPlaylist.name}
          onClose={() => s.setCleanerPlaylist(null)}
          onCleaned={() => props.onRefreshPlaylist?.(s.cleanerPlaylist!)}
        />
      )}
      {s.audioFilterModalOpen && (
        <AudioFeaturesFilterModal
          value={s.audioFilter}
          cachedCount={s.featuresCachedCount}
          totalCount={s.stableTracks.length}
          onApply={s.setAudioFilter}
          onClose={() => s.setAudioFilterModalOpen(false)}
        />
      )}
    </div>
  );
};
