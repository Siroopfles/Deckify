import React, { isValidElement } from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";

interface MockCapturedCancelHandlers {
  onCancelButtons: Array<() => void>;
  vgpOnCancels: Array<() => void>;
  lastModalElement: React.ReactNode | null;
}

const mocks = vi.hoisted(() => ({
  getListeningStats: vi.fn(),
  getInstalledGames: vi.fn(),
  getGameSoundtrackProfiles: vi.fn(),
  saveGameSoundtrackProfile: vi.fn(),
  deleteGameSoundtrackProfile: vi.fn(),
  showModal: vi.fn(),
  onCancelButtons: [] as Array<() => void>,
  vgpOnCancels: [] as Array<() => void>,
  lastModalElement: null as React.ReactNode | null,
}));

const captured: MockCapturedCancelHandlers = mocks;

vi.mock("../../core/rpcClient", () => ({
  isValidationFailureEnvelope: (value: unknown) =>
    Boolean(
      value &&
        typeof value === "object" &&
        (value as Record<string, unknown>).ok === false &&
        "error" in (value as Record<string, unknown>),
    ),
  rpcClient: {
    getListeningStats: (...args: unknown[]) => mocks.getListeningStats(...args),
    getInstalledGames: (...args: unknown[]) => mocks.getInstalledGames(...args),
    getGameSoundtrackProfiles: (...args: unknown[]) => mocks.getGameSoundtrackProfiles(...args),
    saveGameSoundtrackProfile: (...args: unknown[]) => mocks.saveGameSoundtrackProfile(...args),
    deleteGameSoundtrackProfile: (...args: unknown[]) => mocks.deleteGameSoundtrackProfile(...args),
  },
}));

vi.mock("@decky/api", () => ({
  callable: () => vi.fn().mockResolvedValue({ ok: true }),
  toaster: { toast: vi.fn() },
  addEventListener: () => ({}),
  removeEventListener: () => undefined,
}));

vi.mock("@decky/ui", async () => {
  const { createDeckyUiMock } = await import("../../test/deckyUiMock");
  const base = createDeckyUiMock();
  const BaseFocusable = base.Focusable;

  const FocusableWithCancel = React.forwardRef<
    HTMLDivElement,
    React.ComponentProps<typeof BaseFocusable> & {
      onCancelButton?: () => void;
      vgp_oncancel?: () => void;
    }
  >(({ onCancelButton, vgp_oncancel, ...rest }, ref) => {
    if (typeof onCancelButton === "function") {
      mocks.onCancelButtons.push(onCancelButton);
    }
    if (typeof vgp_oncancel === "function") {
      mocks.vgpOnCancels.push(vgp_oncancel);
    }
    return <BaseFocusable ref={ref} {...rest} />;
  });
  FocusableWithCancel.displayName = "FocusableWithCancel";

  return {
    ...base,
    Focusable: FocusableWithCancel,
    showModal: (content: React.ReactNode) => {
      mocks.lastModalElement = content;
      mocks.showModal(content);
    },
    NavEntryPositionPreferences: {
      FIRST: 0,
      LAST: 1,
      MAINTAIN_X: 2,
      MAINTAIN_Y: 3,
      PREFERRED_CHILD: 4,
    },
  };
});

vi.mock("../../shared/components/DeckifyImage", () => ({
  DeckifyImage: ({
    src,
    alt,
    fallback,
  }: {
    src?: string | null;
    alt?: string;
    fallback?: React.ReactNode;
  }) => (
    <div data-testid="deckify-image" data-src={src ?? ""} aria-label={alt}>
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

import { StatsTab, ResetStatsConfirmModal, formatListeningDuration } from "./StatsTab";
import {
  JamQrCard,
  JamQrErrorBoundary,
  JamQrModal,
  MAX_JAM_JOIN_URL_LENGTH,
  buildSpotifyDeepLink,
  isValidJamJoinUrl,
} from "../../shared/components/JamQrModal";
import { SoundtracksTab, renderGameHeader } from "../soundtracks/SoundtracksTab";
import {
  InstalledGame,
  ListeningStatsResponse,
  SoundtrackPlaylist,
  SoundtrackProfile,
} from "../../contracts/types";
import { setUiLanguage } from "../../i18n";

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const STABLE_EMPTY_GAMES: InstalledGame[] = [];
const STABLE_GAMES: InstalledGame[] = [
  {
    app_id: 1091500,
    name: "Cyberpunk 2077",
    is_steam: true,
    is_non_steam: false,
    icon_url: "https://cdn.example.com/1091500.jpg",
  },
  {
    app_id: 222222,
    name: "No Art Indie",
    is_steam: false,
    is_non_steam: true,
  },
];

const STABLE_PROFILE_WITH_NAME: SoundtrackProfile = {
  app_id: 1091500,
  app_name: "Cyberpunk 2077",
  playlists: [
    { uri: "spotify:playlist:night", name: "Night City", image: "https://cdn.example.com/night.jpg" },
  ],
  mode: "shuffle",
  rotation_index: 0,
  resume_mode: "remember_position",
  always_auto_start: true,
  exit_policy: "restore_snapshot",
  volume_override: 60,
  ducking_override: true,
  eq_preset: "custom",
  eq_custom_bands: [1, 0, -1, 0, 2, 0, 0, 0, 0, 0],
};

const STABLE_INITIAL_PROFILES: Record<string, SoundtrackProfile> = {
  "1091500": STABLE_PROFILE_WITH_NAME,
};

let fakeNow = 100_000;

beforeEach(() => {
  vi.clearAllMocks();
  captured.onCancelButtons = [];
  captured.vgpOnCancels = [];
  captured.lastModalElement = null;
  setUiLanguage("en");
  fakeNow = 100_000;
  vi.spyOn(Date, "now").mockImplementation(() => {
    fakeNow += 200;
    return fakeNow;
  });
  mocks.getListeningStats.mockResolvedValue({ ok: true, total_ms: 0 } satisfies ListeningStatsResponse);
  mocks.getInstalledGames.mockResolvedValue(STABLE_EMPTY_GAMES);
  mocks.getGameSoundtrackProfiles.mockResolvedValue({});
  mocks.saveGameSoundtrackProfile.mockResolvedValue({ ok: true });
  mocks.deleteGameSoundtrackProfile.mockResolvedValue({ ok: true });
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("StatsTab uncovered branches and callbacks", () => {
  it("formats edge durations including null, NaN, Infinity, 0, 59999, 60000, and exact hours", () => {
    expect(formatListeningDuration(null)).toBe("0m");
    expect(formatListeningDuration(Number.NaN)).toBe("0m");
    expect(formatListeningDuration(Number.POSITIVE_INFINITY)).toBe("0m");
    expect(formatListeningDuration(0)).toBe("0m");
    expect(formatListeningDuration(59_999)).toBe("59s");
    expect(formatListeningDuration(60_000)).toBe("1m");
    expect(formatListeningDuration(7_200_000)).toBe("2h");
    expect(formatListeningDuration(7_260_000)).toBe("2h 1m");
  });

  it("handles missing ids, uris, artists, show_names, icon_urls, and undefined callbacks safely", async () => {
    const sparseStats: ListeningStatsResponse = {
      ok: true,
      time_range: "all_time",
      total_ms: 0,
      music_ms: undefined,
      podcast_ms: undefined,
      top_tracks: [
        { id: "", name: "Ghost Track", ms: 120_000, play_count: Number.NaN },
        { id: "t-album", name: "Album Track", artist: "Artist X", album: "My Album", ms: 60_000, play_count: 2 },
      ],
      top_artists: [
        { id: "", name: "", ms: 90_000, play_count: Number.NaN },
      ],
      top_shows: [
        { id: "", name: "", ms: 60_000, play_count: Number.NaN },
      ],
      top_episodes: [
        { id: "", name: "Orphan Episode", ms: 60_000, play_count: 1, is_spoken: true },
      ],
      game_pairings: [
        {
          app_id: 777,
          name: "Iconless Game",
          total_ms: 180_000,
          top_tracks: [{ id: "", name: "No Uri Game Track", ms: 30_000, play_count: 1 }],
        },
        {
          app_id: 888,
          name: "No Tracks Game",
          icon_url: "",
          total_ms: 60_000,
          top_tracks: [],
        },
      ],
    };

    mocks.getListeningStats.mockResolvedValueOnce(sparseStats);

    const onPlayTrack = vi.fn();
    const onOpenActions = vi.fn();
    const onOpenArtist = vi.fn();
    const onOpenShow = vi.fn();

    render(
      <StatsTab
        onPlayTrack={onPlayTrack}
        onOpenActions={onOpenActions}
        onOpenArtist={onOpenArtist}
        onOpenShow={onOpenShow}
      />,
    );

    await waitFor(() => expect(screen.getByTestId("stats-hero-strip")).toBeTruthy());

    // Ghost track has no uri/id -> click should not invoke onPlayTrack
    fireEvent.focus(screen.getByTestId("stats-track-row-0"));
    fireEvent.blur(screen.getByTestId("stats-track-row-0"));
    fireEvent.click(screen.getByTestId("stats-track-row-0"));
    expect(onPlayTrack).not.toHaveBeenCalled();
    expect(screen.getByText(/Unknown · 2m · 0 plays/)).toBeTruthy();

    // Artist without id -> click is a no-op
    fireEvent.click(screen.getByTestId("stats-artist-row-0"));
    expect(onOpenArtist).not.toHaveBeenCalled();

    // Show without id -> click is a no-op
    fireEvent.click(screen.getByTestId("stats-show-row-0"));
    expect(onOpenShow).not.toHaveBeenCalled();

    // Episode without uri/id/show_name -> fallback label "Podcast", click is a no-op
    fireEvent.focus(screen.getByTestId("stats-episode-row-0"));
    fireEvent.blur(screen.getByTestId("stats-episode-row-0"));
    fireEvent.click(screen.getByTestId("stats-episode-row-0"));
    expect(onPlayTrack).not.toHaveBeenCalled();
    expect(screen.getByText(/Podcast · 1m/)).toBeTruthy();

    // Game pairing with iconless artwork and top track missing uri
    fireEvent.focus(screen.getByTestId("stats-game-row-777"));
    fireEvent.blur(screen.getByTestId("stats-game-row-777"));
    fireEvent.click(screen.getByTestId("stats-game-row-777"));
    expect(onPlayTrack).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("stats-game-actions-777"));
    expect(onOpenActions).toHaveBeenCalledWith(
      expect.objectContaining({ name: "No Uri Game Track", artist: "Unknown", uri: undefined }),
    );

    // Game pairing without top_tracks
    fireEvent.click(screen.getByTestId("stats-game-row-888"));
    expect(screen.queryByTestId("stats-game-actions-888")).toBeNull();
    expect(onPlayTrack).not.toHaveBeenCalled();
  });

  it("ignores stale responses across rapid range switches and handles null/error envelopes", async () => {
    const firstReq = deferred<ListeningStatsResponse>();
    const secondReq = deferred<ListeningStatsResponse>();
    const thirdReq = deferred<ListeningStatsResponse>();

    mocks.getListeningStats
      .mockReturnValueOnce(firstReq.promise)
      .mockReturnValueOnce(secondReq.promise)
      .mockReturnValueOnce(thirdReq.promise);

    render(
      <StatsTab
        onPlayTrack={vi.fn()}
        onOpenActions={vi.fn()}
        onOpenArtist={vi.fn()}
        onOpenShow={vi.fn()}
      />,
    );

    // While loading with no stats yet, skeleton is visible
    expect(document.querySelector('[aria-label="Stats"], [aria-label="Deck Wrapped"]')).toBeTruthy();

    fireEvent.click(screen.getByTestId("stats-range-week"));
    fireEvent.click(screen.getByTestId("stats-range-month"));

    // Resolve newest request first with valid stats (no arrays at all, only total_ms)
    await act(async () => {
      thirdReq.resolve({ ok: true, total_ms: 120_000 });
      await Promise.resolve();
    });
    await waitFor(() => expect(screen.getByTestId("stats-hero-strip")).toBeTruthy());
    expect(screen.getByTestId("stats-hero-strip").textContent).toContain("SteamOS / No Game");

    // Stale error/reject responses must be ignored and keep valid stats rendered
    await act(async () => {
      firstReq.resolve({ ok: false, error: "stale error" });
      secondReq.reject(new Error("stale boom"));
      await Promise.resolve();
    });
    expect(screen.queryByTestId("stats-error-state")).toBeNull();
    expect(screen.getByTestId("stats-hero-strip")).toBeTruthy();

    // Now switch back to all_time with undefined error fallback
    mocks.getListeningStats.mockResolvedValueOnce({ ok: false });
    fireEvent.click(screen.getByTestId("stats-range-all_time"));
    await waitFor(() => expect(screen.getByTestId("stats-error-state")).toBeTruthy());

    // Null response also enters error state
    mocks.getListeningStats.mockResolvedValueOnce(null);
    fireEvent.click(screen.getByTestId("stats-retry-btn"));
    await waitFor(() => expect(screen.getByTestId("stats-error-state")).toBeTruthy());
  });

  it("handles ResetStatsConfirmModal busy state, cancel button, non-Escape keys, and Focusable cancel handlers", () => {
    const onCancel = vi.fn();
    const onConfirm = vi.fn();

    const { rerender, unmount } = render(
      <ResetStatsConfirmModal isBusy={true} onCancel={onCancel} onConfirm={onConfirm} />,
    );

    const cancelBtn = screen.getByTestId("cancel-reset-stats-btn") as HTMLButtonElement;
    const confirmBtn = screen.getByTestId("confirm-reset-stats-btn") as HTMLButtonElement;
    expect(cancelBtn.disabled).toBe(true);
    expect(confirmBtn.disabled).toBe(true);
    expect(confirmBtn.textContent).toBe("Resetting...");

    // Non-Escape key does not call onCancel
    fireEvent.keyDown(window, { key: "Enter" });
    expect(onCancel).not.toHaveBeenCalled();

    // Focusable onCancelButton and imperative vgp_oncancel event
    expect(captured.onCancelButtons.length).toBeGreaterThanOrEqual(1);
    captured.onCancelButtons[0]();
    act(() => {
      screen.getByTestId("reset-stats-confirm-modal").dispatchEvent(
        new Event("vgp_oncancel", { bubbles: true, cancelable: true }),
      );
    });
    expect(onCancel).toHaveBeenCalledTimes(2);

    rerender(<ResetStatsConfirmModal isBusy={false} onCancel={onCancel} onConfirm={onConfirm} />);
    fireEvent.click(screen.getByTestId("cancel-reset-stats-btn"));
    expect(onCancel).toHaveBeenCalledTimes(3);

    unmount();
  });
});

describe("JamQrModal and JamQrCard uncovered branches and callbacks", () => {
  it("validates join URLs against control chars, backslashes, credentials, non-https, and invalid syntax", () => {
    expect(isValidJamJoinUrl(123)).toBe(false);
    expect(isValidJamJoinUrl("not a url")).toBe(false);
    expect(isValidJamJoinUrl("https://spotify.link/a\\b")).toBe(false);
    expect(isValidJamJoinUrl("https://spotify.link/a\u0007b")).toBe(false);
    expect(isValidJamJoinUrl("https://onlyuser@spotify.link/jam")).toBe(false);
    expect(isValidJamJoinUrl("https://:onlypass@spotify.link/jam")).toBe(false);
    expect(isValidJamJoinUrl(`https://spotify.link/${"x".repeat(MAX_JAM_JOIN_URL_LENGTH)}`)).toBe(false);
    expect(isValidJamJoinUrl("https://open.spotify.com/album/abc123")).toBe(true);
    expect(buildSpotifyDeepLink("  spotify:track:abc123  ")).toBe("https://open.spotify.com/track/abc123");
  });

  it("renders compact card, singular guest count, array fallback count, and no-count badge", () => {
    const { rerender, container } = render(
      <JamQrCard
        audioBackend="spotify_client"
        jamSession={{ active: true, join_url: "https://spotify.link/one", guest_count: 1, is_host: true }}
        compact={true}
      />,
    );
    expect(screen.getByTestId("mock-qr-svg").getAttribute("data-size")).toBe("140");
    expect(container.textContent).toContain("Jam Active · 1 guest");

    rerender(
      <JamQrCard
        audioBackend="spotify_client"
        jamSession={{
          active: true,
          join_url: "https://spotify.link/arr",
          guests: [{ id: "g1" }, { id: "g2" }],
          is_host: false,
        }}
        shareLabel="Shared Mix"
      />,
    );
    expect(container.textContent).toContain("Jam Active · 2 guests");
    expect(container.textContent).toContain("Shared Mix");

    rerender(
      <JamQrCard
        audioBackend="spotify_client"
        jamSession={{ active: true, join_url: null, error: "Custom jam failure" }}
        loading={false}
      />,
    );
    expect(container.textContent).toContain("Jam Active");
    expect(container.textContent).not.toContain("guest");
    expect(container.textContent).toContain("Custom jam failure");
  });

  it("renders librespot notice without switch handler and with focus/blur on switch button", () => {
    const onSwitch = vi.fn();
    const { rerender } = render(
      <JamQrCard audioBackend="librespot" jamSession={null} shareUri="spotify:track:123" />,
    );
    expect(screen.queryByRole("button", { name: /Switch to Spotify Client/i })).toBeNull();

    rerender(
      <JamQrCard
        audioBackend="librespot"
        jamSession={null}
        shareUri="spotify:track:123"
        onSwitchAndStartJam={onSwitch}
      />,
    );
    const btn = screen.getByRole("button", { name: /Switch to Spotify Client/i });
    fireEvent.focus(btn);
    fireEvent.blur(btn);
    fireEvent.click(btn);
    expect(onSwitch).toHaveBeenCalledTimes(1);
  });

  it("handles participant label fallbacks, Escape variants, returnFocusTarget, and onAfterCloseRestoreFocus", () => {
    const onClose = vi.fn();
    const onAfterClose = vi.fn();
    const returnTarget = document.createElement("button");
    document.body.appendChild(returnTarget);
    const focusSpy = vi.spyOn(returnTarget, "focus");

    const { rerender, unmount } = render(
      <JamQrModal
        audioBackend="spotify_client"
        jamSession={{
          active: true,
          join_url: "https://spotify.link/jam",
          is_host: true,
          guests: [
            { username: "uname_only" },
            { id: "id_only" },
            {},
          ],
        }}
        onClose={onClose}
        returnFocusTarget={returnTarget}
        onAfterCloseRestoreFocus={onAfterClose}
      />,
    );

    expect(screen.getByText("uname_only")).toBeTruthy();
    expect(screen.getByText("id_only")).toBeTruthy();
    expect(screen.getByText("Listener")).toBeTruthy();
    fireEvent.click(screen.getByText("Listener"));

    // Escape key via code, keyCode, and key; non-Escape ignored
    fireEvent.keyDown(document, { key: "Enter" });
    expect(onClose).not.toHaveBeenCalled();

    fireEvent.keyDown(document, { code: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);

    fireEvent.keyDown(document, { keyCode: 27 });
    expect(onClose).toHaveBeenCalledTimes(2);

    fireEvent.click(screen.getByTestId("jam-qr-close-btn"));
    expect(onClose).toHaveBeenCalledTimes(3);

    // Non-active modal gives close button tabIndex 0 and hides participants
    rerender(
      <JamQrModal
        audioBackend="spotify_client"
        jamSession={{ active: false, join_url: null }}
        onClose={onClose}
        returnFocusTarget={returnTarget}
        onAfterCloseRestoreFocus={onAfterClose}
      />,
    );
    expect(screen.queryByTestId("jam-participants-section")).toBeNull();
    expect(screen.getByTestId("jam-qr-close-btn").getAttribute("tabindex")).toBe("0");

    // Focusable cancel button callback
    expect(captured.onCancelButtons.length).toBeGreaterThanOrEqual(1);
    captured.onCancelButtons[0]();
    expect(onClose).toHaveBeenCalledTimes(4);

    unmount();
    expect(focusSpy).toHaveBeenCalledTimes(1);
    expect(onAfterClose).toHaveBeenCalledTimes(1);
    returnTarget.remove();
  });

  it("renders JamQrErrorBoundary children when no error occurs", () => {
    render(
      <JamQrErrorBoundary fallback={<div>fallback</div>}>
        <div>healthy qr</div>
      </JamQrErrorBoundary>,
    );
    expect(screen.getByText("healthy qr")).toBeTruthy();
  });
});

describe("SoundtracksTab uncovered branches and callbacks", () => {
  it("handles initial load failures, validation envelopes, non-array games, and unmount before resolve", async () => {
    mocks.getInstalledGames.mockRejectedValueOnce(new Error("games failed"));
    mocks.getGameSoundtrackProfiles.mockResolvedValueOnce({ ok: false, error: "invalid envelope" });

    const { unmount } = render(<SoundtracksTab />);
    expect(screen.getByTestId("soundtracks-loading")).toBeTruthy();
    await waitFor(() => expect(screen.getByText("No Game Profiles Configured")).toBeTruthy());
    unmount();

    // Non-array games and rejected profiles
    mocks.getInstalledGames.mockResolvedValueOnce(null);
    mocks.getGameSoundtrackProfiles.mockRejectedValueOnce(new Error("profiles failed"));
    const second = render(<SoundtracksTab />);
    await waitFor(() => expect(screen.getByText("No Game Profiles Configured")).toBeTruthy());
    second.unmount();

    // Unmount before async load resolves
    const pendingGames = deferred<InstalledGame[]>();
    const pendingProfiles = deferred<Record<string, SoundtrackProfile>>();
    const onPickerOpenChange = vi.fn();
    mocks.getInstalledGames.mockReturnValueOnce(pendingGames.promise);
    mocks.getGameSoundtrackProfiles.mockReturnValueOnce(pendingProfiles.promise);
    const third = render(<SoundtracksTab onPickerOpenChange={onPickerOpenChange} />);
    third.unmount();
    expect(onPickerOpenChange).toHaveBeenCalledWith(false);
    await act(async () => {
      pendingGames.resolve(STABLE_GAMES);
      pendingProfiles.resolve(STABLE_INITIAL_PROFILES);
      await Promise.resolve();
    });
  });

  it("renders fallback game header thumbnail, empty name label, and badges", () => {
    const { container } = render(
      <div>
        {renderGameHeader({
          game: { app_id: 99, name: "", is_non_steam: true },
          profile: STABLE_PROFILE_WITH_NAME,
          isRunning: true,
          onToggle: vi.fn(),
        })}
      </div>,
    );
    expect(container.querySelector('[data-deckify-label=""]')).toBeTruthy();
    expect(container.textContent).toContain("Running");
    expect(container.textContent).toContain("Non-Steam");
  });

  it("backfills missing profile app_name, handles search empty state, expand/collapse toggles, and flush on unmount", async () => {
    vi.useFakeTimers();
    const showToast = vi.fn();
    const unnamedProfile: Record<string, SoundtrackProfile> = {
      "1091500": {
        ...STABLE_PROFILE_WITH_NAME,
        app_name: "",
      },
    };
    mocks.getInstalledGames.mockResolvedValueOnce(STABLE_GAMES);
    mocks.getGameSoundtrackProfiles.mockResolvedValueOnce(unnamedProfile);

    const { container, unmount } = render(
      <SoundtracksTab
        initialGames={STABLE_GAMES}
        initialProfiles={unnamedProfile}
        runningAppId={1091500}
        globalEqPreset="custom"
        globalEqCustomBands={[1, 2, 3, 4, 5, 4, 3, 2, 1, 0]}
        showToast={showToast}
      />,
    );

    // Search input with non-matching query shows empty banner
    const input = container.querySelector('input[type="text"]') as HTMLInputElement;
    fireEvent.change(input, { target: { value: "zzzz-no-match" } });
    expect(screen.getByText("No Game Profiles Configured")).toBeTruthy();

    fireEvent.change(input, { target: { value: "" } });
    expect(screen.getByText("Cyberpunk 2077")).toBeTruthy();
    expect(screen.getByText("No Art Indie")).toBeTruthy();

    // Non-default-expanded card toggles open and closed (advance >80ms for InteractiveRow dedupe)
    fireEvent.click(screen.getByText("No Art Indie"));
    act(() => {
      vi.advanceTimersByTime(200);
    });
    fireEvent.click(screen.getByText("No Art Indie"));
    act(() => {
      vi.advanceTimersByTime(200);
    });

    // Default-expanded running card toggles collapsed and expanded
    fireEvent.click(screen.getByText("Cyberpunk 2077"));
    act(() => {
      vi.advanceTimersByTime(200);
    });
    fireEvent.click(screen.getByText("Cyberpunk 2077"));

    // Schedule a debounced save then unmount -> flushPendingSaves persists immediately
    const select = screen.getByLabelText("Playback Mode") as HTMLSelectElement;
    fireEvent.change(select, { target: { value: "rotation" } });
    unmount();

    await act(async () => {
      await Promise.resolve();
    });
    expect(mocks.saveGameSoundtrackProfile).toHaveBeenCalledWith(
      1091500,
      expect.objectContaining({ mode: "rotation", app_name: "Cyberpunk 2077" }),
    );
  });

  it("opens PlaylistPickerModal and GameEqModal via showModal and exercises their callbacks", async () => {
    vi.useFakeTimers();
    const onPickerOpenChange = vi.fn();
    const showToast = vi.fn();

    render(
      <SoundtracksTab
        initialGames={STABLE_GAMES}
        initialProfiles={STABLE_INITIAL_PROFILES}
        globalEqPreset="bass"
        onPickerOpenChange={onPickerOpenChange}
        showToast={showToast}
      />,
    );

    // Open PlaylistPickerModal
    fireEvent.click(screen.getByText("Add Playlist / Album"));
    expect(onPickerOpenChange).toHaveBeenCalledWith(true);
    expect(isValidElement(captured.lastModalElement)).toBe(true);
    if (isValidElement(captured.lastModalElement)) {
      const pickerProps = captured.lastModalElement.props as {
        onClose: () => void;
        onSelect: (item: SoundtrackPlaylist) => void;
      };
      act(() => {
        pickerProps.onSelect({ uri: "spotify:playlist:new1", name: "New List" });
        pickerProps.onClose();
      });
    }
    expect(onPickerOpenChange).toHaveBeenCalledWith(false);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(600);
    });
    expect(mocks.saveGameSoundtrackProfile).toHaveBeenCalledWith(
      1091500,
      expect.objectContaining({
        playlists: expect.arrayContaining([
          expect.objectContaining({ uri: "spotify:playlist:new1" }),
        ]),
      }),
    );

    // Open GameEqModal and save custom bands with non-object save response -> toast error
    mocks.saveGameSoundtrackProfile.mockResolvedValueOnce(null);
    fireEvent.click(screen.getByText("Edit Game EQ"));
    expect(onPickerOpenChange).toHaveBeenCalledWith(true);
    if (isValidElement(captured.lastModalElement)) {
      const eqProps = captured.lastModalElement.props as {
        onClose: () => void;
        onSave: (bands: number[]) => Promise<{ ok: boolean; error?: string | null }>;
      };
      await act(async () => {
        const res = await eqProps.onSave([2, 2, 0, 0, 0, 0, 0, 0, 0, 0]);
        expect(res.ok).toBe(false);
        eqProps.onClose();
      });
    }
    expect(showToast).toHaveBeenCalledWith(
      "Failed to save game audio profile — verify Decky storage permissions and try again.",
    );
  });

  it("handles delete profile error, rejection, and successful delete of a collapsed profile", async () => {
    const showToast = vi.fn();
    mocks.deleteGameSoundtrackProfile
      .mockResolvedValueOnce({ ok: false })
      .mockRejectedValueOnce(new Error("disk error"))
      .mockResolvedValueOnce({ ok: true });

    render(
      <SoundtracksTab
        initialGames={STABLE_GAMES}
        initialProfiles={STABLE_INITIAL_PROFILES}
        showToast={showToast}
      />,
    );

    const startDeleteBtn = screen.getByRole("button", { name: /Delete Game Profile/i });
    fireEvent.click(startDeleteBtn);
    fireEvent.click(screen.getByRole("button", { name: /Confirm Delete/i }));
    await waitFor(() =>
      expect(showToast).toHaveBeenCalledWith(
        "Failed to save game audio profile — verify Decky storage permissions and try again.",
      ),
    );

    // Retry -> rejection
    fireEvent.click(screen.getByRole("button", { name: /Confirm Delete/i }));
    await waitFor(() => expect(mocks.deleteGameSoundtrackProfile).toHaveBeenCalledTimes(2));

    // Success
    fireEvent.click(screen.getByRole("button", { name: /Confirm Delete/i }));
    await waitFor(() =>
      expect(showToast).toHaveBeenCalledWith("Game audio & soundtrack profile deleted"),
    );
  });
});
