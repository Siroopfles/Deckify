import { describe, it, expect, vi, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

vi.mock("@tanstack/react-virtual", () => ({
  useVirtualizer: ({ count }: { count: number }) => ({
    getTotalSize: () => count * 56,
    getVirtualItems: () =>
      Array.from({ length: count }, (_, index) => ({
        index,
        key: index,
        start: index * 56,
        size: 56,
      })),
  }),
}));

interface VNode {
  type: unknown;
  props: Record<string, unknown>;
}

function makeVNode(type: unknown, props: Record<string, unknown>, key?: unknown): VNode {
  return {
    type,
    props: key !== undefined ? { ...props, key } : { ...props },
  };
}

vi.mock("react/jsx-dev-runtime", () => ({
  Fragment: "Fragment",
  jsxDEV: (type: unknown, props: Record<string, unknown>, key?: unknown) => makeVNode(type, props, key),
}));

vi.mock("react/jsx-runtime", () => ({
  Fragment: "Fragment",
  jsx: (type: unknown, props: Record<string, unknown>, key?: unknown) => makeVNode(type, props, key),
  jsxs: (type: unknown, props: Record<string, unknown>, key?: unknown) => makeVNode(type, props, key),
}));

vi.mock("@decky/ui", () => ({
  Focusable: (props: Record<string, unknown>) => makeVNode("Focusable", props),
  DialogButton: (props: Record<string, unknown>) => makeVNode("DialogButton", props),
  DropdownItem: (props: Record<string, unknown>) => makeVNode("DropdownItem", props),
  SliderField: (props: Record<string, unknown>) => makeVNode("SliderField", props),
  TextField: (props: Record<string, unknown>) => makeVNode("TextField", props),
  ToggleField: (props: Record<string, unknown>) => makeVNode("ToggleField", props),
}));

const { toastMock, mockRpc } = vi.hoisted(() => ({
  toastMock: vi.fn(),
  mockRpc: {
    scanLocalMusic: vi.fn(),
    getLocalLibrary: vi.fn(),
    playLocalTrack: vi.fn(),
    queueLocalTrackNext: vi.fn(),
    refreshLocalTrackMetadata: vi.fn(),
    addLocalMusicFolder: vi.fn(),
    removeLocalMusicFolder: vi.fn(),
  },
}));

vi.mock("@decky/api", () => ({
  toaster: { toast: toastMock },
  addEventListener: vi.fn(() => () => {}),
  removeEventListener: vi.fn(),
}));

vi.mock("../../core/rpcClient", () => ({
  rpcClient: mockRpc,
}));

vi.mock("../../shared/components/DeckifyImage", () => ({
  DeckifyImage: (props: Record<string, unknown>) => makeVNode("DeckifyImage", props),
}));

vi.mock("../../shared/components/InteractiveRow", () => ({
  DeckifyPillButton: (props: Record<string, unknown>) => makeVNode("DeckifyPillButton", props),
  InteractiveRow: (props: Record<string, unknown>) => makeVNode("InteractiveRow", props),
  formatMs: (ms: number) => `${Math.floor(ms / 60000)}:${String(Math.floor((ms % 60000) / 1000)).padStart(2, "0")}`,
}));

vi.mock("../settings/settingsCards", () => ({
  COMPACT_BTN_STYLE: { width: "auto", minWidth: "auto", flexShrink: 0 },
  useEscapeAndRestoreFocus: vi.fn(),
}));

// Lightweight React hooks mock
let stateSlots: unknown[] = [];
let stateIdx = 0;
let effectCallbacks: Array<() => void | (() => void)> = [];

vi.mock("react", () => ({
  useSyncExternalStore: <T,>(_subscribe: unknown, getSnapshot: () => T) => getSnapshot(),
  useState: <T,>(initial: T | (() => T)) => {
    const idx = stateIdx++;
    if (!(idx in stateSlots)) {
      stateSlots[idx] = typeof initial === "function" ? (initial as () => T)() : initial;
    }
    const setState = (next: T | ((prev: T) => T)) => {
      stateSlots[idx] = typeof next === "function"
        ? (next as (prev: T) => T)(stateSlots[idx] as T)
        : next;
    };
    return [stateSlots[idx] as T, setState] as const;
  },
  useRef: <T,>(initial: T) => ({ current: initial }),
  useCallback: <T extends (...args: never[]) => unknown>(fn: T) => fn,
  useMemo: <T,>(fn: () => T) => fn(),
  useEffect: (fn: () => void | (() => void)) => {
    effectCallbacks.push(fn);
  },
}));

function walkNodes(node: unknown, visit: (vnode: VNode) => void): void {
  if (!node || typeof node !== "object") return;
  if (Array.isArray(node)) {
    for (const child of node) walkNodes(child, visit);
    return;
  }
  const v = node as VNode;
  if (v.props && typeof v === "object") {
    visit(v);
    if (
      typeof v.type === "function" &&
      (v.type.name === "LocalTrackActionModal" || v.type.name === "VirtualizedLocalTrackList")
    ) {
      walkNodes((v.type as (p: Record<string, unknown>) => unknown)(v.props), visit);
    }
    if (v.props.children) walkNodes(v.props.children, visit);
  }
}

function findAll(root: unknown, pred: (v: VNode) => boolean): VNode[] {
  const out: VNode[] = [];
  walkNodes(root, (v) => {
    if (pred(v)) out.push(v);
  });
  return out;
}

async function flush(): Promise<void> {
  for (let i = 0; i < 8; i++) await Promise.resolve();
}

function renderComponent<P>(Comp: (props: P) => unknown, props: P): unknown {
  stateIdx = 0;
  effectCallbacks = [];
  return Comp(props);
}

describe("LocalMusicTab", () => {
  beforeEach(async () => {
    const { setUiLanguage } = await import("../../i18n");
    setUiLanguage("en");
    vi.clearAllMocks();
    stateSlots = [];
    stateIdx = 0;
    effectCallbacks = [];
    mockRpc.scanLocalMusic.mockResolvedValue({ ok: true, scanned: 0, added: 0, removed: 0 });
    mockRpc.getLocalLibrary.mockResolvedValue({
      ok: true,
      tracks: [],
      artists: [],
      albums: [],
      folders: [
        { path: "/home/deck/Music", is_default: true, exists: true },
        { path: "/run/media/mmcblk0p1/Music", is_default: false, exists: false },
      ],
    });
  });

  it("source enforces flow-children='horizontal' (never 'row'), no autoFocus, and no raw img tags", () => {
    const src = readFileSync(resolve(__dirname, "LocalMusicTab.tsx"), "utf-8");
    expect(src).toContain('flow-children="horizontal"');
    expect(src).not.toContain('flow-children="row"');
    expect(src).not.toMatch(/autoFocus\s*(=|\s*\/?>)/);
    expect(src).not.toMatch(/<img\b/);
    expect(src).toContain("DeckifyImage");
    expect(src).toContain("local-cover://");
  });

  it("triggers lazy scan on mount and renders empty-state card with scanned folders and CTAs", async () => {
    const { LocalMusicTab } = await import("./LocalMusicTab");
    const onOpenSettingsFolders = vi.fn();
    renderComponent(LocalMusicTab, { onOpenSettingsFolders });

    for (const eff of effectCallbacks) eff();
    await flush();

    expect(mockRpc.scanLocalMusic).toHaveBeenCalledWith(false);
    expect(mockRpc.getLocalLibrary).toHaveBeenCalledWith("all", "");

    const tree = renderComponent(LocalMusicTab, { onOpenSettingsFolders });
    const emptyState = findAll(tree, (v) => v.props["data-testid"] === "local-empty-state");
    expect(emptyState.length).toBe(1);

    const foldersList = findAll(tree, (v) => v.props["data-testid"] === "local-empty-folders-list");
    expect(foldersList.length).toBe(1);

    const settingsBtn = findAll(tree, (v) => v.props["data-testid"] === "local-empty-settings-btn")[0];
    expect(settingsBtn).toBeDefined();
    (settingsBtn.props.onClick as () => void)();
    expect(onOpenSettingsFolders).toHaveBeenCalledTimes(1);

    const scanBtn = findAll(tree, (v) => v.props["data-testid"] === "local-empty-scan-btn")[0];
    expect(scanBtn).toBeDefined();
  });

  it("renders local-cover:// through DeckifyImage, disables Like with toast, and opens Y action modal", async () => {
    mockRpc.getLocalLibrary.mockResolvedValue({
      ok: true,
      tracks: [
        {
          path: "/home/deck/Music/song.flac",
          title: "Test Song",
          artist: "Test Artist",
          album: "Test Album",
          format: "flac",
          duration_ms: 185000,
          cover_key: "a".repeat(64),
        },
      ],
      artists: [],
      albums: [],
      folders: [{ path: "/home/deck/Music", is_default: true, exists: true }],
    });

    const { LocalMusicTab } = await import("./LocalMusicTab");
    const showToast = vi.fn();
    renderComponent(LocalMusicTab, { showToast });
    for (const eff of effectCallbacks) eff();
    await flush();

    let tree = renderComponent(LocalMusicTab, { showToast });

    const images = findAll(tree, (v) => typeof v.type === "function" && v.type.name === "DeckifyImage");
    expect(images.length).toBeGreaterThan(0);
    expect(images[0].props.src).toBe(`local-cover://${"a".repeat(64)}`);

    const searchInputs = findAll(tree, (v) => v.props["data-testid"] === "local-search-input");
    expect(searchInputs.length).toBe(1);
    expect(searchInputs[0].props.autoFocus).toBeUndefined();

    // Pressing Like shows disabled toast
    const likeBtn = findAll(tree, (v) => v.props["data-testid"] === "local-track-like-btn")[0];
    expect(likeBtn).toBeDefined();
    (likeBtn.props.onClick as (e: { stopPropagation: () => void }) => void)({ stopPropagation: vi.fn() });
    expect(showToast).toHaveBeenCalledWith("Not available for local files");

    // Opening Y options modal shows Play Next, Reveal Path, Refresh Metadata
    const optionsBtn = findAll(tree, (v) => v.props["data-testid"] === "local-track-options-btn")[0];
    (optionsBtn.props.onClick as (e: { stopPropagation: () => void }) => void)({ stopPropagation: vi.fn() });
    tree = renderComponent(LocalMusicTab, { showToast });

    expect(findAll(tree, (v) => v.props["data-testid"] === "local-track-action-modal").length).toBe(1);
    expect(findAll(tree, (v) => v.props["data-testid"] === "local-action-play-next-btn").length).toBe(1);
    expect(findAll(tree, (v) => v.props["data-testid"] === "local-action-reveal-path-btn").length).toBe(1);
    expect(findAll(tree, (v) => v.props["data-testid"] === "local-action-refresh-meta-btn").length).toBe(1);
  });

  it("renders LocalMusicFoldersCard with default read-only rows and removable extra folders", async () => {
    const { LocalMusicFoldersCard } = await import("./LocalMusicTab");
    const showToast = vi.fn();
    renderComponent(LocalMusicFoldersCard, { showToast });
    for (const eff of effectCallbacks) eff();
    await Promise.resolve();
    await Promise.resolve();

    const tree = renderComponent(LocalMusicFoldersCard, { showToast });
    expect(findAll(tree, (v) => v.props["data-testid"] === "local-folder-default-row").length).toBe(1);
    expect(findAll(tree, (v) => v.props["data-testid"] === "local-folder-extra-row").length).toBe(1);
    expect(findAll(tree, (v) => v.props["data-testid"] === "local-folder-remove-btn").length).toBe(1);
    const input = findAll(tree, (v) => v.props["data-testid"] === "local-folder-input")[0];
    expect(input.props.autoFocus).toBeUndefined();
  });
});
