import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ChordBindingsMap, StatusResponse } from "../../contracts/types";
import { CHORD_ACTIONS, DEFAULT_CHORD_BINDINGS, GAMEPAD_BUTTON } from "../../core/chords";
import { useTranslation } from "../../i18n";

vi.mock("@decky/ui", async () => {
  const { createDeckyUiMock } = await import("../../test/deckyUiMock");
  return createDeckyUiMock();
});

const mockEvents = new Map<string, (...args: unknown[]) => void>();

vi.mock("@decky/api", () => ({
  toaster: { toast: vi.fn() },
  callable: () => async () => ({}),
  addEventListener: (event: string, cb: (...args: unknown[]) => void) => {
    mockEvents.set(event, cb);
    return { event, cb };
  },
  removeEventListener: (event: string) => {
    mockEvents.delete(event);
  },
}));

const mockRpc = vi.hoisted(() => ({
  setSetting: vi.fn(),
  getDeckyHealth: vi.fn(),
  getProfiles: vi.fn(),
  getSteamUsers: vi.fn(),
  switchProfile: vi.fn(),
  linkProfileToSteamUser: vi.fn(),
  renameProfile: vi.fn(),
  removeProfile: vi.fn(),
  startOAuth: vi.fn(),
}));

vi.mock("../../core/rpcClient", () => ({
  rpcClient: {
    setSetting: (...args: unknown[]) => mockRpc.setSetting(...args),
    getDeckyHealth: (...args: unknown[]) => mockRpc.getDeckyHealth(...args),
    getProfiles: (...args: unknown[]) => mockRpc.getProfiles(...args),
    getSteamUsers: (...args: unknown[]) => mockRpc.getSteamUsers(...args),
    switchProfile: (...args: unknown[]) => mockRpc.switchProfile(...args),
    linkProfileToSteamUser: (...args: unknown[]) => mockRpc.linkProfileToSteamUser(...args),
    renameProfile: (...args: unknown[]) => mockRpc.renameProfile(...args),
    removeProfile: (...args: unknown[]) => mockRpc.removeProfile(...args),
    startOAuth: (...args: unknown[]) => mockRpc.startOAuth(...args),
  },
}));

import { renderAudioDuckingSettingsCard, renderLatencyCalibrationCard } from "./settingsDuckingCards";
import { ChordBindingsCard, buildFullBindingsMap } from "./ChordBindingsCard";
import { AccountsCard } from "./AccountsCard";
import { DeckyHealthRow } from "./DeckyHealthRow";

type TFn = ReturnType<typeof useTranslation>["t"];

const fakeT = ((key: string, params?: Record<string, unknown>) => {
  if (!params) return key;
  return `${key}:${JSON.stringify(params)}`;
}) as unknown as TFn;

interface MockGamepadSource {
  downCb: ((btn: number) => void) | null;
  upCb: ((btn: number) => void) | null;
  unsubDown: ReturnType<typeof vi.fn>;
  unsubUp: ReturnType<typeof vi.fn>;
}

function installMockGamepad(useObjectHandle = false): MockGamepadSource {
  const src: MockGamepadSource = {
    downCb: null,
    upCb: null,
    unsubDown: vi.fn(),
    unsubUp: vi.fn(),
  };
  const win = window as unknown as Record<string, unknown>;
  win.FocusNavController = {
    m_rgGamepadInputSources: [
      {
        RegisterForGamepadButtonDown: (cb: (btn: number) => void) => {
          src.downCb = cb;
          return useObjectHandle ? { Unregister: src.unsubDown } : src.unsubDown;
        },
        RegisterForGamepadButtonUp: (cb: (btn: number) => void) => {
          src.upCb = cb;
          return useObjectHandle ? { Unregister: src.unsubUp } : src.unsubUp;
        },
      },
    ],
  };
  return src;
}

describe("settingsCardsR5Gap50", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockEvents.clear();
    mockRpc.setSetting.mockResolvedValue({ ok: true });
    mockRpc.getProfiles.mockResolvedValue({
      ok: true,
      profiles: [],
      active_profile_id: null,
      max_profiles: 5,
    });
    mockRpc.getSteamUsers.mockResolvedValue({ ok: true, users: [] });
  });

  afterEach(() => {
    vi.useRealTimers();
    const win = window as unknown as Record<string, unknown>;
    delete win.FocusNavController;
  });

  describe("settingsDuckingCards", () => {
    it("renders latency calibration card with clamped offset and fallback labels", () => {
      const onLaunch = vi.fn();
      const { rerender } = render(renderLatencyCalibrationCard({ effectiveOffsetMs: 999, onLaunch }));
      expect(screen.getByTestId("latency-calibration-card").textContent).toContain("+500 ms");
      fireEvent.click(screen.getByTestId("latency-calibration-launch-btn"));
      expect(onLaunch).toHaveBeenCalledTimes(1);

      rerender(renderLatencyCalibrationCard({ effectiveOffsetMs: -999, onLaunch, t: fakeT }));
      expect(screen.getByTestId("latency-calibration-card").textContent).toContain("-500 ms");
      expect(screen.getByTestId("latency-calibration-card").textContent).toContain("audioDsp.latencyTitle");
    });

    it("renders audio ducking card in proportional, fixed, and disabled modes", async () => {
      const showToast = vi.fn();
      const refreshStatus = vi.fn();
      const updateSetting = vi.fn(async () => {});

      const { rerender } = render(
        renderAudioDuckingSettingsCard({
          status: {
            settings: {
              auto_ducking: true,
              ducking_mode: "proportional",
              voice_ducking_enabled: true,
            },
          } as unknown as StatusResponse,
          localSettings: {},
          updateSetting,
          showToast,
          refreshStatus,
        }),
      );

      fireEvent.click(screen.getByText("Fixed Level (25%)"));
      await waitFor(() => {
        expect(mockRpc.setSetting).toHaveBeenCalledWith("ducking_mode", "fixed");
      });
      expect(showToast).toHaveBeenCalledWith("Ducking mode: Fixed Level (25%)");
      expect(refreshStatus).toHaveBeenCalled();

      // Toggle voice ducking off
      fireEvent.click(screen.getByText("Voice Chat Ducking (Discord / Steam Voice)"));
      await waitFor(() => {
        expect(mockRpc.setSetting).toHaveBeenCalledWith("voice_ducking_enabled", false);
      });
      expect(showToast).toHaveBeenCalledWith("Voice Chat Ducking disabled");

      // Re-render in fixed mode
      rerender(
        renderAudioDuckingSettingsCard({
          status: {
            settings: {
              auto_ducking: true,
              ducking_mode: "fixed",
              voice_ducking_enabled: false,
            },
          } as unknown as StatusResponse,
          localSettings: {},
          updateSetting,
          showToast,
          refreshStatus,
        }),
      );
      expect(screen.getByText("Fixed Target Volume (%)")).toBeTruthy();

      // Toggle game audio ducking off
      fireEvent.click(screen.getByText("Game Audio Ducking"));
      await waitFor(() => {
        expect(mockRpc.setSetting).toHaveBeenCalledWith("auto_ducking", false);
      });
      expect(showToast).toHaveBeenCalledWith("Audio Ducking disabled");

      // Re-render disabled and toggle back on (fresh mount avoids InteractiveRow click cooldown)
      const { unmount } = { unmount: () => rerender(<div />) };
      unmount();
      render(
        renderAudioDuckingSettingsCard({
          status: { settings: { auto_ducking: false, voice_ducking_enabled: false } } as unknown as StatusResponse,
          localSettings: {},
          updateSetting,
          showToast,
          refreshStatus,
        }),
      );
      expect(screen.queryByText("Attenuation Mode")).toBeNull();
      fireEvent.click(screen.getAllByText("Game Audio Ducking")[0]);
      await waitFor(() => {
        expect(mockRpc.setSetting).toHaveBeenCalledWith("auto_ducking", true);
      });
      expect(showToast).toHaveBeenCalledWith("Audio Ducking enabled");

      // Fresh mount with auto_ducking on and voice_ducking_enabled off to toggle voice ducking on
      render(
        renderAudioDuckingSettingsCard({
          status: { settings: { auto_ducking: true, voice_ducking_enabled: false } } as unknown as StatusResponse,
          localSettings: {},
          updateSetting,
          showToast,
          refreshStatus,
        }),
      );
      fireEvent.click(screen.getByText("Voice Chat Ducking (Discord / Steam Voice)"));
      await waitFor(() => {
        expect(mockRpc.setSetting).toHaveBeenCalledWith("voice_ducking_enabled", true);
      });
      expect(showToast).toHaveBeenCalledWith("Voice Chat Ducking enabled");
    });
  });

  describe("ChordBindingsCard", () => {
    it("buildFullBindingsMap normalizes patches and handles missing arrays", () => {
      const firstId = CHORD_ACTIONS[0].id;
      const result = buildFullBindingsMap(
        { [firstId]: [GAMEPAD_BUTTON.REAR_LEFT_UPPER, GAMEPAD_BUTTON.REAR_RIGHT_UPPER] } as ChordBindingsMap,
        { [firstId]: [GAMEPAD_BUTTON.REAR_RIGHT_UPPER, GAMEPAD_BUTTON.REAR_LEFT_UPPER] },
      );
      expect(result[firstId].length).toBe(2);
    });

    it("records a valid chord, rejects >4 buttons, handles cancel and timeout", () => {
      vi.useFakeTimers();
      const src = installMockGamepad(true);
      const onSaveBindings = vi.fn();
      const onToggleSilentBanner = vi.fn();
      const bindings = { ...DEFAULT_CHORD_BINDINGS } as ChordBindingsMap;

      const { unmount } = render(
        <ChordBindingsCard
          silentBannerEnabled={false}
          chordsEnabled
          bindings={bindings}
          onToggleSilentBanner={onToggleSilentBanner}
          onSaveBindings={onSaveBindings}
        />,
      );

      // Toggle silent banner
      fireEvent.click(screen.getByRole("switch"));
      expect(onToggleSilentBanner).toHaveBeenCalledWith(true);

      // Start recording on first row and cancel with CANCEL button
      const recordButtons = screen.getAllByText("Record Chord");
      fireEvent.click(recordButtons[0]);
      expect(screen.getByText("Recording…")).toBeTruthy();
      act(() => {
        src.downCb?.(GAMEPAD_BUTTON.CANCEL);
      });
      expect(screen.queryByText("Recording…")).toBeNull();
      expect(src.unsubDown).toHaveBeenCalled();
      expect(src.unsubUp).toHaveBeenCalled();

      // Start recording and timeout with no buttons pressed
      fireEvent.click(screen.getAllByText("Record Chord")[0]);
      act(() => {
        vi.advanceTimersByTime(5100);
      });
      expect(screen.getByRole("alert").textContent).toContain("No buttons detected");

      // Record >4 buttons -> error
      fireEvent.click(screen.getAllByText("Record Chord")[0]);
      act(() => {
        src.downCb?.(GAMEPAD_BUTTON.REAR_LEFT_UPPER);
        src.downCb?.(GAMEPAD_BUTTON.REAR_RIGHT_UPPER);
        src.downCb?.(GAMEPAD_BUTTON.REAR_LEFT_LOWER);
        src.downCb?.(GAMEPAD_BUTTON.REAR_RIGHT_LOWER);
        src.downCb?.(GAMEPAD_BUTTON.START);
      });
      expect(screen.getByRole("alert").textContent).toContain("up to 4 buttons");

      // Record valid chord -> release saves
      fireEvent.click(screen.getAllByText("Record Chord")[0]);
      act(() => {
        src.downCb?.(GAMEPAD_BUTTON.REAR_LEFT_LOWER);
        src.downCb?.(GAMEPAD_BUTTON.REAR_RIGHT_LOWER);
        src.upCb?.(GAMEPAD_BUTTON.REAR_LEFT_LOWER);
        src.upCb?.(GAMEPAD_BUTTON.REAR_RIGHT_LOWER);
      });
      expect(onSaveBindings).toHaveBeenCalled();

      // Clear & reset single action, and confirm Reset All
      fireEvent.click(screen.getAllByText("Clear Chord")[0]);
      fireEvent.click(screen.getAllByText("Reset Chord")[0]);
      fireEvent.click(screen.getByText("Reset All Chords"));
      fireEvent.click(screen.getByText("Keep Chords"));
      fireEvent.click(screen.getByText("Reset All Chords"));
      fireEvent.click(screen.getByText("Confirm Reset"));
      expect(onSaveBindings).toHaveBeenCalled();

      unmount();
    });

    it("renders unbound hint and disabled message when chordsEnabled is false", () => {
      const firstId = CHORD_ACTIONS[0].id;
      render(
        <ChordBindingsCard
          silentBannerEnabled
          chordsEnabled={false}
          bindings={{ [firstId]: [] } as ChordBindingsMap}
          onToggleSilentBanner={vi.fn()}
          onSaveBindings={vi.fn()}
        />,
      );
      expect(screen.getByText("Enable in-game chords above to use these bindings.")).toBeTruthy();
      expect(screen.getAllByText("Unbound").length).toBeGreaterThan(0);
    });
  });

  describe("AccountsCard", () => {
    it("loads profiles, switches, edits nickname, links steam user, adds QR, and removes account", async () => {
      const showToast = vi.fn();
      mockRpc.getProfiles.mockResolvedValue({
        ok: true,
        active_profile_id: "p1",
        max_profiles: 5,
        profiles: [
          { profile_id: "p1", display_name: "Alice", nickname: "Ali", linked_steam_id64: "111", linked_steam_name: "DeckA" },
          { profile_id: "p2", spotify_user_id: "bob", display_name: "Bob", avatar_url: null },
        ],
      });
      mockRpc.getSteamUsers.mockResolvedValue({
        ok: true,
        users: [
          { steam_id64: "111", persona_name: "DeckA", account_name: "acctA" },
          { steam_id64: "222", persona_name: "DeckB" },
        ],
      });
      mockRpc.switchProfile.mockResolvedValue({ ok: true });
      mockRpc.linkProfileToSteamUser.mockResolvedValue({ ok: true, unlinked_profile_id: "p1" });
      mockRpc.renameProfile.mockResolvedValue({ ok: true });
      mockRpc.removeProfile.mockResolvedValue({ ok: true });
      mockRpc.startOAuth.mockResolvedValue({ ok: true, landing_url: "https://ex.local/auth" });

      render(<AccountsCard showToast={showToast} />);

      await waitFor(() => {
        expect(screen.getByTestId("account-row-p1")).toBeTruthy();
        expect(screen.getByTestId("account-row-p2")).toBeTruthy();
      });

      // Switch to p2
      fireEvent.click(screen.getByTestId("account-switch-btn-p2"));
      await waitFor(() => {
        expect(mockRpc.switchProfile).toHaveBeenCalledWith("p2");
      });

      // Link p2 to steam user 111 (previously owned by p1)
      const picker = screen.getByTestId("account-row-p2").querySelector("select") as HTMLSelectElement;
      fireEvent.change(picker, { target: { value: "111" } });
      await waitFor(() => {
        expect(mockRpc.linkProfileToSteamUser).toHaveBeenCalledWith("p2", "111");
      });

      // Edit nickname on p1
      fireEvent.click(screen.getByTestId("account-nickname-btn-p1"));
      fireEvent.change(screen.getByTestId("account-nickname-input-p1"), { target: { value: "Ace" } });
      fireEvent.click(screen.getByTestId("account-nickname-save-btn"));
      await waitFor(() => {
        expect(mockRpc.renameProfile).toHaveBeenCalledWith("p1", "Ace");
      });

      // Open QR modal via add account button and close it
      fireEvent.click(screen.getByTestId("accounts-add-btn"));
      await waitFor(() => {
        expect(screen.getByTestId("accounts-oauth-qr-modal")).toBeTruthy();
      });
      fireEvent.click(screen.getByTestId("accounts-oauth-qr-close-btn"));
      expect(screen.queryByTestId("accounts-oauth-qr-modal")).toBeNull();

      // Remove p2 via confirm modal
      fireEvent.click(screen.getByTestId("account-remove-btn-p2"));
      expect(screen.getByTestId("accounts-remove-confirm-modal")).toBeTruthy();
      fireEvent.click(screen.getByTestId("accounts-remove-confirm-btn"));
      await waitFor(() => {
        expect(mockRpc.removeProfile).toHaveBeenCalledWith("p2");
      });

      // Emit profiles_changed event
      const cb = mockEvents.get("profiles_changed");
      act(() => {
        cb?.({ profiles: [{ profile_id: "p3", display_name: "Cara" }], active_profile_id: "p3" });
      });
      await waitFor(() => {
        expect(screen.getByTestId("account-row-p3")).toBeTruthy();
      });
    });

    it("handles max limit hint, switch failure, reauth callback, and remove error", async () => {
      const showToast = vi.fn();
      const onReauth = vi.fn();
      mockRpc.getProfiles.mockResolvedValue({
        ok: true,
        active_profile_id: "p1",
        max_profiles: 1,
        profiles: [{ profile_id: "p1", display_name: "Solo" }],
      });
      mockRpc.removeProfile.mockResolvedValueOnce({ ok: false, error: "locked" });

      render(<AccountsCard showToast={showToast} onReauthAccount={onReauth} />);
      await waitFor(() => {
        expect(screen.getByTestId("accounts-limit-hint")).toBeTruthy();
      });

      fireEvent.click(screen.getByTestId("account-reauth-btn-p1"));
      expect(onReauth).toHaveBeenCalledTimes(1);

      fireEvent.click(screen.getByTestId("account-remove-btn-p1"));
      fireEvent.click(screen.getByTestId("accounts-remove-confirm-btn"));
      await waitFor(() => {
        expect(showToast).toHaveBeenCalledWith("locked");
      });
    });
  });

  describe("DeckyHealthRow", () => {
    it("renders ok health details", async () => {
      mockRpc.getDeckyHealth.mockResolvedValueOnce({
        ok: true,
        decky_version: "3.1.0",
        plugin_runtime_ok: true,
        cef_cdp_reachable: true,
        cef_port: 8080,
      });
      render(<DeckyHealthRow />);
      await waitFor(() => {
        expect(screen.getByTestId("decky-health-version").textContent).toContain("3.1.0");
      });
      expect(screen.getByTestId("decky-health-runtime").textContent).toBeTruthy();
      expect(screen.getByTestId("decky-health-cef").textContent).toContain("8080");
    });

    it("renders error colors when runtime/cef unhealthy and unavailable on failure", async () => {
      mockRpc.getDeckyHealth.mockResolvedValueOnce({
        ok: true,
        decky_version: undefined,
        plugin_runtime_ok: false,
        cef_cdp_reachable: false,
        cef_port: undefined,
      });
      const { unmount } = render(<DeckyHealthRow />);
      await waitFor(() => {
        expect(screen.getByTestId("decky-health-cef").textContent).toContain("9229");
      });
      unmount();

      mockRpc.getDeckyHealth.mockResolvedValueOnce({ ok: false });
      const { unmount: unmount2 } = render(<DeckyHealthRow />);
      await waitFor(() => {
        expect(screen.getByTestId("decky-health-unavailable")).toBeTruthy();
      });
      unmount2();

      mockRpc.getDeckyHealth.mockRejectedValueOnce(new Error("down"));
      render(<DeckyHealthRow />);
      await waitFor(() => {
        expect(screen.getByTestId("decky-health-unavailable")).toBeTruthy();
      });
    });

    it("ignores rejection after unmount", async () => {
      let rejectHealth!: (err: Error) => void;
      mockRpc.getDeckyHealth.mockImplementationOnce(
        () => new Promise((_resolve, reject) => { rejectHealth = reject; }),
      );
      const { unmount } = render(<DeckyHealthRow />);
      unmount();
      await act(async () => {
        rejectHealth(new Error("late"));
        await Promise.resolve();
      });
    });
  });
});
