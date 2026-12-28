import { cloneElement, createElement, isValidElement, type ComponentType, type ReactElement, type ReactNode } from "react";
import { findInReactTree, getReactRoot } from "@decky/ui";

export interface SteamMenuEntry {
  id: string;
  label: string;
  route: string;
  icon: ReactElement;
  order: number;
  onSecondary?: () => void;
  secondaryLabel?: string;
}

interface State {
  entries: Map<string, SteamMenuEntry>;
  dispose?: () => void;
  timer?: ReturnType<typeof setInterval>;
  revision?: number;
}

interface MenuElementProps {
  route?: string;
  label?: string;
  icon?: ReactElement;
  children?: unknown;
  onFocus?: (...args: unknown[]) => void;
  onGamepadFocus?: (...args: unknown[]) => void;
}

interface MenuElement {
  key?: string | number | null;
  type?: ((...args: unknown[]) => unknown) | string;
  props?: MenuElementProps & { children?: MenuElement };
}

interface RenderOutput {
  props?: {
    children?: MenuElement & {
      props?: {
        children?: MenuElement[];
      };
    };
  };
}

interface FiberNode {
  memoizedProps?: { navID?: string };
  return?: {
    type?: (...args: unknown[]) => unknown;
    alternate?: { type?: (...args: unknown[]) => unknown } | null;
  };
}

declare global {
  interface Window {
    __deckifySteamMenuV1?: State;
  }
}

const REVISION = 1;
const KEY = "__deckifySteamMenuV1";
const state = (): State => (window[KEY] ||= { entries: new Map() });

function ownedItem(item: unknown): boolean {
  const el = item as MenuElement | null | undefined;
  const key = String(el?.key || "");
  return (
    key.startsWith("deckify-menu:") ||
    (key === "deckify" && el?.props?.route === "/deckify")
  );
}

function isMenuItem(e: unknown): e is MenuElement {
  const el = e as MenuElement | null | undefined;
  return Boolean(
    el?.props?.label &&
    (el.props.onFocus || el.props.onGamepadFocus) &&
    el.props.route
  );
}

export function getMenuPosition(): number {
  let raw: string | null;
  try {
    raw = localStorage.getItem("DECKIFY_MENU_POSITION");
  } catch (err) {
    console.debug("[Deckify Steam Menu] localStorage unavailable:", err);
    return 3;
  }
  if (raw === null || raw.trim() === "") return 3;
  const position = Number(raw);
  if (!Number.isFinite(position)) return 3;
  const intPos = Math.trunc(position);
  return intPos < 1 || intPos > 9 ? 3 : intPos;
}

export function setMenuPosition(pos: number): number {
  const numeric = Number(pos);
  const clamped = !Number.isFinite(numeric)
    ? 3
    : Math.min(9, Math.max(1, Math.trunc(numeric)));
  try {
    localStorage.setItem("DECKIFY_MENU_POSITION", String(clamped));
  } catch (err) {
    console.debug("[Deckify Steam Menu] localStorage write failed:", err);
  }
  return clamped;
}

function replaceArrayInTree(
  node: unknown,
  target: MenuElement[],
  replacement: MenuElement[],
  visited = new Set<object>(),
): { node: unknown; replaced: boolean } {
  if (node === target) return { node: replacement, replaced: true };
  if (!node || typeof node !== "object" || visited.has(node)) {
    return { node, replaced: false };
  }
  visited.add(node);

  if (Array.isArray(node)) {
    let changed = false;
    const next = node.map((child) => {
      const res = replaceArrayInTree(child, target, replacement, visited);
      if (res.replaced) changed = true;
      return res.node;
    });
    return changed ? { node: next, replaced: true } : { node, replaced: false };
  }

  const props = (node as { props?: Record<string, unknown> }).props;
  if (props && typeof props === "object" && "children" in props) {
    const res = replaceArrayInTree(props.children, target, replacement, visited);
    if (res.replaced) {
      return {
        node: isValidElement(node)
          ? cloneElement(node as ReactElement<Record<string, unknown>>, undefined, res.node as ReactNode)
          : { ...(node as Record<string, unknown>), props: { ...props, children: res.node } },
        replaced: true,
      };
    }
  }
  return { node, replaced: false };
}

function injectMenuItems(output: unknown, s: State): unknown {
  const items = findInReactTree(
    output,
    (n: unknown) => Array.isArray(n) && n.some(isMenuItem)
  ) as MenuElement[] | null;
  if (!Array.isArray(items)) return output;

  const nextItems = items.filter((item) => !ownedItem(item));

  const template = nextItems.find(isMenuItem);
  if (!template?.type || !template.props) return output;

  const entries = [...s.entries.values()].sort(
    (a, b) => a.order - b.order || a.id.localeCompare(b.id)
  );
  const position = getMenuPosition();
  const indexes = nextItems.flatMap((e, i) => (isMenuItem(e) ? [i] : []));
  const index =
    position === 9
      ? indexes[indexes.length - 1] + 1
      : indexes[position - 1] ?? indexes[indexes.length - 1] + 1;

  nextItems.splice(
    index,
    0,
    ...entries.map((entry) =>
      createElement(template.type as string, {
        key: "deckify-menu:" + entry.id,
        route: entry.route,
        label: entry.label,
        ...(template.props?.onGamepadFocus
          ? { onGamepadFocus: template.props.onGamepadFocus }
          : { onFocus: template.props?.onFocus }),
        ...(entry.onSecondary
          ? {
              onSecondaryActionDescription: entry.secondaryLabel || "Change Position",
              onSecondaryButton: entry.onSecondary,
            }
          : {}),
        ...(template.props?.icon
          ? { icon: entry.icon }
          : { children: entry.icon }),
      }) as MenuElement
    )
  );
  // Return a cloned element tree without mutating the original items array in-place (FE-CORE-12)
  const replaced = replaceArrayInTree(output, items, nextItems);
  return replaced.replaced ? replaced.node : output;
}

function cloneWithInnerWrapper(params: {
  result: RenderOutput;
  middle: MenuElement;
  childrenArr: MenuElement[];
  element: MenuElement;
  innerWrapper: (...args: unknown[]) => unknown;
}): RenderOutput {
  const { result, middle, childrenArr, element, innerWrapper } = params;
  const clonedElement = isValidElement(element)
    ? createElement(
        // Boundary cast: Decky fiber component wrapper is typed as (...args: unknown[]) => unknown.
        innerWrapper as unknown as ComponentType<Record<string, unknown>>,
        {
          ...(element.props as Record<string, unknown>),
          ...(element.key != null ? { key: element.key } : {}),
        },
      )
    : ({ ...element, type: innerWrapper } as MenuElement);
  // Boundary cast: cloning Decky MenuElement array back into ReactNode[] tree slot.
  const nextChildren = [...childrenArr] as unknown as ReactNode[];
  // Boundary cast: cloned ReactElement/MenuElement placed back into ReactNode children array.
  nextChildren[0] = clonedElement as unknown as ReactNode;
  const nextMiddle = isValidElement(middle)
    ? cloneElement(middle as ReactElement<Record<string, unknown>>, undefined, nextChildren)
    : { ...middle, props: { ...middle.props, children: nextChildren } };
  return isValidElement(result)
    ? cloneElement(
        result as ReactElement<Record<string, unknown>>,
        undefined,
        // Boundary cast: cloned middle MenuElement/ReactElement passed back as ReactNode child.
        nextMiddle as unknown as ReactNode,
      )
    : ({ ...result, props: { ...result.props, children: nextMiddle } } as RenderOutput);
}

function patchRenderResult(
  result: RenderOutput | null | undefined,
  stateRef: State,
  hooks: {
    getInnerOriginal: () => ((...args: unknown[]) => unknown) | undefined;
    setInnerOriginal: (fn: (...args: unknown[]) => unknown) => void;
    getInnerWrapper: () => ((...args: unknown[]) => unknown) | undefined;
    setInnerWrapper: (fn: (...args: unknown[]) => unknown) => void;
    isDisposed: () => boolean;
  },
): RenderOutput | null | undefined {
  const middle = result?.props?.children;
  const childrenArr = middle?.props?.children;
  const element = Array.isArray(childrenArr) ? childrenArr[0] : undefined;
  if (!result || !middle || !Array.isArray(childrenArr) || !element?.type || typeof element.type !== "function") {
    return result;
  }
  let innerWrapper = hooks.getInnerWrapper();
  if (!innerWrapper) {
    const innerOriginal = element.type;
    hooks.setInnerOriginal(innerOriginal);
    innerWrapper = function (this: unknown, ...innerArgs: unknown[]) {
      const innerOut = innerOriginal.apply(this, innerArgs);
      if (hooks.isDisposed()) return innerOut;
      try {
        return injectMenuItems(innerOut, stateRef);
      } catch (err) {
        console.debug("[Deckify Steam Menu] inject error:", err);
        return innerOut;
      }
    };
    hooks.setInnerWrapper(innerWrapper);
  }
  return element.type === hooks.getInnerOriginal()
    ? cloneWithInnerWrapper({ result, middle, childrenArr, element, innerWrapper })
    : result;
}

function install(s: State): boolean {
  const root = document.getElementById("root");
  if (!root) return false;
  const node = findInReactTree(
    getReactRoot(root),
    (n: unknown) => (n as FiberNode | null)?.memoizedProps?.navID === "MainNavMenuContainer"
  ) as FiberNode | null;
  if (!node?.return?.type || typeof node.return.type !== "function") return false;
  const parent = node.return;
  const original: (...args: unknown[]) => unknown = node.return.type;
  let innerOriginal: ((...args: unknown[]) => unknown) | undefined;
  let innerWrapper: ((...args: unknown[]) => unknown) | undefined;
  let disposed = false;

  const wrapper = function (this: unknown, ...args: unknown[]) {
    const result = original.apply(this, args) as RenderOutput | null | undefined;
    if (disposed) return result;
    try {
      return patchRenderResult(result, s, {
        getInnerOriginal: () => innerOriginal,
        setInnerOriginal: (fn) => { innerOriginal = fn; },
        getInnerWrapper: () => innerWrapper,
        setInnerWrapper: (fn) => { innerWrapper = fn; },
        isDisposed: () => disposed,
      });
    } catch (err) {
      console.debug("[Deckify Steam Menu] wrapper error:", err);
      return result;
    }
  };

  parent.type = wrapper;
  if (parent.alternate) parent.alternate.type = wrapper;

  s.dispose = () => {
    disposed = true;
    if (parent.type === wrapper) parent.type = original;
    if (parent.alternate?.type === wrapper) parent.alternate.type = original;
  };

  return true;
}

export function registerSteamMenu(entry: SteamMenuEntry): () => void {
  const s = state();
  if (s.revision !== REVISION) {
    clearInterval(s.timer);
    s.timer = undefined;
    s.dispose?.();
    s.dispose = undefined;
    s.entries.clear();
    s.revision = REVISION;
  }
  s.entries.set(entry.id, entry);
  if (!s.dispose && !s.timer) {
    let attempts = 0;
    const attempt = () => {
      try {
        if (install(s)) {
          clearInterval(s.timer);
          s.timer = undefined;
          return;
        }
      } catch (error) {
        console.debug("[Deckify Steam Menu] integration unavailable:", error);
      }
      if (++attempts >= 30) {
        clearInterval(s.timer);
        s.timer = undefined;
      }
    };
    s.timer = setInterval(attempt, 2000);
    attempt();
  }

  return () => {
    if (s.entries.get(entry.id) !== entry) return;
    s.entries.delete(entry.id);
    if (s.entries.size) return;
    clearInterval(s.timer);
    s.timer = undefined;
    s.dispose?.();
    s.dispose = undefined;
  };
}
