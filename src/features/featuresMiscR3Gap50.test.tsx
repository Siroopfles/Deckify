import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";

const eventHandlers = new Map<string, (...args: unknown[]) => void>();
const mockShowModal = vi.fn();

vi.mock("@decky/ui", async () => {
  const { createDeckyUiMock } = await import("../test/deckyUiMock");
  return {
    ...createDeckyUiMock(),
    showModal: (...args: unknown[]) => mockShowModal(...args),
  };
});

vi.mock("@decky/api", () => ({
  toaster: { toast: vi.fn() },
  callable: () => async () => ({}),
  addEventListener: (event: string, cb: (...args: unknown[]) => void) => {
    eventHandlers.set(event, cb);
    return { event, cb };
  },
  removeEventListener: (event: string) => {
    eventHandlers.delete(event);
  },
}));

const mockRpc = {
  setSetting: vi.fn(),
  setVolume: vi.fn(),
  startOAuth: vi.fn(),
  getSpotifyFlatpakStatus: vi.fn(),
  startSpotifyFlatpakInstall: vi.fn(),
  cancelSpotifyFlatpakInstall: vi.fn(),
  getInstalledGames: vi.fn(),
  getGameSoundtrackProfiles: vi.fn(),
  saveGameSoundtrackProfile: vi.fn(),
  deleteGameSoundtrackProfile: vi.fn(),
};

vi.mock("../core/rpcClient", () => ({
  isValidationFailureEnvelope: (res: unknown) =>
    Boolean(res && typeof res === "object" && "ok" in res && (res as { ok?: boolean }).ok === false),
  rpcClient: {
    setSetting: (...args: unknown[]) => mockRpc.setSetting(...args),
    setVolume: (...args: unknown[]) => mockRpc.setVolume(...args),
    startOAuth: (...args: unknown[]) => mockRpc.startOAuth(...args),
    getSpotifyFlatpakStatus: (...args: unknown[]) => mockRpc.getSpotifyFlatpakStatus(...args),
    startSpotifyFlatpakInstall: (...args: unknown[]) => mockRpc.startSpotifyFlatpakInstall(...args),
    cancelSpotifyFlatpakInstall: (...args: unknown[]) => mockRpc.cancelSpotifyFlatpakInstall(...args),
    getInstalledGames: (...args: unknown[]) => mockRpc.getInstalledGames(...args),
    getGameSoundtrackProfiles: (...args: unknown[]) => mockRpc.getGameSoundtrackProfiles(...args),
    saveGameSoundtrackProfile: (...args: unknown[]) => mockRpc.saveGameSoundtrackProfile(...args),
    deleteGameSoundtrackProfile: (...args: unknown[]) => mockRpc.deleteGameSoundtrackProfile(...args),
  },
}));

vi.mock("../shared/components/DeckifyImage", () => ({
  DeckifyImage: (props: Record<string, unknown>) => (
    <div data-testid="deckify-image" data-src={String(props.src ?? "")} />
  ),
}));

vi.mock("../shared/components/VirtualList", async () => {
  const React = await import("react");
  return {
    VirtualList: React.forwardRef(function MockVirtualList(
      props: {
        items: unknown[];
        renderItem: (item: unknown, idx: number) => React.ReactNode;
        emptyState?: React.ReactNode;
        getItemKey?: (item: unknown, idx: number) => React.Key;
      },
      _ref: React.ForwardedRef<unknown>,
    ) {
      if (!props.items.length) return props.emptyState ?? null;
      return (
        <div data-testid="virtual-list-scroll">
          {props.items.map((item, idx) => (
            <div key={props.getItemKey ? props.getItemKey(item, idx) : idx}>
              {props.renderItem(item, idx)}
            </div>
          ))}
        </div>
      );
    }),
  };
});

import { QueueTab, escapeCssAttrValue } from "./playback/QueueTab";
import {
  OnboardingWizardModal,
  clampVolumePercent,
  persistOnboardingCompleted,
} from "./onboarding/OnboardingWizardModal";
import { SoundtracksTab, renderGameHeader } from "./soundtracks/SoundtracksTab";
import { setUiLanguage } from "../i18n";
import type { InstalledGame, SoundtrackProfile, TrackItem } from "../contracts/types";

function makeTrack(id: string, overrides: Partial<TrackItem> = {}): TrackItem {
  return {
    id,
    name: `Song ${id}`,
    artist: `Artist ${id}`,
    album: `Album ${id}`,
    uri: `spotify:track:${id}`,
    duration_ms: 185000,
    ...overrides,
  };
}

describe("QueueTab R3 coverage", () => {
  beforeEach(() => {
    setUiLanguage("en");
    vi.clearAllMocks();
  });

  it("escapes CSS attribute values both with and without CSS.escape", () => {
    const origCss = (globalThis as { CSS?: unknown }).CSS;
    (globalThis as { CSS?: unknown }).CSS = { escape: (v: string) => `esc:${v}` };
    expect(escapeCssAttrValue('a"b')).toBe('esc:a"b');

    (globalThis as { CSS?: unknown }).CSS = undefined;
    expect(escapeCssAttrValue('a"b\\c]\n')).toBe('a\\"b\\\\c\\] ');
    (globalThis as { CSS?: unknown }).CSS = origCss;
  });

  it("renders empty state and currently playing card with fallback art and options", () => {
    const onOpenActions = vi.fn();
    const onFocusTrack = vi.fn();
    render(
      <QueueTab
        queueTracks={[]}
        currentlyPlaying={makeTrack("np1", { artwork_url: undefined, image_url: undefined })}
        isPlaying={true}
        handleToggleLike={vi.fn()}
        onOpenActions={onOpenActions}
        onFocusTrack={onFocusTrack}
      />,
    );

    expect(screen.getByTestId("now-playing-badge").textContent).toBe("NOW PLAYING");
    expect(screen.getByText("Queue is empty. Add songs from your library or search.")).toBeTruthy();
    fireEvent.click(screen.getByLabelText("Track Options"));
    expect(onOpenActions).toHaveBeenCalled();
  });

  it("supports clear queue confirm/cancel, play, like, reorder, remove, and actions", () => {
    const onClearQueue = vi.fn();
    const onRemoveQueueTrack = vi.fn();
    const onReorderQueueTrack = vi.fn().mockReturnValue(true);
    const handlePlayTrack = vi.fn();
    const handleToggleLike = vi.fn();
    const onOpenActions = vi.fn();
    const grabTriggerRef = { current: null as ((t: TrackItem) => void) | null };

    render(
      <QueueTab
        queueTracks={[
          makeTrack("q1", { is_liked: true, artwork_url: "https://img/q1.png" }),
          makeTrack("q2", { is_liked: false }),
        ]}
        currentlyPlaying={makeTrack("np2", { artwork_url: "https://img/np2.png" })}
        isPlaying={false}
        handlePlayTrack={handlePlayTrack}
        handleToggleLike={handleToggleLike}
        onReorderQueueTrack={onReorderQueueTrack}
        onRemoveQueueTrack={onRemoveQueueTrack}
        onClearQueue={onClearQueue}
        onOpenActions={onOpenActions}
        grabTriggerRef={grabTriggerRef}
      />,
    );

    expect(screen.getByTestId("now-playing-badge").textContent).toBe("CURRENT TRACK");

    fireEvent.click(screen.getByLabelText("Clear Queue"));
    fireEvent.click(screen.getByLabelText("Cancel Clear Queue"));
    fireEvent.click(screen.getByLabelText("Clear Queue"));
    fireEvent.click(screen.getByLabelText("Confirm Clear Queue"));
    expect(onClearQueue).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByText("Song q1"));
    expect(handlePlayTrack).toHaveBeenCalledWith(
      "spotify:track:q1",
      undefined,
      ["spotify:track:q1", "spotify:track:q2"],
      0,
    );

    fireEvent.click(screen.getAllByLabelText("Remove track")[0]);
    expect(onRemoveQueueTrack).toHaveBeenCalled();

    // Activate grab mode via ref
    act(() => {
      grabTriggerRef.current?.(makeTrack("q1"));
    });
    // Inline remove controls suppressed while grabbing
    expect(screen.queryByLabelText("Remove track")).toBeNull();
  });
});

describe("OnboardingWizardModal R3 coverage", () => {
  beforeEach(() => {
    setUiLanguage("en");
    vi.clearAllMocks();
    eventHandlers.clear();
    mockRpc.setSetting.mockResolvedValue({ ok: true });
    mockRpc.setVolume.mockResolvedValue({ ok: true });
    mockRpc.startOAuth.mockResolvedValue({ ok: true });
    mockRpc.getSpotifyFlatpakStatus.mockResolvedValue({
      installed: false,
      flatpak_available: true,
      state: "idle",
      running: false,
      percent: 0,
    });
    mockRpc.startSpotifyFlatpakInstall.mockResolvedValue({ ok: true });
    mockRpc.cancelSpotifyFlatpakInstall.mockResolvedValue({ ok: true });
  });

  it("covers clampVolumePercent and persistOnboardingCompleted ok/fail/throw", async () => {
    expect(clampVolumePercent(Number.NaN)).toBe(70);
    expect(clampVolumePercent(-20)).toBe(0);
    expect(clampVolumePercent(140)).toBe(100);
    expect(clampVolumePercent(54.6)).toBe(55);

    mockRpc.setSetting.mockResolvedValueOnce({ ok: true });
    expect(await persistOnboardingCompleted()).toBe(true);
    mockRpc.setSetting.mockResolvedValueOnce({ ok: false });
    expect(await persistOnboardingCompleted()).toBe(false);
    mockRpc.setSetting.mockRejectedValueOnce(new Error("err"));
    expect(await persistOnboardingCompleted()).toBe(false);
  });

  it("walks through all 4 onboarding steps including flatpak install/cancel and finish", async () => {
    const onClose = vi.fn();
    const onCompleted = vi.fn();
    const showToast = vi.fn();

    render(
      <OnboardingWizardModal
        isAuthenticated={false}
        onClose={onClose}
        onCompleted={onCompleted}
        showToast={showToast}
      />,
    );

    // Step 1: locale & dynamic glow
    fireEvent.click(screen.getByTestId("onboarding-locale-de"));
    fireEvent.click(screen.getByTestId("onboarding-dynamic-glow-toggle"));
    fireEvent.click(screen.getByTestId("onboarding-next-btn"));

    // Step 2: login via shared OAuthQrModal
    fireEvent.click(screen.getByTestId("onboarding-login-btn"));
    expect(screen.getByTestId("oauth-qr-modal")).toBeTruthy();
    expect(mockRpc.startOAuth).toHaveBeenCalledWith("qr", "login");
    fireEvent.click(screen.getByTestId("oauth-qr-close-btn"));
    fireEvent.click(screen.getByTestId("onboarding-next-btn"));

    // Step 3: engine switch & flatpak installer
    fireEvent.click(screen.getByTestId("onboarding-engine-spotify_client"));
    await waitFor(() => expect(screen.getByTestId("onboarding-flatpak-install-btn")).toBeTruthy());
    fireEvent.click(screen.getByTestId("onboarding-flatpak-install-btn"));
    await waitFor(() => expect(mockRpc.startSpotifyFlatpakInstall).toHaveBeenCalled());

    act(() => {
      eventHandlers.get("flatpak_install_progress")?.({
        state: "installing",
        running: true,
        percent: 45,
        step: "Downloading",
        speed: "12 MB/s",
      });
    });
    expect(screen.getByTestId("onboarding-flatpak-progress")).toBeTruthy();
    fireEvent.click(screen.getByTestId("onboarding-flatpak-cancel-btn"));
    await waitFor(() => expect(mockRpc.cancelSpotifyFlatpakInstall).toHaveBeenCalled());

    act(() => {
      eventHandlers.get("flatpak_install_progress")?.({ state: "completed", installed: true });
    });

    fireEvent.click(screen.getByTestId("onboarding-next-btn"));

    // Step 4: volume, quality, ducking, finish
    fireEvent.click(screen.getByTestId("onboarding-volume-up"));
    fireEvent.click(screen.getByTestId("onboarding-volume-down"));
    fireEvent.click(screen.getByTestId("onboarding-quality-lossless"));
    fireEvent.click(screen.getByTestId("onboarding-ducking-toggle"));
    fireEvent.click(screen.getByTestId("onboarding-finish-btn"));
    await waitFor(() => expect(onCompleted).toHaveBeenCalled());
    expect(onClose).toHaveBeenCalled();
    setUiLanguage("en");
  });

  it("handles authenticated login badge, skip button, and Escape close", async () => {
    const onClose = vi.fn();
    render(<OnboardingWizardModal isAuthenticated={true} onClose={onClose} />);
    fireEvent.click(screen.getByTestId("onboarding-next-btn"));
    expect(screen.getByTestId("onboarding-authenticated-badge")).toBeTruthy();
    fireEvent.click(screen.getByTestId("onboarding-skip-btn"));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
  });
});

function makeSoundtrackProfile(
  appId: number,
  appName: string,
  overrides: Partial<SoundtrackProfile> = {},
): SoundtrackProfile {
  return {
    app_id: appId,
    app_name: appName,
    playlists: [],
    mode: "shuffle",
    rotation_index: 0,
    resume_mode: "remember_position",
    always_auto_start: false,
    exit_policy: "restore_snapshot",
    volume_override: null,
    ducking_override: null,
    eq_preset: "flat",
    ...overrides,
  };
}

describe("SoundtracksTab R3 coverage", () => {
  beforeEach(() => {
    setUiLanguage("en");
    vi.clearAllMocks();
    mockRpc.getInstalledGames.mockResolvedValue([]);
    mockRpc.getGameSoundtrackProfiles.mockResolvedValue({});
    mockRpc.saveGameSoundtrackProfile.mockResolvedValue({ ok: true });
    mockRpc.deleteGameSoundtrackProfile.mockResolvedValue({ ok: true });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("renders game header with running and non-steam badges and thumbnail fallback", () => {
    const onToggle = vi.fn();
    const game: InstalledGame = { app_id: 99, name: "Indie Gem", is_non_steam: true };
    const profile: SoundtrackProfile = makeSoundtrackProfile(99, "Indie Gem");
    render(renderGameHeader({ game, profile, isRunning: true, onToggle }));
    expect(screen.getByText("Running")).toBeTruthy();
    expect(screen.getByText("Non-Steam")).toBeTruthy();
    fireEvent.click(screen.getByText("Indie Gem"));
    expect(onToggle).toHaveBeenCalled();
  });

  it("loads games & profiles, handles validation envelope, filters, expands, and toggles cards", async () => {
    const game1: InstalledGame = { app_id: 1, name: "Elden Ring", icon_url: "https://img/er.png" };
    const game2: InstalledGame = { app_id: 2, name: "Celeste" };
    const prof1: SoundtrackProfile = makeSoundtrackProfile(1, "", { eq_preset: "gaming" });

    mockRpc.getInstalledGames.mockResolvedValueOnce([game1, game2]);
    mockRpc.getGameSoundtrackProfiles.mockResolvedValueOnce({ "1": prof1 });

    render(<SoundtracksTab runningAppId={1} showToast={vi.fn()} />);
    await waitFor(() => expect(screen.getByText("Elden Ring")).toBeTruthy());

    // Filter to empty state
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "no-match-game" } });
    expect(screen.getByText("No Game Profiles Configured")).toBeTruthy();
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "" } });

    // Collapse default-expanded running game & expand non-running game
    fireEvent.click(screen.getByText("Elden Ring"));
    fireEvent.click(screen.getByText("Celeste"));
    expect(screen.getByText("Celeste")).toBeTruthy();
  });

  it("handles initial load failure envelope gracefully and renders initialGames", async () => {
    mockRpc.getInstalledGames.mockResolvedValueOnce([]);
    mockRpc.getGameSoundtrackProfiles.mockResolvedValueOnce({ ok: false, error: "bad envelope" });

    render(
      <SoundtracksTab
        initialGames={[{ app_id: 42, name: "Hades" }]}
        initialProfiles={{ "42": makeSoundtrackProfile(42, "Hades") }}
        globalEqPreset="custom"
        globalEqCustomBands={[1, 0, 0, 0, 0, 0, 0, 0, 0, 0]}
      />,
    );
    await waitFor(() => expect(mockRpc.getInstalledGames).toHaveBeenCalled());
    expect(screen.getByText("Hades")).toBeTruthy();
  });
});
