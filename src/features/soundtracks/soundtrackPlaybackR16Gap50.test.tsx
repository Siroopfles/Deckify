import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { InstalledGame, SoundtrackProfile, SyncedLine } from "../../contracts/types";
import { setUiLanguage } from "../../i18n";

const mocks = vi.hoisted(() => ({
  toast: vi.fn(),
  rpc: {} as Record<string, ReturnType<typeof vi.fn<(...args: unknown[]) => unknown>>>,
  getRpc(name: string) {
    if (!this.rpc[name]) this.rpc[name] = vi.fn<(...args: unknown[]) => unknown>().mockResolvedValue({ ok: true });
    return this.rpc[name];
  },
}));

vi.mock("@decky/api", () => ({
  toaster: { toast: (...args: unknown[]) => mocks.toast(...args) },
  callable: (name: string) => (...args: unknown[]) => mocks.getRpc(name)(...args),
  addEventListener: () => ({}),
  removeEventListener: () => undefined,
}));

vi.mock("@decky/ui", async () => {
  const { createDeckyUiMock } = await import("../../test/deckyUiMock");
  return {
    ...createDeckyUiMock(),
    NavEntryPositionPreferences: { FIRST: 0, LAST: 1, MAINTAIN_X: 2 },
  };
});

vi.mock("../../core/rpcClient", () => ({
  isValidationFailureEnvelope: (v: unknown) =>
    Boolean(v && typeof v === "object" && (v as Record<string, unknown>).ok === false && "error" in (v as Record<string, unknown>)),
  rpcClient: new Proxy(
    {},
    {
      get: (_target, prop) => {
        const key = String(prop);
        return (...args: unknown[]) => mocks.getRpc(key)(...args);
      },
    },
  ),
}));

vi.mock("../../shared/components/DeckifyImage", () => ({
  DeckifyImage: (props: { src?: string | null; fallback?: unknown }) => (
    <div data-testid="deckify-image" data-src={String(props.src ?? "")} />
  ),
}));

vi.mock("../../shared/components/SkeletonLoader", () => ({
  SkeletonLyrics: () => <div data-testid="skeleton-lyrics" />,
}));

import {
  buildLyricLineKey,
  matchTlyricLine,
  parseKlyric,
  parseTlyric,
  readKlyricWords,
  readTranslationText,
} from "../playback/lyricsParsing";
import {
  addPlaylist,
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
  sortGames,
  toSelection,
} from "./soundtrackUtils";
import { GameEqModal, resolveInitialModalBands } from "./GameEqModal";
import { LyricsTab } from "../playback/LyricsTab";
import {
  LocalMusicFoldersCard,
  LocalTrackActionModal,
  emitToast,
  normalizeFolders,
} from "../local/LocalTrackList";
import { EQ_PRESET_CURVES } from "../../shared/components/EqBandFaders";

let fakeNow = 10_000;
function clickRow(el: Element) {
  fakeNow += 120;
  fireEvent.click(el);
}

beforeEach(() => {
  vi.clearAllMocks();
  for (const fn of Object.values(mocks.rpc)) {
    fn.mockReset();
    fn.mockResolvedValue({ ok: true });
  }
  fakeNow = 10_000;
  vi.spyOn(Date, "now").mockImplementation(() => fakeNow);
  setUiLanguage("en");
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("lyricsParsing gap coverage", () => {
  it("parses empty, non-string, blank, relative KLYRIC, absolute YRC, LRC fallback, and garbage lines", () => {
    expect(parseKlyric("")).toEqual([]);
    expect(parseKlyric(null as unknown as string)).toEqual([]);

    const parsed = parseKlyric(
      [
        "",
        "[00:01.2]two-tenths",
        "[00:02.34]hundredths",
        "[00:03.456]millis",
        "[00:04]",
        "not-a-lyric-line",
        "[5000,1000](5000,400)Abs(5400,600)Yrc",
        "[6000,1000](6000,400,0)Third(100,600,0)Mixed",
        "[7000,1000](7000,400)NoThird(100,600)Rel",
        "[2000,500]  Plain body  ",
        "[0,500](0,200)Hi(200,300)",
      ].join("\r\n"),
    );

    expect(parsed.map((l) => l.timeMs)).toEqual([0, 1200, 2000, 2340, 3456, 4000, 5000, 6000, 7000]);
    expect(parsed.find((l) => l.timeMs === 0)?.words).toEqual([
      { start_ms: 0, duration_ms: 200, text: "Hi" },
      { start_ms: 200, duration_ms: 300, text: "" },
    ]);
    expect(parsed.find((l) => l.timeMs === 1200)?.text).toBe("two-tenths");
    expect(parsed.find((l) => l.timeMs === 2000)?.text).toBe("Plain body");
    expect(parsed.find((l) => l.timeMs === 4000)?.text).toBe("");
    // All rawStart >= startMs -> absolute YRC
    expect(parsed.find((l) => l.timeMs === 5000)?.words[1].start_ms).toBe(5400);
    // First >= startMs and hasThirdField -> absolute YRC
    expect(parsed.find((l) => l.timeMs === 6000)?.words[1].start_ms).toBe(100);
    // First >= startMs but second < startMs and no third field -> relative offset
    expect(parsed.find((l) => l.timeMs === 7000)?.words[1].start_ms).toBe(7100);
  });

  it("parses tlyric, matches closest within tolerance, reads words/translation, and builds keys", () => {
    expect(parseTlyric("")).toEqual([]);
    expect(parseTlyric(123 as unknown as string)).toEqual([]);

    const tlines = parseTlyric("[00:05.00]Second\n[00:01.00]First\n[00:02.00]   \nbadline\n[00:01.100]Closer");
    expect(tlines.map((t) => t.timeMs)).toEqual([1000, 1100, 5000]);
    expect(matchTlyricLine([], 1000)).toBeNull();
    expect(matchTlyricLine(tlines, 1080)).toBe("Closer");
    expect(matchTlyricLine(tlines, 9000, 200)).toBeNull();

    expect(readKlyricWords({ time_ms: 0, text: "a" } as unknown as SyncedLine)).toEqual([]);
    const words = readKlyricWords({
      time_ms: 0,
      text: "a",
      words: [
        null,
        "bad",
        { start_ms: 100, duration_ms: 200, text: "ok" },
        { startMs: 300, durationMs: 400, text: "camel" },
        { text: "defaults" },
        { start_ms: Number.NaN, duration_ms: 10, text: "nan" },
        { start_ms: 0, duration_ms: 10, text: 42 },
      ],
    } as unknown as SyncedLine);
    expect(words).toEqual([
      { start_ms: 100, duration_ms: 200, text: "ok" },
      { start_ms: 300, duration_ms: 400, text: "camel" },
      { start_ms: 0, duration_ms: 0, text: "defaults" },
    ]);

    expect(readTranslationText({ time_ms: 0, text: "a", translation: "  hi  " } as unknown as SyncedLine)).toBe("hi");
    expect(readTranslationText({ time_ms: 0, text: "a", translation: "   " } as unknown as SyncedLine)).toBeNull();
    expect(readTranslationText({ time_ms: 0, text: "a", translation: 99 } as unknown as SyncedLine)).toBeNull();
    expect(buildLyricLineKey(1000, "", 2)).toBe("1000--2");
    expect(buildLyricLineKey(1000, "123456789012345", 3)).toBe("1000-123456789012-3");
  });
});

describe("soundtrackUtils gap coverage", () => {
  it("normalizes profiles, sorts/filters games, and updates profile fields", () => {
    expect(normalizeProfiles(null)).toEqual({});
    expect(normalizeProfiles("bad")).toEqual({});

    const wrapped = normalizeProfiles({
      profiles: {
        "10": { playlists: [], eq_custom_bands: [1, 2], volume_override: 50, ducking_override: false, eq_preset: "bass", ducking_level_override: 20 },
        "11": { playlists: [] },
        "12": { notPlaylists: true },
        "13": null,
      },
    });
    expect(Object.keys(wrapped)).toEqual(["10", "11"]);
    expect(wrapped["10"].eq_custom_bands).toEqual([1, 2]);
    expect(wrapped["11"].volume_override).toBeNull();
    expect(wrapped["11"].eq_custom_bands).toBeNull();

    const flat = normalizeProfiles({ profiles: "invalid", "20": { playlists: [] } });
    expect(Object.keys(flat)).toEqual(["20"]);

    const games: InstalledGame[] = [
      { app_id: 3, name: "Zeta" },
      { app_id: 1, name: "Alpha" },
      { app_id: 2, name: "Beta", is_running: true },
      { app_id: 4, name: "Gamma" },
    ];
    expect(sortGames(games, { "1": defaultProfile(games[1]) }, 4).map((g) => g.app_id)).toEqual([2, 4, 1, 3]);
    expect(sortGames(games, {}).map((g) => g.app_id)).toEqual([2, 1, 4, 3]);
    expect(filterGames(games, "   ")).toBe(games);
    expect(filterGames(games, "be").map((g) => g.app_id)).toEqual([2]);

    const base = defaultProfile({ app_id: 1, name: "Alpha" });
    expect(addPlaylist(base, { uri: "", name: "Empty" })).toBe(base);
    const withP1 = addPlaylist(base, { uri: "spotify:playlist:1", name: "One" });
    expect(addPlaylist(withP1, { uri: "spotify:playlist:1", name: "Dup" })).toBe(withP1);
    expect(removePlaylist(withP1, "spotify:playlist:1").playlists).toEqual([]);
    expect(setMode(base, "rotation").mode).toBe("rotation");
    expect(setVolumeOverride(base, null).volume_override).toBeNull();
    expect(setVolumeOverride(base, 140).volume_override).toBe(100);
    expect(setVolumeOverride(base, -5).volume_override).toBe(0);
    expect(setDuckingOverride(base, false).ducking_override).toBe(false);
    expect(setEqPreset(base, "global").eq_preset).toBeNull();
    expect(setEqPreset(base, null).eq_preset).toBeNull();
    expect(setEqPreset(base, "vocal").eq_preset).toBe("vocal");
    expect(setEqCustomBands(base, null).eq_custom_bands).toBeNull();
    expect(setEqCustomBands(base, [-20, 20, Number.NaN, 1.236])).toMatchObject({
      eq_custom_bands: [-12, 12, 0, 1.24, 0, 0, 0, 0, 0, 0],
    });
    expect(setDuckingLevelOverride(base, null).ducking_level_override).toBeNull();
    expect(setDuckingLevelOverride(base, 120).ducking_level_override).toBe(95);
    expect(setDuckingLevelOverride(base, -10).ducking_level_override).toBe(0);
  });

  it("formats subtitles across all override combinations and normalizes picker selections", () => {
    const empty = defaultProfile({ app_id: 1, name: "A" });
    expect(formatGameProfileSubtitle(empty)).toBe("No soundtrack or audio overrides configured");

    const audioOnly: SoundtrackProfile = {
      ...empty,
      eq_preset: "mystery" as unknown as SoundtrackProfile["eq_preset"],
      volume_override: 80,
      ducking_override: false,
    };
    expect(formatGameProfileSubtitle(audioOnly)).toBe("Audio profile only • EQ: mystery • Vol: 80% • Duck: Off");

    const singleWithDuck: SoundtrackProfile = {
      ...empty,
      playlists: [{ uri: "u1", name: "P1" }],
      eq_preset: "bass",
      ducking_level_override: 35,
    };
    expect(formatGameProfileSubtitle(singleWithDuck)).toBe("1 linked soundtrack • EQ: Bass Boost • Duck: 35%");

    const plural: SoundtrackProfile = {
      ...empty,
      playlists: [
        { uri: "u1", name: "P1" },
        { uri: "u2", name: "P2" },
      ],
    };
    expect(formatGameProfileSubtitle(plural)).toBe("2 linked soundtracks");

    expect(toSelection(null)).toEqual({ uri: "", name: "", image: undefined });
    expect(toSelection({ uri: "spotify:playlist:9", name: "N", image_url: "http://img" })).toEqual({
      uri: "spotify:playlist:9",
      name: "N",
      image: "http://img",
    });
    expect(toSelection({ id: "a1", artist: "Artist", name: "Alb", artwork_url: "http://art" })).toEqual({
      uri: "spotify:album:a1",
      name: "Alb",
      image: "http://art",
    });
    expect(toSelection({ id: "a2", type: "album", name: "Alb2", image: "http://i" })).toEqual({
      uri: "spotify:album:a2",
      name: "Alb2",
      image: "http://i",
    });
    expect(toSelection({ id: "p1", name: "Pl", image: "" })).toEqual({
      uri: "spotify:playlist:p1",
      name: "Pl",
      image: undefined,
    });
    expect(toSelection({ name: "NoId" })).toEqual({ uri: "", name: "NoId", image: undefined });
  });
});

describe("GameEqModal gap coverage", () => {
  it("resolves fallback bands, handles acp5x filtering, button focus/blur, and overlay auto-mute override", () => {
    const seed = [1, 2, 0, 0, 0, 0, 0, 0, 0, -1];
    expect(resolveInitialModalBands([1, 2], seed)).toEqual(seed);
    expect(resolveInitialModalBands(null, [1])).toEqual([...EQ_PRESET_CURVES.flat]);

    const onOverride = vi.fn();
    render(
      <GameEqModal
        gameName="Hades"
        hasAcp5x={false}
        autoMuteOverlayOverride={null}
        onAutoMuteOverlayOverrideChange={onOverride}
        onSave={vi.fn()}
      />,
    );
    expect(screen.queryByText("Deck Speakers")).toBeNull();
    const overrideBar = screen.getByTestId("game-eq-overlay-auto-mute-override");
    const opts = Array.from(overrideBar.querySelectorAll('[data-decky-ui="Focusable"]'));
    clickRow(opts[2]);
    expect(onOverride).toHaveBeenLastCalledWith(true);
    clickRow(opts[3]);
    expect(onOverride).toHaveBeenLastCalledWith(false);
    clickRow(opts[1]);
    expect(onOverride).toHaveBeenLastCalledWith(null);

    const closeBtn = screen.getByLabelText("Close");
    const saveBtn = screen.getByText("Save Game EQ");
    const resetBtn = screen.getByText("Reset to Flat");
    const discardBtn = screen.getByText("Discard Changes");
    fireEvent.focus(closeBtn);
    fireEvent.focus(saveBtn);
    fireEvent.blur(closeBtn);
    fireEvent.blur(saveBtn);
    fireEvent.focus(resetBtn);
    fireEvent.blur(resetBtn);
    fireEvent.focus(discardBtn);
    fireEvent.blur(discardBtn);
  });

  it("handles preview errors (ok:false and reject), throwing/rejecting onSave, running-game save, and discard dedupe", async () => {
    const showToast = vi.fn();
    const onClose = vi.fn();
    mocks.getRpc("previewEqBands").mockResolvedValueOnce({ ok: false });
    const { rerender } = render(
      <GameEqModal
        gameName="Celeste"
        isRunningGame={true}
        showToast={showToast}
        onSave={() => {
          throw new Error("boom");
        }}
        onClose={onClose}
      />,
    );
    clickRow(screen.getByText("Bass Boost").closest('[data-decky-ui="Focusable"]') as HTMLElement);
    await waitFor(() => expect(screen.getByRole("alert")).toBeTruthy());
    expect(showToast).toHaveBeenCalledTimes(1);

    mocks.getRpc("previewEqBands").mockRejectedValueOnce(new Error("net"));
    clickRow(screen.getByText("Vocal Clarity").closest('[data-decky-ui="Focusable"]') as HTMLElement);
    await waitFor(() => expect(showToast).toHaveBeenCalledTimes(2));

    // Sync throwing save clears preview even when running
    fireEvent.click(screen.getAllByText("Save Game EQ").at(-1)!);
    expect(mocks.getRpc("clearEqPreview")).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);

    // Async rejecting save clears preview (fresh mount so clearedRef starts false)
    mocks.getRpc("clearEqPreview").mockClear();
    const onCloseAsync = vi.fn();
    const { unmount: unmountAsync } = render(
      <GameEqModal
        gameName="Celeste"
        isRunningGame={true}
        onSave={() => Promise.reject(new Error("async fail"))}
        onClose={onCloseAsync}
      />,
    );
    await act(async () => {
      fireEvent.click(screen.getAllByText("Save Game EQ").at(-1) as HTMLElement);
    });
    expect(mocks.getRpc("clearEqPreview")).toHaveBeenCalledTimes(1);
    expect(onCloseAsync).toHaveBeenCalledTimes(1);
    unmountAsync();
    void rerender;

    // Running game successful save does NOT clear preview; discard twice only clears once
    mocks.getRpc("clearEqPreview").mockClear();
    const onClose2 = vi.fn();
    const { unmount } = render(
      <GameEqModal gameName="DOOM" isRunningGame={true} onSave={() => ({ ok: true })} onClose={onClose2} />,
    );
    fireEvent.click(screen.getAllByText("Save Game EQ").at(-1)!);
    expect(mocks.getRpc("clearEqPreview")).not.toHaveBeenCalled();
    unmount();
    expect(mocks.getRpc("clearEqPreview")).not.toHaveBeenCalled();

    mocks.getRpc("clearEqPreview").mockRejectedValueOnce(new Error("clear fail"));
    const { unmount: unmount2 } = render(<GameEqModal gameName="DOOM" onSave={vi.fn()} onClose={vi.fn()} />);
    fireEvent.click(screen.getAllByText("Discard Changes").at(-1)!);
    fireEvent.click(screen.getAllByLabelText("Close").at(-1)!);
    expect(mocks.getRpc("clearEqPreview")).toHaveBeenCalledTimes(1);
    unmount2();
  });

  it("restores focus on close and unmount both with and without requestAnimationFrame", () => {
    const target = document.createElement("button");
    const focusSpy = vi.spyOn(target, "focus");
    const afterClose = vi.fn();
    const origRaf = globalThis.requestAnimationFrame;
    const origCancel = globalThis.cancelAnimationFrame;

    Object.defineProperty(globalThis, "requestAnimationFrame", {
      configurable: true,
      writable: true,
      value: ((cb: FrameRequestCallback) => {
        cb(0);
        return 1;
      }) as typeof requestAnimationFrame,
    });
    Object.defineProperty(globalThis, "cancelAnimationFrame", {
      configurable: true,
      writable: true,
      value: vi.fn(),
    });

    const { rerender, unmount } = render(
      <GameEqModal
        isOpen={true}
        gameName="FocusTest"
        returnFocusTarget={target}
        onAfterCloseRestoreFocus={afterClose}
        onSave={vi.fn()}
      />,
    );
    rerender(
      <GameEqModal
        isOpen={false}
        gameName="FocusTest"
        returnFocusTarget={target}
        onAfterCloseRestoreFocus={afterClose}
        onSave={vi.fn()}
      />,
    );
    expect(focusSpy).toHaveBeenCalled();
    expect(afterClose).toHaveBeenCalledTimes(1);

    // Without requestAnimationFrame (sync restore on close & unmount)
    Object.defineProperty(globalThis, "requestAnimationFrame", { value: undefined, configurable: true, writable: true });
    Object.defineProperty(globalThis, "cancelAnimationFrame", { value: undefined, configurable: true, writable: true });
    const { unmount: unmountNoRaf } = render(
      <GameEqModal
        isOpen={true}
        gameName="NoRaf"
        returnFocusTarget={target}
        onAfterCloseRestoreFocus={afterClose}
        onSave={vi.fn()}
      />,
    );
    unmountNoRaf();
    expect(afterClose).toHaveBeenCalledTimes(2);

    Object.defineProperty(globalThis, "requestAnimationFrame", { value: origRaf, configurable: true, writable: true });
    Object.defineProperty(globalThis, "cancelAnimationFrame", { value: origCancel, configurable: true, writable: true });
    unmount();
  });
});

describe("LyricsTab gap coverage", () => {
  it("renders karaoke words, translations, romanization, clockController sync, and uncontrolled toggles", async () => {
    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const onSeek = vi.fn();
    const listenerSet = new Set<() => void>();
    const clock = {
      positionMs: 1250,
      subscribe: (cb: () => void) => {
        listenerSet.add(cb);
        return () => listenerSet.delete(cb);
      },
    };
    const synced: SyncedLine[] = [
      {
        time_ms: 1000,
        text: "Hello world",
        romanized: "helo warudo",
        words: [
          { start_ms: 1000, duration_ms: 200, text: "Hel" },
          { start_ms: 1200, duration_ms: 200, text: "lo" },
          { start_ms: 1400, duration_ms: 200, text: "!" },
        ],
        translation: "Hola mundo",
      } as unknown as SyncedLine,
      { time_ms: 4000, text: "Second line", romanized: "daini", translation: "Segunda" } as unknown as SyncedLine,
    ];
    const onNext = vi.fn().mockRejectedValueOnce(new Error("next fail"));
    const onSelect = vi.fn().mockResolvedValueOnce(undefined);
    mocks.getRpc("setSetting").mockRejectedValueOnce(new Error("setting fail"));

    const { rerender } = render(
      <LyricsTab
        trackName="Song"
        artistName="Artist"
        lyricsSource="LRCLIB"
        lyricsCached={true}
        travelModeEnabled={true}
        loadingLyrics={false}
        syncedLyrics={synced}
        currentLineIndex={0}
        clockController={clock}
        trackOffsetMs={-500}
        sinkLatencyOffsetMs={999}
        romanizeEnabled={true}
        romanizeDisplayStyle="dual"
        featureStatuses={[{ id: "romanize", status: "active" } as unknown as never]}
        handleNextLyricsSource={onNext}
        onSelectLyricsSource={onSelect}
        onSeekPlayback={onSeek}
      />,
    );

    expect(screen.getByTestId("lyrics-offline-pill")).toBeTruthy();
    expect(screen.getAllByText("-0.5s").length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText("Source: LRCLIB (Cached)")).toBeTruthy();
    expect(screen.getAllByTestId("klyric-word")).toHaveLength(3);

    // Uncontrolled karaoke & translation toggles invoke rpcClient.setSetting
    clickRow(screen.getByTestId("lyrics-translation-toggle"));
    expect(mocks.getRpc("setSetting")).toHaveBeenCalledWith("lyrics_translation_enabled", true);
    expect(screen.getAllByTestId("tlyric-line")).toHaveLength(2);

    clickRow(screen.getByTestId("lyrics-karaoke-toggle"));
    expect(mocks.getRpc("setSetting")).toHaveBeenCalledWith("lyrics_karaoke_enabled", false);

    // Seek uses clamped sink latency (+500) + trackOffsetMs (-500)
    clickRow(screen.getByText("Second line").closest('[data-decky-ui="Focusable"]') as HTMLElement);
    expect(onSeek).toHaveBeenCalledWith(4000);

    // Abortable actions: error logs console.error; selecting source aborts previous
    clickRow(screen.getByText("Try Next Source").closest('[data-decky-ui="Focusable"]') as HTMLElement);
    await waitFor(() => expect(consoleSpy).toHaveBeenCalled());
    clickRow(screen.getByText("NetEase").closest('[data-decky-ui="Focusable"]') as HTMLElement);
    expect(onSelect).toHaveBeenCalledWith(2, "NetEase");

    // Romanized only without translation + positive offset + loading skeleton + plain lyrics states
    rerender(
      <LyricsTab
        trackName="Song"
        artistName="Artist"
        loadingLyrics={true}
        syncedLyrics={[]}
        currentLineIndex={-1}
        trackOffsetMs={1000}
        handleNextLyricsSource={vi.fn()}
        onSeekPlayback={onSeek}
      />,
    );
    expect(screen.getByTestId("skeleton-lyrics")).toBeTruthy();
    expect(screen.getByText("+1.0s")).toBeTruthy();
    expect(screen.getByText("Source: Auto")).toBeTruthy();

    rerender(
      <LyricsTab
        trackName="Song"
        artistName="Artist"
        loadingLyrics={false}
        syncedLyrics={[]}
        plainLyrics={"Line 1\nLine 2"}
        plainRomanizedLines={["R1", "R2"]}
        romanizeEnabled={true}
        romanizeDisplayStyle="romanized_only"
        featureStatuses={[{ id: "romanize", status: "active" } as unknown as never]}
        currentLineIndex={-1}
        handleNextLyricsSource={vi.fn()}
        onSeekPlayback={onSeek}
      />,
    );
    expect(screen.getByText("R1")).toBeTruthy();

    rerender(
      <LyricsTab
        loadingLyrics={false}
        syncedLyrics={[]}
        plainLyrics={null}
        currentLineIndex={-1}
        handleNextLyricsSource={vi.fn()}
        onSeekPlayback={onSeek}
      />,
    );
    expect(screen.getByText("No Lyrics Available")).toBeTruthy();
  });
});

describe("LocalTrackList gap coverage", () => {
  it("normalizes folders and emits toasts with fallback and swallowed errors", () => {
    expect(normalizeFolders(null)).toEqual([]);
    expect(
      normalizeFolders([
        "/music",
        null,
        { path: "   " },
        { path: "/sd/music", is_default: true, exists: false },
      ]),
    ).toEqual([
      { path: "/music", is_default: false, exists: true },
      { path: "/sd/music", is_default: true, exists: false },
    ]);

    const cb = vi.fn();
    emitToast("hi", cb);
    expect(cb).toHaveBeenCalledWith("hi");

    emitToast("decky");
    expect(mocks.toast).toHaveBeenCalledWith({ title: "Deckify", body: "decky", duration: 3000 });

    mocks.toast.mockImplementationOnce(() => {
      throw new Error("no toast");
    });
    expect(() => emitToast("safe")).not.toThrow();
  });

  it("renders LocalTrackActionModal with fallback artist and reveal path box", () => {
    const onPlayNext = vi.fn();
    const onRevealPath = vi.fn();
    const onRefreshMetadata = vi.fn();
    const onClose = vi.fn();
    render(
      <LocalTrackActionModal
        track={{ path: "/home/deck/Music/Synth/track.flac", title: "", artist: "" }}
        showPathInfo={true}
        onClose={onClose}
        onPlayNext={onPlayNext}
        onRevealPath={onRevealPath}
        onRefreshMetadata={onRefreshMetadata}
      />,
    );
    expect(screen.getByTestId("local-track-reveal-path-box").textContent).toContain("/home/deck/Music/Synth/track.flac");
    expect(screen.getByText("Synth")).toBeTruthy();
    clickRow(screen.getByTestId("local-action-play-next-btn"));
    clickRow(screen.getByTestId("local-action-reveal-path-btn"));
    clickRow(screen.getByTestId("local-action-refresh-meta-btn"));
    clickRow(screen.getByTestId("local-action-close-btn"));
    expect(onPlayNext).toHaveBeenCalledTimes(1);
    expect(onRevealPath).toHaveBeenCalledTimes(1);
    expect(onRefreshMetadata).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("exercises LocalMusicFoldersCard add, remove, scan, validation, and error branches", async () => {
    const showToast = vi.fn();
    mocks.getRpc("getLocalLibrary").mockResolvedValue({
      ok: true,
      folders: [
        { path: "/home/deck/Music", is_default: true, exists: true },
        { path: "/sd/Missing", is_default: false, exists: false },
      ],
    });

    render(<LocalMusicFoldersCard showToast={showToast} />);
    await waitFor(() => expect(screen.getByTestId("local-folder-default-row")).toBeTruthy());
    expect(screen.getByTestId("local-folder-extra-row")).toBeTruthy();

    const input = screen.getByTestId("local-folder-input") as HTMLInputElement;
    const addBtn = screen.getByTestId("local-folder-add-btn");

    // Empty & duplicate validation
    clickRow(addBtn);
    await waitFor(() => expect(screen.getByText("Enter a valid folder path.")).toBeTruthy());
    fireEvent.change(input, { target: { value: "/home/deck/Music" } });
    clickRow(addBtn);
    await waitFor(() => expect(screen.getByText("Folder is already configured.")).toBeTruthy());

    // Add ok:false without error string, then reject non-Error, then ok:true without folders
    mocks.getRpc("addLocalMusicFolder").mockResolvedValueOnce({ ok: false });
    fireEvent.change(input, { target: { value: "/new/path" } });
    clickRow(addBtn);
    await waitFor(() => expect(screen.getByText("Could not add folder.")).toBeTruthy());

    mocks.getRpc("addLocalMusicFolder").mockRejectedValueOnce("string add err");
    clickRow(addBtn);
    await waitFor(() => expect(screen.getByText("string add err")).toBeTruthy());

    mocks.getRpc("addLocalMusicFolder").mockResolvedValueOnce({ ok: true });
    clickRow(addBtn);
    await waitFor(() => expect(input.value).toBe(""));

    // Remove modal cancel + confirm ok:false + confirm reject non-Error
    clickRow(screen.getByTestId("local-folder-remove-btn"));
    clickRow(screen.getByTestId("local-folder-remove-cancel-btn"));
    expect(screen.queryByTestId("local-folder-remove-modal")).toBeNull();

    mocks.getRpc("removeLocalMusicFolder").mockResolvedValueOnce({ ok: false });
    clickRow(screen.getByTestId("local-folder-remove-btn"));
    clickRow(screen.getByTestId("local-folder-remove-confirm-btn"));
    await waitFor(() => expect(showToast).toHaveBeenCalledWith("Could not remove folder."));

    mocks.getRpc("removeLocalMusicFolder").mockRejectedValueOnce("rm err");
    clickRow(screen.getByTestId("local-folder-remove-btn"));
    clickRow(screen.getByTestId("local-folder-remove-confirm-btn"));
    await waitFor(() => expect(showToast).toHaveBeenCalledWith("rm err"));

    // Scan ok:false and reject
    mocks.getRpc("scanLocalMusic").mockResolvedValueOnce({ ok: false });
    clickRow(screen.getByTestId("local-folders-scan-btn"));
    await waitFor(() => expect(showToast).toHaveBeenCalledTimes(3));

    mocks.getRpc("scanLocalMusic").mockRejectedValueOnce(new Error("scan fail"));
    clickRow(screen.getByTestId("local-folders-scan-btn"));
    await waitFor(() => expect(showToast).toHaveBeenCalledTimes(4));
  });
});
