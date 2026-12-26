import { Dispatch, SetStateAction, useCallback, useEffect, useRef, useState } from "react";
import { GamepadButton } from "@decky/ui";
import { TrackItem } from "../../contracts/types";

let rowKeySeq = 0;

/**
 * Assigns stable `_rowKey` identifiers to tracks so duplicate URIs or colliding
 * `uid` values remain uniquely identifiable across controller Grab/Move swaps.
 */
export function assignStableRowKeys(items: TrackItem[], prefix: "q" | "pl"): TrackItem[] {
  const seen = new Set<string>();
  return items.map((item) => {
    if (item._rowKey && !seen.has(item._rowKey)) {
      seen.add(item._rowKey);
      return item;
    }
    if (item.uid) {
      const candidate = `uid:${item.uid}`;
      if (!seen.has(candidate)) {
        seen.add(candidate);
        return { ...item, _rowKey: candidate };
      }
    }
    rowKeySeq += 1;
    const generated = `${prefix}:${rowKeySeq}:${item.uid || item.uri || item.id || "item"}`;
    seen.add(generated);
    return { ...item, _rowKey: generated };
  });
}

function queryRowElement(rowKey: string): HTMLElement | null {
  /* v8 ignore start -- SSR guard when document is unavailable */
  if (typeof document === "undefined") return null;
  /* v8 ignore stop -- end SSR guard when document is unavailable */
  const escaped = typeof CSS !== "undefined" && typeof CSS.escape === "function"
    ? CSS.escape(rowKey)
    : rowKey.replace(/[\\"]/g, (ch) => "\\" + ch);
  return document.querySelector(`[data-row-key="${escaped}"]`) as HTMLElement | null;
}

interface FocusNavNodeLike {
  m_element?: unknown;
  Element?: unknown;
}

interface FocusNavTreeLike {
  SetActiveNode?: (node: FocusNavNodeLike) => void;
  m_rgNodes?: FocusNavNodeLike[];
}

interface FocusNavWindowLike {
  FocusNavController?: {
    GetActiveNavTree?: () => FocusNavTreeLike | null | undefined;
  };
}

function applyRowFocus(rowKey: string): void {
  const el = queryRowElement(rowKey);
  if (!el) return;
  el.scrollIntoView?.({ block: "nearest" });
  el.focus?.();
  if (typeof window !== "undefined") {
    try {
      const navTree = (window as unknown as FocusNavWindowLike)?.FocusNavController?.GetActiveNavTree?.();
      if (navTree?.SetActiveNode) {
        const node = navTree?.m_rgNodes?.find?.((n) => n?.m_element === el || n?.Element === el);
        if (node) navTree.SetActiveNode(node);
      }
    } catch {
      // Ignore FocusNavController errors outside SteamOS GamepadUI
    }
  }
}

function scheduleRowFocus(
  rowKey: string,
  rafRef: React.MutableRefObject<number | null>,
): void {
  applyRowFocus(rowKey);
  if (typeof requestAnimationFrame === "undefined") return;
  if (rafRef.current !== null && typeof cancelAnimationFrame === "function") {
    cancelAnimationFrame(rafRef.current);
  }
  rafRef.current = requestAnimationFrame(() => {
    rafRef.current = null;
    applyRowFocus(rowKey);
  });
}

function scheduleRowScroll(
  rowKey: string,
  rafRef: React.MutableRefObject<number | null>,
): void {
  if (typeof requestAnimationFrame === "undefined") return;
  if (rafRef.current !== null && typeof cancelAnimationFrame === "function") {
    cancelAnimationFrame(rafRef.current);
  }
  rafRef.current = requestAnimationFrame(() => {
    rafRef.current = null;
    queryRowElement(rowKey)?.scrollIntoView?.({ block: "nearest" });
  });
}

export interface DirectionEventLike {
  detail?: { button?: number };
  preventDefault?: () => void;
  stopPropagation?: () => void;
}

export interface UseGrabMoveOrderOptions {
  items: TrackItem[];
  setItems?: Dispatch<SetStateAction<TrackItem[]>>;
  onCommit?: (
    fromIndex: number,
    toIndex: number,
    nextItems: TrackItem[],
    preGrabSnapshot: TrackItem[],
  ) => Promise<boolean> | boolean | void;
  onCancelToast?: () => void;
}

export interface UseGrabMoveOrderResult {
  grabbedKey: string | null;
  enterGrabMode: (rowKey: string) => void;
  moveGrabbed: (delta: -1 | 1) => void;
  commitGrab: () => Promise<void>;
  cancelGrab: () => boolean;
  handleGamepadDirection: (e: DirectionEventLike) => boolean;
}

function swapItems(items: TrackItem[], fromIdx: number, toIdx: number): TrackItem[] {
  const next = [...items];
  const [moved] = next.splice(fromIdx, 1);
  next.splice(toIdx, 0, moved);
  return next;
}

function isUpOrDown(btn: number | undefined): btn is number {
  return btn === GamepadButton.DIR_UP || btn === GamepadButton.DIR_DOWN;
}

function useGrabCleanupEffect(
  items: TrackItem[],
  grabbedKeyRef: React.MutableRefObject<string | null>,
  startGrabIndexRef: React.MutableRefObject<number>,
  setGrabbedKey: Dispatch<SetStateAction<string | null>>,
): void {
  useEffect(() => {
    if (grabbedKeyRef.current && !items.some((item) => item._rowKey === grabbedKeyRef.current)) {
      grabbedKeyRef.current = null;
      startGrabIndexRef.current = -1;
      setGrabbedKey(null);
    }
  }, [items, grabbedKeyRef, startGrabIndexRef, setGrabbedKey]);
}

function usePendingRafCleanup(
  pendingFocusRafRef: React.MutableRefObject<number | null>,
  pendingScrollRafRef: React.MutableRefObject<number | null>,
): void {
  useEffect(() => {
    return () => {
      if (typeof cancelAnimationFrame !== "function") return;
      if (pendingFocusRafRef.current !== null) {
        cancelAnimationFrame(pendingFocusRafRef.current);
        pendingFocusRafRef.current = null;
      }
      if (pendingScrollRafRef.current !== null) {
        cancelAnimationFrame(pendingScrollRafRef.current);
        pendingScrollRafRef.current = null;
      }
    };
  }, [pendingFocusRafRef, pendingScrollRafRef]);
}

function useGrabRefs(
  items: TrackItem[],
  grabbedKey: string | null,
  callbacks: Pick<UseGrabMoveOrderOptions, "setItems" | "onCommit" | "onCancelToast">,
) {
  const itemsRef = useRef(items);
  itemsRef.current = items;
  const grabbedKeyRef = useRef<string | null>(grabbedKey);
  grabbedKeyRef.current = grabbedKey;
  const preGrabSnapshotRef = useRef<TrackItem[]>([]);
  const startGrabIndexRef = useRef<number>(-1);
  const busyRef = useRef<boolean>(false);
  const callbacksRef = useRef(callbacks);
  callbacksRef.current = callbacks;
  const pendingFocusRafRef = useRef<number | null>(null);
  const pendingScrollRafRef = useRef<number | null>(null);
  return { itemsRef, grabbedKeyRef, preGrabSnapshotRef, startGrabIndexRef, busyRef, callbacksRef, pendingFocusRafRef, pendingScrollRafRef };
}

export function useGrabMoveOrder({
  items,
  setItems,
  onCommit,
  onCancelToast,
}: UseGrabMoveOrderOptions): UseGrabMoveOrderResult {
  const [grabbedKey, setGrabbedKey] = useState<string | null>(null);
  const { itemsRef, grabbedKeyRef, preGrabSnapshotRef, startGrabIndexRef, busyRef, callbacksRef, pendingFocusRafRef, pendingScrollRafRef } =
    useGrabRefs(items, grabbedKey, { setItems, onCommit, onCancelToast });

  usePendingRafCleanup(pendingFocusRafRef, pendingScrollRafRef);
  useGrabCleanupEffect(items, grabbedKeyRef, startGrabIndexRef, setGrabbedKey);

  const enterGrabMode = useCallback((rowKey: string) => {
    if (busyRef.current || !rowKey) return;
    const current = itemsRef.current;
    const idx = current.findIndex((item) => item._rowKey === rowKey);
    if (idx < 0) return;

    preGrabSnapshotRef.current = [...current];
    startGrabIndexRef.current = idx;
    grabbedKeyRef.current = rowKey;
    setGrabbedKey(rowKey);
    scheduleRowFocus(rowKey, pendingFocusRafRef);
  }, [busyRef, grabbedKeyRef, itemsRef, pendingFocusRafRef, preGrabSnapshotRef, startGrabIndexRef]);

  const moveGrabbed = useCallback((delta: -1 | 1) => {
    const key = grabbedKeyRef.current;
    if (!key || busyRef.current) return;
    const current = itemsRef.current;
    const curIdx = current.findIndex((item) => item._rowKey === key);
    /* v8 ignore start -- defensive guard when grabbed item is no longer in list */
    if (curIdx < 0) return;
    /* v8 ignore stop -- end defensive guard when grabbed item is no longer in list */
    const nextIdx = Math.max(0, Math.min(current.length - 1, curIdx + delta));
    if (nextIdx === curIdx) return;

    const next = swapItems(current, curIdx, nextIdx);
    itemsRef.current = next;
    callbacksRef.current.setItems?.(next);
    scheduleRowScroll(key, pendingScrollRafRef);
    scheduleRowFocus(key, pendingFocusRafRef);
  }, [busyRef, callbacksRef, grabbedKeyRef, itemsRef, pendingFocusRafRef, pendingScrollRafRef]);

  const commitGrab = useCallback(async () => {
    const key = grabbedKeyRef.current;
    if (!key || busyRef.current) return;
    const startIdx = startGrabIndexRef.current;
    const current = itemsRef.current;
    const endIdx = current.findIndex((item) => item._rowKey === key);
    grabbedKeyRef.current = null;
    startGrabIndexRef.current = -1;
    setGrabbedKey(null);
    const { onCommit: commitFn, setItems: setItemsFn } = callbacksRef.current;
    if (startIdx < 0 || endIdx < 0 || startIdx === endIdx || !commitFn) return;
    busyRef.current = true;
    const snapshot = preGrabSnapshotRef.current;
    try {
      if ((await commitFn(startIdx, endIdx, current, snapshot)) === false) {
        itemsRef.current = snapshot;
        setItemsFn?.(snapshot);
      }
    } catch {
      itemsRef.current = snapshot;
      setItemsFn?.(snapshot);
    } finally {
      busyRef.current = false;
    }
  }, [busyRef, callbacksRef, grabbedKeyRef, itemsRef, preGrabSnapshotRef, startGrabIndexRef]);

  const cancelGrab = useCallback((): boolean => {
    if (!grabbedKeyRef.current) return false;
    callbacksRef.current.setItems?.(preGrabSnapshotRef.current);
    grabbedKeyRef.current = null;
    startGrabIndexRef.current = -1;
    setGrabbedKey(null);
    callbacksRef.current.onCancelToast?.();
    return true;
  }, [callbacksRef, grabbedKeyRef, preGrabSnapshotRef, startGrabIndexRef]);

  const handleGamepadDirection = useCallback((e: DirectionEventLike): boolean => {
    if (!grabbedKeyRef.current || !isUpOrDown(e?.detail?.button)) return false;
    e.preventDefault?.();
    e.stopPropagation?.();
    moveGrabbed(e.detail?.button === GamepadButton.DIR_UP ? -1 : 1);
    return true;
  }, [grabbedKeyRef, moveGrabbed]);

  return { grabbedKey, enterGrabMode, moveGrabbed, commitGrab, cancelGrab, handleGamepadDirection };
}
