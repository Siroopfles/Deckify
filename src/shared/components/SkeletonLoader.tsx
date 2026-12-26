import type { CSSProperties, FC } from "react";

const SKELETON_STYLE_ID = "deckify-skeleton-keyframes";

function ensureSkeletonKeyframes(): void {
  /* v8 ignore start -- SSR guard when document is unavailable */
  if (typeof document === "undefined" || typeof document.getElementById !== "function") {
  /* v8 ignore stop -- end SSR guard when document is unavailable */
    return;
  }
  if (document.getElementById(SKELETON_STYLE_ID)) return;
  const style = document.createElement("style");
  style.id = SKELETON_STYLE_ID;
  style.textContent =
    "@keyframes deckify-skeleton-pulse { 0%, 100% { opacity: 0.45; } 50% { opacity: 0.85; } }";
  document.head?.appendChild(style);
}

const PULSE_BASE_STYLE: CSSProperties = {
  background: "var(--deckify-surface, #1A222C)",
  animation: "deckify-skeleton-pulse 1.5s ease-in-out infinite",
  boxSizing: "border-box",
};

export interface SkeletonRowProps {
  style?: CSSProperties;
}

export const SkeletonRow: FC<SkeletonRowProps> = ({ style }) => {
  ensureSkeletonKeyframes();
  return (
    <div
      data-testid="skeleton-row"
      aria-hidden="true"
      style={{
        ...PULSE_BASE_STYLE,
        height: 56,
        width: "100%",
        borderRadius: 6,
        ...style,
      }}
    />
  );
};

export interface SkeletonCardProps {
  style?: CSSProperties;
}

export const SkeletonCard: FC<SkeletonCardProps> = ({ style }) => {
  ensureSkeletonKeyframes();
  return (
    <div
      data-testid="skeleton-card"
      aria-hidden="true"
      style={{
        ...PULSE_BASE_STYLE,
        aspectRatio: "1 / 1",
        width: "100%",
        borderRadius: 8,
        ...style,
      }}
    />
  );
};

export interface SkeletonLyricsProps {
  style?: CSSProperties;
}

const LYRIC_WIDTHS = ["65%", "80%", "55%", "70%"] as const;

export const SkeletonLyrics: FC<SkeletonLyricsProps> = ({ style }) => {
  ensureSkeletonKeyframes();
  return (
    <div
      data-testid="skeleton-lyrics"
      aria-hidden="true"
      style={{
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        gap: 12,
        width: "100%",
        padding: "24px 16px",
        boxSizing: "border-box",
        ...style,
      }}
    >
      {LYRIC_WIDTHS.map((width, idx) => (
        <div
          key={idx}
          data-testid="skeleton-lyric-line"
          style={{
            ...PULSE_BASE_STYLE,
            height: 20,
            width,
            borderRadius: 4,
          }}
        />
      ))}
    </div>
  );
};

export interface SkeletonListProps {
  count?: number;
  gap?: number;
  style?: CSSProperties;
}

export const SkeletonList: FC<SkeletonListProps> = ({
  count = 8,
  gap = 6,
  style,
}) => {
  ensureSkeletonKeyframes();
  return (
    <div
      data-testid="skeleton-list"
      aria-hidden="true"
      style={{
        display: "flex",
        flexDirection: "column",
        gap,
        width: "100%",
        ...style,
      }}
    >
      {Array.from({ length: count }, (_, idx) => (
        <SkeletonRow key={idx} />
      ))}
    </div>
  );
};
