import { act, render, renderHook, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { EngineSettings, ResilienceStatusInfo } from "../../contracts/types";

const mocks = vi.hoisted(() => ({
  listeners: new Map<string, Array<(payload: unknown) => void>>(),
  toast: vi.fn(),
  getDuckingState: vi.fn(),
  setSetting: vi.fn().mockResolvedValue({ ok: true }),
  overlayMeta: {} as { options?: string[]; default?: string },
}));

vi.mock("@decky/api", () => ({
  callable: () => vi.fn().mockResolvedValue({ ok: true }),
  addEventListener: vi.fn((event: string, cb: (payload: unknown) => void) => {
    const list = mocks.listeners.get(event) ?? [];
    list.push(cb);
    mocks.listeners.set(event, list);
    return cb;
  }),
  removeEventListener: vi.fn((event: string, cb: (payload: unknown) => void) => {
    const list = mocks.listeners.get(event) ?? [];
    mocks.listeners.set(
      event,
      list.filter((fn) => fn !== cb),
    );
  }),
  toaster: { toast: (...args: unknown[]) => mocks.toast(...args) },
}));

vi.mock("@decky/ui", async () => {
  const { createDeckyUiMock } = await import("../../test/deckyUiMock");
  return createDeckyUiMock();
});

vi.mock("qrcode.react", () => ({
  QRCodeSVG: ({ value }: { value: string }) => <div data-testid="mock-qr">{value}</div>,
}));

vi.mock("../../contracts/settingsMeta", () => ({
  SETTINGS_META: new Proxy(
    {},
    {
      get(_target, prop) {
        if (prop === "overlay.overlay_position") {
          return mocks.overlayMeta;
        }
        return undefined;
      },
    },
  ),
}));

vi.mock("../../core/pluginRuntime", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../core/pluginRuntime")>();
  return {
    ...actual,
    backendGetDuckingState: () => mocks.getDuckingState(),
    backendSetSetting: (...args: unknown[]) => mocks.setSetting(...args),
  };
});

import {
  QamAuthAndAlerts,
  QamOverlayControls,
  useQamEventSubscriptions,
} from "./QamQrLoginPanel";

function emit(event: string, payload?: unknown) {
  for (const fn of mocks.listeners.get(event) ?? []) {
    fn(payload);
  }
}

function makeHandlers(dockEnabled?: boolean, resilienceEnabled?: boolean) {
  return {
    setIsDucked: vi.fn(),
    setHasGameOverride: vi.fn(),
    setEffectiveVolume: vi.fn(),
    setActiveGameAppId: vi.fn(),
    setIsPlaying: vi.fn(),
    setServerPositionMs: vi.fn(),
    setDurationMs: vi.fn(),
    setVolume: vi.fn(),
    setTrackMeta: vi.fn(),
    setIsLiked: vi.fn(),
    setResilienceStatus: vi.fn(),
    setEcoStatus: vi.fn(),
    setPlaybackSpeed: vi.fn(),
    setTravelModeEnabled: vi.fn(),
    setOutboxPendingCount: vi.fn(),
    setOutboxFailedCount: vi.fn(),
    dockToastEnabledRef: { current: dockEnabled },
    resilienceToastEnabledRef: { current: resilienceEnabled },
  };
}

function makeSettings(overrides: Partial<EngineSettings> = {}): EngineSettings {
  return {
    overlay_enabled: true,
    overlay_position: "",
    overlay_autohide: false,
    overlay_autohide_duration_s: 6,
    overlay_show_progress: true,
    overlay_lyrics_enabled: false,
    ...overrides,
  } as EngineSettings;
}

describe("QamQrLoginPanel sniper (R23)", () => {
  beforeEach(() => {
    mocks.listeners.clear();
    mocks.toast.mockReset();
    mocks.getDuckingState.mockReset().mockResolvedValue(null);
    mocks.setSetting.mockReset().mockResolvedValue({ ok: true });
    mocks.overlayMeta = {};
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("uses fallback overlay positions, default top-right, and empty selectedOption fallback", () => {
    mocks.overlayMeta = { options: undefined, default: "" };
    render(<QamOverlayControls settings={makeSettings({ overlay_position: "" as EngineSettings["overlay_position"] })} setSettings={vi.fn()} />);

    const select = screen.getByLabelText("Overlay Position") as HTMLSelectElement;
    expect(select.value).toBe("top-right");
    const labels = [...select.options].map((o) => o.textContent);
    expect(labels).toEqual(["Top Left", "Top Right", "Bottom Left", "Bottom Right"]);
  });

  it("falls back to raw option key when overlay position has no friendly label", () => {
    mocks.overlayMeta = { options: ["custom-center"], default: "custom-center" };
    render(<QamOverlayControls settings={makeSettings({ overlay_position: "custom-center" as EngineSettings["overlay_position"] })} setSettings={vi.fn()} />);

    const select = screen.getByLabelText("Overlay Position") as HTMLSelectElement;
    expect(select.options[0]?.textContent).toBe("custom-center");
  });

  it("renders held bookmark description without artist suffix when artist is absent", () => {
    const resilienceStatus: ResilienceStatusInfo = {
      held_bookmark: { track_name: "Solo Track", uri: "spotify:track:1", position_ms: 0 },
    } as unknown as ResilienceStatusInfo;

    render(
      <QamAuthAndAlerts
        authenticated
        needsReauth={false}
        qrUrl={null}
        onStartLogin={vi.fn()}
        pendingClientId={null}
        onConfirmPendingClientId={vi.fn()}
        onRejectPendingClientId={vi.fn()}
        resilienceStatus={resilienceStatus}
        resiliencePromptHeldEnabled
        onRestoreBookmark={vi.fn()}
        ecoSleepVisible={false}
        onWakeAndPlay={vi.fn()}
      />,
    );

    const btn = screen.getByRole("button", { name: "Resume Bookmark" });
    expect(btn.getAttribute("description")).toBe("Solo Track");
  });

  it("covers event subscription guard/false branches cleanly", async () => {
    const handlers = makeHandlers(true, true);
    const { unmount } = renderHook(() => useQamEventSubscriptions(handlers));
    await act(async () => {
      await Promise.resolve();
    });

    act(() => {
      emit("ducking_state_changed", undefined);
      emit("ducking_state_changed", { is_ducked: true, has_game_override: false });
      emit("librespot_event", undefined);
      emit("librespot_event", { event: "volume_changed" });
      emit("track_metadata", null);
      emit("track_metadata", { title: "T" });
      emit("playback_speed_changed", undefined);
      emit("travel_mode_changed", undefined);
      emit("soundtrack_prompt_switch", undefined);
      emit("dock_audio_switched", { action: "unknown", sink_label: "HDMI" });
      emit("dock_audio_switched", undefined);
      emit("resilience_status", null);
      emit("eco_status_changed", null);
      emit("session_restored", undefined);
      emit("session_restored", { track_name: "Only Title" });
      emit("offline_outbox_ready", null);
      emit("offline_outbox_updated", { pending_count: 1 });
      emit("offline_outbox_updated", { failed_count: 2 });
    });

    expect(handlers.setIsDucked).toHaveBeenCalledWith(true);
    expect(handlers.setEffectiveVolume).not.toHaveBeenCalled();
    expect(handlers.setIsPlaying).not.toHaveBeenCalled();
    expect(handlers.setDurationMs).not.toHaveBeenCalled();
    expect(handlers.setIsLiked).not.toHaveBeenCalled();
    expect(handlers.setOutboxPendingCount).toHaveBeenCalledWith(1);
    expect(handlers.setOutboxFailedCount).toHaveBeenCalledWith(2);
    expect(mocks.toast).toHaveBeenCalledWith(
      expect.objectContaining({ body: "Resumed Only Title" }),
    );
    expect(mocks.toast).toHaveBeenCalledWith(
      expect.objectContaining({ body: "Soundtrack ready. Open Deckify to switch." }),
    );

    unmount();
  });
});
