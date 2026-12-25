import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AlbumItem, FolderItem, OfflineDownloadItem, PlaylistItem, TrackItem } from "../../contracts/types";
import { setUiLanguage } from "../../i18n";
import { setSessionTrackSort } from "../../shared/components/TrackFilterSortBar";

const eventListeners = new Map<string, Set<(...args: unknown[]) => void>>();

vi.mock("@decky/api", () => ({
  toaster: { toast: vi.fn() },
  callable: () => async () => ({ ok: true }),
  addEventListener: (event: string, cb: (...args: unknown[]) => void) => {
    if (!eventListeners.has(event)) eventListeners.set(event, new Set());
    eventListeners.get(event)!.add(cb);
    return cb;
  },
  removeEventListener: (event: string, cb: (...args: unknown[]) => void) => {
    eventListeners.get(event)?.delete(cb);
  },
}));

vi.mock("@decky/ui", async () => {
  const React = await import("react");
  const { createDeckyUiMock } = await import("../../test/deckyUiMock");
  const base = createDeckyUiMock();
  return {
    ...base,
    Dropdown: (props: Record<string, unknown>) =>
      React.createElement(base.DropdownItem, props as Parameters<typeof base.DropdownItem>[0]),
    NavEntryPositionPreferences: { FIRST: 0, LAST: 1, MAINTAIN_X: 2 },
  };
});

const mockGetAudioFeatures = vi.fn();
const mockSmartShufflePlaylist = vi.fn();
const mockSearchSpotify = vi.fn();
const mockGetVoiceSearchStatus = vi.fn();
const mockStartVoiceSearch = vi.fn();
const mockStopVoiceSearch = vi.fn();
const mockGetBrowseCategories = vi.fn();
const mockGetCategoryPlaylists = vi.fn();
const mockCleanPlaylistDuplicates = vi.fn();
const mockScanPlaylistDuplicates = vi.fn();

vi.mock("../../core/rpcClient", () => ({
  rpcClient: {
    getAudioFeatures: (...args: unknown[]) => mockGetAudioFeatures(...args),
    smartShufflePlaylist: (...args: unknown[]) => mockSmartShufflePlaylist(...args),
    searchSpotify: (...args: unknown[]) => mockSearchSpotify(...args),
    getVoiceSearchStatus: (...args: unknown[]) => mockGetVoiceSearchStatus(...args),
    startVoiceSearch: (...args: unknown[]) => mockStartVoiceSearch(...args),
    stopVoiceSearch: (...args: unknown[]) => mockStopVoiceSearch(...args),
    getBrowseCategories: (...args: unknown[]) => mockGetBrowseCategories(...args),
    getCategoryPlaylists: (...args: unknown[]) => mockGetCategoryPlaylists(...args),
    cleanPlaylistDuplicates: (...args: unknown[]) => mockCleanPlaylistDuplicates(...args),
    scanPlaylistDuplicates: (...args: unknown[]) => mockScanPlaylistDuplicates(...args),
  },
}));

vi.mock("../../shared/components/VirtualList", async () => {
  const React = await import("react");
  return {
    VirtualList: React.forwardRef(function MockVirtualList(
      props: {
        items: unknown[];
        renderItem: (item: unknown, idx: number) => React.ReactNode;
        emptyState?: React.ReactNode;
        getItemKey?: (item: unknown, idx: number) => React.Key;
        focusedIndex?: number;
        onFocusedIndexChange?: (idx: number) => void;
      },
      ref: React.ForwardedRef<{ scrollToIndex: (i: number) => void }>,
    ) {
      React.useImperativeHandle(ref, () => ({ scrollToIndex: () => undefined }));
      if (!props.items.length) return props.emptyState ?? null;
      return (
        <div data-testid="mock-virtual-list" data-focused={String(props.focusedIndex ?? 0)}>
          {props.items.map((item, idx) => (
            <div key={props.getItemKey ? props.getItemKey(item, idx) : idx} data-testid={`vlist-row-${idx}`} onFocus={() => props.onFocusedIndexChange?.(idx)}>
              {props.renderItem(item, idx)}
            </div>
          ))}
        </div>
      );
    }),
  };
});

vi.mock("../../shared/components/DeckifyImage", () => ({
  DeckifyImage: (props: { src?: string | null }) => <div data-testid="deckify-image" data-src={String(props.src ?? "")} />,
}));

import { PlaylistsTab } from "../library/PlaylistsTab";
import { SearchTab, buildOfflineSearchResults } from "../library/SearchTab";
import { AlbumsTab } from "../library/AlbumsTab";

const emitEvent = (event: string, payload: unknown) => {
  const cbs = eventListeners.get(event);
  if (!cbs) return;
  for (const cb of cbs) cb(payload);
};
const waitDedup = () => new Promise((r) => setTimeout(r, 110));
const TRACKS: TrackItem[] = [
  { id: "t1", uri: "spotify:track:t1", name: "Alpha Track", artist: "Artist A", duration_ms: 180000 },
  { id: "t2", uri: "spotify:track:t2", name: "Beta Track", artist: "Artist B", duration_ms: 210000 },
];

beforeEach(() => {
  vi.clearAllMocks();
  eventListeners.clear();
  setUiLanguage("en");
  setSessionTrackSort({ sortBy: "custom", sortDir: "asc" });
  mockGetAudioFeatures.mockResolvedValue({ ok: true, features: {}, cached_count: 0 });
  mockSmartShufflePlaylist.mockResolvedValue({ ok: true });
  mockSearchSpotify.mockResolvedValue({ ok: true, tracks: [], playlists: [], artists: [], albums: [], shows: [], episodes: [] });
  mockGetVoiceSearchStatus.mockResolvedValue({ enabled: false, available: false, state: "idle" });
  mockStartVoiceSearch.mockResolvedValue({ ok: true });
  mockStopVoiceSearch.mockResolvedValue({ ok: true });
  mockGetBrowseCategories.mockResolvedValue({ ok: true, categories: [] });
  mockGetCategoryPlaylists.mockResolvedValue({ ok: true, playlists: [] });
  mockScanPlaylistDuplicates.mockResolvedValue({ ok: true, duplicates: [] });
  mockCleanPlaylistDuplicates.mockResolvedValue({ ok: true, removed_count: 0 });
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("PlaylistsTab", () => {
  const plEditable: PlaylistItem = {
    id: "pl-1",
    uri: "spotify:playlist:pl-1",
    name: "Editable Mix",
    description: "My mix",
    is_editable: true,
    collaborative: true,
    image_url: "https://img/pl1.png",
    is_mixed: true,
  };
  const plFollowed: PlaylistItem = {
    id: "pl-2",
    uri: "spotify:playlist:pl-2",
    name: "Followed Beats",
    owner_id: "spotify",
    is_editable: false,
  };
  const folders: FolderItem[] = [
    {
      id: "folder-custom",
      name: "Gaming Folders",
      playlist_ids: [plEditable.id],
      playlists: [plEditable],
      subfolders: [
        { id: "folder-sub", name: "Boss Themes", playlist_ids: [plFollowed.id], playlists: [plFollowed], subfolders: [] },
      ],
    },
  ];

  it("handles overview filtering, meta chips, folder expand/rename/delete, create playlist/folder", async () => {
    const onCreatePlaylist = vi.fn().mockResolvedValue(undefined);
    const onCreateFolder = vi.fn().mockResolvedValue(undefined);
    const onRenameFolder = vi.fn().mockResolvedValue(undefined);
    const onDeleteFolder = vi.fn().mockResolvedValue(undefined);
    const onOpenPlaylist = vi.fn();

    render(
      <PlaylistsTab
        folders={folders}
        allUserPlaylists={[plEditable, plFollowed, { id: "pl-3", uri: "spotify:playlist:pl-3", name: "Loose Tracklist" }]}
        activePlaylist={null}
        playlistTracks={[]}
        loadingContent={false}
        audioBackend="librespot"
        mixingBusy={false}
        pinnedUris={new Set(["spotify:playlist:pl-1"])}
        onOpenPlaylist={onOpenPlaylist}
        onClosePlaylist={vi.fn()}
        onPlayTrack={vi.fn()}
        onToggleMix={vi.fn()}
        onToggleLike={vi.fn()}
        onOpenActions={vi.fn()}
        onCreatePlaylist={onCreatePlaylist}
        onCreateFolder={onCreateFolder}
        onRenameFolder={onRenameFolder}
        onDeleteFolder={onDeleteFolder}
      />,
    );

    // Expand folder, rename (cancel then confirm), delete
    fireEvent.click(screen.getByText("Gaming Folders"));
    expect(screen.getByText("Editable Mix")).toBeTruthy();

    fireEvent.click(screen.getAllByLabelText("Rename folder")[0]);
    const renameInput = screen.getByDisplayValue("Gaming Folders");
    fireEvent.change(renameInput, { target: { value: "Renamed Folder" } });
    // Cancel icon is the second span after input
    const confirmIcon = renameInput.nextElementSibling!;
    fireEvent.click(confirmIcon);
    await waitFor(() => expect(onRenameFolder).toHaveBeenCalledWith("folder-custom", "Renamed Folder"));

    fireEvent.click(screen.getAllByLabelText("Delete folder")[0]);
    expect(onDeleteFolder).toHaveBeenCalledWith("folder-custom", "Gaming Folders");

    // Create Folder bar (skip empty, then save — wait past InteractiveRow click dedup)
    fireEvent.click(screen.getByText("New Folder"));
    fireEvent.click(screen.getByText("Save"));
    expect(onCreateFolder).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText("Folder Name"), { target: { value: "Synth" } });
    await waitDedup();
    fireEvent.click(screen.getByText("Save"));
    await waitFor(() => expect(onCreateFolder).toHaveBeenCalledWith("Synth"));

    // Meta filter chips + clear
    fireEvent.click(screen.getByText("Pinned"));
    expect(screen.getByText("Clear")).toBeTruthy();
    fireEvent.click(screen.getByText("Collaborative"));
    fireEvent.click(screen.getByText("Followed"));
    fireEvent.click(screen.getByText("Editable"));
    fireEvent.click(screen.getByText("Clear"));

    // Overview filter empty state
    fireEvent.change(screen.getByLabelText("Filter playlists & folders"), { target: { value: "no-such-playlist" } });
    expect(screen.getByTestId("overview-filter-empty")).toBeTruthy();
  });

  it("handles travel mode empty state and pending edit/delete/clean/audio-filter modals", async () => {
    const onClearPending = vi.fn();
    const onDeletePlaylist = vi.fn().mockResolvedValue(true);
    const onRefreshPlaylist = vi.fn();
    const onModalStateChange = vi.fn();

    const { rerender } = render(
      <PlaylistsTab
        folders={folders}
        allUserPlaylists={[plEditable]}
        activePlaylist={null}
        playlistTracks={[]}
        loadingContent={false}
        audioBackend="librespot"
        mixingBusy={false}
        travelModeEnabled={true}
        offlineDownloads={{}}
        onOpenPlaylist={vi.fn()}
        onClosePlaylist={vi.fn()}
        onPlayTrack={vi.fn()}
        onToggleMix={vi.fn()}
        onToggleLike={vi.fn()}
        onOpenActions={vi.fn()}
        onCreatePlaylist={vi.fn().mockResolvedValue(undefined)}
        onCreateFolder={vi.fn().mockResolvedValue(undefined)}
        onRenameFolder={vi.fn().mockResolvedValue(undefined)}
        onDeleteFolder={vi.fn().mockResolvedValue(undefined)}
      />,
    );
    expect(screen.getByTestId("travel-mode-empty")).toBeTruthy();

    // Detail view with pending delete + pending clean + audio filter modal
    mockGetAudioFeatures.mockResolvedValueOnce({ ok: true, features: { t1: { bpm: 128, energy: 0.8 } }, cached_count: 1 });
    rerender(
      <PlaylistsTab
        folders={folders}
        allUserPlaylists={[plEditable]}
        activePlaylist={plEditable}
        playlistTracks={TRACKS}
        loadingContent={false}
        audioBackend="librespot"
        mixingBusy={false}
        pendingDeletePlaylist={plEditable}
        onClearPendingPlaylistAction={onClearPending}
        onDeletePlaylist={onDeletePlaylist}
        onModalStateChange={onModalStateChange}
        onRefreshPlaylist={onRefreshPlaylist}
        onOpenPlaylist={vi.fn()}
        onClosePlaylist={vi.fn()}
        onPlayTrack={vi.fn()}
        onToggleMix={vi.fn()}
        onToggleLike={vi.fn()}
        onOpenActions={vi.fn()}
        onCreatePlaylist={vi.fn().mockResolvedValue(undefined)}
        onCreateFolder={vi.fn().mockResolvedValue(undefined)}
        onRenameFolder={vi.fn().mockResolvedValue(undefined)}
        onDeleteFolder={vi.fn().mockResolvedValue(undefined)}
      />,
    );

    await waitFor(() => expect(onModalStateChange).toHaveBeenCalledWith(true));
    expect(screen.getAllByText(/Delete Playlist/i).length).toBeGreaterThan(0);
    fireEvent.click(screen.getByText("Cancel"));

    // Open audio features filter modal
    const audioBtn = screen.getByTestId("playlist-audio-filter-btn");
    fireEvent.click(audioBtn);
    await waitFor(() => expect(mockGetAudioFeatures).toHaveBeenCalledWith(["t1", "t2"]));
    fireEvent.click(screen.getByTestId("audio-filter-cancel-btn"));

    // Sort direction toggle
    fireEvent.click(screen.getByTestId("playlist-sort-dir-btn"));

    // Pending clean playlist opens PlaylistCleanerModal
    rerender(
      <PlaylistsTab
        folders={folders}
        allUserPlaylists={[plEditable]}
        activePlaylist={plEditable}
        playlistTracks={TRACKS}
        loadingContent={false}
        audioBackend="librespot"
        mixingBusy={false}
        pendingCleanPlaylist={plEditable}
        onClearPendingPlaylistAction={onClearPending}
        onModalStateChange={onModalStateChange}
        onRefreshPlaylist={onRefreshPlaylist}
        onOpenPlaylist={vi.fn()}
        onClosePlaylist={vi.fn()}
        onPlayTrack={vi.fn()}
        onToggleMix={vi.fn()}
        onToggleLike={vi.fn()}
        onOpenActions={vi.fn()}
        onCreatePlaylist={vi.fn().mockResolvedValue(undefined)}
        onCreateFolder={vi.fn().mockResolvedValue(undefined)}
        onRenameFolder={vi.fn().mockResolvedValue(undefined)}
        onDeleteFolder={vi.fn().mockResolvedValue(undefined)}
      />,
    );
    expect(onClearPending).toHaveBeenCalled();
  });
});

describe("SearchTab", () => {
  it("buildOfflineSearchResults filters downloaded playlists, albums, shows, and episodes", () => {
    const downloads: Record<string, OfflineDownloadItem> = {
      p1: { id: "p1", uri: "spotify:playlist:p1", name: "Roadtrip Mix", type: "playlist", offline_state: "downloaded" } as OfflineDownloadItem,
      a1: { id: "a1", uri: "spotify:album:a1", name: "Roadtrip Album", type: "album", offline_state: "downloaded" } as OfflineDownloadItem,
      s1: { id: "s1", uri: "spotify:show:s1", name: "Roadtrip Pod", type: "show", offline_state: "downloaded" } as OfflineDownloadItem,
      e1: { id: "e1", uri: "spotify:episode:e1", name: "Roadtrip Ep 1", type: "episode", offline_state: "downloaded" } as OfflineDownloadItem,
      skip: { id: "x", uri: "spotify:playlist:x", name: "Other", type: "playlist", offline_state: "not_downloaded" } as OfflineDownloadItem,
    };
    const res = buildOfflineSearchResults("roadtrip", downloads);
    expect(res.playlists).toHaveLength(1);
    expect(res.albums).toHaveLength(1);
    expect(res.shows).toHaveLength(1);
    expect(res.episodes).toHaveLength(1);
  });

  it("renders all result sections, filter chips, tile ordering, load more pagination, and error state", async () => {
    const tenTracks = Array.from({ length: 10 }, (_, i) => ({
      id: `tr-${i}`,
      uri: `spotify:track:tr-${i}`,
      name: `Track ${i}`,
      artist: "Art",
    }));
    const showToast = vi.fn();

    mockSearchSpotify.mockResolvedValueOnce({
      ok: true,
      tracks: Array.from({ length: 10 }, (_, i) => ({
        id: `tr-${9 + i}`,
        uri: `spotify:track:tr-${9 + i}`,
        name: `Track ${9 + i}`,
        artist: "Art",
      })),
    });

    const onSearchTabChange = vi.fn();
    render(
      <SearchTab
        searchQuery="synth"
        searchTab="all"
        onSearchTabChange={onSearchTabChange}
        tileSearchMode={true}
        searchResults={{
          tracks: tenTracks,
          playlists: [{ id: "p1", uri: "spotify:playlist:p1", name: "Synth PL", image_url: "https://img/p.png", track_count: 12 }, { id: "p2", uri: "spotify:playlist:p2", name: "No Art PL" }],
          artists: [{ id: "ar1", name: "Synth Artist", image_url: "https://img/ar.png" }],
          albums: [{ id: "al1", uri: "spotify:album:al1", name: "Synth Album", artist: "Synth Artist", image_url: "https://img/al.png" }],
          shows: [{ id: "sh1", uri: "spotify:show:sh1", name: "Synth Show", publisher: "Pub", image_url: "https://img/sh.png" }, { id: "sh2", uri: "spotify:show:sh2", name: "No Art Show" }],
          episodes: [{ id: "ep1", uri: "spotify:episode:ep1", name: "Synth Ep 1", show_name: "Synth Show" }],
        }}
        showToast={showToast}
        onPlayTrack={vi.fn()}
        onToggleLike={vi.fn()}
        onOpenActions={vi.fn()}
        onOpenPlaylist={vi.fn()}
        onOpenArtist={vi.fn()}
        onOpenAlbum={vi.fn()}
        onOpenShow={vi.fn()}
      />,
    );

    expect(screen.getByText("Synth PL")).toBeTruthy();
    expect(screen.getAllByText("Synth Artist").length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText("Synth Album")).toBeTruthy();
    expect(screen.getAllByText("Synth Show").length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText("Pub")).toBeTruthy();

    // Load more tracks
    await act(async () => {
      fireEvent.click(screen.getByTestId("search-load-more-tracks"));
    });
    await waitFor(() => expect(mockSearchSpotify).toHaveBeenCalledWith("synth", "track", 10, 10));

    // Switch filter chip
    fireEvent.click(screen.getByText("podcasts"));
    expect(onSearchTabChange).toHaveBeenCalledWith("podcasts");

    // Load more error path
    mockSearchSpotify.mockResolvedValueOnce({ ok: false, error: "rate limited" });
    await waitDedup();
    await act(async () => {
      fireEvent.click(screen.getByTestId("search-load-more-tracks"));
    });
    await waitFor(() => expect(screen.getByText("Search Error")).toBeTruthy());
    expect(showToast).toHaveBeenCalledWith("rate limited");

    // Empty results state (fresh mount without prior searchError)
    const { unmount: unmountSearch } = render(
      <SearchTab
        searchQuery="empty-query"
        searchTab="all"
        searchResults={{}}
        onPlayTrack={vi.fn()}
        onToggleLike={vi.fn()}
        onOpenActions={vi.fn()}
        onOpenPlaylist={vi.fn()}
        onOpenArtist={vi.fn()}
        onOpenAlbum={vi.fn()}
      />,
    );
    expect(screen.getByText("No Results Found")).toBeTruthy();
    unmountSearch();
  });

  it("handles voice search unavailable, start/stop, level meter events, local fallback, empty and unavailable payloads", async () => {
    const showToast = vi.fn();
    mockGetVoiceSearchStatus.mockResolvedValueOnce({ enabled: true, available: true, state: "idle" });
    mockStartVoiceSearch.mockRejectedValueOnce(new Error("mic busy"));

    const { unmount } = render(
      <SearchTab
        searchQuery=""
        travelModeEnabled={true}
        offlineDownloads={{}}
        onPlayTrack={vi.fn()}
        onToggleLike={vi.fn()}
        onOpenActions={vi.fn()}
        onOpenPlaylist={vi.fn()}
        onOpenArtist={vi.fn()}
        onOpenAlbum={vi.fn()}
        showToast={showToast}
      />,
    );

    await waitFor(() => expect(mockGetVoiceSearchStatus).toHaveBeenCalledTimes(1));
    await act(async () => {
      fireEvent.click(screen.getByTestId("voice-search-mic-btn"));
    });
    await waitFor(() => expect(showToast).toHaveBeenCalledTimes(1));

    // Listening state + level meter events (valid, invalid, NaN)
    act(() => {
      emitEvent("voice_search_state", { state: "listening" });
    });
    expect(screen.getByTestId("voice-search-status-bar")).toBeTruthy();
    expect(screen.getByTestId("voice-search-level-meter")).toBeTruthy();

    act(() => {
      emitEvent("voice_search_level", null);
      emitEvent("voice_search_level", { level: Number.NaN });
      emitEvent("voice_search_level", { level: 0.75 });
    });

    // Clicking mic while listening stops it (wait past InteractiveRow click dedup)
    await waitDedup();
    fireEvent.click(screen.getByTestId("voice-search-mic-btn"));
    expect(mockStopVoiceSearch).toHaveBeenCalledTimes(1);

    // Local fallback + search query action
    act(() => {
      emitEvent("voice_search_state", { state: "idle", action: "search", query: "zelda", source: "local", fallback: true });
    });
    expect(screen.getByTestId("voice-search-local-badge")).toBeTruthy();

    // Empty and unavailable payloads
    act(() => {
      emitEvent("voice_search_state", { state: "idle", action: "empty" });
      emitEvent("voice_search_state", { state: "idle", reason: "unavailable" });
    });
    expect(showToast).toHaveBeenCalledTimes(3);

    // Back to listening and unmount stops voice search
    act(() => {
      emitEvent("voice_search_state", { state: "listening" });
    });
    unmount();
    expect(mockStopVoiceSearch).toHaveBeenCalledTimes(2);
  });
});

describe("AlbumsTab", () => {
  const albumWithArt: AlbumItem = {
    id: "al-1",
    uri: "spotify:album:al-1",
    name: "Art Album",
    artist: "Artist One",
    image_url: "https://img/al1.png",
    track_count: 10,
  };
  const albumNoArt: AlbumItem = {
    id: "al-2",
    uri: "spotify:album:al-2",
    name: "Plain Album",
    artist: "Artist Two",
  };

  it("renders list view with loading, travel mode empty, filtering, pinned badge, and focus callback", () => {
    const onOpenAlbum = vi.fn();
    const onFocusCollection = vi.fn();

    const { rerender } = render(
      <AlbumsTab
        savedAlbums={[]}
        activeAlbum={null}
        albumTracks={[]}
        loadingContent={true}
        onOpenAlbum={onOpenAlbum}
        onCloseAlbum={vi.fn()}
        onPlayTrack={vi.fn()}
        onToggleLike={vi.fn()}
        onOpenActions={vi.fn()}
      />,
    );
    expect(screen.queryByTestId("mock-virtual-list")).toBeNull();

    rerender(
      <AlbumsTab
        savedAlbums={[albumWithArt]}
        activeAlbum={null}
        albumTracks={[]}
        loadingContent={false}
        travelModeEnabled={true}
        offlineDownloads={{}}
        onOpenAlbum={onOpenAlbum}
        onCloseAlbum={vi.fn()}
        onPlayTrack={vi.fn()}
        onToggleLike={vi.fn()}
        onOpenActions={vi.fn()}
      />,
    );
    expect(screen.getByTestId("travel-mode-empty")).toBeTruthy();

    rerender(
      <AlbumsTab
        savedAlbums={[albumWithArt, albumNoArt]}
        activeAlbum={null}
        albumTracks={[]}
        loadingContent={false}
        pinnedUris={new Set([albumWithArt.uri])}
        onOpenAlbum={onOpenAlbum}
        onCloseAlbum={vi.fn()}
        onPlayTrack={vi.fn()}
        onToggleLike={vi.fn()}
        onOpenActions={vi.fn()}
        onFocusCollection={onFocusCollection}
      />,
    );
    expect(screen.getByText("Art Album")).toBeTruthy();
    expect(screen.getByText("Plain Album")).toBeTruthy();
    fireEvent.click(screen.getByText("Art Album"));
    expect(onOpenAlbum).toHaveBeenCalledWith(albumWithArt);
  });

  it("renders album detail view with play, offline download, progress bar, album radio error path, pin toggle, and track keys", async () => {
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const onCloseAlbum = vi.fn();
    const onPlayTrack = vi.fn();
    const onTogglePin = vi.fn();
    const onToggleOfflineDownload = vi.fn();
    const onStartAlbumRadio = vi.fn().mockRejectedValueOnce(new Error("radio failed"));

    const downloading: Record<string, OfflineDownloadItem> = {
      [albumWithArt.uri]: {
        uri: albumWithArt.uri,
        name: albumWithArt.name,
        type: "album",
        offline_state: "downloading",
        offline_progress: 45,
      } as unknown as OfflineDownloadItem,
    };

    const { rerender } = render(
      <AlbumsTab
        savedAlbums={[albumWithArt]}
        activeAlbum={albumWithArt}
        albumTracks={[
          { _rowKey: "rk-1", name: "Track RK" },
          { uri: "spotify:track:u2", name: "Track URI" },
          { id: "id-3", name: "Track ID" },
          { name: "Track IDX" },
        ]}
        loadingContent={false}
        travelModeEnabled={true}
        offlineDownloads={downloading}
        pinnedUris={new Set([albumWithArt.uri])}
        onOpenAlbum={vi.fn()}
        onCloseAlbum={onCloseAlbum}
        onPlayTrack={onPlayTrack}
        onToggleLike={vi.fn()}
        onOpenActions={vi.fn()}
        onTogglePin={onTogglePin}
        onToggleOfflineDownload={onToggleOfflineDownload}
        onStartAlbumRadio={onStartAlbumRadio}
      />,
    );

    expect(screen.getByLabelText("Downloading 45%")).toBeTruthy();
    fireEvent.click(screen.getByText("← Back (B)"));
    expect(onCloseAlbum).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByText("Play Album"));
    expect(onPlayTrack).toHaveBeenCalledWith("", albumWithArt.uri);

    fireEvent.click(screen.getByText("Album Radio"));
    await waitFor(() => expect(errSpy).toHaveBeenCalled());

    fireEvent.click(screen.getByLabelText("Unpin from QAM"));
    expect(onTogglePin).toHaveBeenCalledWith(expect.objectContaining({ uri: albumWithArt.uri, type: "album" }));

    // Empty tracks state
    rerender(
      <AlbumsTab
        savedAlbums={[albumWithArt]}
        activeAlbum={albumWithArt}
        albumTracks={[]}
        loadingContent={false}
        onOpenAlbum={vi.fn()}
        onCloseAlbum={onCloseAlbum}
        onPlayTrack={onPlayTrack}
        onToggleLike={vi.fn()}
        onOpenActions={vi.fn()}
      />,
    );
    expect(screen.queryByTestId("mock-virtual-list")).toBeNull();
  });
});
