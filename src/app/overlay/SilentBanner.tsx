import { FC, CSSProperties, useState, useEffect, useRef } from "react";
import { BannerPayload, BannerTone, subscribeBanner } from "../../core/bannerBus";
import { getThemeCssVars, useAccentTheme } from "../../core/themeBus";
import { getSemanticThemeVars } from "../../core/styles";
import { DeckifyErrorBoundary } from "../../shared/components/DeckifyErrorBoundary";
import { DeckifyImage } from "../../shared/components/DeckifyImage";
import { resolveSafeDirectImageUrl } from "../../shared/components/imagePipeline";

export const BANNER_DURATION_MS = 3500;
export const BANNER_FADE_START_MS = 3250;
export const HUD_CLEARANCE_OFFSET_PX = 140;

export interface SilentBannerProps {
  enabled: boolean;
  position?: string;
  hudVisible?: boolean;
  hudPosition?: string;
  onVisibilityChange?: (visible: boolean) => void;
}

type BannerCorner = "top-left" | "top-right" | "bottom-left" | "bottom-right";

interface ActiveBannerState {
  payload: BannerPayload;
  fading: boolean;
}

export function normalizeCornerPosition(raw?: string): BannerCorner {
  const normalized = (raw ?? "").trim().toLowerCase().replace(/_/g, "-");
  if (
    normalized === "top-left" ||
    normalized === "top-right" ||
    normalized === "bottom-left" ||
    normalized === "bottom-right"
  ) {
    return normalized;
  }
  return "top-right";
}

export function resolveSafeCoverUrl(raw?: string | null): string | null {
  // APP-25: raster data URIs + exact-loopback only (Steam CEF CSP);
  // 127.0.0.1.evil.com and data:image/svg+xml / data:text/html are dropped.
  return resolveSafeDirectImageUrl(raw);
}

function getToneAccentColor(tone?: BannerTone): string {
  if (tone === "error") return "var(--deckify-danger, #E5484D)";
  if (tone === "neutral") return "rgba(255, 255, 255, 0.35)";
  return "var(--deckify-accent, #1DB954)";
}

function buildBannerStyle(
  corner: BannerCorner,
  sameCornerHud: boolean,
  fading: boolean,
  tone?: BannerTone
): CSSProperties {
  const isTop = corner.startsWith("top");
  const isLeft = corner.endsWith("left");
  const verticalInset = sameCornerHud ? HUD_CLEARANCE_OFFSET_PX : 24;

  return {
    position: "fixed",
    zIndex: 10000,
    pointerEvents: "none",
    top: isTop ? verticalInset : undefined,
    bottom: isTop ? undefined : verticalInset,
    left: isLeft ? 24 : undefined,
    right: isLeft ? undefined : 24,
    minWidth: 240,
    maxWidth: "min(420px, 40vw)",
    minHeight: 48,
    padding: "12px 16px",
    borderRadius: 8,
    background: "var(--deckify-bg, #0E141B)",
    border: "1px solid var(--deckify-border, rgba(255, 255, 255, 0.10))",
    borderLeft: `3px solid ${getToneAccentColor(tone)}`,
    boxShadow: "var(--deckify-shadow-lg, 0 12px 32px rgba(0, 0, 0, 0.45))",
    color: "var(--deckify-text, #FFFFFF)",
    gap: 8,
    boxSizing: "border-box",
    transition: fading ? "opacity 250ms ease-in" : "opacity 150ms ease-out",
    opacity: fading ? 0 : 1,
  };
}

function clearTimerRef(ref: { current: ReturnType<typeof setTimeout> | null }): void {
  if (ref.current) {
    clearTimeout(ref.current);
    ref.current = null;
  }
}

function renderBannerContent(payload: BannerPayload, safeCover: string | null) {
  return (
    <>
      {safeCover ? (
        <DeckifyImage
          src={safeCover}
          width={40}
          height={40}
          style={{
            width: 40,
            height: 40,
            borderRadius: 4,
            objectFit: "cover",
            flexShrink: 0,
            display: "block",
          }}
        />
      ) : null}
      <div style={{ minWidth: 0, flex: 1 }}>
        <div
          className="deckify-truncate"
          style={{
            fontSize: 16,
            fontWeight: 700,
            lineHeight: 1.2,
            whiteSpace: "nowrap",
            overflow: "hidden",
            textOverflow: "ellipsis",
          }}
        >
          {payload.text}
        </div>
        {payload.secondaryText ? (
          <div
            className="deckify-truncate"
            style={{
              fontSize: 12,
              fontWeight: 700,
              lineHeight: 1.3,
              opacity: 0.7,
              whiteSpace: "nowrap",
              overflow: "hidden",
              textOverflow: "ellipsis",
              marginTop: 2,
            }}
          >
            {payload.secondaryText}
          </div>
        ) : null}
      </div>
    </>
  );
}

export const SilentBanner: FC<SilentBannerProps> = ({
  enabled,
  position = "top-right",
  hudVisible = false,
  hudPosition,
  onVisibilityChange,
}) => {
  const { accent, animationsSuspended } = useAccentTheme();
  const [bannerState, setBannerState] = useState<ActiveBannerState | null>(null);
  const fadeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onVisibilityChangeRef = useRef(onVisibilityChange);
  onVisibilityChangeRef.current = onVisibilityChange;

  useEffect(() => {
    onVisibilityChangeRef.current?.(Boolean(enabled && bannerState));
  }, [enabled, bannerState]);

  useEffect(() => {
    return () => {
      onVisibilityChangeRef.current?.(false);
    };
  }, []);

  useEffect(() => {
    const clearTimers = () => {
      clearTimerRef(fadeTimerRef);
      clearTimerRef(hideTimerRef);
    };

    if (!enabled) {
      clearTimers();
      setBannerState((prev) => (prev !== null ? null : prev));
      return undefined;
    }

    const unsubscribe = subscribeBanner((next) => {
      clearTimers();
      setBannerState({ payload: next, fading: false });
      fadeTimerRef.current = setTimeout(() => {
        fadeTimerRef.current = null;
        setBannerState((prev) =>
          /* v8 ignore start -- unreachable: clearTimers cancels prior fade timer on every new banner */
          prev && prev.payload.id === next.id ? { ...prev, fading: true } : prev
          /* v8 ignore stop -- end unreachable stale fade timer guard */
        );
      }, BANNER_FADE_START_MS);
      hideTimerRef.current = setTimeout(() => {
        hideTimerRef.current = null;
        /* v8 ignore start -- unreachable: clearTimers cancels prior hide timer on every new banner */
        setBannerState((prev) => (prev && prev.payload.id === next.id ? null : prev));
        /* v8 ignore stop -- end unreachable stale hide timer guard */
      }, BANNER_DURATION_MS);
    });

    return () => {
      unsubscribe();
      clearTimers();
    };
  }, [enabled]);

  if (!enabled || !bannerState) {
    return null;
  }

  const { payload, fading } = bannerState;
  const corner = normalizeCornerPosition(position);
  const sameCornerHud =
    Boolean(hudVisible) && normalizeCornerPosition(hudPosition ?? corner) === corner;
  const safeCover = resolveSafeCoverUrl(payload.imageUrl);

  return (
    <div
      data-testid="deckify-silent-banner"
      data-banner-id={payload.id}
      className="deckify-overlay deckify-flex-row"
      style={{
        ...getSemanticThemeVars(),
        ...getThemeCssVars(accent, animationsSuspended),
        ...buildBannerStyle(corner, sameCornerHud, fading, payload.tone),
      }}
    >
      <DeckifyErrorBoundary mode="silent" label="SilentBanner">
        {renderBannerContent(payload, safeCover)}
      </DeckifyErrorBoundary>
    </div>
  );
};
