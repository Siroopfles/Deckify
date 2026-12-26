import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { FeatureStatus, TrackItem } from "../contracts/types";

const mocks = vi.hoisted(() => ({
  getFeatureStatuses: vi.fn(),
  listeners: new Map<string, Array<(payload: unknown) => void>>(),
}));

vi.mock("@decky/api", () => ({
  addEventListener: vi.fn((event: string, cb: (payload: unknown) => void) => {
    const list = mocks.listeners.get(event) ?? [];
    list.push(cb);
    mocks.listeners.set(event, list);
    return cb;
  }),
  removeEventListener: vi.fn((event: string, cb: (payload: unknown) => void) => {
    const list = mocks.listeners.get(event) ?? [];
    mocks.listeners.set(
      event,
      list.filter((fn) => fn !== cb),
    );
  }),
}));

vi.mock("../core/rpcClient", () => ({
  rpcClient: {
    getFeatureStatuses: (...args: unknown[]) => mocks.getFeatureStatuses(...args),
  },
}));

vi.mock("@decky/ui", async () => {
  const { createDeckyUiMock } = await import("../test/deckyUiMock");
  return createDeckyUiMock();
});

import { filterAndSortTracks } from "./components/TrackFilterSortBar";
import { useFeatureStatuses } from "./hooks/useFeatureStatuses";

function makeTrack(overrides: Partial<TrackItem> = {}): TrackItem {
  return {
    id: "t1",
    uri: "spotify:track:t1",
    name: "Alpha",
    artist: "Artist A",
    album: "Album A",
    duration_ms: 180_000,
    is_liked: false,
    ...overrides,
  };
}

describe("TrackFilterSortBar sniper (R23)", () => {
  it("falls back to empty string when sorting by artist with missing artist on first track", () => {
    const tracks = [
      makeTrack({ id: "a", artist: "" }),
      makeTrack({ id: "b", artist: "Zed" }),
      makeTrack({ id: "c", artist: undefined as unknown as string }),
    ];
    const sorted = filterAndSortTracks(tracks, { sortBy: "artist", sortDir: "asc" });
    expect(sorted.map((t) => t.id)).toEqual(["a", "c", "b"]);
  });

  it("falls back to 0 when sorting by duration with missing duration_ms on either side", () => {
    const tracks = [
      makeTrack({ id: "a", duration_ms: undefined as unknown as number }),
      makeTrack({ id: "b", duration_ms: 120_000 }),
      makeTrack({ id: "c", duration_ms: undefined as unknown as number }),
    ];
    const sorted = filterAndSortTracks(tracks, { sortBy: "duration", sortDir: "asc" });
    expect(sorted.map((t) => t.id)).toEqual(["a", "c", "b"]);
  });

  it("falls back to 0 when sorting by added_at with invalid date string or missing added_at", () => {
    const tracks = [
      makeTrack({ id: "a", added_at: "not-a-valid-date" }),
      makeTrack({ id: "b", added_at: undefined }),
      makeTrack({ id: "c", added_at: "2024-05-01T00:00:00Z" }),
    ];
    const sorted = filterAndSortTracks(tracks, { sortBy: "added_at", sortDir: "asc" });
    expect(sorted.map((t) => t.id)).toEqual(["a", "b", "c"]);
  });
});

describe("useFeatureStatuses sniper (R23)", () => {
  beforeEach(() => {
    mocks.getFeatureStatuses.mockReset();
    mocks.listeners.clear();
  });

  it("updates featureStatuses on refreshFeatureStatuses when mounted and result is non-empty", async () => {
    const initial: FeatureStatus[] = [
      { feature_id: "eco", label: "Eco", enabled: true, running: true, quarantined: false },
    ];
    const updated: FeatureStatus[] = [
      { feature_id: "eco", label: "Eco", enabled: true, running: false, quarantined: true },
    ];
    mocks.getFeatureStatuses.mockResolvedValueOnce(updated);

    const { result } = renderHook(() => useFeatureStatuses(initial));
    expect(result.current.featureStatuses).toEqual(initial);

    await act(async () => {
      const next = await result.current.refreshFeatureStatuses();
      expect(next).toHaveLength(1);
    });
    expect(result.current.featureStatuses[0]?.quarantined).toBe(true);
  });

  it("does not overwrite featureStatuses when refreshFeatureStatuses returns empty list", async () => {
    const initial: FeatureStatus[] = [
      { feature_id: "eco", label: "Eco", enabled: true, running: true, quarantined: false },
    ];
    mocks.getFeatureStatuses.mockResolvedValueOnce([]);

    const { result } = renderHook(() => useFeatureStatuses(initial));
    await act(async () => {
      const next = await result.current.refreshFeatureStatuses();
      expect(next).toEqual([]);
    });
    expect(result.current.featureStatuses).toEqual(initial);
  });

  it("ignores feature_quarantined event emitted after unmount (active=false guard)", async () => {
    mocks.getFeatureStatuses.mockResolvedValue([]);

    const { unmount } = renderHook(() => useFeatureStatuses());
    await waitFor(() => expect(mocks.getFeatureStatuses).toHaveBeenCalledTimes(1));

    const captured = [...(mocks.listeners.get("feature_quarantined") ?? [])];
    expect(captured.length).toBeGreaterThan(0);

    unmount();

    act(() => {
      for (const fn of captured) {
        fn({ feature_id: "lyrics", last_error: "boom" });
      }
    });

    expect(mocks.getFeatureStatuses).toHaveBeenCalledTimes(1);
  });
});
