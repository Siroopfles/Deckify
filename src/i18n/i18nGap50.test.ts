import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";

const callableMock = vi.fn();

vi.mock("@decky/api", () => ({
  callable: (method: string) => {
    return (...args: unknown[]) => callableMock(method, ...args);
  },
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
  useTranslation,
} from "./index";
import { de } from "./locales/de";
import { en } from "./locales/en";
import { es } from "./locales/es";
import { fr } from "./locales/fr";
import { ja } from "./locales/ja";
import { ko } from "./locales/ko";
import { ptBR } from "./locales/pt-BR";
import { zhCN } from "./locales/zh-CN";
import type { SupportedLocale, TranslationKey } from "./types";

describe("i18n locale bundles coverage", () => {
  it("exports all non-English locale dictionaries with non-empty common strings", () => {
    const bundles = { de, es, fr, ja, ko, "pt-BR": ptBR, "zh-CN": zhCN };
    for (const [, dict] of Object.entries(bundles)) {
      expect(dict.common.playTrack.length).toBeGreaterThan(0);
      expect(dict.common.close.length).toBeGreaterThan(0);
    }
  });
});

describe("i18n/index gap coverage", () => {
  const originalWindow = globalThis.window;
  const origNavLang = Object.getOwnPropertyDescriptor(navigator, "language");

  beforeEach(() => {
    callableMock.mockReset();
    clearLoadedLocales();
    void setUiLanguage("en");
  });

  afterEach(() => {
    clearLoadedLocales();
    void setUiLanguage("auto");
    if (origNavLang) {
      Object.defineProperty(navigator, "language", origNavLang);
    }
    const win = originalWindow as unknown as Record<string, unknown>;
    delete win.SteamClient;
    delete win.LocalizationManager;
  });

  it("handles detectSteamLocale fallbacks including throwing globals, base tags, and blank tags", () => {
    const win = window as unknown as {
      SteamClient?: { Settings?: { GetCurrentLanguage?: () => string } };
      LocalizationManager?: { m_rgLocalesToUse?: string[] };
    };

    // 1) SteamClient throws, LocalizationManager throws, navigator has hyphenated tag -> base match
    win.SteamClient = {
      Settings: {
        GetCurrentLanguage: () => {
          throw new Error("not ready");
        },
      },
    };
    Object.defineProperty(win, "LocalizationManager", {
      configurable: true,
      get: () => {
        throw new Error("unavailable");
      },
    });
    Object.defineProperty(navigator, "language", {
      configurable: true,
      value: "fr-CA",
    });
    expect(detectSteamLocale()).toBe("fr");

    // 2) Restore LocalizationManager, blank tag + unknown tag fall back to "en"
    delete win.SteamClient;
    Object.defineProperty(win, "LocalizationManager", {
      configurable: true,
      value: { m_rgLocalesToUse: ["   "] },
    });
    Object.defineProperty(navigator, "language", {
      configurable: true,
      value: "xx-YY",
    });
    expect(detectSteamLocale()).toBe("en");

    // 3) LocalizationManager returns valid Steam language
    Object.defineProperty(win, "LocalizationManager", {
      configurable: true,
      value: { m_rgLocalesToUse: ["brazilian"] },
    });
    expect(detectSteamLocale()).toBe("pt-BR");

    // 4) SteamClient returns non-string / nullish, falls through to LocalizationManager
    win.SteamClient = {
      Settings: {
        GetCurrentLanguage: () => undefined as unknown as string,
      },
    };
    Object.defineProperty(win, "LocalizationManager", {
      configurable: true,
      value: { m_rgLocalesToUse: ["zh_hans"] },
    });
    expect(detectSteamLocale()).toBe("zh-CN");
  });

  it("covers loadLocale success, caching, in-flight dedup, failure, and clearLoadedLocales", async () => {
    expect(isLocaleLoaded("en")).toBe(true);
    expect(isLocaleLoaded("de")).toBe(false);
    expect(await loadLocale("en")).toBe(en);
    expect(await loadLocale("invalid" as SupportedLocale)).toBe(en);

    // Rejected RPC falls back to en and clears inFlightLocales
    callableMock.mockRejectedValueOnce(new Error("rpc down"));
    expect(await loadLocale("de")).toBe(en);
    expect(isLocaleLoaded("de")).toBe(false);

    // Invalid payload falls back to en
    callableMock.mockResolvedValueOnce({ ok: false });
    expect(await loadLocale("de")).toBe(en);
    expect(isLocaleLoaded("de")).toBe(false);

    // Successful load deduplicates concurrent calls and populates cache
    let resolveRpc!: (v: unknown) => void;
    callableMock.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveRpc = resolve;
        }),
    );
    const callsBefore = callableMock.mock.calls.length;
    const p1 = loadLocale("de");
    const p2 = loadLocale("de");
    await vi.waitFor(() => {
      expect(typeof resolveRpc).toBe("function");
    });
    resolveRpc({ ok: true, locale: "de", dictionary: de });
    const [loaded1, loaded2] = await Promise.all([p1, p2]);
    expect(callableMock.mock.calls.length).toBe(callsBefore + 1);
    expect(loaded1).toEqual(de);
    expect(loaded2).toEqual(de);
    expect(isLocaleLoaded("de")).toBe(true);
    expect(LOCALE_DICTIONARIES.de).toEqual(de);

    // Subsequent call hits cache without RPC
    const beforeCalls = callableMock.mock.calls.length;
    expect(await loadLocale("de")).toEqual(de);
    expect(callableMock.mock.calls.length).toBe(beforeCalls);

    clearLoadedLocales();
    expect(isLocaleLoaded("de")).toBe(false);
    expect(isLocaleLoaded("en")).toBe(true);
  });

  it("covers setUiLanguage invalid value fallback, getUiLanguage, and auto-loading", async () => {
    await setUiLanguage("not-a-locale");
    expect(getUiLanguage()).toBe("auto");

    callableMock.mockResolvedValueOnce({ ok: true, locale: "es", dictionary: es });
    await setUiLanguage("es");
    expect(getUiLanguage()).toBe("es");
    expect(getResolvedLocale()).toBe("es");
    expect(isLocaleLoaded("es")).toBe(true);
    expect(SUPPORTED_LOCALES).toContain("es");

    // Calling setUiLanguage with same locale does not throw and keeps cache
    await setUiLanguage("es");
    expect(getResolvedLocale()).toBe("es");
  });

  it("covers translate and formatPlural edge branches (missing keys, unmatched tokens, PluralRules throw)", () => {
    // Missing key returns key verbatim
    expect(translate("nonexistent.deep.key" as TranslationKey, undefined, "en")).toBe(
      "nonexistent.deep.key",
    );

    // Unmatched interpolation token stays intact
    expect(
      translate("steamMenu.positionLabel", { other: 1 }, "en"),
    ).toContain("{{position}}");

    // formatPlural with missing prefix falls back to prefix string
    expect(formatPlural("missing.plural" as never, 2, {}, "en")).toBe("missing.plural");

    // PluralRules throwing falls back to one/other heuristic
    const origPluralRules = Intl.PluralRules;
    try {
      vi.stubGlobal("Intl", {
        ...Intl,
        PluralRules: class {
          constructor() {
            throw new Error("no Intl.PluralRules");
          }
        },
      });
      expect(formatPlural("missing.plural" as never, 1, {}, "en")).toBe("missing.plural");
      expect(formatPlural("missing.plural" as never, 3, {}, "en")).toBe("missing.plural");
    } finally {
      vi.stubGlobal("Intl", { ...Intl, PluralRules: origPluralRules });
    }
  });

  it("triggers useTranslation effect to load non-English locale when uncached", async () => {
    callableMock.mockResolvedValueOnce({ ok: true, locale: "fr", dictionary: fr });
    act(() => {
      void setUiLanguage("en");
    });
    const { result } = renderHook(() => useTranslation());
    expect(result.current.locale).toBe("en");

    await act(async () => {
      await setUiLanguage("fr");
    });
    await waitFor(() => {
      expect(result.current.locale).toBe("fr");
      expect(isLocaleLoaded("fr")).toBe(true);
    });
  });
});
