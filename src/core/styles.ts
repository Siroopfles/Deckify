import type { CSSProperties } from "react";
import {
  DECKIFY_TOKEN_CSS,
  DECKIFY_UTILITY_CSS,
  getSemanticTokenVars,
} from "../shared/theme";

export const DECKIFY_STYLE_ELEMENT_ID = "deckify-semantic-tokens";

export const DECKIFY_CSS_TOKENS = `${DECKIFY_TOKEN_CSS}\n${DECKIFY_UTILITY_CSS}`;

/**
 * Injects the singleton Deckify semantic CSS token stylesheet into the target document's head
 * (defaulting to global `document` when omitted).
 * Safe no-op in non-DOM environments (Node/Vitest without jsdom) or documents without `<head>`.
 */
export function ensureDeckifyStyles(targetDoc?: Document | null): void {
  /* v8 ignore start -- unreachable non-DOM fallback in jsdom */
  const doc = targetDoc ?? (typeof document !== "undefined" ? document : null);
  /* v8 ignore stop -- end unreachable non-DOM fallback in jsdom */
  if (!doc || !doc.head) {
    return;
  }
  if (doc.getElementById(DECKIFY_STYLE_ELEMENT_ID)) {
    return;
  }
  const styleEl = doc.createElement("style");
  styleEl.id = DECKIFY_STYLE_ELEMENT_ID;
  styleEl.textContent = DECKIFY_CSS_TOKENS;
  doc.head.appendChild(styleEl);
}

/**
 * Returns semantic CSS variables for inline root containers with SteamOS --gp* fallbacks.
 */
export function getSemanticThemeVars(): CSSProperties {
  return getSemanticTokenVars();
}
