import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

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

vi.mock("@decky/ui", async () => {
  const { createDeckyUiMock } = await import("../../test/deckyUiMock");
  return createDeckyUiMock();
});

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

import { LocalMusicFoldersCard, normalizeFolders } from "./LocalTrackList";
import { setUiLanguage } from "../../i18n";

describe("LocalTrackList sniper R23", () => {
  beforeEach(() => {
    setUiLanguage("en");
    vi.clearAllMocks();
    mockRpc.getLocalLibrary.mockResolvedValue({
      ok: true,
      folders: [
        { path: "/home/deck/Music", is_default: true, exists: true },
        { path: "/mnt/sd/Music", is_default: false, exists: true },
      ],
    });
    mockRpc.removeLocalMusicFolder.mockResolvedValue({ ok: true });
    mockRpc.scanLocalMusic.mockResolvedValue({ ok: true, scanned: 1, added: 0, removed: 0 });
  });

  it("normalizeFolders handles object entries with null or undefined path", () => {
    expect(
      normalizeFolders([
        { path: undefined },
        { path: null },
        { path: "   " },
        { path: "/valid/path", is_default: true, exists: false },
        "/string/path",
        null,
      ]),
    ).toEqual([
      { path: "/valid/path", is_default: true, exists: false },
      { path: "/string/path", is_default: false, exists: true },
    ]);
    expect(normalizeFolders("not-an-array")).toEqual([]);
  });

  it("reloads folders when removeLocalMusicFolder succeeds without folders payload", async () => {
    render(<LocalMusicFoldersCard showToast={vi.fn()} />);

    await waitFor(() => {
      expect(screen.getByTestId("local-folder-remove-btn")).not.toBeNull();
    });

    fireEvent.click(screen.getByTestId("local-folder-remove-btn"));
    await waitFor(() => {
      expect(screen.getByTestId("local-folder-remove-confirm-btn")).not.toBeNull();
    });

    mockRpc.getLocalLibrary.mockClear();
    fireEvent.click(screen.getByTestId("local-folder-remove-confirm-btn"));

    await waitFor(() => {
      expect(mockRpc.removeLocalMusicFolder).toHaveBeenCalledWith("/mnt/sd/Music");
      expect(mockRpc.getLocalLibrary).toHaveBeenCalledWith("folders", "");
    });
  });

  it("keeps folder list unchanged when loadFolders returns ok: false", async () => {
    mockRpc.getLocalLibrary.mockResolvedValue({ ok: false, folders: [] });
    render(<LocalMusicFoldersCard showToast={vi.fn()} />);

    await waitFor(() => {
      expect(mockRpc.getLocalLibrary).toHaveBeenCalledWith("folders", "");
    });
    expect(screen.queryByTestId("local-folder-default-row")).toBeNull();
  });

  it("handles scan returning ok: true without toast and typing with no errorMsg", async () => {
    const showToast = vi.fn();
    render(<LocalMusicFoldersCard showToast={showToast} />);

    await waitFor(() => {
      expect(screen.getByTestId("local-folder-input")).not.toBeNull();
    });

    const input = screen.getByTestId("local-folder-input") as HTMLInputElement;
    fireEvent.change(input, { target: { value: "/new/music" } });
    expect(input.value).toBe("/new/music");

    mockRpc.getLocalLibrary.mockClear();
    fireEvent.click(screen.getByTestId("local-folders-scan-btn"));

    await waitFor(() => {
      expect(mockRpc.scanLocalMusic).toHaveBeenCalledWith(true);
      expect(mockRpc.getLocalLibrary).toHaveBeenCalledWith("folders", "");
    });
    expect(showToast).not.toHaveBeenCalled();
  });
});
