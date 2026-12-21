import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";

vi.mock("@decky/ui", async () => {
  const { createDeckyUiMock } = await import("../../test/deckyUiMock");
  return createDeckyUiMock();
});

import { DeckifyErrorBoundary } from "./DeckifyErrorBoundary";

function CrashingChild({ shouldThrow }: { shouldThrow: boolean }) {
  if (shouldThrow) {
    throw new Error("Section crashed");
  }
  return <div>Healthy content</div>;
}

describe("DeckifyErrorBoundary (RTL)", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("renders children normally when there is no error", () => {
    render(
      <DeckifyErrorBoundary mode="card">
        <div>Healthy content</div>
      </DeckifyErrorBoundary>,
    );
    expect(screen.getByText("Healthy content")).toBeTruthy();
  });

  it("captures render errors via getDerivedStateFromError and componentDidCatch", () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const onError = vi.fn();

    render(
      <DeckifyErrorBoundary mode="card" label="QueueTab" onError={onError}>
        <CrashingChild shouldThrow={true} />
      </DeckifyErrorBoundary>,
    );

    expect(errorSpy).toHaveBeenCalledWith(
      "[DeckifyErrorBoundary]",
      "QueueTab",
      expect.objectContaining({ message: "Section crashed" }),
    );
    expect(onError).toHaveBeenCalledWith(
      expect.objectContaining({ message: "Section crashed" }),
      expect.objectContaining({ componentStack: expect.any(String) }),
    );
  });

  it("returns null in silent mode so gameplay is never covered (D-06)", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});

    const { container } = render(
      <DeckifyErrorBoundary mode="silent">
        <CrashingChild shouldThrow={true} />
      </DeckifyErrorBoundary>,
    );
    expect(container.firstChild).toBeNull();
  });

  it("renders error card in card mode and resets when Try again is clicked (D-06)", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const onReset = vi.fn();
    let shouldThrow = true;

    function ToggleCrash() {
      if (shouldThrow) throw new Error("RPC failed");
      return <div>Recovered</div>;
    }

    render(
      <DeckifyErrorBoundary mode="card" label="Playlists" onReset={onReset}>
        <ToggleCrash />
      </DeckifyErrorBoundary>,
    );

    const card = screen.getByTestId("deckify-error-card");
    expect(card.textContent).toContain("Playlists");
    expect(card.textContent).toContain("Try again");

    shouldThrow = false;
    fireEvent.click(screen.getByRole("button", { name: /Try again/i }));

    expect(onReset).toHaveBeenCalledTimes(1);
    expect(screen.getByText("Recovered")).toBeTruthy();
  });

  it("automatically clears error state when resetKey changes (D-06)", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});

    const { rerender } = render(
      <DeckifyErrorBoundary mode="card" resetKey="tab-1">
        <CrashingChild shouldThrow={true} />
      </DeckifyErrorBoundary>,
    );
    expect(screen.getByTestId("deckify-error-card")).toBeTruthy();

    rerender(
      <DeckifyErrorBoundary mode="card" resetKey="tab-2">
        <CrashingChild shouldThrow={false} />
      </DeckifyErrorBoundary>,
    );
    expect(screen.queryByTestId("deckify-error-card")).toBeNull();
    expect(screen.getByText("Healthy content")).toBeTruthy();
  });
});
