import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

vi.mock("@decky/api", () => ({
  callable: () => vi.fn(async () => ({ ok: false })),
}));

import {
  CLASSIC_SPOTIFY_GREEN,
  STEAMOS_DECK_BLUE,
  DEFAULT_DARK_BG_HEX,
  DEFAULT_ELEVATED_BG_HEX,
  WCAG_TEXT_CONTRAST_MIN,
  WCAG_UI_CONTRAST_MIN,
  resolvePresetAccent,
  clampAccentHsl,
  extractAccentFromImageData,
  extractAccentFromDataUri,
  clearAccentCache,
  rgbToHsl,
  relativeLuminance,
  contrastRatio,
  ensureAccessibleAccent,
} from "./accentTheme";
import {
  ACCENT_TRANSITION_NORMAL,
  syncThemeFromState,
  getActiveAccent,
  getAnimationsSuspended,
  registerThemeDocument,
  resetThemeBusForTest,
} from "../../core/themeBus";
import { DECKIFY_STYLE_ELEMENT_ID, ensureDeckifyStyles } from "../../core/styles";
import { imgMemoryCache } from "../components/imagePipeline";

describe("accentTheme", () => {
  beforeEach(() => {
    clearAccentCache();
    resetThemeBusForTest();
    imgMemoryCache.clear();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("resolves preset accent modes deterministically", () => {
    expect(resolvePresetAccent("spotify_green")).toEqual(CLASSIC_SPOTIFY_GREEN);
    expect(resolvePresetAccent("steamos_blue")).toEqual(STEAMOS_DECK_BLUE);
    expect(resolvePresetAccent(undefined)).toEqual(CLASSIC_SPOTIFY_GREEN);
    expect(resolvePresetAccent("dynamic_album")).toEqual(CLASSIC_SPOTIFY_GREEN);
  });

  it("clamps HSL lightness to [0.55, 0.75] and saturation to >= 0.45", () => {
    const dark = clampAccentHsl(220, 0.2, 0.1);
    expect(dark.l).toBeCloseTo(0.55, 5);
    expect(dark.s).toBeCloseTo(0.45, 5);

    const bright = clampAccentHsl(120, 0.9, 0.92);
    expect(bright.l).toBeCloseTo(0.75, 5);
    expect(bright.s).toBeCloseTo(0.9, 5);

    const mid = clampAccentHsl(30, 0.65, 0.6);
    expect(mid.l).toBeCloseTo(0.6, 5);
    expect(mid.s).toBeCloseTo(0.65, 5);
  });

  it("extracts dominant vibrant hue and enforces L >= 55%", () => {
    // 4x4 dark crimson pixels (120, 10, 20, 255)
    const pixels = new Uint8ClampedArray(16 * 4);
    for (let i = 0; i < 16; i++) {
      pixels[i * 4] = 120;
      pixels[i * 4 + 1] = 10;
      pixels[i * 4 + 2] = 20;
      pixels[i * 4 + 3] = 255;
    }

    const accent = extractAccentFromImageData(pixels);
    expect(accent.hex).not.toBe(CLASSIC_SPOTIFY_GREEN.hex);
    const [r, g, b] = accent.rgb.split(",").map((v) => Number(v.trim()));
    const hsl = rgbToHsl(r, g, b);
    expect(hsl.l).toBeGreaterThanOrEqual(0.54);
  });

  it("falls back to Classic Spotify Green for grayscale or transparent pixels", () => {
    const gray = new Uint8ClampedArray(4 * 4);
    for (let i = 0; i < 4; i++) {
      gray[i * 4] = 128;
      gray[i * 4 + 1] = 128;
      gray[i * 4 + 2] = 128;
      gray[i * 4 + 3] = 255;
    }
    expect(extractAccentFromImageData(gray)).toEqual(CLASSIC_SPOTIFY_GREEN);

    const transparent = new Uint8ClampedArray(4 * 4);
    for (let i = 0; i < 4; i++) {
      transparent[i * 4] = 255;
      transparent[i * 4 + 1] = 0;
      transparent[i * 4 + 2] = 0;
      transparent[i * 4 + 3] = 64;
    }
    expect(extractAccentFromImageData(transparent)).toEqual(CLASSIC_SPOTIFY_GREEN);
  });

  it("rejects external https:// URLs without creating Image or canvas", async () => {
    const imageSpy = vi.fn();
    vi.stubGlobal("Image", imageSpy);

    const result = await extractAccentFromDataUri("https://i.scdn.co/image/abc123");
    expect(result).toEqual(CLASSIC_SPOTIFY_GREEN);
    expect(imageSpy).not.toHaveBeenCalled();
  });

  it("computes WCAG 2.x relative luminance and contrast ratio accurately", () => {
    expect(relativeLuminance(0, 0, 0)).toBeCloseTo(0, 5);
    expect(relativeLuminance(255, 255, 255)).toBeCloseTo(1, 5);
    expect(contrastRatio("#FFFFFF", "#000000")).toBeCloseTo(21, 1);
    expect(contrastRatio("#0E141B", "#0E141B")).toBeCloseTo(1, 5);
    expect(contrastRatio("not-a-hex", "#0E141B")).toBe(1);
  });

  it("ensures preset accents meet >= 4.5:1 WCAG text contrast against dark-slate backgrounds", () => {
    for (const preset of [CLASSIC_SPOTIFY_GREEN, STEAMOS_DECK_BLUE]) {
      for (const bg of [DEFAULT_DARK_BG_HEX, DEFAULT_ELEVATED_BG_HEX]) {
        expect(contrastRatio(preset.hex, bg)).toBeGreaterThanOrEqual(WCAG_TEXT_CONTRAST_MIN);
      }
    }
  });

  it("lifts dark low-luminance accents along HSL lightness without collapsing hue", () => {
    const darkNavy = { hex: "#141B33", rgb: "20, 27, 51" };
    expect(contrastRatio(darkNavy.hex, DEFAULT_DARK_BG_HEX)).toBeLessThan(WCAG_UI_CONTRAST_MIN);

    const liftedUi = ensureAccessibleAccent(darkNavy, DEFAULT_ELEVATED_BG_HEX, WCAG_UI_CONTRAST_MIN);
    expect(contrastRatio(liftedUi.hex, DEFAULT_DARK_BG_HEX)).toBeGreaterThanOrEqual(WCAG_UI_CONTRAST_MIN);
    expect(contrastRatio(liftedUi.hex, DEFAULT_ELEVATED_BG_HEX)).toBeGreaterThanOrEqual(WCAG_UI_CONTRAST_MIN);

    const liftedText = ensureAccessibleAccent(darkNavy, DEFAULT_DARK_BG_HEX, WCAG_TEXT_CONTRAST_MIN);
    expect(contrastRatio(liftedText.hex, DEFAULT_DARK_BG_HEX)).toBeGreaterThanOrEqual(WCAG_TEXT_CONTRAST_MIN);

    const [r, g, b] = liftedText.rgb.split(",").map((v) => Number(v.trim()));
    const origHsl = rgbToHsl(20, 27, 51);
    const liftedHsl = rgbToHsl(r, g, b);
    expect(Math.abs(liftedHsl.h - origHsl.h)).toBeLessThan(15);

    // Already-accessible accents pass through unchanged
    expect(ensureAccessibleAccent(CLASSIC_SPOTIFY_GREEN)).toBe(CLASSIC_SPOTIFY_GREEN);
    // Invalid hex falls back cleanly to CLASSIC_SPOTIFY_GREEN
    expect(ensureAccessibleAccent({ hex: "bad", rgb: "0, 0, 0" })).toEqual(CLASSIC_SPOTIFY_GREEN);
  });

  it("guarantees extracted album-art accents meet WCAG >= 3.0:1 UI contrast", () => {
    // Pure deep indigo pixels (20, 15, 160, 255)
    const pixels = new Uint8ClampedArray(16 * 4);
    for (let i = 0; i < 16; i++) {
      pixels[i * 4] = 20;
      pixels[i * 4 + 1] = 15;
      pixels[i * 4 + 2] = 160;
      pixels[i * 4 + 3] = 255;
    }

    const accent = extractAccentFromImageData(pixels);
    expect(contrastRatio(accent.hex, DEFAULT_DARK_BG_HEX)).toBeGreaterThanOrEqual(WCAG_UI_CONTRAST_MIN);
    expect(contrastRatio(accent.hex, DEFAULT_ELEVATED_BG_HEX)).toBeGreaterThanOrEqual(WCAG_UI_CONTRAST_MIN);
  });
});

describe("themeBus", () => {
  beforeEach(() => {
    clearAccentCache();
    resetThemeBusForTest();
    imgMemoryCache.clear();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("synchronizes :root CSS custom properties and transition state via themeBus", async () => {
    const styleMap = new Map<string, string>();
    vi.stubGlobal("document", {
      documentElement: {
        style: {
          setProperty: (k: string, v: string) => styleMap.set(k, v),
        },
      },
    });

    await syncThemeFromState({
      accentTheme: "steamos_blue",
      artworkUrl: null,
      animationsSuspended: false,
    });

    expect(getActiveAccent()).toEqual(STEAMOS_DECK_BLUE);
    expect(getAnimationsSuspended()).toBe(false);
    expect(styleMap.get("--deckify-accent")).toBe("#1A9FFF");
    expect(styleMap.get("--deckify-accent-rgb")).toBe("26, 159, 255");
    expect(styleMap.get("--deckify-accent-transition")).toBe(ACCENT_TRANSITION_NORMAL);

    await syncThemeFromState({
      accentTheme: "spotify_green",
      artworkUrl: null,
      animationsSuspended: true,
    });

    expect(getActiveAccent()).toEqual(CLASSIC_SPOTIFY_GREEN);
    expect(getAnimationsSuspended()).toBe(true);
    expect(styleMap.get("--deckify-accent")).toBe("#1DB954");
    expect(styleMap.get("--deckify-accent-rgb")).toBe("29, 185, 84");
    expect(styleMap.get("--deckify-accent-transition")).toBe("none");
  });

  it("injects <style id='deckify-semantic-tokens'> into targetDoc.head once and guards missing head", () => {
    const appended: unknown[] = [];
    const byId = new Map<string, unknown>();
    const mockDoc = {
      head: {
        appendChild: (el: { id: string }) => {
          appended.push(el);
          byId.set(el.id, el);
        },
      },
      getElementById: (id: string) => byId.get(id) ?? null,
      createElement: () => ({ id: "", textContent: "" }),
    } as unknown as Document;

    ensureDeckifyStyles(mockDoc);
    ensureDeckifyStyles(mockDoc);
    expect(appended).toHaveLength(1);
    expect(byId.has(DECKIFY_STYLE_ELEMENT_ID)).toBe(true);

    // No-op when head is missing
    const noHeadDoc = { head: null } as unknown as Document;
    expect(() => ensureDeckifyStyles(noHeadDoc)).not.toThrow();
  });

  it("registers secondary CEF ownerDocument, syncs CSS vars across windows, and prunes disconnected docs", async () => {
    const createMockDoc = () => {
      const styleMap = new Map<string, string>();
      const appended: unknown[] = [];
      const byId = new Map<string, unknown>();
      const doc = {
        defaultView: {},
        head: {
          appendChild: (el: { id: string }) => {
            appended.push(el);
            byId.set(el.id, el);
          },
        },
        documentElement: {
          style: {
            setProperty: (k: string, v: string) => styleMap.set(k, v),
          },
        },
        getElementById: (id: string) => byId.get(id) ?? null,
        createElement: () => ({ id: "", textContent: "" }),
      } as unknown as Document;
      return { doc, styleMap, appended };
    };

    const qamDoc = createMockDoc();
    const bpmDoc = createMockDoc();

    const unregisterQam = registerThemeDocument(qamDoc.doc);
    registerThemeDocument(bpmDoc.doc);

    expect(qamDoc.appended).toHaveLength(1);
    expect(qamDoc.styleMap.get("--deckify-accent")).toBe(CLASSIC_SPOTIFY_GREEN.hex);
    expect(qamDoc.styleMap.get("--deckify-focus-ring")).toBe(`2px solid ${CLASSIC_SPOTIFY_GREEN.hex}`);
    expect(bpmDoc.appended).toHaveLength(1);

    await syncThemeFromState({
      accentTheme: "steamos_blue",
      artworkUrl: null,
      animationsSuspended: false,
    });

    expect(qamDoc.styleMap.get("--deckify-accent")).toBe(STEAMOS_DECK_BLUE.hex);
    expect(qamDoc.styleMap.get("--deckify-accent-rgb")).toBe(STEAMOS_DECK_BLUE.rgb);
    expect(qamDoc.styleMap.get("--deckify-focus-ring")).toBe(`2px solid ${STEAMOS_DECK_BLUE.hex}`);
    expect(bpmDoc.styleMap.get("--deckify-accent")).toBe(STEAMOS_DECK_BLUE.hex);

    // Disconnect bpmDoc and unregister qamDoc -> neither should receive subsequent updates
    (bpmDoc.doc as { defaultView: unknown }).defaultView = null;
    unregisterQam();

    await syncThemeFromState({
      accentTheme: "spotify_green",
      artworkUrl: null,
      animationsSuspended: true,
    });

    expect(qamDoc.styleMap.get("--deckify-accent")).toBe(STEAMOS_DECK_BLUE.hex);
    expect(bpmDoc.styleMap.get("--deckify-accent")).toBe(STEAMOS_DECK_BLUE.hex);
  });
});
