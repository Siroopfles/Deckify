import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@decky/api", () => ({
  toaster: { toast: vi.fn() },
}));

vi.mock("@decky/ui", async () => {
  const { createDeckyUiMock } = await import("../../test/deckyUiMock");
  return createDeckyUiMock();
});

vi.mock("../../core/rpcClient", () => ({
  rpcClient: {
    scanPlaylistIssues: vi.fn(),
    cleanPlaylistTracks: vi.fn(),
    undoPlaylistClean: vi.fn(),
  },
}));

import { toaster } from "@decky/api";
import { rpcClient } from "../../core/rpcClient";
import {
  collectSelectedCleanerItems,
  normalizeDeadTracks,
  normalizeDuplicates,
  parseValidPosition,
  PlaylistCleanerModal,
} from "./PlaylistCleanerModal";

describe("PlaylistCleanerModal position validation & deduplication (FE-FEAT-01)", () => {
  it("parseValidPosition accepts only non-negative integers", () => {
    expect(parseValidPosition(0)).toBe(0);
    expect(parseValidPosition(12)).toBe(12);
    expect(parseValidPosition(undefined)).toBeNull();
    expect(parseValidPosition(null)).toBeNull();
    expect(parseValidPosition(-1)).toBeNull();
    expect(parseValidPosition(1.5)).toBeNull();
    expect(parseValidPosition(Number.NaN)).toBeNull();
    expect(parseValidPosition(Number.POSITIVE_INFINITY)).toBeNull();
    expect(parseValidPosition("0")).toBeNull();
  });

  it("normalizeDuplicates rejects missing/invalid positions instead of defaulting to 0", () => {
    const res = normalizeDuplicates([
      { uri: "spotify:track:missing-pos", name: "No pos" },
      { uri: "spotify:track:null-pos", name: "Null pos", position: null },
      { uri: "spotify:track:neg-pos", name: "Neg pos", position: -3 },
      { uri: "spotify:track:float-pos", name: "Float pos", position: 2.5 },
      { uri: "spotify:track:str-pos", name: "String pos", position: "4" },
      { uri: "spotify:track:valid-0", name: "Valid 0", position: 0, keep_position: -1 },
      { uri: "spotify:track:valid-5", name: "Valid 5", position: 5, keep_position: 1 },
    ]);

    expect(res).toHaveLength(2);
    expect(res[0]).toMatchObject({ uri: "spotify:track:valid-0", position: 0, keep_position: undefined });
    expect(res[1]).toMatchObject({ uri: "spotify:track:valid-5", position: 5, keep_position: 1 });
  });

  it("normalizeDeadTracks rejects missing/invalid positions and starts unchecked", () => {
    const res = normalizeDeadTracks([
      { uri: "spotify:track:dead-missing", name: "Missing" },
      { uri: "spotify:track:dead-neg", name: "Neg", position: -1 },
      { uri: "spotify:track:dead-nan", name: "NaN", position: Number.NaN },
      { uri: "spotify:track:dead-valid", name: "Valid", position: 3, selected: true },
    ]);

    expect(res).toHaveLength(1);
    expect(res[0]).toMatchObject({ uri: "spotify:track:dead-valid", position: 3, selected: false });
  });

  it("collectSelectedCleanerItems deduplicates by position:uri and excludes local tracks", () => {
    const duplicates = normalizeDuplicates([
      { uri: "spotify:track:a", name: "A", position: 2 },
      { uri: "spotify:track:a", name: "A dup", position: 2 },
      { uri: "spotify:track:a", name: "A later", position: 7 },
    ]);
    const deadTracks = normalizeDeadTracks([
      { uri: "spotify:track:a", name: "A dead same pos", position: 2, is_local: false },
      { uri: "spotify:track:local", name: "Local", position: 4, is_local: true },
      { uri: "spotify:track:b", name: "B dead", position: 9, is_local: false },
    ]);

    const selectedDupKeys = new Set(["2:spotify:track:a", "7:spotify:track:a"]);
    const selectedDeadKeys = new Set(["2:spotify:track:a", "4:spotify:track:local", "9:spotify:track:b"]);

    const selected = collectSelectedCleanerItems(duplicates, deadTracks, selectedDupKeys, selectedDeadKeys);
    expect(selected).toEqual([
      { uri: "spotify:track:a", position: 2 },
      { uri: "spotify:track:a", position: 7 },
      { uri: "spotify:track:b", position: 9 },
    ]);
  });
});

describe("PlaylistCleanerModal component", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("scans issues, toggles fuzzy/keep policy, switches tabs, cleans and triggers undo toast", async () => {
    vi.mocked(rpcClient.scanPlaylistIssues).mockResolvedValue({
      ok: true,
      snapshot_id: "snap-1",
      duplicates: [
        { uri: "spotify:track:1", name: "Dup Song", artist: "Artist A", position: 1, match_type: "exact" },
        { uri: "spotify:track:2", name: "Fuzzy Song", artist: "Artist B", position: 3, match_type: "fuzzy" },
      ],
      dead_tracks: [
        { uri: "spotify:track:dead1", name: "Dead Song", artist: "Artist C", position: 4, reason: "region_locked", is_local: false },
        { uri: "spotify:track:dead2", name: "Missing Song", artist: "Artist D", position: 5, reason: "missing", is_local: false },
        { uri: "spotify:local:1", name: "Local Song", artist: "Artist E", position: 6, reason: "unplayable", is_local: true },
      ],
    } as any);
    vi.mocked(rpcClient.cleanPlaylistTracks).mockResolvedValueOnce({
      ok: true,
      removed_count: 2,
      undo_id: "undo-42",
    } as any);
    vi.mocked(rpcClient.undoPlaylistClean).mockResolvedValueOnce({
      ok: true,
      restored_count: 2,
    } as any);

    const onClose = vi.fn();
    const onCleaned = vi.fn();
    render(
      <PlaylistCleanerModal
        playlistId="pl-1"
        playlistName="My Mix"
        onClose={onClose}
        onCleaned={onCleaned}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText("Dup Song")).toBeTruthy();
    });
    expect(screen.getByText("Fuzzy Song")).toBeTruthy();

    // Toggle fuzzy & keep policy triggers rescan
    await act(async () => {
      fireEvent.click(screen.getByTestId("cleaner-fuzzy-toggle"));
    });
    await act(async () => {
      fireEvent.click(screen.getByTestId("cleaner-keep-toggle"));
    });
    expect(rpcClient.scanPlaylistIssues).toHaveBeenCalledWith("pl-1", true, "newest");

    // Uncheck one duplicate row
    fireEvent.click(screen.getByText("Dup Song"));

    // Switch to Dead tab and toggle a dead track
    fireEvent.click(screen.getByTestId("cleaner-tab-dead"));
    expect(screen.getByTestId("cleaner-dead-warning")).toBeTruthy();
    expect(screen.getByText("Dead Song")).toBeTruthy();
    fireEvent.click(screen.getByText("Dead Song"));

    // Confirm clean
    await act(async () => {
      fireEvent.click(screen.getByTestId("cleaner-confirm-btn"));
    });
    expect(rpcClient.cleanPlaylistTracks).toHaveBeenCalledTimes(1);
    expect(onCleaned).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);

    // Invoke undo callback from toast
    const toastArg = vi.mocked(toaster.toast).mock.calls[0]?.[0] as { onClick?: () => void };
    expect(typeof toastArg?.onClick).toBe("function");
    await act(async () => {
      toastArg.onClick?.();
    });
    expect(rpcClient.undoPlaylistClean).toHaveBeenCalledWith("undo-42");
    expect(onCleaned).toHaveBeenCalledTimes(2);
  });

  it("renders empty clean state and handles scan/clean errors", async () => {
    vi.mocked(rpcClient.scanPlaylistIssues).mockResolvedValueOnce({
      ok: true,
      snapshot_id: "snap-empty",
      duplicates: [],
      dead_tracks: [],
    } as any);

    const onClose = vi.fn();
    const { unmount } = render(
      <PlaylistCleanerModal playlistId="pl-empty" playlistName="Clean" onClose={onClose} />,
    );
    await waitFor(() => {
      expect(screen.getByTestId("cleaner-empty-clean")).toBeTruthy();
    });
    fireEvent.click(screen.getByTestId("cleaner-cancel-btn"));
    expect(onClose).toHaveBeenCalledTimes(1);
    unmount();

    // Error response
    vi.mocked(rpcClient.scanPlaylistIssues).mockResolvedValueOnce({
      ok: false,
      error: "API down",
    } as any);
    const { unmount: u2 } = render(
      <PlaylistCleanerModal playlistId="pl-err" playlistName="Err" onClose={onClose} />,
    );
    await waitFor(() => {
      expect(screen.getByTestId("cleaner-error").textContent).toBe("API down");
    });
    u2();

    // Thrown scan error
    vi.mocked(rpcClient.scanPlaylistIssues).mockRejectedValueOnce(new Error("boom"));
    const { unmount: u3 } = render(
      <PlaylistCleanerModal playlistId="pl-throw" playlistName="Throw" onClose={onClose} />,
    );
    await waitFor(() => {
      expect(screen.getByTestId("cleaner-error")).toBeTruthy();
    });
    u3();
  });

  it("handles vgp_oncancel and clean failure responses", async () => {
    vi.mocked(rpcClient.scanPlaylistIssues).mockResolvedValueOnce({
      ok: true,
      snapshot_id: "s1",
      duplicates: [{ uri: "spotify:track:x", name: "X", artist: "A", position: 0 }],
      dead_tracks: [],
    } as any);
    vi.mocked(rpcClient.cleanPlaylistTracks).mockResolvedValueOnce({ ok: false } as any);

    const onClose = vi.fn();
    render(<PlaylistCleanerModal playlistId="pl-f" playlistName="F" onClose={onClose} />);
    await waitFor(() => {
      expect(screen.getByText("X")).toBeTruthy();
    });

    // Switch to dead tab when empty
    fireEvent.click(screen.getByTestId("cleaner-tab-dead"));
    fireEvent.click(screen.getByTestId("cleaner-tab-duplicates"));

    await act(async () => {
      fireEvent.click(screen.getByTestId("cleaner-confirm-btn"));
    });
    expect(screen.getByTestId("cleaner-error")).toBeTruthy();

    // Trigger vgp_oncancel on modal root
    const modal = screen.getByTestId("playlist-cleaner-modal");
    act(() => {
      modal.dispatchEvent(new Event("vgp_oncancel", { cancelable: true }));
    });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
