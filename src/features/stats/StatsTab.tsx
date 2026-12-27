import { FC, useCallback, useEffect, useRef, useState } from "react";
import { Focusable } from "@decky/ui";
import { rpcClient } from "../../core/rpcClient";
import { SkeletonList } from "../../shared/components/SkeletonLoader";
import { useTranslation } from "../../i18n";
import {
  FaChartBar,
  FaEllipsisH,
  FaExclamationTriangle,
  FaGamepad,
  FaMusic,
  FaPodcast,
  FaSteam,
} from "react-icons/fa";
import {
  ArtistItem,
  ListeningStatsResponse,
  ShowItem,
  StatsArtistEntry,
  StatsGamePairingEntry,
  StatsPodcastShowEntry,
  StatsTimeRange,
  StatsTrackEntry,
  TrackItem,
} from "../../contracts/types";
import { DeckifyImage } from "../../shared/components/DeckifyImage";
import { DeckifyPillButton, InteractiveRow } from "../../shared/components/InteractiveRow";

const TIME_RANGES: { id: StatsTimeRange; label: string }[] = [
  { id: "week", label: "Week" },
  { id: "month", label: "Month" },
  { id: "all_time", label: "All Time" },
];

const COMPACT_BTN_STYLE = {
  width: "auto" as const,
  minWidth: "auto" as const,
  padding: "8px 16px",
  fontSize: 12,
  flexShrink: 0,
};

export function formatListeningDuration(ms: number | undefined | null): string {
  const safeMs = typeof ms === "number" && Number.isFinite(ms) && ms > 0 ? ms : 0;
  if (safeMs < 60_000) {
    const secs = Math.floor(safeMs / 1000);
    return secs > 0 ? `${secs}s` : "0m";
  }
  const totalMinutes = Math.floor(safeMs / 60_000);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours > 0) {
    return minutes > 0 ? `${hours}h ${minutes}m` : `${hours}h`;
  }
  return `${minutes}m`;
}

function toTrackItem(entry: StatsTrackEntry): TrackItem {
  const uri = entry.uri || (entry.id ? `spotify:${entry.is_spoken ? "episode" : "track"}:${entry.id}` : undefined);
  return {
    id: entry.id,
    track_id: entry.id,
    uri,
    name: entry.name,
    artist: entry.artist || entry.show_name || "Unknown",
    album: entry.album || entry.show_name || "",
    image_url: entry.image_url,
    artwork_url: entry.image_url,
    artist_id: entry.artist_id,
    media_type: entry.is_spoken ? "episode" : "track",
  };
}

export interface ResetStatsConfirmModalProps {
  isBusy: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}

function useResetModalFocus(onCancel: () => void) {
  const modalRef = useRef<HTMLDivElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const onCancelRef = useRef(onCancel);
  onCancelRef.current = onCancel;

  useEffect(() => {
    previousFocusRef.current =
      /* v8 ignore start -- SSR/non-browser guard */ typeof document !== "undefined" ? (document.activeElement as HTMLElement | null) : null; /* v8 ignore stop -- end SSR/non-browser guard */
    const rafId =
      typeof requestAnimationFrame === "function"
        ? requestAnimationFrame(() => {
            const target = modalRef.current?.querySelector('button, [tabindex="0"]') as HTMLElement | null;
            target?.focus?.();
          })
        : 0;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        onCancelRef.current();
      }
    };
    /* v8 ignore start -- SSR/non-browser guard */ if (typeof window !== "undefined") { /* v8 ignore stop -- end SSR/non-browser guard */
      window.addEventListener("keydown", onKeyDown, true);
    }
    return () => {
      if (typeof cancelAnimationFrame === "function" && rafId) {
        cancelAnimationFrame(rafId);
      }
      /* v8 ignore start -- SSR/non-browser guard */ if (typeof window !== "undefined") { /* v8 ignore stop -- end SSR/non-browser guard */
        window.removeEventListener("keydown", onKeyDown, true);
      }
      previousFocusRef.current?.focus?.();
      previousFocusRef.current = null;
    };
  }, []);

  return { modalRef, onCancelRef };
}

export const ResetStatsConfirmModal: FC<ResetStatsConfirmModalProps> = ({
  isBusy,
  onCancel,
  onConfirm,
}) => {
  const { modalRef, onCancelRef } = useResetModalFocus(onCancel);

  return (
    <div
      ref={modalRef}
      data-testid="reset-stats-confirm-modal"
      style={{
        position: "fixed",
        inset: 0,
        background: "rgba(0,0,0,0.85)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        zIndex: 200,
      }}
    >
      <Focusable
        flow-children="column"
        onCancelButton={() => onCancelRef.current()}
        {...({ vgp_oncancel: () => onCancelRef.current() } as Record<string, unknown>)}
        style={{
          background: "#1C1C1C",
          border: "1px solid rgba(255,255,255,0.15)",
          borderRadius: 14,
          padding: 24,
          width: 420,
          maxWidth: "90%",
          display: "flex",
          flexDirection: "column",
          gap: 14,
        }}
      >
        <h3 style={{ margin: 0, fontSize: 16, fontWeight: 700, color: "#FF5555" }}>
          Reset Listening Stats?
        </h3>
        <p style={{ margin: 0, fontSize: 14, lineHeight: 1.5, opacity: 0.9 }}>
          This permanently clears all locally recorded Deck Wrapped listening time, play counts, and
          game pairings. Your Spotify account history is not affected.
        </p>
        <Focusable flow-children="horizontal" style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
          <DeckifyPillButton
            data-testid="cancel-reset-stats-btn"
            disabled={isBusy}
            onClick={() => onCancel()}
          >
            Cancel
          </DeckifyPillButton>
          <DeckifyPillButton
            data-testid="confirm-reset-stats-btn"
            disabled={isBusy}
            onClick={() => onConfirm()}
            style={{
              background: "rgba(255, 85, 85, 0.2)",
              color: "#FF5555",
              border: "1px solid rgba(255, 85, 85, 0.5)",
            }}
          >
            {isBusy ? "Resetting..." : "Reset Stats"}
          </DeckifyPillButton>
        </Focusable>
      </Focusable>
    </div>
  );
};

export interface StatsTabProps {
  statsTrackingEnabled?: boolean;
  onPlayTrack: (uri: string, contextUri?: string, allUris?: string[], startIdx?: number) => void;
  onToggleLike?: (trackId?: string) => void;
  onOpenActions: (track: TrackItem) => void;
  onFocusTrack?: (track: TrackItem | null) => void;
  onOpenArtist: (artist: ArtistItem) => void;
  onOpenShow: (show: ShowItem) => void;
  showToast?: (msg: string) => void;
}

function renderGameArtwork(pairing: StatsGamePairingEntry) {
  if (pairing.app_id === 0 || !pairing.icon_url) {
    return (
      <div
        style={{
          width: 40,
          height: 40,
          borderRadius: 6,
          background: "#121212",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          flexShrink: 0,
        }}
      >
        {pairing.app_id === 0 ? <FaSteam size={20} /> : <FaGamepad size={20} />}
      </div>
    );
  }
  return (
    <DeckifyImage
      src={pairing.icon_url}
      width={40}
      height={40}
      style={{ borderRadius: 6, flexShrink: 0 }}
    />
  );
}

function renderStatsHeader({
  timeRange,
  onSelectRange,
}: {
  timeRange: StatsTimeRange;
  onSelectRange: (range: StatsTimeRange) => void;
}) {
  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 12,
        flexWrap: "wrap",
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <FaChartBar size={18} style={{ color: "var(--deckify-accent, #1DB954)" }} />
        <h2 style={{ margin: 0, fontSize: 16, fontWeight: 700, lineHeight: 1.2 }}>Deck Wrapped</h2>
      </div>
      <Focusable
        flow-children="horizontal"
        data-testid="stats-filter-bar"
        style={{ display: "flex", gap: 8, flexShrink: 0, alignItems: "center" }}
      >
        {TIME_RANGES.map((r) => {
          const active = timeRange === r.id;
          return (
            <DeckifyPillButton
              key={r.id}
              data-testid={`stats-range-${r.id}`}
              active={active}
              onClick={() => onSelectRange(r.id)}
              style={{
                padding: "8px 16px",
                fontSize: 12,
                fontWeight: active ? 700 : 500,
              }}
            >
              {r.label}
            </DeckifyPillButton>
          );
        })}
      </Focusable>
    </div>
  );
}

function renderStatsHeroStrip({
  totalMs,
  musicMs,
  podcastMs,
  topPairing,
}: {
  totalMs: number;
  musicMs: number;
  podcastMs: number;
  topPairing: StatsGamePairingEntry | null;
}) {
  return (
    <div
      data-testid="stats-hero-strip"
      style={{
        display: "grid",
        gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))",
        gap: 12,
      }}
    >
      <div style={{ background: "#1C1C1C", padding: 16, borderRadius: 10 }}>
        <div style={{ fontSize: 12, fontWeight: 500, opacity: 0.65, marginBottom: 4 }}>
          Total Listening Time
        </div>
        <div
          style={{
            fontSize: 24,
            fontWeight: 700,
            lineHeight: 1.2,
            color: "var(--deckify-accent, #1DB954)",
          }}
        >
          {formatListeningDuration(totalMs)}
        </div>
      </div>

      <div style={{ background: "#1C1C1C", padding: 16, borderRadius: 10 }}>
        <div style={{ fontSize: 12, fontWeight: 500, opacity: 0.65, marginBottom: 4 }}>
          Music vs Podcasts
        </div>
        <div style={{ fontSize: 24, fontWeight: 700, lineHeight: 1.2 }}>
          {formatListeningDuration(musicMs)}
        </div>
        <div style={{ fontSize: 12, opacity: 0.75, marginTop: 4 }}>
          {`Music: ${formatListeningDuration(musicMs)} · Podcasts: ${formatListeningDuration(podcastMs)}`}
        </div>
      </div>

      <div style={{ background: "#1C1C1C", padding: 16, borderRadius: 10 }}>
        <div style={{ fontSize: 12, fontWeight: 500, opacity: 0.65, marginBottom: 4 }}>
          Top Game Pairing
        </div>
        <div
          style={{
            fontSize: 24,
            fontWeight: 700,
            lineHeight: 1.2,
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap",
          }}
        >
          {topPairing ? formatListeningDuration(topPairing.total_ms) : "0m"}
        </div>
        <div
          style={{
            fontSize: 12,
            opacity: 0.75,
            marginTop: 4,
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap",
          }}
        >
          {topPairing ? topPairing.name : "SteamOS / No Game"}
        </div>
      </div>
    </div>
  );
}

function renderStatsTopTracksList({
  topTracks,
  onPlayTrack,
  onOpenActions,
  onFocusTrack,
}: {
  topTracks: StatsTrackEntry[];
  onPlayTrack: StatsTabProps["onPlayTrack"];
  onOpenActions: StatsTabProps["onOpenActions"];
  onFocusTrack?: StatsTabProps["onFocusTrack"];
}) {
  if (topTracks.length === 0) {
    return <div style={{ fontSize: 12, opacity: 0.55 }}>No music tracks in this range</div>;
  }
  return (
    <Focusable flow-children="column" style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      {topTracks.map((track, idx) => {
        const trackItem = toTrackItem(track);
        return (
          <Focusable
            key={track.id || track.uri || idx}
            flow-children="horizontal"
            style={{ display: "flex", alignItems: "center", gap: 8 }}
          >
            <InteractiveRow
              data-testid={`stats-track-row-${idx}`}
              onClick={() => {
                if (trackItem.uri) onPlayTrack(trackItem.uri);
              }}
              onFocus={() => onFocusTrack?.(trackItem)}
              onBlur={() => onFocusTrack?.(null)}
              style={{ flex: 1, minWidth: 0, gap: 12, minHeight: 44 }}
            >
              <DeckifyImage src={track.image_url} width={40} height={40} style={{ borderRadius: 4, flexShrink: 0 }} />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 14, fontWeight: 500, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                  {track.name}
                </div>
                <div style={{ fontSize: 12, opacity: 0.65, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                  {`${track.artist || "Unknown"} · ${formatListeningDuration(track.ms)} · ${Number.isFinite(track.play_count) ? track.play_count : 0} plays`}
                </div>
              </div>
            </InteractiveRow>
            <DeckifyPillButton
              data-testid={`stats-track-actions-${idx}`}
              aria-label={`Actions for ${track.name}`}
              onClick={(e) => {
                e?.stopPropagation?.();
                onOpenActions(trackItem);
              }}
              style={{ padding: "8px 12px" }}
            >
              <FaEllipsisH size={12} />
            </DeckifyPillButton>
          </Focusable>
        );
      })}
    </Focusable>
  );
}

function renderStatsTopArtistsList({
  topArtists,
  onOpenArtist,
}: {
  topArtists: StatsArtistEntry[];
  onOpenArtist: StatsTabProps["onOpenArtist"];
}) {
  if (topArtists.length === 0) {
    return <div style={{ fontSize: 12, opacity: 0.55 }}>No artists in this range</div>;
  }
  return (
    <Focusable flow-children="column" style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      {topArtists.map((artist, idx) => (
        <InteractiveRow
          key={artist.id || artist.name || idx}
          data-testid={`stats-artist-row-${idx}`}
          onClick={() => {
            if (artist.id) {
              onOpenArtist({ id: artist.id, name: artist.name, image_url: artist.image_url || undefined });
            }
          }}
          style={{ display: "flex", alignItems: "center", gap: 12, minHeight: 44 }}
        >
          <DeckifyImage src={artist.image_url} width={40} height={40} style={{ borderRadius: "50%", flexShrink: 0 }} />
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 14, fontWeight: 500, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
              {artist.name}
            </div>
            <div style={{ fontSize: 12, opacity: 0.65 }}>
              {`${formatListeningDuration(artist.ms)} · ${Number.isFinite(artist.play_count) ? artist.play_count : 0} plays`}
            </div>
          </div>
        </InteractiveRow>
      ))}
    </Focusable>
  );
}

function renderStatsPodcastsSection({
  topShows,
  topEpisodes,
  onOpenShow,
  onPlayTrack,
  onFocusTrack,
}: {
  topShows: StatsPodcastShowEntry[];
  topEpisodes: StatsTrackEntry[];
  onOpenShow: StatsTabProps["onOpenShow"];
  onPlayTrack: StatsTabProps["onPlayTrack"];
  onFocusTrack?: StatsTabProps["onFocusTrack"];
}) {
  return (
    <div data-testid="stats-podcasts-section" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <FaPodcast size={14} style={{ color: "var(--deckify-accent, #1DB954)" }} />
        <h3 style={{ margin: 0, fontSize: 16, fontWeight: 700 }}>Podcasts</h3>
      </div>
      {topShows.length === 0 && topEpisodes.length === 0 ? (
        <div style={{ fontSize: 12, opacity: 0.55 }}>No podcast episodes in this range</div>
      ) : (
        <Focusable flow-children="column" style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          {topShows.map((show, idx) => (
            <InteractiveRow
              key={`show-${show.id || show.name || idx}`}
              data-testid={`stats-show-row-${idx}`}
              onClick={() => {
                if (show.id) {
                  onOpenShow({ id: show.id, name: show.name, uri: `spotify:show:${show.id}`, image_url: show.image_url || undefined });
                }
              }}
              style={{ display: "flex", alignItems: "center", gap: 12, minHeight: 44 }}
            >
              <DeckifyImage src={show.image_url} width={40} height={40} style={{ borderRadius: 4, flexShrink: 0 }} />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 14, fontWeight: 500, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                  {show.name}
                </div>
                <div style={{ fontSize: 12, opacity: 0.65 }}>
                  {`Show · ${formatListeningDuration(show.ms)} · ${Number.isFinite(show.play_count) ? show.play_count : 0} plays`}
                </div>
              </div>
            </InteractiveRow>
          ))}
          {topEpisodes.map((ep, idx) => {
            const epItem = toTrackItem({ ...ep, is_spoken: true });
            return (
              <InteractiveRow
                key={`ep-${ep.id || ep.uri || idx}`}
                data-testid={`stats-episode-row-${idx}`}
                onClick={() => {
                  if (epItem.uri) onPlayTrack(epItem.uri);
                }}
                onFocus={() => onFocusTrack?.(epItem)}
                onBlur={() => onFocusTrack?.(null)}
                style={{ display: "flex", alignItems: "center", gap: 12, padding: "8px 12px", borderRadius: 8, background: "rgba(255,255,255,0.06)", minHeight: 44 }}
              >
                <DeckifyImage src={ep.image_url} width={40} height={40} style={{ borderRadius: 4, flexShrink: 0 }} />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 14, fontWeight: 500, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    {ep.name}
                  </div>
                  <div style={{ fontSize: 12, opacity: 0.65, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    {`${ep.show_name || "Podcast"} · ${formatListeningDuration(ep.ms)}`}
                  </div>
                </div>
              </InteractiveRow>
            );
          })}
        </Focusable>
      )}
    </div>
  );
}

function renderStatsGamesSection({
  gamePairings,
  onPlayTrack,
  onOpenActions,
  onFocusTrack,
}: {
  gamePairings: StatsGamePairingEntry[];
  onPlayTrack: StatsTabProps["onPlayTrack"];
  onOpenActions: StatsTabProps["onOpenActions"];
  onFocusTrack?: StatsTabProps["onFocusTrack"];
}) {
  return (
    <div data-testid="stats-games-section" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <FaGamepad size={14} style={{ color: "var(--deckify-accent, #1DB954)" }} />
        <h3 style={{ margin: 0, fontSize: 16, fontWeight: 700 }}>Top Game + Soundtrack Pairings</h3>
      </div>
      {gamePairings.length === 0 ? (
        <div style={{ fontSize: 12, opacity: 0.55 }}>No game pairings in this range</div>
      ) : (
        <Focusable flow-children="column" style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          {gamePairings.map((pairing, idx) => {
            const topTrack = pairing.top_tracks?.[0];
            const topTrackItem = topTrack ? toTrackItem(topTrack) : null;
            return (
              <Focusable
                key={`game-${pairing.app_id}-${idx}`}
                flow-children="horizontal"
                style={{ display: "flex", alignItems: "center", gap: 8 }}
              >
                <InteractiveRow
                  data-testid={`stats-game-row-${pairing.app_id}`}
                  onClick={() => {
                    if (topTrackItem?.uri) onPlayTrack(topTrackItem.uri);
                  }}
                  onFocus={() => onFocusTrack?.(topTrackItem)}
                  onBlur={() => onFocusTrack?.(null)}
                  style={{ flex: 1, minWidth: 0, gap: 12, minHeight: 44 }}
                >
                  {renderGameArtwork(pairing)}
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 14, fontWeight: 500, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      {pairing.name}
                    </div>
                    <div style={{ fontSize: 12, opacity: 0.65, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      {topTrack
                        ? `${formatListeningDuration(pairing.total_ms)} · Top track: ${topTrack.name}`
                        : formatListeningDuration(pairing.total_ms)}
                    </div>
                  </div>
                </InteractiveRow>
                {topTrackItem && (
                  <DeckifyPillButton
                    data-testid={`stats-game-actions-${pairing.app_id}`}
                    aria-label={`Actions for ${topTrack?.name || pairing.name}`}
                    onClick={(e) => {
                      e?.stopPropagation?.();
                      onOpenActions(topTrackItem);
                    }}
                    style={{ padding: "8px 12px" }}
                  >
                    <FaEllipsisH size={12} />
                  </DeckifyPillButton>
                )}
              </Focusable>
            );
          })}
        </Focusable>
      )}
    </div>
  );
}

function renderStatsErrorState({ onRetry }: { onRetry: () => void }) {
  return (
    <div
      data-testid="stats-error-state"
      style={{
        background: "var(--deckify-surface, #1C1C1C)",
        color: "var(--deckify-text, #FFFFFF)",
        borderRadius: 10,
        padding: 24,
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        gap: 12,
        textAlign: "center",
      }}
    >
      <FaExclamationTriangle size={22} style={{ color: "#FF5555" }} />
      <p style={{ margin: 0, fontSize: 14, opacity: 0.85 }}>
        Failed to load listening stats. Check that the Deckify backend is running and select Retry.
      </p>
      <DeckifyPillButton data-testid="stats-retry-btn" onClick={onRetry} style={COMPACT_BTN_STYLE}>
        Retry
      </DeckifyPillButton>
    </div>
  );
}

function renderStatsEmptyState() {
  return (
    <div
      data-testid="stats-empty-state"
      style={{
        background: "#1C1C1C",
        borderRadius: 10,
        padding: "48px 24px",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        gap: 8,
        textAlign: "center",
      }}
    >
      <FaChartBar size={28} style={{ opacity: 0.45 }} />
      <h3 style={{ margin: 0, fontSize: 16, fontWeight: 700 }}>No Listening Stats Yet</h3>
      <p style={{ margin: 0, fontSize: 14, opacity: 0.7, maxWidth: 420 }}>
        Play music or podcasts on your Steam Deck to start building your Deck Wrapped stats.
      </p>
    </div>
  );
}

function useListeningStats(timeRange: StatsTimeRange) {
  const [stats, setStats] = useState<ListeningStatsResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const requestIdRef = useRef(0);

  const loadStats = useCallback(async (range: StatsTimeRange) => {
    const requestId = ++requestIdRef.current;
    setLoading(true);
    setError(null);
    try {
      const res = await rpcClient.getListeningStats(range);
      if (requestId !== requestIdRef.current) return;
      if (res?.ok) {
        setStats(res);
      } else {
        setError(res?.error || "Failed to load listening stats.");
      }
    } catch {
      if (requestId !== requestIdRef.current) return;
      setError("Failed to load listening stats.");
    }
    /* v8 ignore start -- invariant: try/catch already returns early on stale requestId */ if (requestId === requestIdRef.current) { /* v8 ignore stop -- end invariant: try/catch already returns early on stale requestId */
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadStats(timeRange);
  }, [timeRange, loadStats]);

  return { stats, loading, error, loadStats };
}

function hasStatsData(stats: ListeningStatsResponse | null): boolean {
  /* v8 ignore start -- invariant: defensive guard when stats is null */ if (!stats) return false; /* v8 ignore stop -- end invariant: defensive guard when stats is null */
  if ((stats.total_ms ?? 0) > 0) return true;
  const lists = [
    stats.top_tracks,
    stats.top_artists,
    stats.top_shows,
    stats.top_episodes,
    stats.game_pairings,
  ];
  return lists.some((list) => Array.isArray(list) && list.length > 0);
}

function renderStatsContent({
  stats,
  loading,
  error,
  onRetry,
  onPlayTrack,
  onOpenActions,
  onFocusTrack,
  onOpenArtist,
  onOpenShow,
}: {
  stats: ListeningStatsResponse | null;
  loading: boolean;
  error: string | null;
  onRetry: () => void;
} & Omit<StatsTabProps, "statsTrackingEnabled" | "onToggleLike" | "showToast">) {
  if (loading && !stats) {
    return (
      <div style={{ padding: "16px 0" }}>
        <SkeletonList count={4} />
      </div>
    );
  }
  if (error) return renderStatsErrorState({ onRetry });
  if (!stats || !hasStatsData(stats)) return renderStatsEmptyState();
  const gamePairings = stats.game_pairings ?? [];
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      {renderStatsHeroStrip({
        totalMs: stats.total_ms ?? 0,
        musicMs: stats.music_ms ?? 0,
        podcastMs: stats.podcast_ms ?? 0,
        topPairing: gamePairings[0] ?? null,
      })}
      <div data-testid="stats-music-section" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <FaMusic size={14} style={{ color: "var(--deckify-accent, #1DB954)" }} />
          <h3 style={{ margin: 0, fontSize: 16, fontWeight: 700 }}>Top Music Tracks</h3>
        </div>
        {renderStatsTopTracksList({
          topTracks: stats.top_tracks ?? [],
          onPlayTrack,
          onOpenActions,
          onFocusTrack,
        })}
        <h3 style={{ margin: "4px 0 0", fontSize: 16, fontWeight: 700 }}>Top Artists</h3>
        {renderStatsTopArtistsList({ topArtists: stats.top_artists ?? [], onOpenArtist })}
      </div>
      {renderStatsPodcastsSection({
        topShows: stats.top_shows ?? [],
        topEpisodes: stats.top_episodes ?? [],
        onOpenShow,
        onPlayTrack,
        onFocusTrack,
      })}
      {renderStatsGamesSection({
        gamePairings,
        onPlayTrack,
        onOpenActions,
        onFocusTrack,
      })}
    </div>
  );
}

export const StatsTab: FC<StatsTabProps> = ({
  statsTrackingEnabled = true,
  onPlayTrack,
  onOpenActions,
  onFocusTrack,
  onOpenArtist,
  onOpenShow,
}) => {
  const [timeRange, setTimeRange] = useState<StatsTimeRange>("all_time");
  const { stats, loading, error, loadStats } = useListeningStats(timeRange);
  const { t } = useTranslation();

  return (
    <div aria-label={t("tabs.stats")} style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      {renderStatsHeader({ timeRange, onSelectRange: setTimeRange })}
      {statsTrackingEnabled === false && (
        <div
          data-testid="stats-paused-banner"
          style={{
            background: "#1C1C1C",
            border: "1px solid rgba(255,255,255,0.12)",
            borderRadius: 10,
            padding: "10px 14px",
            fontSize: 13,
            opacity: 0.9,
          }}
        >
          Listening stats tracking is paused in Settings. Existing stats are preserved.
        </div>
      )}
      {renderStatsContent({
        stats,
        loading,
        error,
        onRetry: () => void loadStats(timeRange),
        onPlayTrack,
        onOpenActions,
        onFocusTrack,
        onOpenArtist,
        onOpenShow,
      })}
    </div>
  );
};
