import { describe, it, expect, vi } from "vitest";
import type { AlbumsTabProps } from "./AlbumsTab";

interface VNode {
  type: unknown;
  props?: Record<string, unknown>;
}

function makeNode(type: unknown, props: Record<string, unknown>, key?: unknown): VNode {
  return {
    type,
    props: { ...props, ...(key !== undefined ? { key } : {}) },
  };
}

vi.mock("react/jsx-dev-runtime", () => ({
  jsxDEV: makeNode,
  Fragment: "Fragment",
}));

vi.mock("react/jsx-runtime", () => ({
  jsx: makeNode,
  jsxs: makeNode,
  Fragment: "Fragment",
}));

vi.mock("@decky/ui", () => ({
  Focusable: ({ children, ...props }: Record<string, unknown>) => ({
    type: "Focusable",
    props: { children, ...props },
  }),
  DialogButton: ({ children, ...props }: Record<string, unknown>) => ({
    type: "DialogButton",
    props: { children, ...props },
  }),
}));

vi.mock("../../shared/components/DeckifyImage", () => ({
  DeckifyImage: (props: Record<string, unknown>) => ({
    type: "DeckifyImage",
    props,
  }),
}));

vi.mock("../../shared/components/InteractiveRow", () => ({
  InteractiveRow: ({ children, ...props }: Record<string, unknown>) => ({
    type: "InteractiveRow",
    props: { children, ...props },
  }),
}));

vi.mock("react", () => ({
  useSyncExternalStore: <T,>(_subscribe: unknown, getSnapshot: () => T) => getSnapshot(),
  useState: (init: unknown) => [typeof init === "function" ? (init as () => unknown)() : init, vi.fn()],
  useEffect: vi.fn(),
  useMemo: <T,>(fn: () => T) => fn(),
  useRef: <T,>(init: T) => ({ current: init }),
  forwardRef: (fn: unknown) => fn,
  useImperativeHandle: vi.fn(),
}));

vi.mock("../../shared/components/VirtualList", () => ({
  VirtualList: ({ items, renderItem, emptyState, ...props }: any) => ({
    type: "VirtualList",
    props: {
      ...props,
      items,
      children: items.length === 0 ? emptyState : items.map((item: any, idx: number) => renderItem(item, idx, false)),
    },
  }),
}));

vi.mock("../../shared/components/TrackRowItem", () => ({
  TrackRowItem: (props: Record<string, unknown>) => ({
    type: "TrackRowItem",
    props,
  }),
}));

import { AlbumsTab } from "./AlbumsTab";

function expandTree(node: unknown): unknown {
  if (!node || typeof node !== "object") return node;
  if (Array.isArray(node)) return node.map(expandTree);
  const vnode = node as VNode;
  if (typeof vnode.type === "function") {
    const fn = vnode.type as (p: Record<string, unknown>) => unknown;
    return expandTree(fn(vnode.props || {}));
  }
  if (vnode.props && vnode.props.children !== undefined) {
    return {
      ...vnode,
      props: {
        ...vnode.props,
        children: expandTree(vnode.props.children),
      },
    };
  }
  return vnode;
}

function findNodes(
  tree: unknown,
  predicate: (node: VNode) => boolean,
  results: VNode[] = []
): VNode[] {
  if (!tree || typeof tree !== "object") return results;
  if (Array.isArray(tree)) {
    for (const item of tree) findNodes(item, predicate, results);
    return results;
  }
  const vnode = tree as VNode;
  if (predicate(vnode)) results.push(vnode);
  if (vnode.props && vnode.props.children !== undefined) {
    findNodes(vnode.props.children, predicate, results);
  }
  return results;
}

function textOf(tree: unknown): string {
  if (tree == null || typeof tree === "boolean") return "";
  if (typeof tree === "string" || typeof tree === "number") return String(tree);
  if (Array.isArray(tree)) return tree.map(textOf).join(" ");
  const vnode = tree as VNode;
  if (vnode.props && vnode.props.children !== undefined) return textOf(vnode.props.children);
  return "";
}

const albumA = {
  id: "alb-1",
  name: "Discovery",
  artist: "Daft Punk",
  uri: "spotify:album:alb-1",
  track_count: 14,
  image_url: "https://i.scdn.co/alb1",
};

const albumB = {
  id: "alb-2",
  name: "Homework",
  artist: "Daft Punk",
  uri: "spotify:album:alb-2",
  track_count: 16,
};

function makeProps(overrides: Partial<AlbumsTabProps> = {}): AlbumsTabProps {
  return {
    savedAlbums: [albumA, albumB],
    activeAlbum: null,
    albumTracks: [
      { id: "t1", name: "One More Time", artist: "Daft Punk", uri: "spotify:track:t1" },
    ],
    loadingContent: false,
    onOpenAlbum: vi.fn(),
    onCloseAlbum: vi.fn(),
    onPlayTrack: vi.fn(),
    onToggleLike: vi.fn(),
    onOpenActions: vi.fn(),
    ...overrides,
  };
}

describe("AlbumsTab (RADIO-01 & Travel Mode / Offline)", () => {
  it("renders Album Radio button in detail view and invokes onStartAlbumRadio(activeAlbum)", () => {
    const onStartAlbumRadio = vi.fn();
    const onPlayTrack = vi.fn();

    const tree = expandTree(
      AlbumsTab(
        makeProps({
          activeAlbum: albumA,
          onStartAlbumRadio,
          onPlayTrack,
        })
      )
    );

    const radioBtn = findNodes(
      tree,
      (n) => n.type === "InteractiveRow" && textOf(n).includes("Album Radio")
    )[0];
    expect(radioBtn).toBeDefined();
    (radioBtn.props?.onClick as () => void)();
    expect(onStartAlbumRadio).toHaveBeenCalledWith(albumA);

    const playBtn = findNodes(
      tree,
      (n) => n.type === "InteractiveRow" && textOf(n).includes("Play Album")
    )[0];
    expect(playBtn).toBeDefined();
    (playBtn.props?.onClick as () => void)();
    expect(onPlayTrack).toHaveBeenCalledWith("", albumA.uri);

    const treeNoRadio = expandTree(
      AlbumsTab(makeProps({ activeAlbum: albumA, onStartAlbumRadio: undefined }))
    );
    expect(textOf(treeNoRadio)).not.toContain("Album Radio");
  });

  it("filters savedAlbums to downloaded items in Travel Mode and shows empty state when none downloaded", () => {
    const offlineDownloads = {
      [albumA.uri]: {
        uri: albumA.uri,
        name: albumA.name,
        type: "album" as const,
        offline_state: "downloaded" as const,
        offline_progress: 100,
      },
    };
    const onExitTravelMode = vi.fn();

    const tree = expandTree(
      AlbumsTab(
        makeProps({
          travelModeEnabled: true,
          onExitTravelMode,
          offlineDownloads,
        })
      )
    );

    expect(findNodes(tree, (n) => n.props?.["data-testid"] === "travel-mode-banner")).toHaveLength(1);
    const rows = findNodes(tree, (n) => n.props?.["data-deckify-list-item"] === "true");
    expect(rows).toHaveLength(1);
    expect(textOf(rows[0])).toContain("Discovery");
    expect(textOf(rows[0])).not.toContain("Homework");
    expect(findNodes(rows[0], (n) => n.props?.["aria-label"] === "Downloaded for offline")).toHaveLength(1);

    const emptyTree = expandTree(
      AlbumsTab(
        makeProps({
          travelModeEnabled: true,
          offlineDownloads: {},
        })
      )
    );
    expect(findNodes(emptyTree, (n) => n.props?.["data-testid"] === "travel-mode-empty")).toHaveLength(1);
    expect(textOf(emptyTree)).toContain("No offline downloads yet");
  });

  it("renders OfflineDownloadButton and OfflineProgressBar in album detail when downloading", () => {
    const onToggleOfflineDownload = vi.fn();
    const tree = expandTree(
      AlbumsTab(
        makeProps({
          activeAlbum: albumA,
          offlineDownloads: {
            [albumA.uri]: {
              uri: albumA.uri,
              name: albumA.name,
              type: "album",
              offline_state: "downloading",
              offline_progress: 45,
            },
          },
          onToggleOfflineDownload,
        })
      )
    );

    expect(findNodes(tree, (n) => n.props?.["data-testid"] === "offline-progress-bar")).toHaveLength(1);
    const dlBtn = findNodes(
      tree,
      (n) => n.type === "DialogButton" && textOf(n).includes("Downloading 45%")
    )[0];
    expect(dlBtn).toBeDefined();
    (dlBtn.props?.onClick as () => void)();
    expect(onToggleOfflineDownload).toHaveBeenCalledWith({
      uri: albumA.uri,
      name: albumA.name,
      type: "album",
      image_url: albumA.image_url,
      isDownloaded: false,
    });
  });
});
