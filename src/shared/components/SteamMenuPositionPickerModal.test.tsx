import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getMenuPosition: vi.fn(() => 3),
  setMenuPosition: vi.fn((pos: number) => pos),
  notifyMessage: vi.fn(),
  closeSideMenus: vi.fn(),
  modalRootProps: [] as Array<{ closeModal?: () => void; onCancel?: () => void }>,
}));

vi.mock("../../core/steamMenu", () => ({
  getMenuPosition: mocks.getMenuPosition,
  setMenuPosition: mocks.setMenuPosition,
}));

vi.mock("../../core/pluginRuntime", () => ({
  notifyMessage: mocks.notifyMessage,
}));

vi.mock("../../i18n", () => ({
  useTranslation: () => ({
    t: (key: string, params?: Record<string, unknown>) =>
      params ? `${key}:${JSON.stringify(params)}` : key,
  }),
}));

vi.mock("@decky/ui", async () => {
  const React = await import("react");
  return {
    ModalRoot: ({
      closeModal,
      onCancel,
      children,
    }: {
      closeModal?: () => void;
      onCancel?: () => void;
      children?: React.ReactNode;
    }) => {
      mocks.modalRootProps.push({ closeModal, onCancel });
      return React.createElement(
        "div",
        { role: "dialog", "data-decky-ui": "ModalRoot" },
        children,
      );
    },
    Focusable: ({
      children,
      style,
      "flow-children": flowChildren,
      "data-testid": dataTestId,
    }: {
      children?: React.ReactNode;
      style?: React.CSSProperties;
      "flow-children"?: string;
      "data-testid"?: string;
    }) =>
      React.createElement(
        "div",
        {
          style,
          "data-flow-children": flowChildren,
          "data-testid": dataTestId,
        },
        children,
      ),
    DialogButton: ({
      children,
      onClick,
      onGamepadFocus,
      onGamepadBlur,
      style,
    }: {
      children?: React.ReactNode;
      onClick?: () => void;
      onGamepadFocus?: (e: { currentTarget: HTMLElement }) => void;
      onGamepadBlur?: (e: { currentTarget: HTMLElement }) => void;
      style?: React.CSSProperties;
    }) =>
      React.createElement(
        "button",
        {
          type: "button",
          onClick,
          onFocus: (e: React.FocusEvent<HTMLButtonElement>) =>
            onGamepadFocus?.({ currentTarget: e.currentTarget }),
          onBlur: (e: React.FocusEvent<HTMLButtonElement>) =>
            onGamepadBlur?.({ currentTarget: e.currentTarget }),
          style,
        },
        children,
      ),
    Navigation: {
      CloseSideMenus: mocks.closeSideMenus,
    },
  };
});

import { SteamMenuPositionPickerModal } from "./SteamMenuPositionPickerModal";

describe("SteamMenuPositionPickerModal", () => {
  beforeEach(() => {
    mocks.getMenuPosition.mockReturnValue(3);
    mocks.setMenuPosition.mockImplementation((pos: number) => pos);
    mocks.notifyMessage.mockClear();
    mocks.closeSideMenus.mockClear();
    mocks.modalRootProps = [];
  });

  it("wraps content in ModalRoot with 3 explicit horizontal Focusable rows", () => {
    const closeModal = vi.fn();
    const { container } = render(<SteamMenuPositionPickerModal closeModal={closeModal} />);

    const dialog = screen.getByRole("dialog");
    expect(dialog.getAttribute("data-decky-ui")).toBe("ModalRoot");

    const rows = container.querySelectorAll('[data-flow-children="horizontal"]');
    expect(rows).toHaveLength(3);
    expect(rows[0].textContent).toBe("123");
    expect(rows[1].textContent).toBe("456");
    expect(rows[2].textContent).toBe("789");

    expect(screen.queryByRole("button", { name: /save|confirm/i })).toBeNull();
    expect(mocks.modalRootProps.at(-1)?.closeModal).toBe(closeModal);
    expect(mocks.modalRootProps.at(-1)?.onCancel).toBe(closeModal);
  });

  it("applies selected position immediately, closes modal, shows toast, and closes side menus", () => {
    const closeModal = vi.fn();
    render(<SteamMenuPositionPickerModal closeModal={closeModal} />);

    fireEvent.click(screen.getByRole("button", { name: "5" }));

    expect(mocks.setMenuPosition).toHaveBeenCalledWith(5);
    expect(closeModal).toHaveBeenCalledTimes(1);
    expect(mocks.notifyMessage).toHaveBeenCalledWith(
      'steamMenu.positionUpdatedToast:{"position":5}',
      "accent",
    );
    expect(mocks.closeSideMenus).toHaveBeenCalledTimes(1);
  });

  it("closes cleanly on vgp_oncancel event and Close button", () => {
    const closeModal = vi.fn();
    render(<SteamMenuPositionPickerModal closeModal={closeModal} />);

    act(() => {
      screen.getByTestId("steam-menu-position-picker-modal").dispatchEvent(
        new Event("vgp_oncancel", { bubbles: true, cancelable: true }),
      );
    });
    expect(closeModal).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: "common.close" }));
    expect(closeModal).toHaveBeenCalledTimes(2);
  });

  it("applies --deckify-focus-ring directly without double-wrapping border width/style", () => {
    render(<SteamMenuPositionPickerModal closeModal={vi.fn()} />);
    const btn = screen.getByRole("button", { name: "5" });

    fireEvent.focus(btn);
    expect(btn.style.outline).toBe("var(--deckify-focus-ring, 2px solid #1DB954)");
    expect(btn.style.outline).not.toMatch(/2px solid var\(--deckify-focus-ring/);

    fireEvent.blur(btn);
    expect(btn.style.outline).toBe("");
  });
});
