import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

vi.mock("@decky/api", () => ({
  callable: () => vi.fn().mockResolvedValue({ ok: true }),
}));

vi.mock("@decky/ui", async () => {
  const { createDeckyUiMock } = await import("../../test/deckyUiMock");
  const base = createDeckyUiMock();
  return {
    ...base,
    Dropdown: (props: Record<string, unknown>) =>
      React.createElement(base.DropdownItem, props as Parameters<typeof base.DropdownItem>[0]),
    GamepadButton: { DIR_UP: 9, DIR_DOWN: 10 },
  };
});

vi.mock("../../shared/components/DeckifyImage", () => ({
  DeckifyImage: (props: Record<string, unknown>) => (
    <div data-testid="deckify-image" data-src={String(props.src ?? "")} />
  ),
}));

vi.mock("../../shared/components/VirtualList", () => ({
  VirtualList: ({ items, renderItem, emptyState }: { items: unknown[]; renderItem: (item: unknown, idx: number, focused: boolean) => React.ReactNode; emptyState?: React.ReactNode }) => (
    <div data-testid="virtual-list-mock">
      {items.length === 0 ? emptyState : items.map((item, idx) => <div key={idx}>{renderItem(item, idx, false)}</div>)}
    </div>
  ),
}));

import { PlaylistsTab, PlaylistDeleteConfirmModal, PlaylistsTabProps } from "./PlaylistsTab";
import { InteractiveRow } from "../../shared/components/InteractiveRow";
import { TrackRowItem } from "../../shared/components/TrackRowItem";
import { setUiLanguage } from "../../i18n";
import { resetSessionTrackSort } from "../../shared/components/TrackFilterSortBar";

function makeProps(overrides: Partial<PlaylistsTabProps> = {}): PlaylistsTabProps {
  return {
    folders: [],
    allUserPlaylists: [
      { id: "pl-1", name: "My Playlist", uri: "spotify:playlist:pl-1", is_editable: true, track_count: 2 },
    ],
    activePlaylist: null,
    playlistTracks: [
      { id: "t1", name: "Alpha", artist: "Artist 1", uri: "spotify:track:t1", duration_ms: 180000 },
      { id: "t2", name: "Beta", artist: "Artist 2", uri: "spotify:track:t2", duration_ms: 200000 },
    ],
    loadingContent: false,
    audioBackend: "librespot",
    mixingBusy: false,
    onOpenPlaylist: vi.fn(),
    onClosePlaylist: vi.fn(),
    onPlayTrack: vi.fn(),
    onToggleMix: vi.fn(),
    onToggleLike: vi.fn(),
    onOpenActions: vi.fn(),
    onCreatePlaylist: vi.fn(async () => {}),
    onCreateFolder: vi.fn(async () => {}),
    onRenameFolder: vi.fn(async () => {}),
    onDeleteFolder: vi.fn(async () => {}),
    ...overrides,
  };
}

describe("PlaylistsTab Phase 27 CRUD, filtering, ownership & Grab/Move (27-04)", () => {
  beforeEach(() => {
    setUiLanguage("en");
    resetSessionTrackSort();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("renders Name + Description TextFields in Create Playlist and rejects empty name", async () => {
    const onCreatePlaylist = vi.fn(async () => {});
    render(<PlaylistsTab {...makeProps({ onCreatePlaylist })} />);

    const newPlBtn = screen.getByText(/New Playlist/).closest('[data-decky-ui="Focusable"]') as HTMLElement;
    fireEvent.click(newPlBtn);

    const formPanel = screen.getByTestId("playlist-form-panel");
    expect(formPanel.textContent).toContain("Playlist Name");
    expect(formPanel.textContent).toContain("Description (Optional)");

    const createBtn = Array.from(formPanel.querySelectorAll('[data-decky-ui="Focusable"]')).find((el) =>
      el.textContent?.trim() === "Create",
    ) as HTMLElement;
    fireEvent.click(createBtn);
    await waitFor(() => {
      expect(formPanel.textContent).toContain("Playlist name cannot be empty. Enter a name to continue.");
    });
    expect(onCreatePlaylist).not.toHaveBeenCalled();
  });

  it("hides Edit Details, Reorder, and Remove on read-only playlists and labels delete as Unfollow Playlist", () => {
    const { container } = render(
      <PlaylistsTab
        {...makeProps({
          activePlaylist: { id: "pl-ro", name: "Discover Weekly", uri: "spotify:playlist:pl-ro", is_editable: false },
        })}
      />,
    );
    expect(container.textContent).not.toContain("Edit Details");
    expect(container.textContent).toContain("Unfollow Playlist");
    expect(container.querySelectorAll('[aria-label="Reorder"]')).toHaveLength(0);
    expect(container.querySelectorAll('[aria-label="Delete"]')).toHaveLength(0);
  });

  it("disables Grab/Move when trackFilter is non-empty and preserves originalIndex", () => {
    const onRemovePlaylistTrack = vi.fn(async () => {});
    const { container } = render(
      <PlaylistsTab
        {...makeProps({
          activePlaylist: { id: "pl-1", name: "My Playlist", uri: "spotify:playlist:pl-1", is_editable: true },
          onRemovePlaylistTrack,
        })}
      />,
    );

    const filterInput = screen.getByTestId("playlist-search-input").querySelector("input") as HTMLInputElement;
    fireEvent.change(filterInput, { target: { value: "Beta" } });

    const rows = container.querySelectorAll('[data-deckify-list-item="true"]');
    expect(rows).toHaveLength(1);
    expect(rows[0].textContent).toContain("Beta");
    expect(rows[0].querySelector('[aria-label="Reorder"]')).toBeNull();

    const removeBtn = rows[0].querySelector('[aria-label="Delete"]') as HTMLElement;
    expect(removeBtn).not.toBeNull();
    fireEvent.click(removeBtn);
    expect(onRemovePlaylistTrack).toHaveBeenCalledWith(
      "pl-1",
      expect.objectContaining({ id: "t2", name: "Beta" }),
      1,
    );
  });

  it("renders empty states for overview filter and track filter", () => {
    const { container, unmount } = render(<PlaylistsTab {...makeProps()} />);
    const ovInput = screen.getByLabelText("Filter playlists & folders") as HTMLInputElement;
    fireEvent.change(ovInput, { target: { value: "zzzz" } });

    expect(container.textContent).toContain("No playlists or folders match");
    expect(container.textContent).toContain("zzzz");
    expect(container.textContent).toContain("Clear the filter to view all playlists.");
    unmount();

    render(
      <PlaylistsTab
        {...makeProps({
          activePlaylist: { id: "pl-1", name: "My Playlist", uri: "spotify:playlist:pl-1", is_editable: true },
        })}
      />,
    );
    const trInput = screen.getByTestId("playlist-search-input").querySelector("input") as HTMLInputElement;
    fireEvent.change(trInput, { target: { value: "zzzz" } });

    const emptyBox = screen.getByTestId("track-filter-empty");
    expect(emptyBox).not.toBeNull();
    expect(screen.getByTestId("playlist-filter-empty-reset")).not.toBeNull();
  });

  it("sets initial focus on Cancel in PlaylistDeleteConfirmModal", async () => {
    render(
      <PlaylistDeleteConfirmModal
        playlist={{ id: "pl-1", name: "My Playlist", uri: "spotify:playlist:pl-1", is_editable: true }}
        onConfirm={vi.fn(async () => {})}
        onCancel={vi.fn()}
      />,
    );
    const modalNode = screen.getByTestId("playlist-delete-modal");
    expect(modalNode.textContent).toContain("Delete Playlist");
    const cancelBtn = screen.getByTestId("playlist-delete-cancel");
    expect(cancelBtn.getAttribute("tabindex")).toBe("0");
    await waitFor(() => {
      expect(document.activeElement).toBe(cancelBtn);
    });
  });

  it("traps vgp_oncancel in PlaylistDeleteConfirmModal without bubbling", () => {
    const onCancel = vi.fn();
    render(
      <PlaylistDeleteConfirmModal
        playlist={{ id: "pl-1", name: "My Playlist", uri: "spotify:playlist:pl-1", is_editable: true }}
        onConfirm={vi.fn(async () => {})}
        onCancel={onCancel}
      />,
    );
    const modalNode = screen.getByTestId("playlist-delete-modal");
    const evt = new Event("vgp_oncancel", { bubbles: true, cancelable: true });
    modalNode.dispatchEvent(evt);
    expect(evt.defaultPrevented).toBe(true);
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it("renders horizontal overview metadata filter chips, filters folders/uncategorized playlists, and searches description/owner_id", () => {
    const folderPlEditable = {
      id: "pl-f1",
      name: "Gym Mix",
      uri: "spotify:playlist:pl-f1",
      is_editable: true,
      collaborative: true,
      description: "High BPM workout",
      owner_id: "user-abc",
    };
    const folderPlFollowed = {
      id: "pl-f2",
      name: "Editorial Chill",
      uri: "spotify:playlist:pl-f2",
      is_editable: false,
      collaborative: false,
      description: "Curated beats",
      owner_id: "spotify",
    };
    const uncatEditable = {
      id: "pl-u1",
      name: "Late Night",
      uri: "spotify:playlist:pl-u1",
      is_editable: true,
      collaborative: false,
      description: "Synthwave favorites",
      owner_id: "me",
    };
    const uncatFollowed = {
      id: "pl-u2",
      name: "Release Radar",
      uri: "spotify:playlist:pl-u2",
      is_editable: false,
      collaborative: false,
      description: "Weekly drops",
      owner_id: "spotify",
    };

    const { container } = render(
      <PlaylistsTab
        {...makeProps({
          folders: [{ id: "folder-1", name: "Workouts", playlist_ids: ["pl-f1", "pl-f2"], playlists: [folderPlEditable, folderPlFollowed], subfolders: [] }],
          allUserPlaylists: [folderPlEditable, folderPlFollowed, uncatEditable, uncatFollowed],
          pinnedUris: new Set(["spotify:playlist:pl-u1"]),
        })}
      />,
    );

    const chipBar = screen.getByTestId("overview-meta-filter-bar");
    expect(chipBar.getAttribute("flow-children")).toBe("horizontal");

    const getChip = (label: string) =>
      Array.from(chipBar.querySelectorAll('[data-decky-ui="Focusable"]')).find(
        (el) => el.textContent?.trim() === label,
      ) as HTMLElement;

    expect(getChip("All")).toBeDefined();
    expect(getChip("Editable")).toBeDefined();
    expect(getChip("Followed")).toBeDefined();
    expect(getChip("Collaborative")).toBeDefined();
    expect(getChip("Pinned")).toBeDefined();

    fireEvent.click(getChip("Followed"));
    expect(container.textContent).toContain("Editorial Chill");
    expect(container.textContent).toContain("Release Radar");
    expect(container.textContent).not.toContain("Gym Mix");
    expect(container.textContent).not.toContain("Late Night");

    fireEvent.click(getChip("Collaborative"));
    expect(container.textContent).toContain("Gym Mix");
    expect(container.textContent).not.toContain("Editorial Chill");

    fireEvent.click(getChip("Pinned"));
    expect(container.textContent).toContain("Late Night");
    expect(container.textContent).not.toContain("Gym Mix");

    fireEvent.click(getChip("Clear"));
    const ovInput = screen.getByLabelText("Filter playlists & folders") as HTMLInputElement;
    fireEvent.change(ovInput, { target: { value: "Synthwave" } });
    expect(container.textContent).toContain("Late Night");
    expect(container.textContent).not.toContain("Gym Mix");

    fireEvent.change(ovInput, { target: { value: "user-abc" } });
    expect(container.textContent).toContain("Gym Mix");
    expect(container.textContent).not.toContain("Late Night");
  });

  it("renders detail track filter chips (All, Liked, Clear), searches album, and gates Grab/Move on metadata filter", () => {
    const tracks = [
      { id: "t1", name: "Alpha", artist: "Artist 1", album: "Neon Nights", uri: "spotify:track:t1", duration_ms: 180000, is_liked: true },
      { id: "t2", name: "Beta", artist: "Artist 2", album: "Solar Dawn", uri: "spotify:track:t2", duration_ms: 200000, is_liked: false },
    ];
    const { container } = render(
      <PlaylistsTab
        {...makeProps({
          activePlaylist: { id: "pl-1", name: "My Playlist", uri: "spotify:playlist:pl-1", is_editable: true },
          playlistTracks: tracks,
        })}
      />,
    );

    const chipBar = screen.getByTestId("track-meta-filter-bar");
    expect(chipBar.getAttribute("flow-children")).toBe("horizontal");
    const getChip = (label: string) =>
      Array.from(chipBar.querySelectorAll('[data-decky-ui="Focusable"]')).find(
        (el) => el.textContent?.trim() === label,
      ) as HTMLElement;

    expect(getChip("All")).toBeDefined();
    expect(getChip("Liked")).toBeDefined();
    expect(container.querySelectorAll('[aria-label="Reorder"]').length).toBeGreaterThan(0);

    fireEvent.click(getChip("Liked"));
    expect(container.querySelectorAll('[data-deckify-list-item="true"]')).toHaveLength(1);
    expect(container.textContent).toContain("Alpha");
    expect(container.querySelectorAll('[aria-label="Reorder"]')).toHaveLength(0);

    fireEvent.click(getChip("Clear"));
    const trInput = screen.getByTestId("playlist-search-input").querySelector("input") as HTMLInputElement;
    fireEvent.change(trInput, { target: { value: "Solar Dawn" } });
    expect(container.querySelectorAll('[data-deckify-list-item="true"]')).toHaveLength(1);
    expect(container.textContent).toContain("Beta");
  });

  it("renders track sort select, sorts tracks, and gates Grab/Move on sortBy === custom", () => {
    const tracks = [
      { id: "t1", name: "Charlie", artist: "Zed", album: "Moon", uri: "spotify:track:t1", duration_ms: 300000, added_at: "2026-01-01T00:00:00Z" },
      { id: "t2", name: "Alpha", artist: "Amy", album: "Sun", uri: "spotify:track:t2", duration_ms: 120000, added_at: "2026-01-03T00:00:00Z" },
      { id: "t3", name: "Bravo", artist: "Ben", album: "Earth", uri: "spotify:track:t3", duration_ms: 200000, added_at: "2026-01-02T00:00:00Z" },
    ];
    const { container } = render(
      <PlaylistsTab
        {...makeProps({
          activePlaylist: { id: "pl-1", name: "My Playlist", uri: "spotify:playlist:pl-1", is_editable: true },
          playlistTracks: tracks,
        })}
      />,
    );

    const sortBar = screen.getByTestId("track-filter-sort-bar");
    expect(sortBar.getAttribute("flow-children")).toBe("horizontal");
    const select = screen.getByTestId("playlist-sort-select").querySelector("select") as HTMLSelectElement;
    expect(Array.from(select.options).map((o) => o.value)).toEqual([
      "custom",
      "title",
      "artist",
      "added_at",
      "duration",
    ]);

    const rowNames = () =>
      Array.from(container.querySelectorAll('[data-deckify-list-item="true"]')).map((el) => el.textContent ?? "");

    fireEvent.change(select, { target: { value: "title" } });
    expect(rowNames()[0]).toContain("Alpha");
    expect(rowNames()[1]).toContain("Bravo");
    expect(rowNames()[2]).toContain("Charlie");
    expect(container.querySelectorAll('[aria-label="Reorder"]')).toHaveLength(0);

    fireEvent.change(select, { target: { value: "artist" } });
    expect(rowNames()[0]).toContain("Amy");
    expect(rowNames()[1]).toContain("Ben");
    expect(rowNames()[2]).toContain("Zed");

    fireEvent.change(select, { target: { value: "custom" } });
    expect(container.querySelectorAll('[aria-label="Reorder"]').length).toBeGreaterThan(0);
  });

  it("strips HTML tags and decodes entities from activePlaylist.description", () => {
    const { container } = render(
      <PlaylistsTab
        {...makeProps({
          activePlaylist: {
            id: "pl-dl",
            name: "daylist",
            uri: "spotify:playlist:pl-dl",
            description: 'Here&#39;s some <a href="spotify:playlist:1">synthwave</a> &amp; &quot;chill&quot;.',
            is_editable: false,
          },
        })}
      />,
    );
    expect(container.textContent).toContain(`Here's some synthwave & "chill".`);
    expect(container.textContent).not.toContain("<a ");
  });

  it("applies focusHalo and hover highlight on InteractiveRow via focus and mouseEnter/mouseLeave", () => {
    const { container } = render(<InteractiveRow onClick={vi.fn()}>Chip</InteractiveRow>);
    const el = container.querySelector('[data-decky-ui="Focusable"]') as HTMLElement;
    expect(el.style.boxShadow).toBe("none");
    expect(el.getAttribute("data-deckify-focused")).toBeNull();

    fireEvent.mouseEnter(el);
    expect(el.style.boxShadow).not.toBe("none");
    expect(el.getAttribute("data-deckify-focused")).toBeNull();

    fireEvent.mouseLeave(el);
    expect(el.style.boxShadow).toBe("none");

    fireEvent.focus(el);
    expect(el.style.boxShadow).not.toBe("none");
    expect(el.getAttribute("data-deckify-focused")).toBe("true");
  });

  it("renders TrackRowItem Like and Options (Y) as InteractiveRow when not in Grab/Move Mode and spans during Grab/Move Mode", () => {
    const track = { id: "t1", name: "Alpha", artist: "Artist", uri: "spotify:track:t1", duration_ms: 180000, is_liked: false };
    const onToggleLike = vi.fn();
    const onOpenActions = vi.fn();

    const { container, rerender } = render(
      <TrackRowItem
        track={track}
        index={0}
        onPlayTrack={vi.fn()}
        onToggleLike={onToggleLike}
        onOpenActions={onOpenActions}
        hasActiveGrab={false}
      />,
    );

    const likeBtn = container.querySelector('[data-decky-ui="Focusable"][aria-label="Like"]') as HTMLElement;
    const optBtn = container.querySelector('[data-decky-ui="Focusable"][aria-label="More actions"]') as HTMLElement;
    expect(likeBtn).not.toBeNull();
    expect(optBtn).not.toBeNull();
    fireEvent.click(likeBtn);
    fireEvent.click(optBtn);
    expect(onToggleLike).toHaveBeenCalledWith("t1");
    expect(onOpenActions).toHaveBeenCalledWith(track);

    rerender(
      <TrackRowItem
        track={track}
        index={0}
        onPlayTrack={vi.fn()}
        onToggleLike={onToggleLike}
        onOpenActions={onOpenActions}
        hasActiveGrab={true}
      />,
    );
    expect(container.querySelector('span[aria-label="Like"]')).not.toBeNull();
    expect(container.querySelector('span[aria-label="More actions"]')).not.toBeNull();
  });

  it("renders FolderTreeItem Rename and Delete buttons as focusable InteractiveRow controls", () => {
    const onRenameFolder = vi.fn();
    const onDeleteFolder = vi.fn();
    const { container } = render(
      <PlaylistsTab
        {...makeProps({
          folders: [{ id: "folder-1", name: "Favorites", playlist_ids: [], playlists: [] }],
          onRenameFolder,
          onDeleteFolder,
        })}
      />,
    );

    const renameBtn = container.querySelector('[aria-label="Rename folder"]') as HTMLElement;
    const deleteBtn = container.querySelector('[aria-label="Delete folder"]') as HTMLElement;
    expect(renameBtn).not.toBeNull();
    expect(deleteBtn).not.toBeNull();
    fireEvent.click(deleteBtn);
    expect(onDeleteFolder).toHaveBeenCalledWith("folder-1", "Favorites");
  });

  it("filters folders and uncategorized playlists to downloaded items in Travel Mode and renders OfflineBadge (CDP-02)", () => {
    const dlPlaylist = { id: "pl-dl", name: "Offline Mix", uri: "spotify:playlist:pl-dl", is_editable: false };
    const onlinePlaylist = { id: "pl-on", name: "Online Only", uri: "spotify:playlist:pl-on", is_editable: true };
    const folderDlPlaylist = { id: "pl-fdl", name: "Folder Offline", uri: "spotify:playlist:pl-fdl", is_editable: true };
    const offlineDownloads = {
      "spotify:playlist:pl-dl": { uri: "spotify:playlist:pl-dl", name: "Offline Mix", type: "playlist" as const, offline_state: "downloaded" as const, offline_progress: 100 },
      "spotify:playlist:pl-fdl": { uri: "spotify:playlist:pl-fdl", name: "Folder Offline", type: "playlist" as const, offline_state: "downloaded" as const, offline_progress: 100 },
    };

    const { container, rerender } = render(
      <PlaylistsTab
        {...makeProps({
          folders: [
            { id: "f1", name: "Trips", playlist_ids: ["pl-fdl", "pl-on"], playlists: [folderDlPlaylist, onlinePlaylist], subfolders: [] },
          ],
          allUserPlaylists: [folderDlPlaylist, onlinePlaylist, dlPlaylist],
          travelModeEnabled: true,
          onExitTravelMode: vi.fn(),
          offlineDownloads,
        })}
      />,
    );

    expect(screen.getByTestId("travel-mode-banner")).not.toBeNull();
    expect(container.textContent).toContain("Offline Mix");
    expect(container.textContent).toContain("Folder Offline");
    expect(container.textContent).not.toContain("Online Only");
    expect(container.querySelectorAll('[aria-label="Downloaded for offline"]').length).toBeGreaterThanOrEqual(2);

    rerender(
      <PlaylistsTab
        {...makeProps({
          folders: [],
          allUserPlaylists: [onlinePlaylist],
          travelModeEnabled: true,
          offlineDownloads: {},
        })}
      />,
    );
    expect(screen.getByTestId("travel-mode-empty")).not.toBeNull();
  });
});
