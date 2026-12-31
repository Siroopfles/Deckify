import { useRef, type CSSProperties, type FC, type ReactNode } from "react";
import { DialogButton, Focusable, ModalRoot, Navigation } from "@decky/ui";
import { getMenuPosition, setMenuPosition } from "../../core/steamMenu";
import { notifyMessage } from "../../core/pluginRuntime";
import { useTranslation } from "../../i18n";
import { useVgpOnCancel } from "../hooks/useVgpOnCancel";

type ModalRootPropsLike = {
  closeModal?: () => void;
  onCancel?: () => void;
  children?: ReactNode;
};

const ModalRootCompat = ModalRoot as unknown as FC<ModalRootPropsLike>;

const POSITION_ROWS = [
  [1, 2, 3],
  [4, 5, 6],
  [7, 8, 9],
] as const;

const PANEL_STYLE: CSSProperties = {
  background: "#1c1c1c",
  border: "1px solid rgba(255,255,255,0.15)",
  borderRadius: 14,
  padding: 20,
  width: 380,
  maxWidth: "90vw",
  display: "flex",
  flexDirection: "column",
  gap: 12,
};

const ROW_STYLE: CSSProperties = {
  display: "grid",
  gridTemplateColumns: "repeat(3, minmax(0, 1fr))",
  gap: 8,
};

function getPositionButtonStyle(isCurrent: boolean): CSSProperties {
  return {
    minWidth: 0,
    padding: "8px 0",
    fontWeight: isCurrent ? 700 : 500,
    background: isCurrent ? "rgba(var(--deckify-accent-rgb, 29, 185, 84), 0.25)" : undefined,
    border: isCurrent
      ? "1px solid var(--deckify-accent, #1DB954)"
      : "1px solid rgba(255,255,255,0.12)",
    color: isCurrent ? "var(--deckify-accent, #1DB954)" : "#fff",
  };
}

function setFocusOutline(e: unknown, outline: string): void {
  const el = (e as { currentTarget?: HTMLElement | null } | null)?.currentTarget;
  if (el?.style) el.style.outline = outline;
}

export interface SteamMenuPositionPickerModalProps {
  closeModal?: () => void;
}

export const SteamMenuPositionPickerModal: FC<SteamMenuPositionPickerModalProps> = ({
  closeModal,
}) => {
  const { t } = useTranslation();
  const currentPos = getMenuPosition();
  const panelRef = useRef<HTMLDivElement | null>(null);

  useVgpOnCancel(panelRef, () => closeModal?.());

  const handleSelect = (pos: number) => {
    const saved = setMenuPosition(pos);
    closeModal?.();
    notifyMessage(t("steamMenu.positionUpdatedToast", { position: saved }), "accent");
    try {
      Navigation.CloseSideMenus?.();
    } catch (err) {
      console.debug("Deckify: CloseSideMenus unavailable:", err);
    }
  };

  return (
    <ModalRootCompat closeModal={closeModal} onCancel={closeModal}>
      <div ref={panelRef} data-testid="steam-menu-position-picker-modal">
        <Focusable flow-children="column" onCancelButton={() => closeModal?.()} style={PANEL_STYLE}>
          <div style={{ fontSize: 16, fontWeight: 700, color: "#fff" }}>
            {t("steamMenu.pickerTitle")}
          </div>
          <div style={{ fontSize: 12, color: "rgba(255,255,255,0.7)" }}>
            {t("steamMenu.positionLabel", { position: currentPos })}
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {POSITION_ROWS.map((row, rowIdx) => (
              <Focusable
                key={rowIdx}
                flow-children="horizontal"
                data-testid={`steam-menu-position-row-${rowIdx}`}
                style={ROW_STYLE}
              >
                {row.map((pos) => (
                  <DialogButton
                    key={pos}
                    onClick={() => handleSelect(pos)}
                    onGamepadFocus={(e) => setFocusOutline(e, "var(--deckify-focus-ring, 2px solid #1DB954)")}
                    onGamepadBlur={(e) => setFocusOutline(e, "")}
                    style={getPositionButtonStyle(pos === currentPos)}
                  >
                    {String(pos)}
                  </DialogButton>
                ))}
              </Focusable>
            ))}
          </div>
          <DialogButton onClick={() => closeModal?.()}>{t("common.close")}</DialogButton>
        </Focusable>
      </div>
    </ModalRootCompat>
  );
};
