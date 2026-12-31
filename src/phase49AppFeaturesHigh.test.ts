import fs from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";

vi.mock("./core/pluginRuntime", () => ({
  syncRuntimeStatus: vi.fn(),
  runtimeState: { qamOpen: false },
}));
vi.mock("react/jsx-dev-runtime", () => ({
  jsxDEV: vi.fn(),
  Fragment: Symbol("Fragment"),
}));
vi.mock("react/jsx-runtime", () => ({
  jsx: vi.fn(),
  jsxs: vi.fn(),
  Fragment: Symbol("Fragment"),
}));
vi.mock("react", () => ({
  FC: {},
  Component: class Component {},
  createContext: (v: unknown) => ({ Provider: () => null, Consumer: () => null, _v: v }),
  useContext: () => ({}),
  useSyncExternalStore: (_s: unknown, g: () => unknown) => g(),
  useState: (v: unknown) => [v, vi.fn()],
  useEffect: vi.fn(),
  useMemo: (fn: () => unknown) => fn(),
  useRef: (v: unknown) => ({ current: v }),
  useCallback: <T,>(fn: T) => fn,
  createElement: vi.fn(),
  Fragment: Symbol("Fragment"),
}));
vi.mock("@decky/ui", () => ({
  Focusable: "div",
  DialogButton: "button",
  PanelSection: "div",
  PanelSectionRow: "div",
  Field: "div",
  SliderField: "div",
  DropdownItem: "div",
  ToggleField: "div",
  TextField: "input",
  Router: {},
}));
vi.mock("@decky/api", () => ({
  addEventListener: vi.fn(),
  removeEventListener: vi.fn(),
  toaster: { toast: vi.fn() },
  callable: () => vi.fn(),
}));
vi.mock("react-icons/fa", () => {
  const Icon = () => null;
  return {
    FaMusic: Icon, FaPlay: Icon, FaPause: Icon, FaChevronLeft: Icon, FaChevronRight: Icon,
    FaCog: Icon, FaCompactDisc: Icon, FaEllipsisV: Icon, FaExclamationTriangle: Icon,
    FaFolder: Icon, FaPlus: Icon, FaRedo: Icon, FaSearch: Icon, FaSync: Icon,
    FaTimes: Icon, FaTrash: Icon, FaUser: Icon, FaCheckCircle: Icon, FaShieldAlt: Icon,
    FaUndo: Icon, FaLanguage: Icon, FaMicrophone: Icon, FaMicrophoneSlash: Icon, FaStop: Icon,
  };
});
vi.mock("@tanstack/react-virtual", () => ({
  useVirtualizer: () => ({
    getVirtualItems: () => [],
    getTotalSize: () => 0,
  }),
}));

import {
  applyMetadataSnapshot,
  applyPlaybackSnapshot,
  findLocalDeckDevice as findQamLocalDeckDevice,
  type StatusHandlers,
} from "./app/qam/qamSnapshotHelpers";
import { findLocalDeckDevice as findModalLocalDeckDevice } from "./app/modal/modalDataHelpers";
import { normalizeOverlayCorner } from "./app/overlay/DeckifyOverlay";
import { getCoverSrc, isSafeLocalCoverValue } from "./features/local/LocalMusicTab";
import { normalizeVoiceModelId } from "./features/settings/StorageDashboardCard";

function readSource(relPath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relPath), "utf8");
}

function makeStatusHandlers(): StatusHandlers {
  return {
    setFsmState: vi.fn(),
    setFsmReason: vi.fn(),
    setDeviceScope: vi.fn(),
    setRemoteDeviceName: vi.fn(),
    setRunning: vi.fn(),
    setSettings: vi.fn(),
    setTrackMeta: vi.fn(),
    setIsPlaying: vi.fn(),
    setServerPositionMs: vi.fn(),
    setDurationMs: vi.fn(),
    setVolume: vi.fn(),
    setShuffleState: vi.fn(),
    setRepeatState: vi.fn(),
    setIsLiked: vi.fn(),
    setContextUri: vi.fn(),
    setAudioStreamInfo: vi.fn(),
    setResilienceStatus: vi.fn(),
    setEcoStatus: vi.fn(),
    setPlaybackSpeed: vi.fn(),
    setTravelModeEnabled: vi.fn(),
    setActiveDeviceId: vi.fn(),
  };
}

describe("Phase 49-05: findLocalDeckDevice strict no-hijack (D-08, APP-16)", () => {
  const remoteOnlyDevices = [
    { id: "tv-1", name: "Living Room TV", type: "TV", is_active: false },
    { id: "phone-1", name: "Pixel 9", type: "Smartphone", is_active: true },
  ];

  it("returns undefined in qamSnapshotHelpers when only TV/phone devices exist", () => {
    expect(findQamLocalDeckDevice(remoteOnlyDevices, "Deckify")).toBeUndefined();
  });

  it("returns undefined in modalDataHelpers when only TV/phone devices exist", () => {
    expect(findModalLocalDeckDevice(remoteOnlyDevices, "Deckify")).toBeUndefined();
  });

  it("matches exact target name case-insensitively before deck substring", () => {
    const devices = [
      { id: "d1", name: "Steam Deck OLED", type: "Computer", is_active: false },
      { id: "d2", name: "My Custom Player", type: "Computer", is_active: false },
    ];
    expect(findQamLocalDeckDevice(devices, "my custom player")?.id).toBe("d2");
    expect(findModalLocalDeckDevice(devices, "my custom player")?.id).toBe("d2");
  });

  it("falls back to device containing 'deck' but never to arbitrary !is_active", () => {
    const devices = [
      { id: "tv-1", name: "Kitchen Speaker", type: "Speaker", is_active: false },
      { id: "deck-1", name: "Steam Deck", type: "Computer", is_active: true },
    ];
    expect(findQamLocalDeckDevice(devices, "Deckify")?.id).toBe("deck-1");
    expect(findModalLocalDeckDevice(devices, "Deckify")?.id).toBe("deck-1");
  });

  it("clears trackMeta and activeDeviceId on idle/null status snapshot (APP-17)", () => {
    const h = makeStatusHandlers();
    applyPlaybackSnapshot(
      { is_playing: false, position_ms: 0, duration_ms: 0 } as never,
      h,
    );
    expect(h.setTrackMeta).toHaveBeenCalledWith(null);

    applyMetadataSnapshot(
      { active_device: null } as never,
      h,
    );
    expect(h.setActiveDeviceId).toHaveBeenCalledWith(null);
  });
});

describe("Phase 49-05: QAM & Modal hardening (D-06, APP-11..19)", () => {
  it("isolates usePlaybackClock into QamProgressLeaf rather than QuickAccessMenu root", () => {
    const src = readSource("src/app/qam/QuickAccessMenu.tsx");
    const rootIdx = src.indexOf("export const QuickAccessMenu: FC = () => {");
    expect(rootIdx).toBeGreaterThan(-1);
    const rootBody = src.slice(rootIdx);
    expect(rootBody).not.toContain("usePlaybackClock(");
    expect(src).toContain("const QamProgressLeaf: FC<");
    expect(src).toContain("useStatusSync");
    expect(readSource("src/core/stores/statusSync.ts")).toContain("document.hidden");
  });

  it("cleans up vgp_onok/vgp_oncancel listeners and guards drilldowns/lyrics in Modal", () => {
    const src = readSource("src/app/modal/modalCoreHooks.ts");
    expect(src).toContain('el.removeEventListener("vgp_onok", onOk, true)');
    expect(src).toContain('el.removeEventListener("vgp_oncancel", onCancel, false)');
    expect(src).toContain("playlistOpenSeqRef");
    expect(src).toContain("albumOpenSeqRef");
    expect(src).toContain("artistOpenSeqRef");
    expect(src).toContain("showOpenSeqRef");
    expect(src).toContain("lyricsSeqRef");
    expect(src).toContain("setActiveAlbum(alb); setAlbumTracks([]);");
    expect(src).toContain("if (!Number.isFinite(seconds)) return;");
    expect(src).toContain("if (!Number.isFinite(timeMs)) return;");
    expect(src).toContain("if (!Number.isFinite(delta)) return;");
    expect(src).toContain("suppressedRef.current");
  });
});

describe("Phase 49-05: TvSplitView karaoke + romanization (D-12, APP-20..21)", () => {
  it("renders karaoke words and romanized line simultaneously using timestamp matching", () => {
    const src = readSource("src/app/tv/TvSplitView.tsx");
    expect(src).toContain("renderTvKaraokeWords(words, effectivePosMs, animationsSuspended)");
    expect(src).toContain('data-testid="tv-romanized-line"');
    expect(src).toContain("Math.abs(k.timeMs - line.time_ms) <= 1500");
    expect(src).toContain("useMemo(");
    expect(src).toContain('tabIndex={0} className="deckify-card deckify-flex-col" style={TV_LYRICS_PANE_STYLE}');
    const sharedSrc = readSource("src/app/tv/tvShared.tsx");
    expect(sharedSrc).toContain("setSpectrumReason(undefined)");
  });
});

describe("Phase 49-05: DeckifyOverlay video/blur pause & corner norm (D-07, APP-23..24)", () => {
  it("normalizes top_right/bottom_left corner keys without invalid values", () => {
    expect(normalizeOverlayCorner("top_right")).toBe("top-right");
    expect(normalizeOverlayCorner("BOTTOM_LEFT")).toBe("bottom-left");
    expect(normalizeOverlayCorner("invalid-corner")).toBe("top-right");
  });

  it("pauses Canvas video and disables backdropFilter blur when paused/eco/hidden", () => {
    const src = readSource("src/app/overlay/DeckifyOverlay.tsx");
    expect(src).toContain("el.pause?.();");
    expect(src).toContain("const shouldPlayCanvas = Boolean(shouldShowCanvas && isVisible && isPlaying && !ecoActive && !isDocHidden);");
    expect(src).not.toContain("backdropFilter");
    expect(src).not.toContain("margin: edge,");
    expect(src).toContain("sortedSyncedLyrics");
  });
});

describe("Phase 49-05: SearchTab voiceLevel leaf isolation (D-06, FE-FEAT-13)", () => {
  it("keeps voice_search_level inside throttled VoiceLevelMeter leaf and stops on unmount", () => {
    const src = readSource("src/features/library/SearchTab.tsx");
    expect(src).toContain("const VoiceLevelMeter: FC<");
    expect(src).toContain("VOICE_LEVEL_ACTIVE_THROTTLE_MS");
    expect(src).toContain("VOICE_LEVEL_ECO_THROTTLE_MS");
    expect(src).toContain("startInFlightRef");
    expect(src).toContain('if (voiceStateRef.current === "listening")');
    expect(src).toContain("<VoiceLevelMeter active={isListening} ecoActive={ecoActive} />");
  });
});

describe("Phase 49-05: SafeMode & Storage Cancel-first modals (D-16, FE-FEAT-19)", () => {
  it("places Cancel first with autoFocus in SafeModeRecoveryCard disable and override confirmations", () => {
    const src = readSource("src/features/settings/SafeModeRecoveryCard.tsx");
    const cancelDisableIdx = src.indexOf('data-testid="safe-mode-cancel-disable-btn"');
    const confirmDisableIdx = src.indexOf('data-testid="safe-mode-confirm-disable-btn"');
    expect(cancelDisableIdx).toBeGreaterThan(-1);
    expect(cancelDisableIdx).toBeLessThan(confirmDisableIdx);

    const cancelOverrideIdx = src.indexOf('data-testid="safe-mode-override-cancel-btn"');
    const confirmOverrideIdx = src.indexOf('data-testid="safe-mode-override-confirm-btn"');
    expect(cancelOverrideIdx).toBeGreaterThan(-1);
    expect(cancelOverrideIdx).toBeLessThan(confirmOverrideIdx);
    expect(src).toContain("if (runningDiagnostics || busyAction !== null) return;");
  });

  it("normalizes voice model IDs with a strict allowlist", () => {
    expect(normalizeVoiceModelId("ggml-tiny.bin")).toBe("tiny");
    expect(normalizeVoiceModelId("BASE")).toBe("base");
    expect(normalizeVoiceModelId("small")).toBe("small");
    expect(normalizeVoiceModelId("../../etc/passwd")).toBeNull();
    expect(normalizeVoiceModelId("unknown-model")).toBeNull();
  });

  it("routes voice model deletion through StorageClearConfirmModal with Cancel autoFocus", () => {
    const src = readSource("src/features/settings/StorageDashboardCard.tsx");
    expect(src).toContain('type ConfirmTarget = "all" | "spotify" | "voice_models" | null;');
    expect(src).toContain('onClick={() => setConfirmTarget("voice_models")}');
    expect(src).toContain('data-default-focus="true"');
  });
});

describe("Phase 49-05: LocalMusicTab cover path safety & virtualization (FE-FEAT-12)", () => {
  it("rejects traversal, backslashes, query/hash, leading slash, and control chars", () => {
    expect(isSafeLocalCoverValue("abc123.jpg")).toBe(true);
    expect(isSafeLocalCoverValue("../secret.png")).toBe(false);
    expect(isSafeLocalCoverValue("a\\b.png")).toBe(false);
    expect(isSafeLocalCoverValue("/etc/passwd")).toBe(false);
    expect(isSafeLocalCoverValue("cover.png?x=1")).toBe(false);
    expect(isSafeLocalCoverValue("cover.png#frag")).toBe(false);
    expect(isSafeLocalCoverValue("bad\u0000name.png")).toBe(false);

    expect(getCoverSrc({ path: "/music/a.mp3", cover_key: "../etc/passwd" })).toBeNull();
    expect(getCoverSrc({ path: "/music/a.mp3", artwork_url: "local-cover://../x" })).toBeNull();
    expect(getCoverSrc({ path: "/music/a.mp3", cover_key: "deadbeef.jpg" })).toBe(
      "local-cover://deadbeef.jpg",
    );
  });

  it("uses @tanstack/react-virtual in LocalMusicTab", () => {
    const src = readSource("src/features/local/LocalMusicTab.tsx");
    expect(src).toContain('from "@tanstack/react-virtual"');
    expect(src).toContain("useVirtualizer(");
    expect(src).toContain("VirtualizedLocalTrackList");
  });
});

describe("Phase 49-05: Playback & Settings HIGH fixes (FE-FEAT-15, FE-FEAT-16, FE-FEAT-18)", () => {
  it("guards ProgressScrubBar 0/0 NaN in NowPlayingTab", () => {
    const src = readSource("src/features/playback/NowPlayingTab.tsx");
    expect(src).toContain("const progressPercent = durationMs > 0");
  });

  it("applies clampedSinkLatency on lyric click seek in LyricsTab", () => {
    const src = readSource("src/features/playback/LyricsTab.tsx");
    expect(src).toContain("line.time_ms + trackOffsetMs + clampedSinkLatency");
  });

  it("clears optimisticVolumes and guards loadDevices races in DevicesTab", () => {
    const src = readSource("src/features/playback/DevicesTab.tsx");
    expect(src).toContain("clearOptimisticVolumes();");
    expect(src).toContain("loadSeqRef");
  });

  it("surfaces removeProfile errors in AccountsCard", () => {
    const src = readSource("src/features/settings/AccountsCard.tsx");
    expect(src).toContain('showToast(String(res.error || t("accounts.switchFailedToast")));');
  });
});
