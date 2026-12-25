import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { FolderItem, PlaylistItem, TrackItem } from "../../contracts/types";

vi.mock("@decky/ui", async () => {
  const React = await import("react");
  const { createDeckyUiMock } = await import("../../test/deckyUiMock");
  const base = createDeckyUiMock();
  return {
    ...base,
    Dropdown: (props: Record<string, unknown>) =>
      React.createElement(base.DropdownItem, props as Parameters<typeof base.DropdownItem>[0]),
  };
});

vi.mock("@decky/api", () => ({
  toaster: { toast: vi.fn() },
  callable: () => async () => ({}),
}));

const mockRpc = vi.hoisted(() => ({
  getAudioFeatures: vi.fn(),
  smartShufflePlaylist: vi.fn(),
  cleanPlaylistDuplicates: vi.fn(),
  scanPlaylistIssues: vi.fn(),
  getDiscoveryFeed: vi.fn(),
  playAiDj: vi.fn(),
  getNewDrops: vi.fn(),
  refreshNewDrops: vi.fn(),
}));

vi.mock("../../core/rpcClient", () => ({
  rpcClient: new Proxy(
    {},
    {
      get: (_target, prop: string | symbol) => {
        if (typeof prop === "symbol" || prop === "then") return undefined;
        if (prop in mockRpc) {
          return (...args: unknown[]) =>
            (mockRpc as Record<string, (...a: unknown[]) => unknown>)[prop](...args);
        }
        return vi.fn().mockResolvedValue({ ok: true });
      },
    },
  ),
}));

vi.mock("../../shared/components/DeckifyImage", () => ({
  DeckifyImage: (p: { src?: string }) => (
    <div data-testid="deckify-image" data-src={String(p.src ?? "")} />
  ),
}));

vi.mock("../../shared/components/VirtualList", async () => {
  const React = await import("react");
  return {
    VirtualList: React.forwardRef(function MockVirtualList(
      p: {
        items: unknown[];
        renderItem: (item: unknown, idx: number) => React.ReactNode;
        emptyState?: React.ReactNode;
        getItemKey?: (item: unknown, idx: number) => React.Key;
      },
      _ref: React.ForwardedRef<unknown>,
    ) {
      if (!p.items.length) return p.emptyState ?? null;
      return (
        <div data-testid="mock-virtual-list">
          {p.items.map((item, idx) => (
            <div key={p.getItemKey ? p.getItemKey(item, idx) : idx}>
              {p.renderItem(item, idx)}
            </div>
          ))}
        </div>
      );
    }),
  };
});

import { PlaylistsTab, renderMetaFilterBar, type PlaylistsTabProps } from "./PlaylistsTab";
import {
  DiscoveryTab,
  stripHtmlTags,
  type DiscoveryTabProps,
} from "./DiscoveryTab";

function makePlaylistsProps(overrides: Partial<PlaylistsTabProps> = {}): PlaylistsTabProps {
  return {
    folders: [],
    allUserPlaylists: [],
    activePlaylist: null,
    playlistTracks: [],
    loadingContent: false,
    audioBackend: "librespot",
    mixingBusy: false,
    onOpenPlaylist: vi.fn(),
    onClosePlaylist: vi.fn(),
    onPlayTrack: vi.fn(),
    onToggleMix: vi.fn(),
    onToggleLike: vi.fn(),
    onOpenActions: vi.fn(),
    onCreatePlaylist: vi.fn().mockResolvedValue(undefined),
    onCreateFolder: vi.fn().mockResolvedValue(undefined),
    onRenameFolder: vi.fn().mockResolvedValue(undefined),
    onDeleteFolder: vi.fn().mockResolvedValue(undefined),
    onUpdatePlaylistDetails: vi.fn().mockResolvedValue(true),
    onDeletePlaylist: vi.fn().mockResolvedValue(true),
    onReorderPlaylistTrack: vi.fn().mockResolvedValue(true),
    onRemovePlaylistTrack: vi.fn().mockResolvedValue(undefined),
    onRefreshPlaylist: vi.fn(),
    onModalStateChange: vi.fn(),
    onClearPendingPlaylistAction: vi.fn(),
    ...overrides,
  };
}

function makeTracks(count: number): TrackItem[] {
  return Array.from({ length: count }, (_, i) => ({
    id: `t${i}`,
    uri: `spotify:track:t${i}`,
    name: `Track ${i}`,
    artist: `Artist ${i}`,
    album: `Album ${i}`,
    duration_ms: 180000,
  }));
}


describe("PlaylistsTab & helpers (R12 gap50)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRpc.getAudioFeatures.mockResolvedValue({ ok: true, features: {}, cached_count: 0 });
    mockRpc.scanPlaylistIssues.mockResolvedValue({ ok: true, duplicates: [], dead_tracks: [] });
  });

  it("renderMetaFilterBar selects chips and triggers onClear", () => {
    const onSelect = vi.fn();
    const onClear = vi.fn();
    render(
      renderMetaFilterBar({
        chips: [
          { id: "all", label: "All" },
          { id: "liked", label: "Liked" },
        ],
        activeId: "all",
        onSelect,
        testId: "meta-bar",
        onClear,
      }),
    );
    fireEvent.click(screen.getByText("Liked"));
    expect(onSelect).toHaveBeenCalledWith("liked");
    fireEvent.click(screen.getByText("Clear"));
    expect(onClear).toHaveBeenCalledTimes(1);
  });

  it("overview handles creating playlists/folders, filtering, meta chips, travel mode, and empty states", async () => {
    const onCreatePlaylist = vi.fn().mockResolvedValue(undefined);
    const onCreateFolder = vi.fn().mockResolvedValue(undefined);
    const onRenameFolder = vi.fn().mockResolvedValue(undefined);
    const onDeleteFolder = vi.fn().mockResolvedValue(undefined);
    const onOpenPlaylist = vi.fn();
    const onFocusTrack = vi.fn();
    const onFocusCollection = vi.fn();
    const onExitTravelMode = vi.fn();

    const pEditable: PlaylistItem = {
      id: "p1",
      uri: "spotify:playlist:p1",
      name: "Chill Beats",
      description: "Night vibes",
      owner_id: "me",
      is_editable: true,
      collaborative: true,
      is_mixed: true,
      image_url: "https://img/p1.jpg",
    };
    const pFollowed: PlaylistItem = {
      id: "p2",
      uri: "spotify:playlist:p2",
      name: "Followed Rock",
      is_editable: false,
    };
    const folders: FolderItem[] = [
      {
        id: "folder-custom",
        name: "My Folder",
        playlists: [pEditable],
        playlist_ids: ["p1"],
        subfolders: [{ id: "folder-sub", name: "Sub Folder", playlists: [], playlist_ids: [], subfolders: [] }],
      },
      {
        id: "sys-root",
        name: "System Folder",
        playlists: [],
        playlist_ids: [],
        subfolders: [],
      },
    ];

    const { rerender } = render(
      <PlaylistsTab
        {...makePlaylistsProps({
          folders,
          allUserPlaylists: [pEditable, pFollowed],
          pinnedUris: new Set(["spotify:playlist:p1"]),
          onCreatePlaylist,
          onCreateFolder,
          onRenameFolder,
          onDeleteFolder,
          onOpenPlaylist,
          onFocusTrack,
          onFocusCollection,
        })}
      />,
    );

    // Expand custom folder, focus and open playlist
    fireEvent.click(screen.getByText("My Folder"));
    expect(screen.getByText("Sub Folder")).toBeTruthy();
    const chillRow = screen.getByText("Chill Beats");
    fireEvent.focus(chillRow);
    expect(onFocusTrack).toHaveBeenCalledWith(null);
    expect(onFocusCollection).toHaveBeenCalledWith(
      expect.objectContaining({ uri: "spotify:playlist:p1", type: "playlist" }),
    );
    fireEvent.click(chillRow);
    expect(onOpenPlaylist).toHaveBeenCalledWith(pEditable);
    expect(screen.getByText("MIX")).toBeTruthy();

    // Rename folder (confirm empty skips, confirm non-empty calls, cancel closes)
    const renameBtns = screen.getAllByLabelText("Rename folder");
    fireEvent.click(renameBtns[0]);
    const renameInput = screen.getByDisplayValue("My Folder");
    fireEvent.change(renameInput, { target: { value: "  " } });
    fireEvent.click(renameInput.parentElement!.querySelectorAll("span")[0]);
    expect(onRenameFolder).not.toHaveBeenCalled();

    fireEvent.click(screen.getAllByLabelText("Rename folder")[0]);
    const renameInput2 = screen.getByDisplayValue("My Folder");
    fireEvent.change(renameInput2, { target: { value: "Renamed Folder" } });
    fireEvent.click(renameInput2.parentElement!.querySelectorAll("span")[0]);
    await waitFor(() => expect(onRenameFolder).toHaveBeenCalledWith("folder-custom", "Renamed Folder"));

    fireEvent.click(screen.getAllByLabelText("Rename folder")[0]);
    const renameInput3 = screen.getByDisplayValue("My Folder");
    fireEvent.click(renameInput3.parentElement!.querySelectorAll("span")[1]);

    // Delete custom folder
    fireEvent.click(screen.getAllByLabelText("Delete folder")[0]);
    expect(onDeleteFolder).toHaveBeenCalledWith("folder-custom", "My Folder");

    // Non-custom folder has no rename/delete icons (only 2 custom folders rendered)
    expect(screen.getAllByLabelText("Rename folder")).toHaveLength(2);

    // Create Folder bar: empty save is no-op, valid save calls onCreateFolder
    const nowSpy = vi.spyOn(Date, "now");
    let fakeNow = 20_000;
    nowSpy.mockImplementation(() => fakeNow);
    fireEvent.click(screen.getByText("New Folder"));
    fireEvent.click(screen.getByText("Save"));
    expect(onCreateFolder).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText("Folder Name"), { target: { value: "New Set" } });
    fakeNow += 200;
    fireEvent.click(screen.getByText("Save"));
    nowSpy.mockRestore();
    await waitFor(() => expect(onCreateFolder).toHaveBeenCalledWith("New Set"));

    // Create Folder cancel
    fireEvent.click(screen.getByText("New Folder"));
    fireEvent.click(screen.getByText("Cancel"));

    // Create Playlist form toggle & cancel
    fireEvent.click(screen.getByText("New Playlist"));
    expect(screen.getByText("Create")).toBeTruthy();
    fireEvent.click(screen.getByText("Cancel"));

    // Overview meta filters: Editable, Followed, Collaborative, Pinned
    fireEvent.click(screen.getByText("Followed"));
    expect(screen.getByText("Followed Rock")).toBeTruthy();
    fireEvent.click(screen.getByText("Collaborative"));
    expect(screen.getByText("Chill Beats")).toBeTruthy();
    fireEvent.click(screen.getByText("Pinned"));
    expect(screen.getByText("Chill Beats")).toBeTruthy();
    fireEvent.click(screen.getByText("Clear"));

    // Text filter empty state
    fireEvent.change(screen.getByLabelText("Filter playlists & folders"), {
      target: { value: "zzzz-no-match" },
    });
    expect(screen.getByTestId("overview-filter-empty")).toBeTruthy();
    fireEvent.click(screen.getByText("Clear"));

    // Travel mode empty state
    rerender(
      <PlaylistsTab
        {...makePlaylistsProps({
          folders,
          allUserPlaylists: [pEditable, pFollowed],
          travelModeEnabled: true,
          onExitTravelMode,
          offlineDownloads: {},
        })}
      />,
    );
    expect(screen.getByTestId("travel-mode-empty")).toBeTruthy();
  });

  it("pending edit/delete/clean actions and audio features modal work in detail view", async () => {
    const activePlaylist: PlaylistItem = {
      id: "pl1",
      name: "Active PL",
      uri: "",
      is_editable: true,
    };
    const onModalStateChange = vi.fn();
    const onClearPendingPlaylistAction = vi.fn();
    const onDeletePlaylist = vi.fn().mockResolvedValue(true);
    const onUpdatePlaylistDetails = vi.fn().mockResolvedValue(true);
    const onRefreshPlaylist = vi.fn();

    mockRpc.getAudioFeatures.mockResolvedValueOnce({
      ok: true,
      features: { t0: { energy: 0.8, danceability: 0.7, valence: 0.5, tempo: 120 } },
    });

    const { rerender } = render(
      <PlaylistsTab
        {...makePlaylistsProps({
          activePlaylist,
          playlistTracks: makeTracks(2),
          onModalStateChange,
          onClearPendingPlaylistAction,
          onDeletePlaylist,
          onUpdatePlaylistDetails,
          onRefreshPlaylist,
          pendingDeletePlaylist: activePlaylist,
        })}
      />,
    );

    await waitFor(() => expect(onClearPendingPlaylistAction).toHaveBeenCalled());
    expect(onModalStateChange).toHaveBeenCalledWith(true);

    // Cancel delete modal
    fireEvent.click(screen.getByText("Cancel"));
    await waitFor(() => expect(onModalStateChange).toHaveBeenCalledWith(false));

    // Pending clean playlist opens PlaylistCleanerModal when editable
    rerender(
      <PlaylistsTab
        {...makePlaylistsProps({
          activePlaylist,
          playlistTracks: makeTracks(2),
          onModalStateChange,
          onClearPendingPlaylistAction,
          onDeletePlaylist,
          onUpdatePlaylistDetails,
          onRefreshPlaylist,
          pendingCleanPlaylist: activePlaylist,
        })}
      />,
    );
    await waitFor(() =>
      expect(mockRpc.scanPlaylistIssues).toHaveBeenCalledWith("pl1", expect.anything(), expect.anything()),
    );

    // Pending edit playlist opens form in overview mode when editable
    // Switch to overview first so the activePlaylistId reset effect does not clear editingPlaylist
    rerender(
      <PlaylistsTab
        {...makePlaylistsProps({
          activePlaylist: null,
          allUserPlaylists: [activePlaylist],
          onModalStateChange,
          onClearPendingPlaylistAction,
          onUpdatePlaylistDetails,
        })}
      />,
    );
    rerender(
      <PlaylistsTab
        {...makePlaylistsProps({
          activePlaylist: null,
          allUserPlaylists: [activePlaylist],
          onModalStateChange,
          onClearPendingPlaylistAction,
          onUpdatePlaylistDetails,
          pendingEditPlaylist: activePlaylist,
        })}
      />,
    );
    await waitFor(() => expect(screen.getByText("Save Details")).toBeTruthy());
    fireEvent.click(screen.getByText("Cancel"));
  });

  it("handles switching activePlaylist.id and audio features rejection gracefully", async () => {
    mockRpc.getAudioFeatures.mockRejectedValueOnce(new Error("features down"));
    const pl1: PlaylistItem = { id: "pl1", name: "PL1", uri: "spotify:playlist:pl1", is_editable: true };
    const pl2: PlaylistItem = { id: "pl2", name: "PL2", uri: "spotify:playlist:pl2", is_editable: true };
    const { rerender } = render(
      <PlaylistsTab
        {...makePlaylistsProps({
          activePlaylist: pl1,
          playlistTracks: makeTracks(1),
        })}
      />,
    );

    const filterBtn = screen.queryByText(/Audio/i);
    if (filterBtn) {
      fireEvent.click(filterBtn);
      await waitFor(() => expect(mockRpc.getAudioFeatures).toHaveBeenCalled());
    }

    rerender(
      <PlaylistsTab
        {...makePlaylistsProps({
          activePlaylist: pl2,
          playlistTracks: [],
        })}
      />,
    );
    expect(screen.getByText("PL2")).toBeTruthy();
  });
});

function makeDiscoveryProps(overrides: Partial<DiscoveryTabProps> = {}): DiscoveryTabProps {
  return {
    onPlayTrack: vi.fn(),
    onOpenPlaylist: vi.fn(),
    onOpenAlbum: vi.fn(),
    onOpenArtist: vi.fn(),
    onOpenActions: vi.fn(),
    onFocusTrack: vi.fn(),
    onFocusCollection: vi.fn(),
    onReauthenticate: vi.fn(),
    ...overrides,
  };
}

describe("DiscoveryTab gap50 (R12)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRpc.getDiscoveryFeed.mockResolvedValue({
      ok: true,
      made_for_you: [],
      blends: [],
      top_tracks: [],
      top_artists: [],
      new_releases: [],
    });
    mockRpc.getNewDrops.mockResolvedValue({
      ok: true,
      releases: [],
      status: { scanning: false, checked: 0, total: 0, rate_limited: false },
    });
    mockRpc.refreshNewDrops.mockResolvedValue({
      ok: true,
      releases: [],
      status: { scanning: false, checked: 0, total: 0, rate_limited: false },
    });
    mockRpc.playAiDj.mockResolvedValue({ ok: true });
  });

  it("stripHtmlTags returns empty string for empty input and cleans nested tags/entities", () => {
    expect(stripHtmlTags("")).toBe("");
    expect(stripHtmlTags("<b>Hello</b> &amp; &quot;World&quot;")).toBe('Hello & "World"');
    expect(stripHtmlTags("<<script>>Hi</<script>>")).toBe(">Hi>");
  });

  it("covers loading state, AI DJ error/fallback/focus handlers, pill re-select, and card focus/blur", async () => {
    let resolveFeed!: (val: unknown) => void;
    mockRpc.getDiscoveryFeed.mockImplementationOnce(
      () => new Promise((res) => { resolveFeed = res; }),
    );
    const props = makeDiscoveryProps();
    render(<DiscoveryTab {...props} />);
    expect(screen.getByTestId("discovery-loading")).toBeTruthy();

    // Clicking refresh while loading is a no-op
    fireEvent.click(screen.getByTestId("discovery-refresh-btn"));
    fireEvent.focus(screen.getByTestId("discovery-refresh-btn"));
    fireEvent.blur(screen.getByTestId("discovery-refresh-btn"));
    expect(mockRpc.getDiscoveryFeed).toHaveBeenCalledTimes(1);

    await act(async () => {
      resolveFeed({
        ok: true,
        cdp_active: true,
        dj: { id: "dj1", name: "", uri: "spotify:playlist:dj1", subtitle: "", kind: "dj" },
        made_for_you: [
          { id: "", name: "Alb Mix", uri: "spotify:album:a1", is_album: true },
          { id: "", name: "Pl Mix", uri: "spotify:playlist:p1", is_album: false },
        ],
        blends: [{ id: "", name: "My Blend", uri: "spotify:playlist:b1" }],
        top_tracks: [{ id: "", uri: "", artwork_url: "https://img/art" }],
        top_artists: [{ id: "", name: "Solo Artist" }],
        new_releases: [{ id: "", name: "Fresh LP", artist: "Band", uri: "spotify:album:nr1" }],
      });
    });

    // AI DJ default name/subtitle + focus/blur + failed ok:false with/without error + thrown error
    const djCard = screen.getByTestId("discovery-card-ai-dj");
    expect(djCard.textContent).toContain("Spotify AI DJ");
    expect(djCard.textContent).toContain("Play personalized AI DJ");
    fireEvent.focus(djCard);
    fireEvent.blur(djCard);

    mockRpc.playAiDj.mockResolvedValueOnce({ ok: false, error: "Client busy" });
    await act(async () => { fireEvent.click(djCard); });
    expect(djCard.textContent).toContain("Client busy");

    mockRpc.playAiDj.mockResolvedValueOnce({ ok: false });
    await act(async () => { fireEvent.click(djCard); });
    expect(djCard.textContent).toContain("Failed to start AI DJ");

    mockRpc.playAiDj.mockRejectedValueOnce(new Error("DJ crashed"));
    await act(async () => { fireEvent.click(djCard); });
    expect(djCard.textContent).toContain("DJ crashed");

    mockRpc.playAiDj.mockRejectedValueOnce(Object.assign(new Error("aborted"), { name: "AbortError" }));
    await act(async () => { fireEvent.click(djCard); });

    // Non-object error uses fallback message
    mockRpc.playAiDj.mockRejectedValueOnce("raw");
    await act(async () => { fireEvent.click(djCard); });
    expect(djCard.textContent).toContain("Failed to start AI DJ");

    // Re-selecting active time range pill is a no-op
    mockRpc.getDiscoveryFeed.mockClear();
    const activePill = screen.getByTestId("discovery-pill-medium_term");
    fireEvent.focus(activePill);
    fireEvent.blur(activePill);
    fireEvent.click(activePill);
    expect(mockRpc.getDiscoveryFeed).not.toHaveBeenCalled();

    // Card subtitles fallbacks and blur/focus
    const albMix = screen.getByTestId("discovery-card-mix-0");
    expect(albMix.textContent).toContain("Album");
    fireEvent.focus(albMix);
    fireEvent.blur(albMix);
    const plMix = screen.getByTestId("discovery-card-mix-1");
    expect(plMix.textContent).toContain("Playlist");
    const blend = screen.getByTestId("discovery-card-blend-0");
    expect(blend.textContent).toContain("Blend");
    fireEvent.focus(blend);
    fireEvent.click(blend);
    expect(props.onOpenPlaylist).toHaveBeenCalled();

    const trk = screen.getByTestId("discovery-card-track-0");
    expect(trk.textContent).toContain("Unknown Track");
  });

  it("handles feed load rejection, refresh rejection, and NewDrops releases/errors/refresh", async () => {
    mockRpc.getDiscoveryFeed.mockRejectedValueOnce(new Error("Feed offline"));
    mockRpc.getNewDrops.mockResolvedValueOnce({
      ok: true,
      releases: [
        {
          id: "nd1",
          uri: "spotify:album:nd1",
          name: "New Drop 1",
          artist: "Drop Artist",
          album_type: "single",
          release_date: "2026-12-20",
          image_url: "https://img/nd1",
        },
        { uri: "spotify:album:nd2" },
      ],
      status: { scanning: false, checked: 2, total: 2, rate_limited: false },
    });

    const props = makeDiscoveryProps();
    render(<DiscoveryTab {...props} />);

    await waitFor(() => {
      expect(screen.getByTestId("discovery-card-new-drop-0")).toBeTruthy();
    });

    const drop0 = screen.getByTestId("discovery-card-new-drop-0");
    expect(drop0.textContent).toContain("New Drop 1");
    expect(drop0.textContent).toContain("Drop Artist");
    fireEvent.focus(drop0);
    expect(props.onFocusCollection).toHaveBeenCalledWith(
      expect.objectContaining({ uri: "spotify:album:nd1", type: "album" }),
    );
    fireEvent.click(drop0);
    expect(props.onOpenAlbum).toHaveBeenCalledWith(
      expect.objectContaining({ id: "nd1", name: "New Drop 1", uri: "spotify:album:nd1" }),
    );

    const drop1 = screen.getByTestId("discovery-card-new-drop-1");
    expect(drop1.textContent).toContain("Untitled");
    fireEvent.click(drop1);
    expect(props.onOpenAlbum).toHaveBeenCalledWith(
      expect.objectContaining({ id: "", name: "", uri: "spotify:album:nd2" }),
    );

    // Refresh feed rejection path
    mockRpc.getDiscoveryFeed.mockRejectedValueOnce({ message: "" });
    await act(async () => {
      fireEvent.click(screen.getByTestId("discovery-refresh-btn"));
    });

    // Refresh NewDrops rate_limited sets errorCached warning
    mockRpc.refreshNewDrops.mockResolvedValueOnce({
      ok: false,
      releases: [],
      status: { scanning: false, checked: 0, total: 0, rate_limited: true },
    });
    const dropsHeader = screen.getByTestId("discovery-new-drops-section");
    const refreshDropsBtn = dropsHeader.querySelector("button, [data-decky-ui='Focusable']");
    if (refreshDropsBtn) {
      await act(async () => {
        fireEvent.click(refreshDropsBtn);
      });
    }
  });

  it("handles NewDrops initial rejection and reauth button focus/blur", async () => {
    mockRpc.getDiscoveryFeed.mockResolvedValueOnce({
      ok: true,
      needs_reauth: true,
      made_for_you: [],
      top_tracks: [],
      top_artists: [],
      new_releases: [],
    });
    mockRpc.getNewDrops.mockRejectedValueOnce(new Error("drops down"));

    const onReauthenticate = vi.fn();
    render(<DiscoveryTab {...makeDiscoveryProps({ onReauthenticate })} />);

    await waitFor(() => {
      expect(screen.getAllByTestId("discovery-reauth-btn").length).toBeGreaterThanOrEqual(1);
    });
    const btn = screen.getAllByTestId("discovery-reauth-btn")[0];
    fireEvent.focus(btn);
    fireEvent.blur(btn);
    fireEvent.click(btn);
    expect(onReauthenticate).toHaveBeenCalledTimes(1);
  });
});

