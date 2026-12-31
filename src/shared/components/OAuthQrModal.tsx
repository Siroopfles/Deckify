import { FC, useCallback, useEffect, useRef, useState } from "react";
import { Focusable } from "@decky/ui";
import { addEventListener, removeEventListener, toaster } from "@decky/api";
import { QRCodeSVG } from "qrcode.react";
import { rpcClient } from "../../core/rpcClient";
import { isSafeQrLandingUrl } from "../utils/oauthUrl";
import { DeckifyPillButton } from "./InteractiveRow";

export interface OAuthQrModalProps {
  open?: boolean;
  purpose?: "login" | "add_account";
  initialLandingUrl?: string | null;
  title?: string;
  onClose: () => void;
  onSuccess?: () => void;
  showToast?: (msg: string) => void;
}

interface PendingClientIdState {
  maskedClientId: string;
  expiresInSeconds: number | null;
}

const PENDING_CLIENT_ID_POLL_MS = 2000;
const FALLBACK_AUTH_POLL_MS = 3000;
const MAX_FALLBACK_POLLS = 100;

const MODAL_BTN_STYLE = {
  minHeight: 36,
  padding: "6px 14px",
  fontSize: 12,
  fontWeight: 600,
  borderRadius: 6,
} as const;

function getErrorMessage(err: unknown, fallback: string): string {
  return err instanceof Error && err.message ? err.message : fallback;
}

function getProfileIds(res: Record<string, unknown> | null | undefined): Set<string> | null {
  if (!res || res.ok === false || !Array.isArray(res.profiles)) return null;
  const ids = new Set<string>();
  for (const item of res.profiles) {
    if (
      item &&
      typeof item === "object" &&
      typeof (item as { profile_id?: unknown }).profile_id === "string"
    ) {
      ids.add((item as { profile_id: string }).profile_id);
    }
  }
  return ids;
}

function hasNewProfile(nextIds: Set<string>, baseIds: Set<string>): boolean {
  if (nextIds.size > baseIds.size) return true;
  for (const id of nextIds) {
    if (!baseIds.has(id)) return true;
  }
  return false;
}

function useOAuthModalCancel(
  modalRef: React.RefObject<HTMLDivElement | null>,
  active: boolean,
  onClose: () => void,
): void {
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!active) return;
    const previousFocus =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const el = modalRef.current;

    const handleCancel = (e: Event) => {
      e.preventDefault();
      e.stopPropagation();
      (e as unknown as { stopImmediatePropagation?: () => void }).stopImmediatePropagation?.();
      onCloseRef.current();
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        onCloseRef.current();
      }
    };

    el?.addEventListener?.("vgp_oncancel", handleCancel);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      el?.removeEventListener?.("vgp_oncancel", handleCancel);
      window.removeEventListener("keydown", handleKeyDown);
      if (previousFocus && typeof previousFocus.focus === "function") {
        try {
          previousFocus.focus();
        } catch {
          /* ignore focus restore errors in detached DOM */
        }
      }
    };
  }, [modalRef, active]);
}

function usePendingClientId(
  open: boolean,
  mountedRef: React.RefObject<boolean>,
  reportToast: (msg: string, duration?: number) => void,
) {
  const [pendingClientId, setPendingClientId] = useState<PendingClientIdState | null>(null);
  const [pendingBusy, setPendingBusy] = useState(false);

  useEffect(() => {
    if (!open) {
      setPendingClientId(null);
      setPendingBusy(false);
      return;
    }
    let active = true;
    const checkPending = async () => {
      try {
        const res = await rpcClient.getPendingClientId();
        if (!active || !mountedRef.current) return;
        if (res?.ok !== false && res?.pending && typeof res.masked_client_id === "string") {
          setPendingClientId({
            maskedClientId: res.masked_client_id,
            expiresInSeconds:
              typeof res.expires_in_seconds === "number" ? res.expires_in_seconds : null,
          });
        } else {
          setPendingClientId(null);
        }
      } catch (err: unknown) {
        console.debug("[Deckify OAuthQrModal] getPendingClientId failed", err);
      }
    };

    void checkPending();
    const timer = window.setInterval(() => {
      void checkPending();
    }, PENDING_CLIENT_ID_POLL_MS);

    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [open, mountedRef]);

  const runPendingAction = useCallback(
    async (action: "confirm" | "reject") => {
      setPendingBusy(true);
      const isConfirm = action === "confirm";
      try {
        const res = isConfirm
          ? await rpcClient.confirmPendingClientId()
          : await rpcClient.rejectPendingClientId();
        if (!mountedRef.current) return;
        if (res?.ok === false) {
          reportToast(String(res.error || `Failed to ${action} Client ID.`));
          return;
        }
        setPendingClientId(null);
        reportToast(
          isConfirm ? "Spotify Client ID confirmed." : "Spotify Client ID rejected.",
          2500,
        );
      } catch (err: unknown) {
        if (!mountedRef.current) return;
        reportToast(getErrorMessage(err, `Failed to ${action} Client ID.`));
      } finally {
        if (mountedRef.current) setPendingBusy(false);
      }
    },
    [mountedRef, reportToast],
  );

  return {
    pendingClientId,
    pendingBusy,
    confirmPending: () => void runPendingAction("confirm"),
    rejectPending: () => void runPendingAction("reject"),
  };
}

async function checkFallbackCompletion(
  purpose: "login" | "add_account",
  baseIdsRef: React.RefObject<Set<string> | null>,
): Promise<boolean> {
  if (purpose === "add_account") {
    const res = await rpcClient.getProfiles();
    const nextIds = getProfileIds(res);
    if (!nextIds) return false;
    if (!baseIdsRef.current) {
      baseIdsRef.current = nextIds;
      return false;
    }
    return hasNewProfile(nextIds, baseIdsRef.current);
  }
  const status = await rpcClient.getAuthStatus();
  return Boolean(status?.authenticated && !status.needs_reauth);
}

function useOAuthCompletion(
  open: boolean,
  purpose: "login" | "add_account",
  onComplete: () => void,
): void {
  const onCompleteRef = useRef(onComplete);
  const initialProfileIdsRef = useRef<Set<string> | null>(null);

  useEffect(() => {
    onCompleteRef.current = onComplete;
  }, [onComplete]);

  useEffect(() => {
    if (!open) {
      initialProfileIdsRef.current = null;
      return;
    }
    let active = true;
    let pollCount = 0;

    if (purpose === "add_account") {
      void rpcClient
        .getProfiles()
        .then((res) => {
          if (active) initialProfileIdsRef.current = getProfileIds(res);
        })
        .catch((err: unknown) => {
          console.debug("[Deckify OAuthQrModal] baseline getProfiles failed", err);
        });
    }

    const listenerRef = addEventListener("oauth_complete", () => {
      if (active) onCompleteRef.current();
    });

    const pollTimer = window.setInterval(() => {
      if (!active) return;
      pollCount += 1;
      if (pollCount > MAX_FALLBACK_POLLS) {
        window.clearInterval(pollTimer);
        return;
      }
      void checkFallbackCompletion(purpose, initialProfileIdsRef)
        .then((done) => {
          if (active && done) onCompleteRef.current();
        })
        .catch((err: unknown) => {
          console.debug("[Deckify OAuthQrModal] fallback completion poll failed", err);
        });
    }, FALLBACK_AUTH_POLL_MS);

    return () => {
      active = false;
      window.clearInterval(pollTimer);
      removeEventListener("oauth_complete", listenerRef);
    };
  }, [open, purpose]);
}

interface UseQrLandingUrlOptions {
  open: boolean;
  purpose: "login" | "add_account";
  initialLandingUrl: string | null;
  mountedRef: React.RefObject<boolean>;
  reportToast: (msg: string, duration?: number) => void;
}

function useQrLandingUrl({
  open,
  purpose,
  initialLandingUrl,
  mountedRef,
  reportToast,
}: UseQrLandingUrlOptions) {
  const [landingUrl, setLandingUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const reportError = useCallback(
    (msg: string) => {
      if (mountedRef.current) setError(msg);
      reportToast(msg, 3500);
    },
    [mountedRef, reportToast],
  );

  const fetchQrSession = useCallback(async () => {
    setLoading(true);
    setError(null);
    setLandingUrl(null);
    try {
      const res = await rpcClient.startOAuth("qr", purpose);
      if (!mountedRef.current) return;
      const candidate =
        res && typeof res.landing_url === "string" ? res.landing_url.trim() : "";
      if (res?.ok === false) {
        reportError(String(res.error || "Failed to start Spotify QR login."));
        return;
      }
      if (!isSafeQrLandingUrl(candidate)) {
        reportError("Invalid or unsafe login URL received.");
        return;
      }
      setLandingUrl(candidate);
    } catch (err: unknown) {
      if (!mountedRef.current) return;
      reportError(getErrorMessage(err, "Failed to start Spotify QR login."));
    } finally {
      if (mountedRef.current) setLoading(false);
    }
  }, [purpose, mountedRef, reportError]);

  useEffect(() => {
    if (!open) {
      setLandingUrl(null);
      setError(null);
      setLoading(false);
      return;
    }
    if (initialLandingUrl !== null && initialLandingUrl !== undefined) {
      const trimmed = typeof initialLandingUrl === "string" ? initialLandingUrl.trim() : "";
      setLoading(false);
      if (isSafeQrLandingUrl(trimmed)) {
        setError(null);
        setLandingUrl(trimmed);
      } else {
        setLandingUrl(null);
        reportError("Invalid or unsafe login URL received.");
      }
      return;
    }
    void fetchQrSession();
  }, [open, initialLandingUrl, fetchQrSession, reportError]);

  return { landingUrl, loading, error, retry: () => void fetchQrSession() };
}

const QrErrorBox: FC<{ error: string; onRetry: () => void }> = ({ error, onRetry }) => (
  <div
    data-testid="oauth-qr-error"
    style={{
      width: "100%",
      boxSizing: "border-box",
      padding: 12,
      borderRadius: 8,
      background: "rgba(229, 72, 77, 0.14)",
      border: "1px solid rgba(229, 72, 77, 0.45)",
      display: "flex",
      flexDirection: "column",
      alignItems: "center",
      gap: 10,
      textAlign: "center",
    }}
  >
    <div style={{ fontSize: 12, color: "var(--deckify-danger, #E5484D)", lineHeight: 1.4 }}>
      {error}
    </div>
    <DeckifyPillButton
      data-testid="oauth-qr-retry-btn"
      onClick={onRetry}
      style={MODAL_BTN_STYLE}
    >
      Retry
    </DeckifyPillButton>
  </div>
);

const PendingClientIdBox: FC<{
  maskedClientId: string;
  busy: boolean;
  onConfirm: () => void;
  onReject: () => void;
}> = ({ maskedClientId, busy, onConfirm, onReject }) => (
  <div
    data-testid="oauth-qr-pending-client-id"
    style={{
      width: "100%",
      boxSizing: "border-box",
      padding: 12,
      borderRadius: 8,
      background: "rgba(var(--deckify-accent-rgb, 29, 185, 84), 0.10)",
      border: "1px solid rgba(var(--deckify-accent-rgb, 29, 185, 84), 0.45)",
      display: "flex",
      flexDirection: "column",
      gap: 8,
    }}
  >
    <div style={{ fontSize: 13, fontWeight: 700, lineHeight: 1.35 }}>
      Confirm Spotify Client ID from your phone?
    </div>
    <div style={{ fontSize: 12, opacity: 0.85, lineHeight: 1.4 }}>
      Client ID {maskedClientId} was entered on the mobile login page. It is only saved if
      you confirm here.
    </div>
    <Focusable
      flow-children="horizontal"
      style={{ display: "flex", gap: 8, width: "100%" }}
    >
      <DeckifyPillButton
        data-testid="oauth-qr-pending-confirm-btn"
        disabled={busy}
        onClick={onConfirm}
        style={{ ...MODAL_BTN_STYLE, flex: 1, minWidth: "auto" }}
      >
        Confirm &amp; Save
      </DeckifyPillButton>
      <DeckifyPillButton
        data-testid="oauth-qr-pending-reject-btn"
        disabled={busy}
        onClick={onReject}
        style={{ ...MODAL_BTN_STYLE, flex: 1, minWidth: "auto" }}
      >
        Reject
      </DeckifyPillButton>
    </Focusable>
  </div>
);

const QrModalBody: FC<{
  loading: boolean;
  error: string | null;
  safeQrUrl: string | null;
  onRetry: () => void;
}> = ({ loading, error, safeQrUrl, onRetry }) => {
  if (loading) {
    return (
      <div
        data-testid="oauth-qr-loading"
        style={{ fontSize: 13, opacity: 0.85, textAlign: "center", padding: "16px 0" }}
      >
        Preparing QR login…
      </div>
    );
  }
  if (error) return <QrErrorBox error={error} onRetry={onRetry} />;
  if (!safeQrUrl) return null;
  return (
    <>
      <div
        data-testid="oauth-qr-code-container"
        style={{
          padding: 12,
          borderRadius: 8,
          background: "#FFFFFF",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <QRCodeSVG value={safeQrUrl} size={180} />
      </div>
      <div
        data-testid="oauth-qr-url"
        style={{
          fontSize: 11,
          opacity: 0.8,
          wordBreak: "break-all",
          textAlign: "center",
          maxWidth: "100%",
        }}
      >
        {safeQrUrl}
      </div>
    </>
  );
};

const MODAL_BACKDROP_STYLE = {
  position: "fixed",
  inset: 0,
  zIndex: 9999,
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  background: "rgba(0,0,0,0.72)",
} as const;

const MODAL_PANEL_STYLE = {
  width: 360,
  maxWidth: "90vw",
  borderRadius: 12,
  padding: 20,
  background: "var(--deckify-surface, #1C1C1C)",
  border: "1px solid var(--deckify-border, rgba(255,255,255,0.14))",
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  gap: 14,
  color: "var(--deckify-text, #FFFFFF)",
} as const;

export const OAuthQrModal: FC<OAuthQrModalProps> = ({
  open = true,
  purpose = "login",
  initialLandingUrl = null,
  title,
  onClose,
  onSuccess,
  showToast,
}) => {
  const modalRef = useRef<HTMLDivElement | null>(null);
  const mountedRef = useRef(true);
  const completedRef = useRef(false);
  const callbacksRef = useRef({ showToast, onClose, onSuccess });

  useEffect(() => {
    callbacksRef.current = { showToast, onClose, onSuccess };
  }, [showToast, onClose, onSuccess]);

  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  useEffect(() => {
    if (!open) completedRef.current = false;
  }, [open]);

  const reportToast = useCallback((msg: string, duration = 3500) => {
    try {
      const customToast = callbacksRef.current.showToast;
      if (customToast) customToast(msg);
      else toaster.toast({ title: "Deckify", body: msg, duration });
    } catch (err: unknown) {
      console.debug("[Deckify OAuthQrModal] toast failed", err);
    }
  }, []);

  const handleComplete = useCallback(() => {
    if (completedRef.current || !mountedRef.current) return;
    completedRef.current = true;
    reportToast(purpose === "add_account" ? "Spotify account added." : "Spotify login complete.", 2500);
    callbacksRef.current.onSuccess?.();
    callbacksRef.current.onClose();
  }, [purpose, reportToast]);

  useOAuthModalCancel(modalRef, open, onClose);
  const qr = useQrLandingUrl({ open, purpose, initialLandingUrl, mountedRef, reportToast });
  const pending = usePendingClientId(open, mountedRef, reportToast);
  useOAuthCompletion(open, purpose, handleComplete);

  if (!open) return null;

  const modalTitle = title ?? (purpose === "add_account" ? "Add Spotify Account" : "Log in with Spotify");
  const safeQrUrl = qr.landingUrl && isSafeQrLandingUrl(qr.landingUrl) ? qr.landingUrl : null;

  return (
    <div ref={modalRef} role="dialog" aria-modal="true" data-testid="oauth-qr-modal" style={MODAL_BACKDROP_STYLE}>
      <Focusable
        flow-children="column"
        onCancelButton={onClose}
        {...({ vgp_oncancel: onClose } as Record<string, unknown>)}
        style={MODAL_PANEL_STYLE}
      >
        <h3 style={{ margin: 0, fontSize: 16, fontWeight: 600, color: "var(--deckify-accent, #1DB954)" }}>
          {modalTitle}
        </h3>
        <QrModalBody loading={qr.loading} error={qr.error} safeQrUrl={safeQrUrl} onRetry={qr.retry} />
        {pending.pendingClientId && (
          <PendingClientIdBox
            maskedClientId={pending.pendingClientId.maskedClientId}
            busy={pending.pendingBusy}
            onConfirm={pending.confirmPending}
            onReject={pending.rejectPending}
          />
        )}
        <Focusable flow-children="horizontal" style={{ display: "flex", justifyContent: "flex-end", width: "100%", gap: 8 }}>
          <DeckifyPillButton data-testid="oauth-qr-close-btn" onClick={onClose} style={MODAL_BTN_STYLE}>
            Close
          </DeckifyPillButton>
        </Focusable>
      </Focusable>
    </div>
  );
};
