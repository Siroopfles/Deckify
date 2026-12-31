import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";

vi.mock("@decky/ui", async () => {
  const { createDeckyUiMock } = await import("../../test/deckyUiMock");
  const base = createDeckyUiMock();
  return {
    ...base,
    Dropdown: (props: Record<string, unknown>) =>
      React.createElement(base.DropdownItem, props as Parameters<typeof base.DropdownItem>[0]),
    GamepadButton: {
      DIR_UP: 9,
      DIR_DOWN: 10,
      DIR_LEFT: 11,
      DIR_RIGHT: 12,
    },
  };
});

vi.mock("../../shared/components/DeckifyImage", () => ({
  DeckifyImage: (props: Record<string, unknown>) => (
    <div data-testid="deckify-image" data-src={String(props.src ?? "")} />
  ),
}));

vi.mock("@decky/api", () => ({
  callable: () => async () => ({}),
}));

import { NowPlayingTab, NowPlayingTabProps, ProgressScrubBar, parsePodcastChapters } from "./NowPlayingTab";
import { StatusResponse } from "../../contracts/types";
import { setUiLanguage } from "../../i18n";

function makeStatus(overrides: Partial<StatusResponse> = {}): StatusResponse {
  return {
    authenticated: true,
    running: true,
    librespot_running: false,
    spotify_client_running: true,
    play_state: "playing",
    track: null,
    position_ms: 30000,
    is_playing: true,
    volume: 60,
    shuffle_state: false,
    repeat_state: "off",
    is_liked: false,
    audio_backend: "spotify_client",
    playback_speed: 1.0,
    track_meta: {
      id: "t1",
      name: "Sample Item",
      artist: "Sample Creator",
      album: "Sample Collection",
      uri: "spotify:track:t1",
      duration_ms: 240000,
      media_type: "track",
    },
    ...overrides,
  };
}

function makeProps(overrides: Partial<NowPlayingTabProps> = {}): NowPlayingTabProps {
  return {
    status: makeStatus(),
    currentPositionMs: 30000,
    handlePlayPause: vi.fn(),
    handleNext: vi.fn(),
    handlePrev: vi.fn(),
    handleToggleRepeat: vi.fn(),
    handleToggleLike: vi.fn(),
    handleSeekDelta: vi.fn(),
    handleVolumeDelta: vi.fn(),
    onSetShuffle: vi.fn(),
    onSeekPlayback: vi.fn(),
    onOpenActions: vi.fn(),
    playbackSpeed: 1.0,
    onSetPlaybackSpeed: vi.fn(),
    ...overrides,
  };
}

describe("NowPlayingTab POD-01 transport controls", () => {
  beforeEach(() => {
    setUiLanguage("en");
    vi.clearAllMocks();
  });

  it("renders Previous/Next transport buttons and omits speed Dropdown for music tracks", () => {
    const { container } = render(
      <NowPlayingTab
        {...makeProps({
          status: makeStatus({
            track_meta: { id: "m1", name: "Music Track", artist: "Band", album: "LP", uri: "spotify:track:m1", duration_ms: 180000, media_type: "track" },
          }),
        })}
      />,
    );

    expect(container.querySelectorAll('[aria-label="Previous"]')).toHaveLength(1);
    expect(container.querySelectorAll('[aria-label="Next"]')).toHaveLength(1);
    expect(container.querySelectorAll('[aria-label="Rewind 15s"]')).toHaveLength(0);
    expect(container.querySelectorAll('[aria-label="Forward 15s"]')).toHaveLength(0);
    expect(container.querySelectorAll("select")).toHaveLength(0);
    expect(container.querySelectorAll('[flow-children="row"]')).toHaveLength(0);
  });

  it("replaces Previous/Next with -15s and +15s buttons calling handleSeekDelta for podcast episodes", () => {
    const handleSeekDelta = vi.fn();
    const { container } = render(
      <NowPlayingTab
        {...makeProps({
          handleSeekDelta,
          status: makeStatus({
            track_meta: { id: "ep1", name: "Podcast Episode", artist: "Host", album: "Show", uri: "spotify:episode:ep1", duration_ms: 1800000, media_type: "episode" },
          }),
        })}
      />,
    );

    expect(container.querySelectorAll('[aria-label="Previous"]')).toHaveLength(0);
    expect(container.querySelectorAll('[aria-label="Next"]')).toHaveLength(0);
    const rewind = container.querySelector('[aria-label="Rewind 15s"]') as HTMLElement;
    const forward = container.querySelector('[aria-label="Forward 15s"]') as HTMLElement;
    fireEvent.focus(rewind);
    fireEvent.click(rewind);
    fireEvent.click(forward);
    expect(handleSeekDelta).toHaveBeenNthCalledWith(1, -15);
    expect(handleSeekDelta).toHaveBeenNthCalledWith(2, 15);
  });

  it("renders speed Dropdown with 7 options (0.5x..2.0x) on spotify_client and invokes onSetPlaybackSpeed(1.5)", () => {
    const onSetPlaybackSpeed = vi.fn();
    const { container } = render(
      <NowPlayingTab
        {...makeProps({
          playbackSpeed: 1.0,
          onSetPlaybackSpeed,
          status: makeStatus({
            audio_backend: "spotify_client",
            track_meta: { id: "ep2", name: "Episode 2", artist: "Host", album: "Show", uri: "spotify:episode:ep2", duration_ms: 900000, media_type: "episode" },
          }),
        })}
      />,
    );

    const select = container.querySelector("select") as HTMLSelectElement;
    expect(select).not.toBeNull();
    expect(select.options).toHaveLength(7);
    expect(select.disabled).toBe(false);
    fireEvent.change(select, { target: { value: "1.5" } });
    expect(onSetPlaybackSpeed).toHaveBeenCalledWith(1.5);
  });

  it("disables speed Dropdown and renders helper caption on librespot backend", () => {
    const { container } = render(
      <NowPlayingTab
        {...makeProps({
          status: makeStatus({
            audio_backend: "librespot",
            track_meta: { id: "ab1", name: "Audiobook Chapter", artist: "Author", album: "Book", uri: "spotify:chapter:ab1", duration_ms: 1200000, media_type: "audiobook" },
          }),
        })}
      />,
    );

    const select = container.querySelector("select") as HTMLSelectElement;
    expect(select.disabled).toBe(true);
    expect(container.textContent).toContain("Playback speed requires Official Spotify Client");
  });
});

describe("ProgressScrubBar scrubbing & accessibility", () => {
  beforeEach(() => {
    setUiLanguage("en");
  });

  it("renders accessible role=slider without -15s/+15s buttons and handles click-to-seek", () => {
    const onSeekPlayback = vi.fn();
    const { container } = render(
      <ProgressScrubBar
        durationMs={200000}
        currentPositionMs={20000}
        handleSeekDelta={vi.fn()}
        onSeekPlayback={onSeekPlayback}
      />,
    );

    expect(container.textContent).not.toContain("-15s");
    expect(container.textContent).not.toContain("+15s");

    const focusable = container.querySelector('[aria-label="Seek Playback"]') as HTMLElement;
    expect(focusable).not.toBeNull();
    fireEvent.focus(focusable);

    const slider = container.querySelector('[role="slider"]') as HTMLElement;
    expect(slider).not.toBeNull();
    expect(slider.style.touchAction).toBe("none");
    expect(slider.style.userSelect).toBe("none");

    Object.defineProperty(slider, "getBoundingClientRect", {
      value: () => ({ left: 100, width: 200, right: 300, top: 0, bottom: 20, height: 20 }),
    });
    fireEvent.click(slider, { clientX: 150 });
    expect(onSeekPlayback).toHaveBeenCalledWith(50000);
  });
});

describe("NowPlayingTab AI DJ, Jam, DJ interlude, TV Mode, actions & idle state", () => {
  beforeEach(() => {
    setUiLanguage("en");
  });

  it("renders AI DJ Speaking indicator and Next DJ Vibe button", () => {
    const onPlayAiDj = vi.fn();
    const { rerender } = render(
      <NowPlayingTab
        {...makeProps({
          status: makeStatus({ ai_dj_active: true, ai_dj_speaking: true }),
          onPlayAiDj,
        })}
      />,
    );
    expect(screen.getByTestId("ai-dj-indicator").textContent).toBe("AI DJ Speaking...");

    const djBtn = screen.getByTestId("now-playing-ai-dj-btn");
    expect(djBtn.textContent).toBe("Next DJ Vibe");
    fireEvent.click(djBtn);
    expect(onPlayAiDj).toHaveBeenCalledTimes(1);

    rerender(
      <NowPlayingTab
        {...makeProps({
          status: makeStatus({ audio_backend: "librespot", ai_dj_active: false, ai_dj_speaking: false }),
          onPlayAiDj,
        })}
      />,
    );
    expect(screen.queryByTestId("now-playing-ai-dj-btn")).toBeNull();
  });

  it("renders Spotify Jam controls for inactive and active host states", () => {
    const onOpenJamModal = vi.fn();
    const onEndJam = vi.fn();
    const { rerender } = render(
      <NowPlayingTab {...makeProps({ jamSession: { active: false }, onOpenJamModal })} />,
    );
    fireEvent.click(screen.getByTestId("now-playing-start-jam-btn"));
    expect(onOpenJamModal).toHaveBeenCalledTimes(1);

    rerender(
      <NowPlayingTab
        {...makeProps({
          jamSession: { active: true, guest_count: 3, is_host: true },
          onOpenJamModal,
          onEndJam,
        })}
      />,
    );
    const pill = screen.getByTestId("now-playing-jam-pill");
    expect(pill.textContent).toContain("Jam Active · 3");
    fireEvent.click(pill);
    expect(onOpenJamModal).toHaveBeenCalledTimes(2);
    fireEvent.click(screen.getByTestId("now-playing-end-jam-btn"));
    expect(onEndJam).toHaveBeenCalledTimes(1);
  });

  it("renders advancing dj-interlude-progress-bar when media_type is dj_interlude and duration_ms is 0", () => {
    render(
      <NowPlayingTab
        {...makeProps({
          currentPositionMs: 12500,
          status: makeStatus({
            ai_dj_active: true,
            ai_dj_speaking: true,
            track_meta: { id: "ai_dj_interlude", name: "DJ X", artist: "Spotify AI DJ", album: "AI DJ", uri: "spotify:narration:seg1", duration_ms: 0, media_type: "dj_interlude" },
          }),
        })}
      />,
    );
    const djBar = screen.getByTestId("dj-interlude-progress-bar");
    expect(djBar.textContent).toContain("DJ X");
    expect(djBar.textContent).toContain("0:12");
  });

  it("renders TV Mode pill button and invokes onEnterTvMode on click", () => {
    const onEnterTvMode = vi.fn();
    render(<NowPlayingTab {...makeProps({ onEnterTvMode })} />);
    const tvBtn = screen.getByTestId("now-playing-tv-mode-btn");
    expect(tvBtn.textContent).toContain("TV Mode");
    fireEvent.click(tvBtn);
    expect(onEnterTvMode).toHaveBeenCalledTimes(1);
  });

  it("invokes onOpenActions with current track when Add to Playlist button is clicked", () => {
    const onOpenActions = vi.fn();
    const status = makeStatus({
      track_meta: { id: "np-1", name: "Current Song", artist: "Current Artist", album: "Current Album", uri: "spotify:track:np-1", duration_ms: 210000, media_type: "track" },
    });
    const { container } = render(<NowPlayingTab {...makeProps({ onOpenActions, status })} />);
    fireEvent.click(container.querySelector('[aria-label="Add to Playlist"]') as HTMLElement);
    expect(onOpenActions).toHaveBeenCalledWith(status.track_meta);
  });

  it("renders Playback Idle heading and contract body when no track is active", () => {
    const { container } = render(
      <NowPlayingTab {...makeProps({ status: makeStatus({ track: null, track_meta: null }) })} />,
    );
    expect(container.querySelector("h1")?.textContent).toBe("Playback Idle");
    expect(container.querySelector("p")?.textContent).toBe(
      "Start playing on Spotify or pick a pinned playlist below to begin.",
    );
  });

  it("invokes handleToggleLike when Like or Unlike button is clicked", () => {
    const handleToggleLike = vi.fn();
    const { container, rerender } = render(
      <NowPlayingTab {...makeProps({ handleToggleLike, status: makeStatus({ is_liked: false }) })} />,
    );
    fireEvent.click(container.querySelector('[aria-label="Like"]') as HTMLElement);
    expect(handleToggleLike).toHaveBeenCalledTimes(1);

    rerender(
      <NowPlayingTab {...makeProps({ handleToggleLike, status: makeStatus({ is_liked: true }) })} />,
    );
    fireEvent.click(container.querySelector('[aria-label="Unlike"]') as HTMLElement);
    expect(handleToggleLike).toHaveBeenCalledTimes(2);
  });

  it("parses hh:mm:ss podcast chapter timestamps in parsePodcastChapters", () => {
    const chapters = parsePodcastChapters("0:00 Intro\n1:02:03 Deep Dive\n1:65:00 Invalid", 7200000);
    expect(chapters).toEqual([
      { startMs: 0, label: "Intro", timestampLabel: "0:00", durationMs: 3723000 },
      { startMs: 3723000, label: "Deep Dive", timestampLabel: "1:02:03", durationMs: 3477000 },
    ]);
  });

  it("applies Phase 56 design-system classes to hero, timestamps, and pills", () => {
    const { container } = render(
      <NowPlayingTab
        {...makeProps({
          status: makeStatus({
            context_uri: "spotify:playlist:pl-1",
            track_meta: {
              id: "t1",
              name: "Styled Track",
              artist: "Styled Artist",
              artist_id: "art-1",
              album: "Styled Album",
              album_id: "alb-1",
              uri: "spotify:track:t1",
              duration_ms: 240000,
              media_type: "track",
            },
          }),
        })}
      />,
    );

    expect(container.querySelector(".deckify-np")).not.toBeNull();
    expect(container.querySelector(".deckify-np-hero")).not.toBeNull();
    expect(container.querySelector(".deckify-tabular")).not.toBeNull();
    expect(screen.getByTestId("context-jump-chips").className).toContain("deckify-np-chips");
    expect(screen.getByTestId("context-jump-artist").className).toContain("deckify-chip");
    expect(screen.getByTestId("now-playing-tv-mode-btn").className).toContain("deckify-pill");
  });
});
