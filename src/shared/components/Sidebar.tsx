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
      onClick={() => onSelect(id)}
      /* v8 ignore start -- unreachable: Decky gamepad-only Focusable activation callback */
      onActivate={() => onSelect(id)}
      /* v8 ignore stop -- end unreachable: Decky gamepad-only Focusable activation callback */
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      onGamepadFocus={() => setFocused(true)}
      onGamepadBlur={() => setFocused(false)}
      style={{
        display: "flex",
        alignItems: "center",
        gap: 12,
        padding: "8px 12px",
        borderRadius: 8,
        marginBottom: 2,
        background: active
          ? "var(--deckify-accent, #1DB954)"
          : focused
          ? "rgba(255,255,255,0.18)"
          : "transparent",
        color: active ? "#000" : "#fff",
        fontWeight: active ? 700 : 500,
        cursor: "pointer",
        fontSize: 13,
        ...focusHalo(focused),
      }}
    >
      <span style={{ fontSize: 14 }}>{icon}</span>
      <span style={{ fontSize: 13 }}>{label}</span>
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
      <Focusable flow-children="column" style={{ display: "flex", flexDirection: "column", gap: 1 }}>
        <div style={{ fontSize: 10, fontWeight: 700, opacity: 0.4, padding: "4px 8px", textTransform: "uppercase", letterSpacing: 0.8 }}>{t("tabs.sectionPlayback")}</div>
        <SidebarBtn id="now_playing" label={t("tabs.nowPlaying")} icon={<FaPlay size={12} />} active={mode === "now_playing"} onSelect={onSelectMode} />
        <SidebarBtn id="lyrics" label={t("tabs.lyrics")} icon={<FaMicrophone size={12} />} active={mode === "lyrics"} onSelect={onSelectMode} />

        <div style={{ fontSize: 10, fontWeight: 700, opacity: 0.4, padding: "8px 8px 4px", textTransform: "uppercase", letterSpacing: 0.8 }}>{t("tabs.sectionLibrary")}</div>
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

        <div style={{ fontSize: 10, fontWeight: 700, opacity: 0.4, padding: "8px 8px 4px", textTransform: "uppercase", letterSpacing: 0.8 }}>{t("tabs.sectionControl")}</div>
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
  onOpenActions?: (track: TrackItem) => void;
  onSelectMode: (m: ViewMode) => void;
}) {
  const { track, artwork, onFocusTrack, onOpenActions, onSelectMode } = params;
  if (!track?.name) return null;
  return (
    <InteractiveRow
      onFocus={() => onFocusTrack?.(track as TrackItem)}
      onBlur={() => onFocusTrack?.(null)}
      onClick={() => (onOpenActions ? onOpenActions(track as TrackItem) : onSelectMode("now_playing"))}
      style={{
        flexShrink: 0, padding: 8, borderRadius: 8, background: "rgba(255,255,255,0.05)",
        display: "flex", alignItems: "center", gap: 8,
      }}
    >
      {artwork ? (
        <DeckifyImage src={artwork} width={34} height={34} style={{ borderRadius: 4 }} />
      ) : (
        <FaMusic size={18} color="#888" />
      )}
      <div style={{ overflow: "hidden", flex: 1 }}>
        <div style={{ fontSize: 11, fontWeight: 700, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
          {track.name}
        </div>
        <div style={{ fontSize: 10, opacity: 0.6, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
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
  onOpenActions,
  featureStatuses,
}) => {
  const { t } = useTranslation();
  const track = status?.track_meta || status?.track;
  const artwork = track?.artwork_url || track?.image_url;

  return (
    <Focusable
      flow-children="column"
      style={{
        width: 220,
        background: "rgba(0,0,0,0.45)",
        borderRight: "1px solid rgba(255,255,255,0.08)",
        display: "flex",
        flexDirection: "column",
        padding: 16,
        gap: 8,
        overflow: "hidden",
        flexShrink: 0,
      }}
    >
      {/* Brand Header */}
      <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 8, flexShrink: 0 }}>
        <div style={{ width: 8, height: 8, borderRadius: "50%", background: "var(--deckify-accent, #1DB954)" }} />
        <span style={{ fontSize: 15, fontWeight: 800, letterSpacing: 0.5 }}>Deckify</span>
        <span style={{ fontSize: 9, opacity: 0.4, marginLeft: "auto", background: "rgba(255,255,255,0.1)", padding: "2px 5px", borderRadius: 4 }}>
          L1/R1
        </span>
      </div>

      {renderSidebarNavMenu({ mode, onSelectMode, featureStatuses, t })}
      {renderSidebarNowPlaying({ track, artwork, onFocusTrack, onOpenActions, onSelectMode })}

      {/* Pinned Back to Steam (B) Footer */}
      <InteractiveRow
        onClick={() => closeModal?.()}
        style={{
          flexShrink: 0,
          borderTop: "1px solid rgba(255,255,255,0.08)",
          marginTop: 4,
          minHeight: 44,
          justifyContent: "center",
          background: "rgba(255,255,255,0.08)",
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
