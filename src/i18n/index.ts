import { useEffect, useSyncExternalStore } from "react";
import * as v from "valibot";
import { LocaleResultSchema } from "../contracts/validators";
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
let localeRevision = 0;
const subscribers = new Set<() => void>();

function notifySubscribers(): void {
  localeRevision += 1;
  for (const cb of subscribers) {
    cb();
  }
}

function subscribeToLocale(cb: () => void): () => void {
  subscribers.add(cb);
  return () => {
    subscribers.delete(cb);
  };
}

function getLocaleSnapshot(): string {
  const resolved = getResolvedLocale();
  return `${currentUiLanguage}:${resolved}:${localeRevision}`;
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
    try {
      const steamClientLang = win?.SteamClient?.Settings?.GetCurrentLanguage?.();
      const mappedClient = normalizeLanguageTag(steamClientLang);
      if (mappedClient) {
        return mappedClient;
      }
    } catch {
      // SteamClient may throw before GamepadUI initializes or inside restricted contexts.
    }

    try {
      const locMgrLang = win?.LocalizationManager?.m_rgLocalesToUse?.[0];
      const mappedLocMgr = normalizeLanguageTag(locMgrLang);
      if (mappedLocMgr) {
        return mappedLocMgr;
      }
    } catch {
      // Fall through to navigator.language / "en".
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
    let timeoutId: ReturnType<typeof setTimeout> | undefined;
    try {
      const [{ callable }, { DEFAULT_RPC_TIMEOUT_MS, RpcTimeoutError }] = await Promise.all([
        import("@decky/api"),
        import("../core/rpc/base"),
      ]);
      const fetchLocale = callable<[string], unknown>("get_locale");
      const raw = await Promise.race([
        fetchLocale(locale),
        new Promise<never>((_, reject) => {
          timeoutId = setTimeout(
            () => reject(new RpcTimeoutError("get_locale", DEFAULT_RPC_TIMEOUT_MS)),
            DEFAULT_RPC_TIMEOUT_MS,
          );
        }),
      ]);
      const parsed = v.safeParse(LocaleResultSchema, raw);
      if (parsed.success && parsed.output.ok && parsed.output.dictionary) {
        const dict = parsed.output.dictionary as unknown as TranslationDictionary;
        LOCALE_DICTIONARIES[locale] = dict;
        notifySubscribers();
        return dict;
      }
    } catch {
      // Fall back gracefully to English when backend RPC is unavailable or times out.
    } finally {
      if (timeoutId !== undefined) {
        clearTimeout(timeoutId);
      }
      inFlightLocales.delete(locale);
    }
    return en;
  })();

  inFlightLocales.set(locale, task);
  return task;
}

export async function setUiLanguage(lang: UiLanguageSetting | string): Promise<void> {
  const next: UiLanguageSetting =
    lang === "auto" || isSupportedLocale(lang) ? lang : "auto";
  const changed = next !== currentUiLanguage;
  currentUiLanguage = next;
  const resolved = getResolvedLocale();
  if (changed) {
    notifySubscribers();
  }
  if (resolved !== "en" && !LOCALE_DICTIONARIES[resolved]) {
    await loadLocale(resolved);
  }
}

export function getUiLanguage(): UiLanguageSetting {
  return currentUiLanguage;
}

export function getResolvedLocale(): SupportedLocale {
  if (currentUiLanguage === "auto") {
    return detectSteamLocale();
  }
  /* v8 ignore start -- defensive fallback; setUiLanguage validates supported locales */
  return isSupportedLocale(currentUiLanguage) ? currentUiLanguage : "en";
  /* v8 ignore stop -- end defensive fallback; setUiLanguage validates supported locales */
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
  const snapshot = useSyncExternalStore(
    subscribeToLocale,
    getLocaleSnapshot,
    getLocaleSnapshot,
  );
  const [uiLanguageRaw, localeRaw] = snapshot.split(":");
  /* v8 ignore start -- defensive fallbacks; snapshot always encodes non-empty values */
  const uiLanguage = (uiLanguageRaw as UiLanguageSetting) || currentUiLanguage;
  const locale = (localeRaw as SupportedLocale) || getResolvedLocale();
  /* v8 ignore stop -- end defensive fallbacks; snapshot always encodes non-empty values */

  useEffect(() => {
    if (locale !== "en" && !LOCALE_DICTIONARIES[locale]) {
      void loadLocale(locale);
    }
  }, [locale]);

  return getTranslationHandle(locale, uiLanguage);
}
