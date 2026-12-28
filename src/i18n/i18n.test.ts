import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const getLocaleMock = vi.fn();

vi.mock("@decky/ui", () => ({
  showModal: vi.fn(),
}));

vi.mock("@decky/api", () => ({
  addEventListener: vi.fn(),
  removeEventListener: vi.fn(),
  toaster: { toast: vi.fn() },
  callable: (name: string) => {
    if (name === "get_locale") {
      return getLocaleMock;
    }
    return vi.fn();
  },
}));

vi.mock("../app/modal/DeckifyExpandedModal", () => ({
  DeckifyExpandedModal: () => null,
}));

import {
  LOCALE_DICTIONARIES,
  SUPPORTED_LOCALES,
  clearLoadedLocales,
  detectSteamLocale,
  formatPlural,
  getResolvedLocale,
  getUiLanguage,
  isLocaleLoaded,
  loadLocale,
  setUiLanguage,
  translate,
} from "./index";
import { en } from "./locales/en";

const LOCALE_JSON_DIR = path.resolve(__dirname, "../../py_modules/assets/locales");

function readLocaleJson(code: string): Record<string, unknown> {
  const filePath = path.join(LOCALE_JSON_DIR, `${code}.json`);
  return JSON.parse(fs.readFileSync(filePath, "utf8")) as Record<string, unknown>;
}

function collectLeafKeys(obj: Record<string, unknown>, prefix = ""): string[] {
  const keys: string[] = [];
  for (const [k, v] of Object.entries(obj)) {
    const full = prefix ? `${prefix}.${k}` : k;
    if (typeof v === "string") {
      keys.push(full);
    } else if (v && typeof v === "object") {
      keys.push(...collectLeafKeys(v as Record<string, unknown>, full));
    }
  }
  return keys.sort();
}

describe("Deckify i18n engine (on-demand RPC loading)", () => {
  beforeEach(() => {
    clearLoadedLocales();
    getLocaleMock.mockReset();
  });

  afterEach(() => {
    vi.useRealTimers();
    setUiLanguage("auto");
    clearLoadedLocales();
    vi.unstubAllGlobals();
  });

  it("bundles only English inline and loads all 9 locale JSON assets with 100% key parity", async () => {
    expect(SUPPORTED_LOCALES).toEqual([
      "en",
      "nl",
      "de",
      "fr",
      "es",
      "ja",
      "zh-CN",
      "ko",
      "pt-BR",
    ]);

    expect(isLocaleLoaded("en")).toBe(true);
    expect(isLocaleLoaded("nl")).toBe(false);
    expect(Object.keys(LOCALE_DICTIONARIES)).toEqual(["en"]);

    const enKeys = collectLeafKeys(en as unknown as Record<string, unknown>);
    expect(enKeys.length).toBeGreaterThan(50);

    for (const locale of SUPPORTED_LOCALES) {
      const jsonDict = readLocaleJson(locale);
      const localeKeys = collectLeafKeys(jsonDict);
      expect(localeKeys, `parity for ${locale}`).toEqual(enKeys);

      getLocaleMock.mockResolvedValueOnce({ ok: true, code: locale, dictionary: jsonDict });
      await loadLocale(locale);

      for (const k of localeKeys) {
        const val = translate(k as Parameters<typeof translate>[0], undefined, locale);
        expect(val.trim().length).toBeGreaterThan(0);
      }
    }
  });

  it("caches loaded locales in memory and never calls RPC for inline en", async () => {
    await loadLocale("en");
    expect(getLocaleMock).not.toHaveBeenCalled();

    const nlDict = readLocaleJson("nl");
    getLocaleMock.mockResolvedValueOnce({ ok: true, code: "nl", dictionary: nlDict });

    await loadLocale("nl");
    expect(isLocaleLoaded("nl")).toBe(true);
    expect(translate("common.playTrack", undefined, "nl")).toBe("Nummer afspelen");
    expect(getLocaleMock).toHaveBeenCalledTimes(1);

    // Second call uses in-memory cache
    await loadLocale("nl");
    expect(getLocaleMock).toHaveBeenCalledTimes(1);
  });

  it("falls back gracefully to English while loading or when RPC fails/rejects", async () => {
    getLocaleMock.mockRejectedValueOnce(new Error("RPC unavailable"));
    const fallbackDict = await loadLocale("de");
    expect(fallbackDict).toBe(en);
    expect(isLocaleLoaded("de")).toBe(false);
    expect(translate("common.playTrack", undefined, "de")).toBe("Play Track");

    getLocaleMock.mockResolvedValueOnce({ ok: false, error: "unsupported_locale" });
    const rejected = await loadLocale("../etc/passwd" as unknown as "en");
    expect(rejected).toBe(en);
    expect(getLocaleMock).toHaveBeenCalledTimes(1); // Invalid code rejected before RPC
  });

  it("pluralizes trackCount via Intl.PluralRules for en, nl, and ja", async () => {
    getLocaleMock.mockImplementation(async (code: string) => ({
      ok: true,
      code,
      dictionary: readLocaleJson(code),
    }));
    await loadLocale("nl");
    await loadLocale("ja");

    expect(formatPlural("plurals.trackCount", 1, undefined, "en")).toBe("1 track");
    expect(formatPlural("plurals.trackCount", 5, undefined, "en")).toBe("5 tracks");

    expect(formatPlural("plurals.trackCount", 1, undefined, "nl")).toBe("1 nummer");
    expect(formatPlural("plurals.trackCount", 5, undefined, "nl")).toBe("5 nummers");

    // Japanese uses 'other' for both 1 and 5 in Intl.PluralRules('ja')
    expect(formatPlural("plurals.trackCount", 1, undefined, "ja")).toBe("1 曲");
    expect(formatPlural("plurals.trackCount", 5, undefined, "ja")).toBe("5 曲");

    // translate() with _one/_other + count param also resolves plural form
    expect(translate("plurals.minuteCount_one", { count: 5 }, "en")).toBe("5 minutes");
  });

  it("detectSteamLocale maps Steam language codes, navigator.language, and falls back to en", () => {
    vi.stubGlobal("window", {
      SteamClient: { Settings: { GetCurrentLanguage: () => "schinese" } },
    });
    expect(detectSteamLocale()).toBe("zh-CN");

    vi.stubGlobal("window", {
      SteamClient: { Settings: { GetCurrentLanguage: () => "brazilian" } },
    });
    expect(detectSteamLocale()).toBe("pt-BR");

    vi.stubGlobal("window", {
      LocalizationManager: { m_rgLocalesToUse: ["dutch"] },
    });
    expect(detectSteamLocale()).toBe("nl");

    vi.stubGlobal("window", {});
    vi.stubGlobal("navigator", { language: "de-DE" });
    expect(detectSteamLocale()).toBe("de");

    vi.stubGlobal("window", {});
    vi.stubGlobal("navigator", { language: "xx-UNKNOWN" });
    expect(detectSteamLocale()).toBe("en");
  });

  it("setUiLanguage switches active locale, triggers lazy load, and rejects unknown locale strings safely", async () => {
    getLocaleMock.mockResolvedValueOnce({
      ok: true,
      code: "nl",
      dictionary: readLocaleJson("nl"),
    });

    setUiLanguage("nl");
    expect(getUiLanguage()).toBe("nl");
    expect(getResolvedLocale()).toBe("nl");
    await Promise.resolve();
    await Promise.resolve();
    await new Promise((r) => setTimeout(r, 0));
    expect(translate("common.playTrack")).toBe("Nummer afspelen");

    setUiLanguage("invalid-locale" as unknown as "auto");
    expect(getUiLanguage()).toBe("auto");
  });

  it("falls back to English when get_locale hangs past DEFAULT_RPC_TIMEOUT_MS and allows retry", async () => {
    vi.useFakeTimers();
    getLocaleMock.mockImplementationOnce(() => new Promise(() => {}));

    const pending = loadLocale("nl");
    await vi.advanceTimersByTimeAsync(15000);
    const fallbackDict = await pending;

    expect(fallbackDict).toBe(en);
    expect(isLocaleLoaded("nl")).toBe(false);

    // inFlightLocales was cleared so a subsequent call retries and succeeds.
    const nlDict = readLocaleJson("nl");
    getLocaleMock.mockResolvedValueOnce({ ok: true, code: "nl", dictionary: nlDict });
    const retried = await loadLocale("nl");
    expect(retried).toEqual(nlDict);
    expect(isLocaleLoaded("nl")).toBe(true);
    expect(getLocaleMock).toHaveBeenCalledTimes(2);
  });

  it("syncNotificationSettings({ ui_language: 'nl' }) initializes i18n store to 'nl'", async () => {
    const { syncNotificationSettings } = await import("../core/pluginRuntime");
    syncNotificationSettings({ ui_language: "nl" });
    expect(getUiLanguage()).toBe("nl");
  });
});
