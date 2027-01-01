import { useState, useEffect, useRef, useMemo } from "react";
import { AlbumItem, ArtistItem, EpisodeItem, FolderItem, JamSessionStatus, OfflineDownloadItem, PinnedPlaylistItem, PlaylistItem, SearchFilterTab, SearchResults, ShowItem, SyncedLine, TrackItem, StatusResponse, TvLayoutOverride, ViewMode, ALL_MODES, isFeatureActive } from "../../contracts/types";
import { useFeatureStatuses } from "../../shared/hooks/useFeatureStatuses";
import { usePlaybackStatus } from "../../shared/hooks/usePlaybackStatus";
import { CollectionActionItem } from "../../shared/components/CollectionActionModal";
import { FolderPickerModal, movePlaylistToFolder } from "../../shared/components/FolderPickerModal";
import { OnboardingWizardModal, type OnboardingAudioQuality, type OnboardingEngine } from "../../features/onboarding/OnboardingWizardModal";

import { NowPlayingTab } from "../../features/playback/NowPlayingTab";
import { LyricsTab } from "../../features/playback/LyricsTab";
import { DiscoveryTab } from "../../features/library/DiscoveryTab";
import { PlaylistsTab } from "../../features/library/PlaylistsTab";
import { LikedSongsTab } from "../../features/library/LikedSongsTab";
import { AlbumsTab } from "../../features/library/AlbumsTab";
import { ArtistsTab } from "../../features/library/ArtistsTab";
import { RecentTab } from "../../features/library/RecentTab";
import { PodcastsTab } from "../../features/library/PodcastsTab";
import { LocalMusicTab } from "../../features/local/LocalMusicTab";
import { StatsTab } from "../../features/stats/StatsTab";
import { setLastSettingsCategory } from "../../features/settings/settingsRegistry";
import { SearchTab } from "../../features/library/SearchTab";
import { QueueTab } from "../../features/playback/QueueTab";
import { DevicesTab } from "../../features/playback/DevicesTab";
import { SoundtracksTab } from "../../features/soundtracks/SoundtracksTab";
import { SettingsTab } from "../../features/settings/SettingsTab";

import { resolveTvModeActive, shouldAutoShowOnboarding } from "./modalDataHelpers";
import { computeLegendItems, useModalEngineSwitchFocusEffect, useModalInitialModeEffect } from "./modalChordHandlers";
import type { useModalNavRuntime } from "./modalChordHandlers";
import type { useModalActionsRuntime, useModalDataRuntime, useModalLyricsTvRuntime } from "./modalDrilldowns";
import { renderCollectionActionOverlay, renderJamQrOverlay, renderModalActionLegend, renderModalEngineSwitchDialog, renderModalMainLayout, renderModalPillsOverlay, renderModalShellRoot, renderTrackActionOverlay, renderTvSplitSection, shouldShowTravelPill } from "./modalOverlays";
import { useModalCoreRefs } from "./modalCoreHooks";

function renderModalMediaTabs(
  mode: ViewMode,
  props: {
    nowPlaying: React.ComponentProps<typeof NowPlayingTab>;
    lyrics: React.ComponentProps<typeof LyricsTab>;
    discovery: React.ComponentProps<typeof DiscoveryTab>;
  },
): React.ReactNode {
  if (mode === "now_playing") return <NowPlayingTab {...props.nowPlaying} />;
  if (mode === "lyrics") return <LyricsTab {...props.lyrics} />;
  if (mode === "discovery") return <DiscoveryTab {...props.discovery} />;
  return null;
}

function renderModalPlaylistLikedTabs(
  mode: ViewMode,
  props: {
    playlists: React.ComponentProps<typeof PlaylistsTab>;
    liked: React.ComponentProps<typeof LikedSongsTab>;
  },
): React.ReactNode {
  if (mode === "playlists") return <PlaylistsTab {...props.playlists} />;
  if (mode === "liked") return <LikedSongsTab {...props.liked} />;
  return null;
}

function renderModalCatalogTabs(
  mode: ViewMode,
  statsActive: boolean,
  props: {
    albums: React.ComponentProps<typeof AlbumsTab>;
    artists: React.ComponentProps<typeof ArtistsTab>;
    recent: React.ComponentProps<typeof RecentTab>;
    episodes: React.ComponentProps<typeof PodcastsTab>;
    local: React.ComponentProps<typeof LocalMusicTab>;
    stats: React.ComponentProps<typeof StatsTab>;
  },
): React.ReactNode {
  if (mode === "albums") return <AlbumsTab {...props.albums} />;
  if (mode === "artists") return <ArtistsTab {...props.artists} />;
  if (mode === "recent") return <RecentTab {...props.recent} />;
  if (mode === "episodes") return <PodcastsTab {...props.episodes} />;
  if (mode === "local") return <LocalMusicTab {...props.local} />;
  if (mode === "stats" && statsActive) return <StatsTab {...props.stats} />;
  return null;
}

function renderModalToolTabs(
  mode: ViewMode,
  soundtracksActive: boolean,
  props: {
    search: React.ComponentProps<typeof SearchTab>;
    queue: React.ComponentProps<typeof QueueTab>;
    devices: React.ComponentProps<typeof DevicesTab>;
    soundtracks: React.ComponentProps<typeof SoundtracksTab>;
    engine: React.ComponentProps<typeof SettingsTab>;
  },
): React.ReactNode {
  if (mode === "search") return <SearchTab {...props.search} />;
  if (mode === "queue") return <QueueTab {...props.queue} />;
  if (mode === "devices") return <DevicesTab {...props.devices} />;
  if (mode === "soundtracks" && soundtracksActive) return <SoundtracksTab {...props.soundtracks} />;
  if (mode === "engine") return <SettingsTab {...props.engine} />;
  return null;
}

interface ModalBundle {
  closeModal?: () => void;
  core: ReturnType<typeof useModalCoreState>;
  data: ReturnType<typeof useModalDataRuntime>;
  lyrTv: ReturnType<typeof useModalLyricsTvRuntime>;
  act: ReturnType<typeof useModalActionsRuntime>;
  navRt: ReturnType<typeof useModalNavRuntime>;
}

function readTranslationScale(settings: { lyrics_translation_scale?: unknown } | undefined): number {
  const raw = Number(settings?.lyrics_translation_scale ?? 1.0);
  return Number.isFinite(raw) ? Math.max(0.75, Math.min(1.4, raw)) : 1.0;
}

function renderBundleTvSection(b: ModalBundle) {
  const { core, data, lyrTv, act, navRt } = b;
  const blocked = Boolean(
    core.drill.actionTrack ||
    core.drill.actionCollection ||
    core.drill.folderPickerCollection ||
    core.drill.playlistPickerOpen ||
    core.drill.showAddToPlaylistModal ||
    core.ui.jamModalOpen ||
    core.ui.pendingEngineSwitchDownload ||
    core.ui.showOnboarding,
  );
  const karaokeEnabled = core.playback.status?.settings?.lyrics_karaoke_enabled !== false;
  const translationEnabled = Boolean(core.playback.status?.settings?.lyrics_translation_enabled);
  const translationScale = readTranslationScale(core.playback.status?.settings);
  return renderTvSplitSection({
    blocked, t: navRt.t, status: core.playback.status, currentPositionMs: core.playback.currentPositionMs,
    clockController: core.playback.clock, trackOffsetMs: core.lyr.trackOffsetMs, queueTracks: core.lib.queueTracks,
    syncedLyrics: core.lyr.syncedLyrics, plainLyrics: core.lyr.plainLyrics, plainRomanizedLines: core.lyr.plainRomanizedLines,
    klyricRaw: core.lyr.klyricRaw, tlyricRaw: core.lyr.tlyricRaw, karaokeEnabled, translationEnabled, translationScale,
    loadingLyrics: core.lyr.loadingLyrics, currentLineIndex: core.lyr.currentLineIndex,
    romanizeEnabled: lyrTv.romanizeEnabled, romanizeDisplayStyle: lyrTv.romanizeDisplayStyle,
    visualizerEnabled: lyrTv.tvVisualizerEnabled, visualizerStyle: lyrTv.tvVisualizerStyle,
    burnInGuardEnabled: lyrTv.tvBurnInGuardEnabled, jamSession: core.ui.jamSession,
    onControl: act.pb.handleTvControl, onToggleLike: act.pbModes.handleToggleLike,
    onSeek: act.pb.handleSeekPlayback, onSeekDelta: act.pb.handleSeekDelta,
    onPlayQueueItem: act.queue.handlePlayQueueTrack, onToggleRomanize: lyrTv.lyrics.handleToggleRomanize,
    onToggleVisualizer: lyrTv.tv.handleToggleTvVisualizer, onCycleVisualizerStyle: lyrTv.tv.handleCycleTvVisualizerStyle,
    onOpenJamModal: data.jam.handleOpenJamModal, onExitTvMode: lyrTv.tv.handleExitTvMode,
    activeTab: core.mode, featureStatuses: navRt.featureStatuses,
  });
}

function renderBundleMediaTabs(b: ModalBundle) {
  const { core, data, lyrTv, act, navRt } = b;
  const karaokeEnabled = core.playback.status?.settings?.lyrics_karaoke_enabled !== false;
  const translationEnabled = Boolean(core.playback.status?.settings?.lyrics_translation_enabled);
  const translationScale = readTranslationScale(core.playback.status?.settings);
  return renderModalMediaTabs(core.mode, {
    nowPlaying: {
      status: core.playback.status, currentPositionMs: core.playback.currentPositionMs, clockController: core.playback.clock,
      handlePlayPause: act.pb.handlePlayPause, handleNext: act.pb.handleNext, handlePrev: act.pb.handlePrev,
      handleToggleRepeat: act.pbModes.handleToggleRepeat, handleToggleLike: act.pbModes.handleToggleLike,
      handleSeekDelta: act.pb.handleSeekDelta, handleVolumeDelta: act.pb.handleVolumeDelta,
      onSetShuffle: act.pbModes.handleSetShuffle, onSeekPlayback: act.pb.handleSeekPlayback,
      onOpenActions: core.drill.setActionTrack,
      onOpenArtist: (id, name) => void data.artOpen.handleOpenArtist({ id, name: name || "" }),
      onOpenAlbum: (id, name) => void data.colOpen.handleOpenAlbum({ id, name: name || "", artist: data.track?.artist || "", uri: `spotify:album:${id}` }),
      onOpenPlaylist: (id, name) => void data.colOpen.handleOpenPlaylist({ id, name: name || "", uri: `spotify:playlist:${id}` }),
      onOpenShow: (id, name) => void data.artOpen.handleOpenShow({ id, name: name || "", uri: `spotify:show:${id}` }),
      playbackSpeed: core.playback.status?.playback_speed ?? 1.0,
      onSetPlaybackSpeed: data.colOpen.handleSetPlaybackSpeed, onPlayAiDj: data.colOpen.handlePlayAiDj,
      jamSession: core.ui.jamSession, onOpenJamModal: data.jam.handleOpenJamModal,
      onEndJam: data.jam.handleEndJam, onEnterTvMode: lyrTv.tv.handleEnterTvMode,
      onSwitchToDeck: act.pb.handleSwitchToDeck, switchingToDeck: act.pb.switchingToDeck,
    },
    lyrics: {
      trackName: lyrTv.trackName, artistName: lyrTv.artistName, lyricsSource: core.lyr.lyricsSource || undefined,
      lyricsCached: core.lyr.lyricsCached, handleNextLyricsSource: lyrTv.lyrics.handleNextLyricsSource,
      onSelectLyricsSource: lyrTv.lyrics.handleSelectLyricsSource, loadingLyrics: core.lyr.loadingLyrics,
      syncedLyrics: core.lyr.syncedLyrics, plainLyrics: core.lyr.plainLyrics, plainRomanizedLines: core.lyr.plainRomanizedLines,
      klyricRaw: core.lyr.klyricRaw, tlyricRaw: core.lyr.tlyricRaw, karaokeEnabled, translationEnabled, translationScale,
      onToggleKaraoke: lyrTv.lyrics.handleToggleKaraoke, onToggleTranslation: lyrTv.lyrics.handleToggleTranslation,
      currentLineIndex: core.lyr.currentLineIndex, activeLineRef: core.lyr.activeLineRef,
      onSeekPlayback: act.pb.handleSeekPlayback, trackOffsetMs: core.lyr.trackOffsetMs,
      onNudgeOffset: lyrTv.lyrics.handleNudgeOffset, onResetOffset: lyrTv.lyrics.handleResetOffset,
      romanizeEnabled: lyrTv.romanizeEnabled, romanizeDisplayStyle: lyrTv.romanizeDisplayStyle,
      onToggleRomanize: lyrTv.lyrics.handleToggleRomanize, travelModeEnabled: core.ui.travelModeEnabled,
      featureStatuses: navRt.featureStatuses, clockController: core.playback.clock,
    },
    discovery: {
      onPlayTrack: act.pb.handlePlayTrack, onOpenPlaylist: data.colOpen.handleOpenPlaylist,
      onOpenAlbum: data.colOpen.handleOpenAlbum, onOpenArtist: data.artOpen.handleOpenArtist,
      onOpenActions: (t) => core.drill.setActionTrack(t),
      onFocusTrack: (t) => { core.refs.focusedTrackRef.current = t; if (t) core.refs.focusedCollectionRef.current = null; },
      onFocusCollection: (c) => { core.refs.focusedCollectionRef.current = c; if (c) core.refs.focusedTrackRef.current = null; },
      onReauthenticate: () => data.toast.showToast("Open Quick Access Menu to re-authenticate Spotify"),
      travelModeEnabled: core.ui.travelModeEnabled, onExitTravelMode: data.offline.handleExitTravelMode,
      audioBackend: data.audioBackend,
    },
  });
}

function renderBundlePlaylistLikedTabs(b: ModalBundle) {
  const { core, data, act } = b;
  return renderModalPlaylistLikedTabs(core.mode, {
    playlists: {
      folders: core.lib.folders, allUserPlaylists: core.lib.allUserPlaylists, activePlaylist: core.drill.activePlaylist,
      playlistTracks: core.drill.playlistTracks, loadingContent: core.lib.loadingContent, audioBackend: data.audioBackend,
      mixingBusy: core.lib.mixingBusy, onOpenPlaylist: data.colOpen.handleOpenPlaylist,
      onClosePlaylist: () => core.drill.setActivePlaylist(null), onPlayTrack: act.pb.handlePlayTrack,
      onToggleMix: act.handleToggleMix, onToggleLike: act.pbModes.handleToggleLike,
      onOpenActions: (t) => core.drill.setActionTrack(t), onFocusTrack: (t) => { core.refs.focusedTrackRef.current = t; },
      pinnedUris: act.pinnedUris, onTogglePin: act.folderPin.handleTogglePin,
      onFocusCollection: (c) => { core.refs.focusedCollectionRef.current = c; if (c) core.refs.focusedTrackRef.current = null; },
      onCreatePlaylist: act.playlist.handleCreatePlaylist, onCreateFolder: act.folderPin.handleCreateFolder,
      onRenameFolder: act.folderPin.handleRenameFolder, onDeleteFolder: act.folderPin.handleDeleteFolder,
      onUpdatePlaylistDetails: act.playlist.handleUpdatePlaylistDetails, onDeletePlaylist: act.playlist.handleDeletePlaylist,
      onReorderPlaylistTrack: act.playlist.handleReorderPlaylistTrack, onRemovePlaylistTrack: act.trackActions.handleRemovePlaylistTrack,
      setPlaylistTracks: core.drill.setPlaylistTracks, onGrabStateChange: core.ui.setIsGrabbing,
      grabTriggerRef: core.ui.playlistGrabTriggerRef, grabCancelRef: core.ui.grabCancelRef, grabCommitRef: core.ui.grabCommitRef,
      onModalStateChange: core.ui.setIsCrudModalOpen, pendingEditPlaylist: core.ui.pendingEditPlaylist,
      pendingDeletePlaylist: core.ui.pendingDeletePlaylist,
      onClearPendingPlaylistAction: () => { core.ui.setPendingEditPlaylist(null); core.ui.setPendingDeletePlaylist(null); },
      travelModeEnabled: core.ui.travelModeEnabled, onExitTravelMode: data.offline.handleExitTravelMode,
      offlineDownloads: core.ui.offlineDownloads, onToggleOfflineDownload: data.offline.handleToggleOfflineDownload,
    },
    liked: {
      likedTracks: core.lib.likedTracks, likedTotal: core.lib.likedTotal, loadingContent: core.lib.loadingContent,
      onPlayTrack: act.pb.handlePlayTrack, onLoadMore: () => data.loaders.loadLikedTracks(true),
      onToggleLike: act.pbModes.handleToggleLike, onOpenActions: (t) => core.drill.setActionTrack(t),
      onFocusTrack: (t) => { core.refs.focusedTrackRef.current = t; },
      isPinned: act.pinnedUris.has("spotify:collection:tracks"), onTogglePin: act.folderPin.handleTogglePin,
      travelModeEnabled: core.ui.travelModeEnabled, onExitTravelMode: data.offline.handleExitTravelMode,
      offlineDownloads: core.ui.offlineDownloads,
    },
  });
}

function renderBundleCatalogTabs(b: ModalBundle) {
  const { core, data, act, navRt } = b;
  return renderModalCatalogTabs(core.mode, isFeatureActive(navRt.featureStatuses, "stats"), {
    local: {
      showToast: data.toast.showToast,
      onOpenSettingsFolders: () => {
        setLastSettingsCategory("general");
        core.setMode("engine");
      },
    },
    albums: {
      savedAlbums: core.lib.savedAlbums, activeAlbum: core.drill.activeAlbum, albumTracks: core.drill.albumTracks,
      loadingContent: core.lib.loadingContent, onOpenAlbum: data.colOpen.handleOpenAlbum,
      onCloseAlbum: () => core.drill.setActiveAlbum(null), onPlayTrack: act.pb.handlePlayTrack,
      onToggleLike: act.pbModes.handleToggleLike, onOpenActions: (t) => core.drill.setActionTrack(t),
      onFocusTrack: (t) => { core.refs.focusedTrackRef.current = t; }, pinnedUris: act.pinnedUris, onTogglePin: act.folderPin.handleTogglePin,
      onFocusCollection: (c) => { core.refs.focusedCollectionRef.current = c; if (c) core.refs.focusedTrackRef.current = null; },
      onStartAlbumRadio: act.trackActions.handleStartAlbumRadio, travelModeEnabled: core.ui.travelModeEnabled,
      onExitTravelMode: data.offline.handleExitTravelMode, offlineDownloads: core.ui.offlineDownloads,
      onToggleOfflineDownload: data.offline.handleToggleOfflineDownload,
    },
    artists: {
      followedArtists: core.lib.followedArtists, activeArtist: core.drill.activeArtist,
      artistTopTracks: core.drill.artistTopTracks, artistAlbums: core.drill.artistAlbums,
      artistAllTracks: core.ui.artistAllTracks, hasMoreAllTracks: core.ui.artistAllTracksHasMore,
      loadingAllTracks: core.ui.loadingAllTracks, loadingContent: core.lib.loadingContent,
      onOpenArtist: data.artOpen.handleOpenArtist, onCloseArtist: () => core.drill.setActiveArtist(null),
      onOpenAlbum: data.colOpen.handleOpenAlbum, onPlayTrack: act.pb.handlePlayTrack,
      onToggleLike: act.pbModes.handleToggleLike, onOpenActions: (t) => core.drill.setActionTrack(t),
      onFocusTrack: (t) => { core.refs.focusedTrackRef.current = t; },
      onLoadMoreArtistTracks: data.artOpen.handleLoadMoreArtistTracks, onStartArtistRadio: act.trackActions.handleStartArtistRadio,
    },
    recent: {
      recentlyPlayed: core.lib.recentlyPlayed, loadingContent: core.lib.loadingContent,
      onPlayTrack: act.pb.handlePlayTrack, onToggleLike: act.pbModes.handleToggleLike,
      onOpenActions: (t) => core.drill.setActionTrack(t), onFocusTrack: (t) => { core.refs.focusedTrackRef.current = t; },
    },
    episodes: {
      savedShows: core.lib.savedShows, savedEpisodes: core.lib.savedEpisodes, activeShow: core.ui.activeShow,
      showEpisodes: core.ui.showEpisodes, loadingShowEpisodes: core.ui.loadingShowEpisodes,
      onOpenShow: data.artOpen.handleOpenShow, onCloseShow: () => core.ui.setActiveShow(null),
      onPlayTrack: act.pb.handlePlayTrack, travelModeEnabled: core.ui.travelModeEnabled,
      onExitTravelMode: data.offline.handleExitTravelMode, offlineDownloads: core.ui.offlineDownloads,
      onToggleOfflineDownload: data.offline.handleToggleOfflineDownload,
    },
    stats: {
      statsTrackingEnabled: core.playback.status?.stats_tracking_enabled !== false,
      onPlayTrack: act.pb.handlePlayTrack, onToggleLike: act.pbModes.handleToggleLike,
      onOpenActions: (t) => core.drill.setActionTrack(t), onFocusTrack: (t) => { core.refs.focusedTrackRef.current = t; },
      onOpenArtist: data.artOpen.handleOpenArtist, onOpenShow: data.artOpen.handleOpenShow, showToast: data.toast.showToast,
    },
  });
}

function buildEngineTabProps(b: ModalBundle): React.ComponentProps<typeof SettingsTab> {
  const { core, data, navRt } = b;
  const st = core.playback.status;
  return {
    status: st, refreshStatus: core.playback.refreshStatus, showToast: data.toast.showToast,
    travelModeEnabled: core.ui.travelModeEnabled, travelModeAutoEnabled: core.ui.travelModeAutoEnabled,
    onToggleTravelMode: data.offline.handleToggleTravelMode,
    offlineMinFreeGb: st?.offline_min_free_gb ?? st?.settings?.offline_min_free_gb,
    offlineStoragePath: st?.offline_storage_path ?? st?.settings?.offline_storage_path,
    onReloadOfflineDownloads: data.offlineSync.loadOfflineDownloads,
    featureStatuses: navRt.featureStatuses, onFeatureToggled: navRt.setFeatureStatuses,
    onLaunchOnboarding: () => core.ui.setShowOnboarding(true),
  };
}

function renderBundleToolTabs(b: ModalBundle) {
  const { core, data, act, navRt } = b;
  const st = core.playback.status;
  return renderModalToolTabs(core.mode, isFeatureActive(navRt.featureStatuses, "soundtrack"), {
    search: {
      onPlayTrack: act.pb.handlePlayTrack, onToggleLike: act.pbModes.handleToggleLike,
      onOpenActions: (t) => core.drill.setActionTrack(t), onOpenPlaylist: data.colOpen.handleOpenPlaylist,
      onOpenArtist: data.artOpen.handleOpenArtist, onOpenAlbum: data.colOpen.handleOpenAlbum,
      onOpenShow: data.artOpen.handleOpenShow, showToast: data.toast.showToast,
      searchQuery: core.ui.searchQuery, onSearchQueryChange: core.ui.setSearchQuery,
      searchTab: core.ui.searchFilter, onSearchTabChange: core.ui.setSearchFilter,
      searchResults: core.ui.searchResults, onSearchResultsChange: core.ui.setSearchResults,
      tileSearchMode: core.ui.tileSearchMode, onTileSearchModeChange: core.ui.setTileSearchMode,
      searchHistory: core.ui.searchHistory, onUpdateSearchHistory: data.search.handleUpdateSearchHistory,
      onFocusHistoryPill: data.search.handleFocusHistoryPill, travelModeEnabled: core.ui.travelModeEnabled,
      onExitTravelMode: data.offline.handleExitTravelMode, offlineDownloads: core.ui.offlineDownloads,
      audioBackend: data.audioBackend,
    },
    queue: {
      queueTracks: core.lib.queueTracks, currentlyPlaying: data.track, isPlaying: Boolean(st?.is_playing),
      handlePlayQueueTrack: act.queue.handlePlayQueueTrack, handlePlayTrack: act.pb.handlePlayTrack,
      handleToggleLike: act.pbModes.handleToggleLike, onFocusTrack: (t) => { core.refs.focusedTrackRef.current = t; },
      onOpenActions: (t) => core.drill.setActionTrack(t), onReorderQueueTrack: act.queue.handleReorderQueueTrack,
      onRemoveQueueTrack: act.queue.handleRemoveQueueTrack, onClearQueue: act.queue.handleClearQueue,
      onGrabStateChange: core.ui.setIsGrabbing, grabTriggerRef: core.ui.queueGrabTriggerRef,
      grabCancelRef: core.ui.grabCancelRef, grabCommitRef: core.ui.grabCommitRef, setQueueTracks: core.lib.setQueueTracks,
    },
    devices: { showToast: data.toast.showToast, jamSession: core.ui.jamSession, onOpenJamModal: data.jam.handleOpenJamModal, onEndJam: data.jam.handleEndJam },
    soundtracks: {
      runningAppId: st?.active_game_app_id ?? null, globalEqPreset: st?.settings?.eq_preset ?? "flat",
      globalEqCustomBands: st?.settings?.eq_custom_bands, globalDuckingPct: st?.settings?.ducking_proportional_pct ?? 50,
      hasAcp5x: st?.has_acp5x, showToast: data.toast.showToast, onPickerOpenChange: core.drill.setPlaylistPickerOpen,
    },
    engine: buildEngineTabProps(b),
  });
}

function renderFolderPickerOverlay(b: ModalBundle) {
  const { core, data, navRt } = b;
  const col = core.drill.folderPickerCollection;
  if (!col) return null;
  const playlistId = col.id || col.uri.split(":").pop() || "";
  const currentFolder = core.lib.folders.find((f) => (f.playlist_ids ?? []).includes(playlistId));
  const finishMove = async (targetFolderId: string | null | undefined, newFolderName?: string) => {
    const res = await movePlaylistToFolder({
      playlistId,
      currentFolderId: currentFolder?.id ?? null,
      ...(newFolderName ? { newFolderName } : { targetFolderId }),
      folders: core.lib.folders,
    });
    if (res?.ok) {
      const targetName = newFolderName
        ?? (targetFolderId ? (core.lib.folders.find((f) => f.id === targetFolderId)?.name ?? targetFolderId) : navRt.t("folderPicker.rootNoFolder"));
      data.toast.showToast(navRt.t("folderPicker.movedToast", { folder: targetName }));
      await data.loaders.loadFolders();
      core.drill.setFolderPickerCollection(null);
    } else {
      data.toast.showToast(res?.error || navRt.t("folderPicker.moveFailedToast"));
    }
  };
  return (
    <FolderPickerModal
      key="folder-picker-overlay"
      playlistId={playlistId}
      playlistName={col.name}
      folders={core.lib.folders}
      currentFolderId={currentFolder?.id ?? null}
      onClose={() => core.drill.setFolderPickerCollection(null)}
      onSelectMove={(targetFolderId) => finishMove(targetFolderId)}
      onCreateAndMove={(folderName) => finishMove(undefined, folderName)}
    />
  );
}

function renderOnboardingOverlay(b: ModalBundle) {
  const { core, data } = b;
  if (!core.ui.showOnboarding) return null;
  const settings = core.playback.status?.settings as Record<string, unknown> | undefined;
  return (
    <OnboardingWizardModal
      key="onboarding-wizard-overlay"
      isAuthenticated={Boolean(core.playback.status?.authenticated)}
      initialEngine={(data.audioBackend === "spotify_client" ? "spotify_client" : "librespot") as OnboardingEngine}
      initialDynamicGlow={settings?.accent_theme === "dynamic_album" || settings?.accent_theme === "dynamic"}
      initialVolume={typeof core.playback.status?.volume === "number" ? core.playback.status.volume : 70}
      initialAudioQuality={(settings?.audio_quality as OnboardingAudioQuality | undefined) ?? "320"}
      initialAutoDucking={settings?.auto_ducking !== false}
      onClose={() => core.ui.setShowOnboarding(false)}
      onCompleted={() => core.playback.refreshStatus()}
      showToast={data.toast.showToast}
    />
  );
}

function renderBundleOverlays(b: ModalBundle) {
  const { core, data, act, navRt } = b;
  const showHints = (core.playback.status?.settings as Record<string, unknown> | undefined)?.show_controller_hints !== false;
  const t = data.track;
  return [
    renderModalActionLegend({
      showHints, legendItems: computeLegendItems(core.ui.isGrabbing, core.mode, navRt.t),
      tvModeActive: core.ui.tvModeActive, focusedModalBtn: navRt.focusedModalBtn,
      setFocusedModalBtn: navRt.setFocusedModalBtn, onToggleTvMode: b.lyrTv.tv.handleToggleTvMode, t: navRt.t,
    }),
    renderTrackActionOverlay({
      actionTrack: core.drill.actionTrack, activePlaylist: core.drill.activePlaylist,
      showAddToPlaylistModal: core.drill.showAddToPlaylistModal, allUserPlaylists: core.lib.allUserPlaylists,
      onClose: () => core.drill.setActionTrack(null), onPlayTrack: act.pb.handlePlayTrack,
      onAddToQueue: act.trackActions.handleAddToQueue, onOpenAddToPlaylist: () => core.drill.setShowAddToPlaylistModal(true),
      onCloseAddToPlaylist: () => core.drill.setShowAddToPlaylistModal(false),
      onAddTrackToPlaylist: act.trackActions.handleAddTrackToPlaylist, onStartRadio: act.trackActions.handleStartRadio,
      onOpenArtist: data.artOpen.handleOpenArtist, onOpenAlbum: data.colOpen.handleOpenAlbum,
      onRemoveFromPlaylist: act.trackActions.handleRemoveTrackFromActivePlaylist, onToggleLike: act.pbModes.handleToggleLike,
      mode: core.mode, setMode: navRt.nav.handleSelectMode,
      onMoveInQueue: (tr) => core.ui.queueGrabTriggerRef.current?.(tr),
      onRemoveFromQueue: (tr) => {
        const idx = core.lib.queueTracks.findIndex((q) => (tr._rowKey && q._rowKey === tr._rowKey) || q.uri === tr.uri);
        if (idx >= 0) void act.queue.handleRemoveQueueTrack(tr, idx);
      },
      onMoveInPlaylist: (tr) => core.ui.playlistGrabTriggerRef.current?.(tr),
      onCreatePlaylistWithTrack: act.playlist.handleCreatePlaylistWithTrack,
      isEditablePlaylist: core.drill.activePlaylist ? core.drill.activePlaylist.is_editable !== false : undefined,
      canReorderPlaylist: core.drill.activePlaylist ? core.drill.activePlaylist.is_editable !== false : undefined,
    }),
    renderCollectionActionOverlay({
      actionCollection: core.drill.actionCollection, pinnedUris: act.pinnedUris, pinnedCount: act.pinnedPlaylists.length,
      offlineDownloads: core.ui.offlineDownloads, allUserPlaylists: core.lib.allUserPlaylists,
      setActionCollection: core.drill.setActionCollection, setFolderPickerCollection: core.drill.setFolderPickerCollection,
      setMode: core.setMode,
      setPendingEditPlaylist: core.ui.setPendingEditPlaylist, setPendingDeletePlaylist: core.ui.setPendingDeletePlaylist,
      onPlayTrack: act.pb.handlePlayTrack, onTogglePin: act.folderPin.handleTogglePin,
      onToggleOfflineDownload: data.offline.handleToggleOfflineDownload,
    }),
    renderFolderPickerOverlay(b),
    renderOnboardingOverlay(b),
    renderJamQrOverlay({
      open: core.ui.jamModalOpen, audioBackend: data.audioBackend, jamSession: core.ui.jamSession,
      shareUri: t?.uri || (t?.id ? `spotify:track:${t.id}` : null),
      shareLabel: t?.name ? `${t.name}${t.artist ? ` — ${t.artist}` : ""}` : null,
      loading: core.ui.jamLoading, onClose: () => core.ui.setJamModalOpen(false),
      onEndJam: data.jam.handleEndJam, onLeaveJam: data.jam.handleEndJam,
      onSwitchAndStartJam: data.jam.handleSwitchToSpotifyClientAndStartJam, onRetryJam: data.jam.handleOpenJamModal,
    }),
    core.ui.pendingEngineSwitchDownload && renderModalEngineSwitchDialog({
      modalRef: core.ui.engineSwitchModalRef, focusedModalBtn: navRt.focusedModalBtn,
      setFocusedModalBtn: navRt.setFocusedModalBtn, onStay: () => core.ui.setPendingEngineSwitchDownload(null),
      onConfirm: () => void data.offline.handleConfirmEngineSwitchDownload(),
    }),
    renderModalPillsOverlay({ pillMsg: core.ui.pillMsg, toastMsg: core.ui.toastMsg, showHints }),
  ];
}

export function renderDeckifyModalBundle(b: ModalBundle) {
  const { core, data, navRt } = b;
  const blocked = Boolean(
    core.drill.actionTrack ||
    core.drill.actionCollection ||
    core.drill.folderPickerCollection ||
    core.drill.playlistPickerOpen ||
    core.drill.showAddToPlaylistModal ||
    core.ui.jamModalOpen ||
    core.ui.pendingEngineSwitchDownload ||
    core.ui.showOnboarding,
  );
  return renderModalShellRoot({
    closeModal: b.closeModal, attachNav: navRt.attachNav, mode: core.mode, tvModeActive: core.ui.tvModeActive,
    accent: navRt.accent, animationsSuspended: navRt.animationsSuspended,
    artwork: data.track?.artwork_url || data.track?.image_url,
    children: [
      core.ui.tvModeActive ? renderBundleTvSection(b) : renderModalMainLayout({
        blocked, mode: core.mode, status: core.playback.status, onSelectMode: navRt.nav.handleSelectMode,
        closeModal: b.closeModal, onFocusTrack: navRt.nav.handleFocusTrack, onOpenActions: core.drill.setActionTrack,
        featureStatuses: navRt.featureStatuses, contentPaneRef: core.refs.contentPaneRef,
        focusedIndexRef: core.ui.focusedIndexRef, t: navRt.t,
        statusBar: {
          fsmState: core.playback.fsmState, fsmReason: core.playback.reason, refreshStatus: core.playback.refreshStatus,
          travelModeEnabled: core.ui.travelModeEnabled, travelPillFocused: core.ui.travelPillFocused,
          setTravelPillFocused: core.ui.setTravelPillFocused,
          showTravelPill: shouldShowTravelPill(core.ui.travelModeEnabled, core.playback.status),
          onToggleTravel: () => data.offline.handleToggleTravelMode(!core.ui.travelModeEnabled, true),
        },
        tabs: [renderBundleMediaTabs(b), renderBundlePlaylistLikedTabs(b), renderBundleCatalogTabs(b), renderBundleToolTabs(b)],
      }),
      ...renderBundleOverlays(b),
    ],
  });
}

function useModalFeatureUiState(status: StatusResponse | null | undefined) {
  const [travelModeEnabled, setTravelModeEnabled] = useState(false);
  const [travelModeAutoEnabled, setTravelModeAutoEnabled] = useState(true);
  const [offlineDownloads, setOfflineDownloads] = useState<Record<string, OfflineDownloadItem>>({});
  const [jamSession, setJamSession] = useState<JamSessionStatus | null>(null);
  const [jamModalOpen, setJamModalOpen] = useState(false);
  const [jamLoading, setJamLoading] = useState(false);
  const [pendingEngineSwitchDownload, setPendingEngineSwitchDownload] = useState<{
    uri: string;
    name: string;
    type: "playlist" | "album" | "episode" | "show";
    image_url?: string | null;
  } | null>(null);
  const [travelPillFocused, setTravelPillFocused] = useState<boolean>(false);
  const [tvLayoutOverride, setTvLayoutOverride] = useState<TvLayoutOverride>("auto");
  const [dockAudioSwitched, setDockAudioSwitched] = useState<boolean>(false);
  const [viewportWidth, setViewportWidth] = useState<number>(() =>
    /* v8 ignore start -- SSR/non-browser window guard */
    typeof window !== "undefined" ? window.innerWidth : 1280,
    /* v8 ignore stop -- end SSR/non-browser window guard */
  );
  const tvModeActive = resolveTvModeActive(
    tvLayoutOverride,
    Boolean(status?.tv_context?.is_tv_connected),
    dockAudioSwitched,
    viewportWidth,
  );
  const tvModeActiveRef = useRef(tvModeActive);
  tvModeActiveRef.current = tvModeActive;
  const jamModalOpenRef = useRef(jamModalOpen);
  jamModalOpenRef.current = jamModalOpen;
  const pendingEngineSwitchDownloadRef = useRef(pendingEngineSwitchDownload);
  pendingEngineSwitchDownloadRef.current = pendingEngineSwitchDownload;
  const engineSwitchModalRef = useRef<HTMLDivElement>(null);
  const prevFocusedBeforeEngineSwitchRef = useRef<HTMLElement | null>(null);
  return {
    travelModeEnabled, setTravelModeEnabled, travelModeAutoEnabled, setTravelModeAutoEnabled,
    offlineDownloads, setOfflineDownloads,
    jamSession, setJamSession, jamModalOpen, setJamModalOpen, jamModalOpenRef, jamLoading, setJamLoading,
    pendingEngineSwitchDownload, setPendingEngineSwitchDownload, pendingEngineSwitchDownloadRef,
    travelPillFocused, setTravelPillFocused, tvLayoutOverride, setTvLayoutOverride,
    dockAudioSwitched, setDockAudioSwitched, viewportWidth, setViewportWidth,
    tvModeActive, tvModeActiveRef, engineSwitchModalRef, prevFocusedBeforeEngineSwitchRef,
  };
}

export function useModalUiState(status: StatusResponse | null | undefined) {
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [pillMsg, setPillMsg] = useState<string | null>(null);
  const [activeShow, setActiveShow] = useState<ShowItem | null>(null);
  const [showEpisodes, setShowEpisodes] = useState<EpisodeItem[]>([]);
  const [loadingShowEpisodes, setLoadingShowEpisodes] = useState(false);
  const [artistAllTracks, setArtistAllTracks] = useState<TrackItem[]>([]);
  const [artistAllTracksOffset, setArtistAllTracksOffset] = useState(0);
  const [artistAllTracksHasMore, setArtistAllTracksHasMore] = useState(false);
  const [loadingAllTracks, setLoadingAllTracks] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchFilter, setSearchFilter] = useState<SearchFilterTab>("all");
  const [searchResults, setSearchResults] = useState<SearchResults>({});
  const [tileSearchMode, setTileSearchMode] = useState(false);
  const [searchHistory, setSearchHistory] = useState<string[]>([]);
  const [focusedHistoryQuery, setFocusedHistoryQuery] = useState<string | null>(null);
  const [isGrabbing, setIsGrabbing] = useState(false);
  const isGrabbingRef = useRef(isGrabbing);
  isGrabbingRef.current = isGrabbing;
  const [isCrudModalOpen, setIsCrudModalOpen] = useState(false);
  const isCrudModalOpenRef = useRef(isCrudModalOpen);
  isCrudModalOpenRef.current = isCrudModalOpen;
  const [pendingEditPlaylist, setPendingEditPlaylist] = useState<PlaylistItem | null>(null);
  const [pendingDeletePlaylist, setPendingDeletePlaylist] = useState<PlaylistItem | null>(null);
  const [showOnboarding, setShowOnboarding] = useState(false);
  const showOnboardingRef = useRef(showOnboarding);
  showOnboardingRef.current = showOnboarding;
  const onboardingCheckedRef = useRef(false);
  useEffect(() => {
    if (!status || onboardingCheckedRef.current) return;
    onboardingCheckedRef.current = true;
    if (shouldAutoShowOnboarding(status)) {
      setShowOnboarding(true);
    }
  }, [status]);
  const focusedIndexRef = useRef<number>(0);
  const grabCancelRef = useRef<(() => boolean) | null>(null);
  const grabCommitRef = useRef<(() => Promise<void> | void) | null>(null);
  const queueGrabTriggerRef = useRef<((track: TrackItem) => void) | null>(null);
  const playlistGrabTriggerRef = useRef<((track: TrackItem) => void) | null>(null);
  const featureUi = useModalFeatureUiState(status);
  return {
    toastMsg, setToastMsg, toastTimer, pillMsg, setPillMsg,
    activeShow, setActiveShow, showEpisodes, setShowEpisodes, loadingShowEpisodes, setLoadingShowEpisodes,
    artistAllTracks, setArtistAllTracks, artistAllTracksOffset, setArtistAllTracksOffset,
    artistAllTracksHasMore, setArtistAllTracksHasMore, loadingAllTracks, setLoadingAllTracks,
    searchQuery, setSearchQuery, searchFilter, setSearchFilter, searchResults, setSearchResults,
    tileSearchMode, setTileSearchMode, searchHistory, setSearchHistory,
    focusedHistoryQuery, setFocusedHistoryQuery,
    isGrabbing, setIsGrabbing, isGrabbingRef, isCrudModalOpen, setIsCrudModalOpen, isCrudModalOpenRef,
    showOnboarding, setShowOnboarding, showOnboardingRef,
    pendingEditPlaylist, setPendingEditPlaylist, pendingDeletePlaylist, setPendingDeletePlaylist,
    focusedIndexRef, grabCancelRef, grabCommitRef, queueGrabTriggerRef, playlistGrabTriggerRef,
    ...featureUi,
  };
}

export function useModalDrilldownState() {
  const [activePlaylist, setActivePlaylist] = useState<PlaylistItem | null>(null);
  const [playlistTracks, setPlaylistTracks] = useState<TrackItem[]>([]);
  const [activeAlbum, setActiveAlbum] = useState<AlbumItem | null>(null);
  const [albumTracks, setAlbumTracks] = useState<TrackItem[]>([]);
  const [activeArtist, setActiveArtist] = useState<ArtistItem | null>(null);
  const [artistTopTracks, setArtistTopTracks] = useState<TrackItem[]>([]);
  const [artistAlbums, setArtistAlbums] = useState<AlbumItem[]>([]);
  const [actionTrack, setActionTrack] = useState<TrackItem | null>(null);
  const [actionCollection, setActionCollection] = useState<PinnedPlaylistItem | null>(null);
  const [folderPickerCollection, setFolderPickerCollection] = useState<CollectionActionItem | null>(null);
  const folderPickerCollectionRef = useRef(folderPickerCollection);
  folderPickerCollectionRef.current = folderPickerCollection;
  const [showAddToPlaylistModal, setShowAddToPlaylistModal] = useState(false);
  const showAddToPlaylistModalRef = useRef(showAddToPlaylistModal);
  showAddToPlaylistModalRef.current = showAddToPlaylistModal;
  const [playlistPickerOpen, setPlaylistPickerOpen] = useState(false);
  const playlistPickerOpenRef = useRef(playlistPickerOpen);
  playlistPickerOpenRef.current = playlistPickerOpen;
  return {
    activePlaylist, setActivePlaylist,
    playlistTracks, setPlaylistTracks,
    activeAlbum, setActiveAlbum,
    albumTracks, setAlbumTracks,
    activeArtist, setActiveArtist,
    artistTopTracks, setArtistTopTracks,
    artistAlbums, setArtistAlbums,
    actionTrack, setActionTrack,
    actionCollection, setActionCollection,
    folderPickerCollection, setFolderPickerCollection, folderPickerCollectionRef,
    showAddToPlaylistModal, setShowAddToPlaylistModal, showAddToPlaylistModalRef,
    playlistPickerOpen, setPlaylistPickerOpen, playlistPickerOpenRef,
  };
}

function useModalLibraryState() {
  const [folders, setFolders] = useState<FolderItem[]>([]);
  const [allUserPlaylists, setAllUserPlaylists] = useState<PlaylistItem[]>([]);
  const [likedTracks, setLikedTracks] = useState<TrackItem[]>([]);
  const [likedTotal, setLikedTotal] = useState(0);
  const [savedAlbums, setSavedAlbums] = useState<AlbumItem[]>([]);
  const [followedArtists, setFollowedArtists] = useState<ArtistItem[]>([]);
  const [recentlyPlayed, setRecentlyPlayed] = useState<TrackItem[]>([]);
  const [savedEpisodes, setSavedEpisodes] = useState<EpisodeItem[]>([]);
  const [savedShows, setSavedShows] = useState<ShowItem[]>([]);
  const [queueTracks, setQueueTracks] = useState<TrackItem[]>([]);
  const [loadingContent, setLoadingContent] = useState(false);
  const [mixingBusy, setMixingBusy] = useState(false);
  return {
    folders, setFolders,
    allUserPlaylists, setAllUserPlaylists,
    likedTracks, setLikedTracks,
    likedTotal, setLikedTotal,
    savedAlbums, setSavedAlbums,
    followedArtists, setFollowedArtists,
    recentlyPlayed, setRecentlyPlayed,
    savedEpisodes, setSavedEpisodes,
    savedShows, setSavedShows,
    queueTracks, setQueueTracks,
    loadingContent, setLoadingContent,
    mixingBusy, setMixingBusy,
  };
}

function useModalLyricsState(currentPositionMs: number) {
  const [syncedLyrics, setSyncedLyrics] = useState<SyncedLine[]>([]);
  const [plainLyrics, setPlainLyrics] = useState<string | null>(null);
  const [plainRomanizedLines, setPlainRomanizedLines] = useState<(string | null)[] | null>(null);
  const [klyricRaw, setKlyricRaw] = useState<string | null>(null);
  const [tlyricRaw, setTlyricRaw] = useState<string | null>(null);
  const [lyricsSource, setLyricsSource] = useState<string | null>(null);
  const [lyricsCached, setLyricsCached] = useState(false);
  const [lyricsOffset, setLyricsOffset] = useState(0);
  const [trackOffsetMs, setTrackOffsetMs] = useState(0);
  const [loadingLyrics, setLoadingLyrics] = useState(false);
  const [currentLineIndex, setCurrentLineIndex] = useState(-1);
  const activeLineRef = useRef<HTMLDivElement | null>(null);
  const hasLyricsRef = useRef(false);
  hasLyricsRef.current = syncedLyrics.length > 0 || Boolean(plainLyrics);
  const trackOffsetMsRef = useRef(trackOffsetMs);
  trackOffsetMsRef.current = trackOffsetMs;

  useEffect(() => {
    if (syncedLyrics.length === 0) {
      setCurrentLineIndex((prev) => (prev === -1 ? prev : -1));
      return;
    }
    const effectivePosMs = currentPositionMs - lyricsOffset - trackOffsetMs;
    let idx = -1;
    for (let i = 0; i < syncedLyrics.length; i++) {
      if (effectivePosMs >= syncedLyrics[i].time_ms) idx = i;
      else break;
    }
    setCurrentLineIndex((prev) => (prev === idx ? prev : idx));
  }, [syncedLyrics, currentPositionMs, lyricsOffset, trackOffsetMs]);

  return {
    syncedLyrics, setSyncedLyrics,
    plainLyrics, setPlainLyrics,
    plainRomanizedLines, setPlainRomanizedLines,
    klyricRaw, setKlyricRaw,
    tlyricRaw, setTlyricRaw,
    lyricsSource, setLyricsSource,
    lyricsCached, setLyricsCached,
    lyricsOffset, setLyricsOffset,
    trackOffsetMs, setTrackOffsetMs,
    loadingLyrics, setLoadingLyrics,
    currentLineIndex, setCurrentLineIndex,
    activeLineRef, hasLyricsRef, trackOffsetMsRef,
  };
}

export function useModalCoreState() {
  const [mode, setMode] = useState<ViewMode>("now_playing");
  const playback = usePlaybackStatus();
  const availableModesRef = useRef<{ list: ViewMode[] }>({ list: [...ALL_MODES] });
  useModalInitialModeEffect(playback.status, setMode);
  const drill = useModalDrilldownState();
  const lib = useModalLibraryState();
  const lyr = useModalLyricsState(playback.currentPositionMs);
  const ui = useModalUiState(playback.status);
  useModalEngineSwitchFocusEffect(
    ui.pendingEngineSwitchDownload,
    ui.engineSwitchModalRef,
    ui.prevFocusedBeforeEngineSwitchRef,
  );
  const refs = useModalCoreRefs({
    currentPositionMs: playback.currentPositionMs,
    mode,
    searchQuery: ui.searchQuery,
    searchHistory: ui.searchHistory,
    focusedHistoryQuery: ui.focusedHistoryQuery,
  });
  refs.activePlaylistRef.current = drill.activePlaylist;
  refs.activeAlbumRef.current = drill.activeAlbum;
  refs.activeArtistRef.current = drill.activeArtist;
  refs.activeShowRef.current = ui.activeShow;
  refs.actionTrackRef.current = drill.actionTrack;
  refs.actionCollectionRef.current = drill.actionCollection;
  return { mode, setMode, playback, availableModesRef, drill, lib, lyr, ui, refs };
}

export function useModalFeatureModes(
  mode: ViewMode,
  setMode: React.Dispatch<React.SetStateAction<ViewMode>>,
  availableModesRef: React.MutableRefObject<{ list: ViewMode[] }>,
) {
  const { featureStatuses, setFeatureStatuses } = useFeatureStatuses();
  const availableModes = useMemo(
    () =>
      ALL_MODES.filter((m) => {
        if (m === "soundtracks" && !isFeatureActive(featureStatuses, "soundtrack")) return false;
        if (m === "stats" && !isFeatureActive(featureStatuses, "stats")) return false;
        return true;
      }),
    [featureStatuses],
  );
  availableModesRef.current.list = availableModes;
  useEffect(() => {
    if (
      (mode === "soundtracks" && !isFeatureActive(featureStatuses, "soundtrack")) ||
      (mode === "stats" && !isFeatureActive(featureStatuses, "stats"))
    ) {
      setMode("now_playing");
    }
  }, [featureStatuses, mode, setMode]);
  return { featureStatuses, setFeatureStatuses, availableModes };
}
