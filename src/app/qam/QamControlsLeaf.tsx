import { useEffect, useState, useRef, FC, ReactNode } from "react";
import { PanelSectionRow, ToggleField, Field, DropdownItem, ButtonItem, SliderField, Focusable, DialogButton } from "@decky/ui";
import { addEventListener, removeEventListener, toaster } from "@decky/api";
import { FaMusic, FaPlay, FaPause, FaStepBackward, FaStepForward, FaRandom, FaRedo, FaHeart, FaRegHeart, FaPlus, FaChevronDown, FaChevronRight, FaMicrophone, FaMicrophoneSlash, FaStop } from "react-icons/fa";
import { getErrorMessage } from "./qamSnapshotHelpers";
import { DeckifyImage } from "../../shared/components/DeckifyImage";
import { createStepAccumulator, createTrailingCoalescer } from "../../core/coalesce";
import { formatPlaybackSpeed } from "../../shared/utils/playback";
import { useTranslation } from "../../i18n";
import { rpcClient } from "../../core/rpcClient";
import { backendControlPlayback, backendSetRepeat, backendSetShuffle, backendSetVolume, backendToggleLike, openExpandedView, runtimeState } from "../../core/pluginRuntime";
import { type AudioStreamInfo, type EngineSettings, type SpotifyDevice, type TrackMeta, type TvLayoutOverride } from "../../contracts/types";

import { QamOverlayControls, QamTvLayoutOverride } from "./QamQrLoginPanel";
import { type ButtonClickEvent, gamepadFocusProps } from "./QamPinnedQueueSection";
import { QamProgressLeaf, type QamState } from "./QuickAccessMenu";

interface QamTransportRowProps {
  isPlaying: boolean;
  shuffleState: boolean;
  repeatState: "off" | "context" | "track";
  isLiked: boolean;
  onToggleShuffle: () => void;
  onPrev: () => void;
  onPlayPause: () => void;
  onNext: () => void;
  onCycleRepeat: () => void;
  onToggleLike: () => void;
}

const QamTransportRow: FC<QamTransportRowProps> = ({
  isPlaying,
  shuffleState,
  repeatState,
  isLiked,
  onToggleShuffle,
  onPrev,
  onPlayPause,
  onNext,
  onCycleRepeat,
  onToggleLike,
}) => {
  const { t } = useTranslation();
  const [focusedKey, setFocusedKey] = useState<string | null>(null);
  const [voiceAvailable, setVoiceAvailable] = useState<boolean>(false);
  const [voiceEnabled, setVoiceEnabled] = useState<boolean>(false);
  const [voiceListening, setVoiceListening] = useState<boolean>(false);

  useEffect(() => {
    let cancelled = false;
    const statusPromise = rpcClient.getVoiceSearchStatus?.();
    if (statusPromise && typeof statusPromise.then === "function") {
      void statusPromise
        .then((res) => {
          if (cancelled || !res || typeof res !== "object") return;
          setVoiceAvailable(Boolean(res.available));
          setVoiceEnabled(Boolean(res.enabled));
          setVoiceListening(res.state === "listening");
        })
        .catch(() => {});
    }
    const unsubVoice = addEventListener<[{ state?: string; source?: string; action?: string; query?: string; reason?: string }]>("voice_search_state", (payload) => {
      if (cancelled || !payload || typeof payload !== "object") return;
      setVoiceListening(payload.state === "listening");
    });
    return () => {
      cancelled = true;
      removeEventListener("voice_search_state", unsubVoice);
    };
  }, []);

  const voiceUnavailable = !voiceAvailable || !voiceEnabled;
  const handleVoicePress = () => {
    if (voiceUnavailable) {
      try {
        toaster.toast({
          title: t("voiceSearch.title"),
          body: `${t("voiceSearch.unavailable")} — ${t("voiceSearch.unavailableHint")}`,
          duration: 3500,
        });
      } catch {
        // Ignore toast errors in headless/test environments.
      }
      return;
    }
    if (voiceListening) {
      void rpcClient.stopVoiceSearch?.()?.catch(() => {});
      return;
    }
    void rpcClient.startVoiceSearch?.("qam")?.catch(() => {
      try {
        toaster.toast({
          title: t("voiceSearch.title"),
          body: t("voiceSearch.unavailableHint"),
          duration: 3500,
        });
      } catch {
        // Ignore toast errors.
      }
    });
  };

  const blurAnd = (fn: () => void) => (e?: ButtonClickEvent) => {
    (e?.currentTarget as { blur?: () => void } | null)?.blur?.();
    fn();
  };
  return (
    <PanelSectionRow>
      <Focusable
        data-deckify-qam-transport="true"
        style={{
          display: "flex",
          justifyContent: "center",
          gap: 6,
          alignItems: "center",
          width: "100%",
          padding: "2px 0",
        }}
        flow-children="horizontal"
      >
        <DialogButton
          aria-label="Shuffle"
          onClick={blurAnd(onToggleShuffle)}
          {...gamepadFocusProps("shuffle", focusedKey, setFocusedKey, {
            minWidth: "auto",
            minHeight: 36,
            padding: "6px 10px",
            borderRadius: 8,
            background: shuffleState ? "rgba(var(--deckify-accent-rgb, 29, 185, 84), 0.16)" : "rgba(255, 255, 255, 0.05)",
            border: shuffleState ? "1px solid rgba(var(--deckify-accent-rgb, 29, 185, 84), 0.55)" : "1px solid rgba(255, 255, 255, 0.08)",
            color: shuffleState ? "var(--deckify-accent, #1DB954)" : undefined,
          })}
        >
          <FaRandom size={13} />
        </DialogButton>
        <DialogButton
          aria-label="Previous"
          onClick={blurAnd(onPrev)}
          {...gamepadFocusProps("prev", focusedKey, setFocusedKey, {
            minWidth: "auto",
            minHeight: 38,
            padding: "7px 12px",
            borderRadius: 8,
            background: "rgba(255, 255, 255, 0.07)",
            border: "1px solid rgba(255, 255, 255, 0.10)",
          })}
        >
          <FaStepBackward size={13} />
        </DialogButton>
        <DialogButton
          aria-label={isPlaying ? "Pause" : "Play"}
          onClick={blurAnd(onPlayPause)}
          {...gamepadFocusProps("play", focusedKey, setFocusedKey, {
            minWidth: "auto",
            minHeight: 40,
            padding: "8px 18px",
            borderRadius: 999,
            background: "rgba(var(--deckify-accent-rgb, 29, 185, 84), 0.22)",
            border: "1px solid var(--deckify-accent, #1DB954)",
            color: "var(--deckify-accent, #1DB954)",
          })}
        >
          {isPlaying ? <FaPause size={14} /> : <FaPlay size={14} />}
        </DialogButton>
        <DialogButton
          aria-label="Next"
          onClick={blurAnd(onNext)}
          {...gamepadFocusProps("next", focusedKey, setFocusedKey, {
            minWidth: "auto",
            minHeight: 38,
            padding: "7px 12px",
            borderRadius: 8,
            background: "rgba(255, 255, 255, 0.07)",
            border: "1px solid rgba(255, 255, 255, 0.10)",
          })}
        >
          <FaStepForward size={13} />
        </DialogButton>
        <DialogButton
          aria-label="Repeat"
          onClick={blurAnd(onCycleRepeat)}
          {...gamepadFocusProps("repeat", focusedKey, setFocusedKey, {
            minWidth: "auto",
            minHeight: 36,
            padding: "6px 10px",
            borderRadius: 8,
            background: repeatState !== "off" ? "rgba(var(--deckify-accent-rgb, 29, 185, 84), 0.16)" : "rgba(255, 255, 255, 0.05)",
            border: repeatState !== "off" ? "1px solid rgba(var(--deckify-accent-rgb, 29, 185, 84), 0.55)" : "1px solid rgba(255, 255, 255, 0.08)",
            color: repeatState !== "off" ? "var(--deckify-accent, #1DB954)" : undefined,
          })}
        >
          <FaRedo size={13} />
          {repeatState === "track" && <span style={{ fontSize: 9, fontWeight: 700, marginLeft: 2 }}>1</span>}
        </DialogButton>
        <DialogButton
          aria-label={isLiked ? "Unlike" : "Like"}
          onClick={blurAnd(onToggleLike)}
          {...gamepadFocusProps("like", focusedKey, setFocusedKey, {
            minWidth: "auto",
            minHeight: 36,
            padding: "6px 10px",
            borderRadius: 8,
            background: isLiked ? "rgba(var(--deckify-accent-rgb, 29, 185, 84), 0.16)" : "rgba(255, 255, 255, 0.05)",
            border: isLiked ? "1px solid rgba(var(--deckify-accent-rgb, 29, 185, 84), 0.55)" : "1px solid rgba(255, 255, 255, 0.08)",
            color: isLiked ? "var(--deckify-accent, #1DB954)" : undefined,
          })}
        >
          {isLiked ? <FaHeart size={13} /> : <FaRegHeart size={13} />}
        </DialogButton>
        <DialogButton
          data-testid="qam-voice-search-btn"
          aria-label={voiceUnavailable ? t("voiceSearch.unavailable") : voiceListening ? t("voiceSearch.tapToStop") : t("voiceSearch.title")}
          onClick={blurAnd(handleVoicePress)}
          {...gamepadFocusProps("voice", focusedKey, setFocusedKey, {
            minWidth: "auto",
            minHeight: 36,
            padding: "6px 10px",
            borderRadius: 8,
            opacity: voiceUnavailable ? 0.45 : 1,
            background: voiceListening ? "rgba(229, 72, 77, 0.22)" : "rgba(255, 255, 255, 0.05)",
            border: voiceListening ? "1px solid rgba(229, 72, 77, 0.65)" : "1px solid rgba(255, 255, 255, 0.08)",
            color: voiceListening ? "#ff7b7b" : "var(--deckify-accent, #1DB954)",
          })}
        >
          {voiceListening ? (
            <FaStop size={12} />
          ) : voiceUnavailable ? (
            <FaMicrophoneSlash size={13} />
          ) : (
            <FaMicrophone size={13} />
          )}
        </DialogButton>
      </Focusable>
    </PanelSectionRow>
  );
};

interface QamMiniPlayerProps {
  trackMeta: TrackMeta | null;
  isPlaying: boolean;
  serverPositionMs: number;
  durationMs: number;
  isPodcast: boolean;
  playbackSpeed: number;
  shuffleState: boolean;
  repeatState: "off" | "context" | "track";
  isLiked: boolean;
  onSeekCommit: (targetMs: number) => Promise<void>;
  onCycleSpeed: () => void;
  onToggleShuffle: () => void;
  onPrev: () => void;
  onPlayPause: () => void;
  onNext: () => void;
  onCycleRepeat: () => void;
  onToggleLike: () => void;
}

export const QamPodcastControls: FC<{
  playbackSpeed: number;
  onSeekDelta: (delta: number) => void;
  onCycleSpeed: () => void;
}> = ({ playbackSpeed, onSeekDelta, onCycleSpeed }) => {
  const [focusedKey, setFocusedKey] = useState<string | null>(null);
  return (
    <Focusable flow-children="horizontal" style={{ display: "flex", justifyContent: "center", gap: 10, marginTop: 4 }}>
      <DialogButton onClick={() => onSeekDelta(-15)} {...gamepadFocusProps("back15", focusedKey, setFocusedKey, { minWidth: "auto", padding: "4px 10px", fontSize: 11 })}>
        -15s
      </DialogButton>
      <DialogButton
        onClick={onCycleSpeed}
        {...gamepadFocusProps("speed", focusedKey, setFocusedKey, {
          width: "auto",
          minWidth: "auto",
          minHeight: 36,
          padding: "4px 8px",
          fontSize: 12,
          fontWeight: 700,
          ...(playbackSpeed !== 1.0 ? { color: "var(--deckify-accent, #1DB954)", border: "1px solid var(--deckify-accent, #1DB954)" } : {}),
        })}
      >
        {formatPlaybackSpeed(playbackSpeed)}
      </DialogButton>
      <DialogButton onClick={() => onSeekDelta(15)} {...gamepadFocusProps("fwd15", focusedKey, setFocusedKey, { minWidth: "auto", padding: "4px 10px", fontSize: 11 })}>
        +15s
      </DialogButton>
    </Focusable>
  );
};

/**
 * Leaf component that owns usePlaybackClock so 1 Hz ticks and scrubbing never
 * re-render the QuickAccessMenu root (APP-18, D-06).
 */

export const QamMiniPlayer: FC<QamMiniPlayerProps> = (props) => {
  const { trackMeta, isPlaying, serverPositionMs, durationMs, isPodcast, playbackSpeed } = props;
  if (!trackMeta?.name) return null;

  const artworkUrl = trackMeta.artwork_url || trackMeta.image_url;

  return (
    <>
      <PanelSectionRow>
        <Field
          label={trackMeta.name}
          description={`${trackMeta.artist || "Unknown"}${trackMeta.album ? ` — ${trackMeta.album}` : ""}`}
          icon={
            artworkUrl ? (
              <DeckifyImage
                src={artworkUrl}
                width={38}
                height={38}
                style={{
                  borderRadius: 6,
                  objectFit: "cover",
                  border: "1px solid rgba(255, 255, 255, 0.14)",
                }}
              />
            ) : (
              <FaMusic size={24} color="var(--deckify-accent, #1DB954)" />
            )
          }
        >
          <span style={{ fontSize: 11, color: isPlaying ? "var(--deckify-accent, #1DB954)" : "#888" }}>
            {isPlaying ? "Playing" : "Paused"}
          </span>
        </Field>
      </PanelSectionRow>
      <QamProgressLeaf
        serverPositionMs={serverPositionMs}
        isPlaying={isPlaying}
        durationMs={durationMs}
        trackId={trackMeta.track_id || trackMeta.id}
        mediaType={trackMeta.media_type}
        isPodcast={isPodcast}
        playbackSpeed={playbackSpeed}
        onSeekCommit={props.onSeekCommit}
        onCycleSpeed={props.onCycleSpeed}
      />
      <QamTransportRow
        isPlaying={isPlaying}
        shuffleState={props.shuffleState}
        repeatState={props.repeatState}
        isLiked={props.isLiked}
        onToggleShuffle={props.onToggleShuffle}
        onPrev={props.onPrev}
        onPlayPause={props.onPlayPause}
        onNext={props.onNext}
        onCycleRepeat={props.onCycleRepeat}
        onToggleLike={props.onToggleLike}
      />
    </>
  );
};

interface QamSecondaryControlsProps {
  hasTrack: boolean;
  volume: number;
  isDucked: boolean;
  hasGameOverride: boolean;
  effectiveVolume: number | null;
  onVolumeChange: (val: number) => void;
  activeGameAppId: number | null;
  onQuickBind: () => void;
  travelModeEnabled: boolean;
  onTravelModeChange: (val: boolean) => void;
  controlsExpanded: boolean;
  onToggleControlsExpanded: () => void;
  devices: SpotifyDevice[];
  activeDeviceId: string | null;
  onTransfer: (opt: { data: string; label: string }) => void;
  currentTvOverride: TvLayoutOverride;
  onSelectTvOverride: (optId: TvLayoutOverride) => void;
  settings: EngineSettings;
  setSettings: React.Dispatch<React.SetStateAction<EngineSettings>>;
  activeBackend: string;
  running: boolean;
  toggling: boolean;
  audioStreamInfo: AudioStreamInfo | null;
  onToggleEngine: (enable: boolean) => void;
}

const QamVolumeRow: FC<{
  volume: number;
  isDucked: boolean;
  hasGameOverride: boolean;
  effectiveVolume: number | null;
  onVolumeChange: (val: number) => void;
}> = ({ volume, isDucked, hasGameOverride, effectiveVolume, onVolumeChange }) => {
  const { t } = useTranslation();
  return (
    <PanelSectionRow>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", width: "100%", marginBottom: 4 }}>
        <span style={{ fontSize: 13, fontWeight: 600 }}>{t("qam.volume")}</span>
        {(isDucked || hasGameOverride) && (
          <span
            style={{
              background: "var(--deckify-accent, #1db954)",
              color: "#000",
              fontSize: 10,
              fontWeight: 800,
              padding: "2px 6px",
              borderRadius: 4,
              letterSpacing: "0.5px",
            }}
          >
            {isDucked ? "DUCKED" : "GAME VOL"}
          </span>
        )}
      </div>
      <SliderField
        label=""
        value={(isDucked || hasGameOverride) && effectiveVolume != null ? effectiveVolume : volume}
        min={0}
        max={100}
        step={1}
        showValue
        valueSuffix="%"
        onChange={onVolumeChange}
      />
    </PanelSectionRow>
  );
};

const QamBindGameRow: FC<{ activeGameAppId: number | null; onQuickBind: () => void }> = ({
  activeGameAppId,
  onQuickBind,
}) =>
  activeGameAppId !== null ? (
    <PanelSectionRow>
      <ButtonItem layout="below" onClick={onQuickBind}>
        <span
          style={{
            display: "inline-flex",
            alignItems: "center",
            justifyContent: "center",
            gap: 8,
            color: "var(--deckify-accent, #1DB954)",
            fontSize: 12,
            fontWeight: 700,
          }}
        >
          <FaPlus />
          <span>Bind current music to game</span>
        </span>
      </ButtonItem>
    </PanelSectionRow>
  ) : null;

const QamDeviceDropdownRow: FC<{
  devices: SpotifyDevice[];
  activeDeviceId: string | null;
  onTransfer: (opt: { data: string; label: string }) => void;
}> = ({ devices, activeDeviceId, onTransfer }) =>
  devices.length > 0 ? (
    <PanelSectionRow>
      <DropdownItem
        label="Playback Device"
        rgOptions={devices.map((d) => ({ data: d.id, label: `${d.name}${d.is_active ? " (Active)" : ""}` }))}
        selectedOption={activeDeviceId || devices.find((d) => d.is_active)?.id || devices[0]?.id}
        onChange={onTransfer}
      />
    </PanelSectionRow>
  ) : null;

const QamDeviceAndEngineRows: FC<{
  devices: SpotifyDevice[];
  activeDeviceId: string | null;
  onTransfer: (opt: { data: string; label: string }) => void;
  activeBackend: string;
  running: boolean;
  toggling: boolean;
  audioStreamInfo: AudioStreamInfo | null;
  onToggleEngine: (enable: boolean) => void;
}> = ({ devices, activeDeviceId, onTransfer, activeBackend, running, toggling, audioStreamInfo, onToggleEngine }) => (
  <>
    <QamDeviceDropdownRow devices={devices} activeDeviceId={activeDeviceId} onTransfer={onTransfer} />
    <PanelSectionRow>
      <ToggleField
        label={activeBackend === "spotify_client" ? "Spotify Client" : "librespot Engine"}
        description={running ? `Running${audioStreamInfo?.format_label ? ` · ${audioStreamInfo.format_label}` : ""}` : "Stopped"}
        checked={running}
        disabled={toggling}
        onChange={onToggleEngine}
      />
    </PanelSectionRow>
  </>
);

const QamIdleSecondaryControls: FC<{
  props: QamSecondaryControlsProps;
  travelRow: ReactNode;
  openRow: ReactNode;
}> = ({ props, travelRow, openRow }) => (
  <>
    {openRow}
    <QamDeviceAndEngineRows
      devices={[]}
      activeDeviceId={props.activeDeviceId}
      onTransfer={props.onTransfer}
      activeBackend={props.activeBackend}
      running={props.running}
      toggling={props.toggling}
      audioStreamInfo={props.audioStreamInfo}
      onToggleEngine={props.onToggleEngine}
    />
    {travelRow}
    <QamTvLayoutOverride currentOverride={props.currentTvOverride} onSelect={props.onSelectTvOverride} />
    <QamBindGameRow activeGameAppId={props.activeGameAppId} onQuickBind={props.onQuickBind} />
    <QamDeviceDropdownRow
      devices={props.devices}
      activeDeviceId={props.activeDeviceId}
      onTransfer={props.onTransfer}
    />
    <QamOverlayControls settings={props.settings} setSettings={props.setSettings} />
  </>
);

export const QamSecondaryControls: FC<QamSecondaryControlsProps> = (props) => {
  const { t } = useTranslation();
  const travelRow = (
    <PanelSectionRow>
      <ToggleField
        label={t("settings.travelMode")}
        description="Filter library to locally downloaded content"
        checked={props.travelModeEnabled}
        onChange={props.onTravelModeChange}
      />
    </PanelSectionRow>
  );
  const openRow = (
    <PanelSectionRow>
      <ButtonItem layout="below" onClick={openExpandedView}>Open Deckify (Full Screen)</ButtonItem>
    </PanelSectionRow>
  );

  if (!props.hasTrack) {
    return (
      <>
        <QamIdleSecondaryControls props={props} travelRow={travelRow} openRow={openRow} />
      </>
    );
  }

  return (
    <>
      <QamVolumeRow
        volume={props.volume}
        isDucked={props.isDucked}
        hasGameOverride={props.hasGameOverride}
        effectiveVolume={props.effectiveVolume}
        onVolumeChange={props.onVolumeChange}
      />
      <QamBindGameRow activeGameAppId={props.activeGameAppId} onQuickBind={props.onQuickBind} />
      {travelRow}
      <PanelSectionRow>
        <ButtonItem layout="below" onClick={props.onToggleControlsExpanded}>
          <span style={{ display: "inline-flex", alignItems: "center", gap: 8, fontSize: 12, fontWeight: 700 }}>
            {props.controlsExpanded ? <FaChevronDown size={11} /> : <FaChevronRight size={11} />}
            <span>Controls &amp; Settings</span>
          </span>
        </ButtonItem>
      </PanelSectionRow>
      {props.controlsExpanded && (
        <>
          <QamDeviceAndEngineRows
            devices={props.devices}
            activeDeviceId={props.activeDeviceId}
            onTransfer={props.onTransfer}
            activeBackend={props.activeBackend}
            running={props.running}
            toggling={props.toggling}
            audioStreamInfo={props.audioStreamInfo}
            onToggleEngine={props.onToggleEngine}
          />
          <QamTvLayoutOverride currentOverride={props.currentTvOverride} onSelect={props.onSelectTvOverride} />
          <QamOverlayControls settings={props.settings} setSettings={props.setSettings} />
          {openRow}
        </>
      )}
    </>
  );
};

export function useQamTransportActions(
  s: QamState,
  refreshStatus: () => Promise<void>,
  showActionError: (msg?: string | null) => void,
) {
  const refreshStatusRef = useRef(refreshStatus);
  refreshStatusRef.current = refreshStatus;
  const volumeCoalescerRef = useRef(
    createTrailingCoalescer<number>(220, async (val) => {
      try {
        const res = await backendSetVolume(val);
        if (res && res.ok === false) showActionError(res.error);
      } catch (err: unknown) {
        showActionError(getErrorMessage(err));
      }
    }),
  );
  const trackStepAccumulatorRef = useRef(
    createStepAccumulator(150, async (netSteps) => {
      const action = netSteps > 0 ? "next" : "previous";
      const count = Math.min(Math.abs(netSteps), 10);
      try {
        for (let i = 0; i < count; i++) {
          const res = await backendControlPlayback(action, "");
          if (res && res.ok === false) {
            showActionError(res.error);
            break;
          }
        }
      } catch (err: unknown) {
        showActionError(getErrorMessage(err));
      }
      void refreshStatusRef.current();
    }),
  );
  useEffect(() => {
    const vol = volumeCoalescerRef.current;
    const step = trackStepAccumulatorRef.current;
    return () => { vol.cancel(); step.cancel(); };
  }, []);

  const handlePlayPause = async () => {
    try {
      const res = await backendControlPlayback(s.isPlaying ? "pause" : "play", "");
      if (res && res.ok === false) showActionError(res.error);
    } catch (err: unknown) {
      showActionError(getErrorMessage(err));
    }
    refreshStatus();
  };
  const handleToggleShuffle = async () => {
    const prev = s.shuffleState;
    const next = !prev;
    s.setShuffleState(next);
    try {
      const res = await backendSetShuffle(next, "");
      if (res && res.ok === false) {
        s.setShuffleState(prev);
        showActionError(res.error);
      }
    } catch (err: unknown) {
      s.setShuffleState(prev);
      showActionError(getErrorMessage(err));
    }
  };
  const handleCycleRepeat = async () => {
    const order: ("off" | "context" | "track")[] = ["off", "context", "track"];
    const prev = s.repeatState;
    const next = order[(order.indexOf(prev) + 1) % order.length];
    s.setRepeatState(next);
    try {
      const res = await backendSetRepeat(next, "");
      if (res && res.ok === false) {
        s.setRepeatState(prev);
        showActionError(res.error);
      }
    } catch (err: unknown) {
      s.setRepeatState(prev);
      showActionError(getErrorMessage(err));
    }
  };
  const handleToggleLike = async () => {
    const tid = s.trackMeta?.track_id || s.trackMeta?.id;
    if (!tid) return;
    const prev = s.isLiked;
    s.setIsLiked(!prev);
    try {
      const res = await backendToggleLike(tid, null);
      if (res?.ok) {
        const next = Boolean(res.is_liked);
        s.setIsLiked(next);
        runtimeState.cachedIsLiked = next;
      } else {
        s.setIsLiked(prev);
        showActionError(res?.error);
      }
    } catch (err: unknown) {
      s.setIsLiked(prev);
      showActionError(getErrorMessage(err));
    }
  };
  const handleVolumeChange = (val: number) => {
    s.setVolume(val);
    runtimeState.cachedVolume = val;
    volumeCoalescerRef.current.trigger(val);
  };
  return {
    trackStepAccumulatorRef,
    handlePlayPause,
    handleToggleShuffle,
    handleCycleRepeat,
    handleToggleLike,
    handleVolumeChange,
  };
}
