import React from "react";
import { describe, expect, it, vi } from "vitest";
import { render, fireEvent } from "@testing-library/react";
import { applyLyricsResponse, type LyricsSetters } from "./modalDataHelpers";
import { AppearanceHudCategory } from "../../features/settings/AppearanceHudCategory";
import type { StatusResponse } from "../../contracts/types";

vi.mock("@decky/api", () => ({
  callable: () => vi.fn(),
  addEventListener: vi.fn(),
  removeEventListener: vi.fn(),
}));

vi.mock("@decky/ui", () => ({
  Focusable: ({ children, ...rest }: React.HTMLAttributes<HTMLDivElement>) => <div {...rest}>{children}</div>,
  ToggleField: ({
    label,
    checked,
    onChange,
  }: {
    label: string;
    checked: boolean;
    onChange: (val: boolean) => void;
  }) => (
    <label>
      <span>{label}</span>
      <input
        type="checkbox"
        aria-label={label}
        checked={Boolean(checked)}
        onChange={(e) => onChange(e.target.checked)}
      />
    </label>
  ),
  SliderField: ({
    label,
    value,
    min,
    max,
    step,
    onChange,
  }: {
    label: string;
    value: number;
    min?: number;
    max?: number;
    step?: number;
    onChange: (val: number) => void;
  }) => (
    <label>
      <span>{label}</span>
      <input
        type="range"
        aria-label={label}
        value={value}
        min={min}
        max={max}
        step={step}
        onChange={(e) => onChange(Number(e.target.value))}
      />
    </label>
  ),
  DialogButton: ({ children, ...rest }: React.ButtonHTMLAttributes<HTMLButtonElement>) => (
    <button {...rest}>{children}</button>
  ),
}));

vi.mock("../../i18n", () => ({
  useTranslation: () => ({ t: (k: string) => k }),
}));

vi.mock("../../features/settings/StorageDashboardCard", () => ({
  CARD_STYLE: {},
}));

vi.mock("../../features/settings/settingsCards", () => ({
  TvSettingsCard: () => <div data-testid="tv-settings-card" />,
  EcoModeCard: () => <div data-testid="eco-mode-card" />,
  renderAccentThemeCard: () => <div data-testid="accent-theme-card" />,
  renderOverlayHudSettingsCard: () => <div data-testid="overlay-hud-card" />,
  firstDefined: (vals: unknown[], fallback: unknown) => vals.find((v) => v !== undefined && v !== null) ?? fallback,
  readBoolSetting: (
    ls: Record<string, unknown>,
    rs: Record<string, unknown> | undefined,
    key: string,
    def: boolean,
  ) => {
    if (key in ls && typeof ls[key] === "boolean") return ls[key] as boolean;
    if (rs && key in rs && typeof rs[key] === "boolean") return rs[key] as boolean;
    return def;
  },
  readNumSetting: (
    ls: Record<string, unknown>,
    rs: Record<string, unknown> | undefined,
    key: string,
    def: number,
  ) => {
    if (key in ls && typeof ls[key] === "number") return ls[key] as number;
    if (rs && key in rs && typeof rs[key] === "number") return rs[key] as number;
    return def;
  },
  readStrSetting: (
    ls: Record<string, unknown>,
    rs: Record<string, unknown> | undefined,
    key: string,
    def: string,
  ) => {
    if (key in ls && typeof ls[key] === "string") return ls[key] as string;
    if (rs && key in rs && typeof rs[key] === "string") return rs[key] as string;
    return def;
  },
}));

function makeSetters(): LyricsSetters {
  return {
    setLyricsSource: vi.fn(),
    setLyricsCached: vi.fn(),
    setSyncedLyrics: vi.fn(),
    setPlainLyrics: vi.fn(),
    setPlainRomanizedLines: vi.fn(),
    setKlyricRaw: vi.fn(),
    setTlyricRaw: vi.fn(),
    showToast: vi.fn(),
  };
}

describe("modalLyricsContext — applyLyricsResponse klyric/tlyric wiring", () => {
  it("stores klyric and tlyric on synced lyrics success", () => {
    const s = makeSetters();
    applyLyricsResponse(
      {
        ok: true,
        source: "NetEase",
        cached: false,
        synced_lyrics: "[00:01.00]Hello",
        klyric: "[1000,500](0,500)Hello",
        tlyric: "[00:01.00]Hola",
      },
      false,
      s,
    );
    expect(s.setLyricsSource).toHaveBeenCalledWith("NetEase");
    expect(s.setKlyricRaw).toHaveBeenCalledWith("[1000,500](0,500)Hello");
    expect(s.setTlyricRaw).toHaveBeenCalledWith("[00:01.00]Hola");
  });

  it("stores klyric and tlyric on plain lyrics success and null when omitted", () => {
    const s = makeSetters();
    applyLyricsResponse(
      {
        ok: true,
        source: "LRCLIB",
        plain_lyrics: "Plain line",
        tlyric: "[00:01.00]Line",
      },
      false,
      s,
    );
    expect(s.setPlainLyrics).toHaveBeenCalledWith("Plain line");
    expect(s.setKlyricRaw).toHaveBeenCalledWith(null);
    expect(s.setTlyricRaw).toHaveBeenCalledWith("[00:01.00]Line");
  });

  it("clears klyric and tlyric on failure when keepExistingOnFailure is false", () => {
    const s = makeSetters();
    applyLyricsResponse({ ok: false }, false, s);
    expect(s.setSyncedLyrics).toHaveBeenCalledWith([]);
    expect(s.setPlainLyrics).toHaveBeenCalledWith(null);
    expect(s.setKlyricRaw).toHaveBeenCalledWith(null);
    expect(s.setTlyricRaw).toHaveBeenCalledWith(null);
  });

  it("preserves existing klyric and tlyric when keepExistingOnFailure is true", () => {
    const s = makeSetters();
    applyLyricsResponse({ ok: false }, true, s);
    expect(s.setKlyricRaw).not.toHaveBeenCalled();
    expect(s.setTlyricRaw).not.toHaveBeenCalled();
    expect(s.showToast).toHaveBeenCalledWith("Offline or source unavailable — keeping cached lyrics.");
  });

  it("clears klyric and tlyric on empty ok response when keepExistingOnFailure is false", () => {
    const s = makeSetters();
    applyLyricsResponse({ ok: true, source: "Auto" }, false, s);
    expect(s.setKlyricRaw).toHaveBeenCalledWith(null);
    expect(s.setTlyricRaw).toHaveBeenCalledWith(null);
  });
});

describe("AppearanceHudCategory — Phase 55 lyrics & NetEase toggle defaults", () => {
  it("renders D-02/D-03 defaults and forwards toggle changes to onPhase21", () => {
    const onPhase21 = vi.fn();
    const status = { settings: {} } as unknown as StatusResponse;
    const controller = {
      localSettings: {},
      liveEcoStatus: null,
      effectiveFeatureStatuses: [],
      updateSetting: vi.fn(),
    } as unknown as Parameters<typeof AppearanceHudCategory>[0]["c"];

    const { getByLabelText } = render(
      <AppearanceHudCategory
        status={status}
        c={controller}
        showToast={vi.fn()}
        refreshStatus={vi.fn()}
        onSelectAccentTheme={vi.fn()}
        onPhase21={onPhase21}
      />,
    );

    const karaoke = getByLabelText("Enable Karaoke Word Sync by Default") as HTMLInputElement;
    const translation = getByLabelText("lyrics.translationDefaultLabel") as HTMLInputElement;
    const overlayTranslation = getByLabelText("Show Translated Lyrics in Overlay HUD") as HTMLInputElement;
    const netease = getByLabelText("Enable NetEase Lyrics Enrichment (Karaoke & Translation)") as HTMLInputElement;

    expect(karaoke.checked).toBe(true);
    expect(translation.checked).toBe(false);
    expect(overlayTranslation.checked).toBe(false);
    expect(netease.checked).toBe(false);

    fireEvent.click(karaoke);
    expect(onPhase21).toHaveBeenCalledWith("lyrics_karaoke_enabled", false);

    fireEvent.click(overlayTranslation);
    expect(onPhase21).toHaveBeenCalledWith("overlay_lyrics_translation_enabled", true);

    fireEvent.click(netease);
    expect(onPhase21).toHaveBeenCalledWith("netease_enrichment_enabled", true);
  });
});
