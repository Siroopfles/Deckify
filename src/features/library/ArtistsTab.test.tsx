import { describe, it, expect, vi } from "vitest";
import type { ArtistsTabProps } from "./ArtistsTab";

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

import { ArtistsTab } from "./ArtistsTab";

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

function makeProps(overrides: Partial<ArtistsTabProps> = {}): ArtistsTabProps {
  return {
    followedArtists: [
      { id: "art-1", name: "Daft Punk", image_url: "https://i.scdn.co/art1" },
    ],
    activeArtist: null,
    artistTopTracks: [
      { id: "t1", name: "Around the World", artist: "Daft Punk", uri: "spotify:track:t1" },
    ],
    artistAlbums: [
      { id: "alb-1", name: "Discovery", artist: "Daft Punk", uri: "spotify:album:alb-1" },
    ],
    artistAllTracks: [
      { id: "t2", name: "One More Time", artist: "Daft Punk", uri: "spotify:track:t2" },
    ],
    hasMoreAllTracks: false,
    loadingAllTracks: false,
    loadingContent: false,
    onOpenArtist: vi.fn(),
    onCloseArtist: vi.fn(),
    onOpenAlbum: vi.fn(),
    onPlayTrack: vi.fn(),
    onToggleLike: vi.fn(),
    onOpenActions: vi.fn(),
    ...overrides,
  };
}

describe("ArtistsTab (RADIO-01 & All Tracks pagination)", () => {
  it("renders Followed Artists list and opens artist on click", () => {
    const onOpenArtist = vi.fn();
    const tree = expandTree(ArtistsTab(makeProps({ onOpenArtist })));
    expect(textOf(tree)).toContain("Followed Artists");
    expect(textOf(tree)).toContain("Daft Punk");

    const row = findNodes(
      tree,
      (n) => n.type === "InteractiveRow" && n.props?.["data-deckify-label"] === "Daft Punk"
    )[0];
    expect(row).toBeDefined();
    (row.props?.onClick as () => void)();
    expect(onOpenArtist).toHaveBeenCalledWith({
      id: "art-1",
      name: "Daft Punk",
      image_url: "https://i.scdn.co/art1",
    });
  });

  it("renders Start Artist Radio button in detail header and invokes onStartArtistRadio(activeArtist)", () => {
    const artist = { id: "art-1", name: "Daft Punk", image_url: "https://i.scdn.co/art1" };
    const onStartArtistRadio = vi.fn();
    const onCloseArtist = vi.fn();

    const tree = expandTree(
      ArtistsTab(
        makeProps({
          activeArtist: artist,
          onStartArtistRadio,
          onCloseArtist,
        })
      )
    );

    const radioBtn = findNodes(
      tree,
      (n) => n.type === "InteractiveRow" && textOf(n).includes("Start Artist Radio")
    )[0];
    expect(radioBtn).toBeDefined();
    (radioBtn.props?.onClick as () => void)();
    expect(onStartArtistRadio).toHaveBeenCalledWith(artist);

    const backBtn = findNodes(
      tree,
      (n) => n.type === "InteractiveRow" && textOf(n).includes("Back (B)")
    )[0];
    expect(backBtn).toBeDefined();
    (backBtn.props?.onClick as () => void)();
    expect(onCloseArtist).toHaveBeenCalledTimes(1);

    // Omitted when onStartArtistRadio is undefined
    const treeNoRadio = expandTree(
      ArtistsTab(makeProps({ activeArtist: artist, onStartArtistRadio: undefined }))
    );
    expect(textOf(treeNoRadio)).not.toContain("Start Artist Radio");
  });

  it("renders All Tracks section with Load More Tracks button when hasMoreAllTracks is true and invokes onLoadMoreArtistTracks", () => {
    const artist = { id: "art-1", name: "Daft Punk" };
    const onLoadMoreArtistTracks = vi.fn();

    const tree = expandTree(
      ArtistsTab(
        makeProps({
          activeArtist: artist,
          hasMoreAllTracks: true,
          loadingAllTracks: false,
          onLoadMoreArtistTracks,
        })
      )
    );

    expect(textOf(tree)).toContain("All Tracks");
    const loadMoreBtn = findNodes(
      tree,
      (n) => n.type === "InteractiveRow" && textOf(n).includes("Load More Tracks")
    )[0];
    expect(loadMoreBtn).toBeDefined();
    (loadMoreBtn.props?.onClick as () => void)();
    expect(onLoadMoreArtistTracks).toHaveBeenCalledTimes(1);

    // Loading state label
    const loadingTree = expandTree(
      ArtistsTab(
        makeProps({
          activeArtist: artist,
          hasMoreAllTracks: true,
          loadingAllTracks: true,
          onLoadMoreArtistTracks,
        })
      )
    );
    expect(textOf(loadingTree)).toContain("Loading more tracks...");

    // Hidden when hasMoreAllTracks is false
    const exhaustedTree = expandTree(
      ArtistsTab(
        makeProps({
          activeArtist: artist,
          hasMoreAllTracks: false,
          onLoadMoreArtistTracks,
        })
      )
    );
    expect(textOf(exhaustedTree)).not.toContain("Load More Tracks");
  });
});
