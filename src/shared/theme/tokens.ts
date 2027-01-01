import type { CSSProperties } from "react";

export const DECKIFY_BG_VALUE = "var(--gpSystemDarkestGrey, #0E141B)";
export const DECKIFY_SURFACE_VALUE = "var(--gpSystemDarkGrey, #1A222C)";
export const DECKIFY_SURFACE_ELEVATED_VALUE = "var(--gpSystemDarkGrey, #222C38)";
export const DECKIFY_SURFACE_HOVER_VALUE = "rgba(255, 255, 255, 0.12)";
export const DECKIFY_BORDER_VALUE = "rgba(255, 255, 255, 0.10)";
export const DECKIFY_TEXT_VALUE = "var(--gpSystemLightestGrey, #FFFFFF)";
export const DECKIFY_TEXT_MUTED_VALUE = "var(--gpSystemLightGrey, #B8BCBF)";
export const DECKIFY_ACCENT_FALLBACK = "#1DB954";
export const DECKIFY_ACCENT_RGB_FALLBACK = "29, 185, 84";
export const DECKIFY_DANGER_VALUE = "#E5484D";
export const DECKIFY_FOCUS_RING_FALLBACK = "2px solid #1DB954";
export const DECKIFY_FOCUS_RING_VALUE = "2px solid var(--deckify-accent, #1DB954)";

export const DECKIFY_TOKEN_CSS = `:root {
  --deckify-bg: ${DECKIFY_BG_VALUE};
  --deckify-surface: ${DECKIFY_SURFACE_VALUE};
  --deckify-surface-elevated: ${DECKIFY_SURFACE_ELEVATED_VALUE};
  --deckify-surface-hover: ${DECKIFY_SURFACE_HOVER_VALUE};
  --deckify-border: ${DECKIFY_BORDER_VALUE};
  --deckify-text: ${DECKIFY_TEXT_VALUE};
  --deckify-text-muted: ${DECKIFY_TEXT_MUTED_VALUE};
  --deckify-accent: ${DECKIFY_ACCENT_FALLBACK};
  --deckify-accent-rgb: ${DECKIFY_ACCENT_RGB_FALLBACK};
  --deckify-accent-text: ${DECKIFY_ACCENT_FALLBACK};
  --deckify-danger: ${DECKIFY_DANGER_VALUE};
  --deckify-focus-ring: ${DECKIFY_FOCUS_RING_VALUE};
  --deckify-space-1: 4px;
  --deckify-space-2: 8px;
  --deckify-space-3: 12px;
  --deckify-space-4: 16px;
  --deckify-space-5: 20px;
  --deckify-space-6: 24px;
  --deckify-radius-sm: 6px;
  --deckify-radius-md: 10px;
  --deckify-radius-lg: 14px;
  --deckify-radius-pill: 999px;
  --deckify-font-xs: 11px;
  --deckify-font-sm: 12px;
  --deckify-font-md: 14px;
  --deckify-font-lg: 16px;
  --deckify-font-xl: 20px;
  --deckify-font-2xl: 26px;
  --deckify-shadow-sm: 0 2px 6px rgba(0, 0, 0, 0.25);
  --deckify-shadow-md: 0 6px 18px rgba(0, 0, 0, 0.35);
  --deckify-shadow-lg: 0 12px 32px rgba(0, 0, 0, 0.45);
  --deckify-z-base: 1;
  --deckify-z-sticky: 200;
  --deckify-z-modal: 250;
  --deckify-z-overlay: 9999;
  --deckify-z-banner: 10000;
  --deckify-scale: 1;
  --deckify-tlyric-scale: 1;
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
`;

/**
 * Returns semantic CSS variables for inline root containers with SteamOS --gp* fallbacks.
 */
export function getSemanticTokenVars(): CSSProperties {
  return {
    "--deckify-bg": DECKIFY_BG_VALUE,
    "--deckify-surface": DECKIFY_SURFACE_VALUE,
    "--deckify-surface-elevated": DECKIFY_SURFACE_ELEVATED_VALUE,
    "--deckify-surface-hover": DECKIFY_SURFACE_HOVER_VALUE,
    "--deckify-border": DECKIFY_BORDER_VALUE,
    "--deckify-text": DECKIFY_TEXT_VALUE,
    "--deckify-text-muted": DECKIFY_TEXT_MUTED_VALUE,
    "--deckify-danger": DECKIFY_DANGER_VALUE,
    "--deckify-focus-ring": DECKIFY_FOCUS_RING_VALUE,
    "--deckify-z-base": 1,
    "--deckify-z-sticky": 200,
    "--deckify-z-modal": 250,
    "--deckify-z-overlay": 9999,
    "--deckify-z-banner": 10000,
    "--deckify-scale": 1,
  } as CSSProperties;
}
