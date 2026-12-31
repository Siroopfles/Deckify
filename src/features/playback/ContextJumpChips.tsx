import { FC, useMemo } from "react";
import { Focusable } from "@decky/ui";
import { FaCompactDisc, FaListUl, FaPodcast, FaUser } from "react-icons/fa";
import { StatusResponse, TrackItem, TrackMeta } from "../../contracts/types";
import { DeckifyPillButton } from "../../shared/components/InteractiveRow";
import { isSpokenContent } from "../../shared/utils/playback";

export interface ContextJumpTarget {
  id: string;
  label: string;
  uri?: string;
}

export interface ContextJumpTargets {
  artist: ContextJumpTarget | null;
  album: ContextJumpTarget | null;
  playlist: ContextJumpTarget | null;
  show: ContextJumpTarget | null;
}

export interface ContextJumpChipsProps {
  status: StatusResponse | null;
  track?: TrackMeta | TrackItem | null;
  onOpenArtist?: (artistId: string, name?: string) => void;
  onOpenAlbum?: (albumId: string, name?: string) => void;
  onOpenPlaylist?: (playlistId: string, name?: string) => void;
  onOpenShow?: (showId: string, name?: string) => void;
}

function readTrimmedString(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function extractSpotifyUriId(uri: string | null | undefined, prefix: string): string | null {
  if (typeof uri !== "string" || !uri.startsWith(prefix)) return null;
  const rest = uri.slice(prefix.length).split(":")[0]?.trim();
  return rest && rest.length > 0 ? rest : null;
}

function buildTarget(id: string | null, label: string, uriPrefix: string): ContextJumpTarget | null {
  return id ? { id, label, uri: `${uriPrefix}:${id}` } : null;
}

function extractShowTarget(
  track: TrackMeta | TrackItem,
  contextUri: string | null,
): ContextJumpTarget | null {
  const raw = track as unknown as Record<string, unknown>;
  const showId = readTrimmedString(raw.show_id) ?? extractSpotifyUriId(contextUri, "spotify:show:");
  if (!showId) return null;
  const label =
    readTrimmedString(raw.show_name) ??
    readTrimmedString(track.album) ??
    readTrimmedString(track.artist) ??
    "Show";
  return buildTarget(showId, label, "spotify:show");
}

export function extractContextTargets(
  status: StatusResponse | null,
  track: TrackMeta | TrackItem | null | undefined,
): ContextJumpTargets {
  if (!track) {
    return { artist: null, album: null, playlist: null, show: null };
  }

  const isSpoken = isSpokenContent(track);
  const contextUri = readTrimmedString(status?.context_uri);
  const artist = buildTarget(
    readTrimmedString(track.artist_id),
    readTrimmedString(track.artist) ?? "Artist",
    "spotify:artist",
  );

  if (isSpoken) {
    return { artist, album: null, playlist: null, show: extractShowTarget(track, contextUri) };
  }

  const album = buildTarget(
    readTrimmedString(track.album_id),
    readTrimmedString(track.album) ?? "Album",
    "spotify:album",
  );
  const playlist = buildTarget(
    extractSpotifyUriId(contextUri, "spotify:playlist:"),
    "Playlist",
    "spotify:playlist",
  );

  return { artist, album, playlist, show: null };
}

const CHIP_STYLE = {
  minHeight: 32,
  padding: "4px 12px",
  fontSize: 12,
  fontWeight: 600,
  maxWidth: 160,
};

const LABEL_STYLE = {
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap" as const,
};

export const ContextJumpChips: FC<ContextJumpChipsProps> = ({
  status,
  track,
  onOpenArtist,
  onOpenAlbum,
  onOpenPlaylist,
  onOpenShow,
}) => {
  const targets = useMemo(() => extractContextTargets(status, track), [status, track]);
  const hasAny = Boolean(targets.artist || targets.album || targets.playlist || targets.show);
  if (!hasAny) return null;

  return (
    <Focusable
      flow-children="horizontal"
      data-testid="context-jump-chips"
      style={{
        display: "flex",
        flexWrap: "wrap",
        alignItems: "center",
        justifyContent: "center",
        gap: 6,
        marginBottom: 10,
      }}
    >
      {targets.artist && (
        <DeckifyPillButton
          data-testid="context-jump-artist"
          aria-label={`Open artist ${targets.artist.label}`}
          onClick={() => onOpenArtist?.(targets.artist!.id, targets.artist!.label)}
          style={CHIP_STYLE}
        >
          <FaUser size={11} style={{ flexShrink: 0 }} />
          <span style={LABEL_STYLE}>{targets.artist.label}</span>
        </DeckifyPillButton>
      )}
      {targets.album && (
        <DeckifyPillButton
          data-testid="context-jump-album"
          aria-label={`Open album ${targets.album.label}`}
          onClick={() => onOpenAlbum?.(targets.album!.id, targets.album!.label)}
          style={CHIP_STYLE}
        >
          <FaCompactDisc size={11} style={{ flexShrink: 0 }} />
          <span style={LABEL_STYLE}>{targets.album.label}</span>
        </DeckifyPillButton>
      )}
      {targets.show && (
        <DeckifyPillButton
          data-testid="context-jump-context"
          aria-label={`Open show ${targets.show.label}`}
          onClick={() => onOpenShow?.(targets.show!.id, targets.show!.label)}
          style={CHIP_STYLE}
        >
          <FaPodcast size={11} style={{ flexShrink: 0 }} />
          <span style={LABEL_STYLE}>{targets.show.label}</span>
        </DeckifyPillButton>
      )}
      {!targets.show && targets.playlist && (
        <DeckifyPillButton
          data-testid="context-jump-context"
          aria-label={`Open playlist ${targets.playlist.label}`}
          onClick={() => onOpenPlaylist?.(targets.playlist!.id, targets.playlist!.label)}
          style={CHIP_STYLE}
        >
          <FaListUl size={11} style={{ flexShrink: 0 }} />
          <span style={LABEL_STYLE}>{targets.playlist.label}</span>
        </DeckifyPillButton>
      )}
    </Focusable>
  );
};
