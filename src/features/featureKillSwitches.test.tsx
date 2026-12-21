import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";

const {
  mockGetFeatureStatuses,
  mockSetFeatureEnabled,
  mockAddEventListener,
  mockRemoveEventListener,
  mockListProfileBackups,
} = vi.hoisted(() => ({
  mockGetFeatureStatuses: vi.fn().mockResolvedValue([]),
  mockSetFeatureEnabled: vi.fn().mockResolvedValue({ ok: true }),
  mockAddEventListener: vi.fn(() => "listener-token"),
  mockRemoveEventListener: vi.fn(),
  mockListProfileBackups: vi.fn().mockResolvedValue({ ok: true, backups: [] }),
}));

vi.mock("@decky/api", () => ({
  callable: (name: string) => {
    if (name === "get_feature_statuses") return mockGetFeatureStatuses;
    if (name === "set_feature_enabled") return mockSetFeatureEnabled;
    if (name === "list_profile_backups") return mockListProfileBackups;
    return vi.fn().mockResolvedValue({ ok: true });
  },
  addEventListener: mockAddEventListener,
  removeEventListener: mockRemoveEventListener,
  toaster: { toast: vi.fn() },
}));

vi.mock("@decky/ui", async () => {
  const { createDeckyUiMock } = await import("../test/deckyUiMock");
  return createDeckyUiMock();
});

vi.mock("../shared/components/DeckifyImage", () => ({
  DeckifyImage: ({ src, alt }: { src?: string | null; alt?: string }) => (
    <div data-testid="mock-deckify-image" data-src={src ?? ""} aria-label={alt} />
  ),
}));

import {
  FeatureStatus,
  OPTIONAL_FEATURE_IDS,
  OPTIONAL_FEATURE_LABELS,
} from "../contracts/types";
import { SettingsTab } from "./settings/SettingsTab";
import { setLastSettingsCategory } from "./settings/settingsRegistry";
import { Sidebar } from "../shared/components/Sidebar";
import { LyricsTab } from "./playback/LyricsTab";
// eslint-disable-next-line no-restricted-imports -- legacy feature kill-switch test verifies app TV split view (shrink-only allowlist, D-07)
import { TvSplitView } from "../app/tv/TvSplitView";
// eslint-disable-next-line no-restricted-imports -- legacy feature kill-switch test verifies app overlay (shrink-only allowlist, D-07)
import { DeckifyOverlay } from "../app/overlay/DeckifyOverlay";

function makeStatuses(
  overrides: Partial<Record<(typeof OPTIONAL_FEATURE_IDS)[number], Partial<FeatureStatus>>> = {},
): FeatureStatus[] {
  return OPTIONAL_FEATURE_IDS.map((feature_id) => ({
    feature_id,
    label: OPTIONAL_FEATURE_LABELS[feature_id],
    enabled: true,
    running: true,
    quarantined: false,
    last_error: null,
    ...(overrides[feature_id] ?? {}),
  }));
}

describe("Phase 31 FeatureRegistry kill-switches & quarantine UI (RTL)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setLastSettingsCategory("general");
    mockSetFeatureEnabled.mockResolvedValue({ ok: true });
    mockGetFeatureStatuses.mockResolvedValue(makeStatuses());
    mockListProfileBackups.mockResolvedValue({ ok: true, backups: [] });
  });

  it("renders all 12 OPTIONAL_FEATURE_IDS toggles under system_storage and calls set_feature_enabled on toggle", async () => {
    setLastSettingsCategory("system_storage");
    const statuses = makeStatuses();

    render(
      <SettingsTab
        status={{ ok: true, settings: {} } as any}
        refreshStatus={vi.fn()}
        showToast={vi.fn()}
        featureStatuses={statuses}
      />,
    );

    const card = screen.getByTestId("modules-advanced-card");
    for (const fid of OPTIONAL_FEATURE_IDS) {
      expect(within(card).getByTestId(`module-row-${fid}`)).toBeTruthy();
    }

    const spectrumRow = within(card).getByTestId("module-row-spectrum");
    const spectrumToggle = within(spectrumRow).getByRole("switch", {
      name: OPTIONAL_FEATURE_LABELS.spectrum,
    }) as HTMLInputElement;
    expect(spectrumToggle.checked).toBe(true);

    fireEvent.click(spectrumToggle);
    await waitFor(() => {
      expect(mockSetFeatureEnabled).toHaveBeenCalledWith("spectrum", false);
    });
  });

  it("renders Quarantined (Session) badge and last_error text when a feature is quarantined while keeping core settings interactive", () => {
    setLastSettingsCategory("system_storage");
    const statuses = makeStatuses({
      mpris: { enabled: false, running: false, quarantined: true, last_error: "boom" },
    });

    const { rerender } = render(
      <SettingsTab
        status={{ ok: true, settings: {} } as any}
        refreshStatus={vi.fn()}
        showToast={vi.fn()}
        featureStatuses={statuses}
      />,
    );

    const quarantineBox = screen.getByTestId("module-quarantine-mpris");
    expect(quarantineBox.textContent).toContain("Quarantined (Session)");
    expect(quarantineBox.textContent).toContain("boom");

    // Switch to General category and verify core settings remain rendered
    setLastSettingsCategory("general");
    rerender(
      <SettingsTab
        status={{ ok: true, settings: {} } as any}
        refreshStatus={vi.fn()}
        showToast={vi.fn()}
        featureStatuses={statuses}
      />,
    );
    const generalNav = screen.getByRole("button", { name: /General/i });
    fireEvent.click(generalNav);
    expect(screen.getByText(/Steam Main Menu Position/i)).toBeTruthy();
  });

  it("renders BackupManagerCard in system_storage when backup is enabled and omits it when disabled", () => {
    setLastSettingsCategory("system_storage");

    const { rerender } = render(
      <SettingsTab
        status={{ ok: true, settings: {} } as any}
        refreshStatus={vi.fn()}
        showToast={vi.fn()}
        featureStatuses={makeStatuses({ backup: { enabled: true, running: true } })}
      />,
    );
    expect(screen.getByTestId("create-backup-btn")).toBeTruthy();

    rerender(
      <SettingsTab
        status={{ ok: true, settings: {} } as any}
        refreshStatus={vi.fn()}
        showToast={vi.fn()}
        featureStatuses={makeStatuses({ backup: { enabled: false, running: false } })}
      />,
    );
    expect(screen.queryByTestId("create-backup-btn")).toBeNull();
  });

  it("renders ChordBindingsCard in controls_chords when input_chords is enabled and omits it when disabled", () => {
    setLastSettingsCategory("controls_chords");

    const { rerender } = render(
      <SettingsTab
        status={{ ok: true, settings: {} } as any}
        refreshStatus={vi.fn()}
        showToast={vi.fn()}
        featureStatuses={makeStatuses({ input_chords: { enabled: true, running: true } })}
      />,
    );
    expect(screen.getByText(/In-Game Quick Chords/i)).toBeTruthy();

    rerender(
      <SettingsTab
        status={{ ok: true, settings: {} } as any}
        refreshStatus={vi.fn()}
        showToast={vi.fn()}
        featureStatuses={makeStatuses({ input_chords: { enabled: false, running: false } })}
      />,
    );
    expect(screen.queryByText(/In-Game Quick Chords/i)).toBeNull();
  });

  it("omits disabled optional modules from Sidebar, LyricsTab, TvSplitView, and DeckifyOverlay", () => {
    const statuses = makeStatuses({
      soundtrack: { enabled: false, running: false },
      stats: { enabled: false, running: false },
      spectrum: { enabled: false, running: false },
      romanize: { enabled: false, running: false },
    });

    render(
      <Sidebar
        mode="now_playing"
        onSelectMode={vi.fn()}
        status={null}
        featureStatuses={statuses}
      />,
    );
    expect(screen.queryByText("Soundtracks")).toBeNull();
    expect(screen.queryByText("Deck Wrapped")).toBeNull();
    expect(screen.getByText("Now Playing")).toBeTruthy();

    render(
      <LyricsTab
        trackName="Song"
        artistName="Artist"
        handleNextLyricsSource={vi.fn()}
        loadingLyrics={false}
        syncedLyrics={[]}
        currentLineIndex={-1}
        onSeekPlayback={vi.fn()}
        romanizeEnabled={true}
        onToggleRomanize={vi.fn()}
        featureStatuses={statuses}
      />,
    );
    expect(screen.queryByText(/Romanize/i)).toBeNull();

    render(
      <TvSplitView
        status={{ ok: true, is_playing: true, track: { name: "Song", artist: "Artist" } } as any}
        currentPositionMs={0}
        queueTracks={[]}
        syncedLyrics={[]}
        loadingLyrics={false}
        currentLineIndex={-1}
        romanizeEnabled={true}
        visualizerEnabled={true}
        visualizerStyle="left_bars"
        burnInGuardEnabled={false}
        onControl={vi.fn()}
        onToggleLike={vi.fn()}
        onSeek={vi.fn()}
        onPlayQueueItem={vi.fn()}
        onToggleRomanize={vi.fn()}
        onToggleVisualizer={vi.fn()}
        onCycleVisualizerStyle={vi.fn()}
        onOpenJamModal={vi.fn()}
        onExitTvMode={vi.fn()}
        featureStatuses={statuses}
      />,
    );
    expect(screen.queryByTestId("tv-romanize-btn")).toBeNull();
    expect(screen.queryByTestId("tv-visualizer-btn")).toBeNull();
    expect(screen.queryByTestId("tv-style-btn")).toBeNull();
    expect(screen.queryByTestId("tv-spectrum-container")).toBeNull();

    render(
      <DeckifyOverlay
        track={{ name: "Song", artist: "Artist" }}
        isPlaying={true}
        visible={true}
        lyricsEnabled={true}
        lyricsLoaded={true}
        romanizeOverlayEnabled={true}
        syncedLyrics={[{ time_ms: 0, text: "テスト", romanized: "tesuto" }]}
        featureStatuses={statuses}
      />,
    );
    expect(screen.queryByTestId("overlay-lyric-romanized")).toBeNull();
  });
});
