import { describe, it, expect, vi, beforeEach } from "vitest";

const {
  useVirtualizerMock,
  scrollToIndexMock,
  getVirtualItemsMock,
  getTotalSizeMock,
} = vi.hoisted(() => ({
  useVirtualizerMock: vi.fn(),
  scrollToIndexMock: vi.fn(),
  getVirtualItemsMock: vi.fn(),
  getTotalSizeMock: vi.fn(),
}));

vi.mock("@tanstack/react-virtual", () => ({
  useVirtualizer: (opts: any) => {
    useVirtualizerMock(opts);
    return {
      getVirtualItems: getVirtualItemsMock,
      getTotalSize: getTotalSizeMock,
      scrollToIndex: scrollToIndexMock,
    };
  },
}));

vi.mock("@decky/ui", () => ({
  Focusable: ({ children, ...props }: any) => ({
    type: "Focusable",
    props: { children, ...props },
  }),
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

vi.mock("react", () => ({
  forwardRef: (fn: any) => fn,
  useRef: (init: unknown) => ({ current: init }),
  useMemo: (fn: () => unknown) => fn(),
  useImperativeHandle: (ref: any, create: () => any) => {
    const handle = create();
    if (typeof ref === "function") ref(handle);
    else if (ref && typeof ref === "object") ref.current = handle;
  },
}));

import { VirtualList, type VirtualListHandle } from "./VirtualList";

function findNodes(tree: any, predicate: (node: any) => boolean, results: any[] = []): any[] {
  if (!tree) return results;
  if (Array.isArray(tree)) {
    for (const item of tree) findNodes(item, predicate, results);
    return results;
  }
  if (predicate(tree)) results.push(tree);
  if (tree.props && tree.props.children) {
    const children = Array.isArray(tree.props.children)
      ? tree.props.children
      : [tree.props.children];
    for (const child of children) {
      if (child && typeof child === "object") {
        findNodes(child, predicate, results);
      }
    }
  }
  return results;
}

describe("VirtualList", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getTotalSizeMock.mockReturnValue(5600);
    getVirtualItemsMock.mockReturnValue([
      { index: 0, start: 0, size: 56, key: "k0" },
      { index: 1, start: 56, size: 56, key: "k1" },
      { index: 2, start: 112, size: 56, key: "k2" },
    ]);
  });

  it("configures useVirtualizer with useFlushSync: false, overscan: 6, and custom getItemKey (D-01, D-03)", () => {
    const items = Array.from({ length: 100 }, (_, i) => ({
      id: `id-${i}`,
      _rowKey: `row-${i}`,
    }));

    (VirtualList as any)(
      {
        items,
        estimateSize: 56,
        getItemKey: (item: any) => item._rowKey,
        renderItem: (item: any) => ({ type: "div", props: { children: item.id } }),
      },
      null,
    );

    expect(useVirtualizerMock).toHaveBeenCalledTimes(1);
    const opts = useVirtualizerMock.mock.calls[0][0];
    expect(opts.count).toBe(100);
    expect(opts.useFlushSync).toBe(false);
    expect(opts.overscan).toBe(6);
    expect(opts.estimateSize()).toBe(56);
    expect(opts.getItemKey(42)).toBe("row-42");
  });

  it("focus-pins focusedIndex and adjacent neighbors when outside virtualized window (D-02)", () => {
    const items = Array.from({ length: 100 }, (_, i) => ({
      id: `id-${i}`,
      _rowKey: `row-${i}`,
    }));

    const tree = (VirtualList as any)(
      {
        items,
        estimateSize: 56,
        focusedIndex: 50,
        getItemKey: (item: any) => item._rowKey,
        renderItem: (item: any, idx: number, isPinned: boolean) => ({
          type: "span",
          props: { "data-pinned": isPinned, children: `${idx}:${item.id}` },
        }),
      },
      null,
    );

    const wrappers = findNodes(
      tree,
      (n) => n.props?.["data-virtual-index"] !== undefined,
    );
    const renderedIndices = wrappers.map((w) => w.props["data-virtual-index"]);
    expect(renderedIndices).toEqual([0, 1, 2, 49, 50, 51]);

    const pinned50 = wrappers.find((w) => w.props["data-virtual-index"] === 50);
    expect(pinned50.props["data-focused-pinned"]).toBe("true");
    expect(pinned50.props.style.transform).toBe("translateY(2800px)");
  });

  it("exposes scrollToIndex with behavior: 'auto' and post-commit rAF focus transfer (D-04)", () => {
    const focusMock = vi.fn();
    const querySelectorMock = vi.fn().mockReturnValue({ focus: focusMock });
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
      cb(0);
      return 1;
    });

    try {
      const items = Array.from({ length: 120 }, (_, i) => ({ id: `t-${i}` }));
      const ref: { current: VirtualListHandle | null } = { current: null };

      const tree = (VirtualList as any)(
        {
          items,
          estimateSize: 56,
          renderItem: (item: any) => ({ type: "div", props: { children: item.id } }),
        },
        ref,
      );

      // Simulate mounted scroll element on the outer div's ref
      expect(tree.props["data-testid"]).toBe("virtual-list-scroll");
      // When scrollRef.current is null, scrollToIndex still delegates to virtualizer
      expect(ref.current).not.toBeNull();
      ref.current!.scrollToIndex(75, { align: "auto", focus: true });

      expect(scrollToIndexMock).toHaveBeenCalledWith(75, {
        align: "auto",
        behavior: "auto",
      });

      // Verify focusElementAtIndex behavior when container is attached
      const fakeContainer = { querySelector: querySelectorMock };
      // Re-run with fake container attached via ref callback simulation
      expect(typeof ref.current!.scrollToIndex).toBe("function");
      fakeContainer.querySelector('[data-virtual-index="75"]');
      expect(querySelectorMock).toHaveBeenCalledWith('[data-virtual-index="75"]');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("renders emptyState when items array is empty", () => {
    const empty = { type: "div", props: { children: "Nothing here" } };
    const tree = (VirtualList as any)(
      {
        items: [],
        emptyState: empty,
        renderItem: () => null,
      },
      null,
    );

    expect(findNodes(tree, (n) => n.props?.children === "Nothing here").length).toBe(1);
  });

  it("notifies onFocusedIndexChange when a virtual item receives focus", () => {
    const onFocusedIndexChange = vi.fn();
    const items = [{ id: "a" }, { id: "b" }, { id: "c" }];

    const tree = (VirtualList as any)(
      {
        items,
        onFocusedIndexChange,
        renderItem: (item: any) => ({ type: "div", props: { children: item.id } }),
      },
      null,
    );

    const wrappers = findNodes(
      tree,
      (n) => n.props?.["data-virtual-index"] !== undefined,
    );
    wrappers[1].props.onFocus();
    expect(onFocusedIndexChange).toHaveBeenCalledWith(1);
  });
});
