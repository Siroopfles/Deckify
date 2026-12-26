import type { CSSProperties } from "react";

export const DECKIFY_STYLE_ELEMENT_ID = "deckify-semantic-tokens";

export const DECKIFY_CSS_TOKENS = `:root {
  --deckify-bg: var(--gpSystemDarkestGrey, #0E141B);
  --deckify-surface: var(--gpSystemDarkGrey, #1A222C);
  --deckify-surface-hover: var(--gpSystemLightGrey, rgba(255, 255, 255, 0.12));
  --deckify-text: var(--gpSystemLightestGrey, #FFFFFF);
  --deckify-text-muted: var(--gpSystemLightGrey, #B8BCBF);
  --deckify-accent: #1DB954;
  --deckify-accent-rgb: 29, 185, 84;
  --deckify-danger: #E5484D;
  --deckify-focus-ring: 2px solid var(--deckify-accent, #1DB954);
  --deckify-z-base: 1;
  --deckify-z-sticky: 200;
  --deckify-z-modal: 250;
  --deckify-z-overlay: 9999;
  --deckify-z-banner: 10000;
  --deckify-scale: 1;
}

@media (min-width: 1600px) {
  :root {
    --deckify-scale: 1.15;
  }
}

@media (min-width: 2560px) {
  :root {
    --deckify-scale: 1.35;
  }
}

@keyframes deckify-skeleton-pulse {
  0%, 100% {
    opacity: 0.45;
  }
  50% {
    opacity: 0.85;
  }
}

/* Reusable Deckify layout and typography utility classes (D-08 / DEBT-08) */
.deckify-flex-row {
  display: flex;
  flex-direction: row;
  align-items: center;
}

.deckify-flex-col {
  display: flex;
  flex-direction: column;
}

.deckify-flex-between {
  display: flex;
  flex-direction: row;
  align-items: center;
  justify-content: space-between;
}

.deckify-truncate {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.deckify-muted {
  color: var(--deckify-text-muted, #B8BCBF);
}

.deckify-card {
  background: var(--deckify-surface, #1A222C);
  border-radius: 12px;
  padding: 12px;
}

.deckify-lyric-line {
  overflow-wrap: anywhere;
  word-break: break-word;
  line-height: 1.5;
}

.deckify-lyric-line-active {
  color: var(--deckify-accent, #1DB954);
  font-weight: 700;
  line-height: 1.2;
}

.deckify-lyric-translation {
  font-size: 0.82em;
  color: var(--deckify-text-muted, rgba(255, 255, 255, 0.62));
  margin-top: 2px;
}

.deckify-section-label {
  font-size: 12px;
  font-weight: 700;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--deckify-text-muted, rgba(255, 255, 255, 0.68));
}
`;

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
  return {
    "--deckify-bg": "var(--gpSystemDarkestGrey, #0E141B)",
    "--deckify-surface": "var(--gpSystemDarkGrey, #1A222C)",
    "--deckify-surface-hover": "var(--gpSystemLightGrey, rgba(255, 255, 255, 0.12))",
    "--deckify-text": "var(--gpSystemLightestGrey, #FFFFFF)",
    "--deckify-text-muted": "var(--gpSystemLightGrey, #B8BCBF)",
    "--deckify-danger": "#E5484D",
    "--deckify-focus-ring": "2px solid var(--deckify-accent, #1DB954)",
    "--deckify-z-base": 1,
    "--deckify-z-sticky": 200,
    "--deckify-z-modal": 250,
    "--deckify-z-overlay": 9999,
    "--deckify-z-banner": 10000,
    "--deckify-scale": 1,
  } as CSSProperties;
}
