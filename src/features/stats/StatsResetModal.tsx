import { FC, useEffect, useRef } from "react";
import { Focusable } from "@decky/ui";
import { DeckifyPillButton } from "../../shared/components/InteractiveRow";
import { useVgpOnCancel } from "../../shared/hooks/useVgpOnCancel";

export interface ResetStatsConfirmModalProps {
  isBusy: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}

function useResetModalFocus(onCancel: () => void) {
  const modalRef = useRef<HTMLDivElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const onCancelRef = useRef(onCancel);
  onCancelRef.current = onCancel;

  useEffect(() => {
    previousFocusRef.current =
      /* v8 ignore start -- SSR/non-browser guard */ typeof document !== "undefined" ? (document.activeElement as HTMLElement | null) : null; /* v8 ignore stop -- end SSR/non-browser guard */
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
        onCancelRef.current();
      }
    };
    /* v8 ignore start -- SSR/non-browser guard */ if (typeof window !== "undefined") { /* v8 ignore stop -- end SSR/non-browser guard */
      window.addEventListener("keydown", onKeyDown, true);
    }
    return () => {
      if (typeof cancelAnimationFrame === "function" && rafId) {
        cancelAnimationFrame(rafId);
      }
      /* v8 ignore start -- SSR/non-browser guard */ if (typeof window !== "undefined") { /* v8 ignore stop -- end SSR/non-browser guard */
        window.removeEventListener("keydown", onKeyDown, true);
      }
      previousFocusRef.current?.focus?.();
      previousFocusRef.current = null;
    };
  }, []);

  return { modalRef, onCancelRef };
}

export const ResetStatsConfirmModal: FC<ResetStatsConfirmModalProps> = ({
  isBusy,
  onCancel,
  onConfirm,
}) => {
  const { modalRef, onCancelRef } = useResetModalFocus(onCancel);
  useVgpOnCancel(modalRef, () => onCancelRef.current());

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
        onCancelButton={() => onCancelRef.current()}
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
          <DeckifyPillButton
            data-testid="cancel-reset-stats-btn"
            disabled={isBusy}
            onClick={() => onCancel()}
          >
            Cancel
          </DeckifyPillButton>
          <DeckifyPillButton
            data-testid="confirm-reset-stats-btn"
            disabled={isBusy}
            onClick={() => onConfirm()}
            style={{
              background: "rgba(255, 85, 85, 0.2)",
              color: "#FF5555",
              border: "1px solid rgba(255, 85, 85, 0.5)",
            }}
          >
            {isBusy ? "Resetting..." : "Reset Stats"}
          </DeckifyPillButton>
        </Focusable>
      </Focusable>
    </div>
  );
};
