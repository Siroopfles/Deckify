import { toaster } from "@decky/api";
import { isAbortError, withAbortSignal } from "../../core/coalesce";
import { rpcClient } from "../../core/rpcClient";
import { PlaylistItem, TrackItem } from "../../contracts/types";
import { useTranslation } from "../../i18n";

export async function deletePlaylistWithAbort(opts: {
  confirmDeletePlaylist: PlaylistItem | null;
  onDeletePlaylist?: (playlist: PlaylistItem) => unknown;
  signal?: AbortSignal;
  onCleared: () => void;
}) {
  const { confirmDeletePlaylist, onDeletePlaylist, signal, onCleared } = opts;
  if (!confirmDeletePlaylist) return;
  try {
    if (onDeletePlaylist) await withAbortSignal(Promise.resolve(onDeletePlaylist(confirmDeletePlaylist)), signal);
    /* v8 ignore start -- defensive guard when aborted during playlist deletion */
    if (!signal?.aborted) onCleared();
    /* v8 ignore stop -- end defensive guard when aborted during playlist deletion */
  } catch (err) {
    if (signal?.aborted || isAbortError(err)) return;
    console.error("[Deckify PlaylistsTab] delete playlist failed:", err);
    toaster.toast({
      title: "Deckify",
      body: err instanceof Error && err.message ? err.message : "Failed to delete playlist. Please try again.",
      duration: 3500,
    });
  }
}

export async function runPlaylistSmartShuffle(opts: {
  activePlaylist: PlaylistItem | null;
  playlistTracks: TrackItem[];
  smartShuffling: boolean;
  signal?: AbortSignal;
  setSmartShuffling: (v: boolean) => void;
  setSmartShuffleActive: (v: boolean) => void;
  t: ReturnType<typeof useTranslation>["t"];
}) {
  const { activePlaylist, playlistTracks, smartShuffling, signal, setSmartShuffling, setSmartShuffleActive, t } = opts;
  if (!activePlaylist || smartShuffling) return;
  setSmartShuffling(true);
  try {
    const uris = playlistTracks.map((tr) => tr.uri).filter((u): u is string => Boolean(u));
    const res = await rpcClient.smartShufflePlaylist(activePlaylist.id, uris, 86400, true);
    if (signal?.aborted) return;
    if (res?.ok) {
      setSmartShuffleActive(true);
      toaster.toast({
        title: "Deckify",
        body: res.used_fallback ? t("smartShuffle.fallbackToast") : t("smartShuffle.activeToast"),
        duration: 3500,
      });
    }
  } catch (err) {
    if (signal?.aborted) return;
    console.debug("[Deckify PlaylistsTab] smart shuffle failed:", err);
  } finally {
    if (!signal?.aborted) setSmartShuffling(false);
  }
}
