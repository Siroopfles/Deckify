import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { parseKlyric } from "./features/playback/lyricsParsing";
import { TriggerController } from "./shared/utils/triggerController";

// Hoisted mock for React hooks so we can run useTriggerNavigation directly in node
const hookEffects: Array<() => void | (() => void)> = [];
const hookRefs: Array<{ current: unknown }> = [];
let refCursor = 0;

vi.mock("react", () => ({
  cloneElement: (el: Record<string, unknown>, props?: Record<string, unknown>, children?: unknown) => ({
    ...el,
    props: {
      ...(el.props as Record<string, unknown>),
      ...(props ?? {}),
      ...(children !== undefined ? { children } : {}),
    },
  }),
  createElement: (type: unknown, props: Record<string, unknown> | null, ...children: unknown[]) => ({
    key: props?.key ?? null,
    type,
    props: {
      ...(props ?? {}),
      ...(children.length === 1 ? { children: children[0] } : children.length > 1 ? { children } : {}),
    },
  }),
  isValidElement: () => false,
  useRef: (initial: unknown) => {
    if (refCursor < hookRefs.length) {
      return hookRefs[refCursor++];
    }
    const ref = { current: initial };
    hookRefs.push(ref);
    refCursor++;
    return ref;
  },
  useEffect: (fn: () => void | (() => void)) => {
    hookEffects.push(fn);
  },
}));

// Mock @decky/ui for steamMenu.tsx behavioral test
const findInReactTreeMock = vi.fn();
const getReactRootMock = vi.fn();

vi.mock("@decky/ui", () => ({
  findInReactTree: (...args: unknown[]) => findInReactTreeMock(...args),
  getReactRoot: (...args: unknown[]) => getReactRootMock(...args),
}));

import { useTriggerNavigation } from "./shared/hooks/useTriggerNavigation";
import { registerSteamMenu } from "./core/steamMenu";

function readRepoFile(relPath: string): string {
  return readFileSync(resolve(process.cwd(), relPath), "utf8");
}

function createEventTargetWindow() {
  const listeners = new Map<string, Set<(e: unknown) => void>>();
  return {
    listeners,
    addEventListener(type: string, cb: (e: unknown) => void) {
      let set = listeners.get(type);
      if (!set) {
        set = new Set();
        listeners.set(type, set);
      }
      set.add(cb);
    },
    removeEventListener(type: string, cb: (e: unknown) => void) {
      listeners.get(type)?.delete(cb);
    },
    dispatch(type: string, event: unknown) {
      for (const cb of listeners.get(type) ?? []) {
        cb(event);
      }
    },
  };
}

describe("Phase 49 Wave 1 Frontend Critical Fixes", () => {
  beforeEach(() => {
    hookEffects.length = 0;
    hookRefs.length = 0;
    refCursor = 0;
    findInReactTreeMock.mockReset();
    getReactRootMock.mockReset();
    vi.useFakeTimers();
    vi.setSystemTime(10000);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  describe("SH-01 / D-14: trigger navigation multi-gamepad & vgp_onbuttonup", () => {
    it("isolates controller 0 hold state from controller 1 release during polling", () => {
      const fakeWin = createEventTargetWindow();
      vi.stubGlobal("window", fakeWin);
      vi.stubGlobal("document", { activeElement: null });
      const rafState: { cb: (() => void) | null } = { cb: null };
      vi.stubGlobal("requestAnimationFrame", (cb: () => void) => {
        rafState.cb = cb;
        return 1;
      });
      vi.stubGlobal("cancelAnimationFrame", () => {
        rafState.cb = null;
      });

      const gamepads = [
        { connected: true, index: 0, buttons: Array.from({ length: 8 }, (_, i) => ({ value: i === 6 ? 1.0 : 0.0 })) },
        { connected: true, index: 1, buttons: Array.from({ length: 8 }, () => ({ value: 0.0 })) },
      ];
      vi.stubGlobal("navigator", { getGamepads: () => gamepads });

      const triggers: string[] = [];
      useTriggerNavigation({
        enabled: true,
        suppressed: false,
        onTrigger: (side) => triggers.push(side),
        onAction: () => {},
      });

      const cleanup = hookEffects[0]?.();
      expect(typeof cleanup).toBe("function");

      // First tick: controller 0 presses L2 (fires once), controller 1 has L2=0 (must NOT reset controller 0!)
      rafState.cb?.();
      expect(triggers).toEqual(["L2"]);

      // Advance 100ms (still below repeat delay 500ms): must NOT re-fire because controller 0 stayed disarmed
      vi.advanceTimersByTime(100);
      rafState.cb?.();
      expect(triggers).toEqual(["L2"]);

      // Controller 1 pressing L2 independently can still trigger
      gamepads[1].buttons[6].value = 1.0;
      vi.advanceTimersByTime(50);
      rafState.cb?.();
      expect(triggers).toEqual(["L2", "L2"]);

      if (typeof cleanup === "function") cleanup();
    });

    it("re-arms triggers on vgp_onbuttonup so triggers never stay stuck disarmed", () => {
      const fakeWin = createEventTargetWindow();
      vi.stubGlobal("window", fakeWin);
      vi.stubGlobal("document", { activeElement: null });
      vi.stubGlobal("navigator", {});

      const triggers: string[] = [];
      useTriggerNavigation({
        enabled: true,
        suppressed: false,
        onTrigger: (side) => triggers.push(side),
        onAction: () => {},
      });

      const cleanup = hookEffects[0]?.();
      expect(fakeWin.listeners.get("vgp_onbuttondown")?.size).toBe(1);
      expect(fakeWin.listeners.get("vgp_onbuttonup")?.size).toBe(1);

      // Press L2 on controller 0
      fakeWin.dispatch("vgp_onbuttondown", { detail: { button: 7, controllerIndex: 0 } });
      expect(triggers).toEqual(["L2"]);

      // Release on controller 1 must NOT re-arm controller 0
      fakeWin.dispatch("vgp_onbuttonup", { detail: { button: 7, controllerIndex: 1 } });
      vi.advanceTimersByTime(350);
      fakeWin.dispatch("vgp_onbuttondown", { detail: { button: 7, controllerIndex: 0 } });
      expect(triggers).toEqual(["L2"]);

      // Release on controller 0 re-arms controller 0 cleanly
      fakeWin.dispatch("vgp_onbuttonup", { detail: { button: 7, controllerIndex: 0 } });
      vi.advanceTimersByTime(350);
      fakeWin.dispatch("vgp_onbuttondown", { detail: { button: 7, controllerIndex: 0 } });
      expect(triggers).toEqual(["L2", "L2"]);

      // Verify cleanup removes both listeners
      if (typeof cleanup === "function") cleanup();
      expect(fakeWin.listeners.get("vgp_onbuttondown")?.size).toBe(0);
      expect(fakeWin.listeners.get("vgp_onbuttonup")?.size).toBe(0);
    });

    it("TriggerController unit invariant: release re-arms, repeat only fires after delay", () => {
      const tc = new TriggerController();
      expect(tc.processTrigger("L2", 1, 1000)).toBe(true);
      expect(tc.processTrigger("L2", 1, 1200)).toBe(false);
      expect(tc.processTrigger("L2", 0, 1250)).toBe(false);
      expect(tc.processTrigger("L2", 1, 1400)).toBe(true);
    });
  });

  describe("FE-CORE-05: steamMenu dispose() passthrough on stacked/evicted patches", () => {
    it("turns wrapper and innerWrapper into pure passthroughs after dispose()", () => {
      const fakeWin: Record<string, unknown> = {};
      vi.stubGlobal("window", fakeWin);
      vi.stubGlobal("document", { getElementById: () => ({ id: "root" }) });
      vi.stubGlobal("localStorage", { getItem: () => "3", setItem: () => {} });

      const innerOriginalCalls: number[] = [];
      const innerOriginal = () => {
        innerOriginalCalls.push(1);
        return {
          props: {
            children: [
              {
                key: "library",
                type: "div",
                props: { label: "Library", route: "/library", onFocus: () => {} },
              },
            ],
          },
        };
      };

      const element = { type: innerOriginal as (...args: unknown[]) => unknown };
      const original = () => ({ props: { children: { props: { children: [element] } } } });
      const parent: { type: (...args: unknown[]) => unknown; alternate: null } = {
        type: original,
        alternate: null,
      };
      const fiber = { memoizedProps: { navID: "MainNavMenuContainer" }, return: parent };

      getReactRootMock.mockReturnValue(fiber);
      findInReactTreeMock.mockImplementation((node: unknown, predicate: (n: unknown) => boolean) => {
        if (node === fiber && predicate(fiber)) return fiber;
        const n = node as { props?: { children?: unknown[] } } | null;
        if (n?.props?.children && Array.isArray(n.props.children) && predicate(n.props.children)) {
          return n.props.children;
        }
        return null;
      });

      const unregister = registerSteamMenu({
        id: "test-entry",
        label: "Deckify",
        route: "/deckify",
        icon: {} as never,
        order: 1,
      });

      const deckifyWrapper = parent.type;
      expect(deckifyWrapper).not.toBe(original);

      // First render installs innerWrapper and injects item
      const firstResult = deckifyWrapper() as { props: { children: { props: { children: Array<{ type: () => { props: { children: unknown[] } } }> } } } };
      const deckifyInnerWrapper = firstResult.props.children.props.children[0].type;
      expect(deckifyInnerWrapper).not.toBe(innerOriginal);
      const renderedBefore = deckifyInnerWrapper();
      expect(renderedBefore.props.children.length).toBe(2);

      // Simulate another plugin stacking a wrapper on top of parent.type
      const otherPluginWrapper = () => deckifyWrapper();
      parent.type = otherPluginWrapper;

      // Dispose Deckify menu registration
      unregister();

      // Even though parent.type was stacked by another plugin, invoking Deckify's wrapper
      // and innerWrapper must be pure passthroughs with zero mutation/injection.
      // Because `element` was tracked in `elements`, dispose() also unwrapped it to `innerOriginal`.
      const afterOuter = deckifyWrapper() as { props: { children: { props: { children: Array<{ type: (...args: unknown[]) => unknown }> } } } };
      expect(afterOuter.props.children.props.children[0].type).toBe(innerOriginal);
      const afterInner = deckifyInnerWrapper();
      expect(afterInner.props.children.length).toBe(1);
      expect(innerOriginalCalls.length).toBe(2);
    });
  });

  describe("APP-05 / D-15: AccountsCard OAuth QR reuse", () => {
    it("consumes startOAuth return value, opens shared OAuthQrModal with landing_url, and toasts errors", () => {
      const src = readRepoFile("src/features/settings/AccountsCard.tsx");
      expect(src).toContain("shared/components/OAuthQrModal");
      expect(src).toContain("<OAuthQrModal");
      expect(src).toContain('const res = await rpcClient.startOAuth("qr", "add_account");');
      expect(src).toContain("setOauthQrUrl(landingUrl)");
      expect(src).toContain('showToast(String(res?.error || t("accounts.switchFailedToast")))');
      expect(src).not.toMatch(/await rpcClient\.startOAuth\("qr", "add_account"\);\s*}/);
    });
  });

  describe("APP-06 / D-06: TvSplitView spectrum leaf isolation", () => {
    it("keeps useSpectrumBands out of TvSplitView root and isolates it inside SpectrumVisualizer with throttling", () => {
      const tvSrc = readRepoFile("src/app/tv/TvSplitView.tsx");
      const rootStart = tvSrc.indexOf("export const TvSplitView:");
      expect(rootStart).toBeGreaterThan(-1);
      const rootBody = tvSrc.slice(rootStart);
      expect(rootBody).not.toContain("useSpectrumBands(");

      const sharedSrc = readRepoFile("src/app/tv/tvShared.tsx");
      const leafStart = sharedSrc.indexOf("export const SpectrumVisualizer:");
      expect(leafStart).toBeGreaterThan(-1);
      const leafBody = sharedSrc.slice(leafStart);
      expect(leafBody).toContain("useSpectrumBands(");
      expect(sharedSrc).toContain("SPECTRUM_ECO_THROTTLE_MS");
      expect(sharedSrc).toContain("document.hidden");
    });
  });

  describe("APP-10 / D-07: DeckifyOverlayWrapper idle IPC loop and guarded poll", () => {
    it("removes unconditional 500ms SetComposition(1) loop and guards 4s status poll", () => {
      const src = readRepoFile("src/app/overlay/DeckifyOverlayWrapper.tsx");
      const compStart = src.indexOf("const useGamescopeNotificationComposition");
      const compEnd = src.indexOf("const tvConnectedBox");
      const compBody = src.slice(compStart, compEnd);
      expect(compBody).not.toContain("setInterval(");
      expect(compBody).not.toContain("500");

      const pollStart = src.indexOf("function useOverlayStatusSync()");
      const pollEnd = src.indexOf("function useEcoActive()");
      const pollBody = src.slice(pollStart, pollEnd);
      expect(pollBody).toContain("useStatusSync");
      const statusSyncSrc = readRepoFile("src/core/stores/statusSync.ts");
      expect(statusSyncSrc).toContain("inFlight");
      expect(statusSyncSrc).toContain("ecoPaused");
      expect(statusSyncSrc).toContain("document.hidden");
    });
  });

  describe("FE-FEAT-03: AbortController refs with unmount abort", () => {
    it("uses useRef and unmount abort cleanup in ArtistsTab and LyricsTab", () => {
      const artistsSrc = readRepoFile("src/features/library/ArtistsTab.tsx");
      const lyricsSrc = readRepoFile("src/features/playback/LyricsTab.tsx");
      for (const src of [artistsSrc, lyricsSrc]) {
        expect(src).toContain("const controllerRef = useRef<AbortController | null>(null);");
        expect(src).toContain("controllerRef.current?.abort();");
        expect(src).not.toContain("const controllerRef: { current: AbortController | null } = { current: null };");
      }
    });
  });

  describe("FE-FEAT-04: parseKlyric NetEase YRC absolute timestamps & parentheses", () => {
    it("does not double absolute NetEase YRC word timestamps", () => {
      const raw = "[12340,2000](12340,400,0)Hello (12740,500,0)world";
      const parsed = parseKlyric(raw);
      expect(parsed).toHaveLength(1);
      expect(parsed[0].timeMs).toBe(12340);
      expect(parsed[0].words).toEqual([
        { start_ms: 12340, duration_ms: 400, text: "Hello " },
        { start_ms: 12740, duration_ms: 500, text: "world" },
      ]);
      expect(parsed[0].text).toBe("Hello world");
    });

    it("adds line startMs for relative KLYRIC word offsets", () => {
      const raw = "[12340,2000](0,400)Hello (400,500)world";
      const parsed = parseKlyric(raw);
      expect(parsed).toHaveLength(1);
      expect(parsed[0].words).toEqual([
        { start_ms: 12340, duration_ms: 400, text: "Hello " },
        { start_ms: 12740, duration_ms: 500, text: "world" },
      ]);
    });

    it("does not truncate words containing parentheses", () => {
      const raw = "[5000,3000](5000,400,0)Sing (yeah) (5400,500,0)now";
      const parsed = parseKlyric(raw);
      expect(parsed).toHaveLength(1);
      expect(parsed[0].words[0]).toEqual({ start_ms: 5000, duration_ms: 400, text: "Sing (yeah) " });
      expect(parsed[0].words[1]).toEqual({ start_ms: 5400, duration_ms: 500, text: "now" });
      expect(parsed[0].text).toBe("Sing (yeah) now");
    });
  });

  describe("FE-FEAT-05: NowPlayingTab preserves muted volume 0", () => {
    it("uses nullish coalescing instead of logical OR for status.volume", () => {
      const src = readRepoFile("src/features/playback/NowPlayingTab.tsx");
      expect(src).toContain("volume: status?.volume ?? 50");
      expect(src).not.toContain("volume: status?.volume || 50");
    });
  });
});
