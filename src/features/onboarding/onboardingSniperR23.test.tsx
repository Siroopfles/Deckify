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
    expect(mockSetSetting).toHaveBeenCalledWith("accent_theme", "dynamic_album");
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

  it("ignores initial and completed flatpak status responses when cancelled or non-object", async () => {
    let resolveInitial!: (val: unknown) => void;
    let resolveCompleted!: (val: unknown) => void;
    mockGetSpotifyFlatpakStatus
      .mockImplementationOnce(() => new Promise((resolve) => { resolveInitial = resolve; }))
      .mockImplementationOnce(() => new Promise((resolve) => { resolveCompleted = resolve; }));

    const { unmount } = render(<OnboardingWizardModal {...makeProps()} />);

    act(() => {
      capturedEventHandlers["flatpak_install_progress"]?.({
        installed: false,
        flatpak_available: true,
        state: "completed",
        percent: 100,
      });
    });

    unmount();

    await act(async () => {
      resolveInitial({ installed: false, flatpak_available: true });
      resolveCompleted({ installed: true, flatpak_available: true });
    });

    // Non-object responses while mounted are also ignored
    mockGetSpotifyFlatpakStatus
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce("invalid");

    render(<OnboardingWizardModal {...makeProps()} />);
    fireEvent.click(screen.getByTestId("onboarding-next-btn"));
    fireEvent.click(screen.getByTestId("onboarding-next-btn"));

    await act(async () => {
      capturedEventHandlers["flatpak_install_progress"]?.({
        installed: false,
        flatpak_available: true,
        state: "completed",
        percent: 100,
      });
    });

    expect(screen.getByTestId("onboarding-flatpak-installer")).toBeTruthy();
  });

  it("navigates forward and back across steps cleanly", () => {
    render(<OnboardingWizardModal {...makeProps()} />);
    expect(screen.getByTestId("onboarding-step-label").textContent).toContain("1");

    fireEvent.click(screen.getByTestId("onboarding-next-btn"));
    fireEvent.click(screen.getByTestId("onboarding-next-btn"));
    fireEvent.click(screen.getByTestId("onboarding-next-btn"));
    expect(screen.getByTestId("onboarding-step-label").textContent).toContain("4");
    expect(screen.queryByTestId("onboarding-next-btn")).toBeNull();

    fireEvent.click(screen.getByTestId("onboarding-back-btn"));
    fireEvent.click(screen.getByTestId("onboarding-back-btn"));
    fireEvent.click(screen.getByTestId("onboarding-back-btn"));
    expect(screen.getByTestId("onboarding-step-label").textContent).toContain("1");
    expect(screen.queryByTestId("onboarding-back-btn")).toBeNull();
  });

  it("ignores repeated skip and finish clicks while saving is in progress", async () => {
    let resolveSkip!: (val: unknown) => void;
    mockSetSetting.mockImplementationOnce(
      () => new Promise((resolve) => { resolveSkip = resolve; }),
    );
    const onCloseSkip = vi.fn();
    const { unmount } = render(<OnboardingWizardModal {...makeProps({ onClose: onCloseSkip })} />);

    const skipBtn = screen.getByTestId("onboarding-skip-btn");
    fireEvent.click(skipBtn);
    fireEvent.click(skipBtn);

    await act(async () => {
      resolveSkip({ ok: true });
    });

    expect(mockSetSetting).toHaveBeenCalledTimes(1);
    expect(onCloseSkip).toHaveBeenCalledTimes(1);
    unmount();

    mockSetSetting.mockReset();
    const finishResolvers: Array<(val: unknown) => void> = [];
    mockSetSetting.mockImplementation(
      () => new Promise((resolve) => { finishResolvers.push(resolve); }),
    );
    const onCloseFinish = vi.fn();
    render(<OnboardingWizardModal {...makeProps({ onClose: onCloseFinish })} />);
    fireEvent.click(screen.getByTestId("onboarding-next-btn"));
    fireEvent.click(screen.getByTestId("onboarding-next-btn"));
    fireEvent.click(screen.getByTestId("onboarding-next-btn"));

    const finishBtn = screen.getByTestId("onboarding-finish-btn");
    fireEvent.click(finishBtn);
    const callsAfterFirst = mockSetSetting.mock.calls.length;
    fireEvent.click(finishBtn);
    expect(mockSetSetting.mock.calls.length).toBe(callsAfterFirst);

    await act(async () => {
      while (finishResolvers.length > 0) {
        finishResolvers.shift()?.({ ok: true });
        await Promise.resolve();
      }
    });
    await act(async () => {
      while (finishResolvers.length > 0) {
        finishResolvers.shift()?.({ ok: true });
        await Promise.resolve();
      }
    });

    await waitFor(() => {
      expect(onCloseFinish).toHaveBeenCalledTimes(1);
    });
  });
});
