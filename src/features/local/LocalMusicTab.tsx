import { FC, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { Focusable } from "@decky/ui";
import { FaChevronLeft, FaChevronRight, FaCog, FaCompactDisc, FaEllipsisV, FaFolder, FaMusic, FaSearch, FaSync, FaTimes, FaUser } from "react-icons/fa";
import { rpcClient } from "../../core/rpcClient";
import { useTranslation } from "../../i18n";
import { DeckifyImage } from "../../shared/components/DeckifyImage";
import { DeckifyPillButton, InteractiveRow, formatMs } from "../../shared/components/InteractiveRow";
import { COMPACT_BTN_STYLE } from "../settings/settingsCards";

import { LocalTrackActionModal, emitToast, normalizeFolders } from "./LocalTrackList";

export { LocalMusicFoldersCard, LocalMusicFoldersCardProps } from "./LocalTrackList";

export interface LocalTrackRecord {
  path: string;
  title?: string | null;
  artist?: string | null;
  album?: string | null;
  album_artist?: string | null;
  track_number?: number | null;
  year?: number | null;
  duration_ms?: number | null;
  format?: string | null;
  cover_key?: string | null;
  artwork_url?: string | null;
  folder_path?: string | null;
}

export interface LocalFolderRecord {
  path: string;
  is_default?: boolean;
  exists?: boolean;
}

export interface LocalArtistGroup {
  name: string;
  track_count: number;
  album_count?: number;
  artwork_url?: string | null;
}

export interface LocalAlbumGroup {
  name: string;
  artist: string;
  year?: number | null;
  track_count: number;
  artwork_url?: string | null;
}

export type LocalFilterMode = "all" | "albums" | "artists" | "folders";

export interface LocalMusicTabProps {
  onOpenSettingsFolders?: () => void;
  showToast?: (msg: string) => void;
  activeLocalPath?: string | null;
  onFocusTrack?: (track: LocalTrackRecord | null) => void;
}

export const SURFACE_CARD_STYLE = {
  borderRadius: 10,
  padding: 14,
  background: "var(--deckify-surface, rgba(255,255,255,0.04))",
} as const;

export const DANGER_BTN_STYLE = {
  ...COMPACT_BTN_STYLE,
  borderRadius: 4,
  background: "rgba(229, 72, 77, 0.2)",
  color: "var(--deckify-danger, #E5484D)",
  border: "1px solid rgba(229, 72, 77, 0.5)",
} as const;

export function getTrackDisplayTitle(track: LocalTrackRecord): string {
  const title = (track.title || "").trim();
  if (title) return title;
  const parts = track.path.replace(/\\/g, "/").split("/");
  const file = parts[parts.length - 1] || track.path;
  return file.replace(/\.[^.]+$/, "") || file;
}

export function getParentFolder(path: string): string {
  const norm = path.replace(/\\/g, "/");
  const idx = norm.lastIndexOf("/");
  if (idx <= 0) return norm;
  return norm.slice(0, idx);
}

export function getFolderDisplayName(path: string): string {
  const norm = path.replace(/\\/g, "/").replace(/\/+$/, "");
  const parts = norm.split("/");
  return parts[parts.length - 1] || norm;
}

function getTrackFormatLabel(track: LocalTrackRecord): string {
  const fmt = (track.format || "").trim().toUpperCase();
  if (fmt) return fmt;
  const match = /\.([a-z0-9]+)$/i.exec(track.path);
  return match ? match[1].toUpperCase() : "AUDIO";
}

export function isSafeLocalCoverValue(raw: string): boolean {
  if (!raw || raw.length > 512) return false;
  if (raw.includes("..") || raw.includes("\\") || raw.includes("?") || raw.includes("#")) return false;
  if (raw.startsWith("/")) return false;
  for (let i = 0; i < raw.length; i++) {
    const code = raw.charCodeAt(i);
    if (code < 0x20 || code === 0x7f) return false;
  }
  return true;
}

export function getCoverSrc(track: LocalTrackRecord): string | null {
  if (track.cover_key) {
    const key = track.cover_key.trim();
    if (!isSafeLocalCoverValue(key)) return null;
    return `local-cover://${key}`;
  }
  if (track.artwork_url && track.artwork_url.startsWith("local-cover://")) {
    const rest = track.artwork_url.slice("local-cover://".length);
    if (!isSafeLocalCoverValue(rest)) return null;
    return track.artwork_url;
  }
  return null;
}

const VirtualizedLocalTrackList: FC<{
  tracks: LocalTrackRecord[];
  renderRow: (track: LocalTrackRecord, queueContext: LocalTrackRecord[]) => React.ReactNode;
}> = ({ tracks, renderRow }) => {
  const parentRef = useRef<HTMLDivElement | null>(null);
  const virtualizer = useVirtualizer({
    count: tracks.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => 58,
    overscan: 8,
  });
  const virtualItems = virtualizer.getVirtualItems();
  if (tracks.length <= 40 || virtualItems.length === 0) {
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
        {tracks.map((track) => renderRow(track, tracks))}
      </div>
    );
  }
  return (
    <div
      ref={parentRef}
      data-testid="local-tracks-virtual-list"
      style={{ maxHeight: "62vh", overflowY: "auto", position: "relative" }}
    >
      <div style={{ height: virtualizer.getTotalSize(), position: "relative", width: "100%" }}>
        {virtualItems.map((item) => {
          const track = tracks[item.index];
          if (!track) return null;
          return (
            <div
              /* v8 ignore start -- defensive key fallback when track path is empty */
              key={track.path || item.key}
              /* v8 ignore stop -- end defensive key fallback when track path is empty */
              style={{
                position: "absolute",
                top: 0,
                left: 0,
                width: "100%",
                transform: `translateY(${item.start}px)`,
                paddingBottom: 6,
                boxSizing: "border-box",
              }}
            >
              {renderRow(track, tracks)}
            </div>
          );
        })}
      </div>
    </div>
  );
};

const LocalTrackInfoText: FC<{
  title: string;
  subtitle: string;
  isActive: boolean;
}> = ({ title, subtitle, isActive }) => (
  <div style={{ flex: 1, minWidth: 0 }}>
    <div
      style={{
        fontSize: 14, fontWeight: 600,
        color: isActive ? "var(--deckify-accent, #1DB954)" : "var(--deckify-text, #FFFFFF)",
        whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis",
      }}
    >
      {title}
    </div>
    <div
      style={{
        fontSize: 12, fontWeight: 400,
        color: "var(--deckify-text-muted, #B8BCBF)",
        whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis",
      }}
    >
      {subtitle}
    </div>
  </div>
);

const LocalTrackBadges: FC<{ formatLabel: string; durationMs: number }> = ({ formatLabel, durationMs }) => {
  const { t } = useTranslation();
  return (
    <>
      <span
        style={{
          fontSize: 12, fontWeight: 600, padding: "2px 6px", borderRadius: 4,
          border: "1px solid rgba(255,255,255,0.16)", color: "var(--deckify-text-muted, #B8BCBF)", flexShrink: 0,
        }}
      >
        {t("localMusic.formatBadge", { format: formatLabel })}
      </span>
      <span
        style={{
          fontSize: 12, fontWeight: 400, color: "var(--deckify-text-muted, #B8BCBF)",
          fontVariantNumeric: "tabular-nums", minWidth: 36, textAlign: "right", flexShrink: 0,
        }}
      >
        {formatMs(durationMs)}
      </span>
    </>
  );
};

interface LocalDrillGroup {
  kind: "album" | "artist" | "folder";
  key: string;
  label: string;
  artist?: string;
}

const LocalHeaderControls: FC<{
  filterMode: LocalFilterMode;
  query: string;
  isScanning: boolean;
  onRefresh: () => void;
  onFilterChange: (next: LocalFilterMode) => void;
  onQueryChange: (next: string) => void;
}> = ({ filterMode, query, isScanning, onRefresh, onFilterChange, onQueryChange }) => {
  const { t } = useTranslation();
  const filterOptions: Array<{ id: LocalFilterMode; label: string; testId: string }> = [
    { id: "all", label: t("localMusic.filter.all"), testId: "local-filter-all" },
    { id: "albums", label: t("localMusic.filter.albums"), testId: "local-filter-albums" },
    { id: "artists", label: t("localMusic.filter.artists"), testId: "local-filter-artists" },
    { id: "folders", label: t("localMusic.filter.folders"), testId: "local-filter-folders" },
  ];
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8, marginBottom: 8 }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
        <h2 style={{ margin: 0, fontSize: 20, fontWeight: 600, lineHeight: 1.2, color: "var(--deckify-text, #FFFFFF)" }}>
          {t("localMusic.tabTitle")}
        </h2>
        <DeckifyPillButton data-testid="local-scan-btn" disabled={isScanning} onClick={onRefresh} style={{ ...COMPACT_BTN_STYLE, gap: 6, minHeight: 36 }}>
          <FaSync size={12} />
          <span>{isScanning ? t("localMusic.scanning") : t("localMusic.scanRefresh")}</span>
        </DeckifyPillButton>
      </div>
      <Focusable flow-children="horizontal" style={{ display: "flex", gap: 8, overflowX: "auto", paddingBottom: 2 }}>
        {filterOptions.map((opt) => {
          const active = filterMode === opt.id;
          return (
            <DeckifyPillButton
              key={opt.id} data-testid={opt.testId} onClick={() => onFilterChange(opt.id)}
              style={{
                ...COMPACT_BTN_STYLE, padding: "6px 12px", borderRadius: 16, fontSize: 12, fontWeight: 600,
                border: active ? "1px solid var(--deckify-accent, #1DB954)" : "1px solid rgba(255,255,255,0.12)",
                background: active ? "rgba(var(--deckify-accent-rgb, 29, 185, 84), 0.2)" : "var(--deckify-surface, rgba(255,255,255,0.04))",
                color: active ? "var(--deckify-accent, #1DB954)" : "var(--deckify-text, #FFFFFF)",
              }}
            >
              {opt.label}
            </DeckifyPillButton>
          );
        })}
      </Focusable>
      <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "6px 12px", borderRadius: 8, background: "var(--deckify-surface, rgba(255,255,255,0.04))", border: "1px solid rgba(255,255,255,0.1)" }}>
        <FaSearch size={12} color="var(--deckify-text-muted, #B8BCBF)" style={{ flexShrink: 0 }} />
        <input
          type="text" data-testid="local-search-input" value={query} onChange={(e) => onQueryChange(e.target.value)}
          placeholder={t("localMusic.searchPlaceholder")}
          style={{ flex: 1, minWidth: 0, border: "none", outline: "none", background: "transparent", color: "var(--deckify-text, #FFFFFF)", fontSize: 14 }}
        />
        {query.length > 0 ? (
          <DeckifyPillButton data-testid="local-search-clear-btn" aria-label="Clear search" onClick={() => onQueryChange("")} style={{ ...COMPACT_BTN_STYLE, padding: 4 }}>
            <FaTimes size={12} />
          </DeckifyPillButton>
        ) : null}
      </div>
    </div>
  );
};

const LocalEmptyState: FC<{
  folders: LocalFolderRecord[];
  isScanning: boolean;
  onScan: () => void;
  onOpenSettingsFolders?: () => void;
}> = ({ folders, isScanning, onScan, onOpenSettingsFolders }) => {
  const { t } = useTranslation();
  return (
    <div data-testid="local-empty-state" style={{ ...SURFACE_CARD_STYLE, padding: 24, marginTop: 8, display: "flex", flexDirection: "column", alignItems: "center", gap: 12, textAlign: "center" }}>
      <FaFolder size={32} color="var(--deckify-text-muted, #B8BCBF)" />
      <h3 style={{ margin: 0, fontSize: 16, fontWeight: 600, color: "var(--deckify-text, #FFFFFF)" }}>{t("localMusic.emptyHeading")}</h3>
      <p style={{ margin: 0, fontSize: 14, color: "var(--deckify-text-muted, #B8BCBF)", maxWidth: 460, lineHeight: 1.5 }}>{t("localMusic.emptyBody")}</p>
      {folders.length > 0 ? (
        <div data-testid="local-empty-folders-list" style={{ display: "flex", flexDirection: "column", gap: 4, width: "100%", maxWidth: 460, textAlign: "left" }}>
          <span style={{ fontSize: 12, fontWeight: 600, color: "var(--deckify-text-muted, #B8BCBF)" }}>{t("localMusic.scannedFolders")}</span>
          {folders.map((folder) => (
            <div key={folder.path} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, padding: "4px 8px", borderRadius: 6, background: "rgba(255,255,255,0.05)", fontSize: 12 }}>
              <code style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", color: "var(--deckify-text-muted, #B8BCBF)" }}>{folder.path}</code>
              {folder.exists === false ? (
                <span style={{ color: "var(--deckify-danger, #E5484D)", fontWeight: 600, flexShrink: 0 }}>{t("localMusic.folderMissingBadge")}</span>
              ) : folder.is_default ? (
                <span style={{ color: "var(--deckify-text-muted, #B8BCBF)", fontWeight: 600, flexShrink: 0 }}>{t("localMusic.folderDefaultBadge")}</span>
              ) : null}
            </div>
          ))}
        </div>
      ) : null}
      <Focusable flow-children="horizontal" style={{ display: "flex", gap: 8, marginTop: 4 }}>
        <DeckifyPillButton data-testid="local-empty-scan-btn" disabled={isScanning} onClick={onScan} style={{ ...COMPACT_BTN_STYLE, minHeight: 44, padding: "0 16px", gap: 6, border: "1px solid var(--deckify-accent, #1DB954)", color: "var(--deckify-accent, #1DB954)" }}>
          <FaSync size={12} />
          {/* v8 ignore start -- scanning label state */}
          <span>{isScanning ? t("localMusic.scanning") : t("localMusic.scanRefresh")}</span>
          {/* v8 ignore stop -- end scanning label state */}
        </DeckifyPillButton>
        <DeckifyPillButton data-testid="local-empty-settings-btn" onClick={() => onOpenSettingsFolders?.()} style={{ ...COMPACT_BTN_STYLE, minHeight: 44, padding: "0 16px", gap: 6 }}>
          <FaCog size={12} />
          <span>{t("localMusic.configureFolders")}</span>
        </DeckifyPillButton>
      </Focusable>
    </div>
  );
};

const LocalTrackRowItem: FC<{
  track: LocalTrackRecord;
  isActive: boolean;
  onFocus?: (track: LocalTrackRecord | null) => void;
  onPlay: () => void;
  onLikeDisabled: () => void;
  onOpenActions: () => void;
}> = ({ track, isActive, onFocus, onPlay, onLikeDisabled, onOpenActions }) => {
  const { t } = useTranslation();
  const title = getTrackDisplayTitle(track);
  const subtitle = [track.artist || getFolderDisplayName(getParentFolder(track.path)), track.album || ""].filter(Boolean).join(" · ");
  const formatLabel = getTrackFormatLabel(track);
  return (
    <Focusable
      flow-children="horizontal"
      style={{
        display: "flex", alignItems: "center", gap: 6, padding: "4px 8px", borderRadius: 8,
        background: isActive ? "rgba(var(--deckify-accent-rgb, 29, 185, 84), 0.14)" : "var(--deckify-surface, rgba(255,255,255,0.04))",
      }}
    >
      <InteractiveRow
        data-testid="local-track-row" data-deckify-list-item="true" data-deckify-label={title}
        onFocus={() => onFocus?.(track)} onBlur={() => onFocus?.(null)} onClick={onPlay}
        style={{ flex: 1, minWidth: 0, display: "flex", alignItems: "center", gap: 12, padding: "4px 4px", borderRadius: 6, background: "transparent" }}
      >
        <DeckifyImage src={getCoverSrc(track)} width={36} height={36} style={{ borderRadius: 6, flexShrink: 0 }} fallback={<FaMusic size={14} color="var(--deckify-text-muted, #B8BCBF)" />} />
        <LocalTrackInfoText title={title} subtitle={subtitle} isActive={isActive} />
        <LocalTrackBadges formatLabel={formatLabel} durationMs={track.duration_ms ?? 0} />
      </InteractiveRow>
      <DeckifyPillButton data-testid="local-track-like-btn" aria-label={t("localMusic.likeUnavailableToast")} onClick={(e) => { e?.stopPropagation?.(); onLikeDisabled(); }} style={{ ...COMPACT_BTN_STYLE, padding: "4px 6px", opacity: 0.55 }}>
        <span style={{ fontSize: 12, fontWeight: 600 }}>X</span>
      </DeckifyPillButton>
      <DeckifyPillButton data-testid="local-track-options-btn" aria-label="Options" onClick={(e) => { e?.stopPropagation?.(); onOpenActions(); }} style={{ ...COMPACT_BTN_STYLE, padding: "4px 6px" }}>
        <FaEllipsisV size={12} />
      </DeckifyPillButton>
    </Focusable>
  );
};

const LocalGroupList: FC<{
  filterMode: LocalFilterMode;
  albums: LocalAlbumGroup[];
  artists: LocalArtistGroup[];
  folderGroups: Array<{ path: string; name: string; count: number; cover: string | null }>;
  formatTrackCount: (count: number) => string;
  onSelect: (group: LocalDrillGroup) => void;
}> = ({ filterMode, albums, artists, folderGroups, formatTrackCount, onSelect }) => {
  const rowStyle = { display: "flex", alignItems: "center", gap: 12, padding: "8px 12px", borderRadius: 8, background: "var(--deckify-surface, rgba(255,255,255,0.04))" };
  if (filterMode === "albums") {
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
        {albums.map((album) => (
          <InteractiveRow key={`${album.name}-${album.artist}`} data-testid="local-album-row" data-deckify-list-item="true" data-deckify-label={album.name} onClick={() => onSelect({ kind: "album", key: album.name, label: album.name, artist: album.artist })} style={rowStyle}>
            <DeckifyImage src={album.artwork_url || null} width={36} height={36} style={{ borderRadius: 6, flexShrink: 0 }} fallback={<FaCompactDisc size={16} color="var(--deckify-text-muted, #B8BCBF)" />} />
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 14, fontWeight: 600, color: "var(--deckify-text, #FFFFFF)" }}>{album.name}</div>
              <div style={{ fontSize: 12, color: "var(--deckify-text-muted, #B8BCBF)" }}>{`${album.artist} · ${formatTrackCount(album.track_count)}`}</div>
            </div>
            <FaChevronRight size={12} color="var(--deckify-text-muted, #B8BCBF)" />
          </InteractiveRow>
        ))}
      </div>
    );
  }
  if (filterMode === "artists") {
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
        {artists.map((artist) => (
          <InteractiveRow key={artist.name} data-testid="local-artist-row" data-deckify-list-item="true" data-deckify-label={artist.name} onClick={() => onSelect({ kind: "artist", key: artist.name, label: artist.name })} style={rowStyle}>
            <DeckifyImage src={artist.artwork_url || null} width={36} height={36} style={{ borderRadius: 18, flexShrink: 0 }} fallback={<FaUser size={14} color="var(--deckify-text-muted, #B8BCBF)" />} />
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 14, fontWeight: 600, color: "var(--deckify-text, #FFFFFF)" }}>{artist.name}</div>
              <div style={{ fontSize: 12, color: "var(--deckify-text-muted, #B8BCBF)" }}>{formatTrackCount(artist.track_count)}</div>
            </div>
            <FaChevronRight size={12} color="var(--deckify-text-muted, #B8BCBF)" />
          </InteractiveRow>
        ))}
      </div>
    );
  }
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      {folderGroups.map((folder) => (
        <InteractiveRow key={folder.path} data-testid="local-folder-row" data-deckify-list-item="true" data-deckify-label={folder.name} onClick={() => onSelect({ kind: "folder", key: folder.path, label: folder.name })} style={rowStyle}>
          <DeckifyImage src={folder.cover} width={36} height={36} style={{ borderRadius: 6, flexShrink: 0 }} fallback={<FaFolder size={14} color="var(--deckify-text-muted, #B8BCBF)" />} />
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 14, fontWeight: 600, color: "var(--deckify-text, #FFFFFF)" }}>{folder.name}</div>
            <div style={{ fontSize: 12, color: "var(--deckify-text-muted, #B8BCBF)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{`${formatTrackCount(folder.count)} · ${folder.path}`}</div>
          </div>
          <FaChevronRight size={12} color="var(--deckify-text-muted, #B8BCBF)" />
        </InteractiveRow>
      ))}
    </div>
  );
};

function computeFolderGroups(tracks: LocalTrackRecord[]) {
  const map = new Map<string, { path: string; name: string; count: number; cover: string | null }>();
  for (const track of tracks) {
    const folderPath = track.folder_path || getParentFolder(track.path);
    const existing = map.get(folderPath);
    if (existing) {
      existing.count += 1;
      if (!existing.cover) existing.cover = getCoverSrc(track);
    } else {
      map.set(folderPath, { path: folderPath, name: getFolderDisplayName(folderPath), count: 1, cover: getCoverSrc(track) });
    }
  }
  return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name));
}

function filterTracksByDrill(tracks: LocalTrackRecord[], drillGroup: LocalDrillGroup | null): LocalTrackRecord[] {
  if (!drillGroup) return tracks;
  if (drillGroup.kind === "album") {
    return tracks.filter((tr) => (tr.album || "Unknown Album") === drillGroup.key && (!drillGroup.artist || (tr.artist || "Unknown Artist") === drillGroup.artist));
  }
  if (drillGroup.kind === "artist") {
    return tracks.filter((tr) => (tr.artist || "Unknown Artist") === drillGroup.key);
  }
  return tracks.filter((tr) => (tr.folder_path || getParentFolder(tr.path)) === drillGroup.key);
}

function useLocalLibraryLoader(showToast?: (msg: string) => void) {
  const { t } = useTranslation();
  const [query, setQuery] = useState("");
  const [tracks, setTracks] = useState<LocalTrackRecord[]>([]);
  const [artists, setArtists] = useState<LocalArtistGroup[]>([]);
  const [albums, setAlbums] = useState<LocalAlbumGroup[]>([]);
  const [folders, setFolders] = useState<LocalFolderRecord[]>([]);
  const [isScanning, setIsScanning] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);
  const loadSeqRef = useRef(0);
  const queryRef = useRef("");
  const skipInitialQueryRef = useRef(true);

  useEffect(() => { queryRef.current = query; }, [query]);

  const loadLibrary = useCallback(async (searchText: string) => {
    const seq = ++loadSeqRef.current;
    try {
      const res = await rpcClient.getLocalLibrary("all", searchText);
      if (seq !== loadSeqRef.current) return;
      if (res?.ok === false) { setScanError(String(res.error || "")); return; }
      setTracks(Array.isArray(res?.tracks) ? (res.tracks as LocalTrackRecord[]) : []);
      setArtists(Array.isArray(res?.artists) ? (res.artists as LocalArtistGroup[]) : []);
      setAlbums(Array.isArray(res?.albums) ? (res.albums as LocalAlbumGroup[]) : []);
      setFolders(normalizeFolders(res?.folders));
    } catch {
      /* v8 ignore start -- stale scan sequence ignored */
      if (seq === loadSeqRef.current) setScanError(t("localMusic.scanFailedError"));
      /* v8 ignore stop -- end stale scan sequence ignored */
    }
  }, [t]);

  const runScan = useCallback(async (force: boolean) => {
    setIsScanning(true);
    setScanError(null);
    try {
      const res = await rpcClient.scanLocalMusic(force);
      if (res?.ok === false) {
        const msg = t("localMusic.scanFailedError");
        setScanError(msg);
        emitToast(msg, showToast);
      }
    } catch {
      const msg = t("localMusic.scanFailedError");
      setScanError(msg);
      emitToast(msg, showToast);
    } finally {
      await loadLibrary(queryRef.current);
      setIsScanning(false);
    }
  }, [loadLibrary, showToast, t]);

  // Lazy scan on tab mount (D-08) — runScan loads the library in finally
  useEffect(() => {
    void runScan(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (skipInitialQueryRef.current) { skipInitialQueryRef.current = false; return; }
    void loadLibrary(query);
  }, [loadLibrary, query]);

  return { query, setQuery, tracks, artists, albums, folders, isScanning, scanError, loadLibrary, runScan };
}

const LocalDrillView: FC<{
  label: string;
  tracks: LocalTrackRecord[];
  onBack: () => void;
  renderRow: (track: LocalTrackRecord, list: LocalTrackRecord[]) => React.ReactNode;
}> = ({ label, tracks, onBack, renderRow }) => {
  const { t } = useTranslation();
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      <Focusable flow-children="horizontal" style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <DeckifyPillButton data-testid="local-drill-back-btn" onClick={onBack} style={{ ...COMPACT_BTN_STYLE, gap: 6 }}>
          <FaChevronLeft size={10} />
          <span>{t("onboarding.back")}</span>
        </DeckifyPillButton>
        <span style={{ fontSize: 16, fontWeight: 600, color: "var(--deckify-text, #FFFFFF)" }}>{label}</span>
      </Focusable>
      <VirtualizedLocalTrackList tracks={tracks} renderRow={renderRow} />
    </div>
  );
};

const LocalMusicContent: FC<{
  lib: ReturnType<typeof useLocalLibraryLoader>;
  filterMode: LocalFilterMode;
  drillGroup: LocalDrillGroup | null;
  visibleTracks: LocalTrackRecord[];
  folderGroups: Array<{ path: string; name: string; count: number; cover: string | null }>;
  onOpenSettingsFolders?: () => void;
  onSelectGroup: (group: LocalDrillGroup | null) => void;
  renderRow: (track: LocalTrackRecord, list: LocalTrackRecord[]) => React.ReactNode;
}> = ({ lib, filterMode, drillGroup, visibleTracks, folderGroups, onOpenSettingsFolders, onSelectGroup, renderRow }) => {
  const { t } = useTranslation();
  if (!lib.isScanning && lib.tracks.length === 0) {
    if (!lib.query.trim()) {
      return <LocalEmptyState folders={lib.folders} isScanning={lib.isScanning} onScan={() => void lib.runScan(true)} onOpenSettingsFolders={onOpenSettingsFolders} />;
    }
    return (
      <div data-testid="local-search-empty" style={{ ...SURFACE_CARD_STYLE, padding: 24, display: "flex", flexDirection: "column", alignItems: "center", gap: 12, textAlign: "center" }}>
        <p style={{ margin: 0, fontSize: 14, color: "var(--deckify-text-muted, #B8BCBF)" }}>{t("localMusic.searchEmpty", { query: lib.query })}</p>
        <DeckifyPillButton onClick={() => lib.setQuery("")} style={COMPACT_BTN_STYLE}>{t("settingsCategories.searchClear")}</DeckifyPillButton>
      </div>
    );
  }
  if (drillGroup) {
    return <LocalDrillView label={drillGroup.label} tracks={visibleTracks} onBack={() => onSelectGroup(null)} renderRow={renderRow} />;
  }
  if (filterMode === "all") {
    return <VirtualizedLocalTrackList tracks={lib.tracks} renderRow={renderRow} />;
  }
  const formatTrackCount = (count: number) => count === 1 ? t("localMusic.trackCount_one", { count }) : t("localMusic.trackCount_other", { count });
  return <LocalGroupList filterMode={filterMode} albums={lib.albums} artists={lib.artists} folderGroups={folderGroups} formatTrackCount={formatTrackCount} onSelect={onSelectGroup} />;
};

export const LocalMusicTab: FC<LocalMusicTabProps> = ({
  onOpenSettingsFolders,
  showToast,
  activeLocalPath,
  onFocusTrack,
}) => {
  const { t } = useTranslation();
  const lib = useLocalLibraryLoader(showToast);
  const [filterMode, setFilterMode] = useState<LocalFilterMode>("all");
  const [drillGroup, setDrillGroup] = useState<LocalDrillGroup | null>(null);
  const [actionTrack, setActionTrack] = useState<LocalTrackRecord | null>(null);
  const [revealPathOpen, setRevealPathOpen] = useState(false);

  const handlePlayTrack = useCallback(async (track: LocalTrackRecord, list: LocalTrackRecord[]) => {
    try {
      const res = await rpcClient.playLocalTrack(track.path, list.map((item) => item.path));
      if (res?.ok === false) {
        const errText = String(res.error || "");
        const msg = /decoder|mpv|ffplay|gstreamer/i.test(errText)
          ? t("localMusic.decoderMissingError", { format: getTrackFormatLabel(track) })
          : errText || t("localMusic.scanFailedError");
        emitToast(msg, showToast);
      }
    } catch { emitToast(t("localMusic.scanFailedError"), showToast); }
  }, [showToast, t]);

  const runTrackAction = useCallback(async (action: () => Promise<unknown>) => {
    try { await action(); } catch { emitToast(t("localMusic.scanFailedError"), showToast); }
    finally { setActionTrack(null); setRevealPathOpen(false); }
  }, [showToast, t]);

  const folderGroups = useMemo(() => computeFolderGroups(lib.tracks), [lib.tracks]);
  const visibleTracks = useMemo(() => filterTracksByDrill(lib.tracks, drillGroup), [drillGroup, lib.tracks]);

  const handleKeyDown = useCallback((e: React.KeyboardEvent<HTMLDivElement>) => {
    if ((e.key !== "Escape" && e.key !== "Backspace") || (e.target as HTMLElement | null)?.tagName === "INPUT") return;
    if (drillGroup && !actionTrack) { e.preventDefault(); e.stopPropagation(); setDrillGroup(null); }
  }, [actionTrack, drillGroup]);

  const renderTrackRow = (track: LocalTrackRecord, list: LocalTrackRecord[]) => (
    <LocalTrackRowItem
      key={track.path} track={track} isActive={Boolean(activeLocalPath && activeLocalPath === track.path)}
      onFocus={onFocusTrack} onPlay={() => void handlePlayTrack(track, list)}
      onLikeDisabled={() => emitToast(t("localMusic.likeUnavailableToast"), showToast)}
      onOpenActions={() => { setRevealPathOpen(false); setActionTrack(track); }}
    />
  );

  const canCancelDrill = Boolean(drillGroup && !actionTrack);
  return (
    <Focusable
      flow-children="column" onKeyDown={handleKeyDown}
      onCancelButton={canCancelDrill ? () => setDrillGroup(null) : undefined}
      {...(canCancelDrill ? ({ vgp_oncancel: () => setDrillGroup(null) } as Record<string, unknown>) : {})}
      style={{ display: "flex", flexDirection: "column", gap: 8, padding: 16, paddingBottom: 64, minHeight: "100%", background: "var(--deckify-bg, #0E141B)" }}
    >
      <LocalHeaderControls
        filterMode={filterMode} query={lib.query} isScanning={lib.isScanning}
        onRefresh={() => void lib.runScan(true)}
        onFilterChange={(next) => { setFilterMode(next); setDrillGroup(null); }}
        onQueryChange={lib.setQuery}
      />
      {lib.scanError ? (
        <div data-testid="local-scan-error" style={{ padding: 12, borderRadius: 8, background: "rgba(229, 72, 77, 0.14)", border: "1px solid rgba(229, 72, 77, 0.35)", color: "var(--deckify-danger, #E5484D)", fontSize: 14 }}>
          {lib.scanError}
        </div>
      ) : null}
      <LocalMusicContent
        lib={lib} filterMode={filterMode} drillGroup={drillGroup} visibleTracks={visibleTracks}
        folderGroups={folderGroups} onOpenSettingsFolders={onOpenSettingsFolders}
        onSelectGroup={setDrillGroup} renderRow={renderTrackRow}
      />
      {actionTrack ? (
        <LocalTrackActionModal
          track={actionTrack} showPathInfo={revealPathOpen}
          onClose={() => { setActionTrack(null); setRevealPathOpen(false); }}
          onPlayNext={() => void runTrackAction(() => rpcClient.queueLocalTrackNext(actionTrack.path))}
          onRevealPath={() => setRevealPathOpen(true)}
          onRefreshMetadata={() => void runTrackAction(async () => { await rpcClient.refreshLocalTrackMetadata(actionTrack.path); await lib.loadLibrary(lib.query); })}
        />
      ) : null}
    </Focusable>
  );
};
