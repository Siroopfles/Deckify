import { FC, ReactNode, useState } from "react";
import { Focusable } from "@decky/ui";
import {
  FaPlay,
  FaMicrophone,
  FaFolder,
  FaHeart,
  FaCompactDisc,
  FaUser,
  FaHistory,
  FaPodcast,
  FaSearch,
  FaListUl,
  FaTv,
  FaCog,
  FaMusic,
  FaGamepad,
  FaCompass,
  FaChartBar,
} from "react-icons/fa";
import { FeatureStatus, ViewMode, StatusResponse, TrackItem, isFeatureActive } from "../../contracts/types";
import { DeckifyImage } from "./DeckifyImage";
import { InteractiveRow, focusHalo } from "./InteractiveRow";
import { useTranslation } from "../../i18n";

export function SidebarBtn({
  id,
  label,
  icon,
  active,
  onSelect,
}: {
  id: ViewMode;
  label: string;
  icon: ReactNode;
  active: boolean;
  onSelect: (id: ViewMode) => void;
}) {
  const [focused, setFocused] = useState(false);
  return (
    <Focusable
      noFocusRing
      data-active={active ? "true" : "false"}
      className={`deckify-sidebar-item${active ? " deckify-sidebar-item-active" : ""}${focused ? " deckify-focus-ring" : ""}`}
      onClick={() => onSelect(id)}
      /* v8 ignore start -- unreachable: Decky gamepad-only Focusable activation callback */
      onActivate={() => onSelect(id)}
      /* v8 ignore stop -- end unreachable: Decky gamepad-only Focusable activation callback */
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      onGamepadFocus={() => setFocused(true)}
      onGamepadBlur={() => setFocused(false)}
      style={{
        marginBottom: 2,
        borderLeft: active ? "3px solid var(--deckify-accent, #1DB954)" : "3px solid transparent",
        background: active
          ? "rgba(var(--deckify-accent-rgb, 29, 185, 84), 0.18)"
          : focused
          ? "var(--deckify-surface-hover, rgba(255,255,255,0.12))"
          : "transparent",
        color: active ? "var(--deckify-text, #FFFFFF)" : "var(--deckify-text-muted, #B8BCBF)",
        fontWeight: active ? 700 : 500,
        cursor: "pointer",
        fontSize: 13,
        ...focusHalo(focused),
      }}
    >
      <span style={{ fontSize: 14, color: active ? "var(--deckify-accent-text, #1DB954)" : undefined }}>{icon}</span>
      <span className="deckify-truncate" style={{ fontSize: 13 }}>{label}</span>
    </Focusable>
  );
}

export interface SidebarProps {
  mode: ViewMode;
  onSelectMode: (mode: ViewMode) => void;
  status: StatusResponse | null;
  closeModal?: () => void;
  onFocusTrack?: (track: TrackItem | null) => void;
  onOpenActions?: (track: TrackItem) => void;
  featureStatuses?: FeatureStatus[];
}

function renderSidebarNavMenu(params: {
  mode: ViewMode;
  onSelectMode: (m: ViewMode) => void;
  featureStatuses?: FeatureStatus[];
  t: ReturnType<typeof useTranslation>["t"];
}) {
  const { mode, onSelectMode, featureStatuses, t } = params;
  return (
    <div style={{ flex: 1, minHeight: 0, overflowY: "auto" }}>
      <Focusable flow-children="column" className="deckify-flex-col" style={{ gap: 1 }}>
        <div className="deckify-section-label" style={{ padding: "4px 8px" }}>{t("tabs.sectionPlayback")}</div>
        <SidebarBtn id="now_playing" label={t("tabs.nowPlaying")} icon={<FaPlay size={12} />} active={mode === "now_playing"} onSelect={onSelectMode} />
        <SidebarBtn id="lyrics" label={t("tabs.lyrics")} icon={<FaMicrophone size={12} />} active={mode === "lyrics"} onSelect={onSelectMode} />

        <div className="deckify-section-label" style={{ padding: "8px 8px 4px" }}>{t("tabs.sectionLibrary")}</div>
        <SidebarBtn id="discovery" label={t("tabs.discovery")} icon={<FaCompass size={12} />} active={mode === "discovery"} onSelect={onSelectMode} />
        <SidebarBtn id="playlists" label={t("tabs.playlists")} icon={<FaFolder size={12} />} active={mode === "playlists"} onSelect={onSelectMode} />
        <SidebarBtn id="liked" label={t("tabs.likedSongs")} icon={<FaHeart size={12} />} active={mode === "liked"} onSelect={onSelectMode} />
        <SidebarBtn id="albums" label={t("tabs.albums")} icon={<FaCompactDisc size={12} />} active={mode === "albums"} onSelect={onSelectMode} />
        <SidebarBtn id="artists" label={t("tabs.artists")} icon={<FaUser size={12} />} active={mode === "artists"} onSelect={onSelectMode} />
        <SidebarBtn id="recent" label={t("tabs.recent")} icon={<FaHistory size={12} />} active={mode === "recent"} onSelect={onSelectMode} />
        <SidebarBtn id="episodes" label={t("tabs.podcasts")} icon={<FaPodcast size={12} />} active={mode === "episodes"} onSelect={onSelectMode} />
        <SidebarBtn id="local" label={t("localMusic.tabTitle")} icon={<FaFolder size={12} />} active={mode === "local"} onSelect={onSelectMode} />
        {isFeatureActive(featureStatuses, "stats") && (
          <SidebarBtn id="stats" label={t("tabs.deckWrapped")} icon={<FaChartBar size={12} />} active={mode === "stats"} onSelect={onSelectMode} />
        )}

        <div className="deckify-section-label" style={{ padding: "8px 8px 4px" }}>{t("tabs.sectionControl")}</div>
        <SidebarBtn id="search" label={t("tabs.search")} icon={<FaSearch size={12} />} active={mode === "search"} onSelect={onSelectMode} />
        <SidebarBtn id="queue" label={t("tabs.queue")} icon={<FaListUl size={12} />} active={mode === "queue"} onSelect={onSelectMode} />
        <SidebarBtn id="devices" label={t("tabs.devices")} icon={<FaTv size={12} />} active={mode === "devices"} onSelect={onSelectMode} />
        {isFeatureActive(featureStatuses, "soundtrack") && (
          <SidebarBtn id="soundtracks" label={t("tabs.soundtracks")} icon={<FaGamepad size={12} />} active={mode === "soundtracks"} onSelect={onSelectMode} />
        )}
        <SidebarBtn id="engine" label={t("tabs.settings")} icon={<FaCog size={12} />} active={mode === "engine"} onSelect={onSelectMode} />
      </Focusable>
    </div>
  );
}

function renderSidebarNowPlaying(params: {
  track?: NonNullable<SidebarProps["status"]>["track"];
  artwork?: string | null;
  onFocusTrack?: (track: TrackItem | null) => void;
  onSelectMode: (m: ViewMode) => void;
}) {
  const { track, artwork, onFocusTrack, onSelectMode } = params;
  if (!track?.name) return null;
  return (
    <InteractiveRow
      data-testid="sidebar-mini-player"
      aria-label={`Open Now Playing: ${track.name}`}
      className="deckify-card deckify-flex-row"
      onFocus={() => onFocusTrack?.(track as TrackItem)}
      onBlur={() => onFocusTrack?.(null)}
      onClick={() => onSelectMode("now_playing")}
      style={{
        flexShrink: 0,
        padding: 8,
        gap: 8,
      }}
    >
      {artwork ? (
        <DeckifyImage
          src={artwork}
          width={36}
          height={36}
          style={{ borderRadius: 6, border: "1px solid var(--deckify-border, rgba(255,255,255,0.10))" }}
        />
      ) : (
        <FaMusic size={18} color="var(--deckify-text-muted, #B8BCBF)" />
      )}
      <div style={{ overflow: "hidden", flex: 1 }}>
        <div className="deckify-truncate" style={{ fontSize: 12, fontWeight: 700 }}>
          {track.name}
        </div>
        <div className="deckify-truncate deckify-muted" style={{ fontSize: 11 }}>
          {track.artist}
        </div>
      </div>
    </InteractiveRow>
  );
}

export const Sidebar: FC<SidebarProps> = ({
  mode,
  onSelectMode,
  status,
  closeModal,
  onFocusTrack,
  onOpenActions: _onOpenActions,
  featureStatuses,
}) => {
  const { t } = useTranslation();
  const track = status?.track_meta || status?.track;
  const artwork = track?.artwork_url || track?.image_url;

  return (
    <Focusable
      flow-children="column"
      className="deckify-sidebar"
      style={{
        width: 220,
        display: "flex",
        flexDirection: "column",
        padding: 16,
        gap: 8,
        overflow: "hidden",
        flexShrink: 0,
      }}
    >
      {/* Brand Header */}
      <div className="deckify-flex-row" style={{ gap: 8, marginBottom: 8, flexShrink: 0 }}>
        <div style={{ width: 8, height: 8, borderRadius: "50%", background: "var(--deckify-accent, #1DB954)" }} />
        <span style={{ fontSize: 15, fontWeight: 800, letterSpacing: 0.5 }}>Deckify</span>
        <span className="deckify-badge" style={{ marginLeft: "auto", fontSize: 9 }}>
          L1/R1
        </span>
      </div>

      {renderSidebarNavMenu({ mode, onSelectMode, featureStatuses, t })}
      {renderSidebarNowPlaying({ track, artwork, onFocusTrack, onSelectMode })}

      {/* Pinned Back to Steam (B) Footer */}
      <InteractiveRow
        className="deckify-btn deckify-btn-ghost"
        onClick={() => closeModal?.()}
        style={{
          flexShrink: 0,
          borderTop: "1px solid var(--deckify-border, rgba(255,255,255,0.10))",
          marginTop: 4,
          minHeight: 44,
          justifyContent: "center",
          fontSize: 12,
          fontWeight: 600,
          gap: 6,
        }}
      >
        <span>{t("tabs.backToSteam")}</span>
      </InteractiveRow>
    </Focusable>
  );
};
