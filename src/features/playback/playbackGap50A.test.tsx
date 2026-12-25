import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";

vi.mock("@decky/ui", async () => {
  const { createDeckyUiMock } = await import("../../test/deckyUiMock");
  const base = createDeckyUiMock();
  return {
    ...base,
    Dropdown: (props: Record<string, unknown>) =>
      React.createElement(base.DropdownItem, props as Parameters<typeof base.DropdownItem>[0]),
    SliderField: (props: {
      label?: string;
      value?: number;
      min?: number;
      max?: number;
      onChange?: (val: number) => void;
    }) => (
      <label>
        <span>{props.label}</span>
        <input
          type="range"
          data-testid="mock-slider"
          aria-label={props.label}
          min={props.min ?? 0}
          max={props.max ?? 100}
          value={props.value ?? 0}
          onChange={(e) => props.onChange?.(Number(e.target.value))}
        />
      </label>
    ),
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

vi.mock("../../shared/components/VirtualList", () => ({
  VirtualList: ({
    items,
    renderItem,
    emptyState,
  }: {
    items: unknown[];
    renderItem: (item: unknown, idx: number, focused: boolean) => React.ReactNode;
    emptyState?: React.ReactNode;
  }) => {
    if (!items || items.length === 0) return <>{emptyState ?? null}</>;
    return (
      <div data-testid="virtual-list-mock">
        {items.map((item, idx) => (
          <div key={idx}>{renderItem(item, idx, false)}</div>
        ))}
      </div>
    );
  },
}));

vi.mock("@decky/api", () => ({
  callable: () => async () => ({}),
}));

vi.mock("../../core/themeBus", () => ({
  useAccentTheme: () => ({ animationsSuspended: false }),
}));

const mockRpc = {
  getAudioFeatures: vi.fn(),
  getTrackCanvas: vi.fn(),
  enterPocketMode: vi.fn(),
  getDevices: vi.fn(),
  pullPlaybackToDeck: vi.fn(),
  startSpotifyClient: vi.fn(),
  startLibrespot: vi.fn(),
  transferPlayback: vi.fn(),
  setDeviceVolume: vi.fn(),
  getStatus: vi.fn(),
  sendWolPacket: vi.fn(),
  checkWolHostStatus: vi.fn(),
  setSetting: vi.fn(),
};

vi.mock("../../core/rpcClient", () => ({
  rpcClient: {
    getAudioFeatures: (...args: unknown[]) => mockRpc.getAudioFeatures(...args),
    getTrackCanvas: (...args: unknown[]) => mockRpc.getTrackCanvas(...args),
    enterPocketMode: (...args: unknown[]) => mockRpc.enterPocketMode(...args),
    getDevices: (...args: unknown[]) => mockRpc.getDevices(...args),
    pullPlaybackToDeck: (...args: unknown[]) => mockRpc.pullPlaybackToDeck(...args),
    startSpotifyClient: (...args: unknown[]) => mockRpc.startSpotifyClient(...args),
    startLibrespot: (...args: unknown[]) => mockRpc.startLibrespot(...args),
    transferPlayback: (...args: unknown[]) => mockRpc.transferPlayback(...args),
    setDeviceVolume: (...args: unknown[]) => mockRpc.setDeviceVolume(...args),
    getStatus: (...args: unknown[]) => mockRpc.getStatus(...args),
    sendWolPacket: (...args: unknown[]) => mockRpc.sendWolPacket(...args),
    checkWolHostStatus: (...args: unknown[]) => mockRpc.checkWolHostStatus(...args),
    setSetting: (...args: unknown[]) => mockRpc.setSetting(...args),
  },
}));

import {
  NowPlayingTab,
  NowPlayingTabProps,
  ProgressScrubBar,
  parsePodcastChapters,
} from "./NowPlayingTab";
import {
  AudioFeaturesBadgesRow,
  ConnectBanner,
  PodcastChaptersSection,
  VolumeBar,
  extractSpotifyTrackId,
  renderAiDjButton,
  renderAiDjIndicator,
  renderJamActionBar,
  renderNowPlayingProgress,
  resolveIsLossless,
} from "./NowPlayingControlsLeaf";
import {
  DevicesTab,
  canControlVolume,
  getDeviceTypeIcon,
  getEngineBadgeLabel,
  isLocalDevice,
  isValidWolIpv4,
  isValidWolMac,
  isValidWolPort,
  parseWolHosts,
} from "./DevicesTab";
import { QueueTab, escapeCssAttrValue } from "./QueueTab";
import { LyricsTab, LyricsNudgeToolbar } from "./LyricsTab";
import { StatusResponse, TrackItem } from "../../contracts/types";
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
      id: "4uLU6hMCjMI75M1A2tKUQC",
      name: "Sample Track",
      artist: "Sample Artist",
      album: "Sample Album",
      uri: "spotify:track:4uLU6hMCjMI75M1A2tKUQC",
      duration_ms: 240000,
      media_type: "track",
    },
    ...overrides,
  };
}

function makeNpProps(overrides: Partial<NowPlayingTabProps> = {}): NowPlayingTabProps {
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

function makeTrack(id: string, overrides: Partial<TrackItem> = {}): TrackItem {
  return {
    id,
    name: `Track ${id}`,
    artist: `Artist ${id}`,
    album: `Album ${id}`,
    uri: `spotify:track:${id}`,
    duration_ms: 180000,
    ...overrides,
  };
}

describe("NowPlayingTab & NowPlayingControlsLeaf gap coverage", () => {
  beforeEach(() => {
    setUiLanguage("en");
    vi.clearAllMocks();
    mockRpc.getAudioFeatures.mockResolvedValue({ features: {} });
    mockRpc.getTrackCanvas.mockResolvedValue({ ok: false, canvas_url: null });
    mockRpc.enterPocketMode.mockResolvedValue({ ok: true });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("parses podcast chapters, handles invalid inputs, and extracts Spotify track IDs", () => {
    expect(parsePodcastChapters("", 600000)).toEqual([]);
    const desc = [
      "00:00 Intro",
      "01:30 - Topic One",
      "01:30 Duplicate ignored",
      "01:75 Invalid seconds",
      "1:02:03 Hours invalid over duration",
      "05:00 Closing",
      "06:00 ",
    ].join("\n");
    const chapters = parsePodcastChapters(desc, 600000);
    expect(chapters).toHaveLength(3);
    expect(chapters[1].label).toBe("Topic One");
    expect(parsePodcastChapters("00:00 Only one", 600000)).toEqual([]);
    expect(parsePodcastChapters("00:00 Start\n1:00:00 Hour", 7200000)).toHaveLength(2);
    expect(parsePodcastChapters("00:00 Start\n1:65:00 Bad Min", 7200000)).toEqual([]);

    expect(extractSpotifyTrackId(null)).toBeNull();
    expect(extractSpotifyTrackId(makeTrack("4uLU6hMCjMI75M1A2tKUQC"))).toBe("4uLU6hMCjMI75M1A2tKUQC");
    expect(
      extractSpotifyTrackId(makeTrack("short", { uri: "spotify:track:4uLU6hMCjMI75M1A2tKUQC" })),
    ).toBe("4uLU6hMCjMI75M1A2tKUQC");
    expect(extractSpotifyTrackId(makeTrack("short", { uri: "spotify:episode:123" }))).toBeNull();
  });

  it("renders canvas video fallback, artwork, lossless badge, audio features, and pocket mode", async () => {
    mockRpc.getTrackCanvas.mockResolvedValue({
      ok: true,
      canvas_url: "https://canvaz.scdn.co/upload/video.mp4",
    });
    mockRpc.getAudioFeatures.mockResolvedValue({
      features: {
        "4uLU6hMCjMI75M1A2tKUQC": {
          bpm: 120,
          energy: 0.82,
          key_standard: "C Major",
          key_camelot: "8B",
        },
      },
    });
    const dispatchSpy = vi.spyOn(window, "dispatchEvent");
    const { rerender } = render(
      <NowPlayingTab
        {...makeNpProps({
          status: makeStatus({
            is_liked: true,
            repeat_state: "track",
            is_playing: false,
            shuffle_state: true,
            audio_stream_info: { is_lossless_rate: true },
            settings: {
              canvas_enabled: true,
              audio_features_badges_enabled: true,
              audio_features_key_format: "camelot",
              audio_features_external_fallback: true,
            } as unknown as StatusResponse["settings"],
          }),
        })}
      />,
    );

    const video = await screen.findByTestId("now-playing-canvas-video");
    expect(video.getAttribute("src")).toBe("https://canvaz.scdn.co/upload/video.mp4");
    expect(screen.getByText("LOSSLESS FLAC")).toBeTruthy();
    expect(await screen.findByTestId("audio-badge-bpm")).toBeTruthy();
    expect(screen.getByTestId("audio-badge-energy").textContent).toContain("82");
    expect(screen.getByTestId("audio-badge-key").textContent).toContain("8B");

    fireEvent.error(video);
    fireEvent.click(screen.getByTestId("now-playing-pocket-mode-btn"));
    expect(mockRpc.enterPocketMode).toHaveBeenCalledWith(false);
    expect(dispatchSpy).toHaveBeenCalled();

    rerender(
      <NowPlayingTab
        {...makeNpProps({
          status: makeStatus({
            track_meta: {
              id: "ep1",
              name: "Podcast",
              artist: "Host",
              album: "Show",
              uri: "spotify:episode:ep1",
              duration_ms: 600000,
              media_type: "episode",
              artwork_url: "https://img/art.jpg",
              description: "00:00 Intro\n02:00 Middle\n05:00 End",
            } as unknown as StatusResponse["track_meta"],
          }),
          currentPositionMs: 130000,
        })}
      />,
    );
    expect(screen.getByTestId("deckify-image")).toBeTruthy();
    expect(screen.getByTestId("current-chapter-label").textContent).toContain("Middle");
    fireEvent.click(screen.getByTestId("chapters-toggle-btn"));
    const rows = screen.getAllByTestId("chapter-row");
    expect(rows).toHaveLength(3);
    fireEvent.click(rows[2]);
    dispatchSpy.mockRestore();
  });

  it("handles ProgressScrubBar keyboard, gamepad, pointer drag, cancel, and fallback seek", () => {
    const handleSeekDelta = vi.fn();
    const { container } = render(
      <ProgressScrubBar
        durationMs={200000}
        currentPositionMs={20000}
        handleSeekDelta={handleSeekDelta}
        chapters={[{ startMs: 0, label: "A", timestampLabel: "00:00" }, { startMs: 100000, label: "B", timestampLabel: "01:40" }]}
      />,
    );
    expect(screen.getAllByTestId("chapter-marker")).toHaveLength(2);
    const focusable = container.querySelector('[aria-label="Seek Playback"]') as HTMLElement;
    const slider = container.querySelector('[role="slider"]') as HTMLElement;
    Object.defineProperty(slider, "getBoundingClientRect", {
      value: () => ({ left: 0, width: 200, right: 200, top: 0, bottom: 20, height: 20 }),
    });

    fireEvent.focus(focusable);
    fireEvent.keyDown(focusable, { key: "ArrowRight" });
    fireEvent.keyDown(focusable, { key: "ArrowLeft" });
    fireEvent.keyDown(focusable, { key: "Enter" });
    fireEvent.blur(focusable);
    expect(handleSeekDelta).toHaveBeenCalledTimes(2);

    fireEvent.pointerDown(slider, { pointerType: "mouse", button: 2, clientX: 50 });
    fireEvent.pointerDown(slider, { pointerType: "mouse", button: 0, pointerId: 1, clientX: 50 });
    fireEvent.pointerMove(window, { pointerId: 1, clientX: 100 });
    fireEvent.pointerUp(window, { pointerId: 1, clientX: 100 });
    expect(handleSeekDelta).toHaveBeenCalledTimes(3);

    fireEvent.pointerDown(slider, { pointerType: "touch", pointerId: 2, clientX: 40 });
    fireEvent.pointerCancel(window, { pointerId: 2 });
    fireEvent.click(slider, { clientX: 60 });
    expect(handleSeekDelta).toHaveBeenCalledTimes(4);
  });

  it("handles VolumeBar, ConnectBanner, AudioFeaturesBadgesRow, and AI DJ/Jam helpers", () => {
    const handleVolumeDelta = vi.fn();
    const { container } = render(<VolumeBar volume={40} handleVolumeDelta={handleVolumeDelta} />);
    fireEvent.click(container.querySelector('[aria-label="Volume Down"]') as HTMLElement);
    fireEvent.click(container.querySelector('[aria-label="Volume Up"]') as HTMLElement);
    const volSlider = container.querySelector('[aria-label="Volume"]') as HTMLElement;
    Object.defineProperty(volSlider, "getBoundingClientRect", {
      value: () => ({ left: 0, width: 100, right: 100, top: 0, bottom: 10, height: 10 }),
    });
    fireEvent.click(volSlider, { clientX: 75 });
    fireEvent.keyDown(volSlider, { key: "ArrowLeft" });
    fireEvent.keyDown(volSlider, { key: "ArrowRight" });
    expect(handleVolumeDelta).toHaveBeenCalledTimes(5);

    const onSwitchToDeck = vi.fn();
    render(
      <ConnectBanner
        status={makeStatus()}
        fsmState="playing"
        deviceScope="remote"
        remoteDeviceName="Living Room"
        onSwitchToDeck={onSwitchToDeck}
        switchingToDeck={false}
      />,
    );
    fireEvent.click(screen.getByTestId("now-playing-switch-to-deck-btn"));
    expect(onSwitchToDeck).toHaveBeenCalledTimes(1);

    const { container: badgeEmpty } = render(<AudioFeaturesBadgesRow feature={null} keyFormat="standard" />);
    expect(badgeEmpty.firstChild).toBeNull();
    const { container: badgeInvalid } = render(
      <AudioFeaturesBadgesRow feature={{ bpm: -1, energy: -1, key_standard: "" }} keyFormat="standard" />,
    );
    expect(badgeInvalid.firstChild).toBeNull();

    expect(renderAiDjIndicator(false, false)).toBeNull();
    expect(renderAiDjIndicator(true, false)).not.toBeNull();
    expect(renderAiDjButton({ aiDjActive: false, isSpotifyClient: true, onPlayAiDj: vi.fn() })).toBeNull();
    expect(renderAiDjButton({ aiDjActive: true, isSpotifyClient: false, onPlayAiDj: vi.fn() })).not.toBeNull();
    expect(renderJamActionBar({ jamSession: { active: true, guest_count: 0, is_host: false } })).not.toBeNull();
    expect(
      renderNowPlayingProgress({
        track: makeTrack("no-dur", { duration_ms: 0 }),
        aiDjSpeaking: false,
        currentPositionMs: 0,
        handleSeekDelta: vi.fn(),
      }),
    ).toBeNull();
    expect(resolveIsLossless({ stream_info: { is_lossless_rate: true } } as unknown as StatusResponse)).toBe(true);
    render(<PodcastChaptersSection chapters={[]} positionMs={0} expanded={false} onToggleExpanded={vi.fn()} />);
  });
});

describe("DevicesTab gap coverage", () => {
  beforeEach(() => {
    setUiLanguage("en");
    vi.clearAllMocks();
    mockRpc.getStatus.mockResolvedValue({ settings: { wol_hosts: [] } });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("covers device helpers and WOL validators", () => {
    expect(getEngineBadgeLabel("spotify_client")).toBe("Spotify Client");
    expect(getEngineBadgeLabel("spotifyd")).toBe("spotifyd");
    expect(getEngineBadgeLabel("librespot")).toBe("librespot");

    const dev = { id: "d1", name: "Deckify", type: "GameConsole", is_active: true, is_restricted: false, volume_percent: 50 };
    expect(isLocalDevice(dev, "MyDeck", "deckhost")).toBe(true);
    expect(isLocalDevice({ ...dev, name: "" }, "MyDeck")).toBe(false);
    expect(isLocalDevice({ ...dev, name: "deckhost" }, "Other", "deckhost")).toBe(true);
    expect(canControlVolume(dev)).toBe(true);
    expect(canControlVolume({ ...dev, is_restricted: true })).toBe(false);
    expect(canControlVolume({ ...dev, volume_percent: null })).toBe(false);

    for (const type of ["GameConsole", "Computer", "Smartphone", "Tablet", "Speaker", "TV", "Automobile", "Other"]) {
      expect(getDeviceTypeIcon(type, false)).toBeTruthy();
    }

    expect(isValidWolMac("AA:BB:CC:DD:EE:FF")).toBe(true);
    expect(isValidWolMac("bad-mac")).toBe(false);
    expect(isValidWolIpv4("192.168.1.255")).toBe(true);
    expect(isValidWolIpv4("999.1.1.1")).toBe(false);
    expect(isValidWolPort(9)).toBe(true);
    expect(isValidWolPort(0)).toBe(false);
    expect(parseWolHosts("not-array")).toEqual([]);
    expect(
      parseWolHosts([
        null,
        { mac: "bad" },
        { id: "h1", name: "PC", mac: "AA:BB:CC:DD:EE:FF", broadcast_ip: "192.168.1.255", port: 9, host: "192.168.1.10", check_port: 22 },
      ]),
    ).toHaveLength(1);
  });

  it("loads devices, pulls playback, transfers, adjusts volume with debounce, and handles errors", async () => {
    const showToast = vi.fn();
    mockRpc.getDevices.mockResolvedValue({
      ok: true,
      local_device_name: "Deckify",
      local_hostname: "deck",
      local_hardware_label: "Steam Deck",
      audio_backend: "spotify_client",
      engine_running: true,
      engine_sleeping: false,
      devices: [
        { id: "remote-1", name: "Living Room PC", type: "Computer", is_active: true, is_restricted: false, volume_percent: 40, supports_volume: true },
        { id: "remote-2", name: "Fixed Speaker", type: "Speaker", is_active: false, is_restricted: true, volume_percent: 50, supports_volume: false },
      ],
    });
    mockRpc.pullPlaybackToDeck.mockResolvedValue({ ok: true });
    mockRpc.transferPlayback.mockResolvedValue({ ok: true });
    mockRpc.setDeviceVolume.mockResolvedValue({ ok: false });

    render(
      <DevicesTab
        showToast={showToast}
        jamSession={{ active: true, guest_count: 2, is_host: true }}
        onOpenJamModal={vi.fn()}
        onEndJam={vi.fn()}
        wolHosts={[
          { id: "pc1", name: "Gaming PC", mac: "AA:BB:CC:DD:EE:FF", broadcast_ip: "192.168.1.255", host: "192.168.1.50" },
        ]}
      />,
    );

    expect(await screen.findByText("Living Room PC")).toBeTruthy();
    expect(screen.getByTestId("devices-jam-pill").textContent).toContain("Jam Active · 2");
    fireEvent.click(screen.getByTestId("devices-end-jam-btn"));

    fireEvent.click(screen.getByText("Pull Playback to Steam Deck"));
    await waitFor(() => expect(mockRpc.pullPlaybackToDeck).toHaveBeenCalledTimes(1));

    fireEvent.click(screen.getByText("Fixed Speaker"));
    await waitFor(() => expect(mockRpc.transferPlayback).toHaveBeenCalledWith("remote-2"));
    expect(screen.getByText("This device does not support remote volume control.")).toBeTruthy();

    fireEvent.click(screen.getByText("Living Room PC"));
    await waitFor(() => expect(mockRpc.transferPlayback).toHaveBeenCalledWith("remote-1"));

    vi.useFakeTimers();
    fireEvent.change(screen.getByTestId("mock-slider"), { target: { value: "80" } });
    await act(async () => {
      vi.advanceTimersByTime(350);
    });
    expect(mockRpc.setDeviceVolume).toHaveBeenCalledWith("remote-1", 80);
    expect(showToast).toHaveBeenCalledWith(expect.stringContaining("Failed to adjust device volume"));
  });

  it("handles empty devices wake flow and WOL wake/check actions", async () => {
    const showToast = vi.fn();
    mockRpc.getDevices.mockResolvedValue({
      ok: true,
      local_device_name: "Deckify",
      audio_backend: "librespot",
      engine_running: false,
      engine_sleeping: true,
      devices: [],
    });
    mockRpc.startLibrespot.mockResolvedValue({ ok: false, error: "Engine busy" });
    mockRpc.sendWolPacket.mockResolvedValue({ ok: true });
    mockRpc.checkWolHostStatus.mockResolvedValue({ ok: true, reachable: true });

    render(
      <DevicesTab
        showToast={showToast}
        wolHosts={[
          { id: "w1", name: "NAS", mac: "11:22:33:44:55:66", broadcast_ip: "255.255.255.255" },
          { id: "w2", name: "HTPC", mac: "AA:BB:CC:DD:EE:FF", host: "192.168.1.99" },
        ]}
      />,
    );

    expect(await screen.findByText("No Spotify Connect Devices Found")).toBeTruthy();
    fireEvent.click(screen.getByText("Wake Local Engine"));
    await waitFor(() => expect(mockRpc.startLibrespot).toHaveBeenCalledTimes(1));
    expect(showToast).toHaveBeenCalledWith("Engine busy");

    const wakeBtns = screen.getAllByTestId(/^wol-wake-btn-/);
    const checkBtns = screen.getAllByTestId(/^wol-check-btn-/);
    fireEvent.click(wakeBtns[0]);
    await waitFor(() => expect(mockRpc.sendWolPacket).toHaveBeenCalled());
    fireEvent.click(checkBtns[0]);
    expect(showToast).toHaveBeenCalledWith("No host or IP configured for NAS");
    fireEvent.click(checkBtns[1]);
    await waitFor(() => expect(mockRpc.checkWolHostStatus).toHaveBeenCalledWith("192.168.1.99", 22));
  });
});

describe("QueueTab & LyricsTab gap coverage", () => {
  beforeEach(() => {
    setUiLanguage("en");
    vi.clearAllMocks();
    mockRpc.setSetting.mockResolvedValue({ ok: true });
  });

  it("covers QueueTab clear confirmation, currently playing card, remove, like, and escapeCssAttrValue", () => {
    expect(escapeCssAttrValue('a"b\\c]d')).toContain('\\"');
    const onClearQueue = vi.fn();
    const onRemoveQueueTrack = vi.fn();
    const handleToggleLike = vi.fn();
    const onOpenActions = vi.fn();
    const onFocusTrack = vi.fn();
    const tracks = [makeTrack("1", { is_liked: true }), makeTrack("2", { artwork_url: "https://img/2.jpg" })];

    const { rerender } = render(
      <QueueTab
        queueTracks={tracks}
        currentlyPlaying={makeTrack("cp")}
        isPlaying={false}
        onClearQueue={onClearQueue}
        onRemoveQueueTrack={onRemoveQueueTrack}
        onReorderQueueTrack={vi.fn()}
        handleToggleLike={handleToggleLike}
        onOpenActions={onOpenActions}
        onFocusTrack={onFocusTrack}
      />,
    );

    expect(screen.getByTestId("now-playing-badge").textContent).toBe("CURRENT TRACK");
    fireEvent.click(screen.getByLabelText("Clear Queue"));
    fireEvent.click(screen.getByLabelText("Cancel Clear Queue"));
    fireEvent.click(screen.getByLabelText("Clear Queue"));
    fireEvent.click(screen.getByLabelText("Confirm Clear Queue"));
    expect(onClearQueue).toHaveBeenCalledTimes(1);

    const removeBtns = screen.getAllByLabelText("Remove track");
    fireEvent.click(removeBtns[0]);
    expect(onRemoveQueueTrack).toHaveBeenCalledWith(tracks[0], 0);

    const optionBtns = screen.getAllByLabelText("Track Options");
    fireEvent.click(optionBtns[0]);
    expect(onOpenActions).toHaveBeenCalledTimes(1);

    rerender(<QueueTab queueTracks={[]} handleToggleLike={handleToggleLike} />);
    expect(screen.getByText("Queue is empty. Add songs from your library or search.")).toBeTruthy();
  });

  it("covers LyricsTab synced karaoke/translation, plain romanized, source selection, and nudge toolbar", () => {
    const onSeekPlayback = vi.fn();
    const onSelectLyricsSource = vi.fn();
    const onNudgeOffset = vi.fn();
    const onResetOffset = vi.fn();
    const onToggleRomanize = vi.fn();

    const clock = {
      positionMs: 1500,
      subscribe: () => () => {},
    };

    const { rerender } = render(
      <LyricsTab
        trackName="Song"
        artistName="Artist"
        lyricsSource="LRCLIB"
        lyricsCached
        travelModeEnabled
        clockController={clock}
        handleNextLyricsSource={vi.fn()}
        onSelectLyricsSource={onSelectLyricsSource}
        loadingLyrics={false}
        syncedLyrics={[
          {
            time_ms: 0,
            text: "Hello world",
            romanized: "helo werld",
            translation: "Hola mundo",
            words: [
              { text: "Hello ", start_ms: 0, duration_ms: 1000 },
              { text: "world", start_ms: 1000, duration_ms: 1000 },
            ],
          } as unknown as Parameters<typeof LyricsTab>[0]["syncedLyrics"][0],
          { time_ms: 5000, text: "Later line" },
        ]}
        currentLineIndex={0}
        onSeekPlayback={onSeekPlayback}
        trackOffsetMs={500}
        onNudgeOffset={onNudgeOffset}
        onResetOffset={onResetOffset}
        romanizeEnabled
        romanizeDisplayStyle="dual"
        onToggleRomanize={onToggleRomanize}
        featureStatuses={[{ id: "romanize", name: "Romanize", state: "active" } as unknown as NonNullable<Parameters<typeof LyricsTab>[0]["featureStatuses"]>[0]]}
      />,
    );

    expect(screen.getByTestId("lyrics-offline-pill")).toBeTruthy();
    expect(screen.getAllByTestId("klyric-word")).toHaveLength(2);
    fireEvent.click(screen.getByTestId("lyrics-karaoke-toggle"));
    fireEvent.click(screen.getByTestId("lyrics-translation-toggle"));
    expect(mockRpc.setSetting).toHaveBeenCalledWith("lyrics_karaoke_enabled", false);
    expect(mockRpc.setSetting).toHaveBeenCalledWith("lyrics_translation_enabled", true);

    fireEvent.click(screen.getByText("NetEase"));
    expect(onSelectLyricsSource).toHaveBeenCalledWith(2, "NetEase");
    fireEvent.click(screen.getByText("-0.5s"));
    fireEvent.click(screen.getAllByText("+0.5s")[1]);
    fireEvent.click(screen.getByText("Reset"));
    expect(onNudgeOffset).toHaveBeenCalledWith(-500);
    expect(onNudgeOffset).toHaveBeenCalledWith(500);
    expect(onResetOffset).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByText("Later line"));
    expect(onSeekPlayback).toHaveBeenCalledWith(5500);

    rerender(
      <LyricsTab
        handleNextLyricsSource={vi.fn()}
        loadingLyrics={false}
        syncedLyrics={[]}
        plainLyrics={"Line 1\nLine 2"}
        plainRomanizedLines={["R1", "R2"]}
        romanizeEnabled
        romanizeDisplayStyle="romanized_only"
        featureStatuses={[{ id: "romanize", name: "Romanize", state: "active" } as unknown as NonNullable<Parameters<typeof LyricsTab>[0]["featureStatuses"]>[0]]}
        currentLineIndex={-1}
        onSeekPlayback={onSeekPlayback}
      />,
    );
    expect(screen.getByText("R1")).toBeTruthy();

    rerender(
      <LyricsTab
        handleNextLyricsSource={vi.fn()}
        loadingLyrics={false}
        syncedLyrics={[]}
        plainLyrics={null}
        currentLineIndex={-1}
        onSeekPlayback={onSeekPlayback}
      />,
    );
    expect(screen.getByText("No Lyrics Available")).toBeTruthy();

    render(<LyricsNudgeToolbar trackOffsetMs={-500} romanizeEnabled={false} />);
    expect(screen.getAllByText("-0.5s").length).toBeGreaterThanOrEqual(2);
  });
});
