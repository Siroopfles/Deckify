import { useEffect, useRef, useState } from "react";
import { rpcClient } from "../../core/rpcClient";
import { isValidCanvasUrl } from "../components/imagePipeline";

/**
 * Fetches and validates a Spotify Canvas looping video URL for a track URI.
 * Only returns URLs passing `isValidCanvasUrl` and guards against stale responses.
 */
export function useTrackCanvasUrl(enabled: boolean, trackUri: string): string | null {
  const [canvasUrl, setCanvasUrl] = useState<string | null>(null);
  const activeUriRef = useRef<string>(trackUri);
  activeUriRef.current = trackUri;

  useEffect(() => {
    setCanvasUrl(null);
    if (!enabled || !trackUri) return;
    let cancelled = false;
    const targetUri = trackUri;
    rpcClient
      .getTrackCanvas(targetUri)
      .then((res) => {
        if (cancelled || activeUriRef.current !== targetUri) return;
        /* v8 ignore start -- defensive fallback when RPC returns non-string canvas_url */
        const url = res?.ok && typeof res.canvas_url === "string" ? res.canvas_url : null;
        /* v8 ignore stop -- end defensive fallback when RPC returns non-string canvas_url */
        setCanvasUrl(url && isValidCanvasUrl(url) ? url : null);
      })
      .catch(() => {
        /* v8 ignore start -- ignore rejection after unmount or track change */
        if (!cancelled && activeUriRef.current === targetUri) {
        /* v8 ignore stop -- end ignore rejection after unmount or track change */
          setCanvasUrl(null);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [enabled, trackUri]);

  return canvasUrl;
}
