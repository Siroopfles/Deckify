import type { en } from "./locales/en";

export type SupportedLocale =
  | "en"
  | "nl"
  | "de"
  | "fr"
  | "es"
  | "ja"
  | "zh-CN"
  | "ko"
  | "pt-BR";

export type UiLanguageSetting = "auto" | SupportedLocale;

type DeepStringRecord<T> = {
  readonly [K in keyof T]: T[K] extends string ? string : DeepStringRecord<T[K]>;
};

export type TranslationDictionary = DeepStringRecord<typeof en>;

type DotPath<T, Prefix extends string = ""> = {
  [K in keyof T & string]: T[K] extends string
    ? `${Prefix}${K}`
    : DotPath<T[K], `${Prefix}${K}.`>;
}[keyof T & string];

export type TranslationKey = DotPath<typeof en>;

export type PluralPrefix =
  | "plurals.trackCount"
  | "plurals.minuteCount"
  | "plurals.bandCount"
  | "localMusic.trackCount";
