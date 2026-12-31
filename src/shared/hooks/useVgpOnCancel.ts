import { useEffect, useRef, type MutableRefObject, type RefObject } from "react";

interface VgpCancelEntry {
  id: symbol;
  el: HTMLElement;
  seq: number;
  onCancelRef: MutableRefObject<() => void>;
}

const activeCancelStack: VgpCancelEntry[] = [];
let nextSeq = 0;

function getTopEntry(): VgpCancelEntry | undefined {
  let top: VgpCancelEntry | undefined;
  for (const candidate of activeCancelStack) {
    if (!top) {
      top = candidate;
      continue;
    }
    const candidateInsideTop =
      top.el !== candidate.el &&
      typeof top.el.contains === "function" &&
      top.el.contains(candidate.el);
    const topInsideCandidate =
      top.el !== candidate.el &&
      typeof candidate.el.contains === "function" &&
      candidate.el.contains(top.el);

    if (candidateInsideTop) {
      top = candidate;
    } else if (!topInsideCandidate && candidate.seq > top.seq) {
      top = candidate;
    }
  }
  return top;
}

/**
 * Imperatively attaches a `vgp_oncancel` DOM listener using a shared LIFO stack.
 *
 * Only the topmost active registration handles the event, calling
 * `preventDefault()`, `stopPropagation()`, and `stopImmediatePropagation()`
 * so pressing B/Circle dismisses only the top overlay.
 *
 * DOM containment takes precedence over mount order so nested overlays
 * committed in the same React render pass (where child effects run before
 * parent effects) still resolve inner-before-outer. For non-nested overlays
 * (e.g. sibling portals), last-mounted/enabled wins.
 *
 * Storing `onCancel` in a ref ensures inline callbacks never tear down or
 * reorder the stack on re-render.
 */
export function useVgpOnCancel(
  ref: RefObject<HTMLElement | null>,
  onCancel: () => void,
  enabled = true,
): void {
  const onCancelRef = useRef(onCancel);
  onCancelRef.current = onCancel;

  useEffect(() => {
    if (!enabled) return;
    const el = ref.current;
    if (!el || typeof el.addEventListener !== "function") return;

    const entry: VgpCancelEntry = {
      id: Symbol("vgp_oncancel"),
      el,
      seq: ++nextSeq,
      onCancelRef,
    };
    activeCancelStack.push(entry);

    const handleCancel = (event: Event): void => {
      if (getTopEntry()?.id !== entry.id) return;
      event.preventDefault?.();
      event.stopPropagation?.();
      (event as Event & { stopImmediatePropagation?: () => void }).stopImmediatePropagation?.();
      entry.onCancelRef.current();
    };

    el.addEventListener("vgp_oncancel", handleCancel, false);
    return () => {
      el.removeEventListener?.("vgp_oncancel", handleCancel, false);
      const idx = activeCancelStack.findIndex((item) => item.id === entry.id);
      if (idx !== -1) {
        activeCancelStack.splice(idx, 1);
      }
    };
  }, [ref, enabled]);
}
