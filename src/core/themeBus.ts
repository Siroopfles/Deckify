import { type CSSProperties, useEffect, useState } from "react";
import type { AccentThemeMode } from "../contracts/types";
import { fetchWithQueueAndCache, imgMemoryCache } from "../shared/components/imagePipeline";
import {
  DECKIFY_SURFACE_HOVER_VALUE,
  DECKIFY_TEXT_MUTED_VALUE,
} from "../shared/theme/tokens";
import {
  type AccentColor,
  CLASSIC_SPOTIFY_GREEN,
  DEFAULT_ELEVATED_BG_HEX,
  WCAG_TEXT_CONTRAST_MIN,
  ensureAccessibleAccent,
  extractAccentFromDataUri,
  resolvePresetAccent,
} from "../shared/utils/accentTheme";
import { ensureDeckifyStyles } from "./styles";

export const ACCENT_TRANSITION_NORMAL =
  "color 350ms ease, background-color 350ms ease, border-color 350ms ease, box-shadow 350ms ease";

export interface ThemeSyncInput {
  accentTheme?: AccentThemeMode;
  artworkUrl?: string | null;
  animationsSuspended?: boolean;
}

let currentAccent: AccentColor = CLASSIC_SPOTIFY_GREEN;
let currentAnimationsSuspended = false;
let activeRequestId = 0;
const subscribers = new Set<() => void>();
const registeredDocuments = new Map<Document, number>();
const lastAppliedCssSignature = new WeakMap<Document, string>();

export { DECKIFY_SURFACE_HOVER_VALUE, DECKIFY_TEXT_MUTED_VALUE };

function applyCssVariablesToDoc(doc: Document, accent: AccentColor, suspended: boolean): void {
  ensureDeckifyStyles(doc);
  const style = doc.documentElement?.style;
  if (!style) {
    return;
  }
  const signature = `${accent.hex}|${accent.rgb}|${suspended ? 1 : 0}`;
  if (lastAppliedCssSignature.get(doc) === signature) {
    return;
  }
  const accessibleTextAccent = ensureAccessibleAccent(
    accent,
    DEFAULT_ELEVATED_BG_HEX,
    WCAG_TEXT_CONTRAST_MIN,
  );
  style.setProperty("--deckify-accent", accent.hex);
  style.setProperty("--deckify-accent-rgb", accent.rgb);
  style.setProperty("--deckify-accent-text", accessibleTextAccent.hex);
  style.setProperty(
    "--deckify-accent-transition",
    suspended ? "none" : ACCENT_TRANSITION_NORMAL,
  );
  style.setProperty("--deckify-focus-ring", `2px solid ${accent.hex}`);
  // FE-CORE-22: ensure --deckify-surface-hover never collides with --deckify-text-muted
  style.setProperty("--deckify-surface-hover", DECKIFY_SURFACE_HOVER_VALUE);
  style.setProperty("--deckify-text-muted", DECKIFY_TEXT_MUTED_VALUE);
  lastAppliedCssSignature.set(doc, signature);
}

function applyCssVariables(accent: AccentColor, suspended: boolean): void {
  const globalDoc = typeof document !== "undefined" ? document : null;
  if (globalDoc) {
    applyCssVariablesToDoc(globalDoc, accent, suspended);
  }
  for (const doc of Array.from(registeredDocuments.keys())) {
    if (doc === globalDoc) {
      continue;
    }
    if (!doc.documentElement || doc.defaultView === null) {
      registeredDocuments.delete(doc);
      continue;
    }
    applyCssVariablesToDoc(doc, accent, suspended);
  }
}

/**
 * Registers a Steam CEF window Document (e.g. QuickAccess_uid2 or Steam Big Picture Mode)
 * so it receives `<style id="deckify-semantic-tokens">` and `--deckify-*` `:root` CSS tokens
 * immediately and on every subsequent themeBus sync.
 * Returns an unregister cleanup function for unmount.
 */
export function registerThemeDocument(doc?: Document | null): () => void {
  if (!doc) {
    return () => {};
  }
  const prevCount = registeredDocuments.get(doc) ?? 0;
  registeredDocuments.set(doc, prevCount + 1);
  applyCssVariablesToDoc(doc, currentAccent, currentAnimationsSuspended);
  let released = false;
  return () => {
    if (released) return;
    released = true;
    const count = (registeredDocuments.get(doc) ?? 1) - 1;
    if (count <= 0) {
      registeredDocuments.delete(doc);
    } else {
      registeredDocuments.set(doc, count);
    }
  };
}

function notifySubscribers(): void {
  for (const cb of subscribers) {
    try {
      cb();
    } catch (err) {
      console.debug("Deckify: themeBus subscriber error:", err);
    }
  }
}

function commitThemeState(accent: AccentColor, suspended: boolean): void {
  const changed =
    currentAccent.hex !== accent.hex ||
    currentAccent.rgb !== accent.rgb ||
    currentAnimationsSuspended !== suspended;
  currentAccent = accent;
  currentAnimationsSuspended = suspended;
  applyCssVariables(accent, suspended);
  if (changed) {
    notifySubscribers();
  }
}

async function resolveArtworkDataUri(artworkUrl: string): Promise<string | null> {
  if (artworkUrl.startsWith("data:image/")) {
    return artworkUrl;
  }
  const cached = imgMemoryCache.get(artworkUrl);
  if (cached) {
    return cached;
  }
  return fetchWithQueueAndCache(artworkUrl);
}

export async function syncThemeFromState(input: ThemeSyncInput): Promise<void> {
  const mode = input.accentTheme ?? "spotify_green";
  const suspended = Boolean(input.animationsSuspended);
  const requestId = ++activeRequestId;

  if (mode !== "dynamic_album") {
    commitThemeState(resolvePresetAccent(mode), suspended);
    return;
  }

  const artworkUrl = input.artworkUrl;
  if (!artworkUrl) {
    commitThemeState(CLASSIC_SPOTIFY_GREEN, suspended);
    return;
  }

  // Update transition flag immediately if it changed while waiting for image
  if (currentAnimationsSuspended !== suspended) {
    commitThemeState(currentAccent, suspended);
  }

  let dataUri: string | null;
  try {
    dataUri = await resolveArtworkDataUri(artworkUrl);
  } catch (err) {
    console.debug("Deckify: artwork resolve failed:", err);
    dataUri = null;
  }
  if (requestId !== activeRequestId) {
    return;
  }

  if (!dataUri) {
    commitThemeState(CLASSIC_SPOTIFY_GREEN, suspended);
    return;
  }

  let extracted: AccentColor;
  try {
    extracted = await extractAccentFromDataUri(dataUri, artworkUrl);
  } catch (err) {
    console.debug("Deckify: accent extraction failed:", err);
    extracted = CLASSIC_SPOTIFY_GREEN;
  }
  if (requestId !== activeRequestId) {
    return;
  }

  commitThemeState(extracted, suspended);
}

export function getActiveAccent(): AccentColor {
  return currentAccent;
}

export function getAnimationsSuspended(): boolean {
  return currentAnimationsSuspended;
}

export function getThemeCssVars(
  accent: AccentColor = currentAccent,
  suspended: boolean = currentAnimationsSuspended,
): CSSProperties {
  return {
    "--deckify-accent": accent.hex,
    "--deckify-accent-rgb": accent.rgb,
    "--deckify-accent-transition": suspended ? "none" : ACCENT_TRANSITION_NORMAL,
    "--deckify-focus-ring": `2px solid ${accent.hex}`,
  } as CSSProperties;
}

export function useAccentTheme(): { accent: AccentColor; animationsSuspended: boolean } {
  const [state, setState] = useState(() => ({
    accent: currentAccent,
    animationsSuspended: currentAnimationsSuspended,
  }));

  useEffect(() => {
    const update = () => {
      setState((prev) => {
        if (
          prev.accent.hex === currentAccent.hex &&
          prev.accent.rgb === currentAccent.rgb &&
          prev.animationsSuspended === currentAnimationsSuspended
        ) {
          return prev;
        }
        return {
          accent: currentAccent,
          animationsSuspended: currentAnimationsSuspended,
        };
      });
    };
    subscribers.add(update);
    update();
    return () => {
      subscribers.delete(update);
    };
  }, []);

  return state;
}

export function cancelPendingThemeSync(): void {
  activeRequestId++;
}

export function resetThemeBusForTest(): void {
  activeRequestId++;
  currentAccent = CLASSIC_SPOTIFY_GREEN;
  currentAnimationsSuspended = false;
  subscribers.clear();
  registeredDocuments.clear();
  if (typeof document !== "undefined") {
    lastAppliedCssSignature.delete(document);
  }
}
