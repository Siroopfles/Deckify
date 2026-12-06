import { useCallback, useEffect, useState } from "react";
import { de } from "./locales/de";
import { en } from "./locales/en";
import { es } from "./locales/es";
import { fr } from "./locales/fr";
import { ja } from "./locales/ja";
import { ko } from "./locales/ko";
import { nl } from "./locales/nl";
import { ptBR } from "./locales/pt-BR";
import { zhCN } from "./locales/zh-CN";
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

export const LOCALE_DICTIONARIES: Record<SupportedLocale, TranslationDictionary> = {
  en,
  nl,
  de,
  fr,
  es,
  ja,
  "zh-CN": zhCN,
  ko,
  "pt-BR": ptBR,
};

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

export function setUiLanguage(lang: UiLanguageSetting | string): void {
  const next: UiLanguageSetting =
    lang === "auto" || isSupportedLocale(lang) ? lang : "auto";
  if (next === currentUiLanguage) {
    return;
  }
  currentUiLanguage = next;
  for (const cb of subscribers) {
    cb();
  }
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

export function useTranslation() {
  const [uiLanguage, setLocalLang] = useState<UiLanguageSetting>(currentUiLanguage);

  useEffect(() => {
    const onChange = () => setLocalLang(currentUiLanguage);
    subscribers.add(onChange);
    return () => {
      subscribers.delete(onChange);
    };
  }, []);

  const locale: SupportedLocale =
    uiLanguage === "auto" ? detectSteamLocale() : uiLanguage;

  const t = useCallback(
    (key: TranslationKey, params?: Record<string, string | number>) =>
      translate(key, params, locale),
    [locale],
  );

  const plural = useCallback(
    (
      prefix: PluralPrefix,
      count: number,
      params?: Record<string, string | number>,
    ) => formatPlural(prefix, count, params, locale),
    [locale],
  );

  return {
    t,
    formatPlural: plural,
    locale,
    uiLanguage,
    setUiLanguage,
  };
}
