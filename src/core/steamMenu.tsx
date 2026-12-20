import { createElement, type ReactElement } from "react";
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
    children?: {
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

const REVISION = 1;
const KEY = "__deckifySteamMenuV1";
const state = (): State => {
  const win = window as unknown as Record<string, State | undefined>;
  return (win[KEY] ||= { entries: new Map() });
};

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

function injectMenuItems(output: unknown, s: State, arrays: Set<MenuElement[]>): unknown {
  const items = findInReactTree(
    output,
    (n: unknown) => Array.isArray(n) && n.some(isMenuItem)
  ) as MenuElement[] | null;
  if (!Array.isArray(items)) return output;

  arrays.add(items);
  if (arrays.size > 32) {
    const oldest = arrays.values().next().value;
    if (oldest) arrays.delete(oldest);
  }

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
  // Clone without mutating the original items array in-place (FE-CORE-12)
  items.length = 0;
  items.push(...nextItems);
  return output;
}

function install(s: State): boolean {
  const root = document.getElementById("root");
  if (!root) return false;
  const node = findInReactTree(
    getReactRoot(root as unknown as HTMLElement),
    (n: unknown) => (n as FiberNode | null)?.memoizedProps?.navID === "MainNavMenuContainer"
  ) as FiberNode | null;
  if (!node?.return?.type || typeof node.return.type !== "function") return false;
  const parent = node.return;
  const original: (...args: unknown[]) => unknown = node.return.type;
  let innerOriginal: ((...args: unknown[]) => unknown) | undefined;
  let innerWrapper: ((...args: unknown[]) => unknown) | undefined;
  const elements = new Set<MenuElement>();
  const arrays = new Set<MenuElement[]>();
  let disposed = false;

  const wrapper = function (this: unknown, ...args: unknown[]) {
    const result = original.apply(this, args) as RenderOutput | null | undefined;
    if (disposed) return result;
    try {
      const element = result?.props?.children?.props?.children?.[0];
      if (!element?.type || typeof element.type !== "function") return result;

      if (!innerWrapper) {
        innerOriginal = element.type;
        innerWrapper = function (this: unknown, ...innerArgs: unknown[]) {
          const innerOut = innerOriginal?.apply(this, innerArgs);
          if (disposed) return innerOut;
          try {
            return injectMenuItems(innerOut, s, arrays);
          } catch (err) {
            console.debug("[Deckify Steam Menu] inject error:", err);
            return innerOut;
          }
        };
      }

      if (element.type === innerOriginal) {
        element.type = innerWrapper;
        elements.add(element);
        if (elements.size > 32) {
          const oldest = elements.values().next().value;
          if (oldest) elements.delete(oldest);
        }
      }
      return result;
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
    for (const el of elements) {
      if (el.type === innerWrapper) el.type = innerOriginal;
    }
    elements.clear();
    for (const items of arrays) {
      for (let i = items.length - 1; i >= 0; i--) {
        if (ownedItem(items[i])) items.splice(i, 1);
      }
    }
    arrays.clear();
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
