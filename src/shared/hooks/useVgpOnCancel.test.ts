import { act, render } from "@testing-library/react";
import { createElement, useRef, type ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import { useVgpOnCancel } from "./useVgpOnCancel";

function CancelHost({
  onCancel,
  enabled = true,
  testId = "host",
  children,
}: {
  onCancel: () => void;
  enabled?: boolean;
  testId?: string;
  children?: ReactNode;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  useVgpOnCancel(ref, onCancel, enabled);
  return createElement("div", { ref, "data-testid": testId }, children);
}

describe("useVgpOnCancel", () => {
  it("invokes onCancel and calls preventDefault/stopPropagation on vgp_oncancel", () => {
    const onCancel = vi.fn();
    const { getByTestId } = render(createElement(CancelHost, { onCancel }));
    const el = getByTestId("host");
    const event = new Event("vgp_oncancel", { bubbles: true, cancelable: true });
    const stopSpy = vi.spyOn(event, "stopPropagation");
    const preventSpy = vi.spyOn(event, "preventDefault");
    const stopImmediateSpy = vi.spyOn(event, "stopImmediatePropagation");

    act(() => {
      el.dispatchEvent(event);
    });

    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(preventSpy).toHaveBeenCalledTimes(1);
    expect(stopSpy).toHaveBeenCalledTimes(1);
    expect(stopImmediateSpy).toHaveBeenCalledTimes(1);
    expect(event.defaultPrevented).toBe(true);
  });

  it("uses LIFO stack order for 2 and 3 nested overlays and closes only the topmost", () => {
    const outer = vi.fn();
    const middle = vi.fn();
    const inner = vi.fn();

    const { getByTestId, rerender } = render(
      createElement(
        CancelHost,
        { onCancel: outer, testId: "outer" },
        createElement(
          CancelHost,
          { onCancel: middle, testId: "middle" },
          createElement(CancelHost, { onCancel: inner, testId: "inner" }),
        ),
      ),
    );

    // Bubbling from inner should only fire inner
    act(() => {
      getByTestId("inner").dispatchEvent(
        new Event("vgp_oncancel", { bubbles: true, cancelable: true }),
      );
    });
    expect(inner).toHaveBeenCalledTimes(1);
    expect(middle).toHaveBeenCalledTimes(0);
    expect(outer).toHaveBeenCalledTimes(0);

    // Direct dispatch on outer while inner is active should also NOT fire outer
    act(() => {
      getByTestId("outer").dispatchEvent(
        new Event("vgp_oncancel", { bubbles: true, cancelable: true }),
      );
    });
    expect(outer).toHaveBeenCalledTimes(0);

    // Unmount inner -> middle is now topmost
    rerender(
      createElement(
        CancelHost,
        { onCancel: outer, testId: "outer" },
        createElement(CancelHost, { onCancel: middle, testId: "middle" }),
      ),
    );
    act(() => {
      getByTestId("middle").dispatchEvent(
        new Event("vgp_oncancel", { bubbles: true, cancelable: true }),
      );
    });
    expect(middle).toHaveBeenCalledTimes(1);
    expect(outer).toHaveBeenCalledTimes(0);

    // Unmount middle -> outer is now topmost
    rerender(createElement(CancelHost, { onCancel: outer, testId: "outer" }));
    act(() => {
      getByTestId("outer").dispatchEvent(
        new Event("vgp_oncancel", { bubbles: true, cancelable: true }),
      );
    });
    expect(outer).toHaveBeenCalledTimes(1);
  });

  it("skips disabled entries and detaches listener when enabled flips to false", () => {
    const outer = vi.fn();
    const inner = vi.fn();

    const { getByTestId, rerender } = render(
      createElement(
        CancelHost,
        { onCancel: outer, testId: "outer" },
        createElement(CancelHost, { onCancel: inner, enabled: false, testId: "inner" }),
      ),
    );

    act(() => {
      getByTestId("inner").dispatchEvent(
        new Event("vgp_oncancel", { bubbles: true, cancelable: true }),
      );
    });
    expect(inner).toHaveBeenCalledTimes(0);
    expect(outer).toHaveBeenCalledTimes(1);

    // Enable inner -> becomes topmost
    rerender(
      createElement(
        CancelHost,
        { onCancel: outer, testId: "outer" },
        createElement(CancelHost, { onCancel: inner, enabled: true, testId: "inner" }),
      ),
    );
    act(() => {
      getByTestId("inner").dispatchEvent(
        new Event("vgp_oncancel", { bubbles: true, cancelable: true }),
      );
    });
    expect(inner).toHaveBeenCalledTimes(1);
    expect(outer).toHaveBeenCalledTimes(1);

    // Disable inner again -> outer is topmost again
    rerender(
      createElement(
        CancelHost,
        { onCancel: outer, testId: "outer" },
        createElement(CancelHost, { onCancel: inner, enabled: false, testId: "inner" }),
      ),
    );
    act(() => {
      getByTestId("outer").dispatchEvent(
        new Event("vgp_oncancel", { bubbles: true, cancelable: true }),
      );
    });
    expect(outer).toHaveBeenCalledTimes(2);
  });

  it("preserves stack order and uses latest callback when re-rendered with inline handler", () => {
    const outerV1 = vi.fn();
    const outerV2 = vi.fn();
    const inner = vi.fn();

    const { getByTestId, rerender } = render(
      createElement(
        CancelHost,
        { onCancel: outerV1, testId: "outer" },
        createElement(CancelHost, { onCancel: inner, testId: "inner" }),
      ),
    );

    // Re-render outer with a brand new callback reference
    rerender(
      createElement(
        CancelHost,
        { onCancel: outerV2, testId: "outer" },
        createElement(CancelHost, { onCancel: inner, testId: "inner" }),
      ),
    );

    // Inner must still be topmost
    act(() => {
      getByTestId("inner").dispatchEvent(
        new Event("vgp_oncancel", { bubbles: true, cancelable: true }),
      );
    });
    expect(inner).toHaveBeenCalledTimes(1);
    expect(outerV1).toHaveBeenCalledTimes(0);
    expect(outerV2).toHaveBeenCalledTimes(0);

    // Once inner unmounts, outerV2 (latest callback) is invoked
    rerender(createElement(CancelHost, { onCancel: outerV2, testId: "outer" }));
    act(() => {
      getByTestId("outer").dispatchEvent(
        new Event("vgp_oncancel", { bubbles: true, cancelable: true }),
      );
    });
    expect(outerV1).toHaveBeenCalledTimes(0);
    expect(outerV2).toHaveBeenCalledTimes(1);
  });

  it("removes listener cleanly on unmount", () => {
    const onCancel = vi.fn();
    const { getByTestId, unmount } = render(createElement(CancelHost, { onCancel }));
    const el = getByTestId("host");

    unmount();

    act(() => {
      el.dispatchEvent(new Event("vgp_oncancel", { bubbles: true, cancelable: true }));
    });
    expect(onCancel).toHaveBeenCalledTimes(0);
  });
});
