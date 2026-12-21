import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";

vi.mock("@decky/ui", async () => {
  const { createDeckyUiMock } = await import("../../test/deckyUiMock");
  return createDeckyUiMock();
});

const mockManagePlaylistFolder = vi.fn();
vi.mock("../../core/rpcClient", () => ({
  rpcClient: {
    managePlaylistFolder: (...args: unknown[]) => mockManagePlaylistFolder(...args),
  },
}));

vi.mock("./DeckifyImage", () => ({
  DeckifyImage: ({ src, alt }: { src?: string | null; alt?: string }) => (
    <div data-testid="mock-deckify-image" data-src={src ?? ""} aria-label={alt} />
  ),
}));

import { CollectionActionModal, CollectionActionModalProps } from "./CollectionActionModal";
import {
  FolderPickerModal,
  isReadOnlyNativeFolder,
  movePlaylistToFolder,
  normalizeFolderName,
  MAX_FOLDER_NAME_LENGTH,
} from "./FolderPickerModal";

function makeProps(overrides: Partial<CollectionActionModalProps> = {}): CollectionActionModalProps {
  return {
    collection: {
      id: "pl-1",
      name: "Road Trip",
      uri: "spotify:playlist:pl-1",
      type: "playlist",
      is_editable: true,
    },
    isPinned: false,
    atLimit: false,
    onClose: vi.fn(),
    onPlay: vi.fn(),
    onTogglePin: vi.fn(),
    onToggleOfflineDownload: vi.fn(),
    onEditPlaylist: vi.fn(),
    onDeletePlaylist: vi.fn(),
    ...overrides,
  };
}

describe("CollectionActionModal (RTL)", () => {
  let origRaf: typeof requestAnimationFrame;
  let origCancelRaf: typeof cancelAnimationFrame;

  beforeEach(() => {
    mockManagePlaylistFolder.mockReset();
    mockManagePlaylistFolder.mockResolvedValue({ ok: true });
    origRaf = globalThis.requestAnimationFrame;
    origCancelRaf = globalThis.cancelAnimationFrame;
    globalThis.requestAnimationFrame = vi.fn(() => 1);
    globalThis.cancelAnimationFrame = vi.fn();
  });

  afterEach(() => {
    globalThis.requestAnimationFrame = origRaf;
    globalThis.cancelAnimationFrame = origCancelRaf;
  });

  it("renders Edit Playlist Details and Delete Playlist for editable playlists and invokes callbacks", () => {
    const props = makeProps();
    render(<CollectionActionModal {...props} />);

    expect(screen.getByText("Edit Playlist Details")).toBeTruthy();
    expect(screen.getByText("Delete Playlist")).toBeTruthy();
    expect(screen.queryByText("Unfollow Playlist")).toBeNull();

    fireEvent.click(screen.getByText("Edit Playlist Details"));
    expect(props.onEditPlaylist).toHaveBeenCalledWith(props.collection);
    expect(props.onClose).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByText("Delete Playlist"));
    expect(props.onDeletePlaylist).toHaveBeenCalledWith(props.collection);
    expect(props.onClose).toHaveBeenCalledTimes(2);
  });

  it("hides Edit Playlist Details and labels delete as Unfollow Playlist for non-editable playlists", () => {
    const props = makeProps({
      collection: {
        id: "pl-ro",
        name: "Discover Weekly",
        uri: "spotify:playlist:pl-ro",
        type: "playlist",
        is_editable: false,
      },
    });
    render(<CollectionActionModal {...props} />);

    expect(screen.queryByText("Edit Playlist Details")).toBeNull();
    expect(screen.getByText("Unfollow Playlist")).toBeTruthy();
    expect(screen.queryByText("Delete Playlist")).toBeNull();

    fireEvent.click(screen.getByText("Unfollow Playlist"));
    expect(props.onDeletePlaylist).toHaveBeenCalledWith(props.collection);
  });

  it("hides playlist edit/delete options for album and liked_songs collections", () => {
    for (const type of ["album", "liked_songs"] as const) {
      const { unmount } = render(
        <CollectionActionModal
          {...makeProps({
            collection: {
              id: "col-1",
              name: "Item",
              uri: `spotify:${type}:col-1`,
              type,
            },
          })}
        />,
      );
      expect(screen.queryByText("Edit Playlist Details")).toBeNull();
      expect(screen.queryByText("Delete Playlist")).toBeNull();
      expect(screen.queryByText("Unfollow Playlist")).toBeNull();
      unmount();
    }
  });

  it("renders offline download toggle states (not_downloaded, downloading, downloaded) and invokes onToggleOfflineDownload", () => {
    const propsNotDl = makeProps({ offlineState: "not_downloaded", offlineProgress: 0 });
    const { rerender } = render(<CollectionActionModal {...propsNotDl} />);

    const dlRow = screen.getByTestId("collection-offline-toggle");
    expect(dlRow.textContent).toContain("Download for Offline");
    fireEvent.click(dlRow);
    expect(propsNotDl.onToggleOfflineDownload).toHaveBeenCalledWith(propsNotDl.collection);
    expect(propsNotDl.onClose).toHaveBeenCalledTimes(1);

    rerender(
      <CollectionActionModal {...makeProps({ offlineState: "downloading", offlineProgress: 142 })} />,
    );
    expect(screen.getByTestId("collection-offline-toggle").textContent).toContain(
      "Downloading 100% — Cancel",
    );

    rerender(
      <CollectionActionModal {...makeProps({ offlineState: "downloaded", offlineProgress: 100 })} />,
    );
    expect(screen.getByTestId("collection-offline-toggle").textContent).toContain(
      "Remove Download",
    );
  });

  it("renders Move to Folder only for playlists when onMoveToFolder is provided", () => {
    const onMoveToFolder = vi.fn();
    const playlistProps = makeProps({ onMoveToFolder });
    const { rerender, unmount } = render(<CollectionActionModal {...playlistProps} />);

    const moveRow = screen.getByTestId("collection-move-to-folder");
    fireEvent.click(moveRow);
    expect(onMoveToFolder).toHaveBeenCalledWith(playlistProps.collection);
    expect(playlistProps.onClose).toHaveBeenCalledTimes(1);

    rerender(<CollectionActionModal {...makeProps({ onMoveToFolder: undefined })} />);
    expect(screen.queryByTestId("collection-move-to-folder")).toBeNull();
    unmount();

    for (const type of ["album", "liked_songs"] as const) {
      const res = render(
        <CollectionActionModal
          {...makeProps({
            onMoveToFolder,
            collection: { id: "col-2", name: "Other", uri: `spotify:${type}:col-2`, type },
          })}
        />,
      );
      expect(screen.queryByTestId("collection-move-to-folder")).toBeNull();
      res.unmount();
    }
  });
});

describe("FolderPickerModal & movePlaylistToFolder (RTL)", () => {
  beforeEach(() => {
    mockManagePlaylistFolder.mockReset();
    mockManagePlaylistFolder.mockResolvedValue({ ok: true });
  });

  it("detects read-only native Spotify folders and validates folder names", () => {
    expect(isReadOnlyNativeFolder({ id: "f1", name: "Native", source: "spotify" })).toBe(true);
    expect(isReadOnlyNativeFolder({ id: "f2", name: "Client", source: "spotify_client" })).toBe(true);
    expect(isReadOnlyNativeFolder({ id: "f3", name: "Custom" })).toBe(false);

    expect(normalizeFolderName("")).toBeNull();
    expect(normalizeFolderName("   \t  ")).toBeNull();
    expect(normalizeFolderName("a".repeat(MAX_FOLDER_NAME_LENGTH + 1))).toBeNull();
    expect(normalizeFolderName("  Chill Mix  ")).toBe("Chill Mix");
  });

  it("disables read-only native folders and allows selecting custom or root folders", () => {
    const onSelectMove = vi.fn();
    render(
      <FolderPickerModal
        playlistId="pl-1"
        playlistName="Road Trip"
        folders={[
          { id: "native-1", name: "Spotify Native", source: "spotify" },
          { id: "native-2", name: "Client Native", source: "spotify_client" },
          { id: "custom-1", name: "Driving" },
        ]}
        currentFolderId="custom-1"
        onClose={vi.fn()}
        onSelectMove={onSelectMove}
        onCreateAndMove={vi.fn()}
      />,
    );

    const nativeRow1 = screen.getByTestId("folder-picker-item-native-1");
    const nativeRow2 = screen.getByTestId("folder-picker-item-native-2");
    expect(nativeRow1.getAttribute("aria-disabled")).toBe("true");
    fireEvent.click(nativeRow1);
    expect(nativeRow2.getAttribute("aria-disabled")).toBe("true");
    fireEvent.click(nativeRow2);
    expect(onSelectMove).not.toHaveBeenCalled();
    expect(screen.getByTestId("folder-picker-readonly-native-1")).toBeTruthy();

    fireEvent.click(screen.getByTestId("folder-picker-item-custom-1"));
    expect(onSelectMove).toHaveBeenCalledWith("custom-1");

    fireEvent.click(screen.getByTestId("folder-picker-root"));
    expect(onSelectMove).toHaveBeenCalledWith(null);
  });

  it("trims + New Folder names, rejects empty input, and calls onCreateAndMove", () => {
    vi.useFakeTimers();
    try {
      const onCreateAndMove = vi.fn();
      render(
        <FolderPickerModal
          playlistId="pl-1"
          playlistName="Road Trip"
          folders={[]}
          onClose={vi.fn()}
          onSelectMove={vi.fn()}
          onCreateAndMove={onCreateAndMove}
        />,
      );

      fireEvent.click(screen.getByTestId("folder-picker-new-toggle"));
      const input = screen.getByRole("textbox");

      fireEvent.change(input, { target: { value: "   " } });
      fireEvent.click(screen.getByTestId("folder-picker-create-submit"));
      expect(onCreateAndMove).not.toHaveBeenCalled();

      // Advance past InteractiveRow's 80ms activation debounce.
      vi.advanceTimersByTime(100);
      fireEvent.change(input, { target: { value: "  Workout  " } });
      fireEvent.click(screen.getByTestId("folder-picker-create-submit"));
      expect(onCreateAndMove).toHaveBeenCalledWith("Workout");
    } finally {
      vi.useRealTimers();
    }
  });

  it("guards movePlaylistToFolder against native folders and empty names, and calls RPC in order", async () => {
    const folders = [
      { id: "native-1", name: "Native", source: "spotify" },
      { id: "custom-a", name: "A" },
      { id: "custom-b", name: "B" },
    ];

    expect((await movePlaylistToFolder({ playlistId: "pl-1", targetFolderId: "native-1", folders })).ok).toBe(false);
    expect(mockManagePlaylistFolder).not.toHaveBeenCalled();

    expect((await movePlaylistToFolder({ playlistId: "pl-1", newFolderName: "   ", folders })).ok).toBe(false);
    expect(mockManagePlaylistFolder).not.toHaveBeenCalled();

    const moveRes = await movePlaylistToFolder({
      playlistId: "pl-1",
      currentFolderId: "custom-a",
      targetFolderId: "custom-b",
      folders,
    });
    expect(moveRes.ok).toBe(true);
    expect(mockManagePlaylistFolder).toHaveBeenNthCalledWith(1, "remove_playlist", "custom-a", "", "pl-1");
    expect(mockManagePlaylistFolder).toHaveBeenNthCalledWith(2, "add_playlist", "custom-b", "", "pl-1");

    mockManagePlaylistFolder.mockClear();
    const rootRes = await movePlaylistToFolder({
      playlistId: "pl-1",
      currentFolderId: "custom-b",
      targetFolderId: null,
      folders,
    });
    expect(rootRes.ok).toBe(true);
    expect(mockManagePlaylistFolder).toHaveBeenCalledTimes(1);
    expect(mockManagePlaylistFolder).toHaveBeenCalledWith("remove_playlist", "custom-b", "", "pl-1");

    mockManagePlaylistFolder.mockClear();
    const createRes = await movePlaylistToFolder({
      playlistId: "pl-1",
      currentFolderId: "custom-a",
      newFolderName: "  Fresh Mix  ",
      folders,
    });
    expect(createRes.ok).toBe(true);
    expect(mockManagePlaylistFolder).toHaveBeenNthCalledWith(1, "remove_playlist", "custom-a", "", "pl-1");
    expect(mockManagePlaylistFolder).toHaveBeenNthCalledWith(2, "create", "", "Fresh Mix", "pl-1");
  });
});
