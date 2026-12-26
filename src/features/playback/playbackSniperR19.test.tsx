import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type {
  DevicesResponse,
  SpotifyDevice,
  StatusResponse,
  TrackItem,
  TrackMeta,
} from "../../contracts/types";
import { setUiLanguage } from "../../i18n";

const seekFocusableHandlers = vi.hoisted(() => ({
  onActivate: undefined as undefined | (() => void),
  onCancelButton: undefined as undefined | ((e: Record<string, unknown>) => void),
  onGamepadDirection: undefined as undefined | ((e: Record<string, unknown>) => boolean),
}));

vi.mock("@decky/ui", async () => {
  const { createDeckyUiMock } = await import("../../test/deckyUiMock");
  const mock = createDeckyUiMock();
  const BaseFocusable = mock.Focusable as React.ComponentType<Record<string, unknown>>;
  return {
    ...mock,
    GamepadButton: { DIR_UP: 9, DIR_DOWN: 10, DIR_LEFT: 11, DIR_RIGHT: 12 },
    Focusable: (props: Record<string, unknown>) => {
      if (props["aria-label"] === "Seek Playback") {
        seekFocusableHandlers.onActivate = props.onActivate as undefined | (() => void);
        seekFocusableHandlers.onCancelButton = props.onCancelButton as
          | undefined
          | ((e: Record<string, unknown>) => void);
        seekFocusableHandlers.onGamepadDirection = props.onGamepadDirection as
          | undefined
          | ((e: Record<string, unknown>) => boolean);
      }
      return <BaseFocusable {...props} />;
    },
    Dropdown: (props: {
      rgOptions?: { data: unknown; label?: string }[];
      onChange?: (opt: { data: unknown }) => void;
      disabled?: boolean;
      selectedOption?: unknown;
    }) => (
      <select
        data-testid="mock-dropdown"
        disabled={props.disabled}
        value={String(props.selectedOption ?? "")}
        onChange={(e) => {
          props.onChange?.({ data: Number(e.target.value) });
        }}
      >
        {(props.rgOptions ?? []).map((o) => (
          <option key={String(o.data)} value={String(o.data)}>
            {o.label ?? String(o.data)}
          </option>
        ))}
      </select>
    ),
    SliderField: (props: {
      label?: string;
      value?: number;
      min?: number;
      max?: number;
      onChange?: (val: number) => void;
    }) => (
      <label>
        <span>{props.label}</span>
        <input
          data-testid="mock-slider"
          type="range"
          min={props.min ?? 0}
          max={props.max ?? 100}
          value={props.value ?? 0}
          onChange={(e) => props.onChange?.(Number(e.target.value))}
        />
      </label>
    ),
  };
});

vi.mock("@decky/api", () => ({
  addEventListener: vi.fn(),
  removeEventListener: vi.fn(),
  toaster: { toast: vi.fn() },
  callable: () => async () => ({}),
}));

const mockRpc = vi.hoisted(() => ({
  getAudioFeatures: vi.fn(),
  getTrackCanvas: vi.fn(),
  enterPocketMode: vi.fn(),
  getStatus: vi.fn(),
  getDevices: vi.fn(),
  pullPlaybackToDeck: vi.fn(),
  startSpotifyClient: vi.fn(),
  startLibrespot: vi.fn(),
  transferPlayback: vi.fn(),
  setDeviceVolume: vi.fn(),
  sendWolPacket: vi.fn(),
  checkWolHostStatus: vi.fn(),
}));

vi.mock("../../core/rpcClient", () => ({
  rpcClient: new Proxy(
    {},
    {
      get: (_target, prop: string | symbol) => {
        if (typeof prop === "symbol" || prop === "then") return undefined;
        if (prop in mockRpc) {
          return (...args: unknown[]) =>
            (mockRpc as Record<string, (...a: unknown[]) => unknown>)[prop](...args);
        }
        return vi.fn().mockResolvedValue({ ok: true });
      },
    },
  ),
}));

vi.mock("../../shared/components/DeckifyImage", () => ({
  DeckifyImage: ({ src }: { src?: string }) => (
    <div data-testid="deckify-img" data-src={src ?? ""} />
  ),
}));

const mockScrollToIndex = vi.hoisted(() => vi.fn());

vi.mock("../../shared/components/VirtualList", async () => {
  const React = await import("react");
  return {
    VirtualList: React.forwardRef(
      (
        props: {
          items: TrackItem[];
          getItemKey?: (item: TrackItem, idx: number) => string | number;
          renderItem: (item: TrackItem, idx: number, focused: boolean) => React.ReactNode;
        },
        ref: React.ForwardedRef<{ scrollToIndex: (idx: number, opts?: unknown) => void }>,
      ) => {
        React.useImperativeHandle(ref, () => ({
          scrollToIndex: mockScrollToIndex,
        }));
        return (
          <div data-testid="mock-virtual-list">
            {props.items.map((item, idx) => (
              <div key={props.getItemKey ? props.getItemKey(item, idx) : idx}>
                {props.renderItem(item, idx, false)}
              </div>
            ))}
          </div>
        );
      },
    ),
  };
});

import { NowPlayingTab, ProgressScrubBar, type NowPlayingTabProps } from "./NowPlayingTab";
import { QueueTab } from "./QueueTab";
import { DevicesTab, isLocalDevice, parseWolHosts, type WolHostEntry } from "./DevicesTab";

function makeTrack(overrides: Partial<TrackMeta> = {}): TrackMeta {
  return {
    id: "4uLU6hMCjMI75M1A2tKUQC",
    name: "Midnight Track",
    artist: "Night Artist",
    album: "Night Album",
    duration_ms: 200000,
    uri: "spotify:track:4uLU6hMCjMI75M1A2tKUQC",
    media_type: "track",
    ...overrides,
  };
}

function makeStatus(overrides: Partial<StatusResponse> = {}): StatusResponse {
  return {
    authenticated: true,
    running: true,
    librespot_running: false,
    spotify_client_running: true,
    play_state: "playing",
    track: null,
    track_meta: makeTrack(),
    position_ms: 40000,
    is_playing: true,
    volume: 65,
    shuffle_state: false,
    repeat_state: "off",
    audio_backend: "spotify_client",
    device_scope: "local",
    settings: {
      audio_features_badges_enabled: false,
      canvas_enabled: false,
    },
    ...overrides,
  } as unknown as StatusResponse;
}

function makeNowPlayingProps(overrides: Partial<NowPlayingTabProps> = {}): NowPlayingTabProps {
  return {
    status: makeStatus(),
    currentPositionMs: 40000,
    handlePlayPause: vi.fn(),
    handleNext: vi.fn(),
    handlePrev: vi.fn(),
    handleToggleRepeat: vi.fn(),
    handleToggleLike: vi.fn(),
    handleSeekDelta: vi.fn(),
    handleVolumeDelta: vi.fn(),
    onSetShuffle: vi.fn(),
    ...overrides,
  };
}

function makeQueueTrack(id: string, overrides: Partial<TrackItem> = {}): TrackItem {
  return {
    id,
    uri: `spotify:track:${id}`,
    name: `Song ${id}`,
    artist: `Artist ${id}`,
    duration_ms: 180000,
    is_liked: false,
    ...overrides,
  };
}

function makeDevice(overrides: Partial<SpotifyDevice> = {}): SpotifyDevice {
  return {
    id: "dev-1",
    name: "Living Room Speaker",
    type: "Speaker",
    is_active: false,
    is_restricted: false,
    supports_volume: true,
    volume_percent: 45,
    ...overrides,
  };
}

function makeDevicesRes(overrides: Partial<DevicesResponse> = {}): DevicesResponse {
  return {
    ok: true,
    devices: [makeDevice()],
    local_device_name: "Deckify",
    local_hostname: "steamdeck",
    local_hardware_label: "Steam Deck",
    audio_backend: "librespot",
    engine_running: true,
    engine_sleeping: false,
    ...overrides,
  };
}

describe("playbackSniperR19", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setUiLanguage("en");
    seekFocusableHandlers.onActivate = undefined;
    seekFocusableHandlers.onCancelButton = undefined;
    seekFocusableHandlers.onGamepadDirection = undefined;
    mockRpc.getAudioFeatures.mockResolvedValue({ ok: true, features: {} });
    mockRpc.getTrackCanvas.mockResolvedValue({ ok: false, canvas_url: null });
    mockRpc.enterPocketMode.mockResolvedValue({ ok: true });
    mockRpc.getStatus.mockResolvedValue({ ok: true, settings: { wol_hosts: [] } });
    mockRpc.getDevices.mockResolvedValue(makeDevicesRes());
    mockRpc.sendWolPacket.mockResolvedValue({ ok: true });
    mockRpc.setDeviceVolume.mockResolvedValue({ ok: false });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  describe("NowPlayingTab gaps", () => {
    it("handles gamepad direction left, right, ignored button, and missing detail", () => {
      const handleSeekDelta = vi.fn();
      render(
        <ProgressScrubBar
          durationMs={200000}
          currentPositionMs={40000}
          handleSeekDelta={handleSeekDelta}
        />,
      );

      expect(seekFocusableHandlers.onGamepadDirection).toBeDefined();

      const preventDefault = vi.fn();
      const stopPropagation = vi.fn();

      // Missing detail -> false
      expect(seekFocusableHandlers.onGamepadDirection!({})).toBe(false);
      // Non-left/right button -> false
      expect(
        seekFocusableHandlers.onGamepadDirection!({
          detail: { button: 9 },
          preventDefault,
          stopPropagation,
        }),
      ).toBe(false);
      expect(handleSeekDelta).not.toHaveBeenCalled();

      // Left -> negative stepSec, true
      expect(
        seekFocusableHandlers.onGamepadDirection!({
          detail: { button: 11 },
          preventDefault,
          stopPropagation,
        }),
      ).toBe(true);
      expect(preventDefault).toHaveBeenCalledTimes(1);
      expect(stopPropagation).toHaveBeenCalledTimes(1);
      expect(handleSeekDelta).toHaveBeenLastCalledWith(-5);

      // Right -> positive stepSec, true
      expect(
        seekFocusableHandlers.onGamepadDirection!({
          detail: { button: 12 },
        }),
      ).toBe(true);
      expect(handleSeekDelta).toHaveBeenLastCalledWith(5);
    });

    it("handles onActivate and onCancelButton when idle and when scrubbing", () => {
      render(
        <ProgressScrubBar
          durationMs={200000}
          currentPositionMs={40000}
          handleSeekDelta={vi.fn()}
        />,
      );

      const preventDefault = vi.fn();
      const stopPropagation = vi.fn();

      // Not scrubbing yet -> early return, no preventDefault
      act(() => {
        seekFocusableHandlers.onCancelButton!({ preventDefault, stopPropagation });
      });
      expect(preventDefault).not.toHaveBeenCalled();

      // Toggle scrubbing on
      act(() => {
        seekFocusableHandlers.onActivate!();
      });

      // Cancel while scrubbing -> calls preventDefault & stopPropagation
      act(() => {
        seekFocusableHandlers.onCancelButton!({ preventDefault, stopPropagation });
      });
      expect(preventDefault).toHaveBeenCalledTimes(1);
      expect(stopPropagation).toHaveBeenCalledTimes(1);
    });

    it("handles pointerdown without pointerId, pointercancel mismatch, and pointerup fallback", () => {
      const onSeekPlayback = vi.fn();
      render(
        <ProgressScrubBar
          durationMs={200000}
          currentPositionMs={40000}
          handleSeekDelta={vi.fn()}
          onSeekPlayback={onSeekPlayback}
        />,
      );

      const slider = screen.getByRole("slider", { name: "Seek" });
      let rectWidth = 200;
      vi.spyOn(slider, "getBoundingClientRect").mockImplementation(() => ({
        left: 0,
        right: rectWidth,
        width: rectWidth,
        top: 0,
        bottom: 20,
        height: 20,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      }));

      // Pointerdown with undefined pointerId (covers ?? null) and width 200 -> 100000ms
      fireEvent.pointerDown(slider, {
        button: 0,
        pointerType: "touch",
        clientX: 100,
      });

      // Wait: dispatch a pointercancel with activePointerIdRef = null matches;
      // use a second drag with pointerId: 1 to test mismatched pointercancel (pointerId: 999)
      fireEvent.pointerUp(window, { clientX: 100 });
      onSeekPlayback.mockClear();

      rectWidth = 200;
      fireEvent.pointerDown(slider, {
        button: 0,
        pointerType: "mouse",
        pointerId: 1,
        clientX: 50,
      });

      // Mismatched pointercancel -> ignored
      const mismatchCancel = new Event("pointercancel");
      Object.defineProperty(mismatchCancel, "pointerId", { value: 999 });
      act(() => {
        window.dispatchEvent(mismatchCancel);
      });

      // Zero rect width on pointerup -> falls back to dragPositionMsRef (50000ms)
      rectWidth = 0;
      const upEv = new Event("pointerup");
      Object.defineProperty(upEv, "pointerId", { value: 1 });
      Object.defineProperty(upEv, "clientX", { value: 150 });
      act(() => {
        window.dispatchEvent(upEv);
      });

      expect(onSeekPlayback).toHaveBeenCalledWith(50000);
    });

    it("guards canvas fetch when unmounted and derives trackUri from id when uri is missing", async () => {
      let resolveCanvas!: (val: { ok: boolean; canvas_url: string }) => void;
      mockRpc.getTrackCanvas.mockImplementation(
        () =>
          new Promise((resolve) => {
            resolveCanvas = resolve;
          }),
      );

      const status = makeStatus({
        track_meta: makeTrack({ uri: "" }),
        settings: {
          canvas_enabled: true,
          audio_features_badges_enabled: false,
        } as unknown as StatusResponse["settings"],
      });

      const { unmount } = render(<NowPlayingTab {...makeNowPlayingProps({ status })} />);

      await waitFor(() => {
        expect(mockRpc.getTrackCanvas).toHaveBeenCalledWith("spotify:track:4uLU6hMCjMI75M1A2tKUQC");
      });

      unmount();

      // Resolve after unmount -> cancelled guard branch
      await act(async () => {
        resolveCanvas({ ok: true, canvas_url: "https://cdn.example.com/canvas.mp4" });
        await Promise.resolve();
      });
    });
  });

  describe("QueueTab gaps", () => {
    it("matches grabbed track by _rowKey and scrolls when grabbed index shifts", () => {
      const t1 = makeQueueTrack("1", { _rowKey: "rk-1" });
      const t2 = makeQueueTrack("2", { _rowKey: "rk-2" });
      const grabTriggerRef = { current: null as ((track: TrackItem) => void) | null };

      const { rerender } = render(
        <QueueTab
          queueTracks={[t1, t2]}
          handleToggleLike={vi.fn()}
          onReorderQueueTrack={vi.fn().mockResolvedValue(true)}
          grabTriggerRef={grabTriggerRef}
        />,
      );

      // Clone object so item === track is false, forcing _rowKey match (L79:74)
      act(() => {
        grabTriggerRef.current?.({ ...t1 });
      });

      mockScrollToIndex.mockClear();

      // Reorder tracks so grabbed item moves from index 0 to index 1 (L111-113)
      rerender(
        <QueueTab
          queueTracks={[t2, t1]}
          handleToggleLike={vi.fn()}
          onReorderQueueTrack={vi.fn().mockResolvedValue(true)}
          grabTriggerRef={grabTriggerRef}
        />,
      );

      expect(mockScrollToIndex).toHaveBeenCalledWith(1, { align: "auto", focus: true });
    });

    it("renders track row with empty name and zero duration", () => {
      const emptyTrack = makeQueueTrack("empty", { name: "", duration_ms: 0 });
      render(
        <QueueTab
          queueTracks={[emptyTrack]}
          handleToggleLike={vi.fn()}
        />,
      );

      expect(screen.getByText("0:00")).toBeTruthy();
      const row = document.querySelector('[data-deckify-list-item="true"]');
      expect(row?.getAttribute("data-deckify-label")).toBe("");
    });
  });

  describe("DevicesTab gaps", () => {
    it("handles missing name/localName in isLocalDevice and invalid fields in parseWolHosts", () => {
      expect(
        isLocalDevice(makeDevice({ name: undefined as unknown as string }), "Deckify"),
      ).toBe(false);
      expect(
        isLocalDevice(
          makeDevice({ name: "Deckify" }),
          undefined as unknown as string,
          undefined,
        ),
      ).toBe(true);

      expect(
        parseWolHosts([
          { mac: 12345 },
          { mac: "AA:BB:CC:DD:EE:FF", name: 999, broadcast_ip: 42 },
          { mac: "11:22:33:44:55:66", name: "   ", broadcast_ip: "192.168.1.255" },
        ]),
      ).toEqual([
        {
          id: undefined,
          name: "AA:BB:CC:DD:EE:FF",
          mac: "AA:BB:CC:DD:EE:FF",
          broadcast_ip: "255.255.255.255",
          port: 9,
          host: undefined,
          check_port: 22,
        },
        {
          id: undefined,
          name: "11:22:33:44:55:66",
          mac: "11:22:33:44:55:66",
          broadcast_ip: "192.168.1.255",
          port: 9,
          host: undefined,
          check_port: 22,
        },
      ]);
    });

    it("handles getStatus rejection while mounted and after unmount, plus resolve after unmount", async () => {
      let resolveStatus!: (val: unknown) => void;
      let rejectStatus!: (err: unknown) => void;

      // 1. Reject while mounted
      mockRpc.getStatus.mockRejectedValueOnce(new Error("boom"));
      const { unmount: unmount1 } = render(<DevicesTab showToast={vi.fn()} />);
      await waitFor(() => {
        expect(mockRpc.getStatus).toHaveBeenCalledTimes(1);
      });
      await act(async () => {
        await Promise.resolve();
      });
      unmount1();

      // 2. Resolve after unmount
      mockRpc.getStatus.mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveStatus = resolve;
          }),
      );
      const { unmount: unmount2 } = render(<DevicesTab showToast={vi.fn()} />);
      unmount2();
      await act(async () => {
        resolveStatus({ ok: true, settings: { wol_hosts: [] } });
        await Promise.resolve();
      });

      // 3. Reject after unmount
      mockRpc.getStatus.mockImplementationOnce(
        () =>
          new Promise((_resolve, reject) => {
            rejectStatus = reject;
          }),
      );
      const { unmount: unmount3 } = render(<DevicesTab showToast={vi.fn()} />);
      unmount3();
      await act(async () => {
        rejectStatus(new Error("late failure"));
        await Promise.resolve();
      });
    });

    it("covers missing local_hardware_label, undefined volume_percent rollback, and wol fallbacks", async () => {
      vi.useFakeTimers();
      const showToast = vi.fn();
      mockRpc.getDevices.mockResolvedValueOnce(
        makeDevicesRes({
          local_hardware_label: "",
          devices: [makeDevice({ volume_percent: undefined as unknown as number })],
        }),
      );

      const hosts: WolHostEntry[] = [
        { name: "NAS", mac: "AA:BB:CC:DD:EE:FF", broadcast_ip: "", port: 0 },
      ];

      render(<DevicesTab showToast={showToast} wolHosts={hosts} />);

      await act(async () => {
        await Promise.resolve();
        await Promise.resolve();
      });

      // Trigger wake with empty broadcast_ip and port 0 -> defaults to 255.255.255.255 and 9
      const wakeBtn = screen.getByTestId("wol-wake-btn-AA:BB:CC:DD:EE:FF-0");
      await act(async () => {
        fireEvent.click(wakeBtn);
        await Promise.resolve();
      });
      expect(mockRpc.sendWolPacket).toHaveBeenCalledWith(
        "AA:BB:CC:DD:EE:FF",
        "255.255.255.255",
        9,
      );

      // Trigger volume change on device with undefined volume_percent -> fallback 50
      const slider = screen.getByTestId("mock-slider");
      fireEvent.change(slider, { target: { value: "80" } });

      await act(async () => {
        vi.advanceTimersByTime(350);
        await Promise.resolve();
      });

      expect(mockRpc.setDeviceVolume).toHaveBeenCalledWith("dev-1", 80);
      expect(showToast).toHaveBeenCalledWith(
        "Failed to adjust device volume — the device may be offline or restricted.",
      );
    });
  });
});
