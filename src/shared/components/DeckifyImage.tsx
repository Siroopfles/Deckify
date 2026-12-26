import { CSSProperties, ReactNode, useEffect, useState } from "react";
import { FaMusic } from "react-icons/fa";
import { useAccentTheme } from "../../core/themeBus";
import {
  ImageLruCache,
  ImageRequestQueue,
  imgMemoryCache,
  imgRequestQueue,
  imgPending,
  fetchWithQueueAndCache,
  isSafeDirectImageUrl,
  isSafeFetchableImageUrl,
} from "./imagePipeline";

export {
  ImageLruCache,
  ImageRequestQueue,
  imgMemoryCache,
  imgRequestQueue,
  imgPending,
};

const SHIMMER_STYLE_ID = "deckify-image-shimmer-style";

function ensureShimmerStyle(): void {
  /* v8 ignore start -- SSR guard when document is unavailable */
  if (typeof document === "undefined") return;
  /* v8 ignore stop -- end SSR guard when document is unavailable */
  if (document.getElementById(SHIMMER_STYLE_ID)) return;
  const styleEl = document.createElement("style");
  styleEl.id = SHIMMER_STYLE_ID;
  styleEl.textContent = `
    @keyframes deckifyShimmer {
      0% { background-color: #1a1a1a; }
      50% { background-color: #2a2a2a; }
      100% { background-color: #1a1a1a; }
    }
    .deckify-image-skeleton {
      animation: deckifyShimmer 1.5s ease-in-out infinite;
    }
  `;
  document.head.appendChild(styleEl);
}

export interface DeckifyImageProps {
  src?: string | null;
  alt?: string;
  width?: number | string;
  height?: number | string;
  style?: CSSProperties;
  className?: string;
  fallback?: ReactNode;
}

interface ResolvedImageState {
  forSrc: string | null;
  dataUrl: string | null;
  isLoading: boolean;
}

export function getInitialDeckifyImageState(src?: string | null): ResolvedImageState {
  if (!src) return { forSrc: null, dataUrl: null, isLoading: false };
  // SH-03: exact-loopback + raster data URIs render directly; prefix
  // bypasses (127.0.0.1.attacker.tld) and SVG/HTML data URIs never do.
  if (isSafeDirectImageUrl(src)) {
    return { forSrc: src, dataUrl: src, isLoading: false };
  }
  if (!isSafeFetchableImageUrl(src)) {
    return { forSrc: src, dataUrl: null, isLoading: false };
  }
  const cached = imgMemoryCache.get(src);
  return { forSrc: src, dataUrl: cached || null, isLoading: !cached };
}

function useResolvedImageSource(src?: string | null) {
  const [resolved, setResolved] = useState<ResolvedImageState>(() =>
    getInitialDeckifyImageState(src),
  );
  // SH-03: stale artwork is cleared immediately on src change — the
  // displayed state is derived for the current src, so the previous
  // track's cover is never shown while the next one loads.
  const current =
    resolved.forSrc === (src ?? null) ? resolved : getInitialDeckifyImageState(src);

  useEffect(() => {
    ensureShimmerStyle();
    if (!src || isSafeDirectImageUrl(src) || !isSafeFetchableImageUrl(src)) {
      setResolved(getInitialDeckifyImageState(src));
      return;
    }
    const cached = imgMemoryCache.get(src);
    if (cached) {
      setResolved({ forSrc: src, dataUrl: cached, isLoading: false });
      return;
    }

    setResolved({ forSrc: src, dataUrl: null, isLoading: true });
    const controller =
      typeof AbortController === "function" ? new AbortController() : null;
    let active = true;
    fetchWithQueueAndCache(src, { signal: controller?.signal })
      .then((du) => {
        if (!active) return;
        setResolved({ forSrc: src, dataUrl: du, isLoading: false });
      })
      .catch(() => {
        if (!active) return;
        setResolved({ forSrc: src, dataUrl: null, isLoading: false });
      });
    return () => {
      active = false;
      // SH-05: cancel the queued fetch when this row scrolls away / src
      // changes so it cannot head-of-line block the image queue.
      controller?.abort();
    };
  }, [src]);

  const setDataUrl = (next: string | null) => {
    setResolved((prev) =>
      /* v8 ignore start -- defensive guard against stale async image resolution */
      prev.forSrc === (src ?? null)
        ? { ...prev, dataUrl: next, isLoading: false }
        : prev,
      /* v8 ignore stop -- end stale async image resolution guard */
    );
  };

  return { dataUrl: current.dataUrl, setDataUrl, isLoading: current.isLoading };
}

export function DeckifyImage({
  src,
  alt = "",
  width,
  height,
  style,
  className,
  fallback,
}: DeckifyImageProps) {
  const { animationsSuspended } = useAccentTheme();
  const { dataUrl, setDataUrl, isLoading } = useResolvedImageSource(src);

  if (dataUrl) {
    return (
      // eslint-disable-next-line deckify/no-raw-img -- DeckifyImage is the CSP Base64 image proxy wrapper
      <img
        src={dataUrl}
        alt={alt}
        width={width}
        height={height}
        style={{ objectFit: "cover", flexShrink: 0, ...style }}
        className={className}
        onError={() => setDataUrl(null)}
      />
    );
  }

  if (isLoading) {
    return (
      <div
        className={animationsSuspended ? undefined : "deckify-image-skeleton"}
        style={{
          width,
          height,
          backgroundColor: animationsSuspended ? "#1e1e1e" : "#1a1a1a",
          animation: animationsSuspended
            ? "none"
            : "deckifyShimmer 1.5s ease-in-out infinite",
          borderRadius: style?.borderRadius || 4,
          flexShrink: 0,
          ...style,
        }}
      />
    );
  }

  if (fallback) {
    return (
      <div style={{ width, height, display: "flex", alignItems: "center", justifyContent: "center", ...style }}>
        {fallback}
      </div>
    );
  }

  const iconSize = typeof width === "number" ? Math.max(12, Math.floor(width * 0.4)) : 14;
  return (
    <div
      style={{
        width,
        height,
        background: "rgba(255, 255, 255, 0.05)",
        borderRadius: style?.borderRadius || 4,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        flexShrink: 0,
        ...style,
      }}
    >
      <FaMusic size={iconSize} color="rgba(255, 255, 255, 0.3)" />
    </div>
  );
}
