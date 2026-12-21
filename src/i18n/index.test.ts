import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { act, renderHook } from "@testing-library/react";

import { clearLoadedLocales, setUiLanguage, useTranslation } from "./index";

describe("useTranslation reference stability (SH-02)", () => {
  beforeEach(() => {
    clearLoadedLocales();
    setUiLanguage("en");
  });

  afterEach(() => {
    setUiLanguage("auto");
    clearLoadedLocales();
  });

  it("returns referentially identical t, formatPlural, and container object across re-renders when locale is unchanged", () => {
    const { result, rerender } = renderHook(() => useTranslation());
    const first = result.current;

    rerender();
    const second = result.current;

    expect(second.t).toBe(first.t);
    expect(second.formatPlural).toBe(first.formatPlural);
    expect(second).toBe(first);
    expect(second.setUiLanguage).toBe(first.setUiLanguage);
  });

  it("updates t, formatPlural, and container object references when locale changes", () => {
    const { result } = renderHook(() => useTranslation());
    const enResult = result.current;

    act(() => {
      setUiLanguage("nl");
    });

    const nlResult = result.current;
    expect(nlResult.locale).toBe("nl");
    expect(nlResult.t).not.toBe(enResult.t);
    expect(nlResult.formatPlural).not.toBe(enResult.formatPlural);
    expect(nlResult).not.toBe(enResult);
  });
});
