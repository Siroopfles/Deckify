import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, act } from "@testing-library/react";

const eventListeners = new Map<string, Set<(...args: unknown[]) => void>>();

const mockToast = vi.fn();
const mockAddEventListener = vi.fn((event: string, cb: (...args: unknown[]) => void) => {
  let set = eventListeners.get(event);
  if (!set) {
    set = new Set();
    eventListeners.set(event, set);
  }
  set.add(cb);
  return cb;
});
const mockRemoveEventListener = vi.fn((event: string, cb: (...args: unknown[]) => void) => {
  eventListeners.get(event)?.delete(cb);
});

const mockStartOAuth = vi.fn();
const mockGetAuthStatus = vi.fn();
const mockGetProfiles = vi.fn();
const mockGetPendingClientId = vi.fn();
const mockConfirmPendingClientId = vi.fn();
const mockRejectPendingClientId = vi.fn();

vi.mock("@decky/ui", async () => {
  const { createDeckyUiMock } = await import("../../test/deckyUiMock");
  return createDeckyUiMock();
});

vi.mock("@decky/api", () => ({
  addEventListener: (event: string, cb: (...args: unknown[]) => void) =>
    mockAddEventListener(event, cb),
  removeEventListener: (event: string, cb: (...args: unknown[]) => void) =>
    mockRemoveEventListener(event, cb),
  toaster: {
    toast: (opts: unknown) => mockToast(opts),
  },
}));

vi.mock("../../core/rpcClient", () => ({
  rpcClient: {
    startOAuth: (...args: unknown[]) => mockStartOAuth(...args),
    getAuthStatus: (...args: unknown[]) => mockGetAuthStatus(...args),
    getProfiles: (...args: unknown[]) => mockGetProfiles(...args),
    getPendingClientId: (...args: unknown[]) => mockGetPendingClientId(...args),
    confirmPendingClientId: (...args: unknown[]) => mockConfirmPendingClientId(...args),
    rejectPendingClientId: (...args: unknown[]) => mockRejectPendingClientId(...args),
  },
}));

vi.mock("qrcode.react", () => ({
  QRCodeSVG: (props: Record<string, unknown>) => (
    <svg data-testid="mock-qr-svg" data-value={String(props.value ?? "")} />
  ),
}));

import { OAuthQrModal } from "./OAuthQrModal";

async function flushMicrotasks(turns = 4): Promise<void> {
  for (let i = 0; i < turns; i += 1) {
    await Promise.resolve();
  }
}

describe("OAuthQrModal", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    eventListeners.clear();
    vi.clearAllMocks();

    mockStartOAuth.mockResolvedValue({
      ok: true,
      landing_url: "https://accounts.spotify.com/authorize?client_id=abc",
    });
    mockGetAuthStatus.mockResolvedValue({
      authenticated: false,
      needs_reauth: false,
    });
    mockGetProfiles.mockResolvedValue({
      ok: true,
      profiles: [],
      active_profile_id: null,
    });
    mockGetPendingClientId.mockResolvedValue({
      ok: true,
      pending: false,
      masked_client_id: null,
      expires_in_seconds: null,
    });
    mockConfirmPendingClientId.mockResolvedValue({
      ok: true,
      pending: false,
    });
    mockRejectPendingClientId.mockResolvedValue({
      ok: true,
      pending: false,
    });
  });

  afterEach(() => {
    eventListeners.clear();
    vi.clearAllTimers();
    vi.useRealTimers();
  });

  it("rejects unsafe landing URLs and renders inline error + retry button instead of QR code", async () => {
    const unsafeUrls = [
      "javascript:alert(1)",
      "data:text/html,<script>alert(1)</script>",
      "https://user:pass@accounts.spotify.com/login",
      "http://evil.example.com/phish",
    ];

    for (const badUrl of unsafeUrls) {
      mockToast.mockClear();
      const showToast = vi.fn();
      const { unmount } = render(
        <OAuthQrModal
          initialLandingUrl={badUrl}
          onClose={vi.fn()}
          showToast={showToast}
        />,
      );

      await act(async () => {
        await flushMicrotasks();
      });

      expect(screen.queryByTestId("mock-qr-svg")).toBeNull();
      expect(screen.getByTestId("oauth-qr-error")).toBeTruthy();
      expect(screen.getByTestId("oauth-qr-retry-btn")).toBeTruthy();
      expect(showToast).toHaveBeenCalledWith(expect.stringMatching(/unsafe|invalid/i));

      unmount();
    }
  });

  it("displays inline pending_client_id confirmation step and calls confirm/reject RPCs", async () => {
    mockGetPendingClientId.mockResolvedValue({
      ok: true,
      pending: true,
      masked_client_id: "abc1...9xyz",
      expires_in_seconds: 120,
    });

    const showToast = vi.fn();
    render(<OAuthQrModal onClose={vi.fn()} showToast={showToast} />);

    await act(async () => {
      await flushMicrotasks();
    });

    expect(screen.getByTestId("oauth-qr-pending-client-id")).toBeTruthy();
    expect(screen.getByText(/abc1\.\.\.9xyz/)).toBeTruthy();

    await act(async () => {
      fireEvent.click(screen.getByTestId("oauth-qr-pending-confirm-btn"));
      await flushMicrotasks();
    });
    expect(mockConfirmPendingClientId).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId("oauth-qr-pending-client-id")).toBeNull();

    // Next poll shows another pending client ID; test Reject
    await act(async () => {
      vi.advanceTimersByTime(2000);
      await flushMicrotasks();
    });
    expect(screen.getByTestId("oauth-qr-pending-client-id")).toBeTruthy();

    await act(async () => {
      fireEvent.click(screen.getByTestId("oauth-qr-pending-reject-btn"));
      await flushMicrotasks();
    });
    expect(mockRejectPendingClientId).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId("oauth-qr-pending-client-id")).toBeNull();
  });

  it("catches startOAuth rejection, shows inline error with retry button, and triggers error toast", async () => {
    mockStartOAuth.mockRejectedValueOnce(new Error("Network offline"));

    const showToast = vi.fn();
    render(<OAuthQrModal onClose={vi.fn()} showToast={showToast} />);

    await act(async () => {
      await flushMicrotasks();
    });

    expect(screen.queryByTestId("mock-qr-svg")).toBeNull();
    expect(screen.getByTestId("oauth-qr-error")).toBeTruthy();
    expect(screen.getByText(/Network offline/)).toBeTruthy();
    expect(showToast).toHaveBeenCalledWith("Network offline");

    // Retry succeeds and renders safe QR code
    mockStartOAuth.mockResolvedValueOnce({
      ok: true,
      landing_url: "https://accounts.spotify.com/authorize?retry=1",
    });

    await act(async () => {
      fireEvent.click(screen.getByTestId("oauth-qr-retry-btn"));
      await flushMicrotasks();
    });

    expect(screen.queryByTestId("oauth-qr-error")).toBeNull();
    const qr = screen.getByTestId("mock-qr-svg");
    expect(qr.getAttribute("data-value")).toBe("https://accounts.spotify.com/authorize?retry=1");
  });

  it("shows short success toast, calls onSuccess, and closes on oauth_complete event", async () => {
    const onClose = vi.fn();
    const onSuccess = vi.fn();
    const showToast = vi.fn();

    render(
      <OAuthQrModal
        purpose="login"
        onClose={onClose}
        onSuccess={onSuccess}
        showToast={showToast}
      />,
    );

    await act(async () => {
      await flushMicrotasks();
    });

    expect(mockAddEventListener).toHaveBeenCalledWith("oauth_complete", expect.any(Function));

    await act(async () => {
      for (const cb of eventListeners.get("oauth_complete") ?? []) {
        cb();
      }
      await flushMicrotasks();
    });

    expect(showToast).toHaveBeenCalledWith("Spotify login complete.");
    expect(onSuccess).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("closes modal via fallback polling when oauth_complete event is missed", async () => {
    const onClose = vi.fn();
    const onSuccess = vi.fn();
    const showToast = vi.fn();

    render(
      <OAuthQrModal
        purpose="login"
        onClose={onClose}
        onSuccess={onSuccess}
        showToast={showToast}
      />,
    );

    await act(async () => {
      await flushMicrotasks();
    });

    mockGetAuthStatus.mockResolvedValue({
      authenticated: true,
      needs_reauth: false,
    });

    await act(async () => {
      vi.advanceTimersByTime(3000);
      await flushMicrotasks();
    });

    expect(mockGetAuthStatus).toHaveBeenCalled();
    expect(showToast).toHaveBeenCalledWith("Spotify login complete.");
    expect(onSuccess).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
