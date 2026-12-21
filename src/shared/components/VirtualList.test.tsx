import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { createRef } from "react";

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

vi.mock("@decky/ui", async () => {
  const { createDeckyUiMock } = await import("../../test/deckyUiMock");
  return createDeckyUiMock();
});

import { VirtualList, type VirtualListHandle } from "./VirtualList";

describe("VirtualList (RTL)", () => {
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

    render(
      <VirtualList
        items={items}
        estimateSize={56}
        getItemKey={(item) => item._rowKey}
        renderItem={(item) => <div>{item.id}</div>}
      />,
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

    const { container } = render(
      <VirtualList
        items={items}
        estimateSize={56}
        focusedIndex={50}
        getItemKey={(item) => item._rowKey}
        renderItem={(item, idx, isPinned) => (
          <span data-pinned={String(isPinned)}>{`${idx}:${item.id}`}</span>
        )}
      />,
    );

    const wrappers = Array.from(container.querySelectorAll("[data-virtual-index]")) as HTMLElement[];
    const renderedIndices = wrappers.map((w) => Number(w.getAttribute("data-virtual-index")));
    expect(renderedIndices).toEqual([0, 1, 2, 49, 50, 51]);

    const pinned50 = wrappers.find((w) => w.getAttribute("data-virtual-index") === "50")!;
    expect(pinned50.getAttribute("data-focused-pinned")).toBe("true");
    expect(pinned50.style.transform).toBe("translateY(2800px)");
  });

  it("exposes scrollToIndex with behavior: 'auto' and post-commit rAF focus transfer (D-04)", () => {
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
      cb(0);
      return 1;
    });

    try {
      const items = Array.from({ length: 120 }, (_, i) => ({ id: `t-${i}` }));
      const ref = createRef<VirtualListHandle>();

      render(
        <VirtualList
          ref={ref}
          items={items}
          estimateSize={56}
          renderItem={(item) => <div>{item.id}</div>}
        />,
      );

      expect(screen.getByTestId("virtual-list-scroll")).toBeTruthy();
      expect(ref.current).not.toBeNull();
      ref.current!.scrollToIndex(75, { align: "auto", focus: true });

      expect(scrollToIndexMock).toHaveBeenCalledWith(75, {
        align: "auto",
        behavior: "auto",
      });
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("renders emptyState when items array is empty", () => {
    render(
      <VirtualList
        items={[]}
        emptyState={<div>Nothing here</div>}
        renderItem={() => null}
      />,
    );

    expect(screen.getByText("Nothing here")).toBeTruthy();
  });

  it("notifies onFocusedIndexChange when a virtual item receives focus", () => {
    const onFocusedIndexChange = vi.fn();
    const items = [{ id: "a" }, { id: "b" }, { id: "c" }];

    const { container } = render(
      <VirtualList
        items={items}
        onFocusedIndexChange={onFocusedIndexChange}
        renderItem={(item) => <div>{item.id}</div>}
      />,
    );

    const wrappers = Array.from(container.querySelectorAll("[data-virtual-index]")) as HTMLElement[];
    fireEvent.focus(wrappers[1]);
    expect(onFocusedIndexChange).toHaveBeenCalledWith(1);
  });
});
