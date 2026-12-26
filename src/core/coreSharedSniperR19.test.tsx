import { act, render, renderHook } from "@testing-library/react";
import { createElement, type ReactElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { EqualizerPreset, InstalledGame, SoundtrackProfile, StatusResponse } from "../contracts/types";

const {
  apiFlags,
  apiListeners,
  showModalMock,
  toastMock,
  rpcMock,
  cardPropsByAppId,
  modalRef,
} = vi.hoisted(() => ({
  apiFlags: { noAdd: false, noRemove: false },
  apiListeners: new Map<string, Array<(...args: unknown[]) => unknown>>(),
  showModalMock: vi.fn(),
  toastMock: vi.fn(),
  rpcMock: {
    getStatus: vi.fn(),
    setVolume: vi.fn(),
    toggleLikeTrack: vi.fn(),
    quickPlayPinned: vi.fn(),
    setSetting: vi.fn(),
    seekPlayback: vi.fn(),
    controlPlayback: vi.fn(),
    startVoiceSearch: vi.fn(),
    getInstalledGames: vi.fn(),
    getGameSoundtrackProfiles: vi.fn(),
    saveGameSoundtrackProfile: vi.fn(),
    deleteGameSoundtrackProfile: vi.fn(),
  },
  cardPropsByAppId: new Map<number, Record<string, unknown>>(),
  modalRef: {
    pickerProps: null as Record<string, unknown> | null,
    eqProps: null as Record<string, unknown> | null,
  },
}));

vi.mock("@decky/ui", async () => {
  const { createDeckyUiMock } = await import("../test/deckyUiMock");
  const base = createDeckyUiMock();
  return {
    ...base,
    showModal: (el: ReactElement) => showModalMock(el),
    TextField: (props: { value?: string; onChange?: (e: unknown) => void; placeholder?: string }) => {
      (globalThis as Record<string, unknown>).__lastTextFieldProps = props;
      return createElement("input", {
        "data-testid": "soundtrack-search",
        value: props.value ?? "",
        placeholder: props.placeholder ?? "",
        onChange: props.onChange as never,
      });
    },
  };
});

vi.mock("@decky/api", () => {
  const addFn = (event: string, cb: (...args: unknown[]) => unknown) => {
    const list = apiListeners.get(event) ?? [];
    list.push(cb);
    apiListeners.set(event, list);
    return cb;
  };
  const removeFn = (event: string, cb: (...args: unknown[]) => unknown) => {
    const list = apiListeners.get(event) ?? [];
    apiListeners.set(event, list.filter((x) => x !== cb));
  };
  return {
    callable: () => vi.fn(),
    toaster: { toast: (...args: unknown[]) => toastMock(...args) },
    get addEventListener() {
      return apiFlags.noAdd ? undefined : addFn;
    },
    get removeEventListener() {
      return apiFlags.noRemove ? undefined : removeFn;
    },
  };
});

vi.mock("./rpcClient", () => ({
  rpcClient: rpcMock,
  isValidationFailureEnvelope: (v: unknown) =>
    Boolean(v && typeof v === "object" && (v as { ok?: unknown }).ok === false),
}));

vi.mock("../features/soundtracks/SoundtrackProfileEditor", () => ({
  renderGameCard: (props: Record<string, unknown>) => {
    const game = props.game as InstalledGame;
    cardPropsByAppId.set(game.app_id, props);
    return createElement("div", { "data-testid": `game-card-${game.app_id}` }, game.name);
  },
}));

vi.mock("../features/library/PlaylistPickerModal", () => ({
  PlaylistPickerModal: (props: Record<string, unknown>) => {
    modalRef.pickerProps = props;
    return createElement("div", { "data-testid": "playlist-picker-modal" });
  },
}));

vi.mock("../features/soundtracks/GameEqModal", () => ({
  GameEqModal: (props: Record<string, unknown>) => {
    modalRef.eqProps = props;
    return createElement("div", { "data-testid": "game-eq-modal" });
  },
}));

import { GAMEPAD_BUTTON } from "./chords";
import {
  handleAudioSinkEvent,
  resetModuleRuntimeState,
  setupChordListener,
  syncNotificationSettings,
  syncRuntimeStatus,
} from "./pluginRuntime";
// eslint-disable-next-line no-restricted-imports
import { SoundtracksTab } from "../features/soundtracks/SoundtracksTab";
import { PlaybackClockController, usePlaybackClock } from "../shared/hooks/usePlaybackClock";
import { usePlaybackStatus } from "../shared/hooks/usePlaybackStatus";

function createDeferred<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const flushMicrotasks = async () => {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
};

const emitApi = (event: string, payload: unknown) => {
  const list = [...(apiListeners.get(event) ?? [])];
  for (const fn of list) fn(payload);
};

describe("coreSharedSniperR19", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    apiFlags.noAdd = false;
    apiFlags.noRemove = false;
    apiListeners.clear();
    cardPropsByAppId.clear();
    modalRef.pickerProps = null;
    modalRef.eqProps = null;
    resetModuleRuntimeState();
    rpcMock.getStatus.mockResolvedValue(null);
    rpcMock.setVolume.mockResolvedValue({ ok: true });
    rpcMock.toggleLikeTrack.mockResolvedValue({ ok: true, is_liked: true });
    rpcMock.quickPlayPinned.mockResolvedValue({ ok: true });
    rpcMock.setSetting.mockResolvedValue({ ok: true });
    rpcMock.seekPlayback.mockResolvedValue({ ok: true });
    rpcMock.controlPlayback.mockResolvedValue({ ok: true });
    rpcMock.startVoiceSearch.mockResolvedValue({ ok: true });
    rpcMock.getInstalledGames.mockResolvedValue([]);
    rpcMock.getGameSoundtrackProfiles.mockResolvedValue({});
    rpcMock.saveGameSoundtrackProfile.mockResolvedValue({ ok: true });
    rpcMock.deleteGameSoundtrackProfile.mockResolvedValue({ ok: true });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    const win = window as unknown as {
      SteamClient?: unknown;
      FocusNavController?: unknown;
    };
    delete win.SteamClient;
    delete win.FocusNavController;
  });

  describe("pluginRuntime gaps", () => {
    it("covers volume chord catch, like fallback name/lastToastTrackId, pinned index fallback, and stale seq guards", async () => {
      const win = window as unknown as {
        FocusNavController?: {
          m_rgGamepadInputSources: Array<{
            RegisterForGamepadButtonDown: (cb: (btn: number) => void) => () => void;
            RegisterForGamepadButtonUp: (cb: (btn: number) => void) => () => void;
          }>;
        };
      };
      let onDown: ((btn: number) => void) | null = null;
      let onUp: ((btn: number) => void) | null = null;
      win.FocusNavController = {
        m_rgGamepadInputSources: [{
          RegisterForGamepadButtonDown: (cb) => {
            onDown = cb;
            return () => {};
          },
          RegisterForGamepadButtonUp: (cb) => {
            onUp = cb;
            return () => {};
          },
        }],
      };

      const TEST_BINDINGS = {
        volume_up: [GAMEPAD_BUTTON.REAR_LEFT_UPPER, GAMEPAD_BUTTON.DIR_UP],
        toggle_like: [GAMEPAD_BUTTON.REAR_LEFT_UPPER, GAMEPAD_BUTTON.OK],
        cycle_pinned: [GAMEPAD_BUTTON.REAR_LEFT_UPPER, GAMEPAD_BUTTON.DIR_RIGHT],
        toggle_lyrics: [GAMEPAD_BUTTON.REAR_LEFT_UPPER, GAMEPAD_BUTTON.OPTIONS],
      };
      syncNotificationSettings({ gamepad_chord_bindings: TEST_BINDINGS });

      const cleanup = setupChordListener();
      expect(cleanup).toBeTypeOf("function");

      const fire = (btns: number[]) => {
        for (const b of btns) (onDown as ((btn: number) => void) | null)?.(b);
        for (const b of [...btns].reverse()) (onUp as ((btn: number) => void) | null)?.(b);
      };

      // Invalid button id hits createChordButtonHandler guard (L708)
      (onDown as ((btn: number) => void) | null)?.(999);

      // Volume chord catch (L325): getter throws during syncRuntimeStatus(status)
      const throwingStatus = {} as StatusResponse;
      Object.defineProperty(throwingStatus, "volume", {
        enumerable: true,
        get() {
          throw new Error("boom-volume");
        },
      });
      rpcMock.getStatus.mockResolvedValueOnce(throwingStatus);
      await act(async () => {
        fire(TEST_BINDINGS.volume_up);
        await flushMicrotasks();
      });

      // Like chord when lastToastTrackId is empty and track has no name/track_id (L451, L453-L454)
      let trackIdReads = 0;
      const dynTrack = {
        get track_id() {
          trackIdReads += 1;
          return trackIdReads <= 1 ? "" : undefined;
        },
        id: "t-dyn",
        name: "",
      };
      rpcMock.getStatus.mockResolvedValueOnce({ track: dynTrack } as unknown as StatusResponse);
      await act(async () => {
        fire(TEST_BINDINGS.toggle_like);
        await flushMicrotasks();
      });
      expect(rpcMock.toggleLikeTrack).toHaveBeenCalledWith("t-dyn", true);

      // Pinned cycle: index fallback when cachedContextUri is null (L473-L474)
      syncNotificationSettings({
        pinned_playlists: [
          { uri: "spotify:playlist:1", name: "One", type: "playlist" },
          { uri: "spotify:playlist:2", name: "Two", type: "playlist" },
        ],
      });
      await act(async () => {
        fire(TEST_BINDINGS.cycle_pinned);
        await flushMicrotasks();
      });
      syncRuntimeStatus({ context_uri: null } as unknown as StatusResponse);

      // Stale pinned cycle seq guard (L484)
      const p1 = createDeferred<{ ok: boolean }>();
      const p2 = createDeferred<{ ok: boolean }>();
      rpcMock.quickPlayPinned.mockReturnValueOnce(p1.promise).mockReturnValueOnce(p2.promise);
      await act(async () => {
        fire(TEST_BINDINGS.cycle_pinned);
        fire(TEST_BINDINGS.cycle_pinned);
        p2.resolve({ ok: true });
        await flushMicrotasks();
        p1.resolve({ ok: false });
        await flushMicrotasks();
      });

      // Stale lyrics toggle seq guard (L499)
      const l1 = createDeferred<{ ok: boolean }>();
      const l2 = createDeferred<{ ok: boolean }>();
      rpcMock.setSetting.mockReturnValueOnce(l1.promise).mockReturnValueOnce(l2.promise);
      await act(async () => {
        fire(TEST_BINDINGS.toggle_lyrics);
        fire(TEST_BINDINGS.toggle_lyrics);
        l2.resolve({ ok: true });
        await flushMicrotasks();
        l1.resolve({ ok: false });
        await flushMicrotasks();
      });

      // Voice search state without action (L773)
      emitApi("voice_search_state", { source: "chord" });

      // Audio sink event with non-string type (L880)
      handleAudioSinkEvent({ type: 123, message: "sink info" });

      cleanup?.();
    });

    it("covers controller state change parsing edge cases (L630, L650, L652, L656, L657)", () => {
      let stateCb: ((states: unknown) => void) | null = null;
      const win = window as unknown as {
        SteamClient?: {
          Input?: {
            RegisterForControllerStateChanges: (cb: (states: unknown) => void) => () => void;
          };
        };
      };
      win.SteamClient = {
        Input: {
          RegisterForControllerStateChanges: (cb) => {
            stateCb = cb;
            return () => {};
          },
        },
      };

      const cleanup = setupChordListener();
      expect(stateCb).toBeTypeOf("function");

      const invokeState = stateCb as ((states: unknown) => void) | null;
      invokeState?.(null);
      invokeState?.([
        null,
        { ulButtons: {} },
        { ulButtons: undefined },
        { nControllerIndex: 2, ulButtons: 0b10 },
      ]);
      invokeState?.({ unControllerIndex: 0, ulButtons: 0 });
      cleanup?.();
    });

    it("covers FocusNavController registration throwing (L695) and window===undefined (L560, L779)", () => {
      const win = window as unknown as {
        FocusNavController?: {
          m_rgGamepadInputSources: Array<{
            RegisterForGamepadButtonDown: (cb: (btn: number) => void) => () => void;
          }>;
        };
      };
      win.FocusNavController = {
        m_rgGamepadInputSources: [{
          RegisterForGamepadButtonDown: () => {
            throw new Error("no input");
          },
        }],
      };
      const cleanup1 = setupChordListener();
      cleanup1?.();

      vi.stubGlobal("window", undefined);
      const cleanup2 = setupChordListener();
      cleanup2?.();
    });
  });

  describe("SoundtracksTab gaps", () => {
    const games: InstalledGame[] = [
      { app_id: 101, name: "Halo" },
      { app_id: 202, name: "Doom" },
    ];

    it("covers TextField extractors, backfill fallbacks, save catch, modals, collapse clear, delete, and focus handlers", async () => {
      const onPickerOpenChange = vi.fn();
      const showToast = vi.fn();
      const initialProfiles: Record<string, SoundtrackProfile> = {
        "101": {
          app_id: 101,
          app_name: "",
          playlists: [],
          eq_preset: "flat",
          volume_pct: 80,
          ducking_pct: 50,
          auto_play: false,
          shuffle: false,
        } as unknown as SoundtrackProfile,
        alias_match: {
          app_id: 202,
          app_name: "",
          playlists: [],
          eq_preset: "flat",
          volume_pct: 80,
          ducking_pct: 50,
          auto_play: false,
          shuffle: false,
        } as unknown as SoundtrackProfile,
        orphan: {
          app_id: 999,
          app_name: "",
          playlists: [],
          eq_preset: "flat",
          volume_pct: 80,
          ducking_pct: 50,
          auto_play: false,
          shuffle: false,
        } as unknown as SoundtrackProfile,
      };

      const { unmount } = render(
        createElement(SoundtracksTab, {
          initialGames: games,
          initialProfiles,
          globalEqPreset: "unknown_preset" as unknown as EqualizerPreset,
          showToast,
          onPickerOpenChange,
        }),
      );

      // TextField onChange with string (L42) and non-string/non-target object (L47)
      const tfProps = (globalThis as Record<string, unknown>).__lastTextFieldProps as {
        onChange: (e: unknown) => void;
      };
      act(() => {
        tfProps.onChange("Halo");
        tfProps.onChange(null);
        tfProps.onChange("");
      });

      const haloProps = cardPropsByAppId.get(101)!;
      const doomProps = cardPropsByAppId.get(202)!;
      const btnFocus = haloProps.btnFocus as {
        onFocusBtn: (k: string) => void;
        onBlurBtn: (k: string) => void;
      };

      // Focus / blur handlers (L679, L680 true & false branches)
      act(() => {
        btnFocus.onFocusBtn("b1");
        btnFocus.onBlurBtn("other");
        btnFocus.onBlurBtn("b1");
      });

      // Cancel confirm delete (L646)
      act(() => {
        (haloProps.onStartConfirmDelete as (id: number) => void)(101);
        (haloProps.onCancelConfirmDelete as () => void)();
      });

      // Open PlaylistPickerModal and select on a game without existing profile (L445)
      act(() => {
        (doomProps.onOpenPicker as (g: InstalledGame) => void)(games[1]);
      });
      const pickerEl = showModalMock.mock.calls.at(-1)?.[0] as ReactElement<{
        onSelect: (p: unknown) => void;
        onClose: () => void;
      }>;
      act(() => {
        pickerEl.props.onSelect({ uri: "spotify:playlist:d", name: "Doom Mix", type: "playlist" });
        pickerEl.props.onClose();
      });

      // Open GameEqModal with invalid globalEqPreset (L57) and save rejecting (L97-L99, L471, L474)
      rpcMock.saveGameSoundtrackProfile.mockRejectedValueOnce(new Error("disk full"));
      act(() => {
        (doomProps.onOpenEqModal as (g: InstalledGame, p: SoundtrackProfile, r: boolean) => void)(
          games[1],
          doomProps.profile as SoundtrackProfile,
          false,
        );
      });
      const eqEl = showModalMock.mock.calls.at(-1)?.[0] as ReactElement<{
        onSave: (bands: number[]) => Promise<unknown>;
        onClose: () => void;
      }>;
      await act(async () => {
        const res = await eqEl.props.onSave([0, 0, 0, 0, 0, 0]);
        expect(res).toEqual({ ok: false });
        eqEl.props.onClose();
      });
      expect(showToast).toHaveBeenCalled();

      // Collapse existing profile 101 so it enters collapsedAppIds, then delete it (L321-L323, L387 false)
      act(() => {
        (haloProps.onToggleExpand as () => void)();
      });
      await act(async () => {
        await (haloProps.onConfirmDelete as (id: number) => Promise<void>)(101);
      });

      unmount();
    });

    it("covers initialProfiles provided without initialGames (L668)", async () => {
      render(
        createElement(SoundtracksTab, {
          initialProfiles: {
            "101": {
              app_id: 101,
              app_name: "Halo",
              playlists: [],
              eq_preset: "flat",
              volume_pct: 80,
              ducking_pct: 50,
              auto_play: false,
              shuffle: false,
            } as unknown as SoundtrackProfile,
          },
        }),
      );
      await act(async () => {
        await flushMicrotasks();
      });
    });
  });

  describe("usePlaybackClock gaps", () => {
    it("covers updateOptions while scrubbing (L204-L209) and seekImmediate clearing timer (L257-L259)", () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date("2026-01-01T00:00:00.000Z"));
      const onSeekCommit = vi.fn();
      const ctrl = new PlaybackClockController({
        serverPositionMs: 1000,
        isPlaying: true,
        durationMs: 180000,
        trackId: "t1",
        suppressServerWindowMs: 50,
        debounceSeekMs: 500,
        onSeekCommit,
      });

      ctrl.scrubTo(5000);
      vi.advanceTimersByTime(60);
      // playStateChanged === true while scrubbing past suppression window
      ctrl.updateOptions({
        serverPositionMs: 9000,
        isPlaying: false,
        durationMs: 180000,
        trackId: "t1",
        suppressServerWindowMs: 50,
        debounceSeekMs: 500,
        onSeekCommit,
      });
      // playStateChanged === false while scrubbing past suppression window
      ctrl.updateOptions({
        serverPositionMs: 12000,
        isPlaying: false,
        durationMs: 180000,
        trackId: "t1",
        suppressServerWindowMs: 50,
        debounceSeekMs: 500,
        onSeekCommit,
      });

      // seekImmediate while seekTimer is pending
      ctrl.seekImmediate(8000);
      expect(onSeekCommit).toHaveBeenCalledWith(8000);
      ctrl.destroy();
    });

    it("covers usePlaybackClock suspend/resume jump inside getInterpolatedPosition (L708-L711)", () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date("2026-01-01T00:00:00.000Z"));
      const { result } = renderHook(() =>
        usePlaybackClock({
          serverPositionMs: 1000,
          isPlaying: true,
          durationMs: 60000,
          tickIntervalMs: 1000,
        }),
      );

      act(() => {
        vi.setSystemTime(new Date("2026-01-01T00:00:25.000Z"));
        result.current.scrubDelta(500);
      });
      expect(result.current.isScrubbing).toBe(true);
    });
  });

  describe("usePlaybackStatus gaps", () => {
    it("covers missing addEventListener (L155, L157-L158) and missing removeEventListener (L156, L197)", () => {
      apiFlags.noAdd = true;
      const r1 = renderHook(() => usePlaybackStatus());
      r1.unmount();

      apiFlags.noAdd = false;
      apiFlags.noRemove = true;
      const r2 = renderHook(() => usePlaybackStatus());
      r2.unmount();
    });

    it("covers null prev on librespot/ai_dj/optimistic intent and post-unmount listener guard (L95, L182, L271, L299)", () => {
      rpcMock.getStatus.mockReturnValue(new Promise(() => {}));
      const { result, unmount } = renderHook(() => usePlaybackStatus());

      const capturedLibre = apiListeners.get("librespot_event")?.[0];
      expect(capturedLibre).toBeTypeOf("function");

      act(() => {
        emitApi("ai_dj_state", { ai_dj_active: true });
      });
      act(() => {
        result.current.beginOptimisticIntent({ is_playing: true }, 5000);
      });

      const rNull = renderHook(() => usePlaybackStatus());
      act(() => {
        emitApi("librespot_event", { event: "playing", seq: 2 });
      });
      rNull.unmount();

      unmount();
      // Calling captured listener after unmount hits mountedRef guard (L299)
      capturedLibre?.({ event: "paused", seq: 3 });
    });
  });
});
