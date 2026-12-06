import { useEffect, useRef } from "react";
import type { VirtualListHandle } from "../components/VirtualList";
import { useTriggerNavigation } from "../../hooks/useTriggerNavigation";
import { computeListJump } from "../../utils/listNavigation";

export interface UseVirtualListJumpOptions {
  labels: readonly string[];
  enabled: boolean;
  suppressed?: boolean;
  sortedAz?: boolean;
  pageSize?: number;
  initialFocusedIndex?: number;
  onFocusedIndexChange?: (idx: number) => void;
  onLoadMore?: () => void;
}

export function useVirtualListJump({
  labels,
  enabled,
  suppressed = false,
  sortedAz = false,
  pageSize = 8,
  initialFocusedIndex = 0,
  onFocusedIndexChange,
  onLoadMore,
}: UseVirtualListJumpOptions) {
  const virtualListRef = useRef<VirtualListHandle | null>(null);
  const focusedIndexRef = useRef<number>(initialFocusedIndex);

  useEffect(() => {
    if (initialFocusedIndex !== undefined && initialFocusedIndex >= 0) {
      focusedIndexRef.current = initialFocusedIndex;
    }
  }, [initialFocusedIndex]);

  const handleFocusedIndexChange = (idx: number) => {
    focusedIndexRef.current = idx;
    onFocusedIndexChange?.(idx);
  };

  useTriggerNavigation({
    enabled: enabled && labels.length > 0,
    suppressed,
    onTrigger: (side) => {
      const direction = side === "L2" ? -1 : 1;
      const jump = computeListJump([...labels], focusedIndexRef.current, direction, pageSize, sortedAz);
      if (!jump) return;
      handleFocusedIndexChange(jump.targetIndex);
      virtualListRef.current?.scrollToIndex(jump.targetIndex, {
        align: "center",
        focus: true,
      });
      if (jump.shouldLoadMore) {
        onLoadMore?.();
      }
    },
    onAction: () => {},
  });

  return {
    virtualListRef,
    focusedIndex: focusedIndexRef.current,
    handleFocusedIndexChange,
  };
}
