import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

vi.mock("@decky/ui", async () => {
  const { createDeckyUiMock } = await import("../../test/deckyUiMock");
  const base = createDeckyUiMock();
  return {
    ...base,
    Dropdown: (props: Record<string, unknown>) =>
      React.createElement(base.DropdownItem, props as Parameters<typeof base.DropdownItem>[0]),
  };
});

const mockToast = vi.fn();
vi.mock("@decky/api", () => ({
  toaster: { toast: (...args: unknown[]) => mockToast(...args) },
  callable: () => async () => ({}),
}));

const mockRpc = {
  smartShufflePlaylist: vi.fn(),
};
vi.mock("../../core/rpcClient", () => ({
  rpcClient: {
    smartShufflePlaylist: (...args: unknown[]) => mockRpc.smartShufflePlaylist(...args),
  },
}));

vi.mock("../../shared/components/DeckifyImage", () => ({
  DeckifyImage: (props: Record<string, unknown>) => (
    <div data-testid="deckify-image" data-src={String(props.src ?? "")} />
  ),
}));

import { deletePlaylistWithAbort, runPlaylistSmartShuffle } from "./playlistSmartShuffle";
import {
  PlaylistDeleteConfirmModal,
  PlaylistFormPanel,
  renderPlaylistDetailView,
} from "./PlaylistDetailView";
import { AlbumsTab } from "./AlbumsTab";
import { ArtistsTab } from "./ArtistsTab";
import { PodcastsTab, EpisodeRow, ShowEpisodesView } from "./PodcastsTab";
import { AlbumItem, ArtistItem, EpisodeItem, PlaylistItem, ShowItem, TrackItem } from "../../contracts/types";
import { setUiLanguage } from "../../i18n";

function makeTrack(id: string, overrides: Partial<TrackItem> = {}): TrackItem {
  return {
    id,
    name: `Track ${id}`,
    artist: `Artist ${id}`,
    album: `Album ${id}`,
    uri: `spotify:track:${id}`,
    duration_ms: 180000,
    ...overrides,
  };
}

function makePlaylist(id: string, overrides: Partial<PlaylistItem> = {}): PlaylistItem {
  return {
    id,
    name: `Playlist ${id}`,
    uri: `spotify:playlist:${id}`,
    track_count: 2,
    is_editable: true,
    ...overrides,
  };
}

function makeAlbum(id: string, overrides: Partial<AlbumItem> = {}): AlbumItem {
  return {
    id,
    name: `Album ${id}`,
    artist: `Artist ${id}`,
    uri: `spotify:album:${id}`,
    track_count: 10,
    ...overrides,
  };
}

function makeArtist(id: string, overrides: Partial<ArtistItem> = {}): ArtistItem {
  return {
    id,
    name: `Artist ${id}`,
    ...overrides,
  };
}

function makeShow(id: string, overrides: Partial<ShowItem> = {}): ShowItem {
  return {
    id,
    name: `Show ${id}`,
    publisher: "Publisher",
    uri: `spotify:show:${id}`,
    total_episodes: 5,
    ...overrides,
  };
}

function makeEpisode(id: string, overrides: Partial<EpisodeItem> = {}): EpisodeItem {
  return {
    id,
    name: `Episode ${id}`,
    show_name: "Show A",
    uri: `spotify:episode:${id}`,
    duration_ms: 600000,
    ...overrides,
  };
}

describe("playlistSmartShuffle helpers", () => {
  beforeEach(() => {
    setUiLanguage("en");
    vi.clearAllMocks();
  });

  it("handles deletePlaylistWithAbort success, null, abort, and error", async () => {
    const onCleared = vi.fn();
    await deletePlaylistWithAbort({ confirmDeletePlaylist: null, onCleared });
    expect(onCleared).not.toHaveBeenCalled();

    const pl = makePlaylist("p1");
    await deletePlaylistWithAbort({
      confirmDeletePlaylist: pl,
      onDeletePlaylist: vi.fn().mockResolvedValue(true),
      onCleared,
    });
    expect(onCleared).toHaveBeenCalledTimes(1);

    const ac = new AbortController();
    ac.abort();
    await deletePlaylistWithAbort({
      confirmDeletePlaylist: pl,
      onDeletePlaylist: vi.fn().mockRejectedValue(new Error("aborted")),
      signal: ac.signal,
      onCleared,
    });
    expect(mockToast).not.toHaveBeenCalled();

    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    await deletePlaylistWithAbort({
      confirmDeletePlaylist: pl,
      onDeletePlaylist: vi.fn().mockRejectedValue(new Error("Boom delete")),
      onCleared,
    });
    expect(mockToast).toHaveBeenCalledWith(expect.objectContaining({ body: "Boom delete" }));

    await deletePlaylistWithAbort({
      confirmDeletePlaylist: pl,
      onDeletePlaylist: vi.fn().mockRejectedValue("plain-err"),
      onCleared,
    });
    expect(mockToast).toHaveBeenCalledWith(
      expect.objectContaining({ body: "Failed to delete playlist. Please try again." }),
    );
    errSpy.mockRestore();
  });

  it("handles runPlaylistSmartShuffle normal, fallback, error, and guards", async () => {
    const setSmartShuffling = vi.fn();
    const setSmartShuffleActive = vi.fn();
    const t = (k: string) => k;

    await runPlaylistSmartShuffle({
      activePlaylist: null,
      playlistTracks: [],
      smartShuffling: false,
      setSmartShuffling,
      setSmartShuffleActive,
      t: t as Parameters<typeof runPlaylistSmartShuffle>[0]["t"],
    });
    expect(mockRpc.smartShufflePlaylist).not.toHaveBeenCalled();

    mockRpc.smartShufflePlaylist.mockResolvedValueOnce({ ok: true, used_fallback: false });
    await runPlaylistSmartShuffle({
      activePlaylist: makePlaylist("p1"),
      playlistTracks: [makeTrack("1"), makeTrack("2")],
      smartShuffling: false,
      setSmartShuffling,
      setSmartShuffleActive,
      t: t as Parameters<typeof runPlaylistSmartShuffle>[0]["t"],
    });
    expect(setSmartShuffleActive).toHaveBeenCalledWith(true);
    expect(mockToast).toHaveBeenCalledWith(expect.objectContaining({ body: "smartShuffle.activeToast" }));

    mockRpc.smartShufflePlaylist.mockResolvedValueOnce({ ok: true, used_fallback: true });
    await runPlaylistSmartShuffle({
      activePlaylist: makePlaylist("p1"),
      playlistTracks: [makeTrack("1")],
      smartShuffling: false,
      setSmartShuffling,
      setSmartShuffleActive,
      t: t as Parameters<typeof runPlaylistSmartShuffle>[0]["t"],
    });
    expect(mockToast).toHaveBeenCalledWith(expect.objectContaining({ body: "smartShuffle.fallbackToast" }));

    const debugSpy = vi.spyOn(console, "debug").mockImplementation(() => {});
    mockRpc.smartShufflePlaylist.mockRejectedValueOnce(new Error("fail"));
    await runPlaylistSmartShuffle({
      activePlaylist: makePlaylist("p1"),
      playlistTracks: [],
      smartShuffling: false,
      setSmartShuffling,
      setSmartShuffleActive,
      t: t as Parameters<typeof runPlaylistSmartShuffle>[0]["t"],
    });
    expect(setSmartShuffling).toHaveBeenLastCalledWith(false);
    debugSpy.mockRestore();
  });
});

describe("PlaylistDetailView gap coverage", () => {
  beforeEach(() => {
    setUiLanguage("en");
    vi.clearAllMocks();
  });

  it("validates, submits, and shows error in PlaylistFormPanel", async () => {
    const onSubmit = vi.fn().mockRejectedValueOnce(new Error("Save failed")).mockResolvedValueOnce(undefined);
    const onCancel = vi.fn();
    render(
      <PlaylistFormPanel
        title="New Playlist"
        submitLabel="Create"
        onSubmit={onSubmit}
        onCancel={onCancel}
      />,
    );

    fireEvent.click(screen.getByText("Create"));
    expect(screen.getByTestId("playlist-form-error").textContent).toContain("cannot be empty");

    const inputs = screen.getAllByRole("textbox");
    fireEvent.change(inputs[0], { target: { value: "My Mix" } });
    fireEvent.change(inputs[1], { target: { value: "Desc" } });
    await new Promise((r) => setTimeout(r, 100));
    fireEvent.click(screen.getByText("Create"));
    expect(await screen.findByText("Save failed")).toBeTruthy();

    await new Promise((r) => setTimeout(r, 100));
    fireEvent.click(screen.getByText("Create"));
    await waitFor(() => expect(onSubmit).toHaveBeenLastCalledWith("My Mix", "Desc"));
    fireEvent.click(screen.getByText("Cancel"));
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it("renders PlaylistDeleteConfirmModal for editable and non-editable playlists", () => {
    const onConfirm = vi.fn().mockResolvedValue(undefined);
    const onCancel = vi.fn();
    const { rerender } = render(
      <PlaylistDeleteConfirmModal playlist={makePlaylist("p1", { is_editable: true })} onConfirm={onConfirm} onCancel={onCancel} />,
    );
    expect(screen.getByText("Delete Playlist")).toBeTruthy();
    fireEvent.click(screen.getByTestId("playlist-delete-confirm"));
    expect(onConfirm).toHaveBeenCalledTimes(1);

    rerender(
      <PlaylistDeleteConfirmModal playlist={makePlaylist("p2", { is_editable: false })} onConfirm={onConfirm} onCancel={onCancel} />,
    );
    expect(screen.getByText("Unfollow Playlist")).toBeTruthy();
    fireEvent.click(screen.getByTestId("playlist-delete-cancel"));
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it("renders renderPlaylistDetailView with edit panel, mix toggle, offline download, and filtered empty state", () => {
    const onResetAllFilters = vi.fn();
    const onToggleMix = vi.fn();
    const onTogglePin = vi.fn();
    const onToggleOfflineDownload = vi.fn();
    const onSmartShuffle = vi.fn();
    const onClosePlaylist = vi.fn();
    const onStartEdit = vi.fn();
    const onRequestDelete = vi.fn();
    const pl = makePlaylist("p1", { description: "<b>Cool</b> list", is_mixed: false, is_editable: true });

    const { rerender } = render(
      <div>
        {renderPlaylistDetailView({
          activePlaylist: pl,
          playlistUri: pl.uri,
          playlistTracks: [makeTrack("t1")],
          stableTracks: [makeTrack("t1")],
          loadingContent: false,
          audioBackend: "spotify_client",
          mixingBusy: false,
          pinnedUris: new Set([pl.uri]),
          trackFilter: "nomatch",
          trackMetaFilter: "all",
          trackSortBy: "custom",
          trackSortDir: "asc",
          audioFilter: { bpmMin: 40, bpmMax: 220, energyMin: 0, energyMax: 100 },
          featuresById: {},
          smartShuffleActive: true,
          smartShuffling: false,
          smartShuffleLabel: "Smart Shuffle",
          emptyFilteredLabel: "No matching tracks",
          resetFiltersLabel: "Reset Filters",
          editingPlaylist: pl,
          grabbedKey: null,
          onTrackFilterChange: vi.fn(),
          onTrackMetaFilterChange: vi.fn(),
          onTrackSortChange: vi.fn(),
          onTrackSortDirToggle: vi.fn(),
          onOpenAudioFilter: vi.fn(),
          onResetAllFilters,
          onSmartShuffle,
          onClosePlaylist,
          onPlayTrack: vi.fn(),
          onTogglePin,
          onToggleMix,
          onToggleLike: vi.fn(),
          onOpenActions: vi.fn(),
          onStartEdit,
          onCancelEdit: vi.fn(),
          onRequestDelete,
          onGamepadDirection: () => false,
          onGrabTrack: vi.fn(),
          onCommitGrab: vi.fn(),
          offlineDownloads: { [pl.uri]: { uri: pl.uri, state: "downloading", progress: 45 } as unknown as NonNullable<Parameters<typeof renderPlaylistDetailView>[0]["offlineDownloads"]>[string] },
          onToggleOfflineDownload,
          emptyHeading: "Empty",
          emptyBody: "No tracks",
        })}
      </div>,
    );

    expect(screen.getByTestId("playlist-form-panel")).toBeTruthy();
    expect(screen.getByTestId("track-filter-empty")).toBeTruthy();
    fireEvent.click(screen.getByTestId("playlist-filter-empty-reset"));
    expect(onResetAllFilters).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByTestId("smart-shuffle-btn"));
    expect(onSmartShuffle).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByText("Enable Mix"));
    expect(onToggleMix).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByLabelText("Unpin from QAM"));
    expect(onTogglePin).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByTestId("edit-playlist-details-btn"));
    expect(onStartEdit).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByTestId("delete-playlist-btn"));
    expect(onRequestDelete).toHaveBeenCalledTimes(1);

    rerender(
      <div>
        {renderPlaylistDetailView({
          activePlaylist: makePlaylist("p2", { is_editable: false }),
          playlistUri: "spotify:playlist:p2",
          playlistTracks: [],
          stableTracks: [],
          loadingContent: false,
          audioBackend: "librespot",
          mixingBusy: false,
          trackFilter: "",
          trackMetaFilter: "all",
          trackSortBy: "custom",
          trackSortDir: "asc",
          audioFilter: { bpmMin: 40, bpmMax: 220, energyMin: 0, energyMax: 100 },
          featuresById: {},
          smartShuffleActive: false,
          smartShuffling: true,
          smartShuffleLabel: "Shuffling...",
          emptyFilteredLabel: "No matching tracks",
          resetFiltersLabel: "Reset Filters",
          editingPlaylist: null,
          grabbedKey: null,
          onTrackFilterChange: vi.fn(),
          onTrackMetaFilterChange: vi.fn(),
          onTrackSortChange: vi.fn(),
          onTrackSortDirToggle: vi.fn(),
          onOpenAudioFilter: vi.fn(),
          onResetAllFilters,
          onSmartShuffle,
          onClosePlaylist,
          onPlayTrack: vi.fn(),
          onToggleMix,
          onToggleLike: vi.fn(),
          onOpenActions: vi.fn(),
          onStartEdit,
          onCancelEdit: vi.fn(),
          onRequestDelete,
          onGamepadDirection: () => false,
          onGrabTrack: vi.fn(),
          onCommitGrab: vi.fn(),
          emptyHeading: "Empty Playlist",
          emptyBody: "Add tracks",
        })}
      </div>,
    );
    expect(screen.getByText("Empty Playlist")).toBeTruthy();
  });
});

describe("AlbumsTab, ArtistsTab, PodcastsTab gap coverage", () => {
  beforeEach(() => {
    setUiLanguage("en");
    vi.clearAllMocks();
  });

  it("covers AlbumsTab travel mode, pin, radio, offline download, and empty states", () => {
    const onStartAlbumRadio = vi.fn().mockResolvedValue(undefined);
    const onTogglePin = vi.fn();
    const onToggleOfflineDownload = vi.fn();
    const onPlayTrack = vi.fn();
    const alb = makeAlbum("a1", { image_url: "https://img/a1.jpg" });

    const { rerender } = render(
      <AlbumsTab
        savedAlbums={[alb]}
        activeAlbum={null}
        albumTracks={[]}
        loadingContent={false}
        travelModeEnabled
        offlineDownloads={{}}
        onOpenAlbum={vi.fn()}
        onCloseAlbum={vi.fn()}
        onPlayTrack={onPlayTrack}
        onToggleLike={vi.fn()}
        onOpenActions={vi.fn()}
      />,
    );
    expect(screen.getByTestId("travel-mode-empty")).toBeTruthy();

    rerender(
      <AlbumsTab
        savedAlbums={[alb]}
        activeAlbum={alb}
        albumTracks={[makeTrack("t1")]}
        loadingContent={false}
        pinnedUris={new Set([alb.uri])}
        onTogglePin={onTogglePin}
        onStartAlbumRadio={onStartAlbumRadio}
        onToggleOfflineDownload={onToggleOfflineDownload}
        offlineDownloads={{ [alb.uri]: { uri: alb.uri, state: "downloading", progress: 60 } as unknown as NonNullable<Parameters<typeof AlbumsTab>[0]["offlineDownloads"]>[string] }}
        onOpenAlbum={vi.fn()}
        onCloseAlbum={vi.fn()}
        onPlayTrack={onPlayTrack}
        onToggleLike={vi.fn()}
        onOpenActions={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByText("Play Album"));
    expect(onPlayTrack).toHaveBeenCalledWith("", alb.uri);
    fireEvent.click(screen.getByText("Album Radio"));
    expect(onStartAlbumRadio).toHaveBeenCalledWith(alb);
    fireEvent.click(screen.getByLabelText("Unpin from QAM"));
    expect(onTogglePin).toHaveBeenCalledTimes(1);

    rerender(
      <AlbumsTab
        savedAlbums={[]}
        activeAlbum={alb}
        albumTracks={[]}
        loadingContent={false}
        onOpenAlbum={vi.fn()}
        onCloseAlbum={vi.fn()}
        onPlayTrack={onPlayTrack}
        onToggleLike={vi.fn()}
        onOpenActions={vi.fn()}
      />,
    );
    expect(screen.getByText("Nothing here yet")).toBeTruthy();
  });

  it("covers ArtistsTab detail, radio, load more tracks, albums, and empty state", () => {
    const onStartArtistRadio = vi.fn().mockResolvedValue(undefined);
    const onLoadMoreArtistTracks = vi.fn().mockResolvedValue(undefined);
    const onOpenAlbum = vi.fn();
    const art = makeArtist("ar1", { image_url: "https://img/ar1.jpg" });
    const alb = makeAlbum("a1", { image_url: "https://img/a1.jpg" });

    const { rerender } = render(
      <ArtistsTab
        followedArtists={[art]}
        activeArtist={art}
        artistTopTracks={[makeTrack("t1")]}
        artistAlbums={[alb]}
        artistAllTracks={[makeTrack("t2")]}
        hasMoreAllTracks
        loadingAllTracks={false}
        loadingContent={false}
        onOpenArtist={vi.fn()}
        onCloseArtist={vi.fn()}
        onOpenAlbum={onOpenAlbum}
        onPlayTrack={vi.fn()}
        onToggleLike={vi.fn()}
        onOpenActions={vi.fn()}
        onLoadMoreArtistTracks={onLoadMoreArtistTracks}
        onStartArtistRadio={onStartArtistRadio}
      />,
    );

    fireEvent.click(screen.getByText("Start Artist Radio"));
    expect(onStartArtistRadio).toHaveBeenCalledWith(art);
    fireEvent.click(screen.getByText("Album a1"));
    expect(onOpenAlbum).toHaveBeenCalledWith(alb);
    fireEvent.click(screen.getByText("Load More Tracks"));
    expect(onLoadMoreArtistTracks).toHaveBeenCalledTimes(1);

    rerender(
      <ArtistsTab
        followedArtists={[]}
        activeArtist={art}
        artistTopTracks={[]}
        artistAlbums={[]}
        artistAllTracks={[]}
        loadingContent={false}
        onOpenArtist={vi.fn()}
        onCloseArtist={vi.fn()}
        onOpenAlbum={onOpenAlbum}
        onPlayTrack={vi.fn()}
        onToggleLike={vi.fn()}
        onOpenActions={vi.fn()}
      />,
    );
    expect(screen.getAllByText("Nothing here yet").length).toBeGreaterThanOrEqual(1);
  });

  it("covers PodcastsTab travel mode, EpisodeRow progress, and ShowEpisodesView", () => {
    const onPlayTrack = vi.fn();
    const onToggleOfflineDownload = vi.fn();
    const epPlayed = makeEpisode("e1", { fully_played: true, image_url: "https://img/e1.jpg" });
    const epProg = makeEpisode("e2", { resume_position_ms: 120000, duration_ms: 600000 });
    const show = makeShow("s1", { image_url: "https://img/s1.jpg" });

    const { rerender } = render(
      <PodcastsTab
        savedShows={[show]}
        savedEpisodes={[epPlayed, epProg]}
        travelModeEnabled
        offlineDownloads={{}}
        onPlayTrack={onPlayTrack}
      />,
    );
    expect(screen.getByTestId("travel-mode-empty")).toBeTruthy();

    rerender(
      <ShowEpisodesView
        activeShow={show}
        episodes={[epPlayed, epProg]}
        filter="all"
        onFilterChange={vi.fn()}
        onCloseShow={vi.fn()}
        onPlayTrack={onPlayTrack}
        offlineDownloads={{ [show.uri]: { uri: show.uri, state: "downloading", progress: 25 } as unknown as NonNullable<Parameters<typeof PodcastsTab>[0]["offlineDownloads"]>[string] }}
        onToggleOfflineDownload={onToggleOfflineDownload}
      />,
    );
    expect(screen.getByText("Played")).toBeTruthy();
    fireEvent.click(screen.getByText("Episode e1"));
    expect(onPlayTrack).toHaveBeenCalledWith(epPlayed.uri);

    rerender(
      <EpisodeRow
        episode={epProg}
        onPlayTrack={onPlayTrack}
        onToggleOfflineDownload={onToggleOfflineDownload}
      />,
    );
    expect(screen.getByText("Episode e2")).toBeTruthy();
  });
});
