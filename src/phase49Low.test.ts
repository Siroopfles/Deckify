import { describe, expect, it, vi } from "vitest";

vi.mock("react", () => ({
  useRef: <T,>(initial: T) => ({ current: initial }),
  useCallback: <T extends (...args: never[]) => unknown>(fn: T) => fn,
  useEffect: () => {},
  useMemo: <T,>(fn: () => T) => fn(),
  useState: <T,>(initial: T) => [initial, () => {}],
  forwardRef: (fn: unknown) => fn,
  createElement: () => null,
  useSyncExternalStore: <T,>(
    subscribe: (cb: () => void) => () => void,
    getSnapshot: () => T,
  ): T => {
    const unsub = subscribe(() => {});
    const val = getSnapshot();
    unsub();
    return val;
  },
}));
vi.mock("react/jsx-dev-runtime", () => ({
  jsxDEV: () => null,
  Fragment: "Fragment",
}));
vi.mock("react/jsx-runtime", () => ({
  jsx: () => null,
  jsxs: () => null,
  Fragment: "Fragment",
}));
vi.mock("@decky/ui", () => ({
  Focusable: () => null,
  DialogButton: () => null,
  PanelSectionRow: () => null,
  Router: {},
}));
vi.mock("@decky/api", () => ({
  toaster: { toast: vi.fn() },
  callable: () => vi.fn(),
  addEventListener: vi.fn(),
  removeEventListener: vi.fn(),
}));
vi.mock("react-icons/fa", () => ({
  FaArrowsAltV: () => null,
  FaCompactDisc: () => null,
  FaCompass: () => null,
  FaEllipsisH: () => null,
  FaExclamationTriangle: () => null,
  FaHeart: () => null,
  FaLock: () => null,
  FaMusic: () => null,
  FaRegHeart: () => null,
  FaSpotify: () => null,
  FaSync: () => null,
  FaTimes: () => null,
}));

import { formatMs } from "./utils";
import { shallowEqual } from "./core/stores/storeFactory";
import {
  modalNavStore,
  navigateModalBack,
  navigateModalMode,
  resetModalNavStoreForTest,
} from "./core/stores/modalNavStore";
import {
  patchSettings,
  resetSettingsStoreForTest,
  setSettingsSnapshot,
  settingsStore,
} from "./core/stores/settingsStore";
import { stripHtmlTags } from "./features/library/DiscoveryTab";
import { escapeCssAttrValue } from "./features/playback/QueueTab";

describe("Phase 49 Wave 5 LOW frontend regressions", () => {
  it("formatMs returns '0:00' for Infinity, NaN, and negative values (FE-CORE-28)", () => {
    expect(formatMs(Infinity)).toBe("0:00");
    expect(formatMs(-Infinity)).toBe("0:00");
    expect(formatMs(Number.NaN)).toBe("0:00");
    expect(formatMs(-5)).toBe("0:00");
    expect(formatMs(65_000)).toBe("1:05");
  });

  it("shallowEqual guards null/non-object inputs (FE-CORE-27)", () => {
    expect(shallowEqual(null as unknown as object, { a: 1 })).toBe(false);
    expect(shallowEqual({ a: 1 }, null as unknown as object)).toBe(false);
    expect(shallowEqual(null as unknown as object, null as unknown as object)).toBe(true);
    expect(shallowEqual({ a: 1, b: 2 }, { a: 1, b: 2 })).toBe(true);
  });

  it("patchSettings skips no-op notifications (FE-CORE-27)", () => {
    resetSettingsStoreForTest();
    setSettingsSnapshot({ audio_backend: "librespot" });
    const listener = vi.fn();
    const unsub = settingsStore.subscribe(listener);
    patchSettings({ audio_backend: "librespot" });
    expect(listener).not.toHaveBeenCalled();
    patchSettings({ audio_backend: "spotify_client" });
    expect(listener).toHaveBeenCalledTimes(1);
    unsub();
  });

  it("navigateModalBack updates state atomically (FE-CORE-27)", () => {
    resetModalNavStoreForTest();
    navigateModalMode("search");
    navigateModalMode("playlists");
    expect(modalNavStore.getSnapshot().activeMode).toBe("playlists");
    const target = navigateModalBack();
    expect(target).toBe("search");
    expect(modalNavStore.getSnapshot().activeMode).toBe("search");
    expect(modalNavStore.getSnapshot().history).toEqual(["now_playing"]);
  });

  it("escapeCssAttrValue escapes quotes and strips newlines (APP-29)", () => {
    expect(escapeCssAttrValue('a"b\nc\rd')).not.toMatch(/[\r\n]/);
    expect(escapeCssAttrValue('a"b')).toContain('\\"');
  });

  it("stripHtmlTags strips tags before decoding entities (FE-FEAT-25)", () => {
    expect(stripHtmlTags("<b>Hello</b> &lt;script&gt;alert(1)&lt;/script&gt;")).toBe(
      "Hello <script>alert(1)</script>",
    );
    expect(stripHtmlTags("<a href='x'><b>Play</b></a> now")).toBe("Play now");
  });
});
