import { useEffect, useState } from "react";
import type { LocaleResult } from "../contracts/rpc";
import { en } from "./locales/en";
import type {
  PluralPrefix,
  SupportedLocale,
  TranslationDictionary,
  TranslationKey,
  UiLanguageSetting,
} from "./types";

export type {
  PluralPrefix,
  SupportedLocale,
  TranslationDictionary,
  TranslationKey,
  UiLanguageSetting,
} from "./types";

export const SUPPORTED_LOCALES: readonly SupportedLocale[] = [
  "en",
  "nl",
  "de",
  "fr",
  "es",
  "ja",
  "zh-CN",
  "ko",
  "pt-BR",
] as const;

/**
 * In-memory locale dictionary cache.
 * Only `en` is bundled inline (D-10, DEBT-08); non-English locales are loaded
 * on demand via the backend `get_locale(code)` RPC.
 */
export const LOCALE_DICTIONARIES: Partial<Record<SupportedLocale, TranslationDictionary>> = {
  en,
};

const inFlightLocales = new Map<SupportedLocale, Promise<TranslationDictionary>>();

const STEAM_LANGUAGE_MAP: Record<string, SupportedLocale> = {
  english: "en",
  en: "en",
  dutch: "nl",
  nl: "nl",
  german: "de",
  de: "de",
  french: "fr",
  fr: "fr",
  spanish: "es",
  latam: "es",
  es: "es",
  japanese: "ja",
  ja: "ja",
  schinese: "zh-CN",
  tchinese: "zh-CN",
  "zh-cn": "zh-CN",
  zh_cn: "zh-CN",
  "zh-hans": "zh-CN",
  "zh-tw": "zh-CN",
  "zh-hk": "zh-CN",
  "zh-hant": "zh-CN",
  zh: "zh-CN",
  koreana: "ko",
  korean: "ko",
  ko: "ko",
  brazilian: "pt-BR",
  "pt-br": "pt-BR",
  pt_br: "pt-BR",
  pt: "pt-BR",
};

interface SteamWindowLike {
  LocalizationManager?: {
    m_rgLocalesToUse?: string[];
  };
  SteamClient?: {
    Settings?: {
      GetCurrentLanguage?: () => string;
    };
  };
}

let currentUiLanguage: UiLanguageSetting = "auto";
const subscribers = new Set<() => void>();

function notifySubscribers(): void {
  for (const cb of subscribers) {
    cb();
  }
}

function normalizeLanguageTag(raw: string | undefined | null): SupportedLocale | null {
  if (typeof raw !== "string") {
    return null;
  }
  const normalized = raw.trim().toLowerCase().replace(/_/g, "-");
  if (!normalized) {
    return null;
  }
  if (STEAM_LANGUAGE_MAP[normalized]) {
    return STEAM_LANGUAGE_MAP[normalized];
  }
  const base = normalized.split("-")[0];
  if (base && STEAM_LANGUAGE_MAP[base]) {
    return STEAM_LANGUAGE_MAP[base];
  }
  return null;
}

export function detectSteamLocale(): SupportedLocale {
  if (typeof window !== "undefined") {
    const win = window as unknown as SteamWindowLike;
    const steamClientLang = win?.SteamClient?.Settings?.GetCurrentLanguage?.();
    const mappedClient = normalizeLanguageTag(steamClientLang);
    if (mappedClient) {
      return mappedClient;
    }

    const locMgrLang = win?.LocalizationManager?.m_rgLocalesToUse?.[0];
    const mappedLocMgr = normalizeLanguageTag(locMgrLang);
    if (mappedLocMgr) {
      return mappedLocMgr;
    }
  }

  if (typeof navigator !== "undefined") {
    const navLang = navigator.language;
    const mappedNav = normalizeLanguageTag(navLang);
    if (mappedNav) {
      return mappedNav;
    }
  }

  return "en";
}

function isSupportedLocale(value: string): value is SupportedLocale {
  return (SUPPORTED_LOCALES as readonly string[]).includes(value);
}

export function isLocaleLoaded(locale: SupportedLocale): boolean {
  return Boolean(LOCALE_DICTIONARIES[locale]);
}

export function clearLoadedLocales(): void {
  for (const key of Object.keys(LOCALE_DICTIONARIES) as SupportedLocale[]) {
    if (key !== "en") {
      delete LOCALE_DICTIONARIES[key];
    }
  }
  inFlightLocales.clear();
}

export async function loadLocale(locale: SupportedLocale): Promise<TranslationDictionary> {
  if (!isSupportedLocale(locale) || locale === "en") {
    return en;
  }
  const cached = LOCALE_DICTIONARIES[locale];
  if (cached) {
    return cached;
  }
  const existing = inFlightLocales.get(locale);
  if (existing) {
    return existing;
  }

  const task = (async (): Promise<TranslationDictionary> => {
    try {
      const { callable } = await import("@decky/api");
      const fetchLocale = callable<[string], LocaleResult>("get_locale");
      const res = await fetchLocale(locale);
      if (
        res &&
        res.ok &&
        res.dictionary &&
        typeof res.dictionary === "object" &&
        !Array.isArray(res.dictionary)
      ) {
        const dict = res.dictionary as unknown as TranslationDictionary;
        LOCALE_DICTIONARIES[locale] = dict;
        notifySubscribers();
        return dict;
      }
    } catch {
      // Fall back gracefully to English when backend RPC is unavailable.
    } finally {
      inFlightLocales.delete(locale);
    }
    return en;
  })();

  inFlightLocales.set(locale, task);
  return task;
}

export function setUiLanguage(lang: UiLanguageSetting | string): void {
  const next: UiLanguageSetting =
    lang === "auto" || isSupportedLocale(lang) ? lang : "auto";
  if (next === currentUiLanguage) {
    return;
  }
  currentUiLanguage = next;
  const resolved = getResolvedLocale();
  if (resolved !== "en" && !LOCALE_DICTIONARIES[resolved]) {
    void loadLocale(resolved);
  }
  notifySubscribers();
}

export function getUiLanguage(): UiLanguageSetting {
  return currentUiLanguage;
}

export function getResolvedLocale(): SupportedLocale {
  if (currentUiLanguage === "auto") {
    return detectSteamLocale();
  }
  return isSupportedLocale(currentUiLanguage) ? currentUiLanguage : "en";
}

function lookupRaw(dict: TranslationDictionary, key: string): string | undefined {
  const parts = key.split(".");
  let cursor: unknown = dict;
  for (const part of parts) {
    if (cursor && typeof cursor === "object" && part in cursor) {
      cursor = (cursor as Record<string, unknown>)[part];
    } else {
      return undefined;
    }
  }
  return typeof cursor === "string" ? cursor : undefined;
}

function interpolate(
  template: string,
  params?: Record<string, string | number>,
): string {
  if (!params) {
    return template;
  }
  return template.replace(/\{\{(\w+)\}\}/g, (match, token: string) => {
    if (Object.prototype.hasOwnProperty.call(params, token)) {
      return String(params[token]);
    }
    return match;
  });
}

function resolvePluralKey(
  key: string,
  count: number,
  locale: SupportedLocale,
): string {
  const base = key.replace(/_(one|other|zero|two|few|many)$/, "");
  let category: Intl.LDMLPluralRule;
  try {
    category = new Intl.PluralRules(locale).select(count);
  } catch {
    category = count === 1 ? "one" : "other";
  }
  return `${base}_${category}`;
}

export function formatPlural(
  prefix: PluralPrefix,
  count: number,
  params?: Record<string, string | number>,
  localeOverride?: SupportedLocale,
): string {
  const locale = localeOverride ?? getResolvedLocale();
  const dict = LOCALE_DICTIONARIES[locale] ?? en;
  const pluralKey = resolvePluralKey(prefix, count, locale);
  const fallbackOther = `${prefix}_other`;

  const template =
    lookupRaw(dict, pluralKey) ??
    lookupRaw(dict, fallbackOther) ??
    lookupRaw(en, pluralKey) ??
    lookupRaw(en, fallbackOther) ??
    prefix;

  return interpolate(template, { ...params, count });
}

export function translate(
  key: TranslationKey,
  params?: Record<string, string | number>,
  localeOverride?: SupportedLocale,
): string {
  const locale = localeOverride ?? getResolvedLocale();
  const dict = LOCALE_DICTIONARIES[locale] ?? en;

  let resolvedKey: string = key;
  if (
    params &&
    typeof params.count === "number" &&
    /_(one|other)$/.test(key)
  ) {
    resolvedKey = resolvePluralKey(key, params.count, locale);
  }

  const template =
    lookupRaw(dict, resolvedKey) ??
    (resolvedKey !== key ? lookupRaw(dict, key) : undefined) ??
    lookupRaw(en, resolvedKey) ??
    lookupRaw(en, key) ??
    key;

  return interpolate(template, params);
}

interface LocaleCallbacks {
  t: (key: TranslationKey, params?: Record<string, string | number>) => string;
  formatPlural: (
    prefix: PluralPrefix,
    count: number,
    params?: Record<string, string | number>,
  ) => string;
}

interface TranslationHandle extends LocaleCallbacks {
  locale: SupportedLocale;
  uiLanguage: UiLanguageSetting;
  setUiLanguage: (lang: UiLanguageSetting | string) => void;
}

const localeCallbacksCache = new Map<SupportedLocale, LocaleCallbacks>();
const translationHandleCache = new Map<string, TranslationHandle>();

function getLocaleCallbacks(locale: SupportedLocale): LocaleCallbacks {
  let cached = localeCallbacksCache.get(locale);
  if (!cached) {
    cached = {
      t: (key: TranslationKey, params?: Record<string, string | number>) =>
        translate(key, params, locale),
      formatPlural: (
        prefix: PluralPrefix,
        count: number,
        params?: Record<string, string | number>,
      ) => formatPlural(prefix, count, params, locale),
    };
    localeCallbacksCache.set(locale, cached);
  }
  return cached;
}

function getTranslationHandle(
  locale: SupportedLocale,
  uiLanguage: UiLanguageSetting,
): TranslationHandle {
  const cacheKey = `${locale}:${uiLanguage}`;
  let cached = translationHandleCache.get(cacheKey);
  if (!cached) {
    const { t, formatPlural: plural } = getLocaleCallbacks(locale);
    cached = {
      t,
      formatPlural: plural,
      locale,
      uiLanguage,
      setUiLanguage,
    };
    translationHandleCache.set(cacheKey, cached);
  }
  return cached;
}

export function useTranslation() {
  const [uiLanguage, setLocalLang] = useState<UiLanguageSetting>(currentUiLanguage);
  const [, setLocaleRevision] = useState<number>(0);

  useEffect(() => {
    const onChange = () => {
      setLocalLang(currentUiLanguage);
      setLocaleRevision((r) => r + 1);
    };
    subscribers.add(onChange);
    return () => {
      subscribers.delete(onChange);
    };
  }, []);

  const locale: SupportedLocale =
    uiLanguage === "auto" ? detectSteamLocale() : uiLanguage;

  useEffect(() => {
    if (locale !== "en" && !LOCALE_DICTIONARIES[locale]) {
      void loadLocale(locale);
    }
  }, [locale]);

  return getTranslationHandle(locale, uiLanguage);
}
