import { CSSProperties, ReactNode, useRef, useState } from "react";
import { DialogButton, Focusable } from "@decky/ui";

export function focusHalo(focused: boolean) {
  return {
    boxShadow: focused
      ? "0 0 0 2px #fff, 0 0 12px rgba(var(--deckify-accent-rgb, 29, 185, 84), 0.7)"
      : "none",
    transform: focused ? "scale(1.02)" : "scale(1)",
    transition: "box-shadow 0.1s ease, transform 0.1s ease",
    position: "relative" as const,
    zIndex: focused ? 2 : 0,
    outline: focused ? "var(--deckify-focus-ring, 2px solid #1DB954)" : "none",
    outlineOffset: focused ? "1px" : undefined,
  };
}

export interface ClickEventLike {
  preventDefault?: () => void;
  stopPropagation?: () => void;
}

export interface InteractiveRowProps {
  children: ReactNode;
  onClick: (e?: ClickEventLike) => void;
  onFocus?: () => void;
  onBlur?: () => void;
  active?: boolean;
  suppressFocusHalo?: boolean;
  className?: string;
  style?: CSSProperties;
  tabIndex?: number;
  onKeyDown?: (e: React.KeyboardEvent<HTMLDivElement>) => void;
  onContextMenu?: (e: React.MouseEvent<HTMLDivElement>) => void;
  "data-deckify-list-item"?: string;
  "data-deckify-label"?: string;
  "data-row-key"?: string;
  "data-testid"?: string;
  "aria-label"?: string;
  "aria-disabled"?: boolean;
}

export { formatMs } from "../../utils";

export interface RoundBtnProps {
  children: ReactNode;
  onClick: () => void;
  active?: boolean;
  size?: number;
  accent?: boolean;
  "aria-label"?: string;
  "data-testid"?: string;
}

export function RoundBtn({
  children,
  onClick,
  active,
  size = 46,
  accent,
  "aria-label": ariaLabel,
  "data-testid": testId,
}: RoundBtnProps) {
  const [focused, setFocused] = useState(false);
  return (
    <Focusable
      noFocusRing
      aria-label={ariaLabel}
      data-testid={testId}
      onClick={onClick}
      onActivate={onClick}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      onGamepadFocus={() => setFocused(true)}
      onGamepadBlur={() => setFocused(false)}
      style={{
        width: size,
        height: size,
        borderRadius: "50%",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        background: accent
          ? "var(--deckify-accent, #1DB954)"
          : active
          ? "rgba(var(--deckify-accent-rgb, 29, 185, 84), 0.25)"
          : focused
          ? "rgba(255,255,255,0.22)"
          : "rgba(255,255,255,0.08)",
        color: accent ? "#000" : active ? "var(--deckify-accent, #1DB954)" : "#fff",
        boxShadow: focused
          ? "0 0 0 2px #fff, 0 0 14px rgba(var(--deckify-accent-rgb, 29, 185, 84), 0.8)"
          : accent
          ? "0 4px 16px rgba(var(--deckify-accent-rgb, 29, 185, 84), 0.4)"
          : "none",
        transform: focused ? "scale(1.1)" : "scale(1)",
        transition: "box-shadow 0.1s ease, transform 0.1s ease",
        cursor: "pointer",
        position: "relative",
      }}
    >
      {children}
    </Focusable>
  );
}

export function InteractiveRow({
  children,
  onClick,
  onFocus,
  onBlur,
  active,
  suppressFocusHalo,
  className,
  style,
  tabIndex,
  onKeyDown,
  onContextMenu,
  "data-deckify-list-item": dataDeckifyListItem,
  "data-deckify-label": dataDeckifyLabel,
  "data-row-key": dataRowKey,
  "data-testid": dataTestId,
  "aria-label": ariaLabel,
  "aria-disabled": ariaDisabled,
}: InteractiveRowProps) {
  const [focused, setFocused] = useState(false);
  const [hovered, setHovered] = useState(false);
  const lastActivateAtRef = useRef(0);
  const handleActivate = (e?: ClickEventLike) => {
    const now = Date.now();
    if (now - lastActivateAtRef.current < 80) return;
    lastActivateAtRef.current = now;
    onClick(e);
  };
  const showFocus = focused && !suppressFocusHalo;
  const showHighlight = (focused || hovered) && !suppressFocusHalo;
  const handleFocus = () => { setFocused(true); onFocus?.(); };
  const handleBlur = () => { setFocused(false); onBlur?.(); };
  return (
    <Focusable
      noFocusRing
      aria-label={ariaLabel}
      aria-disabled={ariaDisabled}
      data-deckify-list-item={dataDeckifyListItem}
      data-deckify-label={dataDeckifyLabel}
      data-row-key={dataRowKey}
      data-testid={dataTestId}
      className={className}
      data-deckify-focused={showFocus ? "true" : undefined}
      onClick={handleActivate}
      onActivate={handleActivate}
      onFocus={handleFocus}
      onBlur={handleBlur}
      onGamepadFocus={handleFocus}
      onGamepadBlur={handleBlur}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onKeyDown={onKeyDown}
      onContextMenu={onContextMenu}
      tabIndex={tabIndex ?? 0}
      style={{
        display: "flex",
        alignItems: "center",
        minWidth: 0,
        boxSizing: "border-box",
        padding: "8px 12px",
        borderRadius: 8,
        background: active
          ? "rgba(var(--deckify-accent-rgb, 29, 185, 84), 0.25)"
          : showHighlight
          ? "rgba(255,255,255,0.18)"
          : "rgba(255,255,255,0.03)",
        cursor: "pointer",
        ...style,
        ...focusHalo(showHighlight),
      }}
    >
      {children}
    </Focusable>
  );
}

export interface DeckifyPillButtonProps {
  children: ReactNode;
  onClick: (e?: ClickEventLike) => void;
  active?: boolean;
  disabled?: boolean;
  className?: string;
  style?: CSSProperties;
  "data-testid"?: string;
  "aria-label"?: string;
}

/**
 * Compact pill button wrapping DialogButton with guaranteed controller focusHalo
 * so inline backgrounds never suppress GamepadUI focus highlights.
 */
export function DeckifyPillButton({
  children,
  onClick,
  active = false,
  disabled = false,
  className,
  style,
  "data-testid": testId,
  "aria-label": ariaLabel,
}: DeckifyPillButtonProps) {
  const [focused, setFocused] = useState(false);
  return (
    <DialogButton
      data-testid={testId}
      aria-label={ariaLabel}
      className={className}
      disabled={disabled}
      onClick={onClick}
      onGamepadFocus={() => setFocused(true)}
      onGamepadBlur={() => setFocused(false)}
      {...({
        onFocus: () => setFocused(true),
        onBlur: () => setFocused(false),
      } as Record<string, unknown>)}
      style={{
        width: "auto",
        minWidth: "auto",
        flexShrink: 0,
        minHeight: 36,
        padding: "6px 14px",
        borderRadius: 999,
        fontSize: 14,
        fontWeight: 700,
        lineHeight: 1.2,
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        gap: 6,
        opacity: disabled ? 0.55 : 1,
        color: active ? "#000000" : "#FFFFFF",
        ...style,
        ...focusHalo(focused),
        background: active
          ? "var(--deckify-accent, #1DB954)"
          : focused
          ? "rgba(255, 255, 255, 0.18)"
          : (style?.background ?? "#1C1C1C"),
      }}
    >
      {children}
    </DialogButton>
  );
}
