import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { createRef } from "react";
import type { StatusResponse, TrackItem } from "../../contracts/types";

const mockEvents = new Map<string, (...args: unknown[]) => void>();

vi.mock("@decky/ui", async () => {
  const { createDeckyUiMock } = await import("../../test/deckyUiMock");
  const mock = createDeckyUiMock();
  return {
    ...mock,
    Dropdown: (props: { rgOptions?: { data: unknown; label?: string }[]; onChange?: (opt: { data: unknown }) => void; disabled?: boolean }) => (
      <select
        data-testid="mock-dropdown"
        disabled={props.disabled}
        onChange={(e) => props.onChange?.({ data: Number(e.target.value) })}
      >
        {(props.rgOptions ?? []).map((o) => (
          <option key={String(o.data)} value={String(o.data)}>{o.label ?? String(o.data)}</option>
        ))}
      </select>
    ),
  };
});

vi.mock("@decky/api", () => ({
  addEventListener: (name: string, cb: (...args: unknown[]) => void) => {
    mockEvents.set(name, cb);
    return { name, cb };
  },
  removeEventListener: (name: string) => {
    mockEvents.delete(name);
  },
  toaster: { toast: vi.fn() },
  callable: () => async () => ({}),
}));

const mockRpc = vi.hoisted(() => ({
  getAudioFeatures: vi.fn(),
  setSetting: vi.fn(),
  setVolume: vi.fn(),
  startOAuth: vi.fn(),
  getSpotifyFlatpakStatus: vi.fn(),
  startSpotifyFlatpakInstall: vi.fn(),
  cancelSpotifyFlatpakInstall: vi.fn(),
}));

vi.mock("../../core/rpcClient", () => ({
  rpcClient: new Proxy(
    {},
    {
      get: (_target, prop: string | symbol) => {
        if (typeof prop === "symbol" || prop === "then") return undefined;
        if (prop in mockRpc) {
          return (...args: unknown[]) => (mockRpc as Record<string, (...a: unknown[]) => unknown>)[prop](...args);
        }
        return vi.fn().mockResolvedValue({ ok: true });
      },
    },
  ),
}));

vi.mock("../../shared/components/DeckifyImage", () => ({
  DeckifyImage: ({ src }: { src?: string }) => <div data-testid="deckify-img" data-src={src} />,
}));

vi.mock("../../shared/components/VirtualList", () => ({
  VirtualList: (props: {
    items: TrackItem[];
    renderItem: (item: TrackItem, idx: number) => React.ReactNode;
    onGamepadDirection?: (e: unknown) => boolean;
  }) => (
    <div data-testid="mock-vlist">
      {props.items.map((item, idx) => (
        <div key={item._rowKey ?? item.id ?? idx}>{props.renderItem(item, idx)}</div>
      ))}
    </div>
  ),
}));

import { QueueTab, escapeCssAttrValue } from "./QueueTab";
import {
  AudioFeaturesBadgesRow,
  ConnectBanner,
  PodcastChaptersSection,
  VolumeBar,
  extractSpotifyTrackId,
  parsePodcastChapters,
  renderAiDjButton,
  renderAiDjIndicator,
  renderJamActionBar,
  renderNowPlayingProgress,
  renderSpokenSpeedDropdown,
  renderTransportRow,
  resolveIsLossless,
  useTrackAudioFeatures,
} from "./NowPlayingControlsLeaf";
import {
  OnboardingWizardModal,
  clampVolumePercent,
  persistOnboardingCompleted,
} from "../onboarding/OnboardingWizardModal";

const waitDedup = () => new Promise((r) => setTimeout(r, 100));

describe("QueueTab R6 gap coverage", () => {
  const sampleQueue: TrackItem[] = [
    { id: "t1", uri: "spotify:track:t1", name: "Song One", artist: "Artist A", duration_ms: 180000, is_liked: true, artwork_url: "https://i.scdn.co/a.jpg" },
    { id: "t2", uri: "spotify:track:t2", name: "Song Two", artist: "Artist B", duration_ms: 200000, is_liked: false },
  ];

  it("escapeCssAttrValue uses CSS.escape when present and falls back cleanly when absent", () => {
    const origCss = (globalThis as { CSS?: unknown }).CSS;
    try {
      (globalThis as { CSS?: { escape: (v: string) => string } }).CSS = { escape: (v) => `esc:${v}` };
      expect(escapeCssAttrValue("a\"b")).toBe("esc:a\"b");

      delete (globalThis as { CSS?: unknown }).CSS;
      expect(escapeCssAttrValue("a\"b\\c]d\u0007e")).toBe("a\\\"b\\\\c\\]d e");
    } finally {
      (globalThis as { CSS?: unknown }).CSS = origCss;
    }
  });

  it("renders empty queue and currentlyPlaying card variants", () => {
    const onFocusTrack = vi.fn();
    const onOpenActions = vi.fn();
    const { rerender } = render(
      <QueueTab
        queueTracks={[]}
        handleToggleLike={vi.fn()}
        currentlyPlaying={{ id: "cur1", name: "", artist: "", duration_ms: 90000 }}
        isPlaying={false}
        onFocusTrack={onFocusTrack}
        onOpenActions={onOpenActions}
      />,
    );
    expect(screen.getByText("Queue is empty. Add songs from your library or search.")).toBeTruthy();
    expect(screen.getByTestId("now-playing-badge").textContent).toBe("CURRENT TRACK");
    expect(screen.getByText("Unknown Track")).toBeTruthy();
    expect(screen.getByText("Unknown Artist")).toBeTruthy();
    const optBtn = screen.getByLabelText("Track Options");
    fireEvent.focus(optBtn);
    fireEvent.click(optBtn);
    expect(onFocusTrack).toHaveBeenCalled();
    expect(onOpenActions).toHaveBeenCalled();

    rerender(
      <QueueTab
        queueTracks={[]}
        handleToggleLike={vi.fn()}
        currentlyPlaying={{ id: "cur2", name: "Playing", artist: "Art", artwork_url: "https://i.scdn.co/c.jpg", duration_ms: 120000 }}
        isPlaying={true}
      />,
    );
    expect(screen.getByTestId("now-playing-badge").textContent).toBe("NOW PLAYING");
    expect(screen.getByTestId("deckify-img")).toBeTruthy();
  });

  it("supports clear-queue confirmation flow (cancel and confirm)", async () => {
    const onClearQueue = vi.fn();
    render(<QueueTab queueTracks={sampleQueue} handleToggleLike={vi.fn()} onClearQueue={onClearQueue} />);

    fireEvent.click(screen.getByLabelText("Clear Queue"));
    fireEvent.click(screen.getByLabelText("Cancel Clear Queue"));
    expect(onClearQueue).not.toHaveBeenCalled();

    await waitDedup();
    fireEvent.click(screen.getByLabelText("Clear Queue"));
    fireEvent.click(screen.getByLabelText("Confirm Clear Queue"));
    expect(onClearQueue).toHaveBeenCalledTimes(1);
  });

  it("handles row play, fallback play, like toggle, options, reorder grab, and remove", async () => {
    const handlePlayTrack = vi.fn();
    const handleToggleLike = vi.fn();
    const onOpenActions = vi.fn();
    const onReorderQueueTrack = vi.fn().mockResolvedValue(true);
    const onRemoveQueueTrack = vi.fn().mockResolvedValue(undefined);
    const onGrabStateChange = vi.fn();
    const grabTriggerRef = createRef<((t: TrackItem) => void) | null>();
    const grabCancelRef = createRef<(() => boolean) | null>();
    const grabCommitRef = createRef<(() => Promise<void> | void) | null>();

    render(
      <QueueTab
        queueTracks={sampleQueue}
        handlePlayTrack={handlePlayTrack}
        handleToggleLike={handleToggleLike}
        onOpenActions={onOpenActions}
        onReorderQueueTrack={onReorderQueueTrack}
        onRemoveQueueTrack={onRemoveQueueTrack}
        onGrabStateChange={onGrabStateChange}
        grabTriggerRef={grabTriggerRef}
        grabCancelRef={grabCancelRef}
        grabCommitRef={grabCommitRef}
      />,
    );

    fireEvent.click(screen.getByText("Song One"));
    expect(handlePlayTrack).toHaveBeenCalledWith("spotify:track:t1", undefined, ["spotify:track:t1", "spotify:track:t2"], 0);

    fireEvent.click(screen.getAllByLabelText("Track Options")[0]);
    expect(onOpenActions).toHaveBeenCalled();

    const removeBtns = screen.getAllByLabelText("Remove track");
    fireEvent.click(removeBtns[0]);
    expect(onRemoveQueueTrack).toHaveBeenCalledWith(sampleQueue[0], 0);

    await waitDedup();
    fireEvent.click(screen.getAllByLabelText("Reorder track")[0]);
    expect(onGrabStateChange).toHaveBeenCalledWith(true);

    fireEvent.click(screen.getByText("Song One"));
    await waitFor(() => expect(onGrabStateChange).toHaveBeenCalledWith(false));

    act(() => {
      grabTriggerRef.current?.({ uri: "spotify:track:t2", name: "Song Two" } as TrackItem);
    });
    expect(onGrabStateChange).toHaveBeenCalledWith(true);
    act(() => {
      expect(grabCancelRef.current?.()).toBe(true);
    });
  });
});

describe("NowPlayingControlsLeaf R6 gap coverage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("parsePodcastChapters and extractSpotifyTrackId cover valid and invalid inputs", () => {
    expect(parsePodcastChapters("", 600000)).toEqual([]);
    expect(parsePodcastChapters("0:00 Only one", 600000)).toEqual([]);
    const desc = "0:00 Intro\n1:05 Main Topic\n1:02:10 Wrap Up\n0:99 Bad Sec\n99:00 Past End\n0:00 Duplicate";
    const parsed = parsePodcastChapters(desc, 4000000);
    expect(parsed.map((c) => c.timestampLabel)).toEqual(["0:00", "1:05", "1:02:10"]);

    expect(extractSpotifyTrackId(null)).toBeNull();
    expect(extractSpotifyTrackId({ id: "short", uri: "invalid" } as TrackItem)).toBeNull();
    expect(extractSpotifyTrackId({ id: "4uLU6hMCjMI75M1A2tKUQC" } as TrackItem)).toBe("4uLU6hMCjMI75M1A2tKUQC");
    expect(extractSpotifyTrackId({ uri: "spotify:track:4uLU6hMCjMI75M1A2tKUQC" } as TrackItem)).toBe("4uLU6hMCjMI75M1A2tKUQC");
  });

  it("useTrackAudioFeatures fetches features and handles failure", async () => {
    mockRpc.getAudioFeatures.mockResolvedValueOnce({
      features: { abc123: { bpm: 128, energy: 0.82, key_standard: "Am", key_camelot: "8A" } },
    });
    const { result, rerender } = renderHook(
      ({ enabled, isSpoken, id }) => useTrackAudioFeatures(id, enabled, isSpoken, false),
      { initialProps: { enabled: true, isSpoken: false, id: "abc123" as string | null } },
    );
    await waitFor(() => expect(result.current?.bpm).toBe(128));

    mockRpc.getAudioFeatures.mockRejectedValueOnce(new Error("net"));
    rerender({ enabled: true, isSpoken: false, id: "def456" });
    await waitFor(() => expect(result.current).toBeNull());

    rerender({ enabled: false, isSpoken: true, id: null });
    expect(result.current).toBeNull();
  });

  it("renders AudioFeaturesBadgesRow and PodcastChaptersSection", () => {
    const onSeek = vi.fn();
    const onToggle = vi.fn();
    const { rerender } = render(
      <>
        <AudioFeaturesBadgesRow feature={{ bpm: 120, energy: 0.75, key_standard: "C", key_camelot: "8B" }} keyFormat="camelot" />
        <PodcastChaptersSection
          chapters={[
            { startMs: 0, label: "Intro", timestampLabel: "0:00" },
            { startMs: 60000, label: "Deep Dive", timestampLabel: "1:00" },
          ]}
          positionMs={65000}
          expanded={true}
          onToggleExpanded={onToggle}
          onSeekPlayback={onSeek}
        />
      </>,
    );
    expect(screen.getByTestId("audio-badge-bpm")).toBeTruthy();
    expect(screen.getByTestId("audio-badge-energy")).toBeTruthy();
    expect(screen.getByTestId("audio-badge-key").textContent).toContain("8B");
    expect(screen.getByTestId("current-chapter-label").textContent).toContain("Deep Dive");

    fireEvent.click(screen.getByTestId("chapters-toggle-btn"));
    expect(onToggle).toHaveBeenCalled();
    fireEvent.click(screen.getAllByTestId("chapter-row")[0]);
    expect(onSeek).toHaveBeenCalledWith(0);

    rerender(<AudioFeaturesBadgesRow feature={null} keyFormat="standard" />);
    expect(screen.queryByTestId("audio-badge-bpm")).toBeNull();
  });

  it("renders transport row (music & spoken), speed dropdown, VolumeBar, AI DJ, Jam bar, ConnectBanner, progress", () => {
    const onSeekDelta = vi.fn();
    const onVolumeDelta = vi.fn();
    const onSelectSpeed = vi.fn();
    const onPlayAiDj = vi.fn();
    const onOpenJam = vi.fn();
    const onEndJam = vi.fn();
    const onEnterTv = vi.fn();
    const onSwitchToDeck = vi.fn();
    const baseStatus = { repeat_state: "track", shuffle_state: true, is_liked: true, stream_info: { is_lossless_rate: true } } as unknown as StatusResponse;

    expect(resolveIsLossless(baseStatus)).toBe(true);
    expect(resolveIsLossless(null)).toBe(false);

    render(
      <div>
        {renderTransportRow({
          isSpoken: true,
          isPlaying: true,
          status: baseStatus,
          track: { id: "t1", name: "Ep" } as TrackItem,
          handlePlayPause: vi.fn(),
          handleNext: vi.fn(),
          handlePrev: vi.fn(),
          handleToggleRepeat: vi.fn(),
          handleToggleLike: vi.fn(),
          handleSeekDelta: onSeekDelta,
          onSetShuffle: vi.fn(),
          onOpenActions: vi.fn(),
        })}
        {renderSpokenSpeedDropdown({ playbackSpeed: 1, disabled: true, onSelect: onSelectSpeed })}
        <VolumeBar volume={40} handleVolumeDelta={onVolumeDelta} />
        {renderAiDjIndicator(true, true)}
        {renderAiDjButton({ aiDjActive: true, isSpotifyClient: false, onPlayAiDj })}
        {renderJamActionBar({
          jamSession: { active: true, guest_count: 3, is_host: true },
          onOpenJamModal: onOpenJam,
          onEndJam,
          onEnterTvMode: onEnterTv,
        })}
        <ConnectBanner
          status={baseStatus}
          fsmState="playing"
          deviceScope="remote"
          remoteDeviceName="Phone"
          onSwitchToDeck={onSwitchToDeck}
          switchingToDeck={false}
        />
        {renderNowPlayingProgress({
          track: { id: "dj1", media_type: "dj_interlude", duration_ms: 0 } as TrackItem,
          aiDjSpeaking: true,
          currentPositionMs: 5000,
          handleSeekDelta: onSeekDelta,
        })}
      </div>,
    );

    fireEvent.click(screen.getByLabelText("Rewind 15s"));
    fireEvent.click(screen.getByLabelText("Forward 15s"));
    expect(onSeekDelta).toHaveBeenCalledWith(-15);
    expect(onSeekDelta).toHaveBeenCalledWith(15);
    expect(screen.getByText("Playback speed requires Official Spotify Client")).toBeTruthy();

    fireEvent.click(screen.getByLabelText("Volume Down"));
    fireEvent.click(screen.getByLabelText("Volume Up"));
    const slider = screen.getByLabelText("Volume");
    fireEvent.keyDown(slider, { key: "ArrowLeft" });
    fireEvent.keyDown(slider, { key: "ArrowRight" });
    expect(onVolumeDelta).toHaveBeenCalledWith(-5);
    expect(onVolumeDelta).toHaveBeenCalledWith(5);

    expect(screen.getByTestId("ai-dj-indicator").textContent).toBe("AI DJ Speaking...");
    fireEvent.click(screen.getByTestId("now-playing-ai-dj-btn"));
    expect(onPlayAiDj).toHaveBeenCalled();
    expect(screen.getByText("Requires Official Spotify Client")).toBeTruthy();

    fireEvent.click(screen.getByTestId("now-playing-tv-mode-btn"));
    fireEvent.click(screen.getByTestId("now-playing-jam-pill"));
    fireEvent.click(screen.getByTestId("now-playing-end-jam-btn"));
    expect(onEnterTv).toHaveBeenCalled();
    expect(onOpenJam).toHaveBeenCalled();
    expect(onEndJam).toHaveBeenCalled();

    fireEvent.click(screen.getByTestId("now-playing-switch-to-deck-btn"));
    expect(onSwitchToDeck).toHaveBeenCalled();
    expect(screen.getByTestId("dj-interlude-progress-bar")).toBeTruthy();
  });
});

describe("OnboardingWizardModal R6 gap coverage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockEvents.clear();
    mockRpc.setSetting.mockResolvedValue({ ok: true });
    mockRpc.setVolume.mockResolvedValue({ ok: true });
    mockRpc.startOAuth.mockResolvedValue({ ok: true });
    mockRpc.getSpotifyFlatpakStatus.mockResolvedValue({ installed: false, flatpak_available: true, state: "missing", running: false });
    mockRpc.startSpotifyFlatpakInstall.mockResolvedValue({ ok: true });
    mockRpc.cancelSpotifyFlatpakInstall.mockResolvedValue({ ok: true });
  });

  afterEach(() => {
    mockEvents.clear();
  });

  it("clampVolumePercent and persistOnboardingCompleted handle edge cases", async () => {
    expect(clampVolumePercent(Number.NaN)).toBe(70);
    expect(clampVolumePercent(-20)).toBe(0);
    expect(clampVolumePercent(140)).toBe(100);
    expect(clampVolumePercent(42.6)).toBe(43);

    expect(await persistOnboardingCompleted()).toBe(true);
    mockRpc.setSetting.mockResolvedValueOnce({ ok: false });
    expect(await persistOnboardingCompleted()).toBe(false);
    mockRpc.setSetting.mockRejectedValueOnce(new Error("fail"));
    expect(await persistOnboardingCompleted()).toBe(false);
  });

  it("walks all 4 steps, handles flatpak installer progress/cancel/complete, and finishes", async () => {
    const onClose = vi.fn();
    const onCompleted = vi.fn();
    const showToast = vi.fn();
    render(
      <OnboardingWizardModal
        isAuthenticated={false}
        initialEngine="librespot"
        initialDynamicGlow={true}
        initialVolume={95}
        initialAudioQuality="160"
        initialAutoDucking={true}
        onClose={onClose}
        onCompleted={onCompleted}
        showToast={showToast}
      />,
    );

    // Step 1: locale & dynamic glow
    fireEvent.click(screen.getByTestId("onboarding-locale-nl"));
    expect(mockRpc.setSetting).toHaveBeenCalledWith("ui_language", "nl");
    fireEvent.click(screen.getByTestId("onboarding-dynamic-glow-toggle"));
    expect(mockRpc.setSetting).toHaveBeenCalledWith("accent_theme", "spotify_green");

    // Step 2: login
    fireEvent.click(screen.getByTestId("onboarding-next-btn"));
    fireEvent.click(screen.getByTestId("onboarding-login-btn"));
    expect(mockRpc.startOAuth).toHaveBeenCalledWith("qr", "login");
    fireEvent.click(screen.getByTestId("oauth-qr-close-btn"));

    // Step 3: engine + flatpak installer
    fireEvent.click(screen.getByTestId("onboarding-next-btn"));
    fireEvent.click(screen.getByTestId("onboarding-engine-spotify_client"));
    expect(mockRpc.setSetting).toHaveBeenCalledWith("audio_backend", "spotify_client");

    const installBtn = await screen.findByTestId("onboarding-flatpak-install-btn");
    fireEvent.click(installBtn);
    await waitFor(() => expect(mockRpc.startSpotifyFlatpakInstall).toHaveBeenCalled());

    const progressCb = mockEvents.get("flatpak_install_progress");
    act(() => {
      progressCb?.({ state: "installing", step: "Downloading", percent: 55, speed: "12 MB/s", running: true, installed: false, flatpak_available: true });
    });
    expect(screen.getByTestId("onboarding-flatpak-progress-meta").textContent).toContain("55%");
    fireEvent.click(screen.getByTestId("onboarding-flatpak-cancel-btn"));
    await waitFor(() => expect(mockRpc.cancelSpotifyFlatpakInstall).toHaveBeenCalled());

    // Step 4: volume, quality, ducking, finish
    fireEvent.click(screen.getByTestId("onboarding-next-btn"));
    fireEvent.click(screen.getByTestId("onboarding-volume-up"));
    expect(screen.getByTestId("onboarding-volume-value").textContent).toBe("100%");
    fireEvent.click(screen.getByTestId("onboarding-volume-down"));
    expect(screen.getByTestId("onboarding-volume-value").textContent).toBe("90%");
    fireEvent.click(screen.getByTestId("onboarding-quality-lossless"));
    fireEvent.click(screen.getByTestId("onboarding-ducking-toggle"));
    fireEvent.click(screen.getByTestId("onboarding-finish-btn"));
    await waitFor(() => expect(onCompleted).toHaveBeenCalled());
    expect(onClose).toHaveBeenCalled();
    expect(showToast).toHaveBeenCalled();
  });

  it("supports authenticated badge, Escape close, and Skip button", async () => {
    const onClose = vi.fn();
    const onCompleted = vi.fn();
    render(
      <OnboardingWizardModal
        isAuthenticated={true}
        onClose={onClose}
        onCompleted={onCompleted}
      />,
    );

    fireEvent.click(screen.getByTestId("onboarding-next-btn"));
    expect(screen.getByTestId("onboarding-authenticated-badge")).toBeTruthy();

    fireEvent.keyDown(window, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByTestId("onboarding-skip-btn"));
    await waitFor(() => expect(onCompleted).toHaveBeenCalledTimes(1));
  });
});
