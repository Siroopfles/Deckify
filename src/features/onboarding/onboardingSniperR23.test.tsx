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
    getSpotifyFlatpakStatus: (...args: unknown[]) => mockGetSpotifyFlatpakStatus(...args),
    startSpotifyFlatpakInstall: (...args: unknown[]) => mockStartSpotifyFlatpakInstall(...args),
    cancelSpotifyFlatpakInstall: (...args: unknown[]) => mockCancelSpotifyFlatpakInstall(...args),
  },
}));

import { OnboardingWizardModal, OnboardingWizardModalProps } from "./OnboardingWizardModal";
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

describe("OnboardingWizardModal sniper R23", () => {
  beforeEach(() => {
    setUiLanguage("en");
    capturedEventHandlers = {};
    mockSetSetting.mockReset().mockResolvedValue({ ok: true });
    mockSetVolume.mockReset().mockResolvedValue({ ok: true });
    mockStartOAuth.mockReset().mockResolvedValue({ ok: true });
    mockGetSpotifyFlatpakStatus.mockReset().mockResolvedValue({
      ok: true,
      installed: true,
      flatpak_available: true,
    });
    mockStartSpotifyFlatpakInstall.mockReset().mockResolvedValue({ ok: true });
    mockCancelSpotifyFlatpakInstall.mockReset().mockResolvedValue({ ok: true });
    mockAddEventListener.mockClear();
    mockRemoveEventListener.mockClear();
  });

  it("handles flatpak_install_progress arriving before initial status resolves (prev ?? {})", async () => {
    let resolveInitial!: (val: unknown) => void;
    mockGetSpotifyFlatpakStatus.mockImplementationOnce(
      () => new Promise((resolve) => { resolveInitial = resolve; }),
    );

    render(<OnboardingWizardModal {...makeProps()} />);

    // Advance to step 3 (Engine) where flatpak installer is shown
    fireEvent.click(screen.getByTestId("onboarding-next-btn"));
    fireEvent.click(screen.getByTestId("onboarding-next-btn"));

    // Emit progress event while flatpakStatus state is still null
    act(() => {
      capturedEventHandlers["flatpak_install_progress"]?.({
        installed: false,
        flatpak_available: true,
        state: "installing",
        step: "Downloading runtime",
        percent: 42,
        speed: "12 MB/s",
      });
    });

    await waitFor(() => {
      expect(screen.getByTestId("onboarding-flatpak-installer")).toBeTruthy();
      expect(screen.getByTestId("onboarding-flatpak-progress-step").textContent).toBe("Downloading runtime");
      expect(screen.getByTestId("onboarding-flatpak-progress-meta").textContent).toContain("42%");
    });

    // Resolve initial status promise cleanly
    await act(async () => {
      resolveInitial({
        installed: false,
        flatpak_available: true,
        state: "installing",
        step: "Downloading runtime",
        percent: 45,
      });
    });
  });

  it("toggles dynamic glow ON from false (accent_theme dynamic branch)", () => {
    render(<OnboardingWizardModal {...makeProps({ initialDynamicGlow: false })} />);

    const toggle = screen.getByTestId("onboarding-dynamic-glow-toggle");
    expect(toggle.textContent).toContain("OFF");

    fireEvent.click(toggle);

    expect(toggle.textContent).toContain("ON");
    expect(mockSetSetting).toHaveBeenCalledWith("accent_theme", "dynamic");
  });

  it("swallows setSetting rejection when selecting engine on step 3", async () => {
    mockSetSetting.mockRejectedValueOnce(new Error("rpc down"));

    render(<OnboardingWizardModal {...makeProps({ initialEngine: "librespot" })} />);

    // Navigate to step 3 (Engine)
    fireEvent.click(screen.getByTestId("onboarding-next-btn"));
    fireEvent.click(screen.getByTestId("onboarding-next-btn"));

    await act(async () => {
      fireEvent.click(screen.getByTestId("onboarding-engine-spotify_client"));
    });

    expect(mockSetSetting).toHaveBeenCalledWith("audio_backend", "spotify_client");
  });
});
