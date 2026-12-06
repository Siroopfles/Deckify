import { describe, it, expect, vi } from "vitest";

vi.mock("@decky/ui", () => ({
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

import { Focusable } from "@decky/ui";
import {
  ActionLegendBar,
  type ActionLegendItem,
  type ControllerButton,
} from "./ActionLegendBar";

function findNodes(
  tree: any,
  predicate: (node: any) => boolean,
  results: any[] = [],
): any[] {
  if (!tree) return results;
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

describe("ActionLegendBar", () => {
  it("renders null when items array is empty", () => {
    const tree = ActionLegendBar({ items: [] } as any);
    expect(tree).toBeNull();
  });

  it("renders all supported controller button glyphs inside a flow-children='horizontal' container", () => {
    const buttons: ControllerButton[] = ["A", "B", "X", "Y", "LB", "RB", "L2", "R2"];
    const items: ActionLegendItem[] = buttons.map((button) => ({
      button,
      label: `Action ${button}`,
    }));

    const tree = ActionLegendBar({ items }) as any;
    expect(tree).not.toBeNull();
    expect(tree.type).toBe(Focusable);
    expect(tree.props["flow-children"]).toBe("horizontal");
    expect(tree.props["flow-children"]).not.toBe("row");

    for (const button of buttons) {
      const badge = findNodes(
        tree,
        (n) => n.props?.["data-testid"] === `legend-button-${button}`,
      );
      expect(badge).toHaveLength(1);
      expect(getAllText(badge[0])).toEqual([button]);
      expect(badge[0].props.style).toMatchObject({
        color: "var(--deckify-text, #FFFFFF)",
        border: "1px solid var(--deckify-surface-hover, rgba(255,255,255,0.2))",
        borderRadius: 4,
        padding: "2px 6px",
      });
    }

    const texts = getAllText(tree);
    for (const button of buttons) {
      expect(texts).toContain(`Action ${button}`);
    }
  });

  it("uses semantic CSS tokens for surface, muted text, and responsive scale", () => {
    const tree = ActionLegendBar({
      items: [
        { button: "A", label: "Play" },
        { button: "B", label: "Back" },
      ],
    }) as any;

    expect(tree.props.style).toMatchObject({
      background: "var(--deckify-surface, #1A222C)",
      color: "var(--deckify-text-muted, #B8BCBF)",
      fontSize: "calc(12px * var(--deckify-scale, 1))",
      padding: "8px 16px",
      gap: 16,
      flexWrap: "wrap",
    });
  });
});
