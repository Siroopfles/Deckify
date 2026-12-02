import { FC, useCallback, useEffect, useRef, useState } from "react";
import { DialogButton, Focusable } from "@decky/ui";
import { callable } from "@decky/api";
import {
  FaChartBar,
  FaEllipsisH,
  FaExclamationTriangle,
  FaGamepad,
  FaMusic,
  FaPodcast,
  FaSteam,
  FaTrash,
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
} from "../../types";
import { DeckifyImage } from "../common/DeckifyImage";
import { InteractiveRow } from "../common/InteractiveRow";

const backendGetListeningStats = callable<[StatsTimeRange], ListeningStatsResponse>(
  "get_listening_stats"
);
const backendResetListeningStats = callable<[], { ok: boolean; error?: string }>(
  "reset_listening_stats"
);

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

export const ResetStatsConfirmModal: FC<ResetStatsConfirmModalProps> = ({
  isBusy,
  onCancel,
  onConfirm,
}) => {
  const modalRef = useRef<HTMLDivElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    previousFocusRef.current =
      typeof document !== "undefined" ? (document.activeElement as HTMLElement | null) : null;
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
        onCancel();
      }
    };
    if (typeof window !== "undefined") {
      window.addEventListener("keydown", onKeyDown, true);
    }
    return () => {
      if (typeof cancelAnimationFrame === "function" && rafId) {
        cancelAnimationFrame(rafId);
      }
      if (typeof window !== "undefined") {
        window.removeEventListener("keydown", onKeyDown, true);
      }
      previousFocusRef.current?.focus?.();
      previousFocusRef.current = null;
    };
  }, [onCancel]);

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
        onCancelButton={() => onCancel()}
        {...({ vgp_oncancel: () => onCancel() } as Record<string, unknown>)}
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
          <DialogButton
            data-testid="cancel-reset-stats-btn"
            disabled={isBusy}
            onClick={() => onCancel()}
            style={COMPACT_BTN_STYLE}
          >
            Cancel
          </DialogButton>
          <DialogButton
            data-testid="confirm-reset-stats-btn"
            disabled={isBusy}
            onClick={() => onConfirm()}
            style={{
              ...COMPACT_BTN_STYLE,
              background: "rgba(255, 85, 85, 0.2)",
              color: "#FF5555",
              border: "1px solid rgba(255, 85, 85, 0.5)",
            }}
          >
            {isBusy ? "Resetting..." : "Reset Stats"}
          </DialogButton>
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
  if (pairing.icon_url.startsWith("data:image/")) {
    return (
      <img
        src={pairing.icon_url}
        alt={pairing.name}
        style={{
          width: 40,
          height: 40,
          borderRadius: 6,
          objectFit: "cover",
          flexShrink: 0,
        }}
      />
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

export const StatsTab: FC<StatsTabProps> = ({
  statsTrackingEnabled = true,
  onPlayTrack,
  onOpenActions,
  onFocusTrack,
  onOpenArtist,
  onOpenShow,
  showToast,
}) => {
  const [timeRange, setTimeRange] = useState<StatsTimeRange>("all_time");
  const [stats, setStats] = useState<ListeningStatsResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [showResetModal, setShowResetModal] = useState<boolean>(false);
  const [resetting, setResetting] = useState<boolean>(false);

  const loadStats = useCallback(async (range: StatsTimeRange) => {
    setLoading(true);
    setError(null);
    try {
      const res = await backendGetListeningStats(range);
      if (res?.ok) {
        setStats(res);
      } else {
        setError(res?.error || "Failed to load listening stats.");
      }
    } catch {
      setError("Failed to load listening stats.");
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    void loadStats(timeRange);
  }, [timeRange, loadStats]);

  const handleConfirmReset = useCallback(async () => {
    setResetting(true);
    try {
      const res = await backendResetListeningStats();
      if (res?.ok) {
        setShowResetModal(false);
        showToast?.("Listening stats reset");
        await loadStats(timeRange);
      } else {
        showToast?.(res?.error || "Failed to reset listening stats");
      }
    } catch {
      showToast?.("Failed to reset listening stats");
    }
    setResetting(false);
  }, [loadStats, showToast, timeRange]);

  const topTracks: StatsTrackEntry[] = stats?.top_tracks ?? [];
  const topArtists: StatsArtistEntry[] = stats?.top_artists ?? [];
  const topShows: StatsPodcastShowEntry[] = stats?.top_shows ?? [];
  const topEpisodes: StatsTrackEntry[] = stats?.top_episodes ?? [];
  const gamePairings: StatsGamePairingEntry[] = stats?.game_pairings ?? [];
  const totalMs = stats?.total_ms ?? 0;
  const musicMs = stats?.music_ms ?? 0;
  const podcastMs = stats?.podcast_ms ?? 0;
  const hasAnyData =
    totalMs > 0 ||
    topTracks.length > 0 ||
    topArtists.length > 0 ||
    topShows.length > 0 ||
    topEpisodes.length > 0 ||
    gamePairings.length > 0;
  const topPairing = gamePairings[0] ?? null;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      {/* Header & Time-Range Filter Bar */}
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
              <DialogButton
                key={r.id}
                data-testid={`stats-range-${r.id}`}
                onClick={() => setTimeRange(r.id)}
                style={{
                  ...COMPACT_BTN_STYLE,
                  background: active ? "var(--deckify-accent, #1DB954)" : "rgba(255,255,255,0.08)",
                  color: active ? "#000" : "#fff",
                  fontWeight: active ? 700 : 500,
                }}
              >
                {r.label}
              </DialogButton>
            );
          })}
          <DialogButton
            data-testid="open-reset-stats-btn"
            onClick={() => setShowResetModal(true)}
            style={{
              ...COMPACT_BTN_STYLE,
              background: "rgba(255, 85, 85, 0.2)",
              color: "#FF5555",
              border: "1px solid rgba(255, 85, 85, 0.5)",
              display: "flex",
              alignItems: "center",
              gap: 6,
            }}
          >
            <FaTrash size={11} />
            <span>Reset Stats</span>
          </DialogButton>
        </Focusable>
      </div>

      {/* Tracking-Paused Banner */}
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

      {/* Loading / Error / Empty / Populated */}
      {loading && !stats ? (
        <div style={{ padding: "32px 16px", textAlign: "center", opacity: 0.65, fontSize: 14 }}>
          Loading listening stats...
        </div>
      ) : error ? (
        <div
          data-testid="stats-error-state"
          style={{
            background: "#1C1C1C",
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
          <DialogButton
            data-testid="stats-retry-btn"
            onClick={() => void loadStats(timeRange)}
            style={COMPACT_BTN_STYLE}
          >
            Retry
          </DialogButton>
        </div>
      ) : !hasAnyData ? (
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
      ) : (
        <>
          {/* Hero Summary Strip */}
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

          {/* Music Section (separated from Podcasts per D-04) */}
          <div data-testid="stats-music-section" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <FaMusic size={14} style={{ color: "var(--deckify-accent, #1DB954)" }} />
              <h3 style={{ margin: 0, fontSize: 16, fontWeight: 700 }}>Top Music Tracks</h3>
            </div>
            {topTracks.length === 0 ? (
              <div style={{ fontSize: 12, opacity: 0.55 }}>No music tracks in this range</div>
            ) : (
              <Focusable flow-children="column" style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                {topTracks.map((track, idx) => {
                  const trackItem = toTrackItem(track);
                  return (
                    <InteractiveRow
                      key={track.id || track.uri || idx}
                      data-testid={`stats-track-row-${idx}`}
                      onClick={() => {
                        if (trackItem.uri) onPlayTrack(trackItem.uri);
                      }}
                      onFocus={() => onFocusTrack?.(trackItem)}
                      onBlur={() => onFocusTrack?.(null)}
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: 12,
                        padding: "8px 12px",
                        borderRadius: 8,
                        background: "rgba(255,255,255,0.06)",
                        minHeight: 44,
                      }}
                    >
                      <DeckifyImage
                        src={track.image_url}
                        width={40}
                        height={40}
                        style={{ borderRadius: 4, flexShrink: 0 }}
                      />
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div
                          style={{
                            fontSize: 14,
                            fontWeight: 500,
                            overflow: "hidden",
                            textOverflow: "ellipsis",
                            whiteSpace: "nowrap",
                          }}
                        >
                          {track.name}
                        </div>
                        <div
                          style={{
                            fontSize: 12,
                            opacity: 0.65,
                            overflow: "hidden",
                            textOverflow: "ellipsis",
                            whiteSpace: "nowrap",
                          }}
                        >
                          {`${track.artist || "Unknown"} · ${formatListeningDuration(track.ms)} · ${track.play_count} plays`}
                        </div>
                      </div>
                      <DialogButton
                        data-testid={`stats-track-actions-${idx}`}
                        aria-label={`Actions for ${track.name}`}
                        onClick={(e: any) => {
                          e?.stopPropagation?.();
                          onOpenActions(trackItem);
                        }}
                        style={{ ...COMPACT_BTN_STYLE, padding: "6px 10px" }}
                      >
                        <FaEllipsisH size={12} />
                      </DialogButton>
                    </InteractiveRow>
                  );
                })}
              </Focusable>
            )}

            <h3 style={{ margin: "4px 0 0", fontSize: 16, fontWeight: 700 }}>Top Artists</h3>
            {topArtists.length === 0 ? (
              <div style={{ fontSize: 12, opacity: 0.55 }}>No artists in this range</div>
            ) : (
              <Focusable flow-children="column" style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                {topArtists.map((artist, idx) => (
                  <InteractiveRow
                    key={artist.id || artist.name || idx}
                    data-testid={`stats-artist-row-${idx}`}
                    onClick={() =>
                      onOpenArtist({
                        id: artist.id,
                        name: artist.name,
                        image_url: artist.image_url || undefined,
                      })
                    }
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 12,
                      padding: "8px 12px",
                      borderRadius: 8,
                      background: "rgba(255,255,255,0.06)",
                      minHeight: 44,
                    }}
                  >
                    <DeckifyImage
                      src={artist.image_url}
                      width={40}
                      height={40}
                      style={{ borderRadius: "50%", flexShrink: 0 }}
                    />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div
                        style={{
                          fontSize: 14,
                          fontWeight: 500,
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                          whiteSpace: "nowrap",
                        }}
                      >
                        {artist.name}
                      </div>
                      <div style={{ fontSize: 12, opacity: 0.65 }}>
                        {`${formatListeningDuration(artist.ms)} · ${artist.play_count} plays`}
                      </div>
                    </div>
                  </InteractiveRow>
                ))}
              </Focusable>
            )}
          </div>

          {/* Podcasts Section (separated from Music per D-04) */}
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
                        onOpenShow({
                          id: show.id,
                          name: show.name,
                          uri: `spotify:show:${show.id}`,
                          image_url: show.image_url || undefined,
                        });
                      }
                    }}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 12,
                      padding: "8px 12px",
                      borderRadius: 8,
                      background: "rgba(255,255,255,0.06)",
                      minHeight: 44,
                    }}
                  >
                    <DeckifyImage
                      src={show.image_url}
                      width={40}
                      height={40}
                      style={{ borderRadius: 4, flexShrink: 0 }}
                    />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div
                        style={{
                          fontSize: 14,
                          fontWeight: 500,
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                          whiteSpace: "nowrap",
                        }}
                      >
                        {show.name}
                      </div>
                      <div style={{ fontSize: 12, opacity: 0.65 }}>
                        {`Show · ${formatListeningDuration(show.ms)} · ${show.play_count} plays`}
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
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: 12,
                        padding: "8px 12px",
                        borderRadius: 8,
                        background: "rgba(255,255,255,0.06)",
                        minHeight: 44,
                      }}
                    >
                      <DeckifyImage
                        src={ep.image_url}
                        width={40}
                        height={40}
                        style={{ borderRadius: 4, flexShrink: 0 }}
                      />
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div
                          style={{
                            fontSize: 14,
                            fontWeight: 500,
                            overflow: "hidden",
                            textOverflow: "ellipsis",
                            whiteSpace: "nowrap",
                          }}
                        >
                          {ep.name}
                        </div>
                        <div
                          style={{
                            fontSize: 12,
                            opacity: 0.65,
                            overflow: "hidden",
                            textOverflow: "ellipsis",
                            whiteSpace: "nowrap",
                          }}
                        >
                          {`${ep.show_name || "Podcast"} · ${formatListeningDuration(ep.ms)}`}
                        </div>
                      </div>
                    </InteractiveRow>
                  );
                })}
              </Focusable>
            )}
          </div>

          {/* Top Game + Soundtrack Pairings Section */}
          <div data-testid="stats-games-section" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <FaGamepad size={14} style={{ color: "var(--deckify-accent, #1DB954)" }} />
              <h3 style={{ margin: 0, fontSize: 16, fontWeight: 700 }}>
                Top Game + Soundtrack Pairings
              </h3>
            </div>
            {gamePairings.length === 0 ? (
              <div style={{ fontSize: 12, opacity: 0.55 }}>No game pairings in this range</div>
            ) : (
              <Focusable flow-children="column" style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                {gamePairings.map((pairing, idx) => {
                  const topTrack = pairing.top_tracks?.[0];
                  const topTrackItem = topTrack ? toTrackItem(topTrack) : null;
                  return (
                    <InteractiveRow
                      key={`game-${pairing.app_id}-${idx}`}
                      data-testid={`stats-game-row-${pairing.app_id}`}
                      onClick={() => {
                        if (topTrackItem?.uri) onPlayTrack(topTrackItem.uri);
                      }}
                      onFocus={() => onFocusTrack?.(topTrackItem)}
                      onBlur={() => onFocusTrack?.(null)}
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: 12,
                        padding: "8px 12px",
                        borderRadius: 8,
                        background: "rgba(255,255,255,0.06)",
                        minHeight: 44,
                      }}
                    >
                      {renderGameArtwork(pairing)}
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div
                          style={{
                            fontSize: 14,
                            fontWeight: 500,
                            overflow: "hidden",
                            textOverflow: "ellipsis",
                            whiteSpace: "nowrap",
                          }}
                        >
                          {pairing.name}
                        </div>
                        <div
                          style={{
                            fontSize: 12,
                            opacity: 0.65,
                            overflow: "hidden",
                            textOverflow: "ellipsis",
                            whiteSpace: "nowrap",
                          }}
                        >
                          {topTrack
                            ? `${formatListeningDuration(pairing.total_ms)} · Top track: ${topTrack.name}`
                            : formatListeningDuration(pairing.total_ms)}
                        </div>
                      </div>
                      {topTrackItem && (
                        <DialogButton
                          data-testid={`stats-game-actions-${pairing.app_id}`}
                          aria-label={`Actions for ${topTrack?.name || pairing.name}`}
                          onClick={(e: any) => {
                            e?.stopPropagation?.();
                            onOpenActions(topTrackItem);
                          }}
                          style={{ ...COMPACT_BTN_STYLE, padding: "6px 10px" }}
                        >
                          <FaEllipsisH size={12} />
                        </DialogButton>
                      )}
                    </InteractiveRow>
                  );
                })}
              </Focusable>
            )}
          </div>
        </>
      )}

      {showResetModal && (
        <ResetStatsConfirmModal
          isBusy={resetting}
          onCancel={() => setShowResetModal(false)}
          onConfirm={() => void handleConfirmReset()}
        />
      )}
    </div>
  );
};
