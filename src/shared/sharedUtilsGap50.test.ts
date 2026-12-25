import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  CLASSIC_SPOTIFY_GREEN,
  STEAMOS_DECK_BLUE,
  clampAccentHsl,
  clearAccentCache,
  extractAccentFromDataUri,
  extractAccentFromImageData,
  hslToRgb,
  resolvePresetAccent,
  rgbToHsl,
} from "./utils/accentTheme";
import { computeListJump } from "./utils/listNavigation";
import { isSpokenContent } from "./utils/playback";
import { TriggerController } from "./utils/triggerController";

describe("accentTheme coverage gap tests", () => {
  const origImage = globalThis.Image;
  const origGetContext = HTMLCanvasElement.prototype.getContext;

  beforeEach(() => {
    clearAccentCache();
  });

  afterEach(() => {
    globalThis.Image = origImage;
    HTMLCanvasElement.prototype.getContext = origGetContext;
    vi.restoreAllMocks();
  });

  it("resolves preset accents and converts between RGB and HSL across all sectors", () => {
    expect(resolvePresetAccent("steamos_blue")).toEqual(STEAMOS_DECK_BLUE);
    expect(resolvePresetAccent("spotify_green")).toEqual(CLASSIC_SPOTIFY_GREEN);
    expect(resolvePresetAccent(undefined)).toEqual(CLASSIC_SPOTIFY_GREEN);

    // Grayscale
    expect(rgbToHsl(128, 128, 128).s).toBe(0);
    // Red max with g < b (wraps hue + 6)
    expect(rgbToHsl(255, 0, 120).h).toBeGreaterThan(300);
    // Green max
    expect(rgbToHsl(0, 255, 100).h).toBeGreaterThan(120);
    // Blue max
    expect(rgbToHsl(0, 50, 255).h).toBeGreaterThan(200);
    // High luminance (l > 0.5)
    expect(rgbToHsl(240, 200, 220).l).toBeGreaterThan(0.5);

    // hslToRgb all branches
    expect(hslToRgb(120, 0, 0.5)).toEqual({ r: 128, g: 128, b: 128 });
    expect(hslToRgb(30, 0.8, 0.3).r).toBeGreaterThan(0);
    expect(hslToRgb(150, 0.8, 0.7).g).toBeGreaterThan(0);
    expect(hslToRgb(250, 0.8, 0.5).b).toBeGreaterThan(0);

    // clampAccentHsl
    expect(clampAccentHsl(100, 0.1, 0.2)).toEqual({ h: 100, s: 0.45, l: 0.55 });
    expect(clampAccentHsl(100, 1.5, 0.95)).toEqual({ h: 100, s: 1, l: 0.75 });
  });

  it("extracts dominant accent from image data and skips transparent/extreme pixels", () => {
    const empty = new Uint8ClampedArray([
      0, 0, 0, 0, // transparent
      255, 255, 255, 255, // too light
      5, 5, 5, 255, // too dark
      128, 128, 128, 255, // too desaturated
    ]);
    expect(extractAccentFromImageData(empty)).toEqual(CLASSIC_SPOTIFY_GREEN);

    const vibrantBlue = new Uint8ClampedArray([
      30, 120, 240, 255,
      35, 125, 245, 255,
      200, 30, 30, 255,
    ]);
    const color = extractAccentFromImageData(vibrantBlue);
    expect(color.hex).toMatch(/^#[0-9A-F]{6}$/);
    expect(color.rgb).toMatch(/^\d+, \d+, \d+$/);
  });

  it("extracts accent from data URI with caching, error fallback, null ctx, and LRU eviction", async () => {
    expect(await extractAccentFromDataUri("")).toEqual(CLASSIC_SPOTIFY_GREEN);
    expect(await extractAccentFromDataUri("https://example.com/a.png")).toEqual(CLASSIC_SPOTIFY_GREEN);

    // Image onerror
    globalThis.Image = class MockErrImg {
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      set src(_v: string) {
        this.onerror?.();
      }
    } as unknown as typeof Image;
    expect(await extractAccentFromDataUri("data:image/png;base64,err", "k-err")).toEqual(CLASSIC_SPOTIFY_GREEN);

    // Image onload + null canvas context
    globalThis.Image = class MockOkImg {
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      set src(_v: string) {
        this.onload?.();
      }
    } as unknown as typeof Image;
    HTMLCanvasElement.prototype.getContext = vi.fn(() => null) as unknown as typeof origGetContext;
    expect(await extractAccentFromDataUri("data:image/png;base64,noctx", "k-noctx")).toEqual(CLASSIC_SPOTIFY_GREEN);

    // Image onload + valid canvas context + caching + LRU eviction (>64 entries)
    HTMLCanvasElement.prototype.getContext = vi.fn(() => ({
      drawImage: vi.fn(),
      getImageData: vi.fn(() => ({
        data: new Uint8ClampedArray([20, 180, 90, 255]),
      })),
    })) as unknown as typeof origGetContext;

    const first = await extractAccentFromDataUri("data:image/png;base64,ok", "k-0");
    const cached = await extractAccentFromDataUri("data:image/png;base64,ok", "k-0");
    expect(cached).toEqual(first);

    for (let i = 1; i <= 65; i++) {
      await extractAccentFromDataUri(`data:image/png;base64,ok${i}`, `k-${i}`);
    }
    expect(first.hex).toMatch(/^#[0-9A-F]{6}$/);
  });
});

describe("other shared utils edge branches", () => {
  it("covers listNavigation empty and single-page cases", () => {
    expect(computeListJump([], 0, 1, 8, false)).toBeNull();
    expect(computeListJump(["A", "B"], 0, -1, 8, true)?.targetIndex).toBe(0);
    expect(computeListJump(["A", "B"], 1, 1, 8, true)?.targetIndex).toBe(1);
  });

  it("covers playback isSpokenContent fallback", () => {
    expect(isSpokenContent(null)).toBe(false);
    expect(isSpokenContent({ uri: "spotify:episode:1" })).toBe(true);
    expect(isSpokenContent({ uri: "spotify:track:1" })).toBe(false);
  });

  it("covers TriggerController reset and hysteresis", () => {
    const ctrl = new TriggerController();
    expect(ctrl.processTrigger("L2", 0.9, 100)).toBe(true);
    expect(ctrl.processTrigger("L2", 0.9, 150)).toBe(false);
    ctrl.reset();
    expect(ctrl.processTrigger("L2", 0.9, 200)).toBe(true);
  });
});
