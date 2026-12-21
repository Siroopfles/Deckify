// @vitest-environment node
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

vi.mock("@decky/ui", () => ({
  Focusable: ({ children, ...props }: any) => ({ type: "Focusable", props: { children, ...props } }),
  TextField: (props: any) => ({ type: "TextField", props }),
}));

const mockManagePlaylistFolder = vi.fn();
vi.mock("../../core/rpcClient", () => ({
  rpcClient: {
    managePlaylistFolder: (...args: unknown[]) => mockManagePlaylistFolder(...args),
  },
}));

vi.mock("./DeckifyImage", () => ({
  DeckifyImage: (props: any) => ({ type: "DeckifyImage", props }),
}));

vi.mock("./InteractiveRow", () => ({
  InteractiveRow: ({ children, ...props }: any) => ({ type: "InteractiveRow", props: { children, ...props } }),
}));

vi.mock("react/jsx-dev-runtime", () => ({
  Fragment: "Fragment",
  jsxDEV: (type: any, props: any, key: any) => ({
    type,
    props: { ...props, ...(key !== undefined ? { key } : {}) },
  }),
}));

vi.mock("react/jsx-runtime", () => ({
  Fragment: "Fragment",
  jsx: (type: any, props: any, key: any) => ({
    type,
    props: { ...props, ...(key !== undefined ? { key } : {}) },
  }),
  jsxs: (type: any, props: any, key: any) => ({
    type,
    props: { ...props, ...(key !== undefined ? { key } : {}) },
  }),
}));

let stateValues: any[] = [];
let stateIdx = 0;
let refValues: any[] = [];
let refIdx = 0;

vi.mock("react", () => ({
  useState: (init: unknown) => {
    const idx = stateIdx++;
    if (!(idx in stateValues)) {
      stateValues[idx] = init;
    }
    const setState = (val: unknown) => {
      stateValues[idx] = typeof val === "function" ? (val as (prev: unknown) => unknown)(stateValues[idx]) : val;
    };
    return [stateValues[idx], setState];
  },
  useSyncExternalStore: <T,>(
    _subscribe: (cb: () => void) => () => void,
    getSnapshot: () => T,
  ): T => getSnapshot(),
  useEffect: (fn: () => void | (() => void)) => {
    fn();
  },
  useRef: (init: any) => {
    const idx = refIdx++;
    if (!(idx in refValues)) {
      refValues[idx] = { current: init };
    }
    return refValues[idx];
  },
}));

import { TextField } from "@decky/ui";
import { CollectionActionModal, CollectionActionModalProps } from "./CollectionActionModal";
import {
  FolderPickerModal,
  isReadOnlyNativeFolder,
  movePlaylistToFolder,
  normalizeFolderName,
  MAX_FOLDER_NAME_LENGTH,
} from "./FolderPickerModal";
import { InteractiveRow } from "./InteractiveRow";

function findNodes(tree: any, predicate: (node: any) => boolean, results: any[] = []): any[] {
  if (!tree) return results;
  if (Array.isArray(tree)) {
    for (const child of tree) findNodes(child, predicate, results);
    return results;
  }
  if (predicate(tree)) results.push(tree);
  if (tree.props?.children) findNodes(tree.props.children, predicate, results);
  return results;
}

function collectText(tree: any): string {
  if (tree == null || typeof tree === "boolean") return "";
  if (typeof tree === "string" || typeof tree === "number") return String(tree);
  if (Array.isArray(tree)) return tree.map(collectText).join(" ");
  if (typeof tree === "object" && tree.props) return collectText(tree.props.children);
  return "";
}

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

describe("CollectionActionModal (PL-01 & CDP-01)", () => {
  let origDoc: any;
  let origRaf: any;
  let origCancelRaf: any;

  beforeEach(() => {
    stateValues = [];
    stateIdx = 0;
    refValues = [];
    refIdx = 0;
    mockManagePlaylistFolder.mockReset();
    mockManagePlaylistFolder.mockResolvedValue({ ok: true });
    origDoc = (globalThis as any).document;
    origRaf = (globalThis as any).requestAnimationFrame;
    origCancelRaf = (globalThis as any).cancelAnimationFrame;
    (globalThis as any).document = { activeElement: null };
    (globalThis as any).requestAnimationFrame = vi.fn(() => 1);
    (globalThis as any).cancelAnimationFrame = vi.fn();
  });

  afterEach(() => {
    (globalThis as any).document = origDoc;
    (globalThis as any).requestAnimationFrame = origRaf;
    (globalThis as any).cancelAnimationFrame = origCancelRaf;
  });

  it("renders Edit Playlist Details and Delete Playlist for editable playlists and invokes callbacks", () => {
    const props = makeProps();
    const tree = CollectionActionModal(props);
    const text = collectText(tree);
    expect(text).toContain("Edit Playlist Details");
    expect(text).toContain("Delete Playlist");
    expect(text).not.toContain("Unfollow Playlist");

    const rows = findNodes(tree, (n) => n.type === InteractiveRow);
    const editRow = rows.find((r) => collectText(r).includes("Edit Playlist Details"));
    const deleteRow = rows.find((r) => collectText(r).includes("Delete Playlist"));
    expect(editRow).toBeDefined();
    expect(deleteRow).toBeDefined();

    editRow.props.onClick();
    expect(props.onEditPlaylist).toHaveBeenCalledWith(props.collection);
    expect(props.onClose).toHaveBeenCalledTimes(1);

    deleteRow.props.onClick();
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
    const tree = CollectionActionModal(props);
    const text = collectText(tree);
    expect(text).not.toContain("Edit Playlist Details");
    expect(text).toContain("Unfollow Playlist");
    expect(text).not.toContain("Delete Playlist");

    const rows = findNodes(tree, (n) => n.type === InteractiveRow);
    const unfollowRow = rows.find((r) => collectText(r).includes("Unfollow Playlist"));
    unfollowRow.props.onClick();
    expect(props.onDeletePlaylist).toHaveBeenCalledWith(props.collection);
  });

  it("hides playlist edit/delete options for album and liked_songs collections", () => {
    for (const type of ["album", "liked_songs"] as const) {
      refIdx = 0;
      const tree = CollectionActionModal(
        makeProps({
          collection: {
            id: "col-1",
            name: "Item",
            uri: `spotify:${type}:col-1`,
            type,
          },
        })
      );
      const text = collectText(tree);
      expect(text).not.toContain("Edit Playlist Details");
      expect(text).not.toContain("Delete Playlist");
      expect(text).not.toContain("Unfollow Playlist");
    }
  });

  it("renders offline download toggle states (not_downloaded, downloading, downloaded) and invokes onToggleOfflineDownload", () => {
    const propsNotDl = makeProps({ offlineState: "not_downloaded", offlineProgress: 0 });
    const treeNotDl = CollectionActionModal(propsNotDl);
    const dlRow = findNodes(treeNotDl, (n) => n.props?.["data-testid"] === "collection-offline-toggle")[0];
    expect(collectText(dlRow)).toContain("Download for Offline");
    dlRow.props.onClick();
    expect(propsNotDl.onToggleOfflineDownload).toHaveBeenCalledWith(propsNotDl.collection);
    expect(propsNotDl.onClose).toHaveBeenCalledTimes(1);

    refIdx = 0;
    const treeDownloading = CollectionActionModal(
      makeProps({ offlineState: "downloading", offlineProgress: 142 })
    );
    const downloadingRow = findNodes(
      treeDownloading,
      (n) => n.props?.["data-testid"] === "collection-offline-toggle"
    )[0];
    expect(collectText(downloadingRow)).toContain("Downloading 100% — Cancel");

    refIdx = 0;
    const treeDownloaded = CollectionActionModal(
      makeProps({ offlineState: "downloaded", offlineProgress: 100 })
    );
    const downloadedRow = findNodes(
      treeDownloaded,
      (n) => n.props?.["data-testid"] === "collection-offline-toggle"
    )[0];
    expect(collectText(downloadedRow)).toContain("Remove Download");
  });

  it("renders Move to Folder only for playlists when onMoveToFolder is provided", () => {
    const onMoveToFolder = vi.fn();
    const playlistProps = makeProps({ onMoveToFolder });
    const playlistTree = CollectionActionModal(playlistProps);
    const moveRow = findNodes(
      playlistTree,
      (n) => n.props?.["data-testid"] === "collection-move-to-folder",
    )[0];
    expect(moveRow).toBeDefined();
    moveRow.props.onClick();
    expect(onMoveToFolder).toHaveBeenCalledWith(playlistProps.collection);
    expect(playlistProps.onClose).toHaveBeenCalledTimes(1);

    refIdx = 0;
    const omittedTree = CollectionActionModal(makeProps({ onMoveToFolder: undefined }));
    expect(
      findNodes(omittedTree, (n) => n.props?.["data-testid"] === "collection-move-to-folder"),
    ).toHaveLength(0);

    for (const type of ["album", "liked_songs"] as const) {
      refIdx = 0;
      const otherTree = CollectionActionModal(
        makeProps({
          onMoveToFolder,
          collection: {
            id: "col-2",
            name: "Other",
            uri: `spotify:${type}:col-2`,
            type,
          },
        }),
      );
      expect(
        findNodes(otherTree, (n) => n.props?.["data-testid"] === "collection-move-to-folder"),
      ).toHaveLength(0);
    }
  });
});

describe("FolderPickerModal & movePlaylistToFolder (UI-05)", () => {
  beforeEach(() => {
    stateValues = [];
    stateIdx = 0;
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
    const onCreateAndMove = vi.fn();
    const onClose = vi.fn();

    const tree = FolderPickerModal({
      playlistId: "pl-1",
      playlistName: "Road Trip",
      folders: [
        { id: "native-1", name: "Spotify Native", source: "spotify" },
        { id: "native-2", name: "Client Native", source: "spotify_client" },
        { id: "custom-1", name: "Driving" },
      ],
      currentFolderId: "custom-1",
      onClose,
      onSelectMove,
      onCreateAndMove,
    });

    const nativeRow1 = findNodes(tree, (n) => n.props?.["data-testid"] === "folder-picker-item-native-1")[0];
    const nativeRow2 = findNodes(tree, (n) => n.props?.["data-testid"] === "folder-picker-item-native-2")[0];
    expect(nativeRow1.props["aria-disabled"]).toBe(true);
    nativeRow1.props.onClick();
    expect(nativeRow2.props["aria-disabled"]).toBe(true);
    nativeRow2.props.onClick();
    expect(onSelectMove).not.toHaveBeenCalled();
    expect(findNodes(tree, (n) => n.props?.["data-testid"] === "folder-picker-readonly-native-1")).toHaveLength(1);

    const customRow = findNodes(tree, (n) => n.props?.["data-testid"] === "folder-picker-item-custom-1")[0];
    customRow.props.onClick();
    expect(onSelectMove).toHaveBeenCalledWith("custom-1");

    const rootRow = findNodes(tree, (n) => n.props?.["data-testid"] === "folder-picker-root")[0];
    rootRow.props.onClick();
    expect(onSelectMove).toHaveBeenCalledWith(null);
  });

  it("trims + New Folder names, rejects empty input, and calls onCreateAndMove", () => {
    const onCreateAndMove = vi.fn();
    const baseProps = {
      playlistId: "pl-1",
      playlistName: "Road Trip",
      folders: [],
      onClose: vi.fn(),
      onSelectMove: vi.fn(),
      onCreateAndMove,
    };

    // Toggle inline new folder input
    stateIdx = 0;
    let tree = FolderPickerModal(baseProps);
    const toggleRow = findNodes(tree, (n) => n.props?.["data-testid"] === "folder-picker-new-toggle")[0];
    toggleRow.props.onClick();

    // Empty/whitespace name rejected
    stateIdx = 0;
    tree = FolderPickerModal(baseProps);
    const input = findNodes(tree, (n) => n.type === TextField)[0];
    input.props.onChange({ target: { value: "   " } });

    stateIdx = 0;
    tree = FolderPickerModal(baseProps);
    const submitBtn = findNodes(tree, (n) => n.props?.["data-testid"] === "folder-picker-create-submit")[0];
    submitBtn.props.onClick();
    expect(onCreateAndMove).not.toHaveBeenCalled();

    // Valid name trimmed and submitted
    stateIdx = 0;
    tree = FolderPickerModal(baseProps);
    findNodes(tree, (n) => n.type === TextField)[0].props.onChange({ target: { value: "  Workout  " } });

    stateIdx = 0;
    tree = FolderPickerModal(baseProps);
    findNodes(tree, (n) => n.props?.["data-testid"] === "folder-picker-create-submit")[0].props.onClick();
    expect(onCreateAndMove).toHaveBeenCalledWith("Workout");
  });

  it("guards movePlaylistToFolder against native folders and empty names, and calls RPC in order", async () => {
    const folders = [
      { id: "native-1", name: "Native", source: "spotify" },
      { id: "custom-a", name: "A" },
      { id: "custom-b", name: "B" },
    ];

    // Guard native target
    const nativeRes = await movePlaylistToFolder({
      playlistId: "pl-1",
      targetFolderId: "native-1",
      folders,
    });
    expect(nativeRes.ok).toBe(false);
    expect(mockManagePlaylistFolder).not.toHaveBeenCalled();

    // Guard empty new folder name
    const emptyRes = await movePlaylistToFolder({
      playlistId: "pl-1",
      newFolderName: "   ",
      folders,
    });
    expect(emptyRes.ok).toBe(false);
    expect(mockManagePlaylistFolder).not.toHaveBeenCalled();

    // Move custom-a -> custom-b (remove_playlist then add_playlist)
    const moveRes = await movePlaylistToFolder({
      playlistId: "pl-1",
      currentFolderId: "custom-a",
      targetFolderId: "custom-b",
      folders,
    });
    expect(moveRes.ok).toBe(true);
    expect(mockManagePlaylistFolder).toHaveBeenNthCalledWith(1, "remove_playlist", "custom-a", "", "pl-1");
    expect(mockManagePlaylistFolder).toHaveBeenNthCalledWith(2, "add_playlist", "custom-b", "", "pl-1");

    // Move custom-b -> Root (remove_playlist only)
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

    // Move custom-a -> + New Folder (remove_playlist then create)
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
