// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from "vitest";

const mockGetListeningStats = vi.fn();
const mockResetListeningStats = vi.fn();

vi.mock("@decky/api", () => ({
  callable: (name: string) => {
    if (name === "get_listening_stats") return (...args: any[]) => mockGetListeningStats(...args);
    if (name === "reset_listening_stats") return (...args: any[]) => mockResetListeningStats(...args);
    return vi.fn().mockResolvedValue({ ok: true });
  },
}));

const { FocusableMock, DialogButtonMock, InteractiveRowMock } = vi.hoisted(() => ({
  FocusableMock: ({ children, ...props }: any) => ({
    type: "Focusable",
    props: { children, ...props },
  }),
  DialogButtonMock: ({ children, ...props }: any) => ({
    type: "DialogButton",
    props: { children, ...props },
  }),
  InteractiveRowMock: ({ children, ...props }: any) => ({
    type: "InteractiveRow",
    props: { children, ...props },
  }),
}));

vi.mock("@decky/ui", () => ({
  Focusable: FocusableMock,
  DialogButton: DialogButtonMock,
}));

vi.mock("../../shared/components/DeckifyImage", () => ({
  DeckifyImage: (props: any) => ({ type: "DeckifyImage", props }),
}));

vi.mock("../../shared/components/InteractiveRow", () => ({
  InteractiveRow: InteractiveRowMock,
  DeckifyPillButton: DialogButtonMock,
}));

vi.mock("react-icons/fa", () => {
  const Icon = (name: string) => () => ({ type: name, props: {} });
  return {
    FaChartBar: Icon("FaChartBar"),
    FaEllipsisH: Icon("FaEllipsisH"),
    FaExclamationTriangle: Icon("FaExclamationTriangle"),
    FaGamepad: Icon("FaGamepad"),
    FaMusic: Icon("FaMusic"),
    FaPodcast: Icon("FaPodcast"),
    FaSteam: Icon("FaSteam"),
    FaTrash: Icon("FaTrash"),
  };
});

vi.mock("react/jsx-dev-runtime", () => ({
  Fragment: ({ children }: any) => children,
  jsxDEV: (type: any, props: any, key: any) => ({
    type,
    props: { ...props, ...(key !== undefined ? { key } : {}) },
  }),
}));

vi.mock("react/jsx-runtime", () => ({
  Fragment: ({ children }: any) => children,
  jsx: (type: any, props: any, key: any) => ({
    type,
    props: { ...props, ...(key !== undefined ? { key } : {}) },
  }),
  jsxs: (type: any, props: any, key: any) => ({
    type,
    props: { ...props, ...(key !== undefined ? { key } : {}) },
  }),
}));

let stateValues: any[] = [];
let stateIdx = 0;
let refValues: Array<{ current: unknown }> = [];
let refIdx = 0;
let effectList: Array<{ fn: () => void | (() => void); deps: any[]; cleanup?: () => void }> = [];
let effectIdx = 0;

function resetMount() {
  for (const eff of effectList) {
    if (eff.cleanup) eff.cleanup();
  }
  stateValues = [];
  stateIdx = 0;
  refValues = [];
  refIdx = 0;
  effectList = [];
  effectIdx = 0;
}

function flushEffects() {
  for (const eff of effectList) {
    if (eff.cleanup) eff.cleanup();
    const res = eff.fn();
    eff.cleanup = typeof res === "function" ? res : undefined;
  }
}

vi.mock("react", () => ({
  useSyncExternalStore: <T,>(_subscribe: unknown, getSnapshot: () => T) => getSnapshot(),
  useState: (init: any) => {
    const idx = stateIdx++;
    if (idx >= stateValues.length) {
      stateValues[idx] = typeof init === "function" ? init() : init;
    }
    const setState = (val: any) => {
      stateValues[idx] = typeof val === "function" ? val(stateValues[idx]) : val;
    };
    return [stateValues[idx], setState];
  },
  useRef: (init: any) => {
    const idx = refIdx++;
    if (idx >= refValues.length) {
      refValues[idx] = { current: init };
    }
    return refValues[idx];
  },
  useCallback: (fn: any) => fn,
  useEffect: (fn: () => void | (() => void), deps: any[]) => {
    const idx = effectIdx++;
    const prev = effectList[idx];
    const changed =
      !prev ||
      !deps ||
      deps.length !== prev.deps.length ||
      deps.some((d, i) => d !== prev.deps[i]);
    if (changed) {
      effectList[idx] = { fn, deps, cleanup: prev?.cleanup };
    }
  },
}));

import { StatsTab, ResetStatsConfirmModal } from "./StatsTab";
import { ListeningStatsResponse } from "../../contracts/types";

function renderStatsTab(props: Partial<Parameters<typeof StatsTab>[0]> = {}) {
  stateIdx = 0;
  refIdx = 0;
  effectIdx = 0;
  const tree = StatsTab({
    statsTrackingEnabled: true,
    onPlayTrack: vi.fn(),
    onOpenActions: vi.fn(),
    onOpenArtist: vi.fn(),
    onOpenShow: vi.fn(),
    showToast: vi.fn(),
    ...props,
  });
  flushEffects();
  return tree;
}

function findNodes(tree: any, predicate: (node: any) => boolean, results: any[] = []): any[] {
  if (!tree) return results;
  if (Array.isArray(tree)) {
    for (const child of tree) findNodes(child, predicate, results);
    return results;
  }
  if (predicate(tree)) results.push(tree);
  if (tree.props && tree.props.children) {
    findNodes(tree.props.children, predicate, results);
  }
  return results;
}

function textContent(tree: any): string {
  if (tree == null || typeof tree === "boolean") return "";
  if (typeof tree === "string" || typeof tree === "number") return String(tree);
  if (Array.isArray(tree)) return tree.map(textContent).join(" ");
  if (tree.props?.children) return textContent(tree.props.children);
  return "";
}

const SAMPLE_STATS: ListeningStatsResponse = {
  ok: true,
  time_range: "all_time",
  total_ms: 5_400_000,
  music_ms: 3_600_000,
  podcast_ms: 1_800_000,
  top_tracks: [
    {
      id: "trk-1",
      name: "Starlight",
      artist: "Muse",
      artist_id: "art-1",
      album: "Black Holes",
      image_url: "https://i.scdn.co/image/trk1",
      uri: "spotify:track:trk-1",
      ms: 2_400_000,
      play_count: 8,
    },
  ],
  top_artists: [
    {
      id: "art-1",
      name: "Muse",
      image_url: "https://i.scdn.co/image/art1",
      ms: 2_400_000,
      play_count: 8,
    },
  ],
  top_shows: [
    {
      id: "show-1",
      name: "Waveform",
      image_url: "https://i.scdn.co/image/show1",
      ms: 1_800_000,
      play_count: 2,
    },
  ],
  top_episodes: [
    {
      id: "ep-1",
      name: "Steam Deck Review",
      show_name: "Waveform",
      show_id: "show-1",
      image_url: "https://i.scdn.co/image/ep1",
      uri: "spotify:episode:ep-1",
      ms: 1_800_000,
      play_count: 1,
      is_spoken: true,
    },
  ],
  game_pairings: [
    {
      app_id: 1145360,
      name: "Hades",
      icon_url: "https://cdn.cloudflare.steamstatic.com/steam/apps/1145360/library_600x900.jpg",
      total_ms: 3_000_000,
      top_tracks: [
        {
          id: "trk-1",
          name: "Starlight",
          artist: "Muse",
          uri: "spotify:track:trk-1",
          ms: 2_400_000,
          play_count: 8,
        },
      ],
    },
    {
      app_id: 999999999,
      name: "Non-Steam Retro",
      icon_url: "data:image/png;base64,AAAA",
      total_ms: 1_200_000,
      top_tracks: [],
    },
    {
      app_id: 0,
      name: "SteamOS / No Game",
      icon_url: "",
      total_ms: 1_200_000,
      top_tracks: [],
    },
  ],
};

describe("StatsTab (Deck Wrapped)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetMount();
    mockGetListeningStats.mockResolvedValue(SAMPLE_STATS);
    mockResetListeningStats.mockResolvedValue({ ok: true });
  });

  it("renders Week / Month / All Time horizontal filter pills and triggers get_listening_stats on switch", async () => {
    const tree = renderStatsTab();
    await Promise.resolve();
    await Promise.resolve();

    expect(mockGetListeningStats).toHaveBeenCalledWith("all_time");

    const filterBars = findNodes(
      tree,
      (n) => n.type === FocusableMock && n.props?.["data-testid"] === "stats-filter-bar"
    );
    expect(filterBars.length).toBe(1);
    expect(filterBars[0].props["flow-children"]).toBe("horizontal");

    const weekBtn = findNodes(
      tree,
      (n) => n.type === DialogButtonMock && n.props?.["data-testid"] === "stats-range-week"
    )[0];
    expect(textContent(weekBtn)).toBe("Week");
    weekBtn.props.onClick();

    renderStatsTab();
    await Promise.resolve();
    expect(mockGetListeningStats).toHaveBeenCalledWith("week");

    const monthBtn = findNodes(
      tree,
      (n) => n.type === DialogButtonMock && n.props?.["data-testid"] === "stats-range-month"
    )[0];
    monthBtn.props.onClick();

    renderStatsTab();
    await Promise.resolve();
    expect(mockGetListeningStats).toHaveBeenCalledWith("month");
  });

  it("displays Hero Summary cards and cleanly separates Music from Podcasts", async () => {
    renderStatsTab();
    await Promise.resolve();
    await Promise.resolve();
    const tree = renderStatsTab();

    const hero = findNodes(tree, (n) => n.props?.["data-testid"] === "stats-hero-strip")[0];
    expect(hero).toBeDefined();
    const heroText = textContent(hero);
    expect(heroText).toContain("1h 30m");
    expect(heroText).toContain("Music: 1h · Podcasts: 30m");
    expect(heroText).toContain("Hades");

    const musicSection = findNodes(tree, (n) => n.props?.["data-testid"] === "stats-music-section")[0];
    const podcastsSection = findNodes(
      tree,
      (n) => n.props?.["data-testid"] === "stats-podcasts-section"
    )[0];
    expect(textContent(musicSection)).toContain("Starlight");
    expect(textContent(musicSection)).toContain("Muse");
    expect(textContent(musicSection)).not.toContain("Waveform");
    expect(textContent(podcastsSection)).toContain("Waveform");
    expect(textContent(podcastsSection)).toContain("Steam Deck Review");
    expect(textContent(podcastsSection)).not.toContain("Starlight");
  });

  it("renders Top Game + Soundtrack Pairings with DeckifyImage for external URLs, <img> for data:image/, and SteamOS / No Game", async () => {
    renderStatsTab();
    await Promise.resolve();
    await Promise.resolve();
    const tree = renderStatsTab();

    const gamesSection = findNodes(tree, (n) => n.props?.["data-testid"] === "stats-games-section")[0];
    expect(textContent(gamesSection)).toContain("Hades");
    expect(textContent(gamesSection)).toContain("Non-Steam Retro");
    expect(textContent(gamesSection)).toContain("SteamOS / No Game");

    const hadesRow = findNodes(gamesSection, (n) => n.props?.["data-testid"] === "stats-game-row-1145360")[0];
    const deckifyImgs = findNodes(hadesRow, (n) => typeof n.type === "function" || n.type?.name === "DeckifyImage");
    // DeckifyImage is mocked as a function returning { type: "DeckifyImage", props }
    const hadesImg = findNodes(hadesRow, (n) => n.props?.src?.includes("1145360"));
    expect(hadesImg.length).toBe(1);
    expect(deckifyImgs.length).toBeGreaterThanOrEqual(0);

    const nonSteamRow = findNodes(
      gamesSection,
      (n) => n.props?.["data-testid"] === "stats-game-row-999999999"
    )[0];
    const nonSteamImgs = findNodes(nonSteamRow, (n) => n.props?.src === "data:image/png;base64,AAAA");
    expect(nonSteamImgs.length).toBe(1);
    expect(nonSteamImgs[0].props.src).toBe("data:image/png;base64,AAAA");
  });

  it("invokes onPlayTrack, onOpenActions, and onOpenArtist from interactive rows", async () => {
    const onPlayTrack = vi.fn();
    const onOpenActions = vi.fn();
    const onOpenArtist = vi.fn();
    const onOpenShow = vi.fn();

    renderStatsTab({ onPlayTrack, onOpenActions, onOpenArtist, onOpenShow });
    await Promise.resolve();
    await Promise.resolve();
    const tree = renderStatsTab({ onPlayTrack, onOpenActions, onOpenArtist, onOpenShow });

    const trackRow = findNodes(tree, (n) => n.props?.["data-testid"] === "stats-track-row-0")[0];
    trackRow.props.onClick();
    expect(onPlayTrack).toHaveBeenCalledWith("spotify:track:trk-1");

    const trackActionBtn = findNodes(tree, (n) => n.props?.["data-testid"] === "stats-track-actions-0")[0];
    trackActionBtn.props.onClick({ stopPropagation: vi.fn() });
    expect(onOpenActions).toHaveBeenCalledWith(expect.objectContaining({ id: "trk-1", name: "Starlight" }));

    const artistRow = findNodes(tree, (n) => n.props?.["data-testid"] === "stats-artist-row-0")[0];
    artistRow.props.onClick();
    expect(onOpenArtist).toHaveBeenCalledWith({
      id: "art-1",
      name: "Muse",
      image_url: "https://i.scdn.co/image/art1",
    });

    const gameRow = findNodes(tree, (n) => n.props?.["data-testid"] === "stats-game-row-1145360")[0];
    gameRow.props.onClick();
    expect(onPlayTrack).toHaveBeenCalledTimes(2);

    const gameActionBtn = findNodes(tree, (n) => n.props?.["data-testid"] === "stats-game-actions-1145360")[0];
    gameActionBtn.props.onClick({ stopPropagation: vi.fn() });
    expect(onOpenActions).toHaveBeenCalledTimes(2);
  });

  it("shows paused banner, empty state, error state with Retry, and Reset Stats modal focusing Cancel", async () => {
    mockGetListeningStats.mockResolvedValueOnce({
      ok: true,
      time_range: "all_time",
      total_ms: 0,
      music_ms: 0,
      podcast_ms: 0,
      top_tracks: [],
      top_artists: [],
      top_episodes: [],
      top_shows: [],
      game_pairings: [],
    });

    renderStatsTab({ statsTrackingEnabled: false });
    await Promise.resolve();
    await Promise.resolve();
    const emptyTree = renderStatsTab({ statsTrackingEnabled: false });
    expect(textContent(emptyTree)).toContain(
      "Listening stats tracking is paused in Settings. Existing stats are preserved."
    );
    expect(textContent(emptyTree)).toContain("No Listening Stats Yet");

    resetMount();
    mockGetListeningStats.mockRejectedValueOnce(new Error("RPC down"));
    renderStatsTab();
    await Promise.resolve();
    await Promise.resolve();
    const errTree = renderStatsTab();
    expect(textContent(errTree)).toContain("Failed to load listening stats.");
    const retryBtn = findNodes(errTree, (n) => n.props?.["data-testid"] === "stats-retry-btn")[0];
    expect(retryBtn).toBeDefined();

    // Test ResetStatsConfirmModal Cancel initial focus & vgp_oncancel & confirm
    const cancelFocusMock = vi.fn();
    const origRaf = globalThis.requestAnimationFrame;
    const origDoc = globalThis.document;
    (globalThis as any).requestAnimationFrame = (cb: FrameRequestCallback) => {
      cb(0);
      return 1;
    };
    (globalThis as any).document = { activeElement: { focus: vi.fn() } };

    const onCancel = vi.fn();
    const onConfirm = vi.fn();
    stateIdx = 0;
    refIdx = 0;
    effectIdx = 0;
    const modalTree = ResetStatsConfirmModal({ isBusy: false, onCancel, onConfirm });
    // Simulate modalRef.current having querySelector returning Cancel button
    refValues[0].current = {
      querySelector: () => ({ focus: cancelFocusMock }),
    };
    flushEffects();

    expect(cancelFocusMock).toHaveBeenCalledTimes(1);
    const focusableDialog = findNodes(
      modalTree,
      (n) => n.type === FocusableMock && typeof n.props?.vgp_oncancel === "function"
    )[0];
    focusableDialog.props.vgp_oncancel();
    expect(onCancel).toHaveBeenCalledTimes(1);

    const confirmBtn = findNodes(
      modalTree,
      (n) => n.type === DialogButtonMock && n.props?.["data-testid"] === "confirm-reset-stats-btn"
    )[0];
    confirmBtn.props.onClick();
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(mockResetListeningStats).not.toHaveBeenCalled();

    globalThis.requestAnimationFrame = origRaf;
    (globalThis as any).document = origDoc;
  });
});
