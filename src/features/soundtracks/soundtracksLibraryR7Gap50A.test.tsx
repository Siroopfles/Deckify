import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { InstalledGame, SoundtrackProfile } from "../../contracts/types";
import { setUiLanguage } from "../../i18n";

const mockShowModal = vi.fn();

vi.mock("@decky/api", () => ({
  toaster: { toast: vi.fn() },
  callable: () => async () => ({ ok: true }),
  addEventListener: () => ({}),
  removeEventListener: () => undefined,
}));

vi.mock("@decky/ui", async () => {
  const React = await import("react");
  const { createDeckyUiMock } = await import("../../test/deckyUiMock");
  const base = createDeckyUiMock();
  return {
    ...base,
    showModal: (...args: unknown[]) => mockShowModal(...args),
    Dropdown: (props: Record<string, unknown>) =>
      React.createElement(base.DropdownItem, props as Parameters<typeof base.DropdownItem>[0]),
    NavEntryPositionPreferences: { FIRST: 0, LAST: 1, MAINTAIN_X: 2 },
  };
});

const mockPreviewEqBands = vi.fn();
const mockClearEqPreview = vi.fn();
const mockGetInstalledGames = vi.fn();
const mockGetGameSoundtrackProfiles = vi.fn();
const mockSaveGameSoundtrackProfile = vi.fn();
const mockDeleteGameSoundtrackProfile = vi.fn();

vi.mock("../../core/rpcClient", () => ({
  isValidationFailureEnvelope: (v: unknown) =>
    Boolean(v && typeof v === "object" && (v as Record<string, unknown>).ok === false && "error" in (v as Record<string, unknown>)),
  rpcClient: {
    previewEqBands: (...args: unknown[]) => mockPreviewEqBands(...args),
    clearEqPreview: (...args: unknown[]) => mockClearEqPreview(...args),
    getInstalledGames: (...args: unknown[]) => mockGetInstalledGames(...args),
    getGameSoundtrackProfiles: (...args: unknown[]) => mockGetGameSoundtrackProfiles(...args),
    saveGameSoundtrackProfile: (...args: unknown[]) => mockSaveGameSoundtrackProfile(...args),
    deleteGameSoundtrackProfile: (...args: unknown[]) => mockDeleteGameSoundtrackProfile(...args),
  },
}));

vi.mock("../../shared/components/DeckifyImage", () => ({
  DeckifyImage: (props: { src?: string | null }) => (
    <div data-testid="deckify-image" data-src={String(props.src ?? "")} />
  ),
}));

vi.mock("../library/PlaylistPickerModal", () => ({
  PlaylistPickerModal: (props: {
    onClose: () => void;
    onSelect: (item: { uri: string; name: string; image?: string }) => void;
  }) => (
    <div data-testid="mock-playlist-picker">
      <button type="button" onClick={() => props.onSelect({ uri: "spotify:playlist:picked", name: "Picked List" })}>Pick</button>
      <button type="button" onClick={props.onClose}>Close Picker</button>
    </div>
  ),
}));

import { renderGameCard } from "./SoundtrackProfileEditor";
import { GameEqModal, resolveInitialModalBands } from "./GameEqModal";
import { SoundtracksTab } from "./SoundtracksTab";

const GAME_1: InstalledGame = { app_id: 1001, name: "Cyber Quest", is_running: false, is_non_steam: false, icon_url: "https://img/cyber.png" };
const GAME_2: InstalledGame = { app_id: 1002, name: "Indie Drift", is_running: true, is_non_steam: true };
const PROFILE_1: SoundtrackProfile = {
  app_id: 1001, app_name: "Cyber Quest",
  playlists: [{ uri: "spotify:playlist:p1", name: "Synth Mix", image: "https://img/p1.png" }, { uri: "spotify:playlist:p2", name: "No Art Mix" }],
  mode: "shuffle", rotation_index: 0, resume_mode: "remember_position", always_auto_start: false,
  exit_policy: "restore_snapshot", volume_override: 75, ducking_override: true,
  eq_preset: "custom", eq_custom_bands: [1, 0, -1, 0, 2, 0, 0, 0, 0, 0], ducking_level_override: 40,
};

beforeEach(() => {
  vi.clearAllMocks();
  setUiLanguage("en");
  mockPreviewEqBands.mockResolvedValue({ ok: true });
  mockClearEqPreview.mockResolvedValue({ ok: true });
  mockGetInstalledGames.mockResolvedValue([]);
  mockGetGameSoundtrackProfiles.mockResolvedValue({});
  mockSaveGameSoundtrackProfile.mockResolvedValue({ ok: true });
  mockDeleteGameSoundtrackProfile.mockResolvedValue({ ok: true });
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("SoundtrackProfileEditor (renderGameCard)", () => {
  it("renders expanded card with all sections and exercises dropdowns, toggles, sliders, and focus handlers", () => {
    const onPersist = vi.fn();
    const onOpenPicker = vi.fn();
    const onOpenEqModal = vi.fn();
    const onStartConfirmDelete = vi.fn();
    const onCancelConfirmDelete = vi.fn();
    const onConfirmDelete = vi.fn();
    const onFocusBtn = vi.fn();
    const onBlurBtn = vi.fn();

    const CardWrapper = ({ isConfirmingDelete, profile }: { isConfirmingDelete: boolean; profile: SoundtrackProfile }) =>
      renderGameCard({
        game: GAME_1,
        existingProfile: profile,
        profile,
        isRunning: true,
        isExpanded: true,
        isConfirmingDelete,
        globalDuckingPct: 120,
        onToggleExpand: vi.fn(),
        onPersist,
        onOpenPicker,
        onOpenEqModal,
        onStartConfirmDelete,
        onCancelConfirmDelete,
        onConfirmDelete,
        btnFocus: { focusedBtnKey: `edit-eq-${GAME_1.app_id}`, onFocusBtn, onBlurBtn },
      });

    const { rerender } = render(<CardWrapper isConfirmingDelete={false} profile={PROFILE_1} />);

    // Playlist removal + picker buttons + focus/blur
    const removeBtn = screen.getByLabelText("Remove Synth Mix");
    fireEvent.focus(removeBtn);
    fireEvent.blur(removeBtn);
    fireEvent.click(removeBtn);
    expect(onFocusBtn).toHaveBeenCalledWith("remove-1001-spotify:playlist:p1");
    expect(onBlurBtn).toHaveBeenCalledWith("remove-1001-spotify:playlist:p1");
    expect(onPersist).toHaveBeenCalledWith(
      1001,
      expect.objectContaining({ playlists: [expect.objectContaining({ uri: "spotify:playlist:p2" })] }),
    );

    const addBtn = screen.getByText("Add Playlist / Album").closest("button")!;
    fireEvent.focus(addBtn);
    fireEvent.blur(addBtn);
    fireEvent.click(addBtn);
    expect(onOpenPicker).toHaveBeenCalledWith(GAME_1);

    // Dropdowns
    fireEvent.change(screen.getByLabelText("Playback Mode"), { target: { value: "rotation" } });
    fireEvent.change(screen.getByLabelText("Resume Mode"), { target: { value: "fresh_start" } });
    fireEvent.change(screen.getByLabelText("On Game Exit"), { target: { value: "pause" } });
    fireEvent.change(screen.getByLabelText("EQ Preset Override"), { target: { value: "bass" } });
    expect(onPersist).toHaveBeenCalledWith(1001, expect.objectContaining({ eq_preset: "bass" }), true);

    // Edit Game EQ button (visible when custom)
    const editEqBtn = screen.getByText("Edit Game EQ").closest("button")!;
    fireEvent.focus(editEqBtn);
    fireEvent.blur(editEqBtn);
    fireEvent.click(editEqBtn);
    expect(onOpenEqModal).toHaveBeenCalledWith(GAME_1, PROFILE_1, true);

    // Auto-start & Ducking Override toggles
    fireEvent.click(screen.getByLabelText("Always auto-start soundtrack"));
    fireEvent.click(screen.getByLabelText("Ducking Override (Skip game ducking when off)"));

    // Volume override toggle + slider
    fireEvent.change(screen.getByLabelText("Volume Override (75%)"), { target: { value: "50" } });
    fireEvent.click(screen.getByLabelText("Volume Override"));

    // Custom Ducking Level toggle + slider
    fireEvent.change(screen.getByLabelText("Ducking Attenuation Override (40%)"), { target: { value: "25" } });
    fireEvent.click(screen.getByLabelText("Custom Ducking Level"));

    // Delete flow (not confirming)
    const deleteBtn = screen.getByText("Delete Game Profile").closest("button")!;
    fireEvent.focus(deleteBtn);
    fireEvent.blur(deleteBtn);
    fireEvent.click(deleteBtn);
    expect(onStartConfirmDelete).toHaveBeenCalledWith(1001);

    // Delete flow (confirming)
    rerender(<CardWrapper isConfirmingDelete={true} profile={PROFILE_1} />);
    const keepBtn = screen.getByText("Keep Profile").closest("button")!;
    fireEvent.focus(keepBtn);
    fireEvent.blur(keepBtn);
    fireEvent.click(keepBtn);
    expect(onCancelConfirmDelete).toHaveBeenCalledTimes(1);

    const confirmBtn = screen.getByText("Confirm Delete").closest("button")!;
    fireEvent.focus(confirmBtn);
    fireEvent.blur(confirmBtn);
    fireEvent.click(confirmBtn);
    expect(onConfirmDelete).toHaveBeenCalledWith(1001);
  });

  it("handles disabled overrides, turning toggles on, and collapsed card", () => {
    const onPersist = vi.fn();
    const disabledProfile: SoundtrackProfile = {
      ...PROFILE_1,
      playlists: [],
      eq_preset: null,
      volume_override: null,
      ducking_override: false,
      ducking_level_override: null,
    };

    const { rerender } = render(
      renderGameCard({
        game: GAME_2,
        existingProfile: undefined,
        profile: disabledProfile,
        isRunning: false,
        isExpanded: true,
        isConfirmingDelete: false,
        globalDuckingPct: 60,
        onToggleExpand: vi.fn(),
        onPersist,
        onOpenPicker: vi.fn(),
        onOpenEqModal: vi.fn(),
        onStartConfirmDelete: vi.fn(),
        onCancelConfirmDelete: vi.fn(),
        onConfirmDelete: vi.fn(),
        btnFocus: { focusedBtnKey: null, onFocusBtn: vi.fn(), onBlurBtn: vi.fn() },
      }),
    );

    expect(screen.queryByText("Edit Game EQ")).toBeNull();
    expect(screen.queryByText("Delete Game Profile")).toBeNull();
    expect(screen.getByText("Game ducking disabled above")).toBeTruthy();

    fireEvent.click(screen.getByLabelText("Volume Override"));
    expect(onPersist).toHaveBeenCalledWith(1002, expect.objectContaining({ volume_override: 80 }), false);

    // Re-render with ducking enabled so Custom Ducking Level toggle is clickable
    rerender(
      renderGameCard({
        game: GAME_2,
        existingProfile: undefined,
        profile: { ...disabledProfile, ducking_override: null },
        isRunning: false,
        isExpanded: true,
        isConfirmingDelete: false,
        globalDuckingPct: 60,
        onToggleExpand: vi.fn(),
        onPersist,
        onOpenPicker: vi.fn(),
        onOpenEqModal: vi.fn(),
        onStartConfirmDelete: vi.fn(),
        onCancelConfirmDelete: vi.fn(),
        onConfirmDelete: vi.fn(),
        btnFocus: { focusedBtnKey: null, onFocusBtn: vi.fn(), onBlurBtn: vi.fn() },
      }),
    );
    fireEvent.click(screen.getByLabelText("Custom Ducking Level"));
    expect(onPersist).toHaveBeenCalledWith(1002, expect.objectContaining({ ducking_level_override: 60 }), false);

    // Collapsed hides body
    rerender(
      renderGameCard({
        game: GAME_2,
        existingProfile: undefined,
        profile: disabledProfile,
        isRunning: false,
        isExpanded: false,
        isConfirmingDelete: false,
        globalDuckingPct: 60,
        onToggleExpand: vi.fn(),
        onPersist,
        onOpenPicker: vi.fn(),
        onOpenEqModal: vi.fn(),
        onStartConfirmDelete: vi.fn(),
        onCancelConfirmDelete: vi.fn(),
        onConfirmDelete: vi.fn(),
        btnFocus: { focusedBtnKey: null, onFocusBtn: vi.fn(), onBlurBtn: vi.fn() },
      }),
    );
    expect(screen.queryByLabelText("Playback Mode")).toBeNull();
  });
});

describe("GameEqModal", () => {
  it("resolveInitialModalBands prefers initialBands, then seedBands, then flat", () => {
    const ten = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
    const seed = [-1, -2, 0, 0, 0, 0, 0, 0, 0, 0];
    expect(resolveInitialModalBands(ten, seed)).toEqual(ten);
    expect(resolveInitialModalBands([1, 2], seed)).toEqual(seed);
    expect(resolveInitialModalBands(null, [1])).toEqual(Array(10).fill(0));
  });

  it("returns null when isOpen is false and restores focus on close transition", () => {
    const returnTarget = document.createElement("button");
    document.body.appendChild(returnTarget);
    const focusSpy = vi.spyOn(returnTarget, "focus");
    const onAfterCloseRestoreFocus = vi.fn();

    const { rerender, container } = render(
      <GameEqModal
        isOpen={true}
        gameName="Focus Game"
        onSave={vi.fn()}
        returnFocusTarget={returnTarget}
        onAfterCloseRestoreFocus={onAfterCloseRestoreFocus}
      />,
    );
    expect(screen.getByText("Bypass (0.0 dB)")).toBeTruthy();

    rerender(
      <GameEqModal
        isOpen={false}
        gameName="Focus Game"
        onSave={vi.fn()}
        returnFocusTarget={returnTarget}
        onAfterCloseRestoreFocus={onAfterCloseRestoreFocus}
      />,
    );
    expect(container.innerHTML).toBe("");
    returnTarget.remove();
    focusSpy.mockRestore();
  });

  it("handles preview errors (ok:false and rejection), preset seeds, hasAcp5x=false, overlay override, focus/blur, and discard", async () => {
    const showToast = vi.fn();
    const onClose = vi.fn();
    const closeModal = vi.fn();
    const onAutoMuteChange = vi.fn();

    render(
      <GameEqModal
        gameName="Test Game"
        seedBands={[2, 1, 0, 0, 0, 0, 0, 0, 0, 0]}
        hasAcp5x={false}
        autoMuteOverlayOverride={null}
        onAutoMuteOverlayOverrideChange={onAutoMuteChange}
        showToast={showToast}
        onSave={vi.fn()}
        onClose={onClose}
        closeModal={closeModal}
      />,
    );

    expect(screen.queryByText("Deck Speakers")).toBeNull();
    expect(screen.getByTestId("game-eq-overlay-auto-mute-override")).toBeTruthy();

    // Auto-mute override clicks
    fireEvent.click(screen.getByText("On"));
    expect(onAutoMuteChange).toHaveBeenCalledWith(true);

    // Preset copy: global -> uses seedBands
    mockPreviewEqBands.mockResolvedValueOnce({ ok: false });
    await act(async () => {
      fireEvent.click(screen.getByText("Global"));
    });
    await waitFor(() => expect(screen.getByRole("alert")).toBeTruthy());
    expect(showToast).toHaveBeenCalledTimes(1);
    expect(screen.getByText("Preamp: -2.0 dB")).toBeTruthy();

    // Preset copy: rejection
    mockPreviewEqBands.mockRejectedValueOnce(new Error("pipewire down"));
    await act(async () => {
      fireEvent.click(screen.getByText("Bass Boost"));
    });
    await waitFor(() => expect(showToast).toHaveBeenCalledTimes(2));

    // Reset to flat + focus/blur on buttons
    const resetBtn = screen.getByText("Reset to Flat").closest("button")!;
    fireEvent.focus(resetBtn);
    fireEvent.blur(resetBtn);
    await act(async () => {
      fireEvent.click(resetBtn);
    });
    expect(screen.getByText("Bypass (0.0 dB)")).toBeTruthy();

    const closeBtn = screen.getByLabelText("Close");
    fireEvent.focus(closeBtn);
    fireEvent.blur(closeBtn);
    fireEvent.click(closeBtn);
    expect(mockClearEqPreview).toHaveBeenCalledTimes(1);
    expect(closeModal).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);

    const discardBtn = screen.getByText("Discard Changes").closest("button")!;
    fireEvent.focus(discardBtn);
    fireEvent.blur(discardBtn);
  });

  it("handles sync throw, async ok:false, async reject, and async ok:true save paths", async () => {
    const closeModal = vi.fn();
    const onClose = vi.fn();

    // Sync throw
    const syncThrow = vi.fn(() => {
      throw new Error("sync boom");
    });
    const { unmount } = render(
      <GameEqModal
        gameName="Save Game"
        isRunningGame={true}
        onSave={syncThrow}
        closeModal={closeModal}
        onClose={onClose}
      />,
    );
    const saveBtn = screen.getByText("Save Game EQ").closest("button")!;
    fireEvent.focus(saveBtn);
    fireEvent.blur(saveBtn);
    await act(async () => {
      fireEvent.click(saveBtn);
    });
    expect(mockClearEqPreview).toHaveBeenCalledTimes(1);
    unmount();

    // Async ok:false on running game clears preview
    mockClearEqPreview.mockClear();
    const asyncFail = vi.fn().mockResolvedValue({ ok: false });
    const r2 = render(
      <GameEqModal gameName="Async Fail" isRunningGame={true} onSave={asyncFail} onClose={onClose} />,
    );
    await act(async () => {
      fireEvent.click(screen.getByText("Save Game EQ"));
    });
    await waitFor(() => expect(mockClearEqPreview).toHaveBeenCalledTimes(1));
    r2.unmount();

    // Async reject on running game clears preview
    mockClearEqPreview.mockClear();
    const asyncReject = vi.fn().mockRejectedValue(new Error("save reject"));
    const r3 = render(
      <GameEqModal gameName="Async Reject" isRunningGame={true} onSave={asyncReject} onClose={onClose} />,
    );
    await act(async () => {
      fireEvent.click(screen.getByText("Save Game EQ"));
    });
    await waitFor(() => expect(mockClearEqPreview).toHaveBeenCalledTimes(1));
    r3.unmount();

    // Async ok:true on running game does NOT clear preview
    mockClearEqPreview.mockClear();
    const asyncOk = vi.fn().mockResolvedValue({ ok: true });
    const r4 = render(
      <GameEqModal gameName="Async Ok" isRunningGame={true} onSave={asyncOk} onClose={onClose} />,
    );
    await act(async () => {
      fireEvent.click(screen.getByText("Save Game EQ"));
    });
    await waitFor(() => expect(asyncOk).toHaveBeenCalledTimes(1));
    expect(mockClearEqPreview).not.toHaveBeenCalled();
    r4.unmount();
  });
});

describe("SoundtracksTab", () => {
  it("loads games and profiles on mount, handles search filtering, and shows empty state", async () => {
    mockGetInstalledGames.mockResolvedValueOnce([GAME_1, GAME_2]);
    mockGetGameSoundtrackProfiles.mockResolvedValueOnce({
      "1001": { ...PROFILE_1, app_name: "" },
    });

    render(<SoundtracksTab />);
    expect(screen.getByTestId("soundtracks-loading")).toBeTruthy();

    await waitFor(() => expect(screen.getByText("Cyber Quest")).toBeTruthy());
    expect(screen.getByText("Running")).toBeTruthy();
    expect(screen.getByText("Non-Steam")).toBeTruthy();

    const search = screen.getByPlaceholderText("Filter installed games...");
    fireEvent.change(search, { target: { value: "zzzz-missing" } });
    expect(screen.getByText("No Game Profiles Configured")).toBeTruthy();

    fireEvent.change(search, { target: { value: "cyber" } });
    expect(screen.getByText("Cyber Quest")).toBeTruthy();
  });

  it("handles validation failure envelope on initial load", async () => {
    mockGetInstalledGames.mockResolvedValueOnce([GAME_1]);
    mockGetGameSoundtrackProfiles.mockResolvedValueOnce({ ok: false, error: "bad" });

    render(<SoundtracksTab />);
    await waitFor(() => expect(screen.getByText("Cyber Quest")).toBeTruthy());
  });

  it("handles expand/collapse, playlist picker modal, game EQ modal, save errors, and delete flows", async () => {
    const showToast = vi.fn();
    const onPickerOpenChange = vi.fn();
    mockSaveGameSoundtrackProfile.mockResolvedValueOnce({ ok: false });

    const { unmount } = render(
      <SoundtracksTab
        initialGames={[GAME_1, GAME_2]}
        initialProfiles={{ "1001": PROFILE_1 }}
        globalEqPreset="custom"
        globalEqCustomBands={[1, 1, 1, 1, 1, 1, 1, 1, 1, 1]}
        showToast={showToast}
        onPickerOpenChange={onPickerOpenChange}
      />,
    );

    // Toggle collapse on default-expanded running game
    fireEvent.click(screen.getByText("Indie Drift"));
    // Open playlist picker modal and invoke select + close
    fireEvent.click(screen.getByText("Add Playlist / Album"));
    expect(mockShowModal).toHaveBeenCalledTimes(1);
    expect(onPickerOpenChange).toHaveBeenCalledWith(true);

    const pickerNode = mockShowModal.mock.calls[0][0] as React.ReactElement<{
      onSelect: (item: { uri: string; name: string }) => void;
      onClose: () => void;
    }>;
    act(() => {
      pickerNode.props.onSelect({ uri: "spotify:playlist:new", name: "New Game OST" });
      pickerNode.props.onClose();
    });
    expect(onPickerOpenChange).toHaveBeenCalledWith(false);

    // Open Game EQ Modal and invoke onSave (triggers save error toast)
    fireEvent.click(screen.getByText("Edit Game EQ"));
    expect(mockShowModal).toHaveBeenCalledTimes(2);
    const eqNode = mockShowModal.mock.calls[1][0] as React.ReactElement<{
      onSave: (bands: number[]) => Promise<{ ok: boolean }>;
      onClose: () => void;
    }>;
    await act(async () => {
      await eqNode.props.onSave([2, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
      eqNode.props.onClose();
    });
    expect(showToast).toHaveBeenCalled();

    // Delete failure (ok: false)
    mockDeleteGameSoundtrackProfile.mockResolvedValueOnce({ ok: false });
    fireEvent.click(screen.getByText("Delete Game Profile"));
    await act(async () => {
      fireEvent.click(screen.getByText("Confirm Delete"));
    });
    await waitFor(() => expect(showToast).toHaveBeenCalledTimes(2));

    // Delete failure (rejected promise)
    mockDeleteGameSoundtrackProfile.mockRejectedValueOnce(new Error("fs error"));
    await act(async () => {
      fireEvent.click(screen.getByText("Confirm Delete"));
    });
    await waitFor(() => expect(showToast).toHaveBeenCalledTimes(3));

    // Delete success
    mockDeleteGameSoundtrackProfile.mockResolvedValueOnce({ ok: true });
    await act(async () => {
      fireEvent.click(screen.getByText("Confirm Delete"));
    });
    await waitFor(() => expect(showToast).toHaveBeenCalledWith("Game audio & soundtrack profile deleted"));

    // Flush pending debounced save on unmount
    mockSaveGameSoundtrackProfile.mockRejectedValueOnce(new Error("unmount flush err"));
    unmount();
  });
});

