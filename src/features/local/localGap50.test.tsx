import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";

const mocks = vi.hoisted(() => ({
  getLocalLibrary: vi.fn(),
  scanLocalMusic: vi.fn(),
  playLocalTrack: vi.fn(),
  queueLocalTrackNext: vi.fn(),
  refreshLocalTrackMetadata: vi.fn(),
  addLocalMusicFolder: vi.fn(),
  removeLocalMusicFolder: vi.fn(),
  toast: vi.fn(),
}));

vi.mock("../../core/rpcClient", () => ({
  rpcClient: {
    getLocalLibrary: mocks.getLocalLibrary,
    scanLocalMusic: mocks.scanLocalMusic,
    playLocalTrack: mocks.playLocalTrack,
    queueLocalTrackNext: mocks.queueLocalTrackNext,
    refreshLocalTrackMetadata: mocks.refreshLocalTrackMetadata,
    addLocalMusicFolder: mocks.addLocalMusicFolder,
    removeLocalMusicFolder: mocks.removeLocalMusicFolder,
  },
}));

vi.mock("@decky/api", () => ({
  callable: () => vi.fn().mockResolvedValue({ ok: true }),
  toaster: { toast: mocks.toast },
}));

vi.mock("@decky/ui", async () => {
  const { createDeckyUiMock } = await import("../../test/deckyUiMock");
  return createDeckyUiMock();
});

import {
  LocalMusicTab,
  getCoverSrc,
  getFolderDisplayName,
  getParentFolder,
  getTrackDisplayTitle,
  isSafeLocalCoverValue,
  type LocalTrackRecord,
} from "./LocalMusicTab";
import { LocalMusicFoldersCard, normalizeFolders, emitToast } from "./LocalTrackList";
import { setUiLanguage } from "../../i18n";

const sampleTracks: LocalTrackRecord[] = [
  {
    path: "/music/rock/song1.flac",
    title: "Song One",
    artist: "Artist A",
    album: "Album One",
    duration_ms: 185000,
    format: "flac",
    cover_key: "abc123",
    folder_path: "/music/rock",
  },
  {
    path: "/music/jazz/song2.mp3",
    title: "",
    artist: "Artist B",
    album: "Album Two",
    duration_ms: 210000,
    artwork_url: "local-cover://def456",
  },
];

beforeEach(() => {
  vi.clearAllMocks();
  setUiLanguage("en");
  mocks.scanLocalMusic.mockResolvedValue({ ok: true });
  mocks.getLocalLibrary.mockResolvedValue({
    ok: true,
    tracks: sampleTracks,
    artists: [{ name: "Artist A", track_count: 1 }, { name: "Artist B", track_count: 1 }],
    albums: [{ name: "Album One", artist: "Artist A", track_count: 1 }],
    folders: [
      { path: "/music", is_default: true, exists: true },
      { path: "/sd/music", is_default: false, exists: false },
    ],
  });
  mocks.playLocalTrack.mockResolvedValue({ ok: true });
  mocks.queueLocalTrackNext.mockResolvedValue({ ok: true });
  mocks.refreshLocalTrackMetadata.mockResolvedValue({ ok: true });
  mocks.addLocalMusicFolder.mockResolvedValue({ ok: true, folders: ["/music", "/new"] });
  mocks.removeLocalMusicFolder.mockResolvedValue({ ok: true, folders: ["/music"] });
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("LocalMusicTab helpers", () => {
  it("handles title/path/cover/folder helpers safely", () => {
    expect(getTrackDisplayTitle({ path: "/a/b/track.flac" })).toBe("track");
    expect(getTrackDisplayTitle({ path: "/a/b/track.flac", title: "My Song" })).toBe("My Song");
    expect(getParentFolder("/a/b/c.mp3")).toBe("/a/b");
    expect(getParentFolder("root.mp3")).toBe("root.mp3");
    expect(getFolderDisplayName("/a/b/folder/")).toBe("folder");

    expect(isSafeLocalCoverValue("")).toBe(false);
    expect(isSafeLocalCoverValue("../evil")).toBe(false);
    expect(isSafeLocalCoverValue("/abs")).toBe(false);
    expect(isSafeLocalCoverValue("ok\u0000bad")).toBe(false);
    expect(isSafeLocalCoverValue("valid_key")).toBe(true);

    expect(getCoverSrc({ path: "/a.mp3", cover_key: "k1" })).toBe("local-cover://k1");
    expect(getCoverSrc({ path: "/a.mp3", cover_key: "../bad" })).toBeNull();
    expect(getCoverSrc({ path: "/a.mp3", artwork_url: "local-cover://k2" })).toBe("local-cover://k2");
    expect(getCoverSrc({ path: "/a.mp3", artwork_url: "local-cover://../bad" })).toBeNull();
    expect(getCoverSrc({ path: "/a.mp3" })).toBeNull();

    expect(normalizeFolders("not-array")).toEqual([]);
    expect(normalizeFolders(["/m1", { path: "/m2", is_default: true, exists: false }, { path: "" }])).toEqual([
      { path: "/m1", is_default: false, exists: true },
      { path: "/m2", is_default: true, exists: false },
    ]);

    emitToast("hi");
    expect(mocks.toast).toHaveBeenCalled();
    mocks.toast.mockImplementationOnce(() => { throw new Error("headless"); });
    emitToast("hi2");
  });
});

describe("LocalMusicTab interactions & error paths", () => {
  it("browses filters, drills in/out, searches, plays tracks, and opens action modal", async () => {
    const showToast = vi.fn();
    const onFocusTrack = vi.fn();
    render(<LocalMusicTab showToast={showToast} activeLocalPath="/music/rock/song1.flac" onFocusTrack={onFocusTrack} />);

    await waitFor(() => expect(screen.getAllByTestId("local-track-row").length).toBe(2));

    // Play track decoder error & reject
    mocks.playLocalTrack.mockResolvedValueOnce({ ok: false, error: "mpv decoder missing" });
    fireEvent.click(screen.getAllByTestId("local-track-row")[0]);
    await waitFor(() => expect(showToast).toHaveBeenCalled());

    mocks.playLocalTrack.mockRejectedValueOnce(new Error("play fail"));
    fireEvent.click(screen.getAllByTestId("local-track-row")[1]);
    await waitFor(() => expect(showToast).toHaveBeenCalled());

    // Like disabled toast
    fireEvent.click(screen.getAllByTestId("local-track-like-btn")[0]);
    expect(showToast).toHaveBeenCalled();

    // Track action modal: reveal path, play next, refresh metadata
    fireEvent.click(screen.getAllByTestId("local-track-options-btn")[0]);
    expect(screen.getByTestId("local-track-action-modal")).toBeTruthy();
    fireEvent.click(screen.getByTestId("local-action-reveal-path-btn"));
    expect(screen.getByTestId("local-track-reveal-path-box")).toBeTruthy();
    fireEvent.click(screen.getByTestId("local-action-play-next-btn"));
    await waitFor(() => expect(mocks.queueLocalTrackNext).toHaveBeenCalledWith("/music/rock/song1.flac"));

    fireEvent.click(screen.getAllByTestId("local-track-options-btn")[0]);
    fireEvent.click(screen.getByTestId("local-action-refresh-meta-btn"));
    await waitFor(() => expect(mocks.refreshLocalTrackMetadata).toHaveBeenCalledWith("/music/rock/song1.flac"));

    // Filter albums / artists / folders and drill into group
    fireEvent.click(screen.getByTestId("local-filter-albums"));
    fireEvent.click(screen.getByTestId("local-album-row"));
    await waitFor(() => expect(screen.getByTestId("local-drill-back-btn")).toBeTruthy());
    fireEvent.click(screen.getByTestId("local-drill-back-btn"));

    fireEvent.click(screen.getByTestId("local-filter-artists"));
    fireEvent.click(screen.getAllByTestId("local-artist-row")[0]);
    fireEvent.keyDown(screen.getByTestId("local-drill-back-btn"), { key: "Escape" });

    fireEvent.click(screen.getByTestId("local-filter-folders"));
    fireEvent.click(screen.getAllByTestId("local-folder-row")[0]);
    fireEvent.click(screen.getByTestId("local-drill-back-btn"));

    // Search empty state & clear
    mocks.getLocalLibrary.mockResolvedValueOnce({ ok: true, tracks: [], artists: [], albums: [], folders: [] });
    fireEvent.change(screen.getByTestId("local-search-input"), { target: { value: "zzzz" } });
    await waitFor(() => expect(screen.getByTestId("local-search-empty")).toBeTruthy());
    fireEvent.click(screen.getByTestId("local-search-clear-btn"));
  });

  it("renders empty state and handles scan/library errors", async () => {
    const showToast = vi.fn();
    const onOpenSettingsFolders = vi.fn();
    mocks.scanLocalMusic.mockResolvedValueOnce({ ok: false });
    mocks.getLocalLibrary.mockResolvedValueOnce({ ok: true, tracks: [], artists: [], albums: [], folders: [{ path: "/music", is_default: true, exists: false }] });
    render(<LocalMusicTab showToast={showToast} onOpenSettingsFolders={onOpenSettingsFolders} />);

    await waitFor(() => expect(screen.getByTestId("local-empty-state")).toBeTruthy());
    expect(screen.getByTestId("local-scan-error")).toBeTruthy();

    fireEvent.click(screen.getByTestId("local-empty-settings-btn"));
    expect(onOpenSettingsFolders).toHaveBeenCalled();

    mocks.scanLocalMusic.mockRejectedValueOnce(new Error("scan boom"));
    fireEvent.click(screen.getByTestId("local-empty-scan-btn"));
    await waitFor(() => expect(showToast).toHaveBeenCalled());
  });
});

describe("LocalMusicFoldersCard", () => {
  it("validates, adds, scans, and removes folders with error handling", async () => {
    const showToast = vi.fn();
    render(<LocalMusicFoldersCard showToast={showToast} />);
    await waitFor(() => expect(screen.getByTestId("local-folder-default-row")).toBeTruthy());

    // Empty path error
    fireEvent.click(screen.getByTestId("local-folder-add-btn"));
    expect(screen.getByText("Enter a valid folder path.")).toBeTruthy();

    // Duplicate path error
    fireEvent.change(screen.getByTestId("local-folder-input"), { target: { value: "/music" } });
    fireEvent.click(screen.getByTestId("local-folder-add-btn"));
    expect(screen.getByText("Folder is already configured.")).toBeTruthy();

    // Add error then success
    mocks.addLocalMusicFolder.mockResolvedValueOnce({ ok: false, error: "bad path" });
    fireEvent.change(screen.getByTestId("local-folder-input"), { target: { value: "/new" } });
    fireEvent.click(screen.getByTestId("local-folder-add-btn"));
    await waitFor(() => expect(screen.getByText("bad path")).toBeTruthy());

    mocks.addLocalMusicFolder.mockResolvedValueOnce({ ok: true, folders: ["/music", "/sd/music", "/new"] });
    fireEvent.click(screen.getByTestId("local-folder-add-btn"));
    await waitFor(() => expect(mocks.addLocalMusicFolder).toHaveBeenCalledWith("/new"));

    // Remove modal cancel + error + success
    fireEvent.click(screen.getAllByTestId("local-folder-remove-btn")[0]);
    fireEvent.click(screen.getByTestId("local-folder-remove-cancel-btn"));
    fireEvent.click(screen.getAllByTestId("local-folder-remove-btn")[0]);
    mocks.removeLocalMusicFolder.mockResolvedValueOnce({ ok: false, error: "busy" });
    fireEvent.click(screen.getByTestId("local-folder-remove-confirm-btn"));
    await waitFor(() => expect(showToast).toHaveBeenCalledWith("busy"));

    // Scan error
    mocks.scanLocalMusic.mockResolvedValueOnce({ ok: false });
    fireEvent.click(screen.getByTestId("local-folders-scan-btn"));
    await waitFor(() => expect(mocks.scanLocalMusic).toHaveBeenCalledWith(true));
  });
});
