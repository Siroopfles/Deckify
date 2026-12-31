import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mockFetchWithQueueAndCache = vi.fn<(url: string) => Promise<string | null>>();
const mockImgMemoryCache = new Map<string, string>();
const mockExtractAccentFromDataUri = vi.fn<
  (dataUri: string, cacheKey?: string) => Promise<{ hex: string; rgb: string }>
>();

vi.mock("react", () => {
  const cleanups: Array<() => void> = [];
  return {
    useState: vi.fn((init: unknown) => {
      const value = typeof init === "function" ? (init as () => unknown)() : init;
      return [value, vi.fn()];
    }),
    useEffect: vi.fn((effect: () => void | (() => void)) => {
      const cleanup = effect();
      if (typeof cleanup === "function") {
        cleanups.push(cleanup);
      }
    }),
    default: {},
  };
});

vi.mock("../shared/components/imagePipeline", () => ({
  fetchWithQueueAndCache: (url: string) => mockFetchWithQueueAndCache(url),
  imgMemoryCache: {
    get: (url: string) => mockImgMemoryCache.get(url),
    set: (url: string, value: string) => mockImgMemoryCache.set(url, value),
    clear: () => mockImgMemoryCache.clear(),
  },
}));

vi.mock("../shared/utils/accentTheme", () => ({
  CLASSIC_SPOTIFY_GREEN: { hex: "#1DB954", rgb: "29, 185, 84" },
  DEFAULT_ELEVATED_BG_HEX: "#1A222C",
  WCAG_TEXT_CONTRAST_MIN: 4.5,
  ensureAccessibleAccent: (color: { hex: string; rgb: string }) => color,
  resolvePresetAccent: (mode: string) => {
    if (mode === "blue") return { hex: "#1A9FFF", rgb: "26, 159, 255" };
    return { hex: "#1DB954", rgb: "29, 185, 84" };
  },
  extractAccentFromDataUri: (dataUri: string, cacheKey?: string) =>
    mockExtractAccentFromDataUri(dataUri, cacheKey),
}));

import { useEffect, useState } from "react";
import {
  DECKIFY_CSS_TOKENS,
  DECKIFY_STYLE_ELEMENT_ID,
  ensureDeckifyStyles,
  getSemanticThemeVars,
} from "./styles";
import {
  ACCENT_TRANSITION_NORMAL,
  DECKIFY_SURFACE_HOVER_VALUE,
  getActiveAccent,
  getAnimationsSuspended,
  getThemeCssVars,
  registerThemeDocument,
  resetThemeBusForTest,
  syncThemeFromState,
  useAccentTheme,
} from "./themeBus";

function createFakeDoc(options: { withStyle?: boolean; defaultView?: object | null } = {}) {
  const props = new Map<string, string>();
  const style =
    options.withStyle === false
      ? undefined
      : {
          setProperty: vi.fn((k: string, v: string) => {
            props.set(k, v);
          }),
        };
  const head = {
    appendChild: vi.fn(),
  };
  const doc = {
    head,
    defaultView: options.defaultView === undefined ? {} : options.defaultView,
    documentElement: style ? { style } : undefined,
    getElementById: vi.fn(() => ({ id: "deckify-semantic-tokens" })),
    createElement: vi.fn(() => ({ id: "", textContent: "" })),
  };
  return { doc: doc as unknown as Document, props, style };
}

function createDeferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

describe("themeBus", () => {
  const savedDocumentDesc = Object.getOwnPropertyDescriptor(globalThis, "document");

  beforeEach(() => {
    vi.clearAllMocks();
    mockImgMemoryCache.clear();
    resetThemeBusForTest();
    mockFetchWithQueueAndCache.mockResolvedValue(null);
    mockExtractAccentFromDataUri.mockResolvedValue({ hex: "#FF5500", rgb: "255, 85, 0" });
  });

  afterEach(() => {
    if (savedDocumentDesc) {
      Object.defineProperty(globalThis, "document", savedDocumentDesc);
    } else {
      delete (globalThis as Record<string, unknown>).document;
    }
    resetThemeBusForTest();
  });

  it("handles missing documentElement.style safely and skips duplicate globalDoc registration", async () => {
    const noStyleDoc = createFakeDoc({ withStyle: false });
    const unregisterNoStyle = registerThemeDocument(noStyleDoc.doc);
    expect(noStyleDoc.style).toBeUndefined();
    unregisterNoStyle();

    const globalFake = createFakeDoc();
    Object.defineProperty(globalThis, "document", {
      value: globalFake.doc,
      configurable: true,
      writable: true,
    });

    const unregisterGlobal = registerThemeDocument(globalFake.doc);
    const detachedFake = createFakeDoc({ defaultView: null });
    registerThemeDocument(detachedFake.doc);

    const secondaryFake = createFakeDoc();
    const unregisterSecondary = registerThemeDocument(secondaryFake.doc);

    await syncThemeFromState({ accentTheme: "blue" as never, animationsSuspended: true });

    // globalFake received variables once per sync (duplicate in registeredDocuments skipped)
    expect(globalFake.props.get("--deckify-accent")).toBe("#1A9FFF");
    expect(globalFake.props.get("--deckify-accent-transition")).toBe("none");
    expect(secondaryFake.props.get("--deckify-accent")).toBe("#1A9FFF");
    expect(secondaryFake.props.get("--deckify-focus-ring")).toBe("2px solid #1A9FFF");

    // Global doc is intentionally not deleted by its unregister callback
    unregisterGlobal();
    unregisterSecondary();

    await syncThemeFromState({ accentTheme: "spotify_green", animationsSuspended: false });
    expect(globalFake.props.get("--deckify-accent-transition")).toBe(ACCENT_TRANSITION_NORMAL);
    expect(secondaryFake.props.get("--deckify-accent")).toBe("#1A9FFF");

    // Null doc registration returns no-op cleanup
    const noop = registerThemeDocument(null);
    expect(() => noop()).not.toThrow();
  });

  it("resolves artwork via data URI, memory cache, and fetch fallback in dynamic_album mode", async () => {
    const fakeDoc = createFakeDoc();
    registerThemeDocument(fakeDoc.doc);

    // 1. Missing artworkUrl falls back to classic green
    await syncThemeFromState({ accentTheme: "dynamic_album", artworkUrl: null });
    expect(getActiveAccent()).toEqual({ hex: "#1DB954", rgb: "29, 185, 84" });

    // 2. Direct data:image/ URI bypasses cache and fetch
    mockExtractAccentFromDataUri.mockResolvedValueOnce({ hex: "#AA00FF", rgb: "170, 0, 255" });
    await syncThemeFromState({
      accentTheme: "dynamic_album",
      artworkUrl: "data:image/png;base64,abc",
      animationsSuspended: true,
    });
    expect(getAnimationsSuspended()).toBe(true);
    expect(getActiveAccent()).toEqual({ hex: "#AA00FF", rgb: "170, 0, 255" });
    expect(mockFetchWithQueueAndCache).not.toHaveBeenCalled();

    // 3. Memory cache hit avoids network fetch
    mockImgMemoryCache.set("https://i.scdn.co/cached", "data:image/jpeg;base64,cached");
    mockExtractAccentFromDataUri.mockResolvedValueOnce({ hex: "#00CCAA", rgb: "0, 204, 170" });
    await syncThemeFromState({
      accentTheme: "dynamic_album",
      artworkUrl: "https://i.scdn.co/cached",
    });
    expect(getActiveAccent()).toEqual({ hex: "#00CCAA", rgb: "0, 204, 170" });
    expect(mockFetchWithQueueAndCache).not.toHaveBeenCalled();

    // 4. Cache miss falls back to fetchWithQueueAndCache returning null -> classic green
    mockFetchWithQueueAndCache.mockResolvedValueOnce(null);
    await syncThemeFromState({
      accentTheme: "dynamic_album",
      artworkUrl: "https://i.scdn.co/missing",
    });
    expect(mockFetchWithQueueAndCache).toHaveBeenCalledWith("https://i.scdn.co/missing");
    expect(getActiveAccent()).toEqual({ hex: "#1DB954", rgb: "29, 185, 84" });
  });

  it("drops stale dynamic_album results when a newer request supersedes either async step", async () => {
    const deferredFetch = createDeferred<string | null>();
    mockFetchWithQueueAndCache.mockReturnValueOnce(deferredFetch.promise);

    // First request waits on resolveArtworkDataUri while toggling animationsSuspended
    const req1 = syncThemeFromState({
      accentTheme: "dynamic_album",
      artworkUrl: "https://i.scdn.co/slow-1",
      animationsSuspended: true,
    });
    expect(getAnimationsSuspended()).toBe(true);

    // Second request supersedes req1
    await syncThemeFromState({ accentTheme: "blue" as never, animationsSuspended: false });
    deferredFetch.resolve("data:image/png;base64,stale");
    await req1;
    expect(getActiveAccent()).toEqual({ hex: "#1A9FFF", rgb: "26, 159, 255" });
    expect(mockExtractAccentFromDataUri).not.toHaveBeenCalled();

    // Stale guard after extractAccentFromDataUri
    const deferredExtract = createDeferred<{ hex: string; rgb: string }>();
    mockExtractAccentFromDataUri.mockReturnValueOnce(deferredExtract.promise);

    const req2 = syncThemeFromState({
      accentTheme: "dynamic_album",
      artworkUrl: "data:image/png;base64,slow-extract",
    });
    await Promise.resolve();
    await syncThemeFromState({ accentTheme: "spotify_green" });
    deferredExtract.resolve({ hex: "#DEAD00", rgb: "222, 173, 0" });
    await req2;
    expect(getActiveAccent()).toEqual({ hex: "#1DB954", rgb: "29, 185, 84" });
  });

  it("returns CSS vars and manages useAccentTheme subscriber updates and cleanup", async () => {
    const vars = getThemeCssVars();
    expect(vars).toMatchObject({
      "--deckify-accent": "#1DB954",
      "--deckify-accent-rgb": "29, 185, 84",
      "--deckify-accent-transition": ACCENT_TRANSITION_NORMAL,
      "--deckify-focus-ring": "2px solid #1DB954",
    });

    const setState = vi.fn();
    let cleanup: (() => void) | undefined;
    vi.mocked(useState).mockReturnValueOnce([
      { accent: { hex: "#1DB954", rgb: "29, 185, 84" }, animationsSuspended: false },
      setState,
    ]);
    vi.mocked(useEffect).mockImplementationOnce((fn: () => void | (() => void)) => {
      const res = fn();
      if (typeof res === "function") cleanup = res;
    });

    const hookState = useAccentTheme();
    expect(hookState.accent).toEqual({ hex: "#1DB954", rgb: "29, 185, 84" });

    // Triggering subscriber update with identical state returns previous reference
    const firstUpdater = setState.mock.calls[0]?.[0] as (prev: unknown) => unknown;
    const prev = { accent: { hex: "#1DB954", rgb: "29, 185, 84" }, animationsSuspended: false };
    expect(firstUpdater(prev)).toBe(prev);

    // Triggering real theme change notifies subscriber with new state
    await syncThemeFromState({ accentTheme: "blue" as never, animationsSuspended: true });
    const latestUpdater = setState.mock.calls[setState.mock.calls.length - 1]?.[0] as (
      p: unknown,
    ) => unknown;
    expect(latestUpdater(prev)).toEqual({
      accent: { hex: "#1A9FFF", rgb: "26, 159, 255" },
      animationsSuspended: true,
    });

    cleanup?.();
  });

  it("injects .deckify-* utilities and keeps --deckify-surface-hover decoupled from --gpSystemLightGrey", () => {
    const vars = getSemanticThemeVars() as Record<string, string | number>;
    expect(String(vars["--deckify-surface-hover"])).not.toContain("gpSystemLightGrey");
    expect(vars["--deckify-surface-hover"]).toBe(DECKIFY_SURFACE_HOVER_VALUE);
    expect(String(vars["--deckify-text-muted"])).toContain("gpSystemLightGrey");

    const surfaceHoverLine = DECKIFY_CSS_TOKENS.split("\n").find((l) =>
      l.includes("--deckify-surface-hover:"),
    );
    expect(surfaceHoverLine).toBeDefined();
    expect(surfaceHoverLine).not.toContain("gpSystemLightGrey");

    const injected: Array<{ id: string; textContent: string }> = [];
    const doc = {
      head: { appendChild: (el: { id: string; textContent: string }) => injected.push(el) },
      getElementById: () => null,
      createElement: () => ({ id: "", textContent: "" }),
    } as unknown as Document;

    ensureDeckifyStyles(doc);
    expect(injected).toHaveLength(1);
    expect(injected[0].id).toBe(DECKIFY_STYLE_ELEMENT_ID);
    expect(injected[0].textContent).toContain(".deckify-card");
    expect(injected[0].textContent).toContain(".deckify-btn-primary");
    expect(injected[0].textContent).toContain(".deckify-overlay");
    expect(injected[0].textContent).toContain(".deckify-tabular");
  });
});
