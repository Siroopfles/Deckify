import { describe, it, expect, vi } from "vitest";

interface VNode {
  type: unknown;
  props?: Record<string, unknown>;
}

function makeNode(type: unknown, props: Record<string, unknown>, key?: unknown): VNode {
  return {
    type,
    props: { ...props, ...(key !== undefined ? { key } : {}) },
  };
}

vi.mock("react/jsx-dev-runtime", () => ({
  jsxDEV: makeNode,
  Fragment: "Fragment",
}));

vi.mock("react/jsx-runtime", () => ({
  jsx: makeNode,
  jsxs: makeNode,
  Fragment: "Fragment",
}));

vi.mock("@decky/ui", () => ({
  Focusable: ({ children, ...props }: Record<string, unknown>) => ({
    type: "Focusable",
    props: { children, ...props },
  }),
  DialogButton: ({ children, ...props }: Record<string, unknown>) => ({
    type: "DialogButton",
    props: { children, ...props },
  }),
}));

import {
  OfflineBadge,
  OfflineDownloadButton,
  OfflineProgressBar,
  TravelModeBanner,
  clampOfflineProgress,
  getItemOfflineInfo,
} from "./OfflineStatusUI";

function expandTree(node: unknown): unknown {
  if (!node || typeof node !== "object") return node;
  if (Array.isArray(node)) return node.map(expandTree);
  const vnode = node as VNode;
  if (typeof vnode.type === "function") {
    const fn = vnode.type as (p: Record<string, unknown>) => unknown;
    return expandTree(fn(vnode.props || {}));
  }
  if (vnode.props && vnode.props.children !== undefined) {
    return {
      ...vnode,
      props: {
        ...vnode.props,
        children: expandTree(vnode.props.children),
      },
    };
  }
  return vnode;
}

function findNodes(
  tree: unknown,
  predicate: (node: VNode) => boolean,
  results: VNode[] = []
): VNode[] {
  if (!tree || typeof tree !== "object") return results;
  if (Array.isArray(tree)) {
    for (const item of tree) findNodes(item, predicate, results);
    return results;
  }
  const vnode = tree as VNode;
  if (predicate(vnode)) results.push(vnode);
  if (vnode.props && vnode.props.children !== undefined) {
    findNodes(vnode.props.children, predicate, results);
  }
  return results;
}

function textOf(tree: unknown): string {
  if (tree == null || typeof tree === "boolean") return "";
  if (typeof tree === "string" || typeof tree === "number") return String(tree);
  if (Array.isArray(tree)) return tree.map(textOf).join("");
  const vnode = tree as VNode;
  if (vnode.props && vnode.props.children !== undefined) return textOf(vnode.props.children);
  return "";
}

describe("OfflineStatusUI (CDP-01 / CDP-02)", () => {
  it("clampOfflineProgress clamps values to [0..100] and handles non-finite inputs", () => {
    expect(clampOfflineProgress(undefined)).toBe(0);
    expect(clampOfflineProgress(Number.NaN)).toBe(0);
    expect(clampOfflineProgress(Number.POSITIVE_INFINITY)).toBe(0);
    expect(clampOfflineProgress(-25)).toBe(0);
    expect(clampOfflineProgress(0)).toBe(0);
    expect(clampOfflineProgress(42.6)).toBe(43);
    expect(clampOfflineProgress(100)).toBe(100);
    expect(clampOfflineProgress(250)).toBe(100);
  });

  it("getItemOfflineInfo resolves from offlineDownloads map first and falls back to item fields", () => {
    const downloads = {
      "spotify:playlist:1": {
        uri: "spotify:playlist:1",
        name: "P1",
        type: "playlist" as const,
        offline_state: "downloading" as const,
        offline_progress: 120,
      },
    };
    expect(
      getItemOfflineInfo(
        { uri: "spotify:playlist:1", offline_state: "not_downloaded", offline_progress: 0 },
        downloads
      )
    ).toEqual({ state: "downloading", progress: 100 });

    expect(
      getItemOfflineInfo({ uri: "spotify:playlist:2", offline_state: "downloaded", offline_progress: 100 }, downloads)
    ).toEqual({ state: "downloaded", progress: 100 });

    expect(getItemOfflineInfo({ uri: "spotify:playlist:3" }, downloads)).toEqual({
      state: "not_downloaded",
      progress: 0,
    });
  });

  it("OfflineBadge renders downloaded checkmark, clamped downloading percentage, or null", () => {
    const dl = expandTree(OfflineBadge({ state: "downloaded", progress: 100 })) as VNode;
    expect(dl.props?.["aria-label"]).toBe("Downloaded for offline");
    expect(textOf(dl)).toContain("✓");

    const prog = expandTree(OfflineBadge({ state: "downloading", progress: -10 })) as VNode;
    expect(prog.props?.["aria-label"]).toBe("Downloading 0%");
    expect(textOf(prog)).toContain("↓ 0%");

    const progHigh = expandTree(OfflineBadge({ state: "downloading", progress: 150 })) as VNode;
    expect(progHigh.props?.["aria-label"]).toBe("Downloading 100%");
    expect(textOf(progHigh)).toContain("↓ 100%");

    expect(OfflineBadge({ state: "not_downloaded", progress: 0 })).toBeNull();
  });

  it("OfflineProgressBar clamps inner bar width to [0..100]%", () => {
    const barNeg = expandTree(OfflineProgressBar({ progress: -5 }));
    const innerNeg = findNodes(barNeg, (n) => n.type === "div" && (n.props?.style as any)?.height === "100%")[0];
    expect((innerNeg.props?.style as any).width).toBe("0%");

    const barMid = expandTree(OfflineProgressBar({ progress: 64.4 }));
    const innerMid = findNodes(barMid, (n) => n.type === "div" && (n.props?.style as any)?.height === "100%")[0];
    expect((innerMid.props?.style as any).width).toBe("64%");

    const barOver = expandTree(OfflineProgressBar({ progress: 180 }));
    const innerOver = findNodes(barOver, (n) => n.type === "div" && (n.props?.style as any)?.height === "100%")[0];
    expect((innerOver.props?.style as any).width).toBe("100%");
  });

  it("OfflineDownloadButton renders state labels and stops propagation on click", () => {
    const onClick = vi.fn();
    const stopPropagation = vi.fn();

    const idleBtn = expandTree(
      OfflineDownloadButton({ state: "not_downloaded", progress: 0, onClick })
    ) as VNode;
    expect(textOf(idleBtn)).toContain("Download for Offline");
    (idleBtn.props?.onClick as (e: any) => void)({ stopPropagation });
    expect(stopPropagation).toHaveBeenCalledTimes(1);
    expect(onClick).toHaveBeenCalledTimes(1);

    const dlBtn = expandTree(
      OfflineDownloadButton({ state: "downloading", progress: 73, onClick })
    ) as VNode;
    expect(textOf(dlBtn)).toContain("Downloading 73%");

    const doneBtn = expandTree(
      OfflineDownloadButton({ state: "downloaded", progress: 100, onClick })
    ) as VNode;
    expect(textOf(doneBtn)).toContain("Remove Download");
  });

  it("TravelModeBanner renders message and Exit Travel Mode button when callback is provided", () => {
    const onExitTravelMode = vi.fn();
    const banner = expandTree(
      TravelModeBanner({ message: "Custom Travel Message", onExitTravelMode })
    );
    expect(findNodes(banner, (n) => n.props?.["data-testid"] === "travel-mode-banner")).toHaveLength(1);
    expect(textOf(banner)).toContain("Custom Travel Message");

    const exitBtn = findNodes(
      banner,
      (n) => n.type === "DialogButton" && textOf(n).includes("Exit Travel Mode")
    )[0];
    expect(exitBtn).toBeDefined();
    (exitBtn.props?.onClick as () => void)();
    expect(onExitTravelMode).toHaveBeenCalledTimes(1);

    const defaultBanner = expandTree(TravelModeBanner({}));
    expect(textOf(defaultBanner)).toContain("Offline Travel Mode");
    expect(findNodes(defaultBanner, (n) => n.type === "DialogButton")).toHaveLength(0);
  });

  it("applies and clears focus ring on gamepad focus/blur and tolerates missing currentTarget", () => {
    const style = { outline: "" };
    const focusEvent = { currentTarget: { style } };

    const btn = expandTree(
      OfflineDownloadButton({ state: "not_downloaded", progress: 0, onClick: vi.fn() })
    ) as VNode;
    (btn.props?.onGamepadFocus as (e: unknown) => void)(focusEvent);
    expect(style.outline).toBe("var(--deckify-focus-ring, 2px solid #1DB954)");
    (btn.props?.onGamepadBlur as (e: unknown) => void)(focusEvent);
    expect(style.outline).toBe("");
    (btn.props?.onGamepadFocus as (e: unknown) => void)({});
    (btn.props?.onGamepadBlur as (e: unknown) => void)({});

    const banner = expandTree(TravelModeBanner({ onExitTravelMode: vi.fn() }));
    const exitBtn = findNodes(banner, (n) => n.type === "DialogButton")[0];
    (exitBtn.props?.onGamepadFocus as (e: unknown) => void)(focusEvent);
    expect(style.outline).toBe("var(--deckify-focus-ring, 2px solid #1DB954)");
    (exitBtn.props?.onGamepadBlur as (e: unknown) => void)(focusEvent);
    expect(style.outline).toBe("");
    (exitBtn.props?.onGamepadFocus as (e: unknown) => void)({});
    (exitBtn.props?.onGamepadBlur as (e: unknown) => void)({});
  });
});
