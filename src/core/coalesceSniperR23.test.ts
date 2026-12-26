// @vitest-environment node
import { describe, expect, it } from "vitest";
import { isAbortError, withAbortSignal } from "./coalesce";

describe("coalesceSniperR23", () => {
  it("ignores underlying promise rejection after AbortSignal has already aborted (line 149)", async () => {
    let rejectInner!: (reason?: unknown) => void;
    const inner = new Promise<string>((_resolve, reject) => {
      rejectInner = reject;
    });
    const controller = new AbortController();

    const raced = withAbortSignal(inner, controller.signal);
    controller.abort();

    let caught: unknown;
    try {
      await raced;
    } catch (err) {
      caught = err;
    }
    expect(isAbortError(caught)).toBe(true);

    // Rejecting after abort hits `if (settled) return;` in the rejection handler
    // and must not trigger an unhandled rejection.
    rejectInner(new Error("late failure after abort"));
    await Promise.resolve();
    await Promise.resolve();
  });
});
