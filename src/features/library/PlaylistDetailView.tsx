import { FC, MutableRefObject, useEffect, useRef, useState } from "react";
import { Focusable, TextField } from "@decky/ui";
import { isAbortError, withAbortSignal } from "../../core/coalesce";
import { stripHtmlTags } from "./DiscoveryTab";
import { FaEdit, FaMagic, FaPlay, FaThumbtack, FaTrash } from "react-icons/fa";
import { AudioBackend, OfflineDownloadItem, PinnedPlaylistItem, PlaylistItem, TrackItem } from "../../contracts/types";
import { InteractiveRow } from "../../shared/components/InteractiveRow";
import { OfflineBadge, OfflineDownloadButton, OfflineProgressBar, OfflineTogglePayload, getItemOfflineInfo } from "../../shared/components/OfflineStatusUI";
import { EmptyStateBox } from "../../shared/components/EmptyStateBox";
import { SkeletonList } from "../../shared/components/SkeletonLoader";
import { AudioFeaturesEntry, AudioFilterState, TrackFilterSortBar, TrackSortDir, filterAndSortTracks, isAudioFilterActive } from "../../shared/components/TrackFilterSortBar";
import { TrackRowItem } from "../../shared/components/TrackRowItem";
import { VirtualList, VirtualListHandle } from "../../shared/components/VirtualList";

import { PlaylistTrackSort, TrackMetaFilter, renderMetaFilterBar } from "./PlaylistsTab";

const MODAL_BACKDROP_STYLE = {
  position: "absolute" as const,
  top: 0,
  left: 0,
  right: 0,
  bottom: 38,
  background: "rgba(0,0,0,0.85)",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  zIndex: 110,
};

const MODAL_CARD_STYLE = {
  background: "#1c1c1c",
  border: "1px solid rgba(255,255,255,0.15)",
  borderRadius: 14,
  padding: 20,
  width: 380,
  maxWidth: "90%",
  display: "flex",
  flexDirection: "column" as const,
  gap: 12,
};

const PILL_BTN_STYLE = {
  padding: "8px 12px",
  borderRadius: 20,
  gap: 6,
  flexShrink: 0,
};

interface PlaylistFormPanelProps {
  title: string;
  submitLabel: string;
  initialName?: string;
  initialDescription?: string;
  onSubmit: (name: string, description: string) => Promise<void>;
  onCancel: () => void;
}

function usePlaylistFormSubmit(
  name: string,
  description: string,
  onSubmit: (name: string, description: string) => Promise<void>,
) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const submitAbortRef = useRef<AbortController | null>(null);
  useEffect(() => () => submitAbortRef.current?.abort(), []);

  const handleSubmit = async () => {
    if (!name.trim()) {
      setError("Playlist name cannot be empty. Enter a name to continue.");
      return;
    }
    submitAbortRef.current?.abort();
    const controller = new AbortController();
    submitAbortRef.current = controller;
    setError("");
    setBusy(true);
    try {
      await withAbortSignal(onSubmit(name.trim(), description.trim()), controller.signal);
    } catch (err) {
      if (controller.signal.aborted || isAbortError(err)) return;
      setError(err instanceof Error && err.message ? err.message : "Failed to save playlist. Please try again.");
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  };

  return { error, setError, busy, handleSubmit };
}

export const PlaylistFormPanel: FC<PlaylistFormPanelProps> = ({
  title,
  submitLabel,
  initialName = "",
  initialDescription = "",
  onSubmit,
  onCancel,
}) => {
  const [name, setName] = useState(initialName);
  const [description, setDescription] = useState(initialDescription);
  const { error, setError, busy, handleSubmit } = usePlaylistFormSubmit(name, description, onSubmit);

  return (
    <div
      data-testid="playlist-form-panel"
      style={{
        marginBottom: 16,
        padding: 12,
        borderRadius: 8,
        background: "rgba(255,255,255,0.06)",
        display: "flex",
        flexDirection: "column",
        gap: 8,
      }}
    >
      <div style={{ fontSize: 13, fontWeight: 700 }}>{title}</div>
      <TextField
        label="Playlist Name"
        value={name}
        onChange={(e) => {
          setName(e.target.value);
          if (error) setError("");
        }}
      />
      <TextField label="Description (Optional)" value={description} onChange={(e) => setDescription(e.target.value)} />
      {error && (
        <div data-testid="playlist-form-error" style={{ fontSize: 12, color: "#FF5555", fontWeight: 600 }}>
          {error}
        </div>
      )}
      <Focusable flow-children="horizontal" style={{ display: "flex", gap: 10, marginTop: 4 }}>
        <InteractiveRow
          onClick={() => void handleSubmit()}
          style={{ background: "var(--deckify-accent, #1DB954)", color: "#000", fontWeight: 700, padding: "8px 14px", opacity: busy ? 0.6 : 1 }}
        >
          {busy ? "Saving..." : submitLabel}
        </InteractiveRow>
        <InteractiveRow onClick={onCancel} style={{ padding: "8px 12px" }}>
          Cancel
        </InteractiveRow>
      </Focusable>
    </div>
  );
};

interface PlaylistDeleteConfirmModalProps {
  playlist: PlaylistItem;
  onConfirm: () => Promise<void>;
  onCancel: () => void;
}

export const PlaylistDeleteConfirmModal: FC<PlaylistDeleteConfirmModalProps> = ({
  playlist,
  onConfirm,
  onCancel,
}) => {
  const modalRef = useRef<HTMLDivElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const latestOnCancelRef = useRef(onCancel);
  latestOnCancelRef.current = onCancel;
  const isEditable = playlist.is_editable !== false;
  const title = isEditable ? "Delete Playlist" : "Unfollow Playlist";
  const confirmLabel = isEditable ? "Delete" : "Unfollow";
  const body = isEditable
    ? `Are you sure you want to delete "${playlist.name}"? This cannot be undone.`
    : `Unfollow "${playlist.name}" from your library?`;

  useEffect(() => {
    previousFocusRef.current = document.activeElement as HTMLElement | null;
    const el = modalRef.current;
    const handleCancel = (e: Event) => {
      e.preventDefault();
      e.stopPropagation();
      (e as unknown as { stopImmediatePropagation?: () => void }).stopImmediatePropagation?.();
      latestOnCancelRef.current();
    };
    el?.addEventListener?.("vgp_oncancel", handleCancel);
    const rafId = requestAnimationFrame(() => {
      const btn = modalRef.current?.querySelector('[data-testid="playlist-delete-cancel"]') as HTMLElement | null;
      btn?.focus?.();
    });
    return () => {
      el?.removeEventListener?.("vgp_oncancel", handleCancel);
      cancelAnimationFrame(rafId);
      previousFocusRef.current?.focus?.();
      previousFocusRef.current = null;
    };
  }, []);

  return (
    <div ref={modalRef} data-testid="playlist-delete-modal" style={MODAL_BACKDROP_STYLE}>
      <Focusable flow-children="column" style={MODAL_CARD_STYLE} onCancelButton={() => latestOnCancelRef.current()}>
        <h3 style={{ margin: 0, fontSize: 16, fontWeight: 800 }}>{title}</h3>
        <p style={{ margin: 0, fontSize: 13, opacity: 0.8, lineHeight: 1.4 }}>{body}</p>
        <Focusable flow-children="horizontal" style={{ display: "flex", gap: 10, justifyContent: "flex-end" }}>
          <InteractiveRow data-testid="playlist-delete-cancel" tabIndex={0} onClick={onCancel} style={{ padding: "8px 16px" }}>
            Cancel
          </InteractiveRow>
          <InteractiveRow
            data-testid="playlist-delete-confirm"
            onClick={() => void onConfirm()}
            style={{ padding: "8px 16px", background: "#FF5555", color: "#fff", fontWeight: 700 }}
          >
            {confirmLabel}
          </InteractiveRow>
        </Focusable>
      </Focusable>
    </div>
  );
};

const TRACK_META_CHIPS: ReadonlyArray<{ id: TrackMetaFilter; label: string }> = [
  { id: "all", label: "All" },
  { id: "liked", label: "Liked" },
];

type PlaylistDetailHeaderProps = {
  activePlaylist: PlaylistItem;
  playlistUri: string;
  trackCount: number;
  audioBackend: AudioBackend;
  mixingBusy: boolean;
  smartShuffleActive: boolean;
  smartShuffling: boolean;
  smartShuffleLabel: string;
  pinnedUris?: Set<string>;
  offlineInfo: ReturnType<typeof getItemOfflineInfo>;
  onClosePlaylist: () => void;
  onPlayTrack: (uri: string, contextUri?: string) => void;
  onSmartShuffle: () => void;
  onTogglePin?: (item: PinnedPlaylistItem) => void;
  onToggleMix: () => void;
  onToggleOfflineDownload?: (item: OfflineTogglePayload) => void;
};

function renderPlaylistTitleBlock(
  activePlaylist: PlaylistDetailHeaderProps["activePlaylist"],
  trackCount: number,
  offlineInfo: PlaylistDetailHeaderProps["offlineInfo"],
) {
  return (
    <div style={{ flex: 1, minWidth: 0, overflow: "hidden" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0 }}>
        <h2 style={{ fontSize: 20, fontWeight: 800, margin: 0, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", minWidth: 0 }}>
          {activePlaylist.name}
        </h2>
        <OfflineBadge state={offlineInfo.state} progress={offlineInfo.progress} />
      </div>
      {activePlaylist.description && (
        <div style={{ fontSize: 12, fontWeight: 400, opacity: 0.75, marginTop: 2, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
          {stripHtmlTags(activePlaylist.description)}
        </div>
      )}
      <span style={{ fontSize: 12, opacity: 0.6 }}>{trackCount} tracks</span>
    </div>
  );
}

function renderSmartShuffleButton(props: PlaylistDetailHeaderProps) {
  return (
    <InteractiveRow
      data-testid="smart-shuffle-btn"
      onClick={() => {
        if (!props.smartShuffling) props.onSmartShuffle();
      }}
      style={{
        ...PILL_BTN_STYLE,
        minHeight: 40,
        padding: "8px 14px",
        fontSize: 12,
        fontWeight: 600,
        opacity: props.smartShuffling ? 0.6 : 1,
        border: props.smartShuffleActive
          ? "1px solid var(--deckify-accent, #1DB954)"
          : "1px solid rgba(255,255,255,0.1)",
        background: props.smartShuffleActive
          ? "rgba(var(--deckify-accent-rgb, 29, 185, 84), 0.16)"
          : "var(--deckify-surface, rgba(255,255,255,0.06))",
        color: props.smartShuffleActive ? "var(--deckify-accent, #1DB954)" : "var(--deckify-text, #FFFFFF)",
      }}
    >
      <FaMagic size={11} /> {props.smartShuffleLabel}
    </InteractiveRow>
  );
}

function renderPlaylistDetailHeader(props: PlaylistDetailHeaderProps) {
  const { activePlaylist, playlistUri, trackCount, audioBackend, mixingBusy, offlineInfo } = props;
  const isPinned = Boolean(props.pinnedUris?.has(playlistUri));
  return (
    <div>
      <Focusable flow-children="horizontal" style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 10, flexWrap: "wrap" }}>
        <InteractiveRow onClick={props.onClosePlaylist} style={{ padding: "6px 12px", fontSize: 12, flexShrink: 0 }}>
          ← Back (B)
        </InteractiveRow>
        {renderPlaylistTitleBlock(activePlaylist, trackCount, offlineInfo)}
        <InteractiveRow
          onClick={() => props.onPlayTrack("", playlistUri)}
          style={{ ...PILL_BTN_STYLE, marginLeft: "auto", background: "var(--deckify-accent, #1DB954)", color: "#000", fontWeight: 700, padding: "8px 16px" }}
        >
          <FaPlay size={11} /> Play
        </InteractiveRow>
        {renderSmartShuffleButton(props)}
        {props.onToggleOfflineDownload && (
          <OfflineDownloadButton
            state={offlineInfo.state}
            progress={offlineInfo.progress}
            onClick={() =>
              props.onToggleOfflineDownload?.({
                uri: playlistUri, name: activePlaylist.name, type: "playlist",
                image_url: activePlaylist.image_url, isDownloaded: offlineInfo.state === "downloaded",
              })
            }
          />
        )}
        <InteractiveRow
          aria-label={isPinned ? "Unpin from QAM" : "Pin to QAM"}
          onClick={() => props.onTogglePin?.({ uri: playlistUri, name: activePlaylist.name, type: "playlist", image_url: activePlaylist.image_url })}
          style={{
            ...PILL_BTN_STYLE,
            background: isPinned ? "rgba(var(--deckify-accent-rgb, 29, 185, 84), 0.16)" : "rgba(255,255,255,0.08)",
            color: isPinned ? "var(--deckify-accent, #1DB954)" : "#fff",
          }}
        >
          <FaThumbtack size={12} />
        </InteractiveRow>
        {audioBackend === "spotify_client" && (
          <InteractiveRow
            onClick={props.onToggleMix}
            style={{
              ...PILL_BTN_STYLE,
              background: activePlaylist.is_mixed ? "var(--deckify-accent, #1DB954)" : "rgba(255,255,255,0.1)",
              color: activePlaylist.is_mixed ? "#000" : "#fff",
              fontWeight: 700,
              padding: "8px 14px",
            }}
          >
            <FaMagic size={11} /> {mixingBusy ? "Processing..." : activePlaylist.is_mixed ? "Mix Active" : "Enable Mix"}
          </InteractiveRow>
        )}
      </Focusable>
      {offlineInfo.state === "downloading" && <OfflineProgressBar progress={offlineInfo.progress} />}
    </div>
  );
}

function renderPlaylistManageBar(
  isEditable: boolean,
  onStartEdit: () => void,
  onRequestDelete: () => void,
) {
  return (
    <Focusable flow-children="horizontal" style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 12 }}>
      {isEditable && (
        <InteractiveRow
          data-testid="edit-playlist-details-btn"
          onClick={onStartEdit}
          style={{ padding: "8px 12px", borderRadius: 20, gap: 6, background: "rgba(255,255,255,0.08)", fontSize: 12 }}
        >
          <FaEdit size={11} /> Edit Details
        </InteractiveRow>
      )}
      <InteractiveRow
        data-testid="delete-playlist-btn"
        onClick={onRequestDelete}
        style={{ padding: "8px 12px", borderRadius: 20, gap: 6, background: "rgba(255,85,85,0.14)", color: "#FF5555", fontSize: 12 }}
      >
        <FaTrash size={11} /> {isEditable ? "Delete Playlist" : "Unfollow Playlist"}
      </InteractiveRow>
    </Focusable>
  );
}

export function useGrabWiring({
  activePlaylist,
  isTrackFilterActive,
  trackSortBy,
  stableTracks,
  grabTriggerRef,
  grabCancelRef,
  grabCommitRef,
  enterGrabMode,
  cancelGrab,
  commitGrab,
  grabbedKey,
  onGrabStateChange,
}: {
  activePlaylist: PlaylistItem | null;
  isTrackFilterActive: boolean;
  trackSortBy: PlaylistTrackSort;
  stableTracks: TrackItem[];
  grabTriggerRef?: MutableRefObject<((track: TrackItem) => void) | null>;
  grabCancelRef?: MutableRefObject<(() => boolean) | null>;
  grabCommitRef?: MutableRefObject<(() => Promise<void> | void) | null>;
  enterGrabMode: (rowKey: string) => void;
  cancelGrab: () => boolean;
  commitGrab: () => Promise<void>;
  grabbedKey: string | null;
  onGrabStateChange?: (grabbing: boolean) => void;
}) {
  useEffect(() => {
    if (grabTriggerRef) {
      grabTriggerRef.current = (track: TrackItem) => {
        if (activePlaylist?.is_editable === false || isTrackFilterActive || trackSortBy !== "custom") return;
        const match =
          stableTracks.find((item) => item === track || (track._rowKey && item._rowKey === track._rowKey)) ||
          stableTracks.find((item) => (track.uri && item.uri === track.uri) || (track.id && item.id === track.id));
        if (match?._rowKey) enterGrabMode(match._rowKey);
      };
    }
    if (grabCancelRef) grabCancelRef.current = cancelGrab;
    if (grabCommitRef) grabCommitRef.current = commitGrab;
  }, [grabTriggerRef, grabCancelRef, grabCommitRef, stableTracks, enterGrabMode, cancelGrab, commitGrab, activePlaylist, isTrackFilterActive, trackSortBy]);

  useEffect(() => {
    onGrabStateChange?.(Boolean(grabbedKey));
  }, [grabbedKey, onGrabStateChange]);
}

type PlaylistDetailViewProps = {
  activePlaylist: PlaylistItem;
  playlistUri: string;
  playlistTracks: TrackItem[];
  stableTracks: TrackItem[];
  loadingContent: boolean;
  audioBackend: AudioBackend;
  mixingBusy: boolean;
  pinnedUris?: Set<string>;
  trackFilter: string;
  trackMetaFilter: TrackMetaFilter;
  trackSortBy: PlaylistTrackSort;
  trackSortDir: TrackSortDir;
  audioFilter: AudioFilterState;
  featuresById: Record<string, AudioFeaturesEntry>;
  smartShuffleActive: boolean;
  smartShuffling: boolean;
  smartShuffleLabel: string;
  emptyFilteredLabel: string;
  resetFiltersLabel: string;
  editingPlaylist: PlaylistItem | null;
  grabbedKey: string | null;
  onTrackFilterChange: (val: string) => void;
  onTrackMetaFilterChange: (val: TrackMetaFilter) => void;
  onTrackSortChange: (val: PlaylistTrackSort) => void;
  onTrackSortDirToggle: () => void;
  onOpenAudioFilter: () => void;
  onResetAllFilters: () => void;
  onSmartShuffle: () => void;
  onClosePlaylist: () => void;
  onPlayTrack: (uri: string, contextUri?: string, allUris?: string[], startIdx?: number) => void;
  onTogglePin?: (item: PinnedPlaylistItem) => void;
  onToggleMix: () => void;
  onToggleLike: (trackId?: string) => void;
  onOpenActions: (track: TrackItem) => void;
  onFocusTrack?: (track: TrackItem) => void;
  onStartEdit: () => void;
  onCancelEdit: () => void;
  onUpdatePlaylistDetails?: (playlistId: string, name: string, description: string) => Promise<boolean>;
  onRequestDelete: () => void;
  onGamepadDirection: (e: { detail?: { button?: number }; preventDefault?: () => void; stopPropagation?: () => void }) => boolean;
  onGrabTrack: (track: TrackItem) => void;
  onCommitGrab: () => void;
  onRemovePlaylistTrack?: (playlistId: string, track: TrackItem, originalIndex: number) => Promise<void>;
  offlineDownloads?: Record<string, OfflineDownloadItem>;
  onToggleOfflineDownload?: (item: OfflineTogglePayload) => void;
  tracksListRef?: MutableRefObject<VirtualListHandle | null>;
  tracksFocusedIndex?: number;
  onTracksFocusedIndexChange?: (idx: number) => void;
  emptyHeading: string;
  emptyBody: string;
};

function renderTrackFilterEmptyState(emptyFilteredLabel: string, resetFiltersLabel: string, onResetAllFilters: () => void) {
  return (
    <div
      data-testid="track-filter-empty"
      style={{
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        gap: 12,
        textAlign: "center",
        padding: "32px 16px",
        color: "var(--deckify-text-muted, #B8BCBF)",
        fontSize: 14,
      }}
    >
      <span>{emptyFilteredLabel}</span>
      <InteractiveRow
        data-testid="playlist-filter-empty-reset"
        onClick={onResetAllFilters}
        style={{ width: "auto", minWidth: "auto", minHeight: 36, padding: "8px 16px", borderRadius: 8, background: "rgba(255,255,255,0.08)", fontSize: 12, fontWeight: 600 }}
      >
        {resetFiltersLabel}
      </InteractiveRow>
    </div>
  );
}

function computeIndexedTracks(props: PlaylistDetailViewProps, trackQuery: string) {
  const originalIndexMap = new Map<TrackItem, number>();
  props.stableTracks.forEach((t, idx) => originalIndexMap.set(t, idx));
  return filterAndSortTracks(props.stableTracks, {
    query: trackQuery,
    sortBy: props.trackSortBy,
    sortDir: props.trackSortDir,
    metaFilter: props.trackMetaFilter,
    audioFilter: props.audioFilter,
    featuresById: props.featuresById,
  /* v8 ignore start -- defensive fallback; filtered items always exist in originalIndexMap */
  }).map((t) => ({ t, originalIndex: originalIndexMap.get(t) ?? 0 }));
  /* v8 ignore stop -- end defensive fallback; filtered items always exist in originalIndexMap */
}

export function renderPlaylistDetailView(props: PlaylistDetailViewProps) {
  const { activePlaylist, trackFilter, trackMetaFilter, trackSortBy, trackSortDir, audioFilter } = props;
  const offlineInfo = getItemOfflineInfo({ ...activePlaylist, uri: props.playlistUri }, props.offlineDownloads);
  const trackQuery = trackFilter.trim().toLowerCase();
  const audioActive = isAudioFilterActive(audioFilter);
  const isTrackFilterActive = trackQuery !== "" || trackMetaFilter !== "all" || audioActive;
  const isPlaylistEditable = activePlaylist.is_editable !== false;
  const indexedTracks = computeIndexedTracks(props, trackQuery);

  return (
    <div>
      {renderPlaylistDetailHeader({
        activePlaylist, playlistUri: props.playlistUri, trackCount: props.playlistTracks.length,
        audioBackend: props.audioBackend, mixingBusy: props.mixingBusy,
        smartShuffleActive: props.smartShuffleActive, smartShuffling: props.smartShuffling,
        smartShuffleLabel: props.smartShuffleLabel, pinnedUris: props.pinnedUris,
        offlineInfo, onClosePlaylist: props.onClosePlaylist, onPlayTrack: props.onPlayTrack,
        onSmartShuffle: props.onSmartShuffle,
        onTogglePin: props.onTogglePin, onToggleMix: props.onToggleMix, onToggleOfflineDownload: props.onToggleOfflineDownload,
      })}
      {renderPlaylistManageBar(isPlaylistEditable, props.onStartEdit, props.onRequestDelete)}
      {props.editingPlaylist && isPlaylistEditable && (
        <PlaylistFormPanel
          title="Edit Playlist Details" submitLabel="Save Details" initialName={props.editingPlaylist.name}
          initialDescription={props.editingPlaylist.description || ""}
          onSubmit={async (name, description) => { await props.onUpdatePlaylistDetails?.(props.editingPlaylist!.id, name, description); props.onCancelEdit(); }}
          onCancel={props.onCancelEdit}
        />
      )}
      <TrackFilterSortBar
        query={trackFilter}
        onQueryChange={props.onTrackFilterChange}
        sortBy={trackSortBy}
        sortDir={trackSortDir}
        onSortByChange={props.onTrackSortChange}
        onSortDirToggle={props.onTrackSortDirToggle}
        onOpenAudioFilter={props.onOpenAudioFilter}
        audioFilterActive={audioActive}
        onResetAll={props.onResetAllFilters}
      />
      {renderMetaFilterBar({
        chips: TRACK_META_CHIPS, activeId: trackMetaFilter, onSelect: props.onTrackMetaFilterChange,
        testId: "track-meta-filter-bar",
        onClear: isTrackFilterActive ? props.onResetAllFilters : undefined,
      })}
      {props.loadingContent ? (
        <SkeletonList count={8} />
      ) : indexedTracks.length === 0 && isTrackFilterActive ? (
        renderTrackFilterEmptyState(props.emptyFilteredLabel, props.resetFiltersLabel, props.onResetAllFilters)
      ) : indexedTracks.length === 0 ? (
        <EmptyStateBox heading={props.emptyHeading} body={props.emptyBody} />
      ) : (
        <VirtualList
          ref={props.tracksListRef} items={indexedTracks} estimateSize={56} overscan={6} height={400}
          getItemKey={(entry, i) => entry.t._rowKey ?? entry.t.uri ?? entry.t.id ?? i}
          focusedIndex={props.tracksFocusedIndex} onFocusedIndexChange={props.onTracksFocusedIndexChange}
          onGamepadDirection={props.onGamepadDirection}
          renderItem={({ t, originalIndex }) => (
            <TrackRowItem
              track={t} index={originalIndex} contextUri={props.playlistUri} allTracks={props.playlistTracks}
              onPlayTrack={props.onPlayTrack} onToggleLike={props.onToggleLike} onOpenActions={props.onOpenActions}
              onFocus={props.onFocusTrack} hasActiveGrab={Boolean(props.grabbedKey)}
              isGrabbed={Boolean(props.grabbedKey && t._rowKey === props.grabbedKey)}
              canReorder={isPlaylistEditable && !isTrackFilterActive && trackSortBy === "custom"}
              canRemove={isPlaylistEditable} onGrabTrack={props.onGrabTrack} onCommitGrab={props.onCommitGrab}
              onRemoveTrack={(track, idx) => void props.onRemovePlaylistTrack?.(activePlaylist.id, track, idx)}
            />
          )}
        />
      )}
    </div>
  );
}
