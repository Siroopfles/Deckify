export interface TrailingCoalescer<T> {
  trigger: (value: T) => void;
  flush: () => void;
  cancel: () => void;
}

export interface StepAccumulator {
  step: (delta: number) => void;
  cancel: () => void;
}

function invokeSafely<T>(fn: (arg: T) => void | Promise<void>, arg: T): void {
  try {
    Promise.resolve(fn(arg)).catch(() => {
      /* ignore rejected async coalescer callback */
    });
  } catch {
    /* ignore synchronous throw in coalescer callback */
  }
}

/**
 * Coalesces rapid bursts of calls into a single trailing invocation `delayMs`
 * after the last trigger, passing the latest value.
 */
export function createTrailingCoalescer<T>(
  delayMs: number,
  fn: (value: T) => void | Promise<void>,
): TrailingCoalescer<T> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let hasPending = false;
  let latestValue: T | undefined;

  const flush = (): void => {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
    if (!hasPending) {
      return;
    }
    const value = latestValue as T;
    hasPending = false;
    latestValue = undefined;
    invokeSafely(fn, value);
  };

  const trigger = (value: T): void => {
    latestValue = value;
    hasPending = true;
    if (timer !== null) {
      clearTimeout(timer);
    }
    timer = setTimeout(flush, delayMs);
  };

  const cancel = (): void => {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
    hasPending = false;
    latestValue = undefined;
  };

  return { trigger, flush, cancel };
}

/**
 * Accumulates signed step deltas (+1/-1) over `delayMs` and dispatches
 * the net step count once when the burst settles (skipping if net === 0).
 */
export function createStepAccumulator(
  delayMs: number,
  fn: (netSteps: number) => void | Promise<void>,
): StepAccumulator {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let accumulated = 0;

  const step = (delta: number): void => {
    accumulated += delta;
    if (timer !== null) {
      clearTimeout(timer);
    }
    timer = setTimeout(() => {
      timer = null;
      const net = accumulated;
      accumulated = 0;
      if (net !== 0) {
        invokeSafely(fn, net);
      }
    }, delayMs);
  };

  const cancel = (): void => {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
    accumulated = 0;
  };

  return { step, cancel };
}

function createAbortError(): Error {
  if (typeof DOMException !== "undefined") {
    return new DOMException("Aborted", "AbortError");
  }
  const err = new Error("Aborted");
  err.name = "AbortError";
  return err;
}

export function isAbortError(err: unknown): boolean {
  return err instanceof Error && err.name === "AbortError";
}

export function withAbortSignal<T>(
  promise: Promise<T>,
  signal?: AbortSignal,
): Promise<T> {
  if (!signal) {
    return promise;
  }
  if (signal.aborted) {
    return Promise.reject(createAbortError());
  }
  return new Promise<T>((resolve, reject) => {
    let settled = false;
    const cleanup = (): void => {
      signal.removeEventListener("abort", onAbort);
    };
    const onAbort = (): void => {
      /* v8 ignore start -- defensive guard; abort listener is removed on settle */
      if (settled) return;
      /* v8 ignore stop -- end defensive guard; abort listener is removed on settle */
      settled = true;
      cleanup();
      reject(createAbortError());
    };
    signal.addEventListener("abort", onAbort, { once: true });
    promise.then(
      (value) => {
        if (settled) return;
        settled = true;
        cleanup();
        resolve(value);
      },
      (err) => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(err);
      },
    );
  });
}
