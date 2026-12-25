import { act, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { createRef } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TrackItem } from "../contracts/types";
import { createDeckyUiMock } from "../test/deckyUiMock";

const {
  mockFetchWithQueueAndCache,
  mockManagePlaylistFolder,
  mockUseAccentTheme,
  useVirtualizerMock,
  scrollToIndexMock,
  getVirtualItemsMock,
  getTotalSizeMock,
  eventListeners,
} = vi.hoisted(() => ({
  mockFetchWithQueueAndCache: vi.fn(),
  mockManagePlaylistFolder: vi.fn(),
  mockUseAccentTheme: vi.fn(() => ({ animationsSuspended: false })),
  useVirtualizerMock: vi.fn(),
  scrollToIndexMock: vi.fn(),
  getVirtualItemsMock: vi.fn(),
  getTotalSizeMock: vi.fn(),
  eventListeners: new Map<string, Array<{ cb: (p: unknown) => void; token: symbol }>>(),
}));

vi.mock("@decky/ui", () => ({
  ...createDeckyUiMock(),
  GamepadButton: {
    DIR_UP: 9,
    DIR_DOWN: 10,
    DIR_LEFT: 11,
    DIR_RIGHT: 12,
  },
}));

vi.mock("@decky/api", () => ({
  callable: () => vi.fn(),
  addEventListener: vi.fn((event: string, cb: (p: unknown) => void) => {
    const token = Symbol(event);
    const list = eventListeners.get(event) ?? [];
    list.push({ cb, token });
    eventListeners.set(event, list);
    return token;
  }),
  removeEventListener: vi.fn((event: string, token: unknown) => {
    const list = eventListeners.get(event) ?? [];
    eventListeners.set(event, list.filter((e) => e.token !== token));
  }),
  toaster: { toast: vi.fn() },
}));

vi.mock("../core/rpcClient", () => ({
  rpcClient: new Proxy(
    {},
    {
      get: (_target, prop: string) => {
        if (prop === "managePlaylistFolder") {
          return (...args: unknown[]) => mockManagePlaylistFolder(...args);
        }
        return vi.fn();
      },
    },
  ),
}));

vi.mock("../core/themeBus", () => ({
  useAccentTheme: () => mockUseAccentTheme(),
}));

vi.mock("./components/imagePipeline", async () => {
  const actual = await vi.importActual<typeof import("./components/imagePipeline")>(
    "./components/imagePipeline",
  );
  return {
    ...actual,
    fetchWithQueueAndCache: (...args: unknown[]) => mockFetchWithQueueAndCache(...args),
  };
});

vi.mock("@tanstack/react-virtual", () => ({
  useVirtualizer: (opts: unknown) => {
    useVirtualizerMock(opts);
    return {
      getVirtualItems: getVirtualItemsMock,
      getTotalSize: getTotalSizeMock,
      scrollToIndex: scrollToIndexMock,
    };
  },
}));

vi.mock("react-icons/fa", () => ({
  FaMusic: () => <svg data-testid="icon-music" />,
  FaCheck: () => <svg data-testid="icon-check" />,
  FaFolder: () => <svg data-testid="icon-folder" />,
  FaFolderOpen: () => <svg data-testid="icon-folder-open" />,
  FaLock: () => <svg data-testid="icon-lock" />,
  FaPlus: () => <svg data-testid="icon-plus" />,
}));

import { assignStableRowKeys, useGrabMoveOrder } from "./hooks/useGrabMoveOrder";
import { DeckifyImage, imgMemoryCache } from "./components/DeckifyImage";
import { VirtualList, type VirtualListHandle } from "./components/VirtualList";
import {
  FolderPickerModal,
  MAX_FOLDER_NAME_LENGTH,
  isReadOnlyNativeFolder,
  movePlaylistToFolder,
  normalizeFolderName,
} from "./components/FolderPickerModal";

function makeTrack(overrides: Partial<TrackItem> = {}): TrackItem {
  return {
    id: "t1",
    name: "Track 1",
    uri: "spotify:track:t1",
    ...overrides,
  };
}

describe("sharedR15Gap50: useGrabMoveOrder", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    document.body.innerHTML = "";
    delete (window as unknown as Record<string, unknown>).FocusNavController;
  });

  it("assigns fallback row keys when uid/uri/id are missing or duplicated", () => {
    const raw: TrackItem[] = [
      makeTrack({ id: "a", uid: "dup", _rowKey: "rk-dup" }),
      makeTrack({ id: "b", uid: "dup", _rowKey: "rk-dup" }),
      makeTrack({ id: "c", uid: "dup" }),
      makeTrack({ id: "only-id", uid: undefined, uri: undefined }),
      makeTrack({ id: undefined, uid: undefined, uri: undefined }),
    ];
    const keyed = assignStableRowKeys(raw, "q");
    expect(new Set(keyed.map((k) => k._rowKey)).size).toBe(5);
    expect(keyed[0]._rowKey).toBe("rk-dup");
    expect(keyed[1]._rowKey).toBe("uid:dup");
    expect(keyed[2]._rowKey).toContain("dup");
    expect(keyed[3]._rowKey).toContain("only-id");
    expect(keyed[4]._rowKey).toMatch(/^q:\d+:item$/);
  });

  it("flushes and cancels scheduled rAF callbacks, uses CSS.escape fallback, and handles FocusNav edge cases", () => {
    const rafQueue: Array<{ id: number; cb: FrameRequestCallback }> = [];
    let nextRafId = 1;
    const cancelRaf = vi.fn((id: number) => {
      const idx = rafQueue.findIndex((r) => r.id === id);
      if (idx >= 0) rafQueue.splice(idx, 1);
    });
    vi.stubGlobal("CSS", undefined);
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
      const id = nextRafId++;
      rafQueue.push({ id, cb });
      return id;
    });
    vi.stubGlobal("cancelAnimationFrame", cancelRaf);

    const trickyKey = 'rk-"a\\b';
    const items = [
      makeTrack({ id: "1", _rowKey: trickyKey }),
      makeTrack({ id: "2", _rowKey: "rk-2" }),
      makeTrack({ id: "3", _rowKey: "rk-3" }),
    ];

    const rowEl = document.createElement("div");
    rowEl.setAttribute("data-row-key", trickyKey);
    rowEl.scrollIntoView = vi.fn();
    rowEl.focus = vi.fn();
    document.body.appendChild(rowEl);

    const setActiveNode = vi.fn();
    let navTreeMode: "element" | "miss" | "no-setter" | "throw" = "element";
    (window as unknown as Record<string, unknown>).FocusNavController = {
      GetActiveNavTree: () => {
        if (navTreeMode === "throw") throw new Error("no tree");
        if (navTreeMode === "no-setter") return { m_rgNodes: [] };
        if (navTreeMode === "miss") return { m_rgNodes: [{ m_element: null }], SetActiveNode: setActiveNode };
        return { m_rgNodes: [{ Element: rowEl }], SetActiveNode: setActiveNode };
      },
    };

    const setItems = vi.fn();
    const { result, unmount } = renderHook(
      ({ list }) => useGrabMoveOrder({ items: list, setItems }),
      { initialProps: { list: items } },
    );

    // Move/commit while inactive are no-ops
    act(() => {
      result.current.moveGrabbed(1);
    });
    expect(setItems).not.toHaveBeenCalled();

    // Enter grab twice schedules and cancels prior focus rAF; Element match triggers SetActiveNode
    act(() => {
      result.current.enterGrabMode(trickyKey);
      result.current.enterGrabMode(trickyKey);
    });
    expect(cancelRaf).toHaveBeenCalled();
    expect(setActiveNode).toHaveBeenCalledTimes(2);

    // Flush queued focus rAF callback with navTree miss
    navTreeMode = "miss";
    act(() => {
      const pending = rafQueue.splice(0);
      for (const entry of pending) entry.cb(0);
    });
    expect(setActiveNode).toHaveBeenCalledTimes(2);

    // Move at top boundary is a no-op; move down twice cancels prior scroll rAF
    navTreeMode = "no-setter";
    act(() => {
      result.current.moveGrabbed(-1);
      expect(setItems).not.toHaveBeenCalled();
      result.current.moveGrabbed(1);
      result.current.moveGrabbed(1);
      // Now at bottom boundary -> no-op
      result.current.moveGrabbed(1);
    });
    expect(setItems).toHaveBeenCalledTimes(2);

    // Flush scroll + focus rAFs with throwing FocusNavController
    navTreeMode = "throw";
    act(() => {
      const pending = rafQueue.splice(0);
      for (const entry of pending) entry.cb(0);
    });

    // Queue both focus and scroll rAFs and unmount to trigger cleanup
    act(() => {
      result.current.moveGrabbed(-1);
    });
    expect(rafQueue.length).toBeGreaterThanOrEqual(2);
    unmount();
    expect(cancelRaf).toHaveBeenCalled();
  });

  it("handles missing rAF/cancelAnimationFrame, missing DOM node, DIR_UP, and busy commit guards", async () => {
    vi.stubGlobal("requestAnimationFrame", undefined);
    vi.stubGlobal("cancelAnimationFrame", undefined);

    const items = [
      makeTrack({ id: "1", _rowKey: "rk-1" }),
      makeTrack({ id: "2", _rowKey: "rk-2" }),
    ];

    let resolveCommit: ((ok: boolean) => void) | undefined;
    const onCommit = vi.fn(() => new Promise<boolean>((resolve) => { resolveCommit = resolve; }));
    const { result, unmount } = renderHook(
      ({ list }) => useGrabMoveOrder({ items: list, onCommit }),
      { initialProps: { list: items } },
    );

    // Commit while inactive
    await act(async () => {
      await result.current.commitGrab();
    });
    expect(onCommit).not.toHaveBeenCalled();

    // Enter grab with no DOM element, commit without moving -> onCommit skipped
    act(() => {
      result.current.enterGrabMode("rk-1");
    });
    await act(async () => {
      await result.current.commitGrab();
    });
    expect(onCommit).not.toHaveBeenCalled();

    // Enter grab, move via DIR_DOWN / DIR_UP / DIR_DOWN, and start async commit
    // in the same act() so useGrabRefs does not reset itemsRef (setItems is omitted here)
    let commitPromise: Promise<void> | undefined;
    act(() => {
      result.current.enterGrabMode("rk-1");
      expect(result.current.handleGamepadDirection({})).toBe(false);
      expect(result.current.handleGamepadDirection({ detail: { button: 10 } })).toBe(true);
      expect(result.current.handleGamepadDirection({ detail: { button: 9 } })).toBe(true);
      expect(result.current.handleGamepadDirection({ detail: { button: 10 } })).toBe(true);
      commitPromise = result.current.commitGrab();
    });
    // While busy: enterGrabMode, moveGrabbed, commitGrab are guarded
    act(() => {
      result.current.enterGrabMode("rk-1");
      result.current.moveGrabbed(-1);
    });
    await act(async () => {
      await result.current.commitGrab();
    });
    expect(onCommit).toHaveBeenCalledTimes(1);

    // Resolve with false when setItems is omitted
    await act(async () => {
      resolveCommit?.(false);
      await commitPromise;
    });

    // cancelGrab without setItems/onCancelToast still clears grabbedKey
    act(() => {
      result.current.enterGrabMode("rk-1");
      expect(result.current.cancelGrab()).toBe(true);
    });
    expect(result.current.grabbedKey).toBeNull();
    unmount();
  });

  it("skips onCommit when onCommit callback is omitted", async () => {
    const items = [makeTrack({ id: "1", _rowKey: "rk-1" }), makeTrack({ id: "2", _rowKey: "rk-2" })];
    const { result } = renderHook(() => useGrabMoveOrder({ items }));
    act(() => {
      result.current.enterGrabMode("rk-1");
      result.current.moveGrabbed(1);
    });
    await act(async () => {
      await result.current.commitGrab();
    });
    expect(result.current.grabbedKey).toBeNull();
  });
});

describe("sharedR15Gap50: DeckifyImage", () => {
  beforeEach(() => {
    imgMemoryCache.clear();
    mockFetchWithQueueAndCache.mockReset();
    mockUseAccentTheme.mockReturnValue({ animationsSuspended: false });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("renders loading skeleton with animations enabled/suspended and borderRadius variants", () => {
    mockFetchWithQueueAndCache.mockReturnValue(new Promise(() => {}));
    const { container, rerender } = render(
      <DeckifyImage src="https://i.scdn.co/image/skel-1" width={40} height={40} />,
    );
    const activeSkel = container.firstChild as HTMLElement;
    expect(activeSkel.className).toBe("deckify-image-skeleton");
    expect(activeSkel.style.animation).toContain("deckifyShimmer");
    expect(activeSkel.style.borderRadius).toBe("4px");

    mockUseAccentTheme.mockReturnValue({ animationsSuspended: true });
    rerender(
      <DeckifyImage
        src="https://i.scdn.co/image/skel-2"
        width={40}
        height={40}
        style={{ borderRadius: 12 }}
      />,
    );
    const suspendedSkel = container.firstChild as HTMLElement;
    expect(suspendedSkel.className).toBe("");
    expect(suspendedSkel.style.animation).toBe("none");
    expect(suspendedSkel.style.backgroundColor).toBe("rgb(30, 30, 30)");
    expect(suspendedSkel.style.borderRadius).toBe("12px");
  });

  it("serves cached URL inside useEffect on src switch and ignores stale resolve/reject after abort", async () => {
    const cachedUrl = "https://i.scdn.co/image/cached-1";
    imgMemoryCache.set(cachedUrl, "data:image/jpeg;base64,CACHED");

    let resolveFirst: ((val: string | null) => void) | undefined;
    let rejectSecond: ((err: Error) => void) | undefined;
    let capturedSignal: AbortSignal | undefined;

    mockFetchWithQueueAndCache
      .mockImplementationOnce((_src: string, opts?: { signal?: AbortSignal }) => {
        capturedSignal = opts?.signal;
        return new Promise<string | null>((res) => { resolveFirst = res; });
      })
      .mockImplementationOnce(
        () => new Promise<string | null>((_res, rej) => { rejectSecond = rej; }),
      );

    const { container, rerender, unmount } = render(
      <DeckifyImage src="https://i.scdn.co/image/slow-1" width={10} height={10} />,
    );
    // Switch to cached URL -> aborts first fetch, hits cached branch in effect
    rerender(<DeckifyImage src={cachedUrl} width={10} height={10} />);
    expect(capturedSignal?.aborted).toBe(true);
    expect(container.querySelector("img")?.getAttribute("src")).toBe("data:image/jpeg;base64,CACHED");

    // Stale resolution from first fetch must not overwrite cached image
    await act(async () => {
      resolveFirst?.("data:image/png;base64,STALE");
    });
    expect(container.querySelector("img")?.getAttribute("src")).toBe("data:image/jpeg;base64,CACHED");

    // Switch to slow-2 without AbortController, then unmount before rejection
    vi.stubGlobal("AbortController", undefined);
    rerender(<DeckifyImage src="https://i.scdn.co/image/slow-2" width="100%" height={20} />);
    unmount();
    await act(async () => {
      rejectSecond?.(new Error("aborted"));
    });
  });

  it("renders default icon fallback with numeric/string widths and custom borderRadius", () => {
    const { container, rerender } = render(
      <DeckifyImage src={null} width={10} height={10} style={{ borderRadius: 8 }} />,
    );
    expect(screen.getByTestId("icon-music")).toBeTruthy();
    expect((container.firstChild as HTMLElement).style.borderRadius).toBe("8px");

    rerender(<DeckifyImage src={null} width="100%" height={20} />);
    expect(screen.getByTestId("icon-music")).toBeTruthy();
    expect((container.firstChild as HTMLElement).style.borderRadius).toBe("4px");
  });
});

describe("sharedR15Gap50: VirtualList", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getTotalSizeMock.mockReturnValue(2800);
    getVirtualItemsMock.mockReturnValue([
      { index: -1, start: -56, size: 56, key: "neg" },
      { index: 1, start: 56, size: 56, key: "k1" },
      { index: 2, start: 112, size: 56, key: "k2" },
      { index: 99, start: 5544, size: 56, key: "oob" },
    ]);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("returns null when items is empty without emptyState", () => {
    const { container } = render(<VirtualList items={[]} renderItem={() => <div />} />);
    expect(container.firstChild).toBeNull();
  });

  it("skips out-of-bounds virtual items, pins boundary focusedIndex without getItemKey, and ignores focus without handler", () => {
    const items = Array.from({ length: 10 }, (_, i) => ({ id: `i-${i}` }));
    const { container, rerender } = render(
      <VirtualList
        items={items}
        focusedIndex={0}
        renderItem={(item) => <div>{item.id}</div>}
      />,
    );

    const rendered = () =>
      Array.from(container.querySelectorAll("[data-virtual-index]")).map((el) =>
        Number(el.getAttribute("data-virtual-index")),
      );
    // Out-of-bounds -1 and 99 skipped; focusedIndex 0 pins 0 (not -1; 1 is already rendered)
    expect(rendered()).toEqual([1, 2, 0]);
    fireEvent.focus(container.querySelector('[data-virtual-index="1"]')!);

    // Last item focusedIndex pins 8 and 9 (not 10)
    rerender(
      <VirtualList
        items={items}
        focusedIndex={9}
        renderItem={(item) => <div>{item.id}</div>}
      />,
    );
    expect(rendered()).toEqual([1, 2, 8, 9]);

    // focusedIndex already in renderedSet does not add duplicates
    rerender(
      <VirtualList
        items={items}
        focusedIndex={1}
        renderItem={(item) => <div>{item.id}</div>}
      />,
    );
    expect(rendered()).toEqual([1, 2]);
  });

  it("handles scrollToIndex guards, focus: false, inner focusable child, wrapper fallback, and no rAF", () => {
    vi.stubGlobal("requestAnimationFrame", undefined);
    const items = [{ id: "a" }, { id: "b" }, { id: "c" }];
    const ref = createRef<VirtualListHandle>();

    render(
      <VirtualList
        ref={ref}
        items={items}
        renderItem={(item, idx) =>
          idx === 1 ? <button type="button">{item.id}</button> : <span>{item.id}</span>
        }
      />,
    );

    // Out-of-bounds calls do nothing
    ref.current!.scrollToIndex(-1);
    ref.current!.scrollToIndex(3);
    expect(scrollToIndexMock).not.toHaveBeenCalled();

    // focus: false calls scrollToIndex with default align "center"
    ref.current!.scrollToIndex(1, { focus: false });
    expect(scrollToIndexMock).toHaveBeenCalledWith(1, { align: "center", behavior: "auto" });

    // Sync focus targets inner button when present
    const btn = screen.getByRole("button", { name: "b" });
    const btnFocusSpy = vi.spyOn(btn, "focus");
    ref.current!.scrollToIndex(1);
    expect(btnFocusSpy).toHaveBeenCalledTimes(1);

    // Sync focus falls back to wrapper when no inner focusable exists
    const wrapper2 = document.querySelector('[data-virtual-index="2"]') as HTMLElement;
    const wrapperFocusSpy = vi.spyOn(wrapper2, "focus");
    ref.current!.scrollToIndex(2);
    expect(wrapperFocusSpy).toHaveBeenCalledTimes(1);

    // Index not present in DOM does not throw
    ref.current!.scrollToIndex(0);
    expect(scrollToIndexMock).toHaveBeenCalledTimes(4);
  });
});

describe("sharedR15Gap50: FolderPickerModal", () => {
  beforeEach(() => {
    mockManagePlaylistFolder.mockReset();
    mockManagePlaylistFolder.mockResolvedValue({ ok: true });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("handles nullish inputs in helpers and error/native/no-op paths in movePlaylistToFolder", async () => {
    expect(isReadOnlyNativeFolder(null)).toBe(false);
    expect(isReadOnlyNativeFolder(undefined)).toBe(false);
    expect(normalizeFolderName(null)).toBeNull();
    expect(normalizeFolderName(undefined)).toBeNull();

    expect((await movePlaylistToFolder({ playlistId: "   " })).ok).toBe(false);
    expect(mockManagePlaylistFolder).not.toHaveBeenCalled();

    // Default folders param, no currentFolderId, no targetFolderId -> ok no-op
    expect((await movePlaylistToFolder({ playlistId: "pl-1" })).ok).toBe(true);
    expect(mockManagePlaylistFolder).not.toHaveBeenCalled();

    // Same folder -> ok no-op
    expect(
      (await movePlaylistToFolder({
        playlistId: "pl-1",
        currentFolderId: "c1",
        targetFolderId: "c1",
        folders: [{ id: "c1", name: "C1" }],
      })).ok,
    ).toBe(true);
    expect(mockManagePlaylistFolder).not.toHaveBeenCalled();

    // remove_playlist returns null -> fallback error message
    mockManagePlaylistFolder.mockResolvedValueOnce(null);
    const nullRes = await movePlaylistToFolder({
      playlistId: "pl-1",
      currentFolderId: "c1",
      targetFolderId: "c2",
      folders: [{ id: "c1", name: "C1" }, { id: "c2", name: "C2" }],
    });
    expect(nullRes).toEqual({ ok: false, error: "Failed to remove playlist from folder" });

    // remove_playlist returns explicit error
    mockManagePlaylistFolder.mockResolvedValueOnce({ ok: false, error: "denied" });
    const errRes = await movePlaylistToFolder({
      playlistId: "pl-1",
      currentFolderId: "c1",
      targetFolderId: "c2",
      folders: [{ id: "c1", name: "C1" }, { id: "c2", name: "C2" }],
    });
    expect(errRes).toEqual({ ok: false, error: "denied" });

    // Moving out of a native read-only folder skips remove_playlist
    mockManagePlaylistFolder.mockClear();
    mockManagePlaylistFolder.mockResolvedValueOnce({ ok: true });
    const fromNative = await movePlaylistToFolder({
      playlistId: "pl-1",
      currentFolderId: "n1",
      targetFolderId: "c2",
      folders: [{ id: "n1", name: "N1", source: "spotify" }, { id: "c2", name: "C2" }],
    });
    expect(fromNative.ok).toBe(true);
    expect(mockManagePlaylistFolder).toHaveBeenCalledTimes(1);
    expect(mockManagePlaylistFolder).toHaveBeenCalledWith("add_playlist", "c2", "", "pl-1");
  });

  it("shows root checkmark when unset, clears name error on input change, clamps length, and closes", () => {
    vi.useFakeTimers();
    const onClose = vi.fn();
    const onCreateAndMove = vi.fn();
    render(
      <FolderPickerModal
        playlistId="pl-1"
        playlistName="Mix"
        folders={[{ id: "c1", name: "Custom" }]}
        currentFolderId={null}
        onClose={onClose}
        onSelectMove={vi.fn()}
        onCreateAndMove={onCreateAndMove}
      />,
    );

    // Root row shows checkmark when currentFolderId is null
    const rootRow = screen.getByTestId("folder-picker-root");
    expect(rootRow.querySelector('[data-testid="icon-check"]')).toBeTruthy();

    fireEvent.click(screen.getByTestId("folder-picker-new-toggle"));
    fireEvent.click(screen.getByTestId("folder-picker-create-submit"));
    expect(onCreateAndMove).not.toHaveBeenCalled();

    // Typing clears nameError and clamps to MAX_FOLDER_NAME_LENGTH
    const input = screen.getByRole("textbox") as HTMLInputElement;
    fireEvent.change(input, { target: { value: "x".repeat(MAX_FOLDER_NAME_LENGTH + 10) } });
    expect(input.value).toHaveLength(MAX_FOLDER_NAME_LENGTH);

    vi.advanceTimersByTime(100);
    fireEvent.click(screen.getByTestId("folder-picker-create-submit"));
    expect(onCreateAndMove).toHaveBeenCalledWith("x".repeat(MAX_FOLDER_NAME_LENGTH));

    // Close button calls onClose
    fireEvent.click(screen.getByText(/\(B\)/));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
