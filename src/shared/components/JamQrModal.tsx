import { Component, FC, ReactNode, useEffect, useRef } from "react";
import { DialogButton, Focusable } from "@decky/ui";
import { QRCodeSVG } from "qrcode.react";
import { FaQrcode, FaSignOutAlt, FaStopCircle, FaTimes, FaUser, FaUsers } from "react-icons/fa";
import { useTranslation } from "../../i18n";
import { AudioBackend, JamGuest, JamSessionStatus } from "../../contracts/types";
import { DeckifyImage } from "./DeckifyImage";
import { InteractiveRow } from "./InteractiveRow";

const SPOTIFY_URI_RE = /^spotify:(track|playlist|album|episode|show):([A-Za-z0-9]+)$/;

export const MAX_JAM_JOIN_URL_LENGTH = 2048;

const ALLOWED_JAM_HOSTS: ReadonlySet<string> = new Set([
  "spotify.link",
  "open.spotify.com",
]);

/**
 * SH-04: a Jam join URL is only rendered as a QR code when it is a bounded
 * https URL on an exact Spotify host — no credentials, no backslashes or
 * control chars, max 2048 chars (phishing / QR-crash payload guard).
 */
export function isValidJamJoinUrl(raw: unknown): boolean {
  if (typeof raw !== "string" || raw.length === 0) return false;
  if (raw.length > MAX_JAM_JOIN_URL_LENGTH) return false;
  // eslint-disable-next-line no-control-regex -- SH-04: control chars in a join URL are exactly what this guard rejects
  if (/[\\\u0000-\u001f\u007f]/.test(raw)) return false;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return false;
  }
  if (url.protocol !== "https:") return false;
  if (url.username || url.password) return false;
  return ALLOWED_JAM_HOSTS.has(url.hostname);
}

interface JamQrErrorBoundaryProps {
  children: ReactNode;
  fallback: ReactNode;
}

interface JamQrErrorBoundaryState {
  hasError: boolean;
}

/** Local boundary so a malformed QR payload can never crash the modal. */
export class JamQrErrorBoundary extends Component<
  JamQrErrorBoundaryProps,
  JamQrErrorBoundaryState
> {
  constructor(props: JamQrErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError(): JamQrErrorBoundaryState {
    return { hasError: true };
  }

  componentDidCatch(): void {
    // Rendered fallback below is the user-visible handling; no URL is logged.
  }

  render(): ReactNode {
    return this.state.hasError ? this.props.fallback : this.props.children;
  }
}

export function buildSpotifyDeepLink(uri?: string | null): string {
  if (!uri || typeof uri !== "string") return "";
  const match = SPOTIFY_URI_RE.exec(uri.trim());
  if (!match) return "";
  return `https://open.spotify.com/${match[1]}/${match[2]}`;
}

export interface JamQrCardProps {
  audioBackend: AudioBackend;
  jamSession: JamSessionStatus | null;
  shareUri?: string | null;
  shareLabel?: string | null;
  loading?: boolean;
  onSwitchAndStartJam?: () => void;
  onRetryJam?: () => void;
  compact?: boolean;
}

export interface JamQrModalProps {
  audioBackend: AudioBackend;
  jamSession: JamSessionStatus | null;
  shareUri?: string | null;
  shareLabel?: string | null;
  loading?: boolean;
  onClose: () => void;
  onEndJam?: () => void;
  onLeaveJam?: () => void;
  onSwitchAndStartJam?: () => void;
  onRetryJam?: () => void;
  returnFocusTarget?: HTMLElement | null;
  onAfterCloseRestoreFocus?: () => void;
}

function renderQrBody(qrUrl: string, loading: boolean, compact: boolean, errorMsg?: string | null) {
  const qrSize = compact ? 140 : 180;
  const qrPadding = compact ? 12 : 16;

  if (qrUrl && isValidJamJoinUrl(qrUrl)) {
    return (
      <JamQrErrorBoundary
        fallback={
          <div
            style={{
              width: qrSize,
              minHeight: compact ? 120 : 160,
              borderRadius: 12,
              background: "rgba(255,255,255,0.06)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              padding: 16,
              textAlign: "center",
              fontSize: 13,
              opacity: 0.8,
            }}
          >
            Could not render the Spotify Jam QR code safely. Retry Jam to get a fresh invite link.
          </div>
        }
      >
        <div
          style={{
            background: "#FFFFFF",
            padding: qrPadding,
            borderRadius: 12,
            display: "inline-flex",
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <QRCodeSVG value={qrUrl} size={qrSize} bgColor="#FFFFFF" fgColor="#000000" level="M" />
        </div>
      </JamQrErrorBoundary>
    );
  }

  return (
    <div
      style={{
        width: qrSize,
        minHeight: compact ? 120 : 160,
        borderRadius: 12,
        background: "rgba(255,255,255,0.06)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: 16,
        textAlign: "center",
        fontSize: 13,
        opacity: 0.8,
      }}
    >
      {loading
        ? "Loading Spotify Jam QR..."
        /* v8 ignore start -- invariant: defensive fallback when errorMsg is empty */
        : errorMsg || "No active Jam or playable track URI available to share."}
      {/* v8 ignore stop -- end invariant: defensive fallback when errorMsg is empty */}
    </div>
  );
}

function renderGuestBadge(jamSession: JamSessionStatus | null) {
  if (!jamSession?.active) return null;
  const count =
    typeof jamSession.guest_count === "number"
      ? jamSession.guest_count
      : Array.isArray(jamSession.guests)
        ? jamSession.guests.length
        : null;
  return (
    <div
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: 6,
        padding: "4px 10px",
        borderRadius: 999,
        background: "rgba(29, 185, 84, 0.18)",
        color: "var(--deckify-accent, #1DB954)",
        fontSize: 12,
        fontWeight: 700,
      }}
    >
      <FaUsers size={12} />
      <span>{count !== null ? `Jam Active · ${count} ${count === 1 ? "guest" : "guests"}` : "Jam Active"}</span>
    </div>
  );
}

function renderLibrespotNotice(onSwitchAndStartJam?: () => void) {
  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        gap: 8,
        width: "100%",
        textAlign: "center",
      }}
    >
      <div style={{ fontSize: 12, opacity: 0.8, lineHeight: 1.4 }}>
        Playback share link — switch to Official Spotify Client to host a live Spotify Jam.
      </div>
      {onSwitchAndStartJam && (
        <DialogButton
          onClick={onSwitchAndStartJam}
          onGamepadFocus={() => {}}
          onGamepadBlur={() => {}}
          style={{
            width: "auto",
            minWidth: "auto",
            flexShrink: 0,
            padding: "6px 14px",
            fontSize: 12,
          }}
        >
          Switch to Spotify Client &amp; Start Jam
        </DialogButton>
      )}
    </div>
  );
}

const ELLIPSIS_TEXT_STYLE = {
  maxWidth: "100%",
  minWidth: 0,
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
} as const;

function resolveJamCardState(params: {
  audioBackend?: string;
  jamSession: JamSessionStatus | null;
  shareUri?: string | null;
  loading: boolean;
}) {
  const { audioBackend, jamSession, shareUri, loading } = params;
  const isSpotifyClient = audioBackend === "spotify_client";
  const rawQrUrl = isSpotifyClient ? (jamSession?.join_url || "") : buildSpotifyDeepLink(shareUri);
  // SH-04: invalid/oversized/non-Spotify join URLs are dropped entirely —
  // never rendered as QR and never shown as tappable/copyable text.
  const qrUrl = isValidJamJoinUrl(rawQrUrl) ? rawQrUrl : "";
  const effectiveError =
    isSpotifyClient && !loading && !qrUrl
      ? (jamSession?.error || "Could not retrieve Spotify Jam invite link. Ensure Official Spotify Client is ready and retry.")
      : jamSession?.error;
  return { isSpotifyClient, qrUrl, effectiveError };
}

export const JamQrCard: FC<JamQrCardProps> = ({
  audioBackend,
  jamSession,
  shareUri,
  shareLabel,
  loading = false,
  onSwitchAndStartJam,
  onRetryJam,
  compact = false,
}) => {
  const { isSpotifyClient, qrUrl, effectiveError } = resolveJamCardState({
    audioBackend,
    jamSession,
    shareUri,
    loading,
  });

  return (
    <div
      data-testid="jam-qr-card"
      style={{
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        gap: compact ? 8 : 12,
        width: "100%",
        minWidth: 0,
      }}
    >
      {renderGuestBadge(jamSession)}
      {renderQrBody(qrUrl, loading, compact, effectiveError)}
      {shareLabel && <div style={{ fontSize: 14, fontWeight: 700, ...ELLIPSIS_TEXT_STYLE }}>{shareLabel}</div>}
      {qrUrl && <div style={{ fontSize: 12, opacity: 0.7, ...ELLIPSIS_TEXT_STYLE }}>{qrUrl}</div>}
      {isSpotifyClient && !qrUrl && !loading && onRetryJam && (
        <InteractiveRow tabIndex={0} onClick={onRetryJam} style={{ justifyContent: "center", gap: 8 }}>
          <span>Retry Jam</span>
        </InteractiveRow>
      )}
      {!isSpotifyClient && renderLibrespotNotice(onSwitchAndStartJam)}
    </div>
  );
};

function getParticipantLabel(guest: JamGuest): string {
  return guest.name || guest.displayName || guest.username || guest.id || "Listener";
}

function renderParticipantRow(guest: JamGuest, idx: number) {
  const label = getParticipantLabel(guest);
  const rowKey = guest.id || guest.username || `${label}-${idx}`;
  return (
    <InteractiveRow
      key={rowKey}
      tabIndex={0}
      onClick={() => {}}
      style={{ display: "flex", alignItems: "center", gap: 8, padding: "6px 8px", minWidth: 0 }}
    >
      <DeckifyImage
        src={guest.image_url}
        width={24}
        height={24}
        style={{
          width: 24, height: 24, borderRadius: "50%", objectFit: "cover",
          flexShrink: 0, background: "rgba(255,255,255,0.08)",
          display: "flex", alignItems: "center", justifyContent: "center",
        }}
        fallback={<FaUser size={11} />}
      />
      <span style={{ flex: 1, fontSize: 12, fontWeight: 600, ...ELLIPSIS_TEXT_STYLE }}>{label}</span>
      {guest.is_host && (
        <span
          style={{
            padding: "2px 6px", borderRadius: 999, background: "rgba(29, 185, 84, 0.2)",
            color: "var(--deckify-accent, #1DB954)", fontSize: 10, fontWeight: 700, flexShrink: 0,
          }}
        >
          Host
        </span>
      )}
    </InteractiveRow>
  );
}

function renderParticipantsSection(jamSession: JamSessionStatus | null) {
  /* v8 ignore start -- invariant: caller guards active jamSession before rendering participants */
  if (!jamSession?.active) return null;
  /* v8 ignore stop -- end invariant: caller guards active jamSession before rendering participants */
  const guests = Array.isArray(jamSession.guests) ? jamSession.guests : [];
  return (
    <div
      data-testid="jam-participants-section"
      style={{
        display: "flex", flexDirection: "column", gap: 6, width: "100%",
        paddingTop: 6, borderTop: "1px solid rgba(255,255,255,0.1)",
      }}
    >
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", fontSize: 12, fontWeight: 700 }}>
        <span>Listening Together</span>
        <span
          data-testid="jam-participants-count"
          style={{ padding: "2px 8px", borderRadius: 999, background: "rgba(255,255,255,0.1)", fontSize: 11, fontWeight: 700 }}
        >
          {guests.length}
        </span>
      </div>
      {guests.length === 0 ? (
        <div style={{ fontSize: 12, opacity: 0.65, padding: "4px 0" }}>Waiting for others to join...</div>
      ) : (
        <Focusable
          flow-children="column"
          style={{ display: "flex", flexDirection: "column", gap: 4, maxHeight: 140, overflowY: "auto", paddingRight: 2 }}
        >
          {guests.map(renderParticipantRow)}
        </Focusable>
      )}
    </div>
  );
}

function renderModalActions({
  isActive,
  isHost,
  onClose,
  onEndJam,
  onLeaveJam,
  closeLabel,
}: {
  isActive: boolean;
  isHost: boolean;
  onClose: () => void;
  onEndJam?: () => void;
  onLeaveJam?: () => void;
  closeLabel: string;
}) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: 4 }}>
      {isActive && isHost && onEndJam && (
        <InteractiveRow tabIndex={0} onClick={onEndJam} style={{ gap: 10, color: "#FF5555" }}>
          <FaStopCircle size={13} color="#FF5555" />
          <span>End Jam</span>
        </InteractiveRow>
      )}
      {isActive && !isHost && onLeaveJam && (
        <InteractiveRow tabIndex={0} onClick={onLeaveJam} style={{ gap: 10 }}>
          <FaSignOutAlt size={13} />
          <span>Leave Jam</span>
        </InteractiveRow>
      )}
      <InteractiveRow
        data-testid="jam-qr-close-btn"
        tabIndex={isActive ? undefined : 0}
        onClick={onClose}
        style={{ justifyContent: "center", gap: 8 }}
      >
        <FaTimes size={12} />
        <span>{`${closeLabel} (B)`}</span>
      </InteractiveRow>
    </div>
  );
}

function useJamModalFocusRestore(
  modalContainerRef: React.RefObject<HTMLDivElement | null>,
  returnFocusTarget?: HTMLElement | null,
  onAfterCloseRestoreFocus?: () => void,
): void {
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const afterCloseRef = useRef(onAfterCloseRestoreFocus);
  afterCloseRef.current = onAfterCloseRestoreFocus;

  useEffect(() => {
    previousFocusRef.current =
      returnFocusTarget ??
      /* v8 ignore start -- SSR guard when document is unavailable */
      (typeof document !== "undefined" ? (document.activeElement as HTMLElement | null) : null);
      /* v8 ignore stop -- end SSR guard when document is unavailable */
    const rafId =
      typeof requestAnimationFrame === "function"
        ? requestAnimationFrame(() => {
            const target = modalContainerRef.current?.querySelector('[tabindex="0"]') as HTMLElement | null;
            target?.focus?.();
          })
        : 0;
    return () => {
      if (rafId && typeof cancelAnimationFrame === "function") {
        cancelAnimationFrame(rafId);
      }
      const target = previousFocusRef.current;
      previousFocusRef.current = null;
      target?.focus?.();
      afterCloseRef.current?.();
    };
  }, [modalContainerRef, returnFocusTarget]);
}

function useJamModalEscapeKey(
  modalContainerRef: React.RefObject<HTMLDivElement | null>,
  onClose: () => void,
): void {
  useEffect(() => {
    // Decky plugins execute in SharedJSContext while modals render in Steam Big Picture Mode's
    // ownerDocument. Attach the Escape listener to the container's own document/window.
    /* v8 ignore start -- SSR/detached-document guard when document or window is unavailable */
    const doc =
      modalContainerRef.current?.ownerDocument ??
      (typeof document !== "undefined" ? document : null);
    if (!doc) return;
    const win = doc.defaultView ?? (typeof window !== "undefined" ? window : null);
    /* v8 ignore stop -- end SSR/detached-document guard */
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" || e.code === "Escape" || e.keyCode === 27) {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    doc.addEventListener?.("keydown", handleKeyDown, true);
    win?.addEventListener?.("keydown", handleKeyDown, true);
    return () => {
      doc.removeEventListener?.("keydown", handleKeyDown, true);
      win?.removeEventListener?.("keydown", handleKeyDown, true);
    };
  }, [modalContainerRef, onClose]);
}

export const JamQrModal: FC<JamQrModalProps> = ({
  audioBackend,
  jamSession,
  shareUri,
  shareLabel,
  loading = false,
  onClose,
  onEndJam,
  onLeaveJam,
  onSwitchAndStartJam,
  onRetryJam,
  returnFocusTarget,
  onAfterCloseRestoreFocus,
}) => {
  const { t } = useTranslation();
  const modalContainerRef = useRef<HTMLDivElement | null>(null);
  useJamModalFocusRestore(modalContainerRef, returnFocusTarget, onAfterCloseRestoreFocus);
  useJamModalEscapeKey(modalContainerRef, onClose);

  const isActive = Boolean(jamSession?.active);
  const isHost = Boolean(jamSession?.is_host);

  return (
    <div
      ref={modalContainerRef}
      data-testid="jam-qr-modal"
      style={{
        position: "absolute",
        top: 0,
        left: 0,
        right: 0,
        bottom: 40,
        background: "rgba(0,0,0,0.85)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        zIndex: 110,
      }}
    >
      <Focusable
        flow-children="column"
        onCancelButton={onClose}
        style={{
          background: "#1C1C1C",
          border: "1px solid rgba(255,255,255,0.15)",
          borderRadius: 14,
          padding: 20,
          width: 400,
          maxWidth: "90%",
          display: "flex",
          flexDirection: "column",
          gap: 12,
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 16, fontWeight: 700 }}>
          <FaQrcode size={16} color="var(--deckify-accent, #1DB954)" />
          <span>Spotify Jam</span>
        </div>

        <JamQrCard
          audioBackend={audioBackend}
          jamSession={jamSession}
          shareUri={shareUri}
          shareLabel={shareLabel}
          loading={loading}
          onSwitchAndStartJam={onSwitchAndStartJam}
          onRetryJam={onRetryJam}
        />

        {isActive && renderParticipantsSection(jamSession)}

        {renderModalActions({ isActive, isHost, onClose, onEndJam, onLeaveJam, closeLabel: t("common.close") })}
      </Focusable>
    </div>
  );
};
