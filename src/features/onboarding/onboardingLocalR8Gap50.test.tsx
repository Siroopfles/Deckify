import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { TrackItem } from "../../contracts/types";
import type { LocalTrackRecord } from "../local/LocalMusicTab";

const mocks = vi.hoisted(() => ({
  setSetting: vi.fn(),
  setVolume: vi.fn(),
  startOAuth: vi.fn(),
  getSpotifyFlatpakStatus: vi.fn(),
  startSpotifyFlatpakInstall: vi.fn(),
  cancelSpotifyFlatpakInstall: vi.fn(),
  getLocalLibrary: vi.fn(),
  scanLocalMusic: vi.fn(),
  playLocalTrack: vi.fn(),
  queueLocalTrackNext: vi.fn(),
  refreshLocalTrackMetadata: vi.fn(),
  addLocalMusicFolder: vi.fn(),
  removeLocalMusicFolder: vi.fn(),
  smartShufflePlaylist: vi.fn(),
  getAudioFeatures: vi.fn(),
  toast: vi.fn(),
  addEventListener: vi.fn(),
  removeEventListener: vi.fn(),
  virtualizerCount: 0,
}));

const eventHandlers: Record<string, (payload: unknown) => void> = {};

vi.mock("@decky/api", () => ({
  callable: () => vi.fn().mockResolvedValue({ ok: true }),
  toaster: { toast: mocks.toast },
  addEventListener: (event: string, cb: (payload: unknown) => void) => {
    eventHandlers[event] = cb;
    mocks.addEventListener(event, cb);
    return `listener-${event}`;
  },
  removeEventListener: (...args: unknown[]) => mocks.removeEventListener(...args),
}));

vi.mock("@decky/ui", async () => {
  const { createDeckyUiMock } = await import("../../test/deckyUiMock");
  const base = createDeckyUiMock();
  return {
    ...base,
    Dropdown: (props: Parameters<typeof base.DropdownItem>[0]) =>
      React.createElement(base.DropdownItem, props),
  };
});

vi.mock("@tanstack/react-virtual", () => ({
  useVirtualizer: ({ count }: { count: number }) => {
    mocks.virtualizerCount = count;
    const items =
      count > 40
        ? [
            { index: 0, key: "v0", start: 0, size: 58, end: 58, lane: 0 },
            { index: 1, key: "v1", start: 58, size: 58, end: 116, lane: 0 },
            { index: count + 5, key: "oob", start: 116, size: 58, end: 174, lane: 0 },
          ]
        : [];
    return {
      getVirtualItems: () => items,
      getTotalSize: () => count * 58,
      measureElement: () => undefined,
      scrollToIndex: () => undefined,
    };
  },
}));

vi.mock("../../core/rpcClient", () => ({
  rpcClient: {
    setSetting: mocks.setSetting,
    setVolume: mocks.setVolume,
    startOAuth: mocks.startOAuth,
    getSpotifyFlatpakStatus: mocks.getSpotifyFlatpakStatus,
    startSpotifyFlatpakInstall: mocks.startSpotifyFlatpakInstall,
    cancelSpotifyFlatpakInstall: mocks.cancelSpotifyFlatpakInstall,
    getLocalLibrary: mocks.getLocalLibrary,
    scanLocalMusic: mocks.scanLocalMusic,
    playLocalTrack: mocks.playLocalTrack,
    queueLocalTrackNext: mocks.queueLocalTrackNext,
    refreshLocalTrackMetadata: mocks.refreshLocalTrackMetadata,
    addLocalMusicFolder: mocks.addLocalMusicFolder,
    removeLocalMusicFolder: mocks.removeLocalMusicFolder,
    smartShufflePlaylist: mocks.smartShufflePlaylist,
    getAudioFeatures: mocks.getAudioFeatures,
  },
}));

vi.mock("../../shared/components/VirtualList", () => ({
  VirtualList: React.forwardRef(function VirtualListMock(
    {
      items,
      renderItem,
      emptyState,
      getItemKey,
    }: {
      items: TrackItem[];
      renderItem: (item: TrackItem, idx: number, focused: boolean) => React.ReactNode;
      emptyState?: React.ReactNode;
      getItemKey?: (item: TrackItem, idx: number) => string | number;
    },
    _ref,
  ) {
    if (items.length === 0) return <>{emptyState ?? null}</>;
    return (
      <div data-testid="virtual-list-mock">
        {items.map((item, idx) => (
          <div key={getItemKey ? getItemKey(item, idx) : idx}>{renderItem(item, idx, false)}</div>
        ))}
      </div>
    );
  }),
}));

import {
  OnboardingWizardModal,
  persistOnboardingCompleted,
} from "./OnboardingWizardModal";
import { LocalMusicTab } from "../local/LocalMusicTab";
import { LocalMusicFoldersCard } from "../local/LocalTrackList";
import { LikedSongsTab } from "../library/LikedSongsTab";
import { setUiLanguage } from "../../i18n";
import { resetSessionTrackSort } from "../../shared/components/TrackFilterSortBar";

const makeLocalTracks = (count: number): LocalTrackRecord[] =>
  Array.from({ length: count }, (_, idx) => ({
    path: `/music/dir/song_${idx}.mp3`,
    title: `Track ${idx}`,
    artist: idx % 2 === 0 ? "Artist A" : "",
    album: "Album A",
    duration_ms: 180000 + idx * 1000,
    format: idx % 2 === 0 ? "mp3" : undefined,
    cover_key: idx === 1 ? "cover1" : null,
    folder_path: "/music/dir",
  }));

const LIKED_SAMPLE: TrackItem[] = [
  { id: "t1", name: "Song One", artist: "Artist 1", uri: "spotify:track:t1", is_liked: true },
  { id: "t2", name: "Song Two", artist: "Artist 2", uri: undefined, is_liked: true },
  { id: undefined, name: "No ID Song", artist: "Artist 3", uri: undefined, is_liked: true },
];

beforeEach(() => {
  vi.clearAllMocks();
  for (const key of Object.keys(eventHandlers)) {
    delete eventHandlers[key];
  }
  setUiLanguage("en");
  resetSessionTrackSort();

  mocks.setSetting.mockResolvedValue({ ok: true });
  mocks.setVolume.mockResolvedValue({ ok: true });
  mocks.startOAuth.mockResolvedValue({ ok: true });
  mocks.getSpotifyFlatpakStatus.mockResolvedValue({
    ok: true,
    installed: false,
    flatpak_available: true,
    state: "idle",
    running: false,
  });
  mocks.startSpotifyFlatpakInstall.mockResolvedValue({ ok: true });
  mocks.cancelSpotifyFlatpakInstall.mockResolvedValue({ ok: true });
  mocks.scanLocalMusic.mockResolvedValue({ ok: true });
  mocks.getLocalLibrary.mockResolvedValue({
    ok: true,
    tracks: makeLocalTracks(2),
    artists: [{ name: "Artist A", track_count: 1 }],
    albums: [{ name: "Album A", artist: "Artist A", track_count: 2 }],
    folders: [
      { path: "/music", is_default: true, exists: true },
      { path: "/sd/music", is_default: false, exists: true },
    ],
  });
  mocks.playLocalTrack.mockResolvedValue({ ok: true });
  mocks.queueLocalTrackNext.mockResolvedValue({ ok: true });
  mocks.refreshLocalTrackMetadata.mockResolvedValue({ ok: true });
  mocks.addLocalMusicFolder.mockResolvedValue({ ok: true, folders: ["/music", "/extra"] });
  mocks.removeLocalMusicFolder.mockResolvedValue({ ok: true, folders: ["/music"] });
  mocks.smartShufflePlaylist.mockResolvedValue({ ok: true, used_fallback: true });
  mocks.getAudioFeatures.mockResolvedValue({ ok: true, features: {}, cached_count: 0 });
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("OnboardingWizardModal R8 gap coverage", () => {
  it("persistOnboardingCompleted handles ok:false and rejections", async () => {
    mocks.setSetting.mockResolvedValueOnce({ ok: false });
    expect(await persistOnboardingCompleted()).toBe(false);

    mocks.setSetting.mockRejectedValueOnce(new Error("boom"));
    expect(await persistOnboardingCompleted()).toBe(false);
  });

  it("handles vgp_oncancel, synchronous focus fallback, login actions, back nav, and volume down", async () => {
    const origRaf = globalThis.requestAnimationFrame;
    const origCancelRaf = globalThis.cancelAnimationFrame;
    Object.defineProperty(globalThis, "requestAnimationFrame", { value: undefined, configurable: true });
    Object.defineProperty(globalThis, "cancelAnimationFrame", { value: undefined, configurable: true });

    try {
      const onClose = vi.fn();
      const onStartLogin = vi.fn();
      const { rerender } = render(
        <OnboardingWizardModal isAuthenticated={false} onStartLogin={onStartLogin} onClose={onClose} />,
      );

      // Step 2: login with onStartLogin prop
      fireEvent.click(screen.getByTestId("onboarding-next-btn"));
      fireEvent.click(screen.getByTestId("onboarding-login-btn"));
      expect(onStartLogin).toHaveBeenCalledTimes(1);

      // Step 2: login without onStartLogin opens shared OAuthQrModal
      rerender(<OnboardingWizardModal isAuthenticated={false} onClose={onClose} />);
      fireEvent.click(screen.getByTestId("onboarding-login-btn"));
      expect(screen.getByTestId("oauth-qr-modal")).toBeTruthy();
      expect(mocks.startOAuth).toHaveBeenCalledWith("qr", "login");
      fireEvent.click(screen.getByTestId("oauth-qr-close-btn"));

      // Step 3 -> select librespot -> Step 4 -> volume down -> Back -> Step 3
      fireEvent.click(screen.getByTestId("onboarding-next-btn"));
      fireEvent.click(screen.getByTestId("onboarding-engine-librespot"));
      expect(mocks.setSetting).toHaveBeenCalledWith("audio_backend", "librespot");

      fireEvent.click(screen.getByTestId("onboarding-next-btn"));
      fireEvent.click(screen.getByTestId("onboarding-volume-down"));
      expect(mocks.setVolume).toHaveBeenCalledWith(60);

      fireEvent.click(screen.getByTestId("onboarding-back-btn"));
      expect(screen.getByTestId("onboarding-step-label").textContent).toContain("Step 3 of 4");

      // Dispatch vgp_oncancel on backdrop container
      const backdrop = screen.getByTestId("onboarding-wizard-backdrop");
      const evt = new Event("vgp_oncancel", { bubbles: false, cancelable: true });
      const stopImm = vi.fn();
      Object.defineProperty(evt, "stopImmediatePropagation", { value: stopImm });
      backdrop.dispatchEvent(evt);
      expect(evt.defaultPrevented).toBe(true);
      expect(stopImm).toHaveBeenCalledTimes(1);
      expect(onClose).toHaveBeenCalledTimes(1);
    } finally {
      Object.defineProperty(globalThis, "requestAnimationFrame", { value: origRaf, configurable: true });
      Object.defineProperty(globalThis, "cancelAnimationFrame", { value: origCancelRaf, configurable: true });
    }
  });

  it("handles flatpak install errors, completed event refresh, checking state, and NaN percent", async () => {
    const showToast = vi.fn();
    render(<OnboardingWizardModal isAuthenticated={true} onClose={vi.fn()} showToast={showToast} />);

    await waitFor(() => expect(mocks.getSpotifyFlatpakStatus).toHaveBeenCalledWith(false));
    fireEvent.click(screen.getByTestId("onboarding-next-btn"));
    fireEvent.click(screen.getByTestId("onboarding-next-btn"));

    // Install returns ok:false with error
    mocks.startSpotifyFlatpakInstall.mockResolvedValueOnce({ ok: false, error: "disk full" });
    fireEvent.click(screen.getByTestId("onboarding-flatpak-install-btn"));
    await waitFor(() => expect(showToast).toHaveBeenCalledWith("disk full"));

    // Install returns ok:false without error
    mocks.startSpotifyFlatpakInstall.mockResolvedValueOnce({ ok: false });
    fireEvent.click(screen.getByTestId("onboarding-flatpak-install-btn"));
    await waitFor(() => expect(showToast).toHaveBeenCalledTimes(2));

    // Install rejects with Error and non-Error
    mocks.startSpotifyFlatpakInstall.mockRejectedValueOnce(new Error("rpc fail"));
    fireEvent.click(screen.getByTestId("onboarding-flatpak-install-btn"));
    await waitFor(() => expect(showToast).toHaveBeenCalledTimes(3));

    mocks.startSpotifyFlatpakInstall.mockRejectedValueOnce("string boom");
    fireEvent.click(screen.getByTestId("onboarding-flatpak-install-btn"));
    await waitFor(() => expect(showToast).toHaveBeenCalledTimes(4));

    // Ignore non-object payload
    act(() => {
      eventHandlers.flatpak_install_progress?.(null);
      eventHandlers.flatpak_install_progress?.({ state: "checking", percent: Number.NaN, step: null, speed: null });
    });
    expect(screen.getByTestId("onboarding-flatpak-progress-meta").textContent).toBe("0%");

    // Completed event triggers refresh
    mocks.getSpotifyFlatpakStatus.mockResolvedValueOnce({
      ok: true,
      installed: true,
      flatpak_available: true,
      state: "completed",
      running: false,
    });
    act(() => {
      eventHandlers.flatpak_install_progress?.({ state: "completed", running: false, percent: 100 });
    });
    await waitFor(() => expect(mocks.getSpotifyFlatpakStatus).toHaveBeenCalledWith(true));
  });

  it("handles initial flatpak status rejection and finish/skip save guards", async () => {
    mocks.getSpotifyFlatpakStatus.mockRejectedValueOnce(new Error("offline"));
    let resolveFinish!: () => void;
    const onCompleted = vi.fn(() => new Promise<void>((r) => { resolveFinish = r; }));
    const onClose = vi.fn();

    render(<OnboardingWizardModal isAuthenticated={true} onClose={onClose} onCompleted={onCompleted} />);
    await waitFor(() => expect(mocks.getSpotifyFlatpakStatus).toHaveBeenCalled());

    fireEvent.click(screen.getByTestId("onboarding-next-btn"));
    fireEvent.click(screen.getByTestId("onboarding-next-btn"));
    fireEvent.click(screen.getByTestId("onboarding-next-btn"));

    mocks.setSetting.mockRejectedValue(new Error("write fail"));
    mocks.setVolume.mockRejectedValue(new Error("vol fail"));

    fireEvent.click(screen.getByTestId("onboarding-finish-btn"));
    // Clicking finish/skip while saving is ignored
    fireEvent.click(screen.getByTestId("onboarding-finish-btn"));
    fireEvent.click(screen.getByTestId("onboarding-skip-btn"));

    await waitFor(() => expect(onCompleted).toHaveBeenCalledTimes(1));
    act(() => { resolveFinish(); });
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  });
});

describe("LocalMusicTab & LocalTrackList R8 gap coverage", () => {
  it("renders virtualized list when >40 tracks and handles focus/blur and action errors", async () => {
    const showToast = vi.fn();
    const onFocusTrack = vi.fn();
    mocks.getLocalLibrary.mockResolvedValue({
      ok: true,
      tracks: makeLocalTracks(45),
      artists: [{ name: "Artist A", track_count: 23 }],
      albums: [{ name: "Album A", artist: "Artist A", track_count: 45 }],
      folders: [{ path: "/music", is_default: true, exists: true }],
    });

    render(<LocalMusicTab showToast={showToast} onFocusTrack={onFocusTrack} />);
    await waitFor(() => expect(screen.getByTestId("local-tracks-virtual-list")).toBeTruthy());

    const rows = screen.getAllByTestId("local-track-row");
    fireEvent.focus(rows[0]);
    fireEvent.blur(rows[0]);
    expect(onFocusTrack).toHaveBeenCalled();

    // Non-decoder error and empty error on play
    mocks.playLocalTrack.mockResolvedValueOnce({ ok: false, error: "Permission denied" });
    fireEvent.click(rows[0]);
    await waitFor(() => expect(showToast).toHaveBeenCalledWith("Permission denied"));

    mocks.playLocalTrack.mockResolvedValueOnce({ ok: false, error: "" });
    fireEvent.click(rows[1]);
    await waitFor(() => expect(showToast).toHaveBeenCalledTimes(2));

    // Action modal: play next rejection, refresh metadata rejection, close button
    fireEvent.click(screen.getAllByTestId("local-track-options-btn")[0]);
    mocks.queueLocalTrackNext.mockRejectedValueOnce(new Error("queue boom"));
    fireEvent.click(screen.getByTestId("local-action-play-next-btn"));
    await waitFor(() => expect(showToast).toHaveBeenCalledTimes(3));

    fireEvent.click(screen.getAllByTestId("local-track-options-btn")[0]);
    mocks.refreshLocalTrackMetadata.mockRejectedValueOnce(new Error("meta boom"));
    fireEvent.click(screen.getByTestId("local-action-refresh-meta-btn"));
    await waitFor(() => expect(showToast).toHaveBeenCalledTimes(4));

    fireEvent.click(screen.getAllByTestId("local-track-options-btn")[1]);
    fireEvent.click(screen.getByTestId("local-action-close-btn"));
    expect(screen.queryByTestId("local-track-action-modal")).toBeNull();
  });

  it("handles Backspace drill-out, INPUT key ignore, getLocalLibrary ok:false/reject, and empty search reset", async () => {
    mocks.getLocalLibrary.mockResolvedValueOnce({ ok: false, error: "DB locked" });
    render(<LocalMusicTab />);
    await waitFor(() => expect(screen.getByTestId("local-scan-error").textContent).toContain("DB locked"));

    mocks.getLocalLibrary.mockResolvedValueOnce({
      ok: true,
      tracks: makeLocalTracks(2),
      artists: [{ name: "Artist A", track_count: 1 }],
      albums: [{ name: "Album A", artist: "Artist A", track_count: 2 }],
      folders: [{ path: "/music", is_default: true, exists: true }],
    });
    fireEvent.click(screen.getByTestId("local-scan-btn"));
    await waitFor(() => expect(screen.getAllByTestId("local-track-row")).toHaveLength(2));

    fireEvent.click(screen.getByTestId("local-filter-albums"));
    fireEvent.click(screen.getByTestId("local-album-row"));
    await waitFor(() => expect(screen.getByTestId("local-drill-back-btn")).toBeTruthy());

    // Escape inside INPUT should not exit drill view
    const input = screen.getByTestId("local-search-input");
    fireEvent.keyDown(input, { key: "Escape" });
    expect(screen.getByTestId("local-drill-back-btn")).toBeTruthy();

    // Backspace outside INPUT exits drill view
    fireEvent.keyDown(screen.getByTestId("local-drill-back-btn"), { key: "Backspace" });
    await waitFor(() => expect(screen.queryByTestId("local-drill-back-btn")).toBeNull());

    // getLocalLibrary rejection on query change
    mocks.getLocalLibrary.mockRejectedValueOnce(new Error("query boom"));
    fireEvent.change(input, { target: { value: "abc" } });
    await waitFor(() => expect(screen.getByTestId("local-scan-error")).toBeTruthy());

    // Empty state with default folder badge (exists !== false)
    mocks.getLocalLibrary.mockResolvedValueOnce({
      ok: true,
      tracks: [],
      artists: [],
      albums: [],
      folders: [{ path: "/music", is_default: true, exists: true }],
    });
    fireEvent.change(input, { target: { value: "" } });
    await waitFor(() => expect(screen.getByTestId("local-empty-folders-list")).toBeTruthy());
  });

  it("covers LocalMusicFoldersCard error fallbacks, loadFolders fallback, and input error clearing", async () => {
    const showToast = vi.fn();
    mocks.getLocalLibrary.mockRejectedValueOnce(new Error("init fail"));
    render(<LocalMusicFoldersCard showToast={showToast} />);

    // Clear empty-path error by typing
    fireEvent.click(screen.getByTestId("local-folder-add-btn"));
    expect(screen.getByText("Enter a valid folder path.")).toBeTruthy();
    fireEvent.change(screen.getByTestId("local-folder-input"), { target: { value: "/new1" } });
    expect(screen.queryByText("Enter a valid folder path.")).toBeNull();

    // Add ok:false without error message -> fallback
    mocks.addLocalMusicFolder.mockResolvedValueOnce({ ok: false });
    fireEvent.click(screen.getByTestId("local-folder-add-btn"));
    await waitFor(() => expect(screen.getByText("Could not add folder.")).toBeTruthy());

    // Add throws Error and non-Error
    mocks.addLocalMusicFolder.mockRejectedValueOnce(new Error("perm denied"));
    fireEvent.click(screen.getByTestId("local-folder-add-btn"));
    await waitFor(() => expect(screen.getByText("perm denied")).toBeTruthy());

    mocks.addLocalMusicFolder.mockRejectedValueOnce("raw err");
    fireEvent.click(screen.getByTestId("local-folder-add-btn"));
    await waitFor(() => expect(screen.getByText("raw err")).toBeTruthy());

    // Add ok:true without folders -> triggers loadFolders()
    mocks.getLocalLibrary.mockResolvedValueOnce({
      ok: true,
      folders: [
        { path: "/music", is_default: true, exists: true },
        { path: "/new1", is_default: false, exists: true },
      ],
    });
    mocks.addLocalMusicFolder.mockResolvedValueOnce({ ok: true });
    fireEvent.click(screen.getByTestId("local-folder-add-btn"));
    await waitFor(() => expect(screen.getByTestId("local-folder-extra-row")).toBeTruthy());

    // Remove ok:false without error -> fallback toast
    fireEvent.click(screen.getByTestId("local-folder-remove-btn"));
    mocks.removeLocalMusicFolder.mockResolvedValueOnce({ ok: false });
    fireEvent.click(screen.getByTestId("local-folder-remove-confirm-btn"));
    await waitFor(() => expect(showToast).toHaveBeenCalledWith("Could not remove folder."));

    // Remove throws Error and non-Error
    fireEvent.click(screen.getByTestId("local-folder-remove-btn"));
    mocks.removeLocalMusicFolder.mockRejectedValueOnce(new Error("rm fail"));
    fireEvent.click(screen.getByTestId("local-folder-remove-confirm-btn"));
    await waitFor(() => expect(showToast).toHaveBeenCalledWith("rm fail"));

    fireEvent.click(screen.getByTestId("local-folder-remove-btn"));
    mocks.removeLocalMusicFolder.mockRejectedValueOnce("rm raw");
    fireEvent.click(screen.getByTestId("local-folder-remove-confirm-btn"));
    await waitFor(() => expect(showToast).toHaveBeenCalledWith("rm raw"));

    // Remove ok:true without folders -> reloads
    fireEvent.click(screen.getByTestId("local-folder-remove-btn"));
    mocks.removeLocalMusicFolder.mockResolvedValueOnce({ ok: true });
    fireEvent.click(screen.getByTestId("local-folder-remove-confirm-btn"));
    await waitFor(() => expect(mocks.removeLocalMusicFolder).toHaveBeenCalledTimes(4));

    // Scan rejects
    mocks.scanLocalMusic.mockRejectedValueOnce(new Error("scan err"));
    fireEvent.click(screen.getByTestId("local-folders-scan-btn"));
    await waitFor(() => expect(showToast).toHaveBeenCalledTimes(4));
  });
});

describe("LikedSongsTab R8 gap coverage", () => {
  it("handles play all, pin toggle, sort dir toggle, audio filter modal, smart shuffle fallback/error, and loadMore errors", async () => {
    const onPlayTrack = vi.fn();
    const onTogglePin = vi.fn();
    const onLoadMore = vi.fn().mockRejectedValueOnce(new Error("load fail"));
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const dbgSpy = vi.spyOn(console, "debug").mockImplementation(() => undefined);
    let fakeNow = 1000;
    vi.spyOn(Date, "now").mockImplementation(() => {
      fakeNow += 200;
      return fakeNow;
    });

    render(
      <LikedSongsTab
        likedTracks={LIKED_SAMPLE}
        likedTotal={10}
        loadingContent={false}
        isPinned={true}
        onPlayTrack={onPlayTrack}
        onLoadMore={onLoadMore}
        onToggleLike={vi.fn()}
        onOpenActions={vi.fn()}
        onTogglePin={onTogglePin}
      />,
    );

    // Play All button
    fireEvent.click(screen.getByText("Play All"));
    expect(onPlayTrack).toHaveBeenCalledWith("", undefined, ["spotify:track:t1"], 0);

    // Pin toggle (isPinned=true branch)
    fireEvent.click(screen.getByLabelText("Unpin from QAM"));
    expect(onTogglePin).toHaveBeenCalledWith({
      uri: "spotify:collection:tracks",
      name: "Liked Songs",
      type: "liked_songs",
      image_url: null,
    });

    // Sort dir toggle
    fireEvent.click(screen.getByTestId("playlist-sort-dir-btn"));

    // Smart shuffle fallback toast, then ok:false, then rejection
    fireEvent.click(screen.getByTestId("smart-shuffle-btn"));
    await waitFor(() => expect(mocks.toast).toHaveBeenCalled());

    mocks.smartShufflePlaylist.mockResolvedValueOnce({ ok: false });
    fireEvent.click(screen.getByTestId("smart-shuffle-btn"));
    await waitFor(() => expect(mocks.smartShufflePlaylist).toHaveBeenCalledTimes(2));

    mocks.smartShufflePlaylist.mockRejectedValueOnce(new Error("shuffle err"));
    fireEvent.click(screen.getByTestId("smart-shuffle-btn"));
    await waitFor(() => expect(dbgSpy).toHaveBeenCalled());

    // Open audio features modal with ok:true features, close, then reopen with rejection
    mocks.getAudioFeatures.mockResolvedValueOnce({
      ok: true,
      features: { t1: { tempo: 120, energy: 0.7 } },
      cached_count: 1,
    });
    fireEvent.click(screen.getByTestId("playlist-audio-filter-btn"));
    await waitFor(() => expect(screen.getByTestId("audio-features-filter-modal")).toBeTruthy());
    fireEvent.click(screen.getByTestId("audio-filter-cancel-btn"));
    expect(screen.queryByTestId("audio-features-filter-modal")).toBeNull();

    mocks.getAudioFeatures.mockRejectedValueOnce(new Error("af err"));
    fireEvent.click(screen.getByTestId("playlist-audio-filter-btn"));
    await waitFor(() => expect(mocks.getAudioFeatures).toHaveBeenCalledTimes(2));
    fireEvent.click(screen.getByTestId("audio-filter-cancel-btn"));

    // Load more error logged
    fireEvent.click(screen.getByText(/Load More Songs/i));
    await waitFor(() => expect(errSpy).toHaveBeenCalled());
  });

  it("handles travel mode collection download and per-track uri/id filtering", () => {
    const { rerender } = render(
      <LikedSongsTab
        likedTracks={LIKED_SAMPLE}
        likedTotal={3}
        loadingContent={false}
        travelModeEnabled={true}
        offlineDownloads={{
          "spotify:collection:tracks": {
            uri: "spotify:collection:tracks",
            type: "playlist",
            name: "Liked",
            offline_state: "downloaded",
            offline_progress: 100,
          },
        }}
        onPlayTrack={vi.fn()}
        onLoadMore={vi.fn()}
        onToggleLike={vi.fn()}
        onOpenActions={vi.fn()}
      />,
    );
    expect(screen.getAllByText(/Song One|Song Two|No ID Song/)).toHaveLength(3);

    // Individual track downloaded by id fallback when uri is missing
    rerender(
      <LikedSongsTab
        likedTracks={LIKED_SAMPLE}
        likedTotal={3}
        loadingContent={false}
        travelModeEnabled={true}
        offlineDownloads={{
          "spotify:track:t2": {
            uri: "spotify:track:t2",
            type: "playlist",
            name: "Song Two",
            offline_state: "downloaded",
            offline_progress: 100,
          },
        }}
        onPlayTrack={vi.fn()}
        onLoadMore={vi.fn()}
        onToggleLike={vi.fn()}
        onOpenActions={vi.fn()}
      />,
    );
    expect(screen.getByText("Song Two")).toBeTruthy();
    expect(screen.queryByText("Song One")).toBeNull();

    // Opening audio filter when baseVisibleTracks is empty does not call getAudioFeatures
    rerender(
      <LikedSongsTab
        likedTracks={[]}
        likedTotal={0}
        loadingContent={false}
        onPlayTrack={vi.fn()}
        onLoadMore={vi.fn()}
        onToggleLike={vi.fn()}
        onOpenActions={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByTestId("playlist-audio-filter-btn"));
    expect(mocks.getAudioFeatures).not.toHaveBeenCalled();
  });
});
