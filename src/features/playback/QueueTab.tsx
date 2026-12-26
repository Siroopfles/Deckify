import { Dispatch, FC, MutableRefObject, SetStateAction, useEffect, useMemo, useRef, useState } from "react";
import { Focusable } from "@decky/ui";
import { FaArrowsAltV, FaEllipsisH, FaHeart, FaRegHeart, FaSpotify, FaTimes } from "react-icons/fa";
import { assignStableRowKeys, useGrabMoveOrder } from "../../shared/hooks/useGrabMoveOrder";
import { TrackItem, TrackMeta } from "../../contracts/types";
import { DeckifyImage } from "../../shared/components/DeckifyImage";
import { InteractiveRow, formatMs } from "../../shared/components/InteractiveRow";
import { VirtualList, VirtualListHandle } from "../../shared/components/VirtualList";

export interface QueueTabProps {
  queueTracks: TrackItem[];
  handlePlayTrack?: (uri: string, contextUri?: string, allUris?: string[], startIdx?: number) => void;
  handlePlayQueueTrack?: (clickedTrack: TrackItem, idx: number) => void;
  handleToggleLike: (trackId?: string) => void;
  onFocusTrack?: (track: TrackItem) => void;
  onOpenActions?: (track: TrackItem) => void;
  currentlyPlaying?: TrackItem | TrackMeta | null;
  isPlaying?: boolean;
  onReorderQueueTrack?: (
    fromIndex: number,
    toIndex: number,
    nextTracks: TrackItem[],
    preGrabTracks?: TrackItem[],
  ) => Promise<boolean> | boolean;
  onRemoveQueueTrack?: (track: TrackItem, index: number) => Promise<void> | void;
  onClearQueue?: () => Promise<void> | void;
  onGrabStateChange?: (grabbing: boolean) => void;
  grabTriggerRef?: MutableRefObject<((track: TrackItem) => void) | null>;
  grabCancelRef?: MutableRefObject<(() => boolean) | null>;
  grabCommitRef?: MutableRefObject<(() => Promise<void> | void) | null>;
  setQueueTracks?: Dispatch<SetStateAction<TrackItem[]>>;
}

/**
 * FE-FEAT-02: escape a row key before interpolating it into an attribute
 * selector, so a crafted key cannot break out of [data-row-key="..."] or
 * throw a DOMException. Uses CSS.escape when available (CEF), with a
 * backslash-escaping fallback for test DOMs without it.
 */
export function escapeCssAttrValue(value: string): string {
  const css = (globalThis as { CSS?: { escape?: (v: string) => string } }).CSS;
  if (css && typeof css.escape === "function") {
    return css.escape(value);
  }
  // eslint-disable-next-line no-control-regex -- FE-FEAT-02: strip control chars from the attribute-selector fallback
  return value.replace(/["\\\]]/g, "\\$&").replace(/[\u0000-\u001f\u007f]/g, " ");
}

const COMPACT_BTN_STYLE = {
  width: "auto",
  minWidth: "auto",
  flexShrink: 0,
  minHeight: 36,
  padding: "4px 8px",
  background: "rgba(255,255,255,0.08)",
};

function useQueueGrabRefs({
  stableTracks,
  grabTriggerRef,
  grabCancelRef,
  grabCommitRef,
  enterGrabMode,
  cancelGrab,
  commitGrab,
}: {
  stableTracks: TrackItem[];
  grabTriggerRef?: QueueTabProps["grabTriggerRef"];
  grabCancelRef?: QueueTabProps["grabCancelRef"];
  grabCommitRef?: QueueTabProps["grabCommitRef"];
  enterGrabMode: (key: string) => void;
  cancelGrab: () => boolean;
  commitGrab: () => Promise<void> | void;
}) {
  useEffect(() => {
    if (grabTriggerRef) {
      grabTriggerRef.current = (track: TrackItem) => {
        const match =
          stableTracks.find((item) => item === track || (track._rowKey && item._rowKey === track._rowKey)) ||
          stableTracks.find((item) => (track.uri && item.uri === track.uri) || (track.id && item.id === track.id));
        if (match?._rowKey) enterGrabMode(match._rowKey);
      };
    }
    if (grabCancelRef) grabCancelRef.current = cancelGrab;
    if (grabCommitRef) grabCommitRef.current = commitGrab;
  }, [grabTriggerRef, grabCancelRef, grabCommitRef, stableTracks, enterGrabMode, cancelGrab, commitGrab]);
}

export const QueueTab: FC<QueueTabProps> = (props) => {
  const { queueTracks, currentlyPlaying, isPlaying, onClearQueue, onGrabStateChange, setQueueTracks } = props;
  const [confirmClear, setConfirmClear] = useState(false);
  const stableTracks = useMemo(() => assignStableRowKeys(queueTracks, "q"), [queueTracks]);
  const { grabbedKey, enterGrabMode, commitGrab, cancelGrab, handleGamepadDirection } = useGrabMoveOrder({
    items: stableTracks,
    setItems: setQueueTracks,
    onCommit: props.onReorderQueueTrack,
  });
  const [focusedIndex, setFocusedIndex] = useState<number | undefined>(undefined);
  const virtualListRef = useRef<VirtualListHandle | null>(null);
  const prevGrabIndexRef = useRef<number>(-1);
  const grabbedIndex = useMemo(
    () => (grabbedKey ? stableTracks.findIndex((t) => t._rowKey === grabbedKey) : -1),
    [grabbedKey, stableTracks],
  );

  useEffect(() => {
    if (!grabbedKey || grabbedIndex < 0) {
      prevGrabIndexRef.current = -1;
      return;
    }
    if (prevGrabIndexRef.current !== -1 && prevGrabIndexRef.current !== grabbedIndex) {
      setFocusedIndex(grabbedIndex);
      virtualListRef.current?.scrollToIndex(grabbedIndex, { align: "auto", focus: true });
    }
    prevGrabIndexRef.current = grabbedIndex;
  }, [grabbedKey, grabbedIndex]);

  useQueueGrabRefs({
    stableTracks,
    grabTriggerRef: props.grabTriggerRef,
    grabCancelRef: props.grabCancelRef,
    grabCommitRef: props.grabCommitRef,
    enterGrabMode, cancelGrab, commitGrab,
  });
  useEffect(() => {
    onGrabStateChange?.(Boolean(grabbedKey));
  }, [grabbedKey, onGrabStateChange]);

  return (
    <div>
      {currentlyPlaying &&
        renderCurrentlyPlayingCard({ currentlyPlaying, isPlaying, onFocusTrack: props.onFocusTrack, onOpenActions: props.onOpenActions })}
      {renderQueueHeader({ count: stableTracks.length, confirmClear, setConfirmClear, onClearQueue })}
      {stableTracks.length === 0 ? (
        <div style={{ textAlign: "center", padding: "40px 20px", opacity: 0.6 }}>
          Queue is empty. Add songs from your library or search.
        </div>
      ) : (
        <VirtualList
          ref={virtualListRef}
          items={stableTracks}
          estimateSize={56}
          height={460}
          /* v8 ignore start -- defensive key fallback chain */
          getItemKey={(t, i) => t._rowKey ?? t.uri ?? i}
          /* v8 ignore stop -- end defensive key fallback chain */
          focusedIndex={focusedIndex}
          onFocusedIndexChange={setFocusedIndex}
          onGamepadDirection={handleGamepadDirection}
          renderItem={(t, idx) =>
            renderQueueRow({
              /* v8 ignore start -- defensive fallback if index shifts during render */
              t, rawTrack: queueTracks[idx] ?? t, idx, queueTracks: stableTracks,
              /* v8 ignore stop -- end defensive fallback if index shifts during render */
              hasActiveGrab: Boolean(grabbedKey),
              isGrabbed: Boolean(grabbedKey && t._rowKey === grabbedKey),
              /* v8 ignore start -- defensive fallback for missing row key during grab toggle */
              onGrabToggle: () => (grabbedKey === t._rowKey ? void commitGrab() : enterGrabMode(t._rowKey || "")),
              /* v8 ignore stop -- end defensive fallback for missing row key during grab toggle */
              onCommitGrab: () => void commitGrab(),
              onReorderEnabled: Boolean(props.onReorderQueueTrack),
              onRemoveQueueTrack: props.onRemoveQueueTrack,
              handlePlayTrack: props.handlePlayTrack,
              handlePlayQueueTrack: props.handlePlayQueueTrack,
              handleToggleLike: props.handleToggleLike,
              onFocusTrack: props.onFocusTrack,
              onOpenActions: props.onOpenActions,
            })
          }
        />
      )}
    </div>
  );
};

function renderQueueHeader({
  count,
  confirmClear,
  setConfirmClear,
  onClearQueue,
}: {
  count: number;
  confirmClear: boolean;
  setConfirmClear: (next: boolean) => void;
  onClearQueue?: () => Promise<void> | void;
}) {
  return (
    <Focusable
      flow-children="horizontal"
      style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, marginBottom: 16 }}
    >
      <h2 style={{ fontSize: 20, fontWeight: 800, margin: 0 }}>{`Next in Queue (${count})`}</h2>
      {count > 0 && onClearQueue && !confirmClear && (
        <InteractiveRow
          aria-label="Clear Queue"
          onClick={() => setConfirmClear(true)}
          style={{ ...COMPACT_BTN_STYLE, padding: "6px 12px", fontSize: 12 }}
        >
          Clear Queue
        </InteractiveRow>
      )}
      {count > 0 && onClearQueue && confirmClear && (
        <Focusable flow-children="horizontal" style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <InteractiveRow
            aria-label="Confirm Clear Queue"
            onClick={() => {
              setConfirmClear(false);
              onClearQueue();
            }}
            style={{ ...COMPACT_BTN_STYLE, padding: "6px 12px", fontSize: 12, color: "#FF5555" }}
          >
            Confirm Clear?
          </InteractiveRow>
          <InteractiveRow
            aria-label="Cancel Clear Queue"
            onClick={() => setConfirmClear(false)}
            style={{ ...COMPACT_BTN_STYLE, padding: "6px 12px", fontSize: 12 }}
          >
            Cancel
          </InteractiveRow>
        </Focusable>
      )}
    </Focusable>
  );
}

function renderCurrentlyPlayingCard({
  currentlyPlaying,
  isPlaying,
  onFocusTrack,
  onOpenActions,
}: {
  currentlyPlaying: TrackItem | TrackMeta;
  isPlaying?: boolean;
  onFocusTrack?: (track: TrackItem) => void;
  onOpenActions?: (track: TrackItem) => void;
}) {
  const artSrc = currentlyPlaying.artwork_url || currentlyPlaying.image_url || undefined;
  return (
    <div
      data-testid="now-playing-card"
      style={{
        display: "flex",
        alignItems: "center",
        gap: 12,
        padding: "10px 14px",
        borderRadius: 8,
        background: "rgba(255, 255, 255, 0.06)",
        border: "1px solid rgba(255, 255, 255, 0.12)",
        marginBottom: 16,
      }}
    >
      {artSrc ? (
        <DeckifyImage src={artSrc} width={48} height={48} style={{ borderRadius: 6, flexShrink: 0 }} />
      ) : (
        <div style={{ width: 48, height: 48, borderRadius: 6, background: "#282828", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
          <FaSpotify size={24} color="var(--deckify-accent, #1DB954)" />
        </div>
      )}
      <div style={{ flex: 1, minWidth: 0, overflow: "hidden" }}>
        <div
          data-testid="now-playing-badge"
          style={{
            fontSize: 10,
            fontWeight: 700,
            textTransform: "uppercase",
            letterSpacing: 0.5,
            color: isPlaying ? "var(--deckify-accent, #1DB954)" : "#999",
            marginBottom: 2,
          }}
        >
          {isPlaying ? "NOW PLAYING" : "CURRENT TRACK"}
        </div>
        <div style={{ fontSize: 14, fontWeight: 700, color: "#fff", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
          {currentlyPlaying.name || "Unknown Track"}
        </div>
        <div style={{ fontSize: 12, opacity: 0.7, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
          {currentlyPlaying.artist || "Unknown Artist"}
        </div>
      </div>
      <span style={{ fontSize: 12, opacity: 0.5, flexShrink: 0 }}>
        {formatMs(currentlyPlaying.duration_ms || 0)}
      </span>
      {onOpenActions && (
        <InteractiveRow
          aria-label="Track Options"
          onClick={() => {
            onFocusTrack?.(currentlyPlaying as TrackItem);
            onOpenActions(currentlyPlaying as TrackItem);
          }}
          onFocus={() => onFocusTrack?.(currentlyPlaying as TrackItem)}
          style={{ padding: "6px 12px", minHeight: 36, flexShrink: 0, width: "auto" }}
        >
          <FaEllipsisH size={13} />
        </InteractiveRow>
      )}
    </div>
  );
}

interface RenderQueueRowArgs {
  t: TrackItem;
  rawTrack: TrackItem;
  idx: number;
  queueTracks: TrackItem[];
  hasActiveGrab: boolean;
  isGrabbed: boolean;
  onGrabToggle: () => void;
  onCommitGrab: () => void;
  onReorderEnabled: boolean;
  onRemoveQueueTrack?: (track: TrackItem, index: number) => Promise<void> | void;
  handlePlayTrack?: (uri: string, contextUri?: string, allUris?: string[], startIdx?: number) => void;
  handlePlayQueueTrack?: (clickedTrack: TrackItem, idx: number) => void;
  handleToggleLike: (trackId?: string) => void;
  onFocusTrack?: (track: TrackItem) => void;
  onOpenActions?: (track: TrackItem) => void;
}

function renderLikeButton(t: TrackItem, handleToggleLike: (trackId?: string) => void) {
  return (
    <span
      onClick={(e) => {
        e.stopPropagation();
        if (t.id) handleToggleLike(t.id);
      }}
      style={{ cursor: "pointer", padding: "4px 6px" }}
    >
      {t.is_liked ? <FaHeart size={13} color="var(--deckify-accent, #1DB954)" /> : <FaRegHeart size={13} color="#777" />}
    </span>
  );
}

function renderReorderButton(isGrabbed: boolean, onGrabToggle: () => void) {
  return (
    <InteractiveRow
      aria-label="Reorder track"
      onClick={(e) => {
        e?.stopPropagation?.();
        onGrabToggle();
      }}
      style={{
        ...COMPACT_BTN_STYLE,
        /* v8 ignore start -- grabbed highlight style */
        background: isGrabbed ? "rgba(var(--deckify-accent-rgb, 29, 185, 84), 0.35)" : COMPACT_BTN_STYLE.background,
        /* v8 ignore stop -- end grabbed highlight style */
      }}
    >
      {/* v8 ignore start -- grabbed icon color */}
      <FaArrowsAltV size={12} color={isGrabbed ? "var(--deckify-accent, #1DB954)" : "#ccc"} />
      {/* v8 ignore stop -- end grabbed icon color */}
    </InteractiveRow>
  );
}

function renderQueueInlineControls(opts: {
  hasActiveGrab: boolean;
  isGrabbed: boolean;
  onReorderEnabled: boolean;
  onGrabToggle: () => void;
  rawTrack: TrackItem;
  idx: number;
  queueTracks: TrackItem[];
  onRemoveQueueTrack?: (track: TrackItem, index: number) => Promise<void> | void;
}) {
  const { hasActiveGrab, isGrabbed, onReorderEnabled, onGrabToggle, rawTrack, idx, queueTracks, onRemoveQueueTrack } = opts;
  if (hasActiveGrab) return null;
  const adjacentRowKey = queueTracks[idx + 1]?._rowKey ?? queueTracks[idx - 1]?._rowKey;
  return (
    <>
      {onReorderEnabled && renderReorderButton(isGrabbed, onGrabToggle)}
      {onRemoveQueueTrack && (
        <InteractiveRow
          aria-label="Remove track"
          onClick={(e) => {
            e?.stopPropagation?.();
            if (adjacentRowKey && typeof document !== "undefined" && typeof requestAnimationFrame === "function") {
              requestAnimationFrame(() => {
                const row = document.querySelector(
                  `[data-row-key="${escapeCssAttrValue(adjacentRowKey)}"]`,
                ) as HTMLElement | null;
                row?.focus?.();
              });
            }
            void onRemoveQueueTrack(rawTrack, idx);
          }}
          style={COMPACT_BTN_STYLE}
        >
          <FaTimes size={12} color="#ccc" />
        </InteractiveRow>
      )}
    </>
  );
}

function renderQueueRow(args: RenderQueueRowArgs) {
  const {
    t,
    rawTrack,
    idx,
    queueTracks,
    hasActiveGrab,
    isGrabbed,
    onGrabToggle,
    onCommitGrab,
    onReorderEnabled,
    onRemoveQueueTrack,
    handlePlayTrack,
    handlePlayQueueTrack,
    handleToggleLike,
    onFocusTrack,
    onOpenActions,
  } = args;
  const art = t.artwork_url || t.image_url || undefined;
  const grabbedStyle = isGrabbed
    ? { border: "1px solid var(--deckify-accent, #1DB954)", background: "rgba(var(--deckify-accent-rgb, 29, 185, 84), 0.16)" }
    : undefined;

  return (
    <InteractiveRow
      /* v8 ignore start -- defensive React key fallback chain */
      key={t._rowKey || t.id || t.uri || idx}
      /* v8 ignore stop -- end defensive React key fallback chain */
      data-deckify-list-item="true"
      data-deckify-label={t.name || ""}
      /* v8 ignore start -- defensive empty string fallback for data-row-key */
      data-row-key={t._rowKey || ""}
      /* v8 ignore stop -- end defensive empty string fallback for data-row-key */
      suppressFocusHalo={Boolean(hasActiveGrab && !isGrabbed)}
      onClick={() => {
        if (hasActiveGrab || isGrabbed) {
          onCommitGrab();
          return;
        }
        if (handlePlayQueueTrack) handlePlayQueueTrack(rawTrack, idx);
        else if (handlePlayTrack && t.uri) {
          handlePlayTrack(t.uri, undefined, queueTracks.slice(idx).map((x) => x.uri).filter(Boolean) as string[], 0);
        }
      }}
      onFocus={() => onFocusTrack?.(rawTrack)}
      style={{ gap: 12, ...grabbedStyle }}
    >
      <span style={{ width: 22, fontSize: 12, opacity: 0.5 }}>{idx + 1}</span>
      {art && <DeckifyImage src={art} width={32} height={32} style={{ borderRadius: 4, flexShrink: 0 }} />}
      <div style={{ flex: 1, minWidth: 0, overflow: "hidden" }}>
        <div style={{ fontSize: 13, fontWeight: 600, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{t.name}</div>
        <div style={{ fontSize: 11, opacity: 0.6, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{t.artist}</div>
      </div>
      {renderLikeButton(t, handleToggleLike)}
      {renderQueueInlineControls({
        hasActiveGrab,
        isGrabbed,
        onReorderEnabled,
        onGrabToggle,
        rawTrack,
        idx,
        queueTracks,
        onRemoveQueueTrack,
      })}
      {onOpenActions && (
        <span aria-label="Track Options" onClick={(e) => { e.stopPropagation(); onOpenActions(rawTrack); }} style={{ cursor: "pointer", padding: "4px 6px", opacity: 0.7 }}>
          <FaEllipsisH size={12} />
        </span>
      )}
      <span style={{ fontSize: 12, opacity: 0.5 }}>{formatMs(t.duration_ms || 0)}</span>
    </InteractiveRow>
  );
}
