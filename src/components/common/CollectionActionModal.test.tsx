import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

vi.mock("@decky/ui", () => ({
  Focusable: ({ children, ...props }: any) => ({ type: "Focusable", props: { children, ...props } }),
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

let refValues: any[] = [];
let refIdx = 0;

vi.mock("react", () => ({
  useState: (init: unknown) => [init, vi.fn()],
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

import { CollectionActionModal, CollectionActionModalProps } from "./CollectionActionModal";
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
    refValues = [];
    refIdx = 0;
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
});
