import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";

const mockGetInstalledGames = vi.fn();
const mockGetProfiles = vi.fn();
const mockSaveProfile = vi.fn().mockResolvedValue({ ok: true });
const mockDeleteProfile = vi.fn().mockResolvedValue({ ok: true });
const mockShowModal = vi.fn();

vi.mock("@decky/api", () => ({
  callable: (name: string) => {
    if (name === "get_installed_games") return (...args: unknown[]) => mockGetInstalledGames(...args);
    if (name === "get_game_soundtrack_profiles") return (...args: unknown[]) => mockGetProfiles(...args);
    if (name === "save_game_soundtrack_profile") return (...args: unknown[]) => mockSaveProfile(...args);
    if (name === "delete_game_soundtrack_profile") return (...args: unknown[]) => mockDeleteProfile(...args);
    return vi.fn().mockResolvedValue({ ok: true });
  },
}));

vi.mock("@decky/ui", async () => {
  const { createDeckyUiMock } = await import("../../test/deckyUiMock");
  return {
    ...createDeckyUiMock(),
    showModal: (...args: unknown[]) => mockShowModal(...args),
    NavEntryPositionPreferences: {
      FIRST: 0,
      LAST: 1,
      MAINTAIN_X: 2,
      MAINTAIN_Y: 3,
      PREFERRED_CHILD: 4,
    },
  };
});

vi.mock("../../shared/components/DeckifyImage", () => ({
  DeckifyImage: (props: Record<string, unknown>) => (
    <div data-testid="deckify-image" data-src={String(props.src ?? "")} />
  ),
}));

import { SoundtracksTab } from "./SoundtracksTab";
import { InstalledGame, SoundtrackProfile } from "../../contracts/types";
import { EQ_PRESET_CURVES } from "../../shared/components/EqBandFaders";
import {
  defaultProfile,
  filterGames,
  formatGameProfileSubtitle,
  normalizeProfiles,
  removePlaylist,
  setDuckingLevelOverride,
  setDuckingOverride,
  setEqCustomBands,
  setEqPreset,
  setMode,
  setVolumeOverride,
} from "./soundtrackUtils";
import { setUiLanguage } from "../../i18n";

const sampleGames: InstalledGame[] = [
  {
    app_id: 1091500,
    name: "Cyberpunk 2077",
    is_steam: true,
    is_non_steam: false,
    icon_url: "https://cdn.akamai.steamstatic.com/1091500.jpg",
  },
  {
    app_id: 2147483649,
    name: "RetroArch",
    is_steam: false,
    is_non_steam: true,
    icon_url: "https://example.com/retroarch.png",
  },
];

const sampleProfiles: Record<string, SoundtrackProfile> = {
  "1091500": {
    app_id: 1091500,
    app_name: "Cyberpunk 2077",
    playlists: [
      { uri: "spotify:playlist:nightcity", name: "Night City FM", image: "https://i.scdn.co/nc.jpg" },
      { uri: "spotify:album:phantom", name: "Phantom Liberty", image: "https://i.scdn.co/pl.jpg" },
    ],
    mode: "shuffle",
    rotation_index: 0,
    resume_mode: "remember_position",
    always_auto_start: true,
    exit_policy: "restore_snapshot",
    volume_override: 65,
    ducking_override: true,
  },
};

describe("SoundtracksTab Component", () => {
  beforeEach(() => {
    setUiLanguage("en");
    vi.clearAllMocks();
    mockGetInstalledGames.mockResolvedValue(sampleGames);
    mockGetProfiles.mockResolvedValue(sampleProfiles);
    mockSaveProfile.mockResolvedValue({ ok: true });
    mockDeleteProfile.mockResolvedValue({ ok: true });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("renders installed games list with cover thumbnails, titles, and Non-Steam badges (D-03, D-07)", () => {
    const { container } = render(
      <SoundtracksTab initialGames={sampleGames} initialProfiles={sampleProfiles} />,
    );
    expect(container.textContent).toContain("Cyberpunk 2077");
    expect(container.textContent).toContain("RetroArch");
    expect(container.textContent).toContain("Non-Steam");

    const srcs = screen.getAllByTestId("deckify-image").map((el) => el.getAttribute("data-src"));
    expect(srcs).toContain("https://cdn.akamai.steamstatic.com/1091500.jpg");
    expect(srcs).toContain("https://example.com/retroarch.png");
    expect(container.querySelectorAll('[flow-children="row"]')).toHaveLength(0);
    expect(container.querySelectorAll('[flow-children="horizontal"]').length).toBeGreaterThanOrEqual(4);
  });

  it("filters installed games instantly via search query", () => {
    expect(filterGames(sampleGames, "retro")).toHaveLength(1);
    const { container } = render(
      <SoundtracksTab initialGames={sampleGames} initialProfiles={sampleProfiles} />,
    );
    const input = container.querySelector('input[type="text"]') as HTMLInputElement;
    fireEvent.change(input, { target: { value: "Cyber" } });
    expect(container.textContent).toContain("Cyberpunk 2077");
    expect(container.textContent).not.toContain("RetroArch");
  });

  it("updates playback mode between shuffle, random, and rotation (D-02)", async () => {
    vi.useFakeTimers();
    render(<SoundtracksTab initialGames={sampleGames} initialProfiles={sampleProfiles} />);

    const select = screen.getByLabelText("Playback Mode") as HTMLSelectElement;
    fireEvent.change(select, { target: { value: "rotation" } });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(600);
    });
    expect(mockSaveProfile).toHaveBeenCalledWith(1091500, expect.objectContaining({ mode: "rotation" }));
    expect(setMode(sampleProfiles["1091500"], "random").mode).toBe("random");
  });

  it("updates volume override and ducking override and persists to backend (D-06, D-20)", async () => {
    vi.useFakeTimers();
    render(<SoundtracksTab initialGames={sampleGames} initialProfiles={sampleProfiles} />);

    const volToggle = screen.getByLabelText("Volume Override") as HTMLInputElement;
    const customDuckToggle = screen.getByLabelText("Custom Ducking Level") as HTMLInputElement;
    expect(volToggle.checked).toBe(true);
    expect(customDuckToggle.checked).toBe(false);

    const volumeSlider = screen.getByLabelText(/Volume Override \(65%\)/) as HTMLInputElement;
    fireEvent.change(volumeSlider, { target: { value: "45" } });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(600);
    });
    expect(mockSaveProfile).toHaveBeenCalledWith(1091500, expect.objectContaining({ volume_override: 45 }));

    fireEvent.click(customDuckToggle);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(600);
    });
    expect(mockSaveProfile).toHaveBeenCalledWith(1091500, expect.objectContaining({ ducking_level_override: 50 }));

    fireEvent.click(screen.getByLabelText(/Ducking Override/));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(600);
    });
    expect(mockSaveProfile).toHaveBeenCalledWith(1091500, expect.objectContaining({ ducking_override: false }));

    expect(setVolumeOverride(sampleProfiles["1091500"], 120).volume_override).toBe(100);
    expect(setDuckingOverride(sampleProfiles["1091500"], false).ducking_override).toBe(false);
  });

  it("removes an assigned playlist when clicking its X button (D-08)", async () => {
    vi.useFakeTimers();
    render(<SoundtracksTab initialGames={sampleGames} initialProfiles={sampleProfiles} />);

    fireEvent.click(screen.getByRole("button", { name: "Remove Night City FM" }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(600);
    });
    expect(mockSaveProfile).toHaveBeenCalledWith(
      1091500,
      expect.objectContaining({ playlists: [expect.objectContaining({ uri: "spotify:album:phantom" })] }),
    );
    expect(removePlaylist(sampleProfiles["1091500"], "spotify:playlist:nightcity").playlists).toHaveLength(1);
  });

  it("opens PlaylistPickerModal via showModal() and notifies onPickerOpenChange", async () => {
    vi.useFakeTimers();
    const onPickerOpenChange = vi.fn();
    render(
      <SoundtracksTab
        initialGames={sampleGames}
        initialProfiles={sampleProfiles}
        onPickerOpenChange={onPickerOpenChange}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /Add Playlist \/ Album/i }));
    expect(onPickerOpenChange).toHaveBeenCalledWith(true);
    expect(mockShowModal).toHaveBeenCalledTimes(1);

    const modalElement = mockShowModal.mock.calls[0][0];
    act(() => {
      modalElement.props.onSelect({ uri: "spotify:playlist:new123", name: "New OST" });
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(600);
    });
    expect(mockSaveProfile).toHaveBeenCalledWith(
      1091500,
      expect.objectContaining({
        playlists: expect.arrayContaining([expect.objectContaining({ uri: "spotify:playlist:new123", name: "New OST" })]),
      }),
    );

    act(() => {
      modalElement.props.onClose();
    });
    expect(onPickerOpenChange).toHaveBeenCalledWith(false);
  });

  it("normalizes profiles, formats subtitles, and updates EQ/ducking helpers immutably", () => {
    const normalized = normalizeProfiles({
      "42": {
        app_id: 42,
        app_name: "Hades",
        playlists: [],
        mode: "shuffle",
        rotation_index: 0,
        resume_mode: "remember_position",
        always_auto_start: false,
        exit_policy: "restore_snapshot",
        volume_override: null,
        ducking_override: null,
      },
    });
    expect(normalized["42"]).toEqual(
      expect.objectContaining({
        volume_override: null,
        ducking_override: null,
        eq_preset: null,
        eq_custom_bands: null,
        ducking_level_override: null,
      }),
    );

    const base = defaultProfile({ app_id: 100, name: "Hades" });
    expect(formatGameProfileSubtitle(base)).toBe("No soundtrack or audio overrides configured");
    const audioOnly = setVolumeOverride(setEqPreset(base, "bass"), 70);
    expect(formatGameProfileSubtitle(audioOnly)).toBe("Audio profile only • EQ: Bass Boost • Vol: 70%");
    expect(formatGameProfileSubtitle(setDuckingOverride(audioOnly, false))).toBe(
      "Audio profile only • EQ: Bass Boost • Vol: 70% • Duck: Off",
    );
    expect(setEqPreset(setEqPreset(base, "gaming"), "global").eq_preset).toBeNull();
    expect(setEqCustomBands(base, [15, -20, 3.126, NaN, 1]).eq_custom_bands).toEqual([12, -12, 3.13, 0, 1, 0, 0, 0, 0, 0]);
    expect(setDuckingLevelOverride(base, -10).ducking_level_override).toBe(0);
    expect(setDuckingLevelOverride(base, 120).ducking_level_override).toBe(95);
  });

  it("renders Edit Game EQ button only when eq_preset is custom and opens GameEqModal with seeded bands", async () => {
    const { unmount } = render(
      <SoundtracksTab initialGames={sampleGames} initialProfiles={sampleProfiles} />,
    );
    expect(screen.queryByRole("button", { name: /Edit Game EQ/i })).toBeNull();
    unmount();

    const customProfiles: Record<string, SoundtrackProfile> = {
      "1091500": {
        ...sampleProfiles["1091500"],
        eq_preset: "custom",
        eq_custom_bands: [3, 2, 1, 0, -1, -2, 0, 1, 2, 3],
      },
    };
    const onPickerOpenChange = vi.fn();
    render(
      <SoundtracksTab
        initialGames={sampleGames}
        initialProfiles={customProfiles}
        globalEqPreset="bass"
        onPickerOpenChange={onPickerOpenChange}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /Edit Game EQ/i }));
    expect(onPickerOpenChange).toHaveBeenCalledWith(true);
    const modalEl = mockShowModal.mock.calls[0][0];
    expect(modalEl.props.seedBands).toEqual(EQ_PRESET_CURVES.bass);

    const newBands = [4, 3, 2, 1, 0, 0, 1, 2, 3, 4];
    await act(async () => {
      await modalEl.props.onSave(newBands);
    });
    expect(mockSaveProfile).toHaveBeenCalledWith(
      1091500,
      expect.objectContaining({ eq_preset: "custom", eq_custom_bands: newBands }),
    );
  });

  it("flushes running-game edits immediately without 500ms debounce (D-04, D-08)", () => {
    vi.useFakeTimers();
    const runningProfiles: Record<string, SoundtrackProfile> = {
      "1091500": { ...sampleProfiles["1091500"], ducking_level_override: 45 },
    };
    render(
      <SoundtracksTab runningAppId={1091500} initialGames={sampleGames} initialProfiles={runningProfiles} />,
    );

    fireEvent.change(screen.getByLabelText("EQ Preset Override"), { target: { value: "vocal" } });
    expect(mockSaveProfile).toHaveBeenCalledWith(1091500, expect.objectContaining({ eq_preset: "vocal" }));
  });

  it("guards profile deletion with two-step confirm and clears confirmDelete when switching cards", async () => {
    const showToast = vi.fn();
    const { container } = render(
      <SoundtracksTab initialGames={sampleGames} initialProfiles={sampleProfiles} showToast={showToast} />,
    );

    fireEvent.click(screen.getByRole("button", { name: /Delete Game Profile/i }));
    expect(mockDeleteProfile).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: /Confirm Delete/i })).not.toBeNull();
    expect(screen.getByRole("button", { name: /Keep Profile/i })).not.toBeNull();

    // Clicking another card resets confirmDelete
    fireEvent.click(container.querySelector('[data-deckify-label="RetroArch"]') as HTMLElement);
    expect(screen.queryByRole("button", { name: /Confirm Delete/i })).toBeNull();

    // Re-open delete and confirm
    fireEvent.click(screen.getByRole("button", { name: /Delete Game Profile/i }));
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Confirm Delete/i }));
    });
    await waitFor(() => {
      expect(mockDeleteProfile).toHaveBeenCalledWith(1091500);
    });
    expect(showToast).toHaveBeenCalledWith("Game audio & soundtrack profile deleted");
  });

  it("flushes pending debounced profile edits on unmount without duplicating", async () => {
    vi.useFakeTimers();
    const { unmount } = render(
      <SoundtracksTab initialGames={sampleGames} initialProfiles={sampleProfiles} />,
    );
    fireEvent.change(screen.getByLabelText(/Volume Override \(65%\)/), { target: { value: "55" } });
    expect(mockSaveProfile).not.toHaveBeenCalled();

    unmount();
    expect(mockSaveProfile).toHaveBeenCalledTimes(1);
    expect(mockSaveProfile).toHaveBeenCalledWith(1091500, expect.objectContaining({ volume_override: 55 }));

    await act(async () => {
      await vi.advanceTimersByTimeAsync(600);
    });
    expect(mockSaveProfile).toHaveBeenCalledTimes(1);
  });

  it("expands configured and running cards by default and collapses on header click", async () => {
    vi.useFakeTimers();
    const { container } = render(
      <SoundtracksTab initialGames={sampleGames} initialProfiles={sampleProfiles} />,
    );
    expect(screen.getAllByLabelText("EQ Preset Override")).toHaveLength(1);

    fireEvent.click(container.querySelector('[data-deckify-label="Cyberpunk 2077"]') as HTMLElement);
    expect(screen.queryByLabelText("EQ Preset Override")).toBeNull();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(100);
    });
    fireEvent.click(container.querySelector('[data-deckify-label="Cyberpunk 2077"]') as HTMLElement);
    expect(screen.getAllByLabelText("EQ Preset Override")).toHaveLength(1);
  });

  it("renders empty state when no games match", () => {
    const { container } = render(<SoundtracksTab initialGames={[]} initialProfiles={{}} />);
    expect(container.textContent).toContain("No Game Profiles Configured");
  });

  it("skips games with blank names during profile app_name backfill", () => {
    const gamesWithBlankName: InstalledGame[] = [
      { app_id: 999, name: "   ", is_steam: true, is_non_steam: false },
      ...sampleGames,
    ];
    const profilesMissingName: Record<string, SoundtrackProfile> = {
      "999": {
        app_id: 999,
        app_name: "",
        playlists: [],
        mode: "shuffle",
        rotation_index: 0,
        resume_mode: "remember_position",
        always_auto_start: false,
        exit_policy: "restore_snapshot",
        volume_override: null,
        ducking_override: null,
      },
      "1091500": {
        ...sampleProfiles["1091500"],
        app_name: "",
      },
    };
    render(
      <SoundtracksTab initialGames={gamesWithBlankName} initialProfiles={profilesMissingName} />,
    );
    expect(screen.getByText("Cyberpunk 2077")).not.toBeNull();
  });

  it("falls back to prop profile when saving Game EQ for a game without an existing profile", async () => {
    mockGetInstalledGames.mockResolvedValueOnce([sampleGames[1]]);
    mockGetProfiles.mockResolvedValueOnce({});
    render(
      <SoundtracksTab
        runningAppId={2147483649}
        initialGames={[sampleGames[1]]}
        initialProfiles={{}}
      />,
    );

    fireEvent.change(screen.getByLabelText("EQ Preset Override"), { target: { value: "custom" } });
    fireEvent.click(screen.getByRole("button", { name: /Edit Game EQ/i }));
    const modalEl = mockShowModal.mock.calls[0][0];

    // Delete the profile entry before invoking onSave so profilesRef.current[key] and prev[key] are undefined
    fireEvent.click(screen.getByRole("button", { name: /Delete Game Profile/i }));
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Confirm Delete/i }));
    });

    const newBands = [2, 1, 0, 0, 0, 0, 0, 0, 1, 2];
    await act(async () => {
      await modalEl.props.onSave(newBands);
    });
    expect(mockSaveProfile).toHaveBeenCalledWith(
      2147483649,
      expect.objectContaining({
        app_name: "RetroArch",
        eq_preset: "custom",
        eq_custom_bands: newBands,
      }),
    );
  });
});
