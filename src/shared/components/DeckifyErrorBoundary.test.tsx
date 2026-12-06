import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@decky/ui", () => ({
  DialogButton: ({ children, ...props }: any) => ({
    type: "DialogButton",
    props: { children, ...props },
  }),
  Focusable: ({ children, ...props }: any) => ({
    type: "Focusable",
    props: { children, ...props },
  }),
}));

vi.mock("react/jsx-dev-runtime", () => ({
  Fragment: "Fragment",
  jsxDEV: (type: any, props: any, key: any) => ({
    type,
    props: { ...props, ...(key !== undefined ? { key } : {}) },
  }),
}));

vi.mock("react/jsx-runtime", () => ({
  Fragment: "Fragment",
  jsx: (type: any, props: any, key: any) => ({
    type,
    props: { ...props, ...(key !== undefined ? { key } : {}) },
  }),
  jsxs: (type: any, props: any, key: any) => ({
    type,
    props: { ...props, ...(key !== undefined ? { key } : {}) },
  }),
}));

vi.mock("react", () => ({
  Component: class MockComponent<P = any, S = any> {
    props: P;
    state: S = {} as S;
    constructor(props: P) {
      this.props = props;
    }
    setState(partial: Partial<S>) {
      this.state = { ...this.state, ...partial };
    }
  },
}));

import { DialogButton } from "@decky/ui";
import { DeckifyErrorBoundary } from "./DeckifyErrorBoundary";

function findNodes(tree: any, predicate: (node: any) => boolean, results: any[] = []): any[] {
  if (!tree) return results;
  if (Array.isArray(tree)) {
    for (const item of tree) findNodes(item, predicate, results);
    return results;
  }
  if (predicate(tree)) results.push(tree);
  if (tree.props && tree.props.children) {
    const children = Array.isArray(tree.props.children)
      ? tree.props.children
      : [tree.props.children];
    for (const child of children) {
      if (child && typeof child === "object") {
        findNodes(child, predicate, results);
      }
    }
  }
  return results;
}

function getAllText(tree: any): string[] {
  if (!tree) return [];
  if (typeof tree === "string" || typeof tree === "number") return [String(tree)];
  if (Array.isArray(tree)) return tree.flatMap(getAllText);
  if (tree.props && tree.props.children !== undefined) {
    return getAllText(tree.props.children);
  }
  return [];
}

describe("DeckifyErrorBoundary", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("renders children normally when there is no error", () => {
    const child = { type: "div", props: { children: "Healthy content" } };
    const boundary = new DeckifyErrorBoundary({
      mode: "card",
      children: child as any,
    });
    expect(boundary.render()).toBe(child);
  });

  it("captures render errors via getDerivedStateFromError and componentDidCatch", () => {
    const err = new Error("Section crashed");
    const derived = DeckifyErrorBoundary.getDerivedStateFromError(err);
    expect(derived).toEqual({ hasError: true, error: err });

    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const onError = vi.fn();
    const boundary = new DeckifyErrorBoundary({
      mode: "card",
      label: "QueueTab",
      onError,
      children: null,
    });
    boundary.componentDidCatch(err, { componentStack: "at QueueTab" } as any);

    expect(errorSpy).toHaveBeenCalledWith("[DeckifyErrorBoundary]", "QueueTab", err);
    expect(onError).toHaveBeenCalledWith(err, { componentStack: "at QueueTab" });
  });

  it("returns null in silent mode so gameplay is never covered (D-06)", () => {
    const boundary = new DeckifyErrorBoundary({
      mode: "silent",
      children: { type: "div", props: { children: "Overlay" } } as any,
    });
    boundary.state = DeckifyErrorBoundary.getDerivedStateFromError(new Error("Overlay crash"));

    expect(boundary.render()).toBeNull();
  });

  it("renders error card in card mode and resets hasError when Try again is clicked (D-06)", () => {
    const onReset = vi.fn();
    const child = { type: "div", props: { children: "Recovered" } };
    const boundary = new DeckifyErrorBoundary({
      mode: "card",
      label: "Playlists",
      onReset,
      children: child as any,
    });
    boundary.state = DeckifyErrorBoundary.getDerivedStateFromError(new Error("RPC failed"));

    const tree = boundary.render() as any;
    expect(tree.props["data-testid"]).toBe("deckify-error-card");
    const text = getAllText(tree).join(" ");
    expect(text).toContain("Playlists");
    expect(text).toContain("Try again");

    const retryBtn = findNodes(tree, (n) => n.type === DialogButton)[0];
    expect(retryBtn).toBeDefined();
    retryBtn.props.onClick();

    expect(boundary.state.hasError).toBe(false);
    expect(onReset).toHaveBeenCalledTimes(1);
    expect(boundary.render()).toBe(child);
  });

  it("automatically clears hasError when resetKey changes (D-06)", () => {
    const child = { type: "div", props: { children: "Tab content" } };
    const boundary = new DeckifyErrorBoundary({
      mode: "card",
      resetKey: "tab-2",
      children: child as any,
    });
    boundary.state = DeckifyErrorBoundary.getDerivedStateFromError(new Error("Tab 1 crash"));

    boundary.componentDidUpdate({
      mode: "card",
      resetKey: "tab-1",
      children: child as any,
    });

    expect(boundary.state.hasError).toBe(false);
    expect(boundary.state.error).toBeNull();
  });
});
