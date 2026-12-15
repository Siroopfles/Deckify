import { beforeEach, describe, expect, it, vi } from "vitest";

const mockSetSetting = vi.fn();
const mockSetVolume = vi.fn();
const mockStartOAuth = vi.fn();
const mockSetUiLanguage = vi.fn();
const mockGetSpotifyFlatpakStatus = vi.fn();
const mockStartSpotifyFlatpakInstall = vi.fn();
const mockCancelSpotifyFlatpakInstall = vi.fn();
let capturedEventHandlers: Record<string, (payload: unknown) => void> = {};
const mockAddEventListener = vi.fn((event: string, cb: (payload: unknown) => void) => {
  capturedEventHandlers[event] = cb;
  return `listener-${event}`;
});
const mockRemoveEventListener = vi.fn();

vi.mock("@decky/api", () => ({
  addEventListener: (...args: unknown[]) => (mockAddEventListener as (...a: unknown[]) => unknown)(...args),
  removeEventListener: (...args: unknown[]) => (mockRemoveEventListener as (...a: unknown[]) => unknown)(...args),
}));

vi.mock("@decky/ui", () => ({
  Focusable: ({ children, ...props }: Record<string, unknown>) => ({
    type: "Focusable",
    props: { children, ...props },
  }),
}));

vi.mock("../../core/rpcClient", () => ({
  rpcClient: {
    setSetting: (...args: unknown[]) => mockSetSetting(...args),
    setVolume: (...args: unknown[]) => mockSetVolume(...args),
    startOAuth: (...args: unknown[]) => mockStartOAuth(...args),
    getSpotifyFlatpakStatus: (...args: unknown[]) => mockGetSpotifyFlatpakStatus(...args),
    startSpotifyFlatpakInstall: (...args: unknown[]) => mockStartSpotifyFlatpakInstall(...args),
    cancelSpotifyFlatpakInstall: (...args: unknown[]) => mockCancelSpotifyFlatpakInstall(...args),
  },
}));

vi.mock("../../shared/components/InteractiveRow", () => ({
  DeckifyPillButton: ({ children, ...props }: Record<string, unknown>) => ({
    type: "DeckifyPillButton",
    props: { children, ...props },
  }),
}));

vi.mock("../../i18n", () => ({
  SUPPORTED_LOCALES: ["en", "nl", "de", "fr", "es", "ja", "zh-CN", "ko", "pt-BR"],
  useTranslation: () => ({
    locale: "en",
    uiLanguage: "en",
    setUiLanguage: mockSetUiLanguage,
    t: (key: string, params?: Record<string, string | number>) => {
      if (key === "onboarding.stepOf" && params) {
        return `Step ${params.current} of ${params.total}`;
      }
      const map: Record<string, string> = {
        "onboarding.title": "Welcome to Deckify",
        "onboarding.skipForNow": "Skip for now",
        "onboarding.back": "Back",
        "onboarding.next": "Next",
        "onboarding.finish": "Finish",
        "onboarding.stepLanguageTheme": "Language & Theme",
        "onboarding.stepLogin": "Spotify Login",
        "onboarding.stepEngine": "Playback Engine",
        "onboarding.stepAudioDefaults": "Audio Defaults",
        "onboarding.dynamicAlbumGlow": "Dynamic Album Glow",
        "onboarding.loginDescription": "Log in to Spotify to browse your library and control playback.",
        "onboarding.loggedInReady": "You are logged in and ready to go.",
        "onboarding.engineLibrespot": "Built-in player (librespot)",
        "onboarding.engineSpotifyClient": "Spotify client app",
        "onboarding.defaultVolume": "Default volume",
        "onboarding.audioQuality": "Audio quality",
        "onboarding.autoDucking": "Auto-ducking",
        "onboarding.doneSummary": "All set! You can change these anytime in Settings.",
        "settings.uiLanguage": "UI Language",
      };
      return map[key] ?? key;
    },
  }),
}));

vi.mock("react/jsx-dev-runtime", () => ({
  Fragment: "Fragment",
  jsxDEV: (type: unknown, props: Record<string, unknown>, key: unknown) => ({
    type,
    props: { ...props, ...(key !== undefined ? { key } : {}) },
  }),
}));

vi.mock("react/jsx-runtime", () => ({
  Fragment: "Fragment",
  jsx: (type: unknown, props: Record<string, unknown>, key: unknown) => ({
    type,
    props: { ...props, ...(key !== undefined ? { key } : {}) },
  }),
  jsxs: (type: unknown, props: Record<string, unknown>, key: unknown) => ({
    type,
    props: { ...props, ...(key !== undefined ? { key } : {}) },
  }),
}));

let stateValues: unknown[] = [];
let stateIdx = 0;
let refValues: Array<{ current: unknown }> = [];
let refIdx = 0;
let effectCleanups: Array<() => void> = [];

vi.mock("react", () => ({
  useState: (init: unknown) => {
    const idx = stateIdx++;
    if (!(idx in stateValues)) {
      stateValues[idx] = typeof init === "function" ? (init as () => unknown)() : init;
    }
    const setState = (val: unknown) => {
      stateValues[idx] =
        typeof val === "function" ? (val as (prev: unknown) => unknown)(stateValues[idx]) : val;
    };
    return [stateValues[idx], setState];
  },
  useRef: (init: unknown) => {
    const idx = refIdx++;
    if (!(idx in refValues)) {
      refValues[idx] = { current: init };
    }
    return refValues[idx];
  },
  useEffect: (fn: () => void | (() => void)) => {
    const cleanup = fn();
    if (typeof cleanup === "function") {
      effectCleanups.push(cleanup);
    }
  },
}));

import {
  OnboardingWizardModal,
  OnboardingWizardModalProps,
  clampVolumePercent,
} from "./OnboardingWizardModal";

type VNode = {
  type: unknown;
  props?: Record<string, unknown>;
};

function render(props: OnboardingWizardModalProps): VNode {
  stateIdx = 0;
  refIdx = 0;
  return OnboardingWizardModal(props) as unknown as VNode;
}

function findByTestId(tree: unknown, testId: string): VNode | undefined {
  if (!tree) return undefined;
  if (Array.isArray(tree)) {
    for (const child of tree) {
      const found = findByTestId(child, testId);
      if (found) return found;
    }
    return undefined;
  }
  if (typeof tree === "object" && tree !== null) {
    const node = tree as VNode;
    if (node.props?.["data-testid"] === testId) return node;
    if (node.props?.children) return findByTestId(node.props.children, testId);
  }
  return undefined;
}

function collectText(tree: unknown): string {
  if (tree == null || typeof tree === "boolean") return "";
  if (typeof tree === "string" || typeof tree === "number") return String(tree);
  if (Array.isArray(tree)) return tree.map(collectText).join(" ");
  if (typeof tree === "object" && (tree as VNode).props) {
    return collectText((tree as VNode).props?.children);
  }
  return "";
}

function makeProps(overrides: Partial<OnboardingWizardModalProps> = {}): OnboardingWizardModalProps {
  return {
    isAuthenticated: false,
    onClose: vi.fn(),
    onCompleted: vi.fn(),
    showToast: vi.fn(),
    ...overrides,
  };
}

describe("OnboardingWizardModal", () => {
  beforeEach(() => {
    stateValues = [];
    stateIdx = 0;
    refValues = [];
    refIdx = 0;
    effectCleanups = [];
    mockSetSetting.mockReset().mockResolvedValue({ ok: true });
    mockSetVolume.mockReset().mockResolvedValue({ ok: true });
    mockStartOAuth.mockReset().mockResolvedValue({ ok: true });
    mockSetUiLanguage.mockReset();
    capturedEventHandlers = {};
    mockAddEventListener.mockClear();
    mockRemoveEventListener.mockClear();
    mockGetSpotifyFlatpakStatus.mockReset().mockResolvedValue({
      ok: true,
      installed: true,
      scope: "user",
      flatpak_available: true,
      state: "idle",
      running: false,
    });
    mockStartSpotifyFlatpakInstall.mockReset().mockResolvedValue({ ok: true });
    mockCancelSpotifyFlatpakInstall.mockReset().mockResolvedValue({ ok: true });
  });

  it("renders Step 1 (Language & Theme) with step indicator, Skip for now, and Next", () => {
    const tree = render(makeProps());
    expect(collectText(findByTestId(tree, "onboarding-step-label"))).toContain("Step 1 of 4");
    expect(collectText(findByTestId(tree, "onboarding-step-label"))).toContain("Language & Theme");
    expect(findByTestId(tree, "onboarding-skip-btn")).toBeDefined();
    expect(findByTestId(tree, "onboarding-next-btn")).toBeDefined();
    expect(findByTestId(tree, "onboarding-back-btn")).toBeUndefined();
    expect(findByTestId(tree, "onboarding-finish-btn")).toBeUndefined();
  });

  it("persists onboarding_completed=true and closes when clicking Skip for now", async () => {
    const props = makeProps();
    const tree = render(props);
    const skipBtn = findByTestId(tree, "onboarding-skip-btn");
    (skipBtn?.props?.onClick as () => void)();
    await vi.waitFor(() => {
      expect(mockSetSetting).toHaveBeenCalledWith("onboarding_completed", true);
      expect(props.onCompleted).toHaveBeenCalledTimes(1);
      expect(props.onClose).toHaveBeenCalledTimes(1);
    });
  });

  it("steps through 1 -> 2 -> 3 -> 4 and persists onboarding_completed=true on Finish", async () => {
    const props = makeProps({ isAuthenticated: true });
    let tree = render(props);

    // Step 1 -> Step 2
    (findByTestId(tree, "onboarding-next-btn")?.props?.onClick as () => void)();
    tree = render(props);
    expect(collectText(findByTestId(tree, "onboarding-step-label"))).toContain("Step 2 of 4");
    expect(findByTestId(tree, "onboarding-authenticated-badge")).toBeDefined();

    // Step 2 -> Step 3
    (findByTestId(tree, "onboarding-next-btn")?.props?.onClick as () => void)();
    tree = render(props);
    expect(collectText(findByTestId(tree, "onboarding-step-label"))).toContain("Step 3 of 4");

    // Step 3 -> Step 4
    (findByTestId(tree, "onboarding-next-btn")?.props?.onClick as () => void)();
    tree = render(props);
    expect(collectText(findByTestId(tree, "onboarding-step-label"))).toContain("Step 4 of 4");
    expect(findByTestId(tree, "onboarding-finish-btn")).toBeDefined();

    // Click Finish
    (findByTestId(tree, "onboarding-finish-btn")?.props?.onClick as () => void)();
    await vi.waitFor(() => {
      expect(mockSetSetting).toHaveBeenCalledWith("onboarding_completed", true);
      expect(props.showToast).toHaveBeenCalledTimes(1);
      expect(props.onCompleted).toHaveBeenCalledTimes(1);
      expect(props.onClose).toHaveBeenCalledTimes(1);
    });
  });

  it("persists engine choice on Step 3 and audio defaults (volume, quality, ducking) on Step 4", () => {
    const props = makeProps({ initialVolume: 60 });
    let tree = render(props);

    // Toggle language & Dynamic Album Glow on Step 1
    (findByTestId(tree, "onboarding-locale-nl")?.props?.onClick as () => void)();
    expect(mockSetUiLanguage).toHaveBeenCalledWith("nl");
    expect(mockSetSetting).toHaveBeenCalledWith("ui_language", "nl");

    (findByTestId(tree, "onboarding-dynamic-glow-toggle")?.props?.onClick as () => void)();
    expect(mockSetSetting).toHaveBeenCalledWith("accent_theme", "spotify");

    // Advance to Step 3
    (findByTestId(tree, "onboarding-next-btn")?.props?.onClick as () => void)();
    tree = render(props);
    (findByTestId(tree, "onboarding-next-btn")?.props?.onClick as () => void)();
    tree = render(props);

    (findByTestId(tree, "onboarding-engine-spotify_client")?.props?.onClick as () => void)();
    expect(mockSetSetting).toHaveBeenCalledWith("audio_backend", "spotify_client");

    // Advance to Step 4
    (findByTestId(tree, "onboarding-next-btn")?.props?.onClick as () => void)();
    tree = render(props);

    (findByTestId(tree, "onboarding-volume-up")?.props?.onClick as () => void)();
    expect(mockSetVolume).toHaveBeenCalledWith(70);

    (findByTestId(tree, "onboarding-quality-lossless")?.props?.onClick as () => void)();
    expect(mockSetSetting).toHaveBeenCalledWith("audio_quality", "lossless");

    (findByTestId(tree, "onboarding-ducking-toggle")?.props?.onClick as () => void)();
    expect(mockSetSetting).toHaveBeenCalledWith("auto_ducking", false);
  });

  it("clamps volume percentages cleanly between 0 and 100", () => {
    expect(clampVolumePercent(-20)).toBe(0);
    expect(clampVolumePercent(145)).toBe(100);
    expect(clampVolumePercent(52.6)).toBe(53);
    expect(clampVolumePercent(Number.NaN)).toBe(70);
  });

  it("shows 1-click Spotify Flatpak installer on Step 3 when missing, updates progress, and cancels", async () => {
    mockGetSpotifyFlatpakStatus.mockResolvedValue({
      ok: true,
      installed: false,
      scope: "none",
      flatpak_available: true,
      state: "idle",
      running: false,
    });
    const props = makeProps();
    let tree = render(props);
    await Promise.resolve();
    await Promise.resolve();

    // Advance to Step 3
    (findByTestId(tree, "onboarding-next-btn")?.props?.onClick as () => void)();
    tree = render(props);
    (findByTestId(tree, "onboarding-next-btn")?.props?.onClick as () => void)();
    tree = render(props);

    expect(findByTestId(tree, "onboarding-flatpak-installer")).toBeDefined();
    expect(findByTestId(tree, "onboarding-flatpak-install-btn")).toBeDefined();
    expect(JSON.stringify(tree)).not.toContain('"flow-children":"row"');

    // Simulate progress event
    capturedEventHandlers.flatpak_install_progress?.({
      state: "installing",
      step: "Downloading",
      percent: 42,
      speed: "8.4 MB/s",
      running: true,
      installed: false,
      flatpak_available: true,
    });
    tree = render(props);

    expect(collectText(findByTestId(tree, "onboarding-flatpak-progress-step"))).toContain("Downloading");
    expect(collectText(findByTestId(tree, "onboarding-flatpak-progress-meta"))).toContain("42%");
    expect(collectText(findByTestId(tree, "onboarding-flatpak-progress-meta"))).toContain("8.4 MB/s");

    const cancelBtn = findByTestId(tree, "onboarding-flatpak-cancel-btn");
    expect(cancelBtn).toBeDefined();
    await (cancelBtn?.props?.onClick as () => Promise<void>)();
    expect(mockCancelSpotifyFlatpakInstall).toHaveBeenCalledTimes(1);
  });

  it("hides 1-click Spotify Flatpak installer on Step 3 when already installed", async () => {
    mockGetSpotifyFlatpakStatus.mockResolvedValue({
      ok: true,
      installed: true,
      scope: "user",
      flatpak_available: true,
      state: "idle",
      running: false,
    });
    const props = makeProps();
    let tree = render(props);
    await Promise.resolve();
    await Promise.resolve();

    (findByTestId(tree, "onboarding-next-btn")?.props?.onClick as () => void)();
    tree = render(props);
    (findByTestId(tree, "onboarding-next-btn")?.props?.onClick as () => void)();
    tree = render(props);

    expect(findByTestId(tree, "onboarding-flatpak-installer")).toBeUndefined();
  });

  it("moves initial focus inside wizard, handles Escape and onCancelButton, and restores focus on unmount (FE-FEAT-06)", () => {
    const previousFocusEl = { focus: vi.fn() };
    const initialFocusEl = { focus: vi.fn() };
    const containerEl = {
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      querySelector: vi.fn(() => initialFocusEl),
    };
    const keyListeners: Array<(e: unknown) => void> = [];
    const mockWin = {
      addEventListener: vi.fn((type: string, cb: (e: unknown) => void) => {
        if (type === "keydown") keyListeners.push(cb);
      }),
      removeEventListener: vi.fn((type: string, cb: (e: unknown) => void) => {
        if (type === "keydown") {
          const idx = keyListeners.indexOf(cb);
          if (idx >= 0) keyListeners.splice(idx, 1);
        }
      }),
    };
    const mockDoc = { activeElement: previousFocusEl };

    vi.stubGlobal("window", mockWin);
    vi.stubGlobal("document", mockDoc);
    vi.stubGlobal("requestAnimationFrame", undefined);

    try {
      // Pre-populate containerRef slot (first useRef in OnboardingWizardModal)
      refValues[0] = { current: containerEl };
      const props = makeProps();
      const tree = render(props);

      expect(initialFocusEl.focus).toHaveBeenCalledTimes(1);

      const card = findByTestId(tree, "onboarding-wizard-card");
      expect(typeof card?.props?.onCancelButton).toBe("function");
      (card?.props?.onCancelButton as () => void)();
      expect(props.onClose).toHaveBeenCalledTimes(1);

      const ev = { key: "Escape", preventDefault: vi.fn(), stopPropagation: vi.fn() };
      for (const cb of [...keyListeners]) cb(ev);
      expect(ev.preventDefault).toHaveBeenCalledTimes(1);
      expect(ev.stopPropagation).toHaveBeenCalledTimes(1);
      expect(props.onClose).toHaveBeenCalledTimes(2);

      // Run effect cleanups (simulate unmount)
      for (const cleanup of effectCleanups) cleanup();
      expect(mockWin.removeEventListener).toHaveBeenCalledWith("keydown", expect.any(Function));
      expect(previousFocusEl.focus).toHaveBeenCalledTimes(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
