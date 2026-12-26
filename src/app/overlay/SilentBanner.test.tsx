import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, act } from "@testing-library/react";

vi.mock("@decky/api", () => ({
  callable: () => vi.fn().mockResolvedValue({ ok: true }),
}));

// @decky/ui reads Steam's CommonUIModule at import time; stub only the decky UI boundary (never react).
vi.mock("@decky/ui", () => ({
  Focusable: ({ children, ...props }: Record<string, unknown>) => <div {...props}>{children as React.ReactNode}</div>,
  DialogButton: ({ children, ...props }: Record<string, unknown>) => <button type="button" {...props}>{children as React.ReactNode}</button>,
}));

import {
  SilentBanner,
  BANNER_DURATION_MS,
  BANNER_FADE_START_MS,
  HUD_CLEARANCE_OFFSET_PX,
  resolveSafeCoverUrl,
  normalizeCornerPosition,
} from "./SilentBanner";
import { emitBanner, subscribeBanner, resetBannerBusForTests } from "../../core/bannerBus";
import { syncThemeFromState, resetThemeBusForTest } from "../../core/themeBus";

describe("SilentBanner and bannerBus", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    resetBannerBusForTests();
    resetThemeBusForTest();
  });

  afterEach(() => {
    resetBannerBusForTests();
    resetThemeBusForTest();
    vi.useRealTimers();
  });

  it("exports expected timing and clearance constants", () => {
    expect(BANNER_DURATION_MS).toBe(3500);
    expect(BANNER_FADE_START_MS).toBe(3250);
    expect(HUD_CLEARANCE_OFFSET_PX).toBe(140);
  });

  it("returns null when idle and stays null when enabled is false even after emitBanner", () => {
    const { container, rerender } = render(<SilentBanner enabled={true} />);
    expect(container.firstChild).toBeNull();

    rerender(<SilentBanner enabled={false} />);
    act(() => {
      emitBanner("♥ Liked: Track");
    });
    expect(container.firstChild).toBeNull();

    // Turning enabled back on does not resurrect ignored events, but accepts new ones
    rerender(<SilentBanner enabled={true} />);
    expect(container.firstChild).toBeNull();

    act(() => {
      emitBanner("⏭ Next");
    });
    expect(screen.getByTestId("deckify-silent-banner")).not.toBeNull();
    expect(screen.getByText("⏭ Next")).not.toBeNull();

    // Disabling while visible dismisses immediately
    rerender(<SilentBanner enabled={false} />);
    expect(container.firstChild).toBeNull();
  });

  it("renders non-interactive fixed banner when enabled=true and hudVisible=false", () => {
    render(<SilentBanner enabled={true} hudVisible={false} />);
    act(() => {
      emitBanner({ text: "▶ Pinned 1/4: Focus Mix", tone: "accent" });
    });

    const banner = screen.getByTestId("deckify-silent-banner");
    expect(banner.getAttribute("tabindex")).toBeNull();
    expect(banner.style.position).toBe("fixed");
    expect(banner.style.zIndex).toBe("10000");
    expect(banner.style.pointerEvents).toBe("none");
    expect(banner.style.minWidth).toBe("240px");
    expect(banner.style.borderRadius).toBe("8px");
    expect(banner.style.padding).toBe("12px 16px");
    expect(banner.querySelectorAll("button, [tabindex], a")).toHaveLength(0);
  });

  it("auto-fades at 3250ms and dismisses at exactly 3500ms (D-03)", () => {
    render(<SilentBanner enabled={true} />);
    act(() => {
      emitBanner("Track One");
    });

    const banner = screen.getByTestId("deckify-silent-banner");
    expect(banner.style.opacity).toBe("1");
    expect(banner.style.transition).toBe("opacity 150ms ease-out");

    act(() => {
      vi.advanceTimersByTime(3249);
    });
    expect(screen.getByTestId("deckify-silent-banner").style.opacity).toBe("1");

    act(() => {
      vi.advanceTimersByTime(1);
    });
    const fadingBanner = screen.getByTestId("deckify-silent-banner");
    expect(fadingBanner.style.opacity).toBe("0");
    expect(fadingBanner.style.transition).toBe("opacity 250ms ease-in");

    act(() => {
      vi.advanceTimersByTime(249);
    });
    expect(screen.getByTestId("deckify-silent-banner").style.opacity).toBe("0");

    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(screen.queryByTestId("deckify-silent-banner")).toBeNull();
  });

  it("replaces active banner immediately with latest-wins semantics and resets 3500ms timer", () => {
    render(<SilentBanner enabled={true} />);
    let firstId = 0;
    act(() => {
      firstId = emitBanner("Banner A")!.id;
    });
    expect(screen.getByTestId("deckify-silent-banner").getAttribute("data-banner-id")).toBe(String(firstId));

    act(() => {
      vi.advanceTimersByTime(2500);
    });
    expect(screen.getByTestId("deckify-silent-banner").style.opacity).toBe("1");

    let secondId = 0;
    act(() => {
      secondId = emitBanner("Banner B")!.id;
    });
    expect(secondId).toBeGreaterThan(firstId);
    expect(screen.getByTestId("deckify-silent-banner").getAttribute("data-banner-id")).toBe(String(secondId));
    expect(screen.queryByText("Banner B")).not.toBeNull();
    expect(screen.queryByText("Banner A")).toBeNull();
    expect(screen.getByTestId("deckify-silent-banner").style.opacity).toBe("1");

    // Passing original 3500ms deadline (only +1000ms for Banner B) must NOT dismiss Banner B
    act(() => {
      vi.advanceTimersByTime(1500);
    });
    const bannerAfterOriginal = screen.getByTestId("deckify-silent-banner");
    expect(bannerAfterOriginal.getAttribute("data-banner-id")).toBe(String(secondId));
    expect(bannerAfterOriginal.style.opacity).toBe("1");

    act(() => {
      vi.advanceTimersByTime(1999);
    });
    expect(screen.getByTestId("deckify-silent-banner").style.opacity).toBe("0");

    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(screen.queryByTestId("deckify-silent-banner")).toBeNull();
  });

  it("positions across all 4 corners, normalizes underscores, and adds 140px offset only on same-corner HUD collision (D-02)", () => {
    const { rerender } = render(
      <SilentBanner enabled={true} position="top-left" hudVisible={false} />,
    );
    act(() => {
      emitBanner("Corner Test");
    });

    let banner = screen.getByTestId("deckify-silent-banner");
    expect(banner.style.top).toBe("24px");
    expect(banner.style.left).toBe("24px");
    expect(banner.style.bottom).toBe("");
    expect(banner.style.right).toBe("");

    rerender(<SilentBanner enabled={true} position="top_right" hudVisible={false} />);
    banner = screen.getByTestId("deckify-silent-banner");
    expect(banner.style.top).toBe("24px");
    expect(banner.style.right).toBe("24px");

    rerender(<SilentBanner enabled={true} position="bottom_left" hudVisible={false} />);
    banner = screen.getByTestId("deckify-silent-banner");
    expect(banner.style.bottom).toBe("24px");
    expect(banner.style.left).toBe("24px");

    rerender(<SilentBanner enabled={true} position="bottom-right" hudVisible={false} />);
    banner = screen.getByTestId("deckify-silent-banner");
    expect(banner.style.bottom).toBe("24px");
    expect(banner.style.right).toBe("24px");

    // Same corner with HUD visible -> 140px vertical clearance offset
    rerender(
      <SilentBanner enabled={true} position="top_right" hudVisible={true} hudPosition="top-right" />,
    );
    banner = screen.getByTestId("deckify-silent-banner");
    expect(banner.style.top).toBe("140px");
    expect(banner.style.right).toBe("24px");

    rerender(
      <SilentBanner enabled={true} position="bottom-left" hudVisible={true} hudPosition="bottom_left" />,
    );
    banner = screen.getByTestId("deckify-silent-banner");
    expect(banner.style.bottom).toBe("140px");
    expect(banner.style.left).toBe("24px");

    // Different corner with HUD visible -> stays at 24px inset
    rerender(
      <SilentBanner enabled={true} position="top-right" hudVisible={true} hudPosition="bottom-left" />,
    );
    banner = screen.getByTestId("deckify-silent-banner");
    expect(banner.style.top).toBe("24px");
    expect(banner.style.right).toBe("24px");

    // Unknown position falls back to top-right
    rerender(<SilentBanner enabled={true} position="center" hudVisible={false} />);
    banner = screen.getByTestId("deckify-silent-banner");
    expect(banner.style.top).toBe("24px");
    expect(banner.style.right).toBe("24px");
  });

  it("renders accent, error, and neutral left border rules accurately", () => {
    render(<SilentBanner enabled={true} />);

    act(() => {
      emitBanner({ text: "Accent Banner", tone: "accent" });
    });
    expect(screen.getByTestId("deckify-silent-banner").style.borderLeft).toContain("var(--deckify-accent");

    act(() => {
      emitBanner({ text: "Error Banner", tone: "error" });
    });
    expect(screen.getByTestId("deckify-silent-banner").style.borderLeft).toContain("var(--deckify-danger");

    act(() => {
      emitBanner({ text: "Neutral Banner", tone: "neutral" });
    });
    expect(screen.getByTestId("deckify-silent-banner").style.borderLeft).toContain("rgba(255, 255, 255, 0.35)");
  });

  it("renders 40x40 img for data: and loopback URLs while dropping external https:// CDN URLs for Steam CEF CSP", () => {
    render(<SilentBanner enabled={true} />);

    act(() => {
      emitBanner({
        text: "Data Cover Song",
        imageUrl: "data:image/jpeg;base64,ABC123",
      });
    });
    let imgs = screen.getByTestId("deckify-silent-banner").querySelectorAll("img");
    expect(imgs).toHaveLength(1);
    expect(imgs[0].getAttribute("src")).toBe("data:image/jpeg;base64,ABC123");
    expect(imgs[0].getAttribute("width")).toBe("40");
    expect(imgs[0].getAttribute("height")).toBe("40");

    act(() => {
      emitBanner({
        text: "Loopback Cover Song",
        imageUrl: "http://127.0.0.1:39281/art.jpg",
      });
    });
    imgs = screen.getByTestId("deckify-silent-banner").querySelectorAll("img");
    expect(imgs).toHaveLength(1);
    expect(imgs[0].getAttribute("src")).toBe("http://127.0.0.1:39281/art.jpg");

    act(() => {
      emitBanner({
        text: "External CDN Song",
        imageUrl: "https://i.scdn.co/image/blocked",
      });
    });
    imgs = screen.getByTestId("deckify-silent-banner").querySelectorAll("img");
    expect(imgs).toHaveLength(0);
  });

  it("collapses omitted secondaryText gracefully and enforces single-line ellipsis clamping on long text", () => {
    render(<SilentBanner enabled={true} />);

    act(() => {
      emitBanner({ text: "♥ Liked: Single Line" });
    });
    const banner = screen.getByTestId("deckify-silent-banner");
    expect(banner.querySelectorAll("img")).toHaveLength(0);
    expect(banner.textContent).toBe("♥ Liked: Single Line");

    act(() => {
      emitBanner({
        text: "A Very Long Track Title That Must Truncate Cleanly With Ellipsis",
        secondaryText: "An Equally Long Artist Name That Should Not Overflow The Banner",
      });
    });
    const titleEl = screen.getByText("A Very Long Track Title That Must Truncate Cleanly With Ellipsis");
    const subEl = screen.getByText("An Equally Long Artist Name That Should Not Overflow The Banner");
    for (const el of [titleEl, subEl]) {
      expect(el.style.whiteSpace).toBe("nowrap");
      expect(el.style.overflow).toBe("hidden");
      expect(el.style.textOverflow).toBe("ellipsis");
    }
    expect(titleEl.parentElement?.style.minWidth).toBe("0px");
  });

  it("supports bannerBus subscription lifecycle and monotonic id reset for tests", () => {
    const received: number[] = [];
    const unsub = subscribeBanner((b) => received.push(b.id));

    const first = emitBanner("First")!;
    const second = emitBanner({ text: "Second", tone: "neutral" })!;
    expect(first.id).toBe(1);
    expect(second.id).toBe(2);
    expect(second.tone).toBe("neutral");
    expect(received).toEqual([1, 2]);

    unsub();
    emitBanner("Third");
    expect(received).toEqual([1, 2]);

    resetBannerBusForTests();
    const afterReset = emitBanner("After Reset")!;
    expect(afterReset.id).toBe(1);
  });

  it("cleans up pending timers on unmount", () => {
    const onVisibilityChange = vi.fn();
    const { unmount } = render(
      <SilentBanner enabled={true} onVisibilityChange={onVisibilityChange} />,
    );
    act(() => {
      emitBanner("Unmount Test");
    });
    expect(screen.getByTestId("deckify-silent-banner")).not.toBeNull();
    expect(onVisibilityChange).toHaveBeenLastCalledWith(true);

    unmount();
    expect(onVisibilityChange).toHaveBeenLastCalledWith(false);
    act(() => {
      vi.advanceTimersByTime(4000);
    });
    expect(screen.queryByTestId("deckify-silent-banner")).toBeNull();
  });

  it("spreads --deckify-accent, --deckify-accent-rgb, and --deckify-accent-transition from themeBus onto root style (G-21-1)", async () => {
    await act(async () => {
      await syncThemeFromState({ accentTheme: "steamos_blue" });
    });
    render(<SilentBanner enabled={true} />);
    act(() => {
      emitBanner({ text: "Theme Synced", tone: "accent" });
    });

    const banner = screen.getByTestId("deckify-silent-banner");
    expect(banner.style.getPropertyValue("--deckify-accent")).toBe("#1A9FFF");
    expect(banner.style.getPropertyValue("--deckify-accent-rgb")).toBe("26, 159, 255");
    expect(banner.style.getPropertyValue("--deckify-accent-transition")).not.toBe("");

    await act(async () => {
      await syncThemeFromState({ accentTheme: "spotify_green", animationsSuspended: true });
    });
    const updated = screen.getByTestId("deckify-silent-banner");
    expect(updated.style.getPropertyValue("--deckify-accent")).toBe("#1DB954");
    expect(updated.style.getPropertyValue("--deckify-accent-rgb")).toBe("29, 185, 84");
    expect(updated.style.getPropertyValue("--deckify-accent-transition")).toBe("none");
  });
});

describe("47-05 APP-25 SilentBanner cover validation", () => {
  it("rejects prefix-bypass loopback and SVG/HTML data URIs", () => {
    expect(resolveSafeCoverUrl("http://127.0.0.1.evil.com/img.png")).toBeNull();
    expect(resolveSafeCoverUrl("data:image/svg+xml;base64,PHN2Zz4=")).toBeNull();
    expect(resolveSafeCoverUrl("data:text/html;base64,PHNjcmlwdD4=")).toBeNull();
    expect(resolveSafeCoverUrl("https://i.scdn.co/image/blocked")).toBeNull();
    expect(resolveSafeCoverUrl("data:image/png;base64,iVBORw0KGgo=")).toBe(
      "data:image/png;base64,iVBORw0KGgo=",
    );
    expect(resolveSafeCoverUrl("http://localhost:39281/art.jpg")).toBe(
      "http://localhost:39281/art.jpg",
    );
    expect(resolveSafeCoverUrl(null)).toBeNull();
    expect(normalizeCornerPosition(undefined)).toBe("top-right");
  });

  it("handles undefined corner/hudPosition fallbacks and rapid banner replacement timers", () => {
    vi.useFakeTimers();
    try {
      render(<SilentBanner enabled={true} hudVisible={true} />);
      act(() => {
        emitBanner({ text: "First Banner" });
      });
      act(() => {
        vi.advanceTimersByTime(200);
        emitBanner({ text: "Second Banner" });
      });
      expect(screen.getByTestId("deckify-silent-banner").textContent).toBe("Second Banner");
      act(() => {
        vi.advanceTimersByTime(3500);
      });
      expect(screen.queryByTestId("deckify-silent-banner")).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });
});
