import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";

vi.mock("@decky/ui", async () => {
  const { createDeckyUiMock } = await import("../../test/deckyUiMock");
  return createDeckyUiMock();
});

vi.mock("./DeckifyImage", () => ({
  DeckifyImage: ({ src, alt, fallback }: { src?: string | null; alt?: string; fallback?: React.ReactNode }) => (
    <div data-testid="mock-deckify-image" data-src={src ?? ""} aria-label={alt}>
      {!src ? fallback : null}
    </div>
  ),
}));

vi.mock("qrcode.react", () => ({
  QRCodeSVG: (props: Record<string, unknown>) => (
    <svg
      data-testid="mock-qr-svg"
      data-value={String(props.value ?? "")}
      data-size={String(props.size ?? "")}
      data-bg={String(props.bgColor ?? "")}
      data-fg={String(props.fgColor ?? "")}
      data-level={String(props.level ?? "")}
    />
  ),
}));

import {
  buildSpotifyDeepLink,
  isValidJamJoinUrl,
  JamQrErrorBoundary,
  JamQrCard,
  JamQrModal,
  JamQrCardProps,
  JamQrModalProps,
} from "./JamQrModal";

function makeCardProps(overrides: Partial<JamQrCardProps> = {}): JamQrCardProps {
  return {
    audioBackend: "spotify_client",
    jamSession: {
      active: true,
      join_url: "https://spotify.link/jam123",
      guest_count: 3,
      is_host: true,
    },
    shareUri: "spotify:track:abc123",
    shareLabel: "Test Track",
    loading: false,
    onSwitchAndStartJam: vi.fn(),
    ...overrides,
  };
}

function makeModalProps(overrides: Partial<JamQrModalProps> = {}): JamQrModalProps {
  return {
    ...makeCardProps(),
    onClose: vi.fn(),
    onEndJam: vi.fn(),
    onLeaveJam: vi.fn(),
    ...overrides,
  };
}

describe("buildSpotifyDeepLink", () => {
  it("converts valid spotify track, playlist, album, episode, and show URIs", () => {
    expect(buildSpotifyDeepLink("spotify:track:123")).toBe("https://open.spotify.com/track/123");
    expect(buildSpotifyDeepLink("spotify:playlist:37i9dQZF1DXcBWIGoYBM5M")).toBe(
      "https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M",
    );
    expect(buildSpotifyDeepLink("spotify:album:4aawyAB9vmqN3uQ7FjRGTy")).toBe(
      "https://open.spotify.com/album/4aawyAB9vmqN3uQ7FjRGTy",
    );
    expect(buildSpotifyDeepLink("spotify:episode:5Xt5DXGzch68nYYamXrNxZ")).toBe(
      "https://open.spotify.com/episode/5Xt5DXGzch68nYYamXrNxZ",
    );
    expect(buildSpotifyDeepLink("spotify:show:4rOoJ6Egrf8K2IrywzwOMk")).toBe(
      "https://open.spotify.com/show/4rOoJ6Egrf8K2IrywzwOMk",
    );
  });

  it("returns empty string on null, empty, or malformed URIs (T-28-05)", () => {
    expect(buildSpotifyDeepLink(null)).toBe("");
    expect(buildSpotifyDeepLink(undefined)).toBe("");
    expect(buildSpotifyDeepLink("")).toBe("");
    expect(buildSpotifyDeepLink("https://open.spotify.com/track/123")).toBe("");
    expect(buildSpotifyDeepLink("spotify:user:evil")).toBe("");
    expect(buildSpotifyDeepLink("spotify:track:../evil")).toBe("");
    expect(buildSpotifyDeepLink("javascript:alert(1)")).toBe("");
  });
});

describe("JamQrCard (RTL)", () => {
  it("renders QRCodeSVG inside a solid #FFFFFF quiet-zone container when join_url is provided", () => {
    const { container } = render(<JamQrCard {...makeCardProps()} />);
    const qr = screen.getByTestId("mock-qr-svg");
    expect(qr.getAttribute("data-value")).toBe("https://spotify.link/jam123");
    expect(qr.getAttribute("data-size")).toBe("180");
    expect(qr.getAttribute("data-bg")).toBe("#FFFFFF");
    expect(qr.getAttribute("data-fg")).toBe("#000000");
    expect(qr.getAttribute("data-level")).toBe("M");

    const quietZone = qr.parentElement as HTMLElement;
    expect(quietZone.style.background).toMatch(/#FFFFFF|rgb\(255,\s*255,\s*255\)/i);
    expect(quietZone.style.padding).toBe("16px");
    expect(quietZone.style.borderRadius).toBe("12px");

    expect(container.textContent).toContain("https://spotify.link/jam123");
    expect(container.textContent).toContain("3");
  });

  it("handles empty/null join_url and missing shareUri gracefully without throwing", () => {
    const { container, rerender } = render(
      <JamQrCard
        {...makeCardProps({ jamSession: { active: false, join_url: null }, shareUri: null, loading: true })}
      />,
    );
    expect(screen.queryByTestId("mock-qr-svg")).toBeNull();
    expect(container.textContent?.toLowerCase()).toContain("loading");

    rerender(<JamQrCard {...makeCardProps({ jamSession: null, shareUri: null, loading: false })} />);
    expect(screen.queryByTestId("mock-qr-svg")).toBeNull();
    expect((container.textContent ?? "").length).toBeGreaterThan(0);
  });

  it("renders deep-link share QR, librespot note, and 1-click Switch CTA when audioBackend !== spotify_client", () => {
    const onSwitchAndStartJam = vi.fn();
    const { container } = render(
      <JamQrCard
        {...makeCardProps({
          audioBackend: "librespot",
          jamSession: null,
          shareUri: "spotify:track:xyz789",
          onSwitchAndStartJam,
        })}
      />,
    );

    expect(screen.getByTestId("mock-qr-svg").getAttribute("data-value")).toBe(
      "https://open.spotify.com/track/xyz789",
    );
    expect(container.textContent).toContain(
      "Playback share link — switch to Official Spotify Client to host a live Spotify Jam.",
    );

    const btn = screen.getByRole("button", { name: /Switch to Spotify Client & Start Jam/i });
    fireEvent.click(btn);
    expect(onSwitchAndStartJam).toHaveBeenCalledTimes(1);
  });

  it("never falls back to track deep-link when audioBackend=spotify_client and join_url is missing, and renders Retry Jam", () => {
    const onRetryJam = vi.fn();
    const { container } = render(
      <JamQrCard
        {...makeCardProps({
          audioBackend: "spotify_client",
          jamSession: { active: true, join_url: null, is_host: true },
          shareUri: "spotify:track:xyz789",
          loading: false,
          onRetryJam,
        })}
      />,
    );

    expect(screen.queryByTestId("mock-qr-svg")).toBeNull();
    expect(container.textContent).not.toContain("open.spotify.com/track");
    expect(container.textContent).toContain("Could not retrieve Spotify Jam invite link");

    fireEvent.click(screen.getByText("Retry Jam"));
    expect(onRetryJam).toHaveBeenCalledTimes(1);
  });
});

describe("JamQrModal focus & controls (RTL)", () => {
  let rafQueue: Array<{ id: number; cb: FrameRequestCallback }>;
  let nextRafId: number;
  let origRaf: typeof requestAnimationFrame;
  let origCancelRaf: typeof cancelAnimationFrame;

  beforeEach(() => {
    rafQueue = [];
    nextRafId = 1;
    origRaf = globalThis.requestAnimationFrame;
    origCancelRaf = globalThis.cancelAnimationFrame;
    globalThis.requestAnimationFrame = vi.fn((cb: FrameRequestCallback) => {
      const id = nextRafId++;
      rafQueue.push({ id, cb });
      return id;
    });
    globalThis.cancelAnimationFrame = vi.fn((id: number) => {
      rafQueue = rafQueue.filter((item) => item.id !== id);
    });
  });

  afterEach(() => {
    globalThis.requestAnimationFrame = origRaf;
    globalThis.cancelAnimationFrame = origCancelRaf;
  });

  it("renders End Jam for host, Close row, and invokes onEndJam", () => {
    const onClose = vi.fn();
    const onEndJam = vi.fn();
    render(
      <JamQrModal
        {...makeModalProps({
          onClose,
          onEndJam,
          jamSession: { active: true, join_url: "https://spotify.link/jam123", is_host: true },
        })}
      />,
    );

    expect(screen.getByText("End Jam")).toBeTruthy();
    expect(screen.queryByText("Leave Jam")).toBeNull();
    expect(screen.getByText(/Close/i)).toBeTruthy();

    fireEvent.click(screen.getByText("End Jam"));
    expect(onEndJam).toHaveBeenCalledTimes(1);
  });

  it("renders Leave Jam for guest and invokes onLeaveJam", () => {
    const onLeaveJam = vi.fn();
    render(
      <JamQrModal
        {...makeModalProps({
          onLeaveJam,
          jamSession: { active: true, join_url: "https://spotify.link/jam123", is_host: false },
        })}
      />,
    );

    expect(screen.getByText("Leave Jam")).toBeTruthy();
    expect(screen.queryByText("End Jam")).toBeNull();

    fireEvent.click(screen.getByText("Leave Jam"));
    expect(onLeaveJam).toHaveBeenCalledTimes(1);
  });

  it("renders Listening Together participants list with avatar, fallback, and Host badge", () => {
    const { container } = render(
      <JamQrModal
        {...makeModalProps({
          jamSession: {
            active: true,
            join_url: "https://spotify.link/jam123",
            is_host: true,
            guests: [
              { id: "u1", name: "Alice", image_url: "https://i.scdn.co/image/alice", is_host: true },
              { id: "u2", displayName: "Bob", image_url: null, is_host: false },
            ],
          },
        })}
      />,
    );

    expect(container.textContent).toContain("Listening Together");
    expect(screen.getByText("Alice")).toBeTruthy();
    expect(screen.getByText("Bob")).toBeTruthy();
    expect(screen.getByTestId("jam-participants-count").textContent).toBe("2");

    const images = screen.getAllByTestId("mock-deckify-image");
    expect(images).toHaveLength(2);
    expect(images[0].getAttribute("data-src")).toBe("https://i.scdn.co/image/alice");
    expect(images[1].getAttribute("data-src")).toBe("");

    const aliceRow = screen.getByText("Alice").closest("[data-decky-ui='Focusable']")!;
    const bobRow = screen.getByText("Bob").closest("[data-decky-ui='Focusable']")!;
    expect(aliceRow.textContent).toContain("Host");
    expect(bobRow.textContent).not.toContain("Host");
  });

  it("renders Listening Together empty state with count 0 when guests is empty or omitted", () => {
    const { container, rerender } = render(
      <JamQrModal
        {...makeModalProps({
          jamSession: { active: true, join_url: "https://spotify.link/jam123", is_host: true, guests: [] },
        })}
      />,
    );
    expect(container.textContent).toContain("Waiting for others to join...");
    expect(screen.getByTestId("jam-participants-count").textContent).toBe("0");

    rerender(
      <JamQrModal
        {...makeModalProps({
          jamSession: { active: true, join_url: "https://spotify.link/jam123", is_host: true },
        })}
      />,
    );
    expect(container.textContent).toContain("Waiting for others to join...");
  });

  it("captures active element on mount, focuses first [tabindex=0] via rAF, and restores focus on unmount", () => {
    const prevBtn = document.createElement("button");
    document.body.appendChild(prevBtn);
    prevBtn.focus();
    const restoreSpy = vi.spyOn(prevBtn, "focus");

    const { unmount } = render(<JamQrModal {...makeModalProps()} />);
    expect(rafQueue.length).toBeGreaterThanOrEqual(1);
    rafQueue[0].cb(0);

    unmount();
    expect(restoreSpy).toHaveBeenCalledTimes(1);
    prevBtn.remove();
  });
});

describe("47-05 SH-04 Jam join URL validation", () => {
  it("accepts only bounded https Spotify hosts", () => {
    expect(isValidJamJoinUrl("https://spotify.link/jam123")).toBe(true);
    expect(isValidJamJoinUrl("https://open.spotify.com/track/abc")).toBe(true);
    expect(isValidJamJoinUrl("https://evil.example/jam")).toBe(false);
    expect(isValidJamJoinUrl("https://spotify.link.evil.example/jam")).toBe(false);
    expect(isValidJamJoinUrl("http://spotify.link/jam123")).toBe(false);
    expect(isValidJamJoinUrl("https://user:pass@spotify.link/jam123")).toBe(false);
    expect(isValidJamJoinUrl(`https://spotify.link/${"a".repeat(2048)}`)).toBe(false);
    expect(isValidJamJoinUrl("")).toBe(false);
    expect(isValidJamJoinUrl(null)).toBe(false);
  });

  it("renders no QR code and no join URL text for phishing or oversized join_url", () => {
    const { container, rerender } = render(
      <JamQrCard
        {...makeCardProps({ jamSession: { active: true, join_url: "https://evil.example/jam", is_host: true } })}
      />,
    );
    expect(screen.queryByTestId("mock-qr-svg")).toBeNull();
    expect(container.textContent).not.toContain("evil.example");

    rerender(
      <JamQrCard
        {...makeCardProps({
          jamSession: { active: true, join_url: `https://spotify.link/${"a".repeat(2048)}`, is_host: true },
        })}
      />,
    );
    expect(screen.queryByTestId("mock-qr-svg")).toBeNull();
  });

  it("error boundary renders safe fallback after a QR render error", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const Boom = () => {
      throw new Error("QR crash");
    };
    render(
      <JamQrErrorBoundary fallback={<div>safe fallback</div>}>
        <Boom />
      </JamQrErrorBoundary>,
    );
    expect(screen.getByText("safe fallback")).toBeTruthy();
  });
});
