import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { StatusResponse, SyncedLine, TrackItem, TrackMeta } from "../../contracts/types";
import { setUiLanguage } from "../../i18n";

vi.mock("@decky/ui", async () => {
  const { createDeckyUiMock } = await import("../../test/deckyUiMock");
  const mock = createDeckyUiMock();
  return {
    ...mock,
    GamepadButton: { DIR_UP: 9, DIR_DOWN: 10, DIR_LEFT: 11, DIR_RIGHT: 12 },
    Dropdown: (props: {
      rgOptions?: { data: unknown; label?: string }[];
      onChange?: (opt: { data: unknown }) => void;
      disabled?: boolean;
      selectedOption?: unknown;
    }) => (
      <select
        data-testid="mock-dropdown"
        disabled={props.disabled}
        value={String(props.selectedOption ?? "")}
        onChange={(e) => props.onChange?.({ data: Number(e.target.value) })}
      >
        {(props.rgOptions ?? []).map((o) => (
          <option key={String(o.data)} value={String(o.data)}>
            {o.label ?? String(o.data)}
          </option>
        ))}
      </select>
    ),
  };
});

vi.mock("@decky/api", () => ({
  addEventListener: vi.fn(),
  removeEventListener: vi.fn(),
  toaster: { toast: vi.fn() },
  callable: () => async () => ({}),
}));

const mockRpc = vi.hoisted(() => ({
  getAudioFeatures: vi.fn(),
  getTrackCanvas: vi.fn(),
  enterPocketMode: vi.fn(),
  setSetting: vi.fn(),
}));

vi.mock("../../core/rpcClient", () => ({
  rpcClient: new Proxy(
    {},
    {
      get: (_target, prop: string | symbol) => {
        if (typeof prop === "symbol" || prop === "then") return undefined;
        if (prop in mockRpc) {
          return (...args: unknown[]) =>
            (mockRpc as Record<string, (...a: unknown[]) => unknown>)[prop](...args);
        }
        return vi.fn().mockResolvedValue({ ok: true });
      },
    },
  ),
}));

vi.mock("../../shared/components/DeckifyImage", () => ({
  DeckifyImage: ({ src }: { src?: string }) => (
    <div data-testid="deckify-img" data-src={src ?? ""} />
  ),
}));

vi.mock("../../shared/components/VirtualList", async () => {
  const React = await import("react");
  return {
    VirtualList: React.forwardRef(
      (
        props: {
          items: TrackItem[];
          getItemKey?: (item: TrackItem, idx: number) => string | number;
          renderItem: (item: TrackItem, idx: number, focused: boolean) => React.ReactNode;
        },
        ref: React.ForwardedRef<{ scrollToIndex: (idx: number, opts?: unknown) => void }>,
      ) => {
        React.useImperativeHandle(ref, () => ({ scrollToIndex: vi.fn() }));
        return (
          <div data-testid="mock-virtual-list">
            {props.items.map((item, idx) => (
              <div key={props.getItemKey ? props.getItemKey(item, idx) : idx}>
                {props.renderItem(item, idx, false)}
              </div>
            ))}
          </div>
        );
      },
    ),
  };
});

import { extractSpotifyTrackId } from "./NowPlayingControlsLeaf";
import { NowPlayingTab, ProgressScrubBar, type NowPlayingTabProps } from "./NowPlayingTab";
import { LyricsTab, type LyricsTabProps } from "./LyricsTab";
import { QueueTab } from "./QueueTab";

function makeTrack(overrides: Partial<TrackMeta> = {}): TrackMeta {
  return {
    id: "4uLU6hMCjMI75M1A2tKUQC",
    name: "Midnight Track",
    artist: "Night Artist",
    album: "Night Album",
    duration_ms: 200000,
    uri: "spotify:track:4uLU6hMCjMI75M1A2tKUQC",
    media_type: "track",
    ...overrides,
  };
}

function makeStatus(overrides: Partial<StatusResponse> = {}): StatusResponse {
  return {
    authenticated: true,
    running: true,
    librespot_running: false,
    spotify_client_running: true,
    play_state: "playing",
    track: null,
    track_meta: makeTrack(),
    position_ms: 40000,
    is_playing: true,
    volume: 65,
    shuffle_state: false,
    repeat_state: "off",
    audio_backend: "spotify_client",
    device_scope: "local",
    settings: {
      audio_features_badges_enabled: false,
      canvas_enabled: false,
    },
    ...overrides,
  } as unknown as StatusResponse;
}

function makeNowPlayingProps(overrides: Partial<NowPlayingTabProps> = {}): NowPlayingTabProps {
  return {
    status: makeStatus(),
    currentPositionMs: 40000,
    handlePlayPause: vi.fn(),
    handleNext: vi.fn(),
    handlePrev: vi.fn(),
    handleToggleRepeat: vi.fn(),
    handleToggleLike: vi.fn(),
    handleSeekDelta: vi.fn(),
    handleVolumeDelta: vi.fn(),
    onSetShuffle: vi.fn(),
    ...overrides,
  };
}

const SAMPLE_SYNCED_LYRICS: SyncedLine[] = [
  { time_ms: 0, text: "First line" },
  { time_ms: 5000, text: "Second line" },
];

function makeLyricsProps(overrides: Partial<LyricsTabProps> = {}): LyricsTabProps {
  return {
    trackName: "Midnight Track",
    artistName: "Night Artist",
    lyricsSource: "LRCLIB",
    lyricsCached: false,
    handleNextLyricsSource: vi.fn(),
    loadingLyrics: false,
    syncedLyrics: SAMPLE_SYNCED_LYRICS,
    currentLineIndex: 0,
    onSeekPlayback: vi.fn(),
    ...overrides,
  };
}

function makeQueueTrack(id: string, overrides: Partial<TrackItem> = {}): TrackItem {
  return {
    id,
    uri: `spotify:track:${id}`,
    name: `Song ${id}`,
    artist: `Artist ${id}`,
    duration_ms: 180000,
    is_liked: false,
    ...overrides,
  };
}

describe("playbackSniperR22", () => {
  const originalScrollIntoView = Element.prototype.scrollIntoView;

  beforeEach(() => {
    vi.clearAllMocks();
    setUiLanguage("en");
    mockRpc.getAudioFeatures.mockResolvedValue({ ok: true, features: {} });
    mockRpc.getTrackCanvas.mockResolvedValue({ ok: false, canvas_url: null });
    mockRpc.enterPocketMode.mockResolvedValue({ ok: true });
    mockRpc.setSetting.mockResolvedValue({ ok: true });
  });

  afterEach(() => {
    Element.prototype.scrollIntoView = originalScrollIntoView;
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  describe("NowPlayingControlsLeaf gaps", () => {
    it("extractSpotifyTrackId handles non-string uri fallback (B21[1])", () => {
      expect(
        extractSpotifyTrackId({ id: "", uri: 123 as unknown as string } as unknown as TrackMeta),
      ).toBeNull();
    });

    it("triggers onOpenActions when clicking Add to Playlist (S101, F23)", () => {
      const onOpenActions = vi.fn();
      const track = makeTrack();
      render(
        <NowPlayingTab
          {...makeNowPlayingProps({
            status: makeStatus({ track_meta: track }),
            onOpenActions,
          })}
        />,
      );

      fireEvent.click(screen.getByLabelText("Add to Playlist"));
      expect(onOpenActions).toHaveBeenCalledTimes(1);
      expect(onOpenActions).toHaveBeenCalledWith(track);
    });
  });

  describe("LyricsTab gaps", () => {
    it("scrolls active synced lyric line into view when scrollIntoView is defined (S72, B48[0])", () => {
      const scrollSpy = vi.fn();
      Element.prototype.scrollIntoView = scrollSpy;

      render(<LyricsTab {...makeLyricsProps({ currentLineIndex: 1 })} />);
      expect(scrollSpy).toHaveBeenCalledWith({ behavior: "smooth", block: "center" });
    });

    it("calls provided onToggleKaraoke and onToggleTranslation callbacks (S97, B66[0], S103, B67[0])", () => {
      const onToggleKaraoke = vi.fn();
      const onToggleTranslation = vi.fn();

      render(
        <LyricsTab
          {...makeLyricsProps({
            onToggleKaraoke,
            onToggleTranslation,
          })}
        />,
      );

      fireEvent.click(screen.getByTestId("lyrics-karaoke-toggle"));
      expect(onToggleKaraoke).toHaveBeenCalledTimes(1);

      fireEvent.click(screen.getByTestId("lyrics-translation-toggle"));
      expect(onToggleTranslation).toHaveBeenCalledTimes(1);
    });

    it("swallows rpcClient.setSetting rejection on local karaoke toggle (F29)", async () => {
      mockRpc.setSetting.mockRejectedValueOnce(new Error("persist failed"));

      render(<LyricsTab {...makeLyricsProps()} />);
      await act(async () => {
        fireEvent.click(screen.getByTestId("lyrics-karaoke-toggle"));
        await Promise.resolve();
      });

      expect(mockRpc.setSetting).toHaveBeenCalledWith("lyrics_karaoke_enabled", false);
    });

    it("suppresses console.error when abortable lyrics action rejects with AbortError (B62[1])", async () => {
      const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
      const abortErr = Object.assign(new Error("aborted"), { name: "AbortError" });
      const handleNextLyricsSource = vi.fn().mockRejectedValueOnce(abortErr);

      render(<LyricsTab {...makeLyricsProps({ handleNextLyricsSource })} />);
      await act(async () => {
        fireEvent.click(screen.getByText(/Try Next Source/i));
        await Promise.resolve();
        await Promise.resolve();
      });

      expect(handleNextLyricsSource).toHaveBeenCalledTimes(1);
      expect(errorSpy).not.toHaveBeenCalled();
    });
  });

  describe("QueueTab gaps", () => {
    it("does not call handleToggleLike when queue track id is empty (B31[1])", () => {
      const handleToggleLike = vi.fn();
      const trackNoId = makeQueueTrack("no-id", { id: "" });

      render(<QueueTab queueTracks={[trackNoId]} handleToggleLike={handleToggleLike} />);
      const heartSvg = document.querySelector("svg");
      expect(heartSvg).toBeTruthy();
      fireEvent.click(heartSvg!.parentElement!);
      expect(handleToggleLike).not.toHaveBeenCalled();
    });

    it("removes single track in queue without adjacentRowKey (B39[1])", () => {
      const onRemoveQueueTrack = vi.fn();
      const soleTrack = makeQueueTrack("sole");

      render(
        <QueueTab
          queueTracks={[soleTrack]}
          handleToggleLike={vi.fn()}
          onRemoveQueueTrack={onRemoveQueueTrack}
        />,
      );

      fireEvent.click(screen.getByLabelText("Remove track"));
      expect(onRemoveQueueTrack).toHaveBeenCalledTimes(1);
      expect(onRemoveQueueTrack).toHaveBeenCalledWith(soleTrack, 0);
    });
  });

  describe("NowPlayingTab gaps", () => {
    it("normalizes missing pointerId to null on pointerdown (B28[1])", () => {
      const onSeekPlayback = vi.fn();
      render(
        <ProgressScrubBar
          durationMs={200000}
          currentPositionMs={40000}
          handleSeekDelta={vi.fn()}
          onSeekPlayback={onSeekPlayback}
        />,
      );

      const slider = screen.getByRole("slider", { name: "Seek" });
      vi.spyOn(slider, "getBoundingClientRect").mockReturnValue({
        left: 0,
        right: 200,
        width: 200,
        top: 0,
        bottom: 20,
        height: 20,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      });

      const downEv = new Event("pointerdown", { bubbles: true, cancelable: true });
      Object.defineProperty(downEv, "pointerId", { value: undefined });
      Object.defineProperty(downEv, "pointerType", { value: "touch" });
      Object.defineProperty(downEv, "clientX", { value: 100 });
      act(() => {
        slider.dispatchEvent(downEv);
      });

      const upEv = new Event("pointerup");
      Object.defineProperty(upEv, "clientX", { value: 100 });
      act(() => {
        window.dispatchEvent(upEv);
      });
      expect(onSeekPlayback).toHaveBeenCalledWith(100000);
    });

    it("handles non-ok canvas response (B54[1]) and rejection after unmount (B58[1])", async () => {
      mockRpc.getTrackCanvas.mockResolvedValueOnce({ ok: false, canvas_url: null });
      const status = makeStatus({
        settings: {
          canvas_enabled: true,
          audio_features_badges_enabled: false,
        } as unknown as StatusResponse["settings"],
      });

      const { unmount: unmount1 } = render(<NowPlayingTab {...makeNowPlayingProps({ status })} />);
      await waitFor(() => {
        expect(mockRpc.getTrackCanvas).toHaveBeenCalledTimes(1);
      });
      expect(screen.queryByTestId("now-playing-canvas-video")).toBeNull();
      unmount1();

      let rejectCanvas!: (err: unknown) => void;
      mockRpc.getTrackCanvas.mockImplementationOnce(
        () =>
          new Promise((_resolve, reject) => {
            rejectCanvas = reject;
          }),
      );
      const { unmount: unmount2 } = render(<NowPlayingTab {...makeNowPlayingProps({ status })} />);
      await waitFor(() => {
        expect(mockRpc.getTrackCanvas).toHaveBeenCalledTimes(2);
      });
      unmount2();

      await act(async () => {
        rejectCanvas(new Error("late canvas failure"));
        await Promise.resolve();
      });
    });
  });
});
