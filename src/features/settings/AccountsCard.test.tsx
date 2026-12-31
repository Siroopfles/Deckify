import { describe, it, expect, vi, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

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

const { mockRpc } = vi.hoisted(() => ({
  mockRpc: {
    getProfiles: vi.fn(),
    switchProfile: vi.fn(),
    removeProfile: vi.fn(),
    renameProfile: vi.fn(),
    getSteamUsers: vi.fn(),
    linkProfileToSteamUser: vi.fn(),
    startOAuth: vi.fn(),
    getStorageUsage: vi.fn(),
    clearAllCache: vi.fn(),
    clearImageCache: vi.fn(),
    clearLyricsCache: vi.fn(),
    clearSpotifyCache: vi.fn(),
  },
}));

vi.mock("@decky/api", () => ({
  toaster: { toast: vi.fn() },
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
}));

vi.mock("./settingsCards", () => ({
  COMPACT_BTN_STYLE: { width: "auto", minWidth: "auto", flexShrink: 0 },
  useEscapeAndRestoreFocus: vi.fn(),
}));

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
    if (typeof v.type === "function" && v.type.name === "RemoveAccountConfirmModal") {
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

describe("AccountsCard & StorageDashboardCard", () => {
  beforeEach(async () => {
    const { setUiLanguage } = await import("../../i18n");
    setUiLanguage("en");
    vi.clearAllMocks();
    stateSlots = [];
    stateIdx = 0;
    effectCallbacks = [];
    mockRpc.getProfiles.mockResolvedValue({
      ok: true,
      active_profile_id: "alice",
      max_profiles: 5,
      profiles: [
        {
          profile_id: "alice",
          spotify_user_id: "alice_sp",
          display_name: "Alice",
          avatar_url: "https://i.scdn.co/alice.jpg",
          linked_steam_id64: "76561198000000001",
          linked_steam_name: "AliceSteam",
        },
        {
          profile_id: "bob",
          spotify_user_id: "bob_sp",
          display_name: "Bob",
          avatar_url: null,
          linked_steam_id64: null,
          linked_steam_name: null,
        },
      ],
    });
    mockRpc.getSteamUsers.mockResolvedValue({
      ok: true,
      users: [
        { steam_id64: "76561198000000001", account_name: "alice", persona_name: "AliceSteam" },
        { steam_id64: "76561198000000002", account_name: "bob", persona_name: "BobSteam" },
      ],
    });
    mockRpc.switchProfile.mockResolvedValue({ ok: true });
    mockRpc.linkProfileToSteamUser.mockResolvedValue({
      ok: true,
      unlinked_profile_id: "alice",
    });
    mockRpc.removeProfile.mockResolvedValue({ ok: true });
  });

  it("enforces DeckifyImage, flow-children='horizontal', shared OAuthQrModal, and zero autoFocus / raw img tags", () => {
    const src = readFileSync(resolve(__dirname, "AccountsCard.tsx"), "utf-8");
    expect(src).toContain('flow-children="horizontal"');
    expect(src).not.toContain('flow-children="row"');
    expect(src).not.toMatch(/autoFocus\s*(=|\s*\/?>)/);
    expect(src).not.toMatch(/<img\b/);
    expect(src).toContain("DeckifyImage");
    expect(src).toContain("shared/components/OAuthQrModal");
    expect(src).not.toContain("accounts-oauth-qr-modal");
  });

  it("opens shared OAuthQrModal when clicking Add Account (AUTH-06)", async () => {
    mockRpc.startOAuth.mockResolvedValueOnce({ ok: true, landing_url: "https://accounts.spotify.com/login" });
    const { AccountsCard } = await import("./AccountsCard");
    const showToast = vi.fn();
    renderComponent(AccountsCard, { showToast });
    for (const eff of effectCallbacks) eff();
    await flush();

    let tree = renderComponent(AccountsCard, { showToast });
    const addBtn = findAll(tree, (v) => v.props["data-testid"] === "accounts-add-btn")[0];
    expect(addBtn.props.disabled).toBe(false);
    await (addBtn.props.onClick as () => Promise<void>)();
    await flush();

    expect(mockRpc.startOAuth).toHaveBeenCalledWith("qr", "add_account");
    tree = renderComponent(AccountsCard, { showToast });
    const qrModal = findAll(tree, (v) => typeof v.type === "function" && v.type.name === "OAuthQrModal");
    expect(qrModal.length).toBe(1);
    expect(qrModal[0].props.initialLandingUrl).toBe("https://accounts.spotify.com/login");
  });

  it("renders profiles with DeckifyImage avatars, switches with toast, and handles 1:1 Steam link reassignment", async () => {
    const { AccountsCard } = await import("./AccountsCard");
    const showToast = vi.fn();
    renderComponent(AccountsCard, { showToast });
    for (const eff of effectCallbacks) eff();
    await flush();

    let tree = renderComponent(AccountsCard, { showToast });

    const images = findAll(tree, (v) => typeof v.type === "function" && v.type.name === "DeckifyImage");
    expect(images.length).toBe(2);
    expect(images[0].props.src).toBe("https://i.scdn.co/alice.jpg");

    const switchBtn = findAll(tree, (v) => v.props["data-testid"] === "account-switch-btn-bob")[0];
    expect(switchBtn).toBeDefined();
    await (switchBtn.props.onClick as () => Promise<void>)();
    await flush();
    expect(mockRpc.switchProfile).toHaveBeenCalledWith("bob");
    expect(showToast).toHaveBeenCalledWith("Switched to Bob");

    // Reassign Steam user from Alice to Bob
    tree = renderComponent(AccountsCard, { showToast });
    const bobPicker = findAll(tree, (v) => v.props["data-testid"] === "account-steam-picker-bob")[0];
    await (bobPicker.props.onChange as (opt: { data: string }) => Promise<void>)({
      data: "76561198000000001",
    });
    await flush();
    expect(mockRpc.linkProfileToSteamUser).toHaveBeenCalledWith("bob", "76561198000000001");
    expect(showToast).toHaveBeenCalledWith("Steam account linked to Bob (moved from Alice).");
  });

  it("disables + Add Account at 5 profiles and shows Cancel-first Remove confirmation modal", async () => {
    mockRpc.getProfiles.mockResolvedValue({
      ok: true,
      active_profile_id: "p1",
      max_profiles: 5,
      profiles: ["p1", "p2", "p3", "p4", "p5"].map((id) => ({
        profile_id: id,
        display_name: id.toUpperCase(),
      })),
    });
    mockRpc.getSteamUsers.mockResolvedValue({ ok: true, users: [] });

    const { AccountsCard } = await import("./AccountsCard");
    const showToast = vi.fn();
    renderComponent(AccountsCard, { showToast });
    for (const eff of effectCallbacks) eff();
    await flush();

    let tree = renderComponent(AccountsCard, { showToast });
    const addBtn = findAll(tree, (v) => v.props["data-testid"] === "accounts-add-btn")[0];
    expect(addBtn.props.disabled).toBe(true);
    expect(findAll(tree, (v) => v.props["data-testid"] === "accounts-limit-hint").length).toBe(1);

    const picker = findAll(tree, (v) => v.props["data-testid"] === "account-steam-picker-p1")[0];
    expect(picker.props.disabled).toBe(true);
    expect(picker.props.description).toBe("No local Steam users detected");

    // Open remove confirm modal
    const removeBtn = findAll(tree, (v) => v.props["data-testid"] === "account-remove-btn-p2")[0];
    (removeBtn.props.onClick as () => void)();
    tree = renderComponent(AccountsCard, { showToast });

    const modal = findAll(tree, (v) => v.props["data-testid"] === "accounts-remove-confirm-modal");
    expect(modal.length).toBe(1);
    const cancelBtn = findAll(tree, (v) => v.props["data-testid"] === "accounts-remove-cancel-btn");
    expect(cancelBtn.length).toBe(1);
  });

  it("StorageDashboardCard hides per-profile breakdown for 1 profile and shows for 2+", async () => {
    const { StorageDashboardCard } = await import("./StorageDashboardCard");
    const showToast = vi.fn();

    mockRpc.getStorageUsage.mockResolvedValue({
      ok: true,
      image_cache: { bytes: 1024, files: 1, path: "/tmp/img" },
      lyrics_cache: { bytes: 512, files: 1, path: "/tmp/lyr" },
      spotify_cache: { bytes: 2048, files: 2, path: "/tmp/sp" },
      offline_summary: { count: 0, bytes: 0 },
      disk: { free_bytes: 100000, total_bytes: 200000, path: "/" },
      profiles_breakdown: [{ profile_id: "alice", label: "Alice", bytes: 1024 }],
    });

    renderComponent(StorageDashboardCard, { showToast });
    for (const eff of effectCallbacks) eff();
    await flush();
    let tree = renderComponent(StorageDashboardCard, { showToast });
    expect(findAll(tree, (v) => v.props["data-testid"] === "storage-profile-breakdown").length).toBe(0);

    // Reset state slots for 2+ profiles
    stateSlots = [];
    mockRpc.getStorageUsage.mockResolvedValue({
      ok: true,
      image_cache: { bytes: 1024, files: 1, path: "/tmp/img" },
      lyrics_cache: { bytes: 512, files: 1, path: "/tmp/lyr" },
      spotify_cache: { bytes: 2048, files: 2, path: "/tmp/sp" },
      offline_summary: { count: 0, bytes: 0 },
      disk: { free_bytes: 100000, total_bytes: 200000, path: "/" },
      profiles_breakdown: [
        { profile_id: "alice", label: "Alice", bytes: 1024 },
        { profile_id: "bob", label: "Bob", bytes: 2048 },
      ],
    });
    renderComponent(StorageDashboardCard, { showToast });
    for (const eff of effectCallbacks) eff();
    await flush();
    tree = renderComponent(StorageDashboardCard, { showToast });
    expect(findAll(tree, (v) => v.props["data-testid"] === "storage-profile-breakdown").length).toBe(1);
  });

  it("QuickAccessMenu source includes QAM profile dropdown visibility rule and Steam user auto-switch", () => {
    const src = readFileSync(resolve(__dirname, "../../app/qam/QuickAccessMenu.tsx"), "utf-8");
    expect(src).toContain('data-testid="qam-profile-dropdown"');
    expect(src).toContain('data-testid="qam-add-account-btn"');
    expect(src).toContain("notifyActiveSteamUser");
    expect(src).toContain("profiles.length === 1");
  });
});
