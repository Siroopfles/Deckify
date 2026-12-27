import { describe, it, expect, vi, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

vi.mock("@tanstack/react-virtual", () => ({
  useVirtualizer: ({ count }: { count: number }) => ({
    getTotalSize: () => count * 56,
    getVirtualItems: () =>
      Array.from({ length: count }, (_, index) => ({
        index,
        key: index,
        start: index * 56,
        size: 56,
      })),
  }),
}));

vi.mock("@decky/ui", async () => {
  const { createDeckyUiMock } = await import("../../test/deckyUiMock");
  return createDeckyUiMock();
});

const { toastMock, mockRpc } = vi.hoisted(() => ({
  toastMock: vi.fn(),
  mockRpc: {
    scanLocalMusic: vi.fn(),
    getLocalLibrary: vi.fn(),
    playLocalTrack: vi.fn(),
    queueLocalTrackNext: vi.fn(),
    refreshLocalTrackMetadata: vi.fn(),
    addLocalMusicFolder: vi.fn(),
    removeLocalMusicFolder: vi.fn(),
  },
}));

vi.mock("@decky/api", () => ({
  toaster: { toast: toastMock },
  addEventListener: vi.fn(() => () => {}),
  removeEventListener: vi.fn(),
}));

vi.mock("../../core/rpcClient", () => ({
  rpcClient: mockRpc,
}));

vi.mock("../../shared/components/DeckifyImage", () => ({
  DeckifyImage: (props: Record<string, unknown>) => (
    <div data-testid="deckify-image" data-src={String(props.src ?? "")} />
  ),
}));

import { LocalMusicTab, LocalMusicFoldersCard } from "./LocalMusicTab";
import { setUiLanguage } from "../../i18n";

describe("LocalMusicTab", () => {
  beforeEach(() => {
    setUiLanguage("en");
    vi.clearAllMocks();
    mockRpc.scanLocalMusic.mockResolvedValue({ ok: true, scanned: 0, added: 0, removed: 0 });
    mockRpc.getLocalLibrary.mockResolvedValue({
      ok: true,
      tracks: [],
      artists: [],
      albums: [],
      folders: [
        { path: "/home/deck/Music", is_default: true, exists: true },
        { path: "/run/media/mmcblk0p1/Music", is_default: false, exists: false },
      ],
    });
  });

  it("source enforces flow-children='horizontal' (never 'row'), no autoFocus, and no raw img tags", () => {
    const src = readFileSync(resolve(__dirname, "LocalMusicTab.tsx"), "utf-8");
    expect(src).toContain('flow-children="horizontal"');
    expect(src).not.toContain('flow-children="row"');
    expect(src).not.toMatch(/autoFocus\s*(=|\s*\/?>)/);
    expect(src).not.toMatch(/<img\b/);
    expect(src).toContain("DeckifyImage");
    expect(src).toContain("local-cover://");
  });

  it("triggers lazy scan on mount and renders empty-state card with scanned folders and CTAs", async () => {
    const onOpenSettingsFolders = vi.fn();
    render(<LocalMusicTab onOpenSettingsFolders={onOpenSettingsFolders} />);

    await waitFor(() => {
      expect(screen.getByTestId("local-empty-state")).not.toBeNull();
    });

    expect(mockRpc.scanLocalMusic).toHaveBeenCalledWith(false);
    expect(mockRpc.getLocalLibrary).toHaveBeenCalledWith("all", "");
    expect(screen.getByTestId("local-empty-folders-list")).not.toBeNull();

    const settingsBtn = screen.getByTestId("local-empty-settings-btn");
    fireEvent.focus(settingsBtn);
    fireEvent.click(settingsBtn);
    expect(onOpenSettingsFolders).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("local-empty-scan-btn")).not.toBeNull();
  });

  it("renders local-cover:// through DeckifyImage, disables Like with toast, and opens Y action modal", async () => {
    mockRpc.getLocalLibrary.mockResolvedValue({
      ok: true,
      tracks: [
        {
          path: "/home/deck/Music/song.flac",
          title: "Test Song",
          artist: "Test Artist",
          album: "Test Album",
          format: "flac",
          duration_ms: 185000,
          cover_key: "a".repeat(64),
        },
      ],
      artists: [],
      albums: [],
      folders: [{ path: "/home/deck/Music", is_default: true, exists: true }],
    });

    const showToast = vi.fn();
    render(<LocalMusicTab showToast={showToast} />);

    await waitFor(() => {
      expect(screen.getByTestId("deckify-image")).not.toBeNull();
    });

    expect(screen.getByTestId("deckify-image").getAttribute("data-src")).toBe(
      `local-cover://${"a".repeat(64)}`,
    );

    const searchInput = screen.getByTestId("local-search-input").querySelector("input");
    expect(document.activeElement).not.toBe(searchInput);

    fireEvent.click(screen.getByTestId("local-track-like-btn"));
    expect(showToast).toHaveBeenCalledWith("Not available for local files");

    fireEvent.click(screen.getByTestId("local-track-options-btn"));
    await waitFor(() => {
      expect(screen.getByTestId("local-track-action-modal")).not.toBeNull();
    });
    expect(screen.getByTestId("local-action-play-next-btn")).not.toBeNull();
    expect(screen.getByTestId("local-action-reveal-path-btn")).not.toBeNull();
    expect(screen.getByTestId("local-action-refresh-meta-btn")).not.toBeNull();
  });

  it("renders LocalMusicFoldersCard with default read-only rows and removable extra folders", async () => {
    render(<LocalMusicFoldersCard showToast={vi.fn()} />);

    await waitFor(() => {
      expect(screen.getByTestId("local-folder-default-row")).not.toBeNull();
    });
    expect(screen.getByTestId("local-folder-extra-row")).not.toBeNull();
    expect(screen.getByTestId("local-folder-remove-btn")).not.toBeNull();
    const input = screen.getByTestId("local-folder-input").querySelector("input");
    expect(document.activeElement).not.toBe(input);
  });

  it("renders virtualized list with empty-path fallback key and handles library load failure", async () => {
    const tracks = Array.from({ length: 42 }, (_, idx) => ({
      path: idx === 0 ? "" : `/home/deck/Music/track-${idx}.mp3`,
      title: `Track ${idx}`,
      artist: "Artist",
      album: "Album",
      format: "mp3",
      duration_ms: 120000,
    }));
    mockRpc.getLocalLibrary.mockResolvedValueOnce({
      ok: true,
      tracks,
      artists: [],
      albums: [],
      folders: [{ path: "/home/deck/Music", is_default: true, exists: true }],
    });

    render(<LocalMusicTab />);
    await waitFor(() => {
      expect(screen.getByTestId("local-tracks-virtual-list")).not.toBeNull();
    });

    mockRpc.getLocalLibrary.mockRejectedValueOnce(new Error("boom"));
    const searchInput = screen.getByTestId("local-search-input");
    fireEvent.change(searchInput, { target: { value: "fail" } });
    await waitFor(() => {
      expect(screen.getByTestId("local-scan-error")).not.toBeNull();
    });
  });

  it("ignores stale rejected getLocalLibrary responses", async () => {
    let rejectFirst!: (err: Error) => void;
    mockRpc.getLocalLibrary
      .mockImplementationOnce(
        () =>
          new Promise((_, reject) => {
            rejectFirst = reject;
          }),
      )
      .mockResolvedValueOnce({
        ok: true,
        tracks: [],
        artists: [],
        albums: [],
        folders: [],
      });

    render(<LocalMusicTab />);
    await waitFor(() => {
      expect(mockRpc.getLocalLibrary).toHaveBeenCalledTimes(1);
    });

    fireEvent.change(screen.getByTestId("local-search-input"), { target: { value: "newer" } });
    await waitFor(() => {
      expect(mockRpc.getLocalLibrary).toHaveBeenCalledTimes(2);
    });

    rejectFirst(new Error("stale failure"));
    await waitFor(() => {
      expect(screen.queryByTestId("local-scan-error")).toBeNull();
    });
  });

  it("handles removeLocalMusicFolder error, inline folders fast-path, and reload fallback", async () => {
    const extraFolder = { path: "/run/media/sd/Music", is_default: false, exists: true };
    mockRpc.getLocalLibrary.mockResolvedValue({
      ok: true,
      tracks: [],
      artists: [],
      albums: [],
      folders: [{ path: "/home/deck/Music", is_default: true, exists: true }, extraFolder],
    });

    const showToast = vi.fn();
    render(<LocalMusicFoldersCard showToast={showToast} />);
    await waitFor(() => {
      expect(screen.getByTestId("local-folder-remove-btn")).not.toBeNull();
    });

    // Error response triggers toast
    mockRpc.removeLocalMusicFolder.mockResolvedValueOnce({ ok: false, error: "Remove failed" });
    fireEvent.click(screen.getByTestId("local-folder-remove-btn"));
    fireEvent.click(screen.getByTestId("local-folder-remove-confirm-btn"));
    await waitFor(() => {
      expect(showToast).toHaveBeenCalledWith("Remove failed");
    });

    // Reload fallback when folders payload is omitted
    const callsBefore = mockRpc.getLocalLibrary.mock.calls.length;
    mockRpc.removeLocalMusicFolder.mockResolvedValueOnce({ ok: true });
    fireEvent.click(screen.getByTestId("local-folder-remove-btn"));
    fireEvent.click(screen.getByTestId("local-folder-remove-confirm-btn"));
    await waitFor(() => {
      expect(mockRpc.getLocalLibrary.mock.calls.length).toBeGreaterThan(callsBefore);
    });

    // Inline folders payload updates list directly
    mockRpc.removeLocalMusicFolder.mockResolvedValueOnce({
      ok: true,
      folders: [{ path: "/home/deck/Music", is_default: true, exists: true }],
    });
    fireEvent.click(screen.getByTestId("local-folder-remove-btn"));
    fireEvent.click(screen.getByTestId("local-folder-remove-confirm-btn"));
    await waitFor(() => {
      expect(screen.queryByTestId("local-folder-extra-row")).toBeNull();
    });
  });
});
