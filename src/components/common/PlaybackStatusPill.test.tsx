import { describe, it, expect, vi } from "vitest";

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

vi.mock("react-icons/fa", () => ({
  FaExclamationTriangle: (props: any) => ({ type: "FaExclamationTriangle", props }),
  FaSyncAlt: (props: any) => ({ type: "FaSyncAlt", props }),
  FaWifi: (props: any) => ({ type: "FaWifi", props }),
}));

vi.mock("./InteractiveRow", () => ({
  DeckifyPillButton: ({ children, ...props }: any) => ({
    type: "DeckifyPillButton",
    props: { children, ...props },
  }),
}));

import { PlaybackStatusPill } from "./PlaybackStatusPill";

function findAll(node: any, predicate: (el: any) => boolean): any[] {
  if (!node || typeof node !== "object") return [];
  const results: any[] = [];
  if (predicate(node)) results.push(node);
  if (Array.isArray(node)) {
    for (const child of node) {
      results.push(...findAll(child, predicate));
    }
    return results;
  }
  const children = node.props?.children;
  if (children) {
    results.push(...findAll(children, predicate));
  }
  return results;
}

describe("PlaybackStatusPill", () => {
  it("renders DeckifyPillButton with minHeight 44, fontSize 12, lineHeight 1.5, and padding 4px 8px when onRetry is provided", () => {
    const onRetry = vi.fn();
    const tree = PlaybackStatusPill({ state: "offline", onRetry });
    const buttons = findAll(
      tree,
      (el) => el?.props?.["data-testid"] === "playback-status-retry-btn",
    );
    expect(buttons.length).toBe(1);
    expect(buttons[0].props.style).toMatchObject({
      minHeight: 44,
      fontSize: 12,
      lineHeight: 1.5,
      padding: "4px 8px",
    });
  });

  it("renders pill container with gap 8 and padding 4px 8px, and label span with 12px/1.5 typography, aria-label, and no title", () => {
    const tree = PlaybackStatusPill({ state: "reconnecting", compact: true });
    expect((tree as any)?.props?.style).toMatchObject({
      gap: 8,
      padding: "4px 8px",
    });

    const spans = findAll(tree, (el) => el?.type === "span");
    expect(spans.length).toBe(1);
    expect(spans[0].props.style).toMatchObject({
      fontSize: 12,
      lineHeight: 1.5,
      maxWidth: 160,
      whiteSpace: "nowrap",
      textOverflow: "ellipsis",
    });
    expect(spans[0].props["aria-label"]).toBe("Reconnecting\u2026");
    expect(spans[0].props.title).toBeUndefined();
  });

  it("uses 32-UI-SPEC rgba tokens for reconnecting, offline, and error states", () => {
    const reconnecting = PlaybackStatusPill({ state: "reconnecting" }) as any;
    expect(reconnecting.props.style.background).toBe("rgba(255, 193, 7, 0.14)");
    expect(reconnecting.props.style.border).toBe("1px solid rgba(255, 193, 7, 0.35)");

    const offline = PlaybackStatusPill({ state: "offline" }) as any;
    expect(offline.props.style.background).toBe("rgba(255, 193, 7, 0.14)");
    expect(offline.props.style.border).toBe("1px solid rgba(255, 193, 7, 0.35)");

    const err = PlaybackStatusPill({ state: "error" }) as any;
    expect(err.props.style.background).toBe("rgba(255, 68, 68, 0.14)");
    expect(err.props.style.border).toBe("1px solid rgba(255, 68, 68, 0.40)");
  });

  it("formats error state with non-empty reason using contract copy and keeps Playback Error when empty", () => {
    const withReason = PlaybackStatusPill({
      state: "error",
      reason: "  Token expired  ",
    });
    const spanWithReason = findAll(withReason, (el) => el?.type === "span")[0];
    expect(spanWithReason.props.children).toBe(
      "Playback error: Token expired. Check your Spotify connection or press Retry Connection.",
    );
    expect(spanWithReason.props["aria-label"]).toBe(
      "Playback error: Token expired. Check your Spotify connection or press Retry Connection.",
    );

    const withoutReason = PlaybackStatusPill({ state: "error", reason: "   " });
    const spanWithoutReason = findAll(withoutReason, (el) => el?.type === "span")[0];
    expect(spanWithoutReason.props.children).toBe("Playback Error");
    expect(spanWithoutReason.props["aria-label"]).toBe("Playback Error");
  });
});
