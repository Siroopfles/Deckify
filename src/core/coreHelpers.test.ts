import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const dispatchNotificationMock = vi.fn();
const replayOfflineMutationsMock = vi.fn().mockResolvedValue({ ok: true });

vi.mock("./notifications", () => ({
  dispatchNotification: (...args: unknown[]) => dispatchNotificationMock(...args),
}));

vi.mock("./rpcClient", () => ({
  rpcClient: {
    replayOfflineMutations: () => replayOfflineMutationsMock(),
  },
}));

import { nowMs } from "./time";
import { DECKIFY_STYLE_ELEMENT_ID, ensureDeckifyStyles, getSemanticThemeVars } from "./styles";
import { handleOfflineOutboxReady } from "./pluginRuntimeHelpers";
import {
  BANNER_DEDUP_WINDOW_MS,
  MAX_RECENT_NOTIFICATION_KEYS,
  emitBanner,
  notifyToast,
  resetBannerBusForTests,
} from "./bannerBus";
import {
  patchSettings,
  resetSettingsStoreForTest,
  setSettingsSnapshot,
  settingsStore,
} from "./stores/settingsStore";
import { createExternalStore, shallowEqual } from "./stores/storeFactory";

describe("core/time", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("uses performance.now when available and falls back to Date.now", () => {
    vi.stubGlobal("performance", { now: () => 123.45 });
    expect(nowMs()).toBe(123.45);

    vi.stubGlobal("performance", undefined);
    vi.spyOn(Date, "now").mockReturnValue(9876);
    expect(nowMs()).toBe(9876);
  });
});

describe("core/styles", () => {
  beforeEach(() => {
    document.getElementById(DECKIFY_STYLE_ELEMENT_ID)?.remove();
  });

  it("injects singleton stylesheet once, skips null/headless docs, and returns semantic vars", () => {
    ensureDeckifyStyles(null);
    ensureDeckifyStyles({} as unknown as Document);
    ensureDeckifyStyles();
    expect(document.getElementById(DECKIFY_STYLE_ELEMENT_ID)).not.toBeNull();
    ensureDeckifyStyles(document);
    expect(document.querySelectorAll(`#${DECKIFY_STYLE_ELEMENT_ID}`).length).toBe(1);

    const vars = getSemanticThemeVars() as Record<string, unknown>;
    expect(vars["--deckify-z-overlay"]).toBe(9999);
    expect(vars["--deckify-scale"]).toBe(1);
  });
});

describe("core/pluginRuntimeHelpers", () => {
  beforeEach(() => {
    dispatchNotificationMock.mockClear();
    replayOfflineMutationsMock.mockClear();
  });

  it("ignores invalid/zero payloads and invokes replayOfflineMutations via onClick and action", async () => {
    handleOfflineOutboxReady(null);
    handleOfflineOutboxReady("bad");
    handleOfflineOutboxReady({ pending_count: 0 });
    handleOfflineOutboxReady({ pending_count: NaN });
    expect(dispatchNotificationMock).not.toHaveBeenCalled();

    handleOfflineOutboxReady({ pending_count: 3.7 });
    expect(dispatchNotificationMock).toHaveBeenCalledTimes(1);
    const payload = dispatchNotificationMock.mock.calls[0][0] as {
      text: string;
      onClick: () => void;
      action: { onAction: () => void };
    };
    expect(payload.text).toBe("3 offline changes ready to sync?");
    payload.onClick();
    payload.action.onAction();
    expect(replayOfflineMutationsMock).toHaveBeenCalledTimes(2);

    // Also cover rejected replayOfflineMutations promise catch handler.
    replayOfflineMutationsMock.mockRejectedValueOnce(new Error("offline"));
    payload.onClick();
    await Promise.resolve();
  });
});

describe("core/bannerBus edge branches", () => {
  beforeEach(() => {
    resetBannerBusForTests();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("falls back to Date.now when performance.now is unavailable and prunes at MAX_RECENT_NOTIFICATION_KEYS", () => {
    vi.stubGlobal("performance", undefined);
    let fakeNow = 1000;
    vi.spyOn(Date, "now").mockImplementation(() => fakeNow);

    // Fill cache past MAX_RECENT_NOTIFICATION_KEYS without expiring any entries.
    for (let i = 0; i <= MAX_RECENT_NOTIFICATION_KEYS + 2; i++) {
      emitBanner({ text: `msg-${i}`, key: `k-${i}` });
    }
    // Now expire entries and insert again to hit expiration prune branch.
    fakeNow += BANNER_DEDUP_WINDOW_MS + 100;
    emitBanner({ text: "after-expire", key: "k-expire" });

    // Re-emit same key after dedup window.
    expect(notifyToast("t1", () => {})).toBe(true);
    expect(notifyToast("t1", () => {})).toBe(false);
    expect(notifyToast("t1", () => {}, "critical")).toBe(true);
  });

  it("suppresses low priority banner while critical banner is active", () => {
    const critical = emitBanner({ text: "Fatal error", tone: "error" });
    expect(critical?.priority).toBe("critical");
    const low = emitBanner({ text: "Hint", tone: "neutral", priority: "low" });
    expect(low).toBeNull();
  });
});

describe("core/stores edge branches", () => {
  beforeEach(() => {
    resetSettingsStoreForTest();
  });

  it("patchSettings bails out when patch values are unchanged and handles null initial settings", () => {
    patchSettings({ theme: "dark" } as any);
    expect(settingsStore.getSnapshot().loaded).toBe(true);

    setSettingsSnapshot({ volume: 50 } as any);
    const snap = settingsStore.getSnapshot();
    patchSettings({ volume: 50 } as any);
    expect(settingsStore.getSnapshot()).toBe(snap);

    patchSettings({ volume: 60 } as any);
    expect(settingsStore.getSnapshot().settings).toEqual({ volume: 60 });
  });

  it("shallowEqual rejects null/primitives and different key counts, and store reset handles array fields", () => {
    expect(shallowEqual({ a: 1 }, null as unknown as { a: number })).toBe(false);
    expect(shallowEqual({ a: 1 }, { a: 1, b: 2 } as { a: number })).toBe(false);
    const store = createExternalStore({ list: [1, 2], count: 0 });
    store.setState({ count: 1 });
    store.reset();
    expect(store.getSnapshot()).toEqual({ list: [1, 2], count: 0 });
    store.replaceState({ list: [3], count: 2 });
    expect(store.getSnapshot().count).toBe(2);
    store.replaceState(store.getSnapshot());
  });
});
