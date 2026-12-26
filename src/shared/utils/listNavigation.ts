export interface ListJumpResult {
  targetIndex: number;
  badge: string;
  shouldLoadMore: boolean;
}

function getAnchor(label: string): string {
  /* v8 ignore start -- defensive fallback for empty or undefined label */
  const ch = (label || "").trim().charAt(0).toUpperCase();
  /* v8 ignore stop -- end defensive fallback for empty or undefined label */
  if (ch && /^[A-Z0-9]$/.test(ch)) {
    return ch;
  }
  return "#";
}

function computeSortedAzTargetIndex(
  labels: string[],
  safeIndex: number,
  direction: -1 | 1,
): number {
  const length = labels.length;
  const currentAnchor = getAnchor(labels[safeIndex]);
  if (direction === 1) {
    for (let i = safeIndex + 1; i < length; i++) {
      if (getAnchor(labels[i]) !== currentAnchor) return i;
    }
    return length - 1;
  }
  let prevGroupEnd = -1;
  for (let i = safeIndex - 1; i >= 0; i--) {
    if (getAnchor(labels[i]) !== currentAnchor) {
      prevGroupEnd = i;
      break;
    }
  }
  if (prevGroupEnd === -1) return 0;
  const prevAnchor = getAnchor(labels[prevGroupEnd]);
  let groupStart = prevGroupEnd;
  while (groupStart > 0 && getAnchor(labels[groupStart - 1]) === prevAnchor) {
    groupStart--;
  }
  return groupStart;
}

/**
 * Computes the next list row index, floating pill badge, and pagination trigger
 * for L2 (-1) / R2 (+1) fast-paging across Deckify list views.
 */
export function computeListJump(
  ...args: [labels: string[], currentIndex: number, direction: -1 | 1, pageSize: number, sortedAz: boolean]
): ListJumpResult | null {
  const [labels, currentIndex, direction, pageSize, sortedAz] = args;
  const length = labels.length;
  if (length === 0) return null;

  const safeIndex = Math.min(length - 1, Math.max(0, currentIndex < 0 ? 0 : currentIndex));
  const shouldLoadMore = direction === 1 && safeIndex === length - 1;

  if (length === 1) {
    return {
      targetIndex: 0,
      badge: sortedAz ? getAnchor(labels[0]) : "1 / 1",
      shouldLoadMore,
    };
  }

  if (sortedAz) {
    const targetIndex = computeSortedAzTargetIndex(labels, safeIndex, direction);
    return {
      targetIndex,
      badge: getAnchor(labels[targetIndex]),
      shouldLoadMore,
    };
  }

  const effectivePageSize = Math.max(1, pageSize);
  const targetIndex =
    length <= effectivePageSize
      ? direction === 1 ? length - 1 : 0
      : Math.min(length - 1, Math.max(0, safeIndex + direction * effectivePageSize));

  return {
    targetIndex,
    badge: `${targetIndex + 1} / ${length}`,
    shouldLoadMore,
  };
}
