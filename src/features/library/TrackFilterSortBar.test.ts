import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@decky/ui", () => ({
  Focusable: ({ children, ...props }: any) => ({ type: "Focusable", props: { children, ...props } }),
  TextField: (props: any) => ({ type: "TextField", props }),
  Dropdown: (props: any) => ({ type: "Dropdown", props }),
}));

vi.mock("../../shared/components/InteractiveRow", () => ({
  InteractiveRow: ({ children, ...props }: any) => ({ type: "InteractiveRow", props: { children, ...props } }),
}));

vi.mock("react/jsx-dev-runtime", () => ({
  Fragment: "Fragment",
  jsxDEV: (type: any, props: any, key: any) => ({
    type,
    props: { ...props, ...(key !== undefined ? { key } : {}) },
  }),
}));

vi.mock("react/jsx-runtime", () => ({
  Fragment: "Fragment",
  jsx: (type: any, props: any, key: any) => ({
    type,
    props: { ...props, ...(key !== undefined ? { key } : {}) },
  }),
  jsxs: (type: any, props: any, key: any) => ({
    type,
    props: { ...props, ...(key !== undefined ? { key } : {}) },
  }),
}));

vi.mock("react", () => ({
  useSyncExternalStore: <T,>(_subscribe: unknown, getSnapshot: () => T) => getSnapshot(),
  useState: (init: unknown) => [typeof init === "function" ? (init as () => unknown)() : init, vi.fn()],
  useEffect: () => {},
  useRef: (init: any) => ({ current: init }),
}));

import { TextField } from "@decky/ui";
import { TrackItem } from "../../contracts/types";
import { setUiLanguage } from "../../i18n";
import {
  AudioFeaturesEntry,
  DEFAULT_AUDIO_FILTER,
  TrackFilterSortBar,
  filterAndSortTracks,
  getSessionTrackSort,
  isAudioFilterActive,
  resetSessionTrackSort,
  setSessionTrackSort,
} from "../../shared/components/TrackFilterSortBar";

const SAMPLE_TRACKS: TrackItem[] = [
  {
    id: "t1",
    uri: "spotify:track:t1",
    name: "Charlie",
    artist: "Zebra Band",
    album: "Midnight",
    duration_ms: 210000,
    added_at: "2026-01-03T12:00:00Z",
    is_liked: true,
  },
  {
    id: "t2",
    uri: "spotify:track:t2",
    name: "Alpha",
    artist: "Beta Duo",
    album: "Sunrise",
    duration_ms: 150000,
    added_at: "2026-01-01T12:00:00Z",
    is_liked: false,
  },
  {
    id: "t3",
    uri: "spotify:track:t3",
    name: "Bravo",
    artist: "Alpha Crew",
    album: "Noon",
    duration_ms: 300000,
    added_at: "2026-01-02T12:00:00Z",
    is_liked: true,
  },
];

const SAMPLE_FEATURES: Record<string, AudioFeaturesEntry> = {
  t1: { bpm: 128, energy: 0.8 },
  t2: { bpm: 92, energy: 0.35 },
  // t3 intentionally uncached to test partial cache coverage
};

function findNodes(tree: any, predicate: (node: any) => boolean, results: any[] = []): any[] {
  if (!tree) return results;
  if (Array.isArray(tree)) {
    for (const child of tree) findNodes(child, predicate, results);
    return results;
  }
  if (predicate(tree)) results.push(tree);
  if (tree.props?.children) findNodes(tree.props.children, predicate, results);
  return results;
}

describe("TrackFilterSortBar helpers (LIB-02 / D-06 / D-07)", () => {
  beforeEach(() => {
    resetSessionTrackSort();
    setUiLanguage("en");
  });

  it("filters client-side by title, artist, album, and liked meta filter", () => {
    expect(filterAndSortTracks(SAMPLE_TRACKS, { query: "alpha" }).map((t) => t.id)).toEqual(["t2", "t3"]);
    expect(filterAndSortTracks(SAMPLE_TRACKS, { query: "MIDNIGHT" }).map((t) => t.id)).toEqual(["t1"]);
    expect(filterAndSortTracks(SAMPLE_TRACKS, { query: "beta" }).map((t) => t.id)).toEqual(["t2"]);
    expect(filterAndSortTracks(SAMPLE_TRACKS, { metaFilter: "liked" }).map((t) => t.id)).toEqual(["t1", "t3"]);
    expect(filterAndSortTracks(SAMPLE_TRACKS, { query: "no-match-xyz" })).toEqual([]);
  });

  it("sorts by all 5 modes in both asc and desc order", () => {
    // Default / custom preserves input order regardless of direction
    expect(filterAndSortTracks(SAMPLE_TRACKS, { sortBy: "custom", sortDir: "asc" }).map((t) => t.id)).toEqual([
      "t1",
      "t2",
      "t3",
    ]);
    expect(filterAndSortTracks(SAMPLE_TRACKS, { sortBy: "custom", sortDir: "desc" }).map((t) => t.id)).toEqual([
      "t1",
      "t2",
      "t3",
    ]);

    // Title
    expect(filterAndSortTracks(SAMPLE_TRACKS, { sortBy: "title", sortDir: "asc" }).map((t) => t.id)).toEqual([
      "t2",
      "t3",
      "t1",
    ]);
    expect(filterAndSortTracks(SAMPLE_TRACKS, { sortBy: "title", sortDir: "desc" }).map((t) => t.id)).toEqual([
      "t1",
      "t3",
      "t2",
    ]);

    // Artist
    expect(filterAndSortTracks(SAMPLE_TRACKS, { sortBy: "artist", sortDir: "asc" }).map((t) => t.id)).toEqual([
      "t3",
      "t2",
      "t1",
    ]);
    expect(filterAndSortTracks(SAMPLE_TRACKS, { sortBy: "artist", sortDir: "desc" }).map((t) => t.id)).toEqual([
      "t1",
      "t2",
      "t3",
    ]);

    // Date Added
    expect(filterAndSortTracks(SAMPLE_TRACKS, { sortBy: "added_at", sortDir: "asc" }).map((t) => t.id)).toEqual([
      "t2",
      "t3",
      "t1",
    ]);
    expect(filterAndSortTracks(SAMPLE_TRACKS, { sortBy: "added_at", sortDir: "desc" }).map((t) => t.id)).toEqual([
      "t1",
      "t3",
      "t2",
    ]);

    // Duration
    expect(filterAndSortTracks(SAMPLE_TRACKS, { sortBy: "duration", sortDir: "asc" }).map((t) => t.id)).toEqual([
      "t2",
      "t1",
      "t3",
    ]);
    expect(filterAndSortTracks(SAMPLE_TRACKS, { sortBy: "duration", sortDir: "desc" }).map((t) => t.id)).toEqual([
      "t3",
      "t1",
      "t2",
    ]);
  });

  it("persists sort field and direction in session memory across playlist switches (D-07)", () => {
    expect(getSessionTrackSort()).toEqual({ sortBy: "custom", sortDir: "asc" });
    setSessionTrackSort({ sortBy: "duration", sortDir: "desc" });
    expect(getSessionTrackSort()).toEqual({ sortBy: "duration", sortDir: "desc" });
    setSessionTrackSort({ sortDir: "asc" });
    expect(getSessionTrackSort()).toEqual({ sortBy: "duration", sortDir: "asc" });
  });

  it("keeps uncached tracks when audio filter is default, excludes them only when constrained", () => {
    expect(isAudioFilterActive(DEFAULT_AUDIO_FILTER)).toBe(false);
    expect(
      filterAndSortTracks(SAMPLE_TRACKS, {
        audioFilter: DEFAULT_AUDIO_FILTER,
        featuresById: SAMPLE_FEATURES,
      }).map((t) => t.id),
    ).toEqual(["t1", "t2", "t3"]);

    const bpmFilter = { ...DEFAULT_AUDIO_FILTER, bpmMin: 110, bpmMax: 140 };
    expect(isAudioFilterActive(bpmFilter)).toBe(true);
    expect(
      filterAndSortTracks(SAMPLE_TRACKS, {
        audioFilter: bpmFilter,
        featuresById: SAMPLE_FEATURES,
      }).map((t) => t.id),
    ).toEqual(["t1"]);

    const energyFilter = { ...DEFAULT_AUDIO_FILTER, energyMin: 20, energyMax: 50 };
    expect(
      filterAndSortTracks(SAMPLE_TRACKS, {
        audioFilter: energyFilter,
        featuresById: SAMPLE_FEATURES,
      }).map((t) => t.id),
    ).toEqual(["t2"]);
  });

  it("renders flow-children='horizontal', no autoFocus, clear button, sort controls, and active filter dot", () => {
    const onQueryChange = vi.fn();
    const onSortByChange = vi.fn();
    const onSortDirToggle = vi.fn();
    const onOpenAudioFilter = vi.fn();

    const tree: any = TrackFilterSortBar({
      query: "char",
      onQueryChange,
      sortBy: "title",
      sortDir: "desc",
      onSortByChange,
      onSortDirToggle,
      onOpenAudioFilter,
      audioFilterActive: true,
    });

    expect(tree.props["flow-children"]).toBe("horizontal");
    const inputs = findNodes(tree, (n) => n.type === TextField);
    expect(inputs).toHaveLength(1);
    expect(inputs[0].props.autoFocus).toBeUndefined();

    const clearBtn = findNodes(tree, (n) => n.props?.["data-testid"] === "playlist-search-clear-btn")[0];
    expect(clearBtn).toBeDefined();
    clearBtn.props.onClick();
    expect(onQueryChange).toHaveBeenCalledWith("");

    const sortDirBtn = findNodes(tree, (n) => n.props?.["data-testid"] === "playlist-sort-dir-btn")[0];
    expect(sortDirBtn).toBeDefined();
    expect(sortDirBtn.props["aria-label"]).toBe("Descending");
    sortDirBtn.props.onClick();
    expect(onSortDirToggle).toHaveBeenCalledTimes(1);

    const filterDot = findNodes(tree, (n) => n.props?.["data-testid"] === "playlist-audio-filter-dot")[0];
    expect(filterDot).toBeDefined();
  });
});
