import { describe, it, expect, vi, beforeEach } from "vitest";

const {
  mockGetFeatureStatuses,
  mockSetFeatureEnabled,
  mockAddEventListener,
  mockRemoveEventListener,
} = vi.hoisted(() => ({
  mockGetFeatureStatuses: vi.fn().mockResolvedValue([]),
  mockSetFeatureEnabled: vi.fn().mockResolvedValue({ ok: true }),
  mockAddEventListener: vi.fn(() => "listener-token"),
  mockRemoveEventListener: vi.fn(),
}));

vi.mock("@decky/api", () => ({
  callable: (name: string) => {
    if (name === "get_feature_statuses") return mockGetFeatureStatuses;
    if (name === "set_feature_enabled") return mockSetFeatureEnabled;
    return vi.fn().mockResolvedValue({ ok: true });
  },
  addEventListener: mockAddEventListener,
  removeEventListener: mockRemoveEventListener,
  toaster: { toast: vi.fn() },
}));

vi.mock("@decky/ui", () => ({
  Focusable: ({ children, ...props }: any) => ({ type: "Focusable", props: { children, ...props } }),
  DialogButton: ({ children, ...props }: any) => ({ type: "DialogButton", props: { children, ...props } }),
  ToggleField: (props: any) => ({ type: "ToggleField", props }),
  SliderField: (props: any) => ({ type: "SliderField", props }),
  TextField: (props: any) => ({ type: "TextField", props }),
  DropdownItem: (props: any) => ({ type: "DropdownItem", props }),
  ModalRoot: ({ children, ...props }: any) => ({ type: "ModalRoot", props: { children, ...props } }),
  NavEntryPositionPreferences: { FIRST: 0 },
}));

vi.mock("react-icons/fa", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  const Icon = (props: any) => ({ type: "Icon", props });
  return Object.fromEntries(Object.keys(actual).map((k) => [k, Icon]));
});

vi.mock("../../src/shared/components/DeckifyImage", () => ({
  DeckifyImage: (props: any) => ({ type: "DeckifyImage", props }),
}));
vi.mock("../../src/shared/components/InteractiveRow", () => ({
  InteractiveRow: ({ children, ...props }: any) => ({ type: "InteractiveRow", props: { children, ...props } }),
  DeckifyPillButton: ({ children, ...props }: any) => ({ type: "DeckifyPillButton", props: { children, ...props } }),
  RoundBtn: ({ children, ...props }: any) => ({ type: "RoundBtn", props: { children, ...props } }),
  focusHalo: () => ({}),
  formatMs: (ms: number) => String(ms),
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
  Component: class {
    props: any;
    state: any;
    constructor(props: any) {
      this.props = props;
      this.state = {};
    }
    setState() {}
  },
  useState: (init: any) => [typeof init === "function" ? init() : init, vi.fn()],
  useEffect: () => {},
  useCallback: (fn: any) => fn,
  useRef: (init: any) => ({ current: init }),
  useMemo: (fn: any) => fn(),
}));

import {
  FeatureStatus,
  OPTIONAL_FEATURE_IDS,
  OPTIONAL_FEATURE_LABELS,
} from "../../src/contracts/types";
import { SettingsTab, type SettingsTabProps } from "../../src/features/settings/SettingsTab";
import { SETTINGS_CATEGORIES, getLastSettingsCategory, setLastSettingsCategory } from "../../src/features/settings/settingsRegistry";
import { GeneralCategory } from "../../src/features/settings/GeneralCategory";
import { PlaybackEngineCategory } from "../../src/features/settings/PlaybackEngineCategory";
import { AudioDspCategory } from "../../src/features/settings/AudioDspCategory";
import { AppearanceHudCategory } from "../../src/features/settings/AppearanceHudCategory";
import { ControlsChordsCategory } from "../../src/features/settings/ControlsChordsCategory";
import { SystemStorageCategory } from "../../src/features/settings/SystemStorageCategory";
import { BackupManagerCard } from "../../src/features/settings/BackupManagerCard";
import { ChordBindingsCard } from "../../src/features/settings/ChordBindingsCard";
import { Sidebar, SidebarBtn } from "../../src/shared/components/Sidebar";
import { LyricsTab } from "../../src/features/playback/LyricsTab";
import { TvSplitView } from "../../src/app/tv/TvSplitView";
import { DeckifyOverlay } from "../../src/app/overlay/DeckifyOverlay";

function makeStatuses(overrides: Partial<Record<(typeof OPTIONAL_FEATURE_IDS)[number], Partial<FeatureStatus>>> = {}): FeatureStatus[] {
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

function findNodes(tree: any, predicate: (node: any) => boolean, results: any[] = []): any[] {
  if (!tree) return results;
  if (Array.isArray(tree)) {
    for (const item of tree) findNodes(item, predicate, results);
    return results;
  }
  if (typeof tree === "object") {
    if (predicate(tree)) results.push(tree);
    if (tree.props?.children) findNodes(tree.props.children, predicate, results);
  }
  return results;
}

function collectText(tree: any): string {
  if (tree === null || tree === undefined || typeof tree === "boolean") return "";
  if (typeof tree === "string" || typeof tree === "number") return String(tree);
  if (Array.isArray(tree)) return tree.map(collectText).join(" ");
  if (typeof tree === "object" && tree.props?.children !== undefined) {
    return collectText(tree.props.children);
  }
  return "";
}

const CATEGORY_COMPONENTS = new Set<any>([
  GeneralCategory,
  PlaybackEngineCategory,
  AudioDspCategory,
  AppearanceHudCategory,
  ControlsChordsCategory,
  SystemStorageCategory,
]);

function expandCategoryNodes(tree: any): any {
  if (!tree) return tree;
  if (Array.isArray(tree)) return tree.map(expandCategoryNodes);
  if (typeof tree === "object" && CATEGORY_COMPONENTS.has(tree.type)) {
    return expandCategoryNodes(tree.type(tree.props));
  }
  if (typeof tree === "object" && tree.props && tree.props.children) {
    const children = Array.isArray(tree.props.children)
      ? tree.props.children.map(expandCategoryNodes)
      : expandCategoryNodes(tree.props.children);
    return { ...tree, props: { ...tree.props, children } };
  }
  return tree;
}

function renderAllSettingsCategories(props: SettingsTabProps): any {
  const prev = getLastSettingsCategory();
  try {
    return SETTINGS_CATEGORIES.map((cat) => {
      setLastSettingsCategory(cat.id);
      return expandCategoryNodes(SettingsTab(props));
    });
  } finally {
    setLastSettingsCategory(prev);
  }
}

describe("Phase 31 FeatureRegistry kill-switches & quarantine UI", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setLastSettingsCategory("general");
    mockSetFeatureEnabled.mockResolvedValue({ ok: true });
    mockGetFeatureStatuses.mockResolvedValue(makeStatuses());
  });

  it("renders all 12 OPTIONAL_FEATURE_IDS toggles under Modules / Advanced and calls set_feature_enabled on toggle", async () => {
    const statuses = makeStatuses();
    const tree = renderAllSettingsCategories({
      status: { ok: true, settings: {} } as any,
      refreshStatus: vi.fn(),
      showToast: vi.fn(),
      featureStatuses: statuses,
    });

    const card = findNodes(tree, (n) => n.props?.["data-testid"] === "modules-advanced-card")[0];
    expect(card).toBeDefined();

    for (const fid of OPTIONAL_FEATURE_IDS) {
      const row = findNodes(card, (n) => n.props?.["data-testid"] === `module-row-${fid}`)[0];
      expect(row).toBeDefined();
    }

    const spectrumRow = findNodes(card, (n) => n.props?.["data-testid"] === "module-row-spectrum")[0];
    const toggle = findNodes(spectrumRow, (n) => typeof n.type === "function" && n.props?.label === OPTIONAL_FEATURE_LABELS.spectrum)[0];
    expect(toggle).toBeDefined();

    await toggle.props.onChange(false);
    expect(mockSetFeatureEnabled).toHaveBeenCalledWith("spectrum", false);
  });

  it("renders Quarantined (Session) badge and last_error text when a feature is quarantined while keeping core settings interactive", () => {
    const statuses = makeStatuses({
      mpris: { enabled: false, running: false, quarantined: true, last_error: "boom" },
    });

    const tree = renderAllSettingsCategories({
      status: { ok: true, settings: {} } as any,
      refreshStatus: vi.fn(),
      showToast: vi.fn(),
      featureStatuses: statuses,
    });

    const quarantineBox = findNodes(tree, (n) => n.props?.["data-testid"] === "module-quarantine-mpris")[0];
    expect(quarantineBox).toBeDefined();
    const text = collectText(quarantineBox);
    expect(text).toContain("Quarantined (Session)");
    expect(text).toContain("boom");

    // Core settings (e.g. Steam Main Menu Position) remain rendered
    expect(collectText(tree)).toContain("Steam Main Menu Position");
  });

  it("omits BackupManagerCard and ChordBindingsCard when backup or input_chords is disabled", () => {
    const statuses = makeStatuses({
      backup: { enabled: false, running: false },
      input_chords: { enabled: false, running: false },
    });

    const tree = SettingsTab({
      status: { ok: true, settings: {} } as any,
      refreshStatus: vi.fn(),
      showToast: vi.fn(),
      featureStatuses: statuses,
    });

    const backupCards = findNodes(tree, (n) => n.type === BackupManagerCard);
    const chordCards = findNodes(tree, (n) => n.type === ChordBindingsCard);
    expect(backupCards).toHaveLength(0);
    expect(chordCards).toHaveLength(0);
  });

  it("omits disabled optional modules from Sidebar, LyricsTab, TvSplitView, and DeckifyOverlay", () => {
    const statuses = makeStatuses({
      soundtrack: { enabled: false, running: false },
      stats: { enabled: false, running: false },
      spectrum: { enabled: false, running: false },
      romanize: { enabled: false, running: false },
    });

    const sidebarTree = Sidebar({
      mode: "now_playing",
      onSelectMode: vi.fn(),
      status: null,
      featureStatuses: statuses,
    });
    const sidebarBtns = findNodes(sidebarTree, (n) => n.type === SidebarBtn);
    const sidebarIds = sidebarBtns.map((b) => b.props.id);
    expect(sidebarIds).not.toContain("soundtracks");
    expect(sidebarIds).not.toContain("stats");
    expect(sidebarIds).toContain("now_playing");

    const lyricsTree = LyricsTab({
      trackName: "Song",
      artistName: "Artist",
      handleNextLyricsSource: vi.fn(),
      loadingLyrics: false,
      syncedLyrics: [],
      currentLineIndex: -1,
      onSeekPlayback: vi.fn(),
      romanizeEnabled: true,
      onToggleRomanize: vi.fn(),
      featureStatuses: statuses,
    });
    expect(collectText(lyricsTree)).not.toContain("Romanize");

    const tvTree = TvSplitView({
      status: { ok: true, is_playing: true, track: { name: "Song", artist: "Artist" } } as any,
      currentPositionMs: 0,
      queueTracks: [],
      syncedLyrics: [],
      loadingLyrics: false,
      currentLineIndex: -1,
      romanizeEnabled: true,
      visualizerEnabled: true,
      visualizerStyle: "bars",
      burnInGuardEnabled: false,
      onControl: vi.fn(),
      onToggleLike: vi.fn(),
      onSeek: vi.fn(),
      onPlayQueueItem: vi.fn(),
      onToggleRomanize: vi.fn(),
      onToggleVisualizer: vi.fn(),
      onCycleVisualizerStyle: vi.fn(),
      onOpenJamModal: vi.fn(),
      onExitTvMode: vi.fn(),
      featureStatuses: statuses,
    });
    expect(findNodes(tvTree, (n) => n.props?.["data-testid"] === "tv-romanize-btn")).toHaveLength(0);
    expect(findNodes(tvTree, (n) => n.props?.["data-testid"] === "tv-visualizer-btn")).toHaveLength(0);
    expect(findNodes(tvTree, (n) => n.props?.["data-testid"] === "tv-style-btn")).toHaveLength(0);
    expect(findNodes(tvTree, (n) => n.props?.["data-testid"] === "tv-spectrum-container")).toHaveLength(0);

    const overlayTree = DeckifyOverlay({
      track: { name: "Song", artist: "Artist" },
      isPlaying: true,
      visible: true,
      lyricsEnabled: true,
      lyricsLoaded: true,
      romanizeOverlayEnabled: true,
      syncedLyrics: [{ time_ms: 0, text: "テスト", romanized: "tesuto" }],
      featureStatuses: statuses,
    });
    expect(findNodes(overlayTree, (n) => n.props?.["data-testid"] === "overlay-lyric-romanized")).toHaveLength(0);
  });
});
