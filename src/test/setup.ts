import { afterEach, vi } from "vitest";
import { cleanup, render, type RenderOptions } from "@testing-library/react";
import type { ReactElement } from "react";

/**
 * Shared Vitest + jsdom + RTL setup (D-03, T-50-18).
 *
 * Boundary policy:
 * - React itself is NEVER mocked in component/hook tests.
 * - Only @decky/ui primitives (which depend on Steam GamepadUI globals) may be
 *   doubled via `./deckyUiMock.tsx` (`createDeckyUiMock`).
 */

// Ensure each RTL render unmounts cleanly between tests (jsdom environment).
afterEach(() => {
  cleanup();
});

export function renderComponent(ui: ReactElement, options?: RenderOptions) {
  return render(ui, options);
}

// Minimal jsdom stubs for browser APIs referenced by Deckify components/hooks.
if (typeof window !== "undefined" && typeof window.matchMedia !== "function") {
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    configurable: true,
    value: (query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    }),
  });
}

if (typeof globalThis.ResizeObserver === "undefined") {
  globalThis.ResizeObserver = class ResizeObserver {
    observe(): void {}
    unobserve(): void {}
    disconnect(): void {}
  };
}

if (typeof globalThis.IntersectionObserver === "undefined") {
  globalThis.IntersectionObserver = class IntersectionObserver {
    readonly root: Element | Document | null = null;
    readonly rootMargin: string = "";
    readonly thresholds: ReadonlyArray<number> = [];
    observe(): void {}
    unobserve(): void {}
    disconnect(): void {}
    takeRecords(): IntersectionObserverEntry[] {
      return [];
    }
  };
}

if (typeof globalThis.AudioContext === "undefined") {
  globalThis.AudioContext = class AudioContext {
    state = "suspended";
    close(): Promise<void> {
      return Promise.resolve();
    }
  } as unknown as typeof globalThis.AudioContext;
}
