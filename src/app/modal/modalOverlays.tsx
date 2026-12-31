import { useEffect, useCallback, useRef } from "react";
import { DialogButton, Focusable, NavEntryPositionPreferences } from "@decky/ui";
import { addEventListener, removeEventListener } from "@decky/api";
import { rpcClient } from "../../core/rpcClient";
import { FaPlane } from "react-icons/fa";
import { JamSessionStatus, OfflineDownloadItem, PinnedPlaylistItem, PlaylistItem, TrackItem, TrackMeta, StatusResponse, TvLayoutOverride, TvVisualizerStyle, ViewMode } from "../../contracts/types";
import { useFeatureStatuses } from "../../shared/hooks/useFeatureStatuses";
import { usePlaybackStatus } from "../../shared/hooks/usePlaybackStatus";
import { Sidebar } from "../../shared/components/Sidebar";
import { focusHalo } from "../../shared/components/InteractiveRow";
import { TrackActionModal } from "../../shared/components/TrackActionModal";
import { CollectionActionItem, CollectionActionModal } from "../../shared/components/CollectionActionModal";
import { JamQrModal } from "../../shared/components/JamQrModal";
import { PlaybackStatusPill, isDegradedFsmState } from "../../shared/components/PlaybackStatusPill";
import { TvSplitView } from "../tv/TvSplitView";

import { getThemeCssVars, useAccentTheme } from "../../core/themeBus";
import { getSemanticThemeVars } from "../../core/styles";
import { imgMemoryCache, safeCssBackgroundImage } from "../../shared/components/imagePipeline";
import { DeckifyErrorBoundary } from "../../shared/components/DeckifyErrorBoundary";
import { ActionLegendBar } from "../../shared/components/ActionLegendBar";
import { inertProps } from "../../shared/utils/inertProps";
import { useTranslation } from "../../i18n";

import { type ComponentType } from "react";
import { ModalRoot } from "@decky/ui";
import {
  findCollectionPlaylistTarget,
  handleContentPaneFocusCapture,
  toJamSessionState,
} from "./modalDataHelpers";
export const ModalRootAny = ModalRoot as ComponentType<Record<string, unknown>>;
import { clearSteamDialogChrome, computeLegendItems } from "./modalChordHandlers";

const FULL_BLEED = {
  width: "96vw",
  minWidth: "96vw",
  maxWidth: "96vw",
  marginLeft: "calc((100% - 96vw) / 2)",
  boxSizing: "border-box" as const,
};

interface StatusBarProps {
  fsmState: ReturnType<typeof usePlaybackStatus>["fsmState"];
  fsmReason: ReturnType<typeof usePlaybackStatus>["reason"];
  refreshStatus: () => void;
  travelModeEnabled: boolean;
  travelPillFocused: boolean;
  setTravelPillFocused: React.Dispatch<React.SetStateAction<boolean>>;
  showTravelPill: boolean;
  onToggleTravel: () => void;
}

function renderModalContentStatusBar(props: StatusBarProps & { t: ReturnType<typeof useTranslation>["t"] }) {
  const {
    fsmState, fsmReason, refreshStatus, travelModeEnabled,
    travelPillFocused, setTravelPillFocused, showTravelPill, onToggleTravel, t,
  } = props;
  if (!isDegradedFsmState(fsmState) && !showTravelPill) return null;
  return (
    <Focusable
      flow-children="horizontal"
      style={{ display: "flex", justifyContent: "flex-end", alignItems: "center", gap: 8, marginBottom: 8, flexShrink: 0 }}
    >
      <PlaybackStatusPill state={fsmState} reason={fsmReason} onRetry={refreshStatus} />
      {showTravelPill && (
        <DialogButton
          data-testid="travel-mode-header-pill"
          data-deckify-focused={travelPillFocused ? "true" : undefined}
          onGamepadFocus={() => setTravelPillFocused(true)}
          onGamepadBlur={() => setTravelPillFocused(false)}
          {...({ onFocus: () => setTravelPillFocused(true), onBlur: () => setTravelPillFocused(false) } as Record<string, unknown>)}
          onClick={onToggleTravel}
          style={{
            width: "auto",
            minWidth: "auto",
            flexShrink: 0,
            display: "inline-flex",
            alignItems: "center",
            gap: 6,
            padding: "4px 12px",
            borderRadius: 999,
            fontSize: 12,
            fontWeight: 700,
            background: travelModeEnabled ? "rgba(var(--deckify-accent-rgb, 29, 185, 84), 0.22)" : "rgba(255,255,255,0.08)",
            color: travelModeEnabled ? "var(--deckify-accent, #1DB954)" : "#ffffff",
            border: travelModeEnabled ? "1px solid var(--deckify-accent, #1DB954)" : "1px solid rgba(255,255,255,0.14)",
            ...(travelPillFocused
              ? { outline: "2px solid var(--deckify-accent, #1DB954)", outlineOffset: "2px", boxShadow: "0 0 0 3px rgba(var(--deckify-accent-rgb, 29, 185, 84), 0.35)" }
              : {}),
          }}
        >
          <FaPlane size={11} />
          <span>{travelModeEnabled ? t("modal.travelModeOn") : t("modal.travelMode")}</span>
        </DialogButton>
      )}
    </Focusable>
  );
}

export function shouldShowTravelPill(
  travelModeEnabled: boolean,
  status: StatusResponse | null | undefined,
): boolean {
  const netOnline = (status?.resilience_status as { network_online?: boolean } | undefined)?.network_online;
  return Boolean(
    travelModeEnabled ||
      (typeof navigator !== "undefined" && navigator.onLine === false) ||
      netOnline === false ||
      (status?.travel_mode_show_when_online ?? status?.settings?.travel_mode_show_when_online),
  );
}

export function renderTvSplitSection(props: React.ComponentProps<typeof TvSplitView> & {
  blocked: boolean;
  t: ReturnType<typeof useTranslation>["t"];
}) {
  const { blocked, t, ...tvProps } = props;
  return (
    <div
      tabIndex={blocked ? -1 : undefined}
      {...inertProps(blocked)}
      style={{ flex: 1, minHeight: 0, position: "relative", zIndex: 1, display: "flex", pointerEvents: blocked ? "none" : "auto" }}
    >
      <DeckifyErrorBoundary
        mode="card"
        resetKey="tv"
        label={t("qam.tvSplitView")}
        tryAgainLabel={t("common.tryAgain")}
        errorMessage={t("common.errorLoadSection")}
      >
        <TvSplitView {...tvProps} />
      </DeckifyErrorBoundary>
    </div>
  );
}

export function renderJamQrOverlay(props: React.ComponentProps<typeof JamQrModal> & { open: boolean }) {
  const { open, ...jamProps } = props;
  if (!open) return null;
  return <JamQrModal {...jamProps} />;
}

export function renderCollectionActionOverlay(opts: {
  actionCollection: PinnedPlaylistItem | null;
  pinnedUris: Set<string>;
  pinnedCount: number;
  offlineDownloads: Record<string, OfflineDownloadItem>;
  allUserPlaylists: PlaylistItem[];
  setActionCollection: (v: PinnedPlaylistItem | null) => void;
  setFolderPickerCollection: (v: CollectionActionItem | null) => void;
  setMode: (v: ViewMode) => void;
  setPendingEditPlaylist: (v: PlaylistItem | null) => void;
  setPendingDeletePlaylist: (v: PlaylistItem | null) => void;
  onPlayTrack: (uri: string, contextUri?: string) => void;
  onTogglePin: (item: PinnedPlaylistItem) => void;
  onToggleOfflineDownload: (args: {
    uri: string;
    name: string;
    type: "playlist" | "album";
    image_url?: string | null;
    isDownloaded: boolean;
  }) => Promise<void> | void;
}) {
  const c = opts.actionCollection;
  if (!c) return null;
  const openPlaylistCrud = (collection: CollectionActionItem, setter: (v: PlaylistItem | null) => void) => {
    const target = findCollectionPlaylistTarget(opts.allUserPlaylists, collection);
    opts.setActionCollection(null);
    opts.setMode("playlists");
    if (target) setter(target);
  };
  return (
    <CollectionActionModal
      collection={c}
      isPinned={opts.pinnedUris.has(c.uri)}
      atLimit={opts.pinnedCount >= 4}
      offlineState={opts.offlineDownloads[c.uri]?.offline_state}
      offlineProgress={opts.offlineDownloads[c.uri]?.offline_progress}
      onClose={() => opts.setActionCollection(null)}
      onPlay={(col) => opts.onPlayTrack("", col.uri)}
      onTogglePin={opts.onTogglePin}
      onToggleOfflineDownload={(col: CollectionActionItem) => {
        const isDownloaded = opts.offlineDownloads[col.uri]?.offline_state === "downloaded";
        void opts.onToggleOfflineDownload({
          uri: col.uri,
          name: col.name,
          type: col.type === "album" ? "album" : "playlist",
          image_url: col.image_url,
          isDownloaded,
        });
      }}
      onMoveToFolder={(col: CollectionActionItem) => {
        opts.setActionCollection(null);
        opts.setFolderPickerCollection(col);
      }}
      onEditPlaylist={(col: CollectionActionItem) => openPlaylistCrud(col, opts.setPendingEditPlaylist)}
      onDeletePlaylist={(col: CollectionActionItem) => openPlaylistCrud(col, opts.setPendingDeletePlaylist)}
    />
  );
}

export function renderModalMainLayout(opts: {
  blocked: boolean;
  mode: ViewMode;
  status: StatusResponse | null;
  onSelectMode: (id: ViewMode) => void;
  closeModal?: () => void;
  onFocusTrack: (t: TrackItem | null, idx?: number) => void;
  onOpenActions: (t: TrackItem | null) => void;
  featureStatuses: ReturnType<typeof useFeatureStatuses>["featureStatuses"];
  contentPaneRef: React.RefObject<HTMLDivElement | null>;
  focusedIndexRef: React.MutableRefObject<number>;
  statusBar: StatusBarProps;
  t: ReturnType<typeof useTranslation>["t"];
  tabs: React.ReactNode[];
}) {
  const { blocked, mode, status, onSelectMode, closeModal, onFocusTrack, onOpenActions, featureStatuses, contentPaneRef, focusedIndexRef, statusBar, t, tabs } = opts;
  return (
    <Focusable
      flow-children="horizontal"
      tabIndex={blocked ? -1 : undefined}
      {...inertProps(blocked)}
      style={{ display: "flex", flex: 1, minHeight: 0, overflow: "hidden", position: "relative", zIndex: 1, pointerEvents: blocked ? "none" : "auto" }}
    >
      <Sidebar mode={mode} status={status} onSelectMode={onSelectMode} closeModal={closeModal} onFocusTrack={onFocusTrack} onOpenActions={onOpenActions} featureStatuses={featureStatuses} />
      <div
        ref={contentPaneRef}
        data-testid="content-pane"
        onFocusCapture={(e) => handleContentPaneFocusCapture(e, contentPaneRef, focusedIndexRef)}
        style={{ flex: 1, minWidth: 0, minHeight: 0, display: "flex", overflowX: "hidden", maxWidth: "100%", boxSizing: "border-box" }}
      >
        <Focusable
          data-testid="content-pane-focusable"
          flow-children="column"
          navEntryPreferPosition={NavEntryPositionPreferences.FIRST}
          style={{ flex: 1, minWidth: 0, maxWidth: "100%", boxSizing: "border-box", padding: "20px 28px", display: "flex", flexDirection: "column", overflowX: "hidden", overflowY: "auto" }}
        >
          {renderModalContentStatusBar({ ...statusBar, t })}
          <DeckifyErrorBoundary mode="card" resetKey={mode} label={mode} tryAgainLabel={t("common.tryAgain")} errorMessage={t("common.errorLoadSection")}>
            {tabs}
          </DeckifyErrorBoundary>
        </Focusable>
      </div>
    </Focusable>
  );
}

export function renderTrackActionOverlay(props: React.ComponentProps<typeof TrackActionModal>) {
  return <TrackActionModal {...props} />;
}

export function renderModalShellRoot(opts: {
  closeModal?: () => void;
  attachNav: (el: HTMLDivElement | null) => void;
  mode: ViewMode;
  tvModeActive: boolean;
  accent: ReturnType<typeof useAccentTheme>["accent"];
  animationsSuspended: boolean;
  artwork?: string | null;
  children: React.ReactNode[];
}) {
  const { closeModal, attachNav, mode, tvModeActive, accent, animationsSuspended, artwork, children } = opts;
  return (
    <ModalRootAny closeModal={closeModal} onCancel={closeModal} bAllowFullSize>
      <div
        ref={(el: HTMLDivElement | null) => {
          clearSteamDialogChrome(el);
          attachNav(el);
        }}
        data-testid="deckify-modal-shell"
        data-active-tab={mode}
        data-tv-mode={tvModeActive ? "true" : "false"}
        style={{
          ...getSemanticThemeVars(),
          ...getThemeCssVars(accent, animationsSuspended),
          ...FULL_BLEED,
          height: "84vh",
          display: "flex",
          flexDirection: "column",
          borderRadius: 14,
          background: "var(--deckify-bg, #121212)",
          color: "var(--deckify-text, #fff)",
          overflow: "hidden",
          boxShadow: "0 24px 64px rgba(0,0,0,0.85)",
          border: "1px solid rgba(255,255,255,0.08)",
          position: "relative",
          zIndex: "var(--deckify-z-modal, 250)" as unknown as number,
        }}
      >
        {renderModalAmbientGlow(artwork)}
        {children}
      </div>
    </ModalRootAny>
  );
}

function renderModalAmbientGlow(artwork?: string | null) {
  // APP-03: validate + quote before CSS url(...); remote artwork only via
  // its cached Base64 proxy data URI, never a raw external URL (CEF CSP).
  const backgroundImage = safeCssBackgroundImage(
    artwork,
    artwork ? imgMemoryCache.get(artwork) : null,
  );
  return [
    <div
      key="ambient-base"
      style={{
        position: "absolute",
        inset: 0,
        background:
          "radial-gradient(circle at top right, rgba(var(--deckify-accent-rgb, 29, 185, 84), 0.18), transparent 65%)",
        transition: "var(--deckify-accent-transition, background 350ms ease)",
        pointerEvents: "none",
        zIndex: 0,
      }}
    />,
    backgroundImage ? (
      <div
        key="ambient-art"
        style={{
          position: "absolute",
          top: -80,
          right: -80,
          width: 480,
          height: 480,
          borderRadius: "50%",
          backgroundImage,
          backgroundSize: "cover",
          filter: "blur(90px) saturate(200%)",
          opacity: 0.22,
          pointerEvents: "none",
          zIndex: 0,
        }}
      />
    ) : null,
  ];
}

export function renderModalPillsOverlay({
  pillMsg,
  toastMsg,
  showHints,
}: {
  pillMsg: string | null;
  toastMsg: string | null;
  showHints: boolean;
}) {
  return [
    pillMsg ? (
      <div
        key="trigger-pill"
        data-testid="trigger-indicator-pill"
        style={{
          position: "absolute",
          bottom: showHints ? 48 : 24,
          left: "50%",
          transform: "translateX(-50%)",
          background: "rgba(0,0,0,0.88)",
          border: "1px solid rgba(var(--deckify-accent-rgb, 29, 185, 84), 0.6)",
          borderRadius: 20,
          padding: "8px 16px",
          fontSize: 12,
          fontWeight: 700,
          color: "var(--deckify-accent, #1DB954)",
          pointerEvents: "none",
          boxShadow: "0 8px 24px rgba(0,0,0,0.7)",
          zIndex: 201,
        }}
      >
        {pillMsg}
      </div>
    ) : null,
    toastMsg ? (
      <div
        key="toast-msg"
        style={{
          position: "absolute",
          bottom: 24,
          left: "50%",
          transform: "translateX(-50%)",
          background: "rgba(0, 0, 0, 0.88)",
          border: "1px solid rgba(var(--deckify-accent-rgb, 29, 185, 84), 0.6)",
          borderRadius: 20,
          padding: "8px 20px",
          fontSize: 13,
          fontWeight: 700,
          color: "var(--deckify-accent, #1DB954)",
          pointerEvents: "none",
          boxShadow: "0 8px 24px rgba(0,0,0,0.7)",
          zIndex: 200,
        }}
      >
        {toastMsg}
      </div>
    ) : null,
  ];
}

const ENGINE_SWITCH_OVERLAY_STYLE: React.CSSProperties = {
  position: "absolute",
  inset: 0,
  background: "rgba(0,0,0,0.82)",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  zIndex: 250,
  padding: 24,
};

const ENGINE_SWITCH_CARD_STYLE: React.CSSProperties = {
  background: "#1C1C1C",
  border: "1px solid rgba(255,255,255,0.12)",
  borderRadius: 12,
  padding: 24,
  maxWidth: 460,
  width: "100%",
  display: "flex",
  flexDirection: "column",
  gap: 16,
};

const ENGINE_SWITCH_BTN_BASE: React.CSSProperties = {
  width: "auto",
  minWidth: "auto",
  maxWidth: "100%",
  whiteSpace: "normal",
  textAlign: "center",
  padding: "8px 14px",
};

const EngineSwitchDialogContent: React.FC<{
  modalRef: React.RefObject<HTMLDivElement | null>;
  focusedModalBtn: string | null;
  setFocusedModalBtn: React.Dispatch<React.SetStateAction<string | null>>;
  onStay: () => void;
  onConfirm: () => void;
}> = ({ modalRef, focusedModalBtn, setFocusedModalBtn, onStay, onConfirm }) => {
  const { t } = useTranslation();
  return (
    <div ref={modalRef} data-testid="engine-switch-download-modal" style={ENGINE_SWITCH_OVERLAY_STYLE}>
      <Focusable
        flow-children="column"
        {...({ retainFocus: true } as Record<string, unknown>)}
        onCancelButton={onStay}
        style={ENGINE_SWITCH_CARD_STYLE}
      >
        <div style={{ fontSize: 16, fontWeight: 700, color: "#fff" }}>
          {t("modal.engineSwitchTitle")}
        </div>
        <div style={{ fontSize: 14, color: "rgba(255,255,255,0.8)", lineHeight: 1.5 }}>
          {t("modal.engineSwitchBody")}
        </div>
        <Focusable
          flow-children="horizontal"
          style={{ display: "flex", flexWrap: "wrap", width: "100%", gap: 8, justifyContent: "flex-end" }}
        >
          <DialogButton
            data-testid="engine-switch-stay-btn"
            onClick={onStay}
            onGamepadFocus={() => setFocusedModalBtn("stay")}
            onGamepadBlur={() => setFocusedModalBtn((k) => (k === "stay" ? null : k))}
            style={{ ...ENGINE_SWITCH_BTN_BASE, ...focusHalo(focusedModalBtn === "stay") }}
          >
            {t("modal.engineSwitchStay")}
          </DialogButton>
          <DialogButton
            data-testid="engine-switch-download-btn"
            onClick={onConfirm}
            onGamepadFocus={() => setFocusedModalBtn("download")}
            onGamepadBlur={() => setFocusedModalBtn((k) => (k === "download" ? null : k))}
            style={{
              ...ENGINE_SWITCH_BTN_BASE,
              background: "var(--deckify-accent, #1DB954)",
              color: "#000",
              fontWeight: 700,
              ...focusHalo(focusedModalBtn === "download"),
            }}
          >
            {t("modal.engineSwitchConfirm")}
          </DialogButton>
        </Focusable>
      </Focusable>
    </div>
  );
};

export function renderModalEngineSwitchDialog(props: {
  modalRef: React.RefObject<HTMLDivElement | null>;
  focusedModalBtn: string | null;
  setFocusedModalBtn: React.Dispatch<React.SetStateAction<string | null>>;
  onStay: () => void;
  onConfirm: () => void;
}) {
  return <EngineSwitchDialogContent {...props} />;
}

export function renderModalActionLegend({
  showHints,
  legendItems,
  tvModeActive,
  focusedModalBtn,
  setFocusedModalBtn,
  onToggleTvMode,
  t,
}: {
  showHints: boolean;
  legendItems: ReturnType<typeof computeLegendItems>;
  tvModeActive: boolean;
  focusedModalBtn: string | null;
  setFocusedModalBtn: React.Dispatch<React.SetStateAction<string | null>>;
  onToggleTvMode: () => void;
  t: ReturnType<typeof useTranslation>["t"];
}) {
  if (!showHints) return null;
  return (
    <div style={{ flexShrink: 0, display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
      <div style={{ flex: 1, minWidth: 0 }}>
        <ActionLegendBar items={legendItems} data-testid="deckify-action-legend-bar" />
      </div>
      <DialogButton
        data-testid="modal-tv-toggle-btn"
        onClick={onToggleTvMode}
        onGamepadFocus={() => setFocusedModalBtn("tv")}
        onGamepadBlur={() => setFocusedModalBtn((k) => (k === "tv" ? null : k))}
        style={{
          width: "auto",
          minWidth: "auto",
          minHeight: 32,
          padding: "4px 10px",
          marginRight: 12,
          fontSize: 11,
          fontWeight: 700,
          flexShrink: 0,
          ...focusHalo(focusedModalBtn === "tv"),
        }}
      >
        {tvModeActive ? t("qam.tvLayoutHandheld") : t("legends.tvMode")}
      </DialogButton>
    </div>
  );
}

export function resolveModalBackend(status: StatusResponse | null | undefined): NonNullable<StatusResponse["audio_backend"]> {
  return status?.audio_backend || status?.settings?.audio_backend || "librespot";
}

function resolveLyricsMeta(
  track: TrackMeta | null | undefined,
  settings: StatusResponse["settings"] | undefined,
) {
  return {
    trackName: track?.name,
    artistName: track?.artist,
    durationSec: Math.round((track?.duration_ms || 0) / 1000),
    romanizeEnabled: Boolean(settings?.romanize_lyrics_enabled),
    romanizeDisplayStyle: (settings?.romanize_display_style === "romanized_only" ? "romanized_only" : "dual") as "dual" | "romanized_only",
  };
}

function resolveTvMeta(settings: StatusResponse["settings"] | undefined) {
  return {
    tvVisualizerEnabled: settings?.tv_visualizer_enabled ?? true,
    tvVisualizerStyle: ((settings?.tv_visualizer_style as TvVisualizerStyle | undefined) ?? "left_bars"),
    tvBurnInGuardEnabled: Boolean(settings?.tv_burnin_guard_enabled ?? false),
  };
}

export function resolveLyricsAndTvMeta(
  track: TrackMeta | null | undefined,
  status: StatusResponse | null | undefined,
) {
  return { ...resolveLyricsMeta(track, status?.settings), ...resolveTvMeta(status?.settings) };
}

export function useModalTvHandlers(opts: {
  tvModeActive: boolean;
  tvModeActiveRef: React.MutableRefObject<boolean>;
  tvVisualizerEnabled: boolean;
  tvVisualizerStyle: TvVisualizerStyle;
  contentPaneRef: React.RefObject<HTMLDivElement | null>;
  focusedIndexRef: React.MutableRefObject<number>;
  setTvLayoutOverride: React.Dispatch<React.SetStateAction<TvLayoutOverride>>;
  refreshStatus: () => void;
  showToast: (msg: string) => void;
}) {
  const {
    tvModeActive, tvModeActiveRef, tvVisualizerEnabled, tvVisualizerStyle,
    contentPaneRef, focusedIndexRef, setTvLayoutOverride, refreshStatus, showToast,
  } = opts;
  const prevTvModeRef = useRef<boolean>(tvModeActive);
  useEffect(() => {
    const wasTv = prevTvModeRef.current;
    prevTvModeRef.current = tvModeActive;
    if (wasTv && !tvModeActive && typeof requestAnimationFrame === "function") {
      requestAnimationFrame(() => {
        const container = contentPaneRef.current;
        if (!container) return;
        const items = container.querySelectorAll('[data-deckify-list-item="true"], [tabindex="0"]');
        const target = (items[focusedIndexRef.current] ?? items[0]) as HTMLElement | undefined;
        target?.focus?.();
      });
    }
  }, [tvModeActive, contentPaneRef, focusedIndexRef]);

  useEffect(() => { rpcClient.setTvModeActive(tvModeActive).catch(() => {}); }, [tvModeActive]);
  useEffect(() => () => { rpcClient.setTvModeActive(false).catch(() => {}); }, []);

  const handleEnterTvMode = useCallback(() => {
    setTvLayoutOverride("tv");
    void rpcClient.setSetting("overlay.tv_layout_override", "tv").catch(() => {});
  }, [setTvLayoutOverride]);

  const handleExitTvMode = useCallback(() => {
    setTvLayoutOverride("handheld");
    void rpcClient.setSetting("overlay.tv_layout_override", "handheld").catch(() => {});
  }, [setTvLayoutOverride]);

  const handleToggleTvMode = useCallback(() => {
    if (tvModeActiveRef.current) handleExitTvMode();
    else handleEnterTvMode();
  }, [tvModeActiveRef, handleEnterTvMode, handleExitTvMode]);

  const handleToggleTvVisualizer = useCallback(async () => {
    try { await rpcClient.setSetting("tv_visualizer_enabled", !tvVisualizerEnabled); refreshStatus(); }
    catch { showToast("Failed to toggle visualizer"); }
  }, [tvVisualizerEnabled, refreshStatus, showToast]);

  const handleCycleTvVisualizerStyle = useCallback(async () => {
    const order: TvVisualizerStyle[] = ["left_bars", "bottom_strip", "mirrored_bars"];
    const next = order[(order.indexOf(tvVisualizerStyle) + 1) % order.length];
    try { await rpcClient.setSetting("tv_visualizer_style", next); refreshStatus(); }
    catch { showToast("Failed to update visualizer style"); }
  }, [tvVisualizerStyle, refreshStatus, showToast]);

  return { handleEnterTvMode, handleExitTvMode, handleToggleTvMode, handleToggleTvVisualizer, handleCycleTvVisualizerStyle };
}

export function useModalTvEnvironmentSync(opts: {
  tvLayoutOverrideSetting: string | undefined;
  setTvLayoutOverride: React.Dispatch<React.SetStateAction<TvLayoutOverride>>;
  setViewportWidth: React.Dispatch<React.SetStateAction<number>>;
  setDockAudioSwitched: React.Dispatch<React.SetStateAction<boolean>>;
}) {
  const { tvLayoutOverrideSetting, setTvLayoutOverride, setViewportWidth, setDockAudioSwitched } = opts;
  useEffect(() => {
    if (tvLayoutOverrideSetting === "auto" || tvLayoutOverrideSetting === "tv" || tvLayoutOverrideSetting === "handheld") {
      setTvLayoutOverride(tvLayoutOverrideSetting);
    }
  }, [tvLayoutOverrideSetting, setTvLayoutOverride]);

  useEffect(() => {
    const onSettingsChanged = (st: { tv_layout_override?: string } | undefined) => {
      const raw = st?.tv_layout_override;
      if (raw === "auto" || raw === "tv" || raw === "handheld") setTvLayoutOverride(raw);
    };
    const listener = addEventListener<[{ tv_layout_override?: string }]>("settings_changed", onSettingsChanged);
    return () => { removeEventListener("settings_changed", listener); };
  }, [setTvLayoutOverride]);

  useEffect(() => {
    /* v8 ignore start -- SSR/non-browser window guard */
    if (typeof window === "undefined") return;
    /* v8 ignore stop -- end SSR/non-browser window guard */
    const updateWidth = () => setViewportWidth(window.innerWidth);
    updateWidth();
    window.addEventListener("resize", updateWidth);
    const mql = typeof window.matchMedia === "function" ? window.matchMedia("(min-width: 1920px)") : null;
    mql?.addEventListener?.("change", updateWidth);
    return () => {
      window.removeEventListener("resize", updateWidth);
      mql?.removeEventListener?.("change", updateWidth);
    };
  }, [setViewportWidth]);

  useEffect(() => {
    const handler = (payload: { action?: string }) => {
      if (payload?.action === "docked") setDockAudioSwitched(true);
      else if (payload?.action === "undocked") setDockAudioSwitched(false);
    };
    const listener = addEventListener<[{ action?: string }]>("dock_audio_switched", handler);
    return () => { removeEventListener("dock_audio_switched", listener); };
  }, [setDockAudioSwitched]);
}

export function useModalSearchHistory(opts: {
  persistedHistory: unknown;
  searchHistoryRef: React.MutableRefObject<string[]>;
  focusedHistoryQueryRef: React.MutableRefObject<string | null>;
  setSearchHistory: React.Dispatch<React.SetStateAction<string[]>>;
  setFocusedHistoryQuery: React.Dispatch<React.SetStateAction<string | null>>;
}) {
  const { persistedHistory, searchHistoryRef, focusedHistoryQueryRef, setSearchHistory, setFocusedHistoryQuery } = opts;
  useEffect(() => {
    if (Array.isArray(persistedHistory)) setSearchHistory(persistedHistory as string[]);
  }, [persistedHistory, setSearchHistory]);

  const handleUpdateSearchHistory = useCallback(async (next: string[]) => {
    setSearchHistory(next);
    try { await rpcClient.setSetting("playback.search_history", next); }
    catch (err) { console.error("Failed to persist search_history:", err); }
  }, [setSearchHistory]);

  const handleFocusHistoryPill = useCallback((q: string | null) => {
    focusedHistoryQueryRef.current = q;
    setFocusedHistoryQuery(q);
  }, [focusedHistoryQueryRef, setFocusedHistoryQuery]);

  const handleRemoveHistoryQuery = useCallback((q: string) => {
    const next = searchHistoryRef.current.filter((item) => item !== q);
    focusedHistoryQueryRef.current = null;
    setFocusedHistoryQuery(null);
    void handleUpdateSearchHistory(next);
  }, [searchHistoryRef, focusedHistoryQueryRef, setFocusedHistoryQuery, handleUpdateSearchHistory]);

  return { handleUpdateSearchHistory, handleFocusHistoryPill, handleRemoveHistoryQuery };
}

export function useModalJamHandlers(opts: {
  audioBackend: string;
  setJamSession: React.Dispatch<React.SetStateAction<JamSessionStatus | null>>;
  setJamModalOpen: React.Dispatch<React.SetStateAction<boolean>>;
  setJamLoading: React.Dispatch<React.SetStateAction<boolean>>;
  refreshStatus: () => void;
  showToast: (msg: string) => void;
}) {
  const { audioBackend, setJamSession, setJamModalOpen, setJamLoading, refreshStatus, showToast } = opts;
  const handleOpenJamModal = useCallback(async () => {
    setJamModalOpen(true);
    if (audioBackend !== "spotify_client") return;
    setJamLoading(true);
    try {
      const res = await rpcClient.startSpotifyJam();
      if (res?.ok) setJamSession(toJamSessionState(res));
      else if (res?.error) setJamSession({ active: false, error: res.error });
    } catch { setJamSession({ active: false, error: "Failed to start Spotify Jam." }); }
    finally { setJamLoading(false); }
  }, [audioBackend, setJamModalOpen, setJamLoading, setJamSession]);

  const handleEndJam = useCallback(async () => {
    try {
      const res = await rpcClient.endSpotifyJam();
      if (res?.ok) { setJamSession({ active: false }); setJamModalOpen(false); showToast("Ended Spotify Jam"); }
      else showToast(res?.error || "Failed to end Spotify Jam.");
    } catch { showToast("Failed to end Spotify Jam."); }
  }, [setJamSession, setJamModalOpen, showToast]);

  const handleSwitchToSpotifyClientAndStartJam = useCallback(async () => {
    setJamLoading(true);
    try {
      const switchRes = await rpcClient.switchAudioBackend("spotify_client");
      if (!switchRes?.ok) { showToast(switchRes?.error || "Failed to switch to Official Spotify Client."); return; }
      refreshStatus();
      const jamRes = await rpcClient.startSpotifyJam();
      if (jamRes?.ok) setJamSession(toJamSessionState(jamRes));
      else if (jamRes?.error) showToast(jamRes.error);
    } catch { showToast("Failed to start Spotify Jam."); }
    finally { setJamLoading(false); }
  }, [setJamLoading, setJamSession, refreshStatus, showToast]);

  return { handleOpenJamModal, handleEndJam, handleSwitchToSpotifyClientAndStartJam };
}
