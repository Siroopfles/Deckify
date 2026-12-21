// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createStepAccumulator,
  createTrailingCoalescer,
  isAbortError,
  withAbortSignal,
} from "./coalesce";

describe("coalesce utilities", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  describe("createTrailingCoalescer (D-04)", () => {
    it("fires fn only once with the latest value 220ms after a rapid burst", () => {
      const fn = vi.fn();
      const coalescer = createTrailingCoalescer<number>(220, fn);

      coalescer.trigger(10);
      vi.advanceTimersByTime(100);
      coalescer.trigger(20);
      vi.advanceTimersByTime(100);
      coalescer.trigger(30);

      expect(fn).not.toHaveBeenCalled();

      vi.advanceTimersByTime(219);
      expect(fn).not.toHaveBeenCalled();

      vi.advanceTimersByTime(1);
      expect(fn).toHaveBeenCalledTimes(1);
      expect(fn).toHaveBeenCalledWith(30);
    });

    it("flush dispatches pending value immediately and cancel drops it", () => {
      const fn = vi.fn();
      const coalescer = createTrailingCoalescer<number>(220, fn);

      coalescer.trigger(42);
      coalescer.flush();
      expect(fn).toHaveBeenCalledTimes(1);
      expect(fn).toHaveBeenCalledWith(42);

      vi.advanceTimersByTime(220);
      expect(fn).toHaveBeenCalledTimes(1);

      coalescer.trigger(99);
      coalescer.cancel();
      vi.advanceTimersByTime(300);
      expect(fn).toHaveBeenCalledTimes(1);
    });

    it("test_coalesce_rejected_promise_handled", async () => {
      const unhandled: unknown[] = [];
      const onUnhandled = (reason: unknown): void => {
        unhandled.push(reason);
      };
      process.on("unhandledRejection", onUnhandled);
      try {
        const asyncReject = vi.fn(async () => {
          throw new Error("async boom");
        });
        const syncThrow = vi.fn(() => {
          throw new Error("sync boom");
        });

        const trailingAsync = createTrailingCoalescer<number>(50, asyncReject);
        trailingAsync.trigger(1);
        vi.advanceTimersByTime(50);

        const trailingSync = createTrailingCoalescer<number>(50, syncThrow);
        trailingSync.trigger(2);
        trailingSync.flush();

        const stepAsync = createStepAccumulator(50, asyncReject);
        stepAsync.step(1);
        vi.advanceTimersByTime(50);

        const stepSync = createStepAccumulator(50, syncThrow);
        stepSync.step(1);
        vi.advanceTimersByTime(50);

        vi.useRealTimers();
        await new Promise((resolve) => setTimeout(resolve, 20));

        expect(asyncReject).toHaveBeenCalledTimes(2);
        expect(syncThrow).toHaveBeenCalledTimes(2);
        expect(unhandled).toEqual([]);
      } finally {
        process.off("unhandledRejection", onUnhandled);
      }
    });
  });

  describe("createStepAccumulator (D-06)", () => {
    it("accumulates rapid +1/-1 steps over 150ms and invokes fn once with net delta", () => {
      const fn = vi.fn();
      const accumulator = createStepAccumulator(150, fn);

      accumulator.step(1);
      vi.advanceTimersByTime(50);
      accumulator.step(1);
      vi.advanceTimersByTime(50);
      accumulator.step(1);
      vi.advanceTimersByTime(50);
      accumulator.step(-1);

      expect(fn).not.toHaveBeenCalled();

      vi.advanceTimersByTime(149);
      expect(fn).not.toHaveBeenCalled();

      vi.advanceTimersByTime(1);
      expect(fn).toHaveBeenCalledTimes(1);
      expect(fn).toHaveBeenCalledWith(2);
    });

    it("skips dispatch when net delta is 0", () => {
      const fn = vi.fn();
      const accumulator = createStepAccumulator(150, fn);

      accumulator.step(1);
      accumulator.step(-1);

      vi.advanceTimersByTime(150);
      expect(fn).not.toHaveBeenCalled();
    });

    it("cancel clears accumulated steps without dispatching", () => {
      const fn = vi.fn();
      const accumulator = createStepAccumulator(150, fn);

      accumulator.step(3);
      accumulator.cancel();
      vi.advanceTimersByTime(200);
      expect(fn).not.toHaveBeenCalled();
    });
  });

  describe("withAbortSignal and isAbortError (D-05, UI-SPEC E3)", () => {
    it("rejects with AbortError when signal aborts before settlement", async () => {
      const controller = new AbortController();
      const neverSettling = new Promise<string>(() => {});

      const pending = withAbortSignal(neverSettling, controller.signal);
      controller.abort();

      await expect(pending).rejects.toSatisfy((err: unknown) => isAbortError(err));
    });

    it("rejects immediately if signal is already aborted", async () => {
      const controller = new AbortController();
      controller.abort();

      await expect(
        withAbortSignal(Promise.resolve("ok"), controller.signal),
      ).rejects.toSatisfy((err: unknown) => isAbortError(err));
    });

    it("resolves normally when not aborted and identifies non-abort errors as false", async () => {
      const controller = new AbortController();
      await expect(withAbortSignal(Promise.resolve("done"), controller.signal)).resolves.toBe("done");

      expect(isAbortError(new Error("network failed"))).toBe(false);
      expect(isAbortError("AbortError")).toBe(false);
      expect(isAbortError(null)).toBe(false);
    });
  });
});
