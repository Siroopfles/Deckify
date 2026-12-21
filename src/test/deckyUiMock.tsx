import React from "react";
import { vi } from "vitest";

/**
 * Documented @decky/ui test-double boundary (T-50-18).
 *
 * Only @decky/ui primitives are doubled here because @decky/ui depends on
 * Steam GamepadUI globals (SP_REACT, window.SteamClient) at runtime.
 * React itself is NEVER mocked — tests run against real React 18 + jsdom + RTL.
 */

const NON_DOM_DECKY_PROPS = new Set<string>([
  "onGamepadFocus",
  "onGamepadBlur",
  "onGamepadDirection",
  "onButtonDown",
  "vgp_onbuttondown",
  "onCancelButton",
  "onActivate",
  "onSecondaryButton",
  "onOptionsButton",
  "onMenuButton",
  "noFocusRing",
  "retainFocus",
  "focusWithinClassName",
  "preferredFocus",
  "onMoveUp",
  "onMoveDown",
  "onMoveLeft",
  "onMoveRight",
  "navEntryPreferPosition",
  "navKey",
  "bAllowClick",
  "bAutoFocus",
  "onOKActionDescription",
  "onCancelActionDescription",
  "onSecondaryActionDescription",
  "onOptionsActionDescription",
  "onMenuActionDescription",
  "bottomSeparator",
  "highlightOnFocus",
  "padding",
  "indentLevel",
]);

function extractDomProps(props: Record<string, unknown>): Record<string, unknown> {
  const dom: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(props)) {
    if (!NON_DOM_DECKY_PROPS.has(key)) {
      dom[key] = value;
    }
  }
  return dom;
}

interface FocusableMockProps extends React.HTMLAttributes<HTMLDivElement> {
  onGamepadFocus?: (e: React.FocusEvent<HTMLDivElement>) => void;
  onGamepadBlur?: (e: React.FocusEvent<HTMLDivElement>) => void;
}

export const MockFocusable = React.forwardRef<HTMLDivElement, FocusableMockProps>(
  ({ children, onGamepadFocus, onGamepadBlur, ...rest }, ref) => {
    const domProps = extractDomProps(rest) as React.HTMLAttributes<HTMLDivElement>;
    const origFocus = domProps.onFocus;
    const origBlur = domProps.onBlur;
    return (
      <div
        ref={ref}
        data-decky-ui="Focusable"
        {...domProps}
        onFocus={(e) => {
          origFocus?.(e);
          onGamepadFocus?.(e);
        }}
        onBlur={(e) => {
          origBlur?.(e);
          onGamepadBlur?.(e);
        }}
      >
        {children}
      </div>
    );
  },
);
MockFocusable.displayName = "MockFocusable";

interface DialogButtonMockProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  onGamepadFocus?: (e: React.FocusEvent<HTMLButtonElement>) => void;
  onGamepadBlur?: (e: React.FocusEvent<HTMLButtonElement>) => void;
}

export const MockDialogButton = React.forwardRef<HTMLButtonElement, DialogButtonMockProps>(
  ({ children, onGamepadFocus, onGamepadBlur, ...rest }, ref) => {
    const domProps = extractDomProps(rest) as React.ButtonHTMLAttributes<HTMLButtonElement>;
    const origFocus = domProps.onFocus;
    const origBlur = domProps.onBlur;
    return (
      <button
        ref={ref}
        type="button"
        data-decky-ui="DialogButton"
        {...domProps}
        onFocus={(e) => {
          origFocus?.(e);
          onGamepadFocus?.(e);
        }}
        onBlur={(e) => {
          origBlur?.(e);
          onGamepadBlur?.(e);
        }}
      >
        {children}
      </button>
    );
  },
);
MockDialogButton.displayName = "MockDialogButton";

interface ToggleFieldMockProps {
  label?: React.ReactNode;
  description?: React.ReactNode;
  checked?: boolean;
  disabled?: boolean;
  onChange?: (checked: boolean) => void;
  "data-testid"?: string;
}

export function MockToggleField({
  label,
  description,
  checked,
  disabled,
  onChange,
  "data-testid": testId,
}: ToggleFieldMockProps) {
  return (
    <div data-decky-ui="ToggleField" data-testid={testId}>
      <label>
        <span>{label}</span>
        {description ? <span>{description}</span> : null}
        <input
          type="checkbox"
          role="switch"
          aria-label={typeof label === "string" ? label : undefined}
          checked={Boolean(checked)}
          disabled={Boolean(disabled)}
          onChange={(e) => onChange?.(e.target.checked)}
        />
      </label>
    </div>
  );
}

interface SliderFieldMockProps {
  label?: React.ReactNode;
  description?: React.ReactNode;
  value?: number;
  min?: number;
  max?: number;
  step?: number;
  disabled?: boolean;
  onChange?: (value: number) => void;
  "data-testid"?: string;
}

export function MockSliderField({
  label,
  description,
  value,
  min,
  max,
  step,
  disabled,
  onChange,
  "data-testid": testId,
}: SliderFieldMockProps) {
  return (
    <div data-decky-ui="SliderField" data-testid={testId}>
      <label>
        <span>{label}</span>
        {description ? <span>{description}</span> : null}
        <input
          type="range"
          aria-label={typeof label === "string" ? label : undefined}
          value={value ?? 0}
          min={min}
          max={max}
          step={step}
          disabled={Boolean(disabled)}
          onChange={(e) => onChange?.(Number(e.target.value))}
        />
      </label>
    </div>
  );
}

interface TextFieldMockProps {
  label?: React.ReactNode;
  description?: React.ReactNode;
  value?: string;
  placeholder?: string;
  disabled?: boolean;
  onChange?: (e: React.ChangeEvent<HTMLInputElement>) => void;
  "data-testid"?: string;
}

export function MockTextField({
  label,
  description,
  value,
  placeholder,
  disabled,
  onChange,
  "data-testid": testId,
}: TextFieldMockProps) {
  return (
    <div data-decky-ui="TextField" data-testid={testId}>
      <label>
        {label ? <span>{label}</span> : null}
        {description ? <span>{description}</span> : null}
        <input
          type="text"
          aria-label={typeof label === "string" ? label : undefined}
          value={value ?? ""}
          placeholder={placeholder}
          disabled={Boolean(disabled)}
          onChange={(e) => onChange?.(e)}
        />
      </label>
    </div>
  );
}

interface DropdownOption {
  data: string | number;
  label?: React.ReactNode;
}

interface DropdownItemMockProps {
  label?: React.ReactNode;
  description?: React.ReactNode;
  rgOptions?: DropdownOption[];
  selectedOption?: string | number;
  disabled?: boolean;
  onChange?: (option: DropdownOption) => void;
  "data-testid"?: string;
}

export function MockDropdownItem({
  label,
  description,
  rgOptions = [],
  selectedOption,
  disabled,
  onChange,
  "data-testid": testId,
}: DropdownItemMockProps) {
  return (
    <div data-decky-ui="DropdownItem" data-testid={testId}>
      <label>
        {label ? <span>{label}</span> : null}
        {description ? <span>{description}</span> : null}
        <select
          aria-label={typeof label === "string" ? label : undefined}
          value={selectedOption !== undefined ? String(selectedOption) : ""}
          disabled={Boolean(disabled)}
          onChange={(e) => {
            const match = rgOptions.find((o) => String(o.data) === e.target.value);
            onChange?.(match ?? { data: e.target.value });
          }}
        >
          {rgOptions.map((opt) => (
            <option key={String(opt.data)} value={String(opt.data)}>
              {opt.label}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}

export function MockModalRoot({ children, ...rest }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div role="dialog" data-decky-ui="ModalRoot" {...extractDomProps(rest as Record<string, unknown>)}>
      {children}
    </div>
  );
}

export function MockPanelSection({ title, children }: { title?: React.ReactNode; children?: React.ReactNode }) {
  return (
    <section data-decky-ui="PanelSection">
      {title ? <h2>{title}</h2> : null}
      {children}
    </section>
  );
}

export function MockPanelSectionRow({ children }: { children?: React.ReactNode }) {
  return <div data-decky-ui="PanelSectionRow">{children}</div>;
}

export function MockButtonItem({
  children,
  onClick,
  disabled,
  ...rest
}: React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      type="button"
      data-decky-ui="ButtonItem"
      disabled={Boolean(disabled)}
      onClick={onClick}
      {...extractDomProps(rest as Record<string, unknown>)}
    >
      {children}
    </button>
  );
}

export function MockField({
  label,
  description,
  children,
}: {
  label?: React.ReactNode;
  description?: React.ReactNode;
  children?: React.ReactNode;
}) {
  return (
    <div data-decky-ui="Field">
      {label ? <span>{label}</span> : null}
      {description ? <span>{description}</span> : null}
      {children}
    </div>
  );
}

export function createDeckyUiMock() {
  return {
    Focusable: MockFocusable,
    DialogButton: MockDialogButton,
    ToggleField: MockToggleField,
    SliderField: MockSliderField,
    TextField: MockTextField,
    DropdownItem: MockDropdownItem,
    ModalRoot: MockModalRoot,
    PanelSection: MockPanelSection,
    PanelSectionRow: MockPanelSectionRow,
    ButtonItem: MockButtonItem,
    Field: MockField,
    ProgressBarWithInfo: (props: { nProgress?: number }) => (
      <div role="progressbar" aria-valuenow={props.nProgress} />
    ),
    Spinner: () => <div role="status" data-decky-ui="Spinner" />,
    showModal: vi.fn(),
    NavEntryPositionPreferences: { FIRST: 0, LAST: 1 },
    staticClasses: {},
  };
}
