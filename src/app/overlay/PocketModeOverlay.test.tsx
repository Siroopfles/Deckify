import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";

vi.mock("@decky/ui", async () => {
  const { createDeckyUiMock } = await import("../../test/deckyUiMock");
  return createDeckyUiMock();
});

vi.mock("../../i18n", () => ({
  useTranslation: () => ({
    t: (key: string, params?: Record<string, unknown>) => {
      if (key === "pocketMode.unlockingProgress") {
        return `Unlocking... ${params?.pct ?? 0}%`;
      }
      if (key === "pocketMode.unlockHint") {
        return "Hold Y or B+A for 2s to unlock";
      }
      return key;
    },
  }),
}));

import { PocketModeOverlay } from "./PocketModeOverlay";
import { GAMEPAD_BUTTON } from "../../core/chords";

describe("PocketModeOverlay (RTL, ECO-03)", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    delete (window as any).SteamClient;
    delete (window as any).FocusNavController;
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("renders null when active is false", () => {
    const { container } = render(<PocketModeOverlay active={false} onUnlock={vi.fn()} />);
    expect(container.firstChild).toBeNull();
  });

  it("renders pure #000000 fullscreen overlay with data-testid and i18n hint when active", () => {
    render(<PocketModeOverlay active={true} onUnlock={vi.fn()} />);

    const overlay = screen.getByTestId("pocket-mode-overlay");
    expect(overlay.style.position).toBe("fixed");
    expect(overlay.style.inset).toBe("0px");
    expect(overlay.style.zIndex).toBe("10050");
    expect(overlay.style.background).toBe("rgb(0, 0, 0)");

    expect(screen.getByTestId("pocket-mode-hint").textContent).toBe(
      "Hold Y or B+A for 2s to unlock",
    );
  });

  it("captures stray clicks without unlocking", () => {
    const onUnlock = vi.fn();
    render(<PocketModeOverlay active={true} onUnlock={onUnlock} />);
    const overlay = screen.getByTestId("pocket-mode-overlay");

    const ev = new MouseEvent("click", { bubbles: true, cancelable: true });
    const stopSpy = vi.spyOn(ev, "stopPropagation");
    overlay.dispatchEvent(ev);

    expect(ev.defaultPrevented).toBe(true);
    expect(stopSpy).toHaveBeenCalledTimes(1);
    expect(onUnlock).not.toHaveBeenCalled();
  });

  it("resets progress and does not unlock when pointer is released early", () => {
    const onUnlock = vi.fn();
    render(<PocketModeOverlay active={true} onUnlock={onUnlock} holdDurationMs={2000} />);
    const overlay = screen.getByTestId("pocket-mode-overlay");

    fireEvent.pointerDown(overlay, { pointerId: 1 });
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(onUnlock).not.toHaveBeenCalled();
    expect(screen.getByTestId("pocket-mode-hint").textContent).toBe("Unlocking... 50%");

    fireEvent.pointerUp(overlay, { pointerId: 1 });
    expect(screen.getByTestId("pocket-mode-hint").textContent).toBe(
      "Hold Y or B+A for 2s to unlock",
    );

    act(() => {
      vi.advanceTimersByTime(3000);
    });
    expect(onUnlock).not.toHaveBeenCalled();
  });

  it("calls onUnlock exactly once after sustained 2000ms Y key hold", () => {
    const onUnlock = vi.fn();
    render(<PocketModeOverlay active={true} onUnlock={onUnlock} holdDurationMs={2000} />);

    act(() => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "y" }));
      vi.advanceTimersByTime(1999);
    });
    expect(onUnlock).not.toHaveBeenCalled();

    act(() => {
      vi.advanceTimersByTime(51);
    });
    expect(onUnlock).toHaveBeenCalledTimes(1);

    act(() => {
      vi.advanceTimersByTime(2000);
    });
    expect(onUnlock).toHaveBeenCalledTimes(1);
  });

  it("supports B+A chord hold and ignores unrelated keys", () => {
    const onUnlock = vi.fn();
    render(<PocketModeOverlay active={true} onUnlock={onUnlock} holdDurationMs={2000} />);

    act(() => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "AudioVolumeUp" }));
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "MediaTrackNext" }));
      vi.advanceTimersByTime(2500);
    });
    expect(onUnlock).not.toHaveBeenCalled();

    act(() => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "b" }));
      vi.advanceTimersByTime(1000);
    });
    expect(onUnlock).not.toHaveBeenCalled();

    act(() => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "a" }));
      vi.advanceTimersByTime(2000);
    });
    expect(onUnlock).toHaveBeenCalledTimes(1);
  });

  it("cleans up timers and window/document listeners on unmount", () => {
    const removeWinSpy = vi.spyOn(window, "removeEventListener");
    const removeDocSpy = vi.spyOn(document, "removeEventListener");
    const onUnlock = vi.fn();

    const { unmount } = render(
      <PocketModeOverlay active={true} onUnlock={onUnlock} holdDurationMs={2000} />,
    );

    act(() => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "y" }));
      vi.advanceTimersByTime(500);
    });
    unmount();

    expect(removeWinSpy).toHaveBeenCalledWith("keydown", expect.any(Function));
    expect(removeWinSpy).toHaveBeenCalledWith("keyup", expect.any(Function));
    expect(removeWinSpy).toHaveBeenCalledWith("blur", expect.any(Function));
    expect(removeDocSpy).toHaveBeenCalledWith("visibilitychange", expect.any(Function));

    act(() => {
      vi.advanceTimersByTime(3000);
    });
    expect(onUnlock).not.toHaveBeenCalled();
  });

  it("unlocks via 2s gamepad L1+R1 hold through FocusNavController and unregisters on unmount", () => {
    let onDown: ((btn: number) => void) | null = null;
    let onUp: ((btn: number) => void) | null = null;
    const unregDown = vi.fn();
    const unregUp = vi.fn();
    (window as any).FocusNavController = {
      m_rgGamepadInputSources: [
        {
          RegisterForGamepadButtonDown: (cb: (btn: number) => void) => {
            onDown = cb;
            return unregDown;
          },
          RegisterForGamepadButtonUp: (cb: (btn: number) => void) => {
            onUp = cb;
            return unregUp;
          },
        },
      ],
    };

    const onUnlock = vi.fn();
    const { unmount } = render(
      <PocketModeOverlay active={true} onUnlock={onUnlock} holdDurationMs={2000} />,
    );
    expect(onDown).toBeTypeOf("function");
    expect(onUp).toBeTypeOf("function");
    expect(screen.getByTestId("pocket-mode-gamepad-hint")).toBeTruthy();

    act(() => {
      onDown!(GAMEPAD_BUTTON.BUMPER_LEFT);
      vi.advanceTimersByTime(1000);
    });
    expect(onUnlock).not.toHaveBeenCalled();

    act(() => {
      onDown!(GAMEPAD_BUTTON.BUMPER_RIGHT);
      vi.advanceTimersByTime(1000);
    });
    expect(screen.getByTestId("pocket-mode-hint").textContent).toBe("Unlocking... 50%");
    expect(onUnlock).not.toHaveBeenCalled();

    act(() => {
      vi.advanceTimersByTime(1050);
    });
    expect(onUnlock).toHaveBeenCalledTimes(1);

    unmount();
    expect(unregDown).toHaveBeenCalledTimes(1);
    expect(unregUp).toHaveBeenCalledTimes(1);
  });

  it("resets hold progress on visibilitychange, blur, pointercancel, and >500ms suspend jump", () => {
    const onUnlock = vi.fn();
    render(<PocketModeOverlay active={true} onUnlock={onUnlock} holdDurationMs={2000} />);
    const overlay = screen.getByTestId("pocket-mode-overlay");

    // 1. visibilitychange
    act(() => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "y" }));
      vi.advanceTimersByTime(1000);
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(screen.getByTestId("pocket-mode-hint").textContent).toBe(
      "Hold Y or B+A for 2s to unlock",
    );

    // 2. blur
    act(() => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "y" }));
      vi.advanceTimersByTime(1000);
      window.dispatchEvent(new Event("blur"));
    });
    expect(screen.getByTestId("pocket-mode-hint").textContent).toBe(
      "Hold Y or B+A for 2s to unlock",
    );

    // 3. pointercancel
    fireEvent.pointerDown(overlay, { pointerId: 3 });
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    fireEvent.pointerCancel(overlay, { pointerId: 3 });
    expect(screen.getByTestId("pocket-mode-hint").textContent).toBe(
      "Hold Y or B+A for 2s to unlock",
    );

    // 4. >500ms monotonic clock jump (sleep/wake)
    let mockNowValue = 1000;
    const perfSpy = vi.spyOn(globalThis.performance, "now").mockImplementation(() => mockNowValue);
    try {
      act(() => {
        window.dispatchEvent(new KeyboardEvent("keydown", { key: "y" }));
        mockNowValue = 1050;
        vi.advanceTimersByTime(50);
        mockNowValue = 4000;
        vi.advanceTimersByTime(50);
      });
      expect(onUnlock).not.toHaveBeenCalled();
      expect(screen.getByTestId("pocket-mode-hint").textContent).toBe(
        "Hold Y or B+A for 2s to unlock",
      );
    } finally {
      perfSpy.mockRestore();
    }
  });

  it("uses pointer capture when available and handles missing pointerId or releasePointerCapture safely", () => {
    const onUnlock = vi.fn();
    render(<PocketModeOverlay active={true} onUnlock={onUnlock} holdDurationMs={2000} />);
    const overlay = screen.getByTestId("pocket-mode-overlay");

    // 1. With setPointerCapture / releasePointerCapture present and numeric pointerId
    const setCap = vi.fn();
    const relCap = vi.fn();
    (overlay as any).setPointerCapture = setCap;
    (overlay as any).releasePointerCapture = relCap;

    fireEvent.pointerDown(overlay, { pointerId: 7 });
    expect(setCap).toHaveBeenCalledWith(7);
    fireEvent.pointerUp(overlay, { pointerId: 7 });
    expect(relCap).toHaveBeenCalledWith(7);

    // 2. Without releasePointerCapture and without numeric pointerId
    delete (overlay as any).releasePointerCapture;
    const noIdDown = new Event("pointerdown", { bubbles: true, cancelable: true });
    const noIdUp = new Event("pointerup", { bubbles: true, cancelable: true });
    act(() => {
      overlay.dispatchEvent(noIdDown);
    });
    act(() => {
      vi.advanceTimersByTime(500);
    });
    expect(screen.getByTestId("pocket-mode-hint").textContent).toBe("Unlocking... 25%");
    act(() => {
      overlay.dispatchEvent(noIdUp);
    });
    expect(screen.getByTestId("pocket-mode-hint").textContent).toBe(
      "Hold Y or B+A for 2s to unlock",
    );
    expect(onUnlock).not.toHaveBeenCalled();
  });
});
