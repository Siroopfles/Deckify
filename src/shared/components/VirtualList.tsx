import {
  ComponentProps,
  ForwardedRef,
  ReactNode,
  Ref,
  forwardRef,
  useImperativeHandle,
  useMemo,
  useRef,
} from "react";
import { Focusable } from "@decky/ui";
import { useVirtualizer } from "@tanstack/react-virtual";

export interface VirtualListHandle {
  scrollToIndex: (
    index: number,
    opts?: { align?: "auto" | "center" | "start" | "end"; focus?: boolean },
  ) => void;
}

export interface VirtualListProps<T> {
  items: readonly T[];
  estimateSize?: number;
  overscan?: number;
  height?: number | string;
  getItemKey?: (item: T, index: number) => string | number;
  focusedIndex?: number;
  onFocusedIndexChange?: (index: number) => void;
  renderItem: (item: T, index: number, isFocusedPinned: boolean) => ReactNode;
  emptyState?: ReactNode;
  onGamepadDirection?: ComponentProps<typeof Focusable>["onGamepadDirection"];
}

interface RenderVirtualEntry {
  index: number;
  start: number;
  key: string | number;
  isFocusedPinned: boolean;
}

function focusElementAtIndex(container: HTMLDivElement | null, index: number): void {
  /* v8 ignore start -- defensive guard for unmounted container ref */
  if (!container) return;
  /* v8 ignore stop -- end defensive guard for unmounted container ref */
  const wrapper = container.querySelector(
    `[data-virtual-index="${index}"]`,
  ) as HTMLElement | null;
  if (!wrapper) return;
  const focusable =
    (wrapper.querySelector(
      "[data-deckify-list-item], [tabindex], button, [role='button']",
    ) as HTMLElement | null) ?? wrapper;
  focusable.focus?.();
}

function computeVirtualEntries<T>(params: {
  virtualItems: Array<{ index: number; start: number; key: string | number | bigint }>;
  focusedIndex: number | undefined;
  items: readonly T[];
  estimateSize: number;
  getItemKey?: (item: T, index: number) => string | number;
}): RenderVirtualEntry[] {
  const { virtualItems, focusedIndex, items, estimateSize, getItemKey } = params;
  const renderedSet = new Set<number>();
  const list: RenderVirtualEntry[] = [];

  for (const vItem of virtualItems) {
    if (vItem.index < 0 || vItem.index >= items.length) continue;
    renderedSet.add(vItem.index);
    list.push({
      index: vItem.index,
      start: vItem.start,
      key: vItem.key as string | number,
      isFocusedPinned: false,
    });
  }

  if (
    focusedIndex !== undefined &&
    focusedIndex >= 0 &&
    focusedIndex < items.length &&
    !renderedSet.has(focusedIndex)
  ) {
    for (const idx of [focusedIndex - 1, focusedIndex, focusedIndex + 1]) {
      if (idx >= 0 && idx < items.length && !renderedSet.has(idx)) {
        renderedSet.add(idx);
        list.push({
          index: idx,
          start: idx * estimateSize,
          key: getItemKey ? getItemKey(items[idx], idx) : idx,
          isFocusedPinned: true,
        });
      }
    }
  }
  return list;
}

function renderVirtualRow<T>(
  entry: RenderVirtualEntry,
  items: readonly T[],
  renderItem: (item: T, index: number, isFocusedPinned: boolean) => ReactNode,
  onFocusedIndexChange?: (index: number) => void,
): ReactNode {
  return (
    <div
      key={entry.key}
      data-virtual-index={entry.index}
      data-focused-pinned={entry.isFocusedPinned ? "true" : undefined}
      onFocus={() => onFocusedIndexChange?.(entry.index)}
      style={{
        position: "absolute",
        top: 0,
        left: 0,
        width: "100%",
        transform: `translateY(${entry.start}px)`,
      }}
    >
      {renderItem(items[entry.index], entry.index, entry.isFocusedPinned)}
    </div>
  );
}

function VirtualListInner<T>(
  {
    items,
    estimateSize = 56,
    overscan = 6,
    height = "100%",
    getItemKey,
    focusedIndex,
    onFocusedIndexChange,
    renderItem,
    emptyState,
    onGamepadDirection,
  }: VirtualListProps<T>,
  ref: ForwardedRef<VirtualListHandle>,
) {
  const scrollRef = useRef<HTMLDivElement | null>(null);

  const virtualizer = useVirtualizer({
    count: items.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => estimateSize,
    overscan,
    useFlushSync: false,
    getItemKey: getItemKey ? (i) => getItemKey(items[i], i) : undefined,
  });

  useImperativeHandle(
    ref,
    () => ({
      scrollToIndex: (index, opts) => {
        if (index < 0 || index >= items.length) return;
        virtualizer.scrollToIndex(index, { align: opts?.align ?? "center", behavior: "auto" });
        if (opts?.focus !== false) {
          if (typeof requestAnimationFrame === "function") {
            requestAnimationFrame(() => focusElementAtIndex(scrollRef.current, index));
          } else {
            focusElementAtIndex(scrollRef.current, index);
          }
        }
      },
    }),
    [items.length, virtualizer],
  );

  const virtualItems = virtualizer.getVirtualItems();
  const entries = useMemo<RenderVirtualEntry[]>(
    () => computeVirtualEntries({ virtualItems, focusedIndex, items, estimateSize, getItemKey }),
    [virtualItems, focusedIndex, items, estimateSize, getItemKey],
  );

  if (items.length === 0) {
    return emptyState ? <>{emptyState}</> : null;
  }

  return (
    <div
      ref={scrollRef}
      data-testid="virtual-list-scroll"
      style={{ height, overflowY: "auto", position: "relative", width: "100%" }}
    >
      <Focusable
        flow-children="column"
        onGamepadDirection={onGamepadDirection}
        style={{ height: virtualizer.getTotalSize(), width: "100%", position: "relative" }}
      >
        {entries.map((entry) => renderVirtualRow(entry, items, renderItem, onFocusedIndexChange))}
      </Focusable>
    </div>
  );
}

export const VirtualList = forwardRef(VirtualListInner) as <T>(
  props: VirtualListProps<T> & { ref?: Ref<VirtualListHandle> },
) => ReturnType<typeof VirtualListInner>;
