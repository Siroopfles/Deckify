import { describe, it, expect, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";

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

import {
  SkeletonRow,
  SkeletonCard,
  SkeletonLyrics,
  SkeletonList,
} from "./SkeletonLoader";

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

describe("SkeletonLoader primitives", () => {
  it("SkeletonRow renders fixed 56px height with CSS pulse animation (D-07)", () => {
    const tree = SkeletonRow({}) as any;
    expect(tree.props["data-testid"]).toBe("skeleton-row");
    expect(tree.props.style.height).toBe(56);
    expect(tree.props.style.borderRadius).toBe(6);
    expect(tree.props.style.background).toBe("var(--deckify-surface, #1A222C)");
    expect(tree.props.style.animation).toContain("deckify-skeleton-pulse");
  });

  it("SkeletonCard renders fixed 1:1 aspect ratio with CSS pulse animation (D-07)", () => {
    const tree = SkeletonCard({}) as any;
    expect(tree.props["data-testid"]).toBe("skeleton-card");
    expect(tree.props.style.aspectRatio).toBe("1 / 1");
    expect(tree.props.style.width).toBe("100%");
    expect(tree.props.style.animation).toContain("deckify-skeleton-pulse");
  });

  it("SkeletonLyrics renders 4 fixed-height lyric bar placeholders (D-07)", () => {
    const tree = SkeletonLyrics({}) as any;
    expect(tree.props["data-testid"]).toBe("skeleton-lyrics");
    const lines = findNodes(
      tree,
      (n) => n.props?.["data-testid"] === "skeleton-lyric-line",
    );
    expect(lines).toHaveLength(4);
    for (const line of lines) {
      expect(line.props.style.height).toBe(20);
      expect(line.props.style.animation).toContain("deckify-skeleton-pulse");
    }
  });

  it("SkeletonList renders 8 SkeletonRow items by default", () => {
    const tree = SkeletonList({}) as any;
    expect(tree.props["data-testid"]).toBe("skeleton-list");
    const rows = findNodes(tree, (n) => n.type === SkeletonRow);
    expect(rows).toHaveLength(8);
  });

  it("never imports or uses Steam Spinner component (D-07)", () => {
    const source = fs.readFileSync(
      path.resolve(process.cwd(), "src/shared/components/SkeletonLoader.tsx"),
      "utf8",
    );
    expect(source).not.toMatch(/\bSpinner\b/);
  });
});
