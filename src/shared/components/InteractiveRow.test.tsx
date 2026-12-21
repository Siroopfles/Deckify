import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";

vi.mock("@decky/ui", async () => {
  const { createDeckyUiMock } = await import("../../test/deckyUiMock");
  return createDeckyUiMock();
});

import { InteractiveRow } from "./InteractiveRow";

describe("InteractiveRow (RTL)", () => {
  it("renders Focusable with tabIndex={0} by default and preserves explicit tabIndex", () => {
    const { rerender } = render(
      <InteractiveRow onClick={vi.fn()}>Row Content</InteractiveRow>,
    );
    const row = screen.getByText("Row Content").closest("[data-decky-ui='Focusable']") as HTMLElement;
    expect(row.getAttribute("tabindex")).toBe("0");

    rerender(
      <InteractiveRow onClick={vi.fn()} tabIndex={-1}>
        Row Content
      </InteractiveRow>,
    );
    expect(row.getAttribute("tabindex")).toBe("-1");
  });

  it("sets data-deckify-focused='true' on focus/gamepadFocus and clears it on blur/gamepadBlur", () => {
    render(<InteractiveRow onClick={vi.fn()}>Row Content</InteractiveRow>);
    const row = screen.getByText("Row Content").closest("[data-decky-ui='Focusable']") as HTMLElement;

    expect(row.getAttribute("data-deckify-focused")).toBeNull();

    fireEvent.focus(row);
    expect(row.getAttribute("data-deckify-focused")).toBe("true");

    fireEvent.blur(row);
    expect(row.getAttribute("data-deckify-focused")).toBeNull();
  });

  it("forwards aria-label to Focusable when set and omits it when not provided", () => {
    const { rerender } = render(
      <InteractiveRow onClick={vi.fn()}>Row Content</InteractiveRow>,
    );
    const row = screen.getByText("Row Content").closest("[data-decky-ui='Focusable']") as HTMLElement;
    expect(row.getAttribute("aria-label")).toBeNull();

    rerender(
      <InteractiveRow onClick={vi.fn()} aria-label="Increase 31 Hz">
        Row Content
      </InteractiveRow>,
    );
    expect(row.getAttribute("aria-label")).toBe("Increase 31 Hz");
  });

  it("suppresses white focusHalo and focus background when suppressFocusHalo is true", () => {
    render(
      <InteractiveRow onClick={vi.fn()} suppressFocusHalo={true}>
        Row Content
      </InteractiveRow>,
    );
    const row = screen.getByText("Row Content").closest("[data-decky-ui='Focusable']") as HTMLElement;

    fireEvent.focus(row);
    expect(row.getAttribute("data-deckify-focused")).toBeNull();
    expect(row.style.boxShadow).toBe("none");
    expect(row.style.background).toBe("rgba(255, 255, 255, 0.03)");
  });
});
