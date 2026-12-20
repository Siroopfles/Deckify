import { describe, expect, it, vi } from "vitest";

vi.mock("react/jsx-dev-runtime", () => ({
  Fragment: "Fragment",
  jsxDEV: (type: unknown, props: Record<string, unknown>, key: unknown) => ({
    type,
    props: { ...props, ...(key !== undefined ? { key } : {}) },
  }),
}));

vi.mock("react/jsx-runtime", () => ({
  Fragment: "Fragment",
  jsx: (type: unknown, props: Record<string, unknown>, key: unknown) => ({
    type,
    props: { ...props, ...(key !== undefined ? { key } : {}) },
  }),
  jsxs: (type: unknown, props: Record<string, unknown>, key: unknown) => ({
    type,
    props: { ...props, ...(key !== undefined ? { key } : {}) },
  }),
}));

vi.mock("react", () => ({
  useState: (init: unknown) => [typeof init === "function" ? (init as () => unknown)() : init, vi.fn()],
  useEffect: vi.fn(),
  useMemo: (fn: () => unknown) => fn(),
  useRef: (init: unknown) => ({ current: init }),
  useCallback: (fn: unknown) => fn,
}));

vi.mock("react-icons/fa", () => {
  const Icon = () => ({ type: "Icon", props: {} });
  return {
    FaCheckCircle: Icon,
    FaCheckSquare: Icon,
    FaExclamationTriangle: Icon,
    FaRegSquare: Icon,
  };
});

vi.mock("@decky/api", () => ({
  toaster: { toast: vi.fn() },
}));

vi.mock("@decky/ui", () => ({
  Focusable: ({ children, ...props }: Record<string, unknown>) => ({
    type: "Focusable",
    props: { children, ...props },
  }),
}));

vi.mock("../../core/rpcClient", () => ({
  rpcClient: {
    scanPlaylistIssues: vi.fn(),
    cleanPlaylistTracks: vi.fn(),
    undoPlaylistClean: vi.fn(),
  },
}));

vi.mock("../../i18n", () => ({
  useTranslation: () => ({ t: (k: string) => k }),
}));

vi.mock("../../shared/components/InteractiveRow", () => ({
  InteractiveRow: ({ children, ...props }: Record<string, unknown>) => ({
    type: "InteractiveRow",
    props: { children, ...props },
  }),
}));

import {
  collectSelectedCleanerItems,
  normalizeDeadTracks,
  normalizeDuplicates,
  parseValidPosition,
} from "./PlaylistCleanerModal";

describe("PlaylistCleanerModal position validation & deduplication (FE-FEAT-01)", () => {
  it("parseValidPosition accepts only non-negative integers", () => {
    expect(parseValidPosition(0)).toBe(0);
    expect(parseValidPosition(12)).toBe(12);
    expect(parseValidPosition(undefined)).toBeNull();
    expect(parseValidPosition(null)).toBeNull();
    expect(parseValidPosition(-1)).toBeNull();
    expect(parseValidPosition(1.5)).toBeNull();
    expect(parseValidPosition(Number.NaN)).toBeNull();
    expect(parseValidPosition(Number.POSITIVE_INFINITY)).toBeNull();
    expect(parseValidPosition("0")).toBeNull();
  });

  it("normalizeDuplicates rejects missing/invalid positions instead of defaulting to 0", () => {
    const res = normalizeDuplicates([
      { uri: "spotify:track:missing-pos", name: "No pos" },
      { uri: "spotify:track:null-pos", name: "Null pos", position: null },
      { uri: "spotify:track:neg-pos", name: "Neg pos", position: -3 },
      { uri: "spotify:track:float-pos", name: "Float pos", position: 2.5 },
      { uri: "spotify:track:str-pos", name: "String pos", position: "4" },
      { uri: "spotify:track:valid-0", name: "Valid 0", position: 0, keep_position: -1 },
      { uri: "spotify:track:valid-5", name: "Valid 5", position: 5, keep_position: 1 },
    ]);

    expect(res).toHaveLength(2);
    expect(res[0]).toMatchObject({ uri: "spotify:track:valid-0", position: 0, keep_position: undefined });
    expect(res[1]).toMatchObject({ uri: "spotify:track:valid-5", position: 5, keep_position: 1 });
  });

  it("normalizeDeadTracks rejects missing/invalid positions and starts unchecked", () => {
    const res = normalizeDeadTracks([
      { uri: "spotify:track:dead-missing", name: "Missing" },
      { uri: "spotify:track:dead-neg", name: "Neg", position: -1 },
      { uri: "spotify:track:dead-nan", name: "NaN", position: Number.NaN },
      { uri: "spotify:track:dead-valid", name: "Valid", position: 3, selected: true },
    ]);

    expect(res).toHaveLength(1);
    expect(res[0]).toMatchObject({ uri: "spotify:track:dead-valid", position: 3, selected: false });
  });

  it("collectSelectedCleanerItems deduplicates by position:uri and excludes local tracks", () => {
    const duplicates = normalizeDuplicates([
      { uri: "spotify:track:a", name: "A", position: 2 },
      { uri: "spotify:track:a", name: "A dup", position: 2 },
      { uri: "spotify:track:a", name: "A later", position: 7 },
    ]);
    const deadTracks = normalizeDeadTracks([
      { uri: "spotify:track:a", name: "A dead same pos", position: 2, is_local: false },
      { uri: "spotify:track:local", name: "Local", position: 4, is_local: true },
      { uri: "spotify:track:b", name: "B dead", position: 9, is_local: false },
    ]);

    const selectedDupKeys = new Set(["2:spotify:track:a", "7:spotify:track:a"]);
    const selectedDeadKeys = new Set(["2:spotify:track:a", "4:spotify:track:local", "9:spotify:track:b"]);

    const selected = collectSelectedCleanerItems(duplicates, deadTracks, selectedDupKeys, selectedDeadKeys);
    expect(selected).toEqual([
      { uri: "spotify:track:a", position: 2 },
      { uri: "spotify:track:a", position: 7 },
      { uri: "spotify:track:b", position: 9 },
    ]);
  });
});
