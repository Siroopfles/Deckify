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
  FaHeadphones: (props: any) => ({ type: "FaHeadphones", props }),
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

  it("renders 'Reconnecting…' with #FFD54F warning styling and flow-children='horizontal'", () => {
    const pill = PlaybackStatusPill({ state: "reconnecting" }) as any;
    expect(pill.props["flow-children"]).toBe("horizontal");
    expect(pill.props.style.color).toBe("#FFD54F");
    const span = findAll(pill, (el) => el?.type === "span")[0];
    expect(span.props.children).toBe("Reconnecting\u2026");
  });

  it("renders 'Rate limited — pausing…' when reconnecting with reason='rate_limited'", () => {
    const pill = PlaybackStatusPill({ state: "reconnecting", reason: "rate_limited" }) as any;
    const span = findAll(pill, (el) => el?.type === "span")[0];
    expect(span.props.children).toBe("Rate limited — pausing\u2026");
    expect(span.props["aria-label"]).toBe("Rate limited — pausing\u2026");
  });

  it("renders passive 'Playing on {deviceName}' indicator with truncation when deviceScope is remote and state is healthy", () => {
    const pill = PlaybackStatusPill({
      state: "playing",
      deviceScope: "remote",
      deviceName: "Living Room Speaker",
    }) as any;
    expect(pill).not.toBeNull();
    expect(pill.props["data-testid"]).toBe("playback-remote-device-pill");
    expect(pill.props["flow-children"]).toBe("horizontal");

    const spans = findAll(pill, (el) => el?.type === "span");
    expect(spans.length).toBe(1);
    expect(spans[0].props.children).toBe("Playing on Living Room Speaker");
    expect(spans[0].props["aria-label"]).toBe("Playing on Living Room Speaker");
    expect(spans[0].props.style).toMatchObject({
      whiteSpace: "nowrap",
      overflow: "hidden",
      textOverflow: "ellipsis",
      maxWidth: 160,
    });
  });

  it("prioritizes degraded FSM state over remote deviceScope and returns null for local healthy state", () => {
    const degradedRemote = PlaybackStatusPill({
      state: "reconnecting",
      deviceScope: "remote",
      deviceName: "Phone",
    }) as any;
    expect(degradedRemote.props["data-testid"]).toBe("playback-status-pill");

    const localHealthy = PlaybackStatusPill({
      state: "playing",
      deviceScope: "local",
      deviceName: "Deckify",
    });
    expect(localHealthy).toBeNull();
  });
});
