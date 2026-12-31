import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";

const mockSetSetting = vi.fn();
const mockSetVolume = vi.fn();
const mockStartOAuth = vi.fn();
const mockGetSpotifyFlatpakStatus = vi.fn();
const mockStartSpotifyFlatpakInstall = vi.fn();
const mockCancelSpotifyFlatpakInstall = vi.fn();
let capturedEventHandlers: Record<string, (payload: unknown) => void> = {};
const mockAddEventListener = vi.fn((event: string, cb: (payload: unknown) => void) => {
  capturedEventHandlers[event] = cb;
  return `listener-${event}`;
});
const mockRemoveEventListener = vi.fn();

vi.mock("@decky/api", () => ({
  addEventListener: (...args: unknown[]) => (mockAddEventListener as (...a: unknown[]) => unknown)(...args),
  removeEventListener: (...args: unknown[]) => (mockRemoveEventListener as (...a: unknown[]) => unknown)(...args),
}));

vi.mock("@decky/ui", async () => {
  const { createDeckyUiMock } = await import("../../test/deckyUiMock");
  return createDeckyUiMock();
});

vi.mock("../../core/rpcClient", () => ({
  rpcClient: {
    setSetting: (...args: unknown[]) => mockSetSetting(...args),
    setVolume: (...args: unknown[]) => mockSetVolume(...args),
    startOAuth: (...args: unknown[]) => mockStartOAuth(...args),
    getPendingClientId: vi.fn().mockResolvedValue({ ok: true, pending: false }),
    getAuthStatus: vi.fn().mockResolvedValue({ authenticated: false, needs_reauth: false }),
    getSpotifyFlatpakStatus: (...args: unknown[]) => mockGetSpotifyFlatpakStatus(...args),
    startSpotifyFlatpakInstall: (...args: unknown[]) => mockStartSpotifyFlatpakInstall(...args),
    cancelSpotifyFlatpakInstall: (...args: unknown[]) => mockCancelSpotifyFlatpakInstall(...args),
  },
}));

import {
  OnboardingWizardModal,
  OnboardingWizardModalProps,
  clampVolumePercent,
} from "./OnboardingWizardModal";
import { setUiLanguage } from "../../i18n";

function makeProps(overrides: Partial<OnboardingWizardModalProps> = {}): OnboardingWizardModalProps {
  return {
    isAuthenticated: false,
    onClose: vi.fn(),
    onCompleted: vi.fn(),
    showToast: vi.fn(),
    ...overrides,
  };
}

describe("OnboardingWizardModal", () => {
  beforeEach(() => {
    setUiLanguage("en");
    mockSetSetting.mockReset().mockResolvedValue({ ok: true });
    mockSetVolume.mockReset().mockResolvedValue({ ok: true });
    mockStartOAuth.mockReset().mockResolvedValue({ ok: true });
    capturedEventHandlers = {};
    mockAddEventListener.mockClear();
    mockRemoveEventListener.mockClear();
    mockGetSpotifyFlatpakStatus.mockReset().mockResolvedValue({
      ok: true,
      installed: true,
      scope: "user",
      flatpak_available: true,
      state: "idle",
      running: false,
    });
    mockStartSpotifyFlatpakInstall.mockReset().mockResolvedValue({ ok: true });
    mockCancelSpotifyFlatpakInstall.mockReset().mockResolvedValue({ ok: true });
  });

  it("renders Step 1 (Language & Theme) with step indicator, Skip for now, and Next", () => {
    render(<OnboardingWizardModal {...makeProps()} />);
    expect(screen.getByTestId("onboarding-step-label").textContent).toContain("Step 1 of 4");
    expect(screen.getByTestId("onboarding-step-label").textContent).toContain("Language & Theme");
    expect(screen.getByTestId("onboarding-skip-btn")).not.toBeNull();
    expect(screen.getByTestId("onboarding-next-btn")).not.toBeNull();
    expect(screen.queryByTestId("onboarding-back-btn")).toBeNull();
    expect(screen.queryByTestId("onboarding-finish-btn")).toBeNull();
  });

  it("persists onboarding_completed=true and closes when clicking Skip for now", async () => {
    const props = makeProps();
    render(<OnboardingWizardModal {...props} />);
    fireEvent.click(screen.getByTestId("onboarding-skip-btn"));
    await waitFor(() => {
      expect(mockSetSetting).toHaveBeenCalledWith("onboarding_completed", true);
      expect(props.onCompleted).toHaveBeenCalledTimes(1);
      expect(props.onClose).toHaveBeenCalledTimes(1);
    });
  });

  it("steps through 1 -> 2 -> 3 -> 4 and persists onboarding_completed=true on Finish", async () => {
    const props = makeProps({ isAuthenticated: true });
    render(<OnboardingWizardModal {...props} />);

    fireEvent.click(screen.getByTestId("onboarding-next-btn"));
    expect(screen.getByTestId("onboarding-step-label").textContent).toContain("Step 2 of 4");
    expect(screen.getByTestId("onboarding-authenticated-badge")).not.toBeNull();

    fireEvent.click(screen.getByTestId("onboarding-next-btn"));
    expect(screen.getByTestId("onboarding-step-label").textContent).toContain("Step 3 of 4");

    fireEvent.click(screen.getByTestId("onboarding-next-btn"));
    expect(screen.getByTestId("onboarding-step-label").textContent).toContain("Step 4 of 4");
    expect(screen.getByTestId("onboarding-finish-btn")).not.toBeNull();

    fireEvent.click(screen.getByTestId("onboarding-finish-btn"));
    await waitFor(() => {
      expect(mockSetSetting).toHaveBeenCalledWith("onboarding_completed", true);
      expect(props.showToast).toHaveBeenCalledTimes(1);
      expect(props.onCompleted).toHaveBeenCalledTimes(1);
      expect(props.onClose).toHaveBeenCalledTimes(1);
    });
  });

  it("persists engine choice on Step 3 and audio defaults (volume, quality, ducking) on Step 4", () => {
    render(<OnboardingWizardModal {...makeProps({ initialVolume: 60 })} />);

    fireEvent.click(screen.getByTestId("onboarding-locale-nl"));
    expect(mockSetSetting).toHaveBeenCalledWith("ui_language", "nl");

    fireEvent.click(screen.getByTestId("onboarding-dynamic-glow-toggle"));
    expect(mockSetSetting).toHaveBeenCalledWith("accent_theme", "spotify_green");

    fireEvent.click(screen.getByTestId("onboarding-next-btn"));
    fireEvent.click(screen.getByTestId("onboarding-next-btn"));

    fireEvent.click(screen.getByTestId("onboarding-engine-spotify_client"));
    expect(mockSetSetting).toHaveBeenCalledWith("audio_backend", "spotify_client");

    fireEvent.click(screen.getByTestId("onboarding-next-btn"));
    fireEvent.click(screen.getByTestId("onboarding-volume-up"));
    expect(mockSetVolume).toHaveBeenCalledWith(70);

    fireEvent.click(screen.getByTestId("onboarding-quality-lossless"));
    expect(mockSetSetting).toHaveBeenCalledWith("audio_quality", "lossless");

    fireEvent.click(screen.getByTestId("onboarding-ducking-toggle"));
    expect(mockSetSetting).toHaveBeenCalledWith("auto_ducking", false);
  });

  it("clamps volume percentages cleanly between 0 and 100", () => {
    expect(clampVolumePercent(-20)).toBe(0);
    expect(clampVolumePercent(145)).toBe(100);
    expect(clampVolumePercent(52.6)).toBe(53);
    expect(clampVolumePercent(Number.NaN)).toBe(70);
  });

  it("shows 1-click Spotify Flatpak installer on Step 3 when missing, updates progress, and cancels", async () => {
    mockGetSpotifyFlatpakStatus.mockResolvedValue({
      ok: true,
      installed: false,
      scope: "none",
      flatpak_available: true,
      state: "idle",
      running: false,
    });
    const { container } = render(<OnboardingWizardModal {...makeProps()} />);

    await waitFor(() => {
      expect(mockGetSpotifyFlatpakStatus).toHaveBeenCalled();
    });

    fireEvent.click(screen.getByTestId("onboarding-next-btn"));
    fireEvent.click(screen.getByTestId("onboarding-next-btn"));

    expect(screen.getByTestId("onboarding-flatpak-installer")).not.toBeNull();
    expect(screen.getByTestId("onboarding-flatpak-install-btn")).not.toBeNull();
    expect(container.querySelectorAll('[flow-children="row"]')).toHaveLength(0);

    act(() => {
      capturedEventHandlers.flatpak_install_progress?.({
        state: "installing",
        step: "Downloading",
        percent: 42,
        speed: "8.4 MB/s",
        running: true,
        installed: false,
        flatpak_available: true,
      });
    });

    expect(screen.getByTestId("onboarding-flatpak-progress-step").textContent).toContain("Downloading");
    expect(screen.getByTestId("onboarding-flatpak-progress-meta").textContent).toContain("42%");
    expect(screen.getByTestId("onboarding-flatpak-progress-meta").textContent).toContain("8.4 MB/s");

    fireEvent.click(screen.getByTestId("onboarding-flatpak-cancel-btn"));
    await waitFor(() => {
      expect(mockCancelSpotifyFlatpakInstall).toHaveBeenCalledTimes(1);
    });
  });

  it("hides 1-click Spotify Flatpak installer on Step 3 when already installed", async () => {
    render(<OnboardingWizardModal {...makeProps()} />);
    await waitFor(() => {
      expect(mockGetSpotifyFlatpakStatus).toHaveBeenCalled();
    });
    fireEvent.click(screen.getByTestId("onboarding-next-btn"));
    fireEvent.click(screen.getByTestId("onboarding-next-btn"));
    expect(screen.queryByTestId("onboarding-flatpak-installer")).toBeNull();
  });

  it("moves initial focus inside wizard, handles Escape, and restores focus on unmount (FE-FEAT-06)", async () => {
    const prevBtn = document.createElement("button");
    document.body.appendChild(prevBtn);
    prevBtn.focus();
    expect(document.activeElement).toBe(prevBtn);

    const props = makeProps();
    const { unmount } = render(<OnboardingWizardModal {...props} />);

    await waitFor(() => {
      expect(screen.getByTestId("onboarding-wizard-card").contains(document.activeElement)).toBe(true);
    });

    fireEvent.keyDown(window, { key: "Escape" });
    expect(props.onClose).toHaveBeenCalledTimes(1);

    unmount();
    expect(document.activeElement).toBe(prevBtn);
    prevBtn.remove();
  });

  it("opens shared OAuthQrModal when clicking login on Step 2 without onStartLogin (AUTH-06)", async () => {
    mockStartOAuth.mockResolvedValueOnce({ ok: true, landing_url: "https://accounts.spotify.com/login" });
    render(<OnboardingWizardModal {...makeProps({ isAuthenticated: false })} />);

    fireEvent.click(screen.getByTestId("onboarding-next-btn"));
    fireEvent.click(screen.getByTestId("onboarding-login-btn"));

    await waitFor(() => {
      expect(screen.getByTestId("oauth-qr-modal")).not.toBeNull();
    });
    expect(mockStartOAuth).toHaveBeenCalledWith("qr", "login");
  });
});
