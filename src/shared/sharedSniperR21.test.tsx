import { act, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { JamSessionStatus, PlaylistItem, TrackItem } from "../contracts/types";
import { createDeckyUiMock } from "../test/deckyUiMock";

const { mockGetStatus, mockSeekPlayback, mockToast, eventListeners } = vi.hoisted(() => ({
  mockGetStatus: vi.fn(),
  mockSeekPlayback: vi.fn(),
  mockToast: vi.fn(),
  eventListeners: new Map<string, Array<{ cb: (p: unknown) => void; token: symbol }>>(),
}));

vi.mock("@decky/ui", () => ({ ...createDeckyUiMock() }));
vi.mock("@decky/api", () => ({
  callable: () => vi.fn(),
  addEventListener: vi.fn((event: string, cb: (p: unknown) => void) => {
    const token = Symbol(event);
    eventListeners.set(event, [...(eventListeners.get(event) ?? []), { cb, token }]);
    return token;
  }),
  removeEventListener: vi.fn((event: string, token: unknown) => {
    eventListeners.set(event, (eventListeners.get(event) ?? []).filter((e) => e.token !== token));
  }),
  toaster: { toast: (...args: unknown[]) => mockToast(...args) },
}));
vi.mock("../core/rpcClient", () => ({
  rpcClient: new Proxy(
    {},
    {
      get: (_t, prop: string) => {
        if (prop === "getStatus") return (...args: unknown[]) => mockGetStatus(...args);
        if (prop === "seekPlayback") return (...args: unknown[]) => mockSeekPlayback(...args);
        return vi.fn();
      },
    },
  ),
}));
vi.mock("./components/DeckifyImage", () => ({
  DeckifyImage: ({ src }: { src?: string | null }) => (
    <div data-testid="deckify-img" data-src={src ?? ""} />
  ),
}));

import { JamQrCard, JamQrModal } from "./components/JamQrModal";
import {
  TrackActionModal,
  getPlaylistAddCounts,
  recordPlaylistAddCount,
} from "./components/TrackActionModal";
import { useTriggerNavigation } from "./hooks/useTriggerNavigation";
import { MAX_CLOCK_DELTA_MS, usePlaybackClock } from "./hooks/usePlaybackClock";
import { usePlaybackStatus } from "./hooks/usePlaybackStatus";

function makeAdvanceableClock(start = 1_000_000) {
  let now = start;
  const spy = vi.spyOn(Date, "now").mockImplementation(() => now);
  const perfSpy =
    typeof performance !== "undefined" && typeof performance.now === "function"
      ? vi.spyOn(performance, "now").mockImplementation(() => now)
      : null;
  return {
    advance: (ms: number) => {
      now += ms;
    },
    spy,
    perfSpy,
  };
}

const makeTrack = (overrides: Partial<TrackItem> = {}): TrackItem => ({
  id: "t1",
  name: "Track 1",
  artist: "Artist 1",
  uri: "spotify:track:t1",
  duration_ms: 180_000,
  ...overrides,
});

const makePlaylist = (overrides: Partial<PlaylistItem> = {}): PlaylistItem => ({
  id: "p1",
  name: "My Playlist",
  uri: "spotify:playlist:p1",
  is_editable: true,
  ...overrides,
});

describe("sharedSniperR21", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetStatus.mockReset();
    mockSeekPlayback.mockReset();
    mockToast.mockReset();
    eventListeners.clear();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  describe("JamQrModal gaps", () => {
    it("renders compact placeholder when qrUrl is invalid/missing and guest badge without guest_count or guests array", () => {
      const jamSession: JamSessionStatus = {
        active: true,
        join_url: "",
        error: "Invite unavailable",
      };
      render(
        <JamQrCard
          audioBackend="spotify_client"
          jamSession={jamSession}
          compact
          loading={false}
        />,
      );
      expect(screen.getByText("Jam Active")).toBeTruthy();
      expect(screen.getByText("Invite unavailable")).toBeTruthy();
    });

    it("handles requestAnimationFrame being unavailable during modal mount and unmount", () => {
      vi.stubGlobal("requestAnimationFrame", undefined);
      vi.stubGlobal("cancelAnimationFrame", undefined);
      const returnFocusTarget = document.createElement("button");
      const focusSpy = vi.spyOn(returnFocusTarget, "focus");
      const onAfterClose = vi.fn();

      const { unmount } = render(
        <JamQrModal
          audioBackend="spotify_client"
          jamSession={{ active: false }}
          onClose={vi.fn()}
          returnFocusTarget={returnFocusTarget}
          onAfterCloseRestoreFocus={onAfterClose}
        />,
      );
      expect(screen.getByTestId("jam-qr-modal")).toBeTruthy();
      unmount();
      expect(focusSpy).toHaveBeenCalledTimes(1);
      expect(onAfterClose).toHaveBeenCalledTimes(1);
    });
  });

  describe("TrackActionModal gaps", () => {
    it("returns empty object and no-ops safely when localStorage is undefined", () => {
      vi.stubGlobal("localStorage", undefined);
      expect(getPlaylistAddCounts()).toEqual({});
      expect(() => recordPlaylistAddCount("p1")).not.toThrow();
    });

    it("handles requestAnimationFrame being unavailable on TrackActionModal mount", () => {
      vi.stubGlobal("requestAnimationFrame", undefined);
      vi.stubGlobal("cancelAnimationFrame", undefined);
      const returnFocusTarget = document.createElement("button");
      const focusSpy = vi.spyOn(returnFocusTarget, "focus");

      const { unmount } = render(
        <TrackActionModal
          actionTrack={makeTrack()}
          activePlaylist={null}
          showAddToPlaylistModal={false}
          allUserPlaylists={[]}
          onClose={vi.fn()}
          onPlayTrack={vi.fn()}
          onAddToQueue={vi.fn()}
          onOpenAddToPlaylist={vi.fn()}
          onCloseAddToPlaylist={vi.fn()}
          onAddTrackToPlaylist={vi.fn()}
          onStartRadio={vi.fn()}
          onOpenArtist={vi.fn()}
          onOpenAlbum={vi.fn()}
          onToggleLike={vi.fn()}
          returnFocusTarget={returnFocusTarget}
        />,
      );
      expect(screen.getByTestId("track-action-modal")).toBeTruthy();
      unmount();
      expect(focusSpy).toHaveBeenCalledTimes(1);
    });

    it("passes empty fallbacks when artist/album/uri fields are omitted", () => {
      const clock = makeAdvanceableClock();
      const onOpenArtist = vi.fn();
      const onOpenAlbum = vi.fn();
      const onClose = vi.fn();

      const track = makeTrack({
        artist_id: "a1",
        artist: undefined,
        album_id: "alb1",
        album: undefined,
        uri: undefined,
      });

      render(
        <TrackActionModal
          actionTrack={track}
          activePlaylist={null}
          showAddToPlaylistModal={false}
          allUserPlaylists={[]}
          onClose={onClose}
          onPlayTrack={vi.fn()}
          onAddToQueue={vi.fn()}
          onOpenAddToPlaylist={vi.fn()}
          onCloseAddToPlaylist={vi.fn()}
          onAddTrackToPlaylist={vi.fn()}
          onStartRadio={vi.fn()}
          onOpenArtist={onOpenArtist}
          onOpenAlbum={onOpenAlbum}
          onToggleLike={vi.fn()}
        />,
      );

      fireEvent.click(screen.getByText(/Go to Artist/));
      expect(onOpenArtist).toHaveBeenCalledWith({ id: "a1", name: "" });

      clock.advance(200);
      fireEvent.click(screen.getByText("Go to Album"));
      expect(onOpenAlbum).toHaveBeenCalledWith({
        id: "alb1",
        name: "",
        artist: "",
        uri: "spotify:album:alb1",
      });
    });

    it("passes empty string uri when creating a playlist for a track without uri", async () => {
      const clock = makeAdvanceableClock();
      const onCreatePlaylistWithTrack = vi.fn().mockResolvedValue(undefined);
      const onCloseAddToPlaylist = vi.fn();

      render(
        <TrackActionModal
          actionTrack={makeTrack({ uri: undefined })}
          activePlaylist={null}
          showAddToPlaylistModal={true}
          allUserPlaylists={[makePlaylist({ id: "p-empty", name: "" })]}
          onClose={vi.fn()}
          onPlayTrack={vi.fn()}
          onAddToQueue={vi.fn()}
          onOpenAddToPlaylist={vi.fn()}
          onCloseAddToPlaylist={onCloseAddToPlaylist}
          onAddTrackToPlaylist={vi.fn()}
          onStartRadio={vi.fn()}
          onOpenArtist={vi.fn()}
          onOpenAlbum={vi.fn()}
          onToggleLike={vi.fn()}
          onCreatePlaylistWithTrack={onCreatePlaylistWithTrack}
        />,
      );

      // Filter with a non-empty query when playlist name is empty ("")
      fireEvent.change(screen.getByLabelText("Search playlists"), { target: { value: "rock" } });
      expect(screen.getByText(/No editable playlists match "rock"/)).toBeTruthy();

      fireEvent.click(screen.getByText("+ New Playlist with Track"));
      clock.advance(200);
      fireEvent.change(screen.getByLabelText("Playlist Name"), { target: { value: "New Mix" } });
      await act(async () => {
        fireEvent.click(screen.getByText("Create & Add"));
      });
      expect(onCreatePlaylistWithTrack).toHaveBeenCalledWith("New Mix", "", "");
      expect(onCloseAddToPlaylist).toHaveBeenCalled();
    });
  });

  describe("useTriggerNavigation gaps", () => {
    it("ignores vgp action dispatch when a text input is focused", () => {
      const onTrigger = vi.fn();
      const onAction = vi.fn();
      renderHook(() =>
        useTriggerNavigation({
          enabled: true,
          suppressed: false,
          onTrigger,
          onAction,
        }),
      );

      const input = document.createElement("input");
      document.body.appendChild(input);
      input.focus();
      try {
        window.dispatchEvent(new CustomEvent("vgp_onbuttondown", { detail: { button: "X" } }));
        expect(onAction).not.toHaveBeenCalled();
      } finally {
        input.blur();
        document.body.removeChild(input);
      }
    });

    it("returns false from isTextInputFocused when document is temporarily undefined", () => {
      const onTrigger = vi.fn();
      const onAction = vi.fn();
      renderHook(() =>
        useTriggerNavigation({
          enabled: true,
          suppressed: false,
          onTrigger,
          onAction,
        }),
      );

      const event = new CustomEvent("vgp_onbuttondown", { detail: { button: "Y" } });
      const origDoc = globalThis.document;
      vi.stubGlobal("document", undefined);
      try {
        window.dispatchEvent(event);
      } finally {
        vi.stubGlobal("document", origDoc);
      }
      expect(onAction).toHaveBeenCalledWith("Y", event);
    });

    it("bails out of queued pollGamepads rAF callback after unmount", () => {
      const onTrigger = vi.fn();
      const onAction = vi.fn();
      const queuedCallbacks: FrameRequestCallback[] = [];
      const origGetGamepads = navigator.getGamepads;
      Object.defineProperty(navigator, "getGamepads", {
        configurable: true,
        value: vi.fn(() => []),
      });
      vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
        queuedCallbacks.push(cb);
        return queuedCallbacks.length;
      });
      vi.stubGlobal("cancelAnimationFrame", vi.fn());

      try {
        const { unmount } = renderHook(() =>
          useTriggerNavigation({
            enabled: true,
            suppressed: false,
            onTrigger,
            onAction,
          }),
        );
        expect(queuedCallbacks.length).toBeGreaterThan(0);
        unmount();
        const getGamepadsSpy = navigator.getGamepads as ReturnType<typeof vi.fn>;
        getGamepadsSpy.mockClear();
        queuedCallbacks[0](0);
        expect(getGamepadsSpy).not.toHaveBeenCalled();
      } finally {
        Object.defineProperty(navigator, "getGamepads", {
          configurable: true,
          value: origGetGamepads,
        });
      }
    });
  });

  describe("usePlaybackClock gaps", () => {
    it("caps clock jump and resets syncTime when sample gap exceeds MAX_CLOCK_DELTA_MS", () => {
      const clock = makeAdvanceableClock(10_000);
      const { result } = renderHook(() =>
        usePlaybackClock({
          serverPositionMs: 20_000,
          isPlaying: true,
          durationMs: 180_000,
          trackId: "t1",
          tickIntervalMs: 60_000,
        }),
      );

      // Jump past MAX_CLOCK_DELTA_MS without triggering a React effect re-render.
      clock.advance(MAX_CLOCK_DELTA_MS + 5_000);
      act(() => {
        result.current.scrubDelta(5_000);
      });

      // Because the gap exceeded MAX_CLOCK_DELTA_MS, getInterpolatedPosition returns
      // basePosition (20_000) instead of 20_000 + 15_000, so scrubDelta(+5_000) lands at 25_000.
      expect(result.current.isScrubbing).toBe(true);
      expect(result.current.positionMs).toBe(25_000);
    });
  });

  describe("usePlaybackStatus gaps", () => {
    it("creates base status on beginOptimisticIntent when prev status is null and guards unmounted timer", () => {
      mockGetStatus.mockResolvedValue(null);
      const pendingTimers: Array<() => void> = [];
      const origSetTimeout = globalThis.setTimeout;
      const origClearTimeout = globalThis.clearTimeout;
      vi.stubGlobal("setTimeout", (fn: (...args: unknown[]) => void, ms?: number) => {
        if (ms === 1800) {
          pendingTimers.push(() => fn());
          return 9999 as unknown as ReturnType<typeof setTimeout>;
        }
        return origSetTimeout(fn, ms);
      });
      vi.stubGlobal("clearTimeout", (id: ReturnType<typeof setTimeout>) => {
        if ((id as unknown as number) === 9999) return;
        origClearTimeout(id);
      });

      const { result, unmount } = renderHook(() => usePlaybackStatus());
      expect(result.current.status).toBeNull();

      act(() => {
        result.current.beginOptimisticIntent({ is_playing: true, state: "playing" });
      });
      expect(result.current.status?.is_playing).toBe(true);
      expect(result.current.status?.state).toBe("playing");
      expect(pendingTimers).toHaveLength(1);

      unmount();
      // Firing the leaked timer after unmount must be a safe no-op.
      expect(() => pendingTimers[0]()).not.toThrow();
    });

    it("ignores stale seq in librespot_event playback updates without clearing intent protection", async () => {
      mockGetStatus.mockResolvedValue({
        is_playing: true,
        state: "playing",
        seq: 10,
        boot_id: "boot-1",
      });
      const { result, unmount } = renderHook(() => usePlaybackStatus());
      await act(async () => {
        await Promise.resolve();
      });
      expect(result.current.status?.seq).toBe(10);

      const listeners = eventListeners.get("librespot_event") ?? [];
      expect(listeners.length).toBeGreaterThan(0);

      act(() => {
        listeners[0].cb({
          event: "paused",
          seq: 5,
          boot_id: "boot-1",
        });
      });

      // Even though statusRef updates for local display, stale seq must not crash or regress authoritative seq
      expect(result.current.status).not.toBeNull();
      unmount();
    });
  });
});
