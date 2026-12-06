import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("react", () => ({
  useState: (initial: unknown) => [initial, vi.fn()],
  useEffect: vi.fn(),
  useCallback: (fn: unknown) => fn,
}));

vi.mock("react/jsx-dev-runtime", () => ({
  jsxDEV: (type: unknown, props: Record<string, unknown>, key: unknown) => ({
    type,
    props: { ...props, ...(key !== undefined ? { key } : {}) },
  }),
}));

vi.mock("react/jsx-runtime", () => ({
  jsx: (type: unknown, props: Record<string, unknown>, key: unknown) => ({
    type,
    props: { ...props, ...(key !== undefined ? { key } : {}) },
  }),
  jsxs: (type: unknown, props: Record<string, unknown>, key: unknown) => ({
    type,
    props: { ...props, ...(key !== undefined ? { key } : {}) },
  }),
}));

vi.mock("@decky/ui", () => ({
  showModal: vi.fn(),
}));

vi.mock("@decky/api", () => ({
  addEventListener: vi.fn(),
  removeEventListener: vi.fn(),
  toaster: { toast: vi.fn() },
  callable: () => vi.fn(),
}));

vi.mock("../components/DeckifyExpandedModal", () => ({
  DeckifyExpandedModal: () => null,
}));

import {
  LOCALE_DICTIONARIES,
  SUPPORTED_LOCALES,
  detectSteamLocale,
  formatPlural,
  getResolvedLocale,
  getUiLanguage,
  setUiLanguage,
  translate,
} from "./index";
import { en } from "./locales/en";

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

describe("Deckify i18n engine", () => {
  afterEach(() => {
    setUiLanguage("auto");
    vi.unstubAllGlobals();
  });

  it("supports all 9 SteamOS locales with 100% key parity against en", () => {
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

    const enKeys = collectLeafKeys(en as unknown as Record<string, unknown>);
    expect(enKeys.length).toBeGreaterThan(50);

    for (const locale of SUPPORTED_LOCALES) {
      const dict = LOCALE_DICTIONARIES[locale];
      const localeKeys = collectLeafKeys(dict as unknown as Record<string, unknown>);
      expect(localeKeys).toEqual(enKeys);

      for (const k of localeKeys) {
        const val = translate(k as Parameters<typeof translate>[0], undefined, locale);
        expect(val.trim().length).toBeGreaterThan(0);
      }
    }
  });

  it("pluralizes trackCount via Intl.PluralRules for en, nl, and ja", () => {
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

  it("setUiLanguage switches active locale and rejects unknown locale strings safely", () => {
    setUiLanguage("nl");
    expect(getUiLanguage()).toBe("nl");
    expect(getResolvedLocale()).toBe("nl");
    expect(translate("common.playTrack")).toBe("Nummer afspelen");

    setUiLanguage("invalid-locale" as unknown as "auto");
    expect(getUiLanguage()).toBe("auto");
  });

  it("syncNotificationSettings({ ui_language: 'nl' }) initializes i18n store to 'nl'", async () => {
    const { syncNotificationSettings } = await import("../core/pluginRuntime");
    syncNotificationSettings({ ui_language: "nl" });
    expect(getUiLanguage()).toBe("nl");
  });
});
