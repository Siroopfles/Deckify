import { act, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { EpisodeItem, FeatureStatus, OfflineDownloadItem, StatusResponse, TrackItem } from "../contracts/types";
import { createDeckyUiMock } from "../test/deckyUiMock";

const { mockGetFeatureStatuses, mockGetImage, mockGetTrackCanvas, mockUseTriggerNavigation, eventListeners } = vi.hoisted(() => ({
  mockGetFeatureStatuses: vi.fn(),
  mockGetImage: vi.fn(),
  mockGetTrackCanvas: vi.fn(),
  mockUseTriggerNavigation: vi.fn(),
  eventListeners: new Map<string, Array<{ cb: (p: unknown) => void; token: symbol }>>(),
}));

vi.mock("@decky/ui", () => ({ ...createDeckyUiMock() }));
vi.mock("@decky/api", () => ({
  callable: () => vi.fn(),
  addEventListener: vi.fn((event: string, cb: (p: unknown) => void) => {
    const token = Symbol(event);
    eventListeners.set(event, [...(eventListeners.get(event) ?? []), { cb, token }]);
    return token;
  }),
  removeEventListener: vi.fn((event: string, token: unknown) => {
    eventListeners.set(event, (eventListeners.get(event) ?? []).filter((e) => e.token !== token));
  }),
  toaster: { toast: vi.fn() },
}));
vi.mock("../core/rpcClient", () => ({
  rpcClient: new Proxy({}, {
    get: (_t, prop: string) => {
      if (prop === "getFeatureStatuses") return (...args: unknown[]) => mockGetFeatureStatuses(...args);
      if (prop === "getImage") return (...args: unknown[]) => mockGetImage(...args);
      if (prop === "getTrackCanvas") return (...args: unknown[]) => mockGetTrackCanvas(...args);
      return vi.fn();
    },
  }),
}));
vi.mock("./hooks/useTriggerNavigation", () => ({ useTriggerNavigation: (opts: unknown) => mockUseTriggerNavigation(opts) }));
vi.mock("./components/DeckifyImage", () => ({
  DeckifyImage: ({ src }: { src?: string | null }) => <div data-testid="deckify-img" data-src={src ?? ""} />,
}));

import { useFeatureStatuses } from "./hooks/useFeatureStatuses";
import { useTrackCanvasUrl } from "./hooks/useTrackCanvasUrl";
import { useVirtualListJump } from "./hooks/useVirtualListJump";
import { OfflineBadge, OfflineDownloadButton, OfflineProgressBar, TravelModeBanner, clampOfflineProgress, getItemOfflineInfo } from "./components/OfflineStatusUI";
import { TrackRowItem } from "./components/TrackRowItem";
import { CollectionActionModal } from "./components/CollectionActionModal";
import { DeckifyPillButton, InteractiveRow, RoundBtn, focusHalo } from "./components/InteractiveRow";
import { SkeletonCard, SkeletonList, SkeletonLyrics, SkeletonRow } from "./components/SkeletonLoader";
import { PlaybackStatusPill, isDegradedFsmState } from "./components/PlaybackStatusPill";
import { Sidebar, SidebarBtn } from "./components/Sidebar";
import {
  ImageLruCache, ImageRequestQueue, clearImageCache, fetchWithQueueAndCache, imgMemoryCache, imgPending,
  isSafeDirectImageUrl, isSafeFetchableImageUrl, isSafeImageDataUri, isSafeLocalCoverUrl, isSafeLoopbackImageUrl,
  isSafeRemoteImageUrl, isValidCanvasUrl, resolveSafeArtworkUrl, resolveSafeDirectImageUrl, safeCssBackgroundImage,
} from "./components/imagePipeline";
import {
  CLASSIC_SPOTIFY_GREEN, STEAMOS_DECK_BLUE, clampAccentHsl, clearAccentCache, extractAccentFromDataUri,
  extractAccentFromImageData, hslToRgb, resolvePresetAccent, rgbToHsl,
} from "./utils/accentTheme";
import { computeListJump } from "./utils/listNavigation";
import { filterEpisodes, formatPlaybackSpeed, formatRemainingTime, getNextCycleSpeed, isSpokenContent } from "./utils/playback";
import {
  TRIGGER_DEBOUNCE_MS, TRIGGER_PRESS_THRESHOLD, TRIGGER_RELEASE_THRESHOLD, TRIGGER_REPEAT_DELAY_MS,
  TRIGGER_REPEAT_INTERVAL_MS, TriggerController,
} from "./utils/triggerController";

const emitEvent = (event: string, payload: unknown) => {
  for (const entry of eventListeners.get(event) ?? []) entry.cb(payload);
};
const makeTrack = (overrides: Partial<TrackItem> = {}): TrackItem => ({
  id: "t1", name: "Track 1", artist: "Artist 1", uri: "spotify:track:t1", duration_ms: 180000, ...overrides,
});
const makeFeature = (id: string, lastError?: string): FeatureStatus => ({
  feature_id: id, running: true, quarantined: false, ...(lastError !== undefined ? { last_error: lastError } : {}),
} as unknown as FeatureStatus);

describe("sharedTailR17Gap50", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetFeatureStatuses.mockReset();
    eventListeners.clear();
    clearImageCache();
    clearAccentCache();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  describe("useFeatureStatuses", () => {
    it("handles external statuses, refresh errors, empty responses, and quarantine events", async () => {
      const ext = [makeFeature("stats")];
      const { result, rerender, unmount } = renderHook(
        ({ statuses }: { statuses?: FeatureStatus[] }) => useFeatureStatuses(statuses),
        { initialProps: { statuses: ext as FeatureStatus[] | undefined } },
      );
      expect(result.current.featureStatuses).toEqual(ext);
      expect(mockGetFeatureStatuses).not.toHaveBeenCalled();

      mockGetFeatureStatuses.mockResolvedValueOnce({ ok: true, features: [makeFeature("stats", "prev-err"), makeFeature("soundtrack")] });
      rerender({ statuses: undefined });
      await act(async () => { await Promise.resolve(); });
      expect(result.current.featureStatuses).toHaveLength(2);

      mockGetFeatureStatuses.mockResolvedValueOnce({ ok: true, features: [] });
      act(() => emitEvent("feature_quarantined", { feature_id: "stats" }));
      expect(result.current.featureStatuses.find((f) => f.feature_id === "stats")?.last_error).toBe("prev-err");

      mockGetFeatureStatuses.mockRejectedValueOnce(new Error("boom"));
      mockGetFeatureStatuses.mockRejectedValueOnce(new Error("boom2"));
      act(() => {
        emitEvent("feature_quarantined", { feature_id: "stats", last_error: "new-err" });
        emitEvent("feature_quarantined", undefined);
      });
      expect(result.current.featureStatuses.find((f) => f.feature_id === "stats")?.last_error).toBe("new-err");

      mockGetFeatureStatuses.mockRejectedValueOnce(new Error("fail"));
      let refreshed: FeatureStatus[] = [];
      await act(async () => { refreshed = await result.current.refreshFeatureStatuses(); });
      expect(refreshed).toEqual([]);

      let resolveLater!: (v: unknown) => void;
      mockGetFeatureStatuses.mockReturnValueOnce(new Promise((r) => { resolveLater = r; }));
      const pending = result.current.refreshFeatureStatuses();
      unmount();
      act(() => emitEvent("feature_quarantined", { feature_id: "stats", last_error: "after-unmount" }));
      await act(async () => {
        resolveLater({ ok: true, features: [makeFeature("stats")] });
        await pending;
      });
    });

    it("handles initial mount fetch rejection silently", async () => {
      mockGetFeatureStatuses.mockRejectedValueOnce(new Error("offline"));
      const { result } = renderHook(() => useFeatureStatuses());
      await act(async () => { await Promise.resolve(); });
      expect(result.current.featureStatuses).toEqual([]);
    });
  });

  describe("OfflineStatusUI", () => {
    it("covers clampOfflineProgress, getItemOfflineInfo, badges, progress, button, and banner", () => {
      expect(clampOfflineProgress(Number.NaN)).toBe(0);
      expect(clampOfflineProgress(-5)).toBe(0);
      expect(clampOfflineProgress(140)).toBe(100);
      expect(clampOfflineProgress(42.6)).toBe(43);

      const downloads: Record<string, OfflineDownloadItem> = {
        "spotify:playlist:1": { uri: "spotify:playlist:1", offline_state: "downloading", offline_progress: 55 } as unknown as OfflineDownloadItem,
      };
      expect(getItemOfflineInfo({}, downloads)).toEqual({ state: "not_downloaded", progress: 0 });
      expect(getItemOfflineInfo({ uri: "spotify:playlist:1" }, downloads)).toEqual({ state: "downloading", progress: 55 });
      expect(getItemOfflineInfo({ uri: "spotify:playlist:2", offline_state: "downloaded", offline_progress: 100 }, downloads)).toEqual({ state: "downloaded", progress: 100 });

      const onClick = vi.fn();
      const onExit = vi.fn();
      const { rerender, container } = render(
        <div>
          <OfflineBadge state="downloaded" progress={100} />
          <OfflineBadge state="downloading" progress={40} />
          <OfflineBadge state="not_downloaded" progress={0} />
          <OfflineProgressBar progress={60} />
          <OfflineDownloadButton state="downloaded" progress={100} onClick={onClick} compact />
          <TravelModeBanner onExitTravelMode={onExit} />
        </div>,
      );
      const dlBtn = screen.getByText("Remove Download").closest("button")!;
      fireEvent.focus(dlBtn);
      expect(dlBtn.style.outline).toContain("solid");
      fireEvent.blur(dlBtn);
      expect(dlBtn.style.outline).toBe("");
      fireEvent.click(dlBtn);
      expect(onClick).toHaveBeenCalledTimes(1);

      const exitBtn = screen.getByText("Exit Travel Mode").closest("button")!;
      fireEvent.focus(exitBtn);
      fireEvent.blur(exitBtn);
      fireEvent.click(exitBtn);
      expect(onExit).toHaveBeenCalledTimes(1);
      expect(screen.getByText("Offline Travel Mode")).toBeTruthy();

      rerender(
        <div>
          <OfflineDownloadButton state="downloading" progress={25} onClick={onClick} />
          <OfflineDownloadButton state="not_downloaded" progress={0} onClick={onClick} />
          <TravelModeBanner message="Custom Travel" />
        </div>,
      );
      expect(screen.getByText("Downloading 25%")).toBeTruthy();
      expect(screen.getByText("Download for Offline")).toBeTruthy();
      expect(screen.getByText("Custom Travel")).toBeTruthy();
      expect(container.querySelector("button")?.textContent).not.toContain("Exit");
    });
  });

  describe("TrackRowItem", () => {
    it("covers active grab, non-grabbed row, context menu, focus, and missing optional fields", () => {
      vi.useFakeTimers();
      vi.setSystemTime(1000);
      const onPlay = vi.fn();
      const onToggleLike = vi.fn();
      const onOpenActions = vi.fn();
      const onFocus = vi.fn();
      const onCommitGrab = vi.fn();
      const onGrabTrack = vi.fn();
      const onRemoveTrack = vi.fn();

      const { rerender, container } = render(
        <TrackRowItem
          track={makeTrack({ id: undefined, uri: undefined, name: "", _rowKey: undefined, is_liked: true, artwork_url: "data:image/png;base64,AA==" })}
          index={0} allTracks={[makeTrack({ uri: "spotify:track:a" }), makeTrack({ uri: undefined })]}
          onPlayTrack={onPlay} onToggleLike={onToggleLike} onOpenActions={onOpenActions}
          onFocus={onFocus} hasActiveGrab isGrabbed onCommitGrab={onCommitGrab}
        />,
      );
      const row = container.querySelector('[data-deckify-list-item="true"]')!;
      fireEvent.focus(row);
      expect(onFocus).toHaveBeenCalledTimes(2);
      fireEvent.contextMenu(row);
      expect(onOpenActions).toHaveBeenCalledTimes(1);
      fireEvent.click(row);
      expect(onCommitGrab).toHaveBeenCalledTimes(1);

      rerender(
        <TrackRowItem
          track={makeTrack({ id: "t2", is_liked: false })} index={1}
          onPlayTrack={onPlay} onToggleLike={onToggleLike} onOpenActions={onOpenActions}
          hasActiveGrab isGrabbed={false} onGrabTrack={onGrabTrack}
        />,
      );
      vi.setSystemTime(1200);
      fireEvent.click(container.querySelector('[data-deckify-list-item="true"]')!);
      expect(onGrabTrack).toHaveBeenCalledTimes(1);
      fireEvent.click(container.querySelector('span[aria-label="Like"]')!);
      expect(onToggleLike).toHaveBeenCalledWith("t2");
      fireEvent.click(container.querySelector('span[aria-label="More actions"]')!);
      expect(onOpenActions).toHaveBeenCalledTimes(2);

      rerender(
        <TrackRowItem
          track={makeTrack({ id: undefined, duration_ms: undefined })} index={2}
          onPlayTrack={onPlay} onToggleLike={onToggleLike} onOpenActions={onOpenActions}
          canReorder canRemove isGrabbed onGrabTrack={onGrabTrack} onRemoveTrack={onRemoveTrack}
        />,
      );
      vi.setSystemTime(1400);
      fireEvent.click(container.querySelector('[data-deckify-list-item="true"]')!);
      expect(onGrabTrack).toHaveBeenCalledTimes(2);
      fireEvent.click(container.querySelector('div[aria-label="Like"]')!);
      expect(onToggleLike).toHaveBeenCalledTimes(1);
      fireEvent.click(container.querySelector('[data-testid="track-row-more-actions"]')!);
      expect(onOpenActions).toHaveBeenCalledTimes(3);
      fireEvent.click(container.querySelector('div[aria-label="Reorder"]')!);
      expect(onGrabTrack).toHaveBeenCalledTimes(3);
      fireEvent.click(container.querySelector('div[aria-label="Delete"]')!);
      expect(onRemoveTrack).toHaveBeenCalledTimes(1);
    });
  });

  describe("imagePipeline", () => {
    it("validates URLs, safeCssBackgroundImage, LRU cache, queue abort/throw, and shared fetch", async () => {
      const png = "data:image/png;base64,iVBORw0KGgo=";
      expect(isSafeImageDataUri(png)).toBe(true);
      expect(isSafeImageDataUri("data:image/svg+xml;base64,PHN2Zz4=")).toBe(false);
      expect(isSafeLoopbackImageUrl("http://127.0.0.1:8080/a.png")).toBe(true);
      expect(isSafeLoopbackImageUrl("https://user:pass@localhost/a.png")).toBe(false);
      expect(isSafeLoopbackImageUrl("http://127.0.0.1/bad\\path")).toBe(false);
      expect(isSafeLoopbackImageUrl("not-a-url")).toBe(false);
      expect(isSafeDirectImageUrl(png)).toBe(true);
      expect(resolveSafeDirectImageUrl("https://evil.test/x.png")).toBeNull();
      expect(isSafeRemoteImageUrl("https://i.scdn.co/image/abc")).toBe(true);
      expect(isSafeRemoteImageUrl("http://i.scdn.co/image/abc")).toBe(false);
      expect(isSafeRemoteImageUrl("https://u:p@i.scdn.co/image/abc")).toBe(false);
      const localCover = `local-cover://${"a".repeat(64)}`;
      expect(isSafeLocalCoverUrl(localCover)).toBe(true);
      expect(isSafeFetchableImageUrl(localCover)).toBe(true);
      expect(resolveSafeArtworkUrl("")).toBeNull();
      expect(resolveSafeArtworkUrl("https://evil.test/x.png")).toBeNull();
      expect(resolveSafeArtworkUrl(localCover)).toBe(localCover);
      expect(isValidCanvasUrl("https://canvaz.scdn.co/x.mp4")).toBe(true);
      expect(isValidCanvasUrl("https://scdn.co/x.mp4")).toBe(true);
      expect(isValidCanvasUrl("https://u:p@scdn.co/x.mp4")).toBe(false);
      expect(safeCssBackgroundImage("http://127.0.0.1/a(b).png")).toBeUndefined();
      expect(safeCssBackgroundImage("https://i.scdn.co/image/1", png)).toBe(`url("${png}")`);
      expect(safeCssBackgroundImage("https://i.scdn.co/image/1", "https://evil.test")).toBeUndefined();

      const cache = new ImageLruCache(2);
      cache.set("a", "1"); cache.set("b", "2");
      expect(cache.get("a")).toBe("1");
      cache.set("c", "3");
      expect(cache.has("b")).toBe(false);
      cache.set("a", "1b");
      expect(cache.size).toBe(2);
      cache.clear();
      expect(cache.size).toBe(0);

      const q = new ImageRequestQueue(1);
      const preAborted = new AbortController(); preAborted.abort();
      await expect(q.enqueue(() => Promise.resolve(1), preAborted.signal)).rejects.toThrow("aborted");

      let releaseFirst!: () => void;
      const p1 = q.enqueue(() => new Promise<string>((r) => { releaseFirst = () => r("first"); }));
      const ac2 = new AbortController();
      const p2 = q.enqueue(() => Promise.resolve("queued"), ac2.signal);
      expect(q.pending).toBe(1); expect(q.active).toBe(1);
      ac2.abort();
      await expect(p2).rejects.toThrow("aborted");
      const p3 = q.enqueue(() => { throw new Error("sync-fail"); });
      releaseFirst();
      await expect(p1).resolves.toBe("first");
      await expect(p3).rejects.toThrow("sync-fail");

      expect(await fetchWithQueueAndCache(png)).toBe(png);
      expect(await fetchWithQueueAndCache("https://evil.test/x.png")).toBeNull();
      expect(await fetchWithQueueAndCache("https://i.scdn.co/image/ab", { signal: preAborted.signal })).toBeNull();

      let resolveImg!: (v: unknown) => void;
      mockGetImage.mockReturnValueOnce(new Promise((r) => { resolveImg = r; }));
      const sharedUrl = "https://i.scdn.co/image/shared";
      const f1 = fetchWithQueueAndCache(sharedUrl);
      const acShared = new AbortController();
      const f2 = fetchWithQueueAndCache(sharedUrl, { signal: acShared.signal });
      const f3 = fetchWithQueueAndCache(sharedUrl, { signal: new AbortController().signal });
      expect(imgPending.has(sharedUrl)).toBe(true);
      acShared.abort();
      await expect(f2).resolves.toBeNull();
      resolveImg({ ok: true, data_url: png });
      await expect(f1).resolves.toBe(png);
      await expect(f3).resolves.toBe(png);
      expect(await fetchWithQueueAndCache(sharedUrl)).toBe(png);
      expect(imgMemoryCache.get(sharedUrl)).toBe(png);

      mockGetImage.mockResolvedValueOnce({ ok: false });
      expect(await fetchWithQueueAndCache("https://i.scdn.co/image/bad")).toBeNull();
      mockGetImage.mockRejectedValueOnce(new Error("net"));
      expect(await fetchWithQueueAndCache("https://i.scdn.co/image/err")).toBeNull();
    });
  });

  describe("useVirtualListJump", () => {
    it("handles L2/R2 trigger navigation, loadMore, empty labels, and onAction", () => {
      const onFocusedIndexChange = vi.fn();
      const onLoadMore = vi.fn();
      const scrollToIndex = vi.fn();
      const { result, rerender } = renderHook(
        ({ labels, initialFocusedIndex }: { labels: string[]; initialFocusedIndex: number }) =>
          useVirtualListJump({ labels, enabled: true, sortedAz: false, pageSize: 2, initialFocusedIndex, onFocusedIndexChange, onLoadMore }),
        { initialProps: { labels: ["A", "B", "C"], initialFocusedIndex: 0 } },
      );
      result.current.virtualListRef.current = { scrollToIndex } as unknown as NonNullable<typeof result.current.virtualListRef.current>;
      act(() => result.current.handleFocusedIndexChange(2));
      expect(onFocusedIndexChange).toHaveBeenCalledWith(2);

      const opts = mockUseTriggerNavigation.mock.calls.at(-1)?.[0] as { onTrigger: (s: "L2" | "R2") => void; onAction: () => void };
      opts.onAction();
      opts.onTrigger("R2");
      expect(scrollToIndex).toHaveBeenCalledWith(2, { align: "center", focus: true });
      expect(onLoadMore).toHaveBeenCalledTimes(1);
      opts.onTrigger("L2");
      expect(scrollToIndex).toHaveBeenLastCalledWith(0, { align: "center", focus: true });

      rerender({ labels: [], initialFocusedIndex: -1 });
      (mockUseTriggerNavigation.mock.calls.at(-1)?.[0] as { onTrigger: (s: "L2" | "R2") => void }).onTrigger("R2");
      expect(scrollToIndex).toHaveBeenCalledTimes(2);
    });
  });

  describe("accentTheme", () => {
    it("covers presets, color conversions, image extraction, and data URI cache/error paths", async () => {
      expect(resolvePresetAccent("steamos_blue")).toEqual(STEAMOS_DECK_BLUE);
      expect(resolvePresetAccent()).toEqual(CLASSIC_SPOTIFY_GREEN);
      expect(rgbToHsl(100, 100, 100)).toEqual({ h: 0, s: 0, l: 100 / 255 });
      expect(rgbToHsl(255, 0, 128).h).toBeGreaterThan(300);
      expect(rgbToHsl(255, 128, 0).h).toBeGreaterThan(0);
      expect(rgbToHsl(0, 255, 100).h).toBeGreaterThan(100);
      expect(rgbToHsl(0, 100, 255).h).toBeGreaterThan(200);
      expect(hslToRgb(0, 0, 0.5)).toEqual({ r: 128, g: 128, b: 128 });
      expect(hslToRgb(20, 0.8, 0.4).r).toBeGreaterThan(0);
      expect(hslToRgb(210, 0.8, 0.7).b).toBeGreaterThan(0);
      expect(clampAccentHsl(120, 0.1, 0.9)).toEqual({ h: 120, s: 0.45, l: 0.75 });

      const emptyPixels = new Uint8ClampedArray([0, 0, 0, 0, 10, 10, 10, 255, 250, 250, 250, 255]);
      expect(extractAccentFromImageData(emptyPixels)).toEqual(CLASSIC_SPOTIFY_GREEN);
      const redPixels = new Uint8ClampedArray([220, 30, 30, 255]);
      expect(extractAccentFromImageData(redPixels).hex).toMatch(/^#[0-9A-F]{6}$/);
      expect(await extractAccentFromDataUri("")).toEqual(CLASSIC_SPOTIFY_GREEN);

      const OrigImage = globalThis.Image;
      let shouldError = false;
      class FakeImage {
        onload: (() => void) | null = null;
        onerror: (() => void) | null = null;
        set src(_v: string) { queueMicrotask(() => (shouldError ? this.onerror?.() : this.onload?.())); }
      }
      globalThis.Image = FakeImage as unknown as typeof Image;
      const getCtxSpy = vi.spyOn(HTMLCanvasElement.prototype, "getContext");

      shouldError = true;
      expect(await extractAccentFromDataUri("data:image/png;base64,err")).toEqual(CLASSIC_SPOTIFY_GREEN);
      shouldError = false;
      getCtxSpy.mockReturnValueOnce(null);
      expect(await extractAccentFromDataUri("data:image/png;base64,noctx")).toEqual(CLASSIC_SPOTIFY_GREEN);
      getCtxSpy.mockReturnValue({ drawImage: vi.fn(), getImageData: () => ({ data: redPixels }) } as unknown as CanvasRenderingContext2D);
      const first = await extractAccentFromDataUri("data:image/png;base64,ok", "k1");
      expect(await extractAccentFromDataUri("data:image/png;base64,ok", "k1")).toEqual(first);
      for (let i = 0; i < 65; i++) await extractAccentFromDataUri(`data:image/png;base64,${i}`, `k-${i}`);
      globalThis.Image = OrigImage;
    });
  });

  describe("listNavigation", () => {
    it("covers empty, single, sortedAz anchors, and unsorted page bounds", () => {
      expect(computeListJump([], 0, 1, 5, false)).toBeNull();
      expect(computeListJump(["!bang"], 0, 1, 5, true)).toEqual({ targetIndex: 0, badge: "#", shouldLoadMore: true });
      expect(computeListJump(["Alpha"], -2, -1, 5, false)).toEqual({ targetIndex: 0, badge: "1 / 1", shouldLoadMore: false });
      const az = ["Alpha", "Apricot", "Beta", "Bison", "Gamma"];
      expect(computeListJump(az, 0, 1, 2, true)).toEqual({ targetIndex: 2, badge: "B", shouldLoadMore: false });
      expect(computeListJump(az, 4, 1, 2, true)).toEqual({ targetIndex: 4, badge: "G", shouldLoadMore: true });
      expect(computeListJump(az, 4, -1, 2, true)).toEqual({ targetIndex: 2, badge: "B", shouldLoadMore: false });
      expect(computeListJump(az, 0, -1, 2, true)).toEqual({ targetIndex: 0, badge: "A", shouldLoadMore: false });
      expect(computeListJump(["a", "b", "c"], 1, 1, 5, false)?.targetIndex).toBe(2);
      expect(computeListJump(["a", "b", "c"], 1, -1, 5, false)?.targetIndex).toBe(0);
      expect(computeListJump(["a", "b", "c"], 0, 1, 0, false)?.targetIndex).toBe(1);
    });
  });

  describe("CollectionActionModal", () => {
    it("covers header fallbacks, offline/pin/playlist actions, and focus restore", () => {
      vi.useFakeTimers();
      vi.setSystemTime(1000);
      const returnTarget = document.createElement("button");
      const focusSpy = vi.spyOn(returnTarget, "focus");
      const onAfterClose = vi.fn();
      const onClose = vi.fn();
      const onPlay = vi.fn();
      const onTogglePin = vi.fn();
      const onToggleOffline = vi.fn();
      const onMoveToFolder = vi.fn();
      const onCleanPlaylist = vi.fn();

      const { rerender, unmount } = render(
        <CollectionActionModal
          collection={{ uri: "spotify:playlist:1", name: "My List", type: "playlist", is_editable: true }}
          isPinned={false} atLimit offlineState="downloading" offlineProgress={50}
          returnFocusTarget={returnTarget} onAfterCloseRestoreFocus={onAfterClose}
          onClose={onClose} onPlay={onPlay} onTogglePin={onTogglePin}
          onToggleOfflineDownload={onToggleOffline} onMoveToFolder={onMoveToFolder} onCleanPlaylist={onCleanPlaylist}
        />,
      );
      fireEvent.click(screen.getByTestId("collection-offline-toggle"));
      fireEvent.click(screen.getByTestId("collection-move-to-folder"));
      fireEvent.click(screen.getByTestId("collection-action-clean-playlist"));
      fireEvent.click(screen.getByText(/Edit playlist details/i));
      fireEvent.click(screen.getByText(/Delete playlist/i));
      expect(onToggleOffline).toHaveBeenCalledTimes(1);
      expect(onMoveToFolder).toHaveBeenCalledTimes(1);
      expect(onCleanPlaylist).toHaveBeenCalledTimes(1);

      rerender(<CollectionActionModal collection={{ uri: "spotify:album:1", name: "Album", type: "album", image_url: "data:image/png;base64,AA==" }} isPinned atLimit={false} offlineState="downloaded" onClose={onClose} onPlay={onPlay} onTogglePin={onTogglePin} />);
      rerender(<CollectionActionModal collection={{ uri: "spotify:liked", name: "Liked", type: "liked_songs" }} isPinned={false} atLimit={false} onClose={onClose} onPlay={onPlay} onTogglePin={onTogglePin} />);
      rerender(<CollectionActionModal collection={{ uri: "spotify:other", name: "Other", type: "unknown" as unknown as "playlist" }} isPinned={false} atLimit={false} onClose={onClose} onPlay={onPlay} onTogglePin={onTogglePin} onAfterCloseRestoreFocus={onAfterClose} />);
      unmount();
      expect(focusSpy).toHaveBeenCalled();
      expect(onAfterClose).toHaveBeenCalledTimes(1);
    });
  });

  describe("InteractiveRow", () => {
    it("covers focusHalo, RoundBtn, InteractiveRow 80ms dedupe, and DeckifyPillButton", () => {
      vi.useFakeTimers();
      vi.setSystemTime(1000);
      expect(focusHalo(true).zIndex).toBe(2);
      expect(focusHalo(false).zIndex).toBe(0);
      const onClick = vi.fn(); const onFocus = vi.fn(); const onBlur = vi.fn(); const onRound = vi.fn(); const onPill = vi.fn();

      render(
        <div>
          <RoundBtn onClick={onRound} accent data-testid="round-btn">R</RoundBtn>
          <InteractiveRow onClick={onClick} onFocus={onFocus} onBlur={onBlur} data-testid="i-row">Row</InteractiveRow>
          <DeckifyPillButton onClick={onPill} active data-testid="pill-btn">Pill</DeckifyPillButton>
        </div>,
      );
      const round = screen.getByTestId("round-btn");
      fireEvent.focus(round); fireEvent.blur(round); fireEvent.click(round);
      expect(onRound).toHaveBeenCalledTimes(1);

      const row = screen.getByTestId("i-row");
      fireEvent.focus(row); fireEvent.blur(row); fireEvent.mouseEnter(row); fireEvent.mouseLeave(row);
      fireEvent.click(row); fireEvent.click(row);
      expect(onClick).toHaveBeenCalledTimes(1);
      vi.setSystemTime(1100);
      fireEvent.click(row);
      expect(onClick).toHaveBeenCalledTimes(2);
      expect(onFocus).toHaveBeenCalledTimes(2);
      expect(onBlur).toHaveBeenCalledTimes(2);

      const pill = screen.getByTestId("pill-btn");
      fireEvent.focus(pill); fireEvent.blur(pill); fireEvent.click(pill);
      expect(onPill).toHaveBeenCalledTimes(1);
    });
  });

  describe("useTrackCanvasUrl", () => {
    it("handles disabled, valid, invalid, rejected, and stale responses", async () => {
      const { result, rerender, unmount } = renderHook(
        ({ enabled, uri }: { enabled: boolean; uri: string }) => useTrackCanvasUrl(enabled, uri),
        { initialProps: { enabled: false, uri: "spotify:track:1" } },
      );
      expect(result.current).toBeNull();
      expect(mockGetTrackCanvas).not.toHaveBeenCalled();

      mockGetTrackCanvas.mockResolvedValueOnce({ ok: true, canvas_url: "https://canvaz.scdn.co/v.mp4" });
      rerender({ enabled: true, uri: "spotify:track:1" });
      await act(async () => { await Promise.resolve(); });
      expect(result.current).toBe("https://canvaz.scdn.co/v.mp4");

      mockGetTrackCanvas.mockResolvedValueOnce({ ok: true, canvas_url: "https://evil.test/v.mp4" });
      rerender({ enabled: true, uri: "spotify:track:2" });
      await act(async () => { await Promise.resolve(); });
      expect(result.current).toBeNull();

      mockGetTrackCanvas.mockRejectedValueOnce(new Error("fail"));
      rerender({ enabled: true, uri: "spotify:track:3" });
      await act(async () => { await Promise.resolve(); });
      expect(result.current).toBeNull();

      let resolveStale!: (v: unknown) => void;
      mockGetTrackCanvas.mockReturnValueOnce(new Promise((r) => { resolveStale = r; }));
      rerender({ enabled: true, uri: "spotify:track:4" });
      unmount();
      await act(async () => { resolveStale({ ok: true, canvas_url: "https://canvaz.scdn.co/stale.mp4" }); await Promise.resolve(); });
    });
  });

  describe("SkeletonLoader", () => {
    it("injects keyframes once and renders all skeleton components", () => {
      render(<div><SkeletonRow /><SkeletonCard /><SkeletonLyrics /><SkeletonList count={3} gap={4} /></div>);
      expect(document.querySelectorAll("#deckify-skeleton-keyframes")).toHaveLength(1);
      expect(screen.getByTestId("skeleton-card")).toBeTruthy();
      expect(screen.getAllByTestId("skeleton-lyric-line")).toHaveLength(4);
      expect(screen.getByTestId("skeleton-list").children).toHaveLength(3);
    });
  });

  describe("playback utils", () => {
    it("covers speed cycle, formatting, spoken detection, episode filter, and remaining time", () => {
      expect(getNextCycleSpeed(0.75)).toBe(1.0);
      expect(getNextCycleSpeed(9.9)).toBe(1.0);
      expect(formatPlaybackSpeed(-1)).toBe("1.0x");
      expect(formatPlaybackSpeed(1.25)).toBe("1.25x");
      expect(formatPlaybackSpeed(1.33)).toBe("1.33x");
      expect(isSpokenContent(null)).toBe(false);
      expect(isSpokenContent({ media_type: "episode" } as unknown as TrackItem)).toBe(true);
      expect(isSpokenContent({ media_type: "track" } as unknown as TrackItem)).toBe(false);
      expect(isSpokenContent({ uri: "spotify:chapter:1" } as unknown as TrackItem)).toBe(true);
      expect(isSpokenContent({ album: "" } as unknown as TrackItem)).toBe(true);
      expect(isSpokenContent({ album: "LP", uri: "spotify:track:1" } as unknown as TrackItem)).toBe(false);

      const eps = [
        { id: "1", fully_played: true }, { id: "2", fully_played: false }, { id: "3", fully_played: false, resume_position_ms: 5000 },
      ] as unknown as EpisodeItem[];
      expect(filterEpisodes(eps, "all")).toHaveLength(3);
      expect(filterEpisodes(eps, "unplayed").map((e) => e.id)).toEqual(["2"]);
      expect(filterEpisodes(eps, "in_progress").map((e) => e.id)).toEqual(["3"]);
      expect(formatRemainingTime(undefined)).toBe("");
      expect(formatRemainingTime(1000, 2000)).toBe("");
      expect(formatRemainingTime(30000, -5)).toBe("<1m left");
      expect(formatRemainingTime(180000, 60000)).toBe("2m left");
    });
  });

  describe("TriggerController", () => {
    it("covers invalid inputs, hysteresis, debounce, hold-to-repeat, and reset", () => {
      const tc = new TriggerController();
      expect(tc.processTrigger("L2", Number.NaN, 0)).toBe(false);
      expect(tc.processTrigger("L2", 0.5, 10)).toBe(false);
      expect(tc.processTrigger("L2", TRIGGER_PRESS_THRESHOLD, 100)).toBe(true);
      expect(tc.processTrigger("L2", TRIGGER_RELEASE_THRESHOLD, 120)).toBe(false);
      expect(tc.processTrigger("L2", TRIGGER_PRESS_THRESHOLD, 100 + TRIGGER_DEBOUNCE_MS - 10)).toBe(false);
      expect(tc.processTrigger("L2", TRIGGER_PRESS_THRESHOLD, 500)).toBe(true);
      expect(tc.processTrigger("L2", 0.9, 500 + TRIGGER_REPEAT_DELAY_MS)).toBe(true);
      expect(tc.processTrigger("L2", 0.9, 500 + TRIGGER_REPEAT_DELAY_MS + 50)).toBe(false);
      expect(tc.processTrigger("L2", 0.9, 500 + TRIGGER_REPEAT_DELAY_MS + TRIGGER_REPEAT_INTERVAL_MS)).toBe(true);
      expect(tc.getChannelState("L2").armed).toBe(false);
      tc.reset();
      expect(tc.getChannelState("L2").armed).toBe(true);
    });
  });

  describe("PlaybackStatusPill", () => {
    it("covers degraded states, rate_limited, remote device pill, and retry button", () => {
      expect(isDegradedFsmState("error")).toBe(true);
      expect(isDegradedFsmState("playing")).toBe(false);
      const onRetry = vi.fn();
      const { rerender, container } = render(<PlaybackStatusPill state="playing" deviceScope="remote" deviceName="  Living Room  " />);
      expect(screen.getByTestId("playback-remote-device-pill").textContent).toContain("Playing on Living Room");
      rerender(<PlaybackStatusPill state="playing" deviceScope="remote" deviceName="   " />);
      expect(container.firstChild).toBeNull();
      rerender(<PlaybackStatusPill state="reconnecting" reason="rate_limited" onRetry={onRetry} />);
      expect(screen.getByTestId("playback-status-pill").textContent).toContain("Rate limited");
      fireEvent.click(screen.getByTestId("playback-status-retry-btn"));
      expect(onRetry).toHaveBeenCalledTimes(1);
      rerender(<PlaybackStatusPill state="error" reason="timeout" />);
      expect(screen.getByTestId("playback-status-pill").textContent).toContain("Playback error: timeout");
      rerender(<PlaybackStatusPill state="offline" />);
      expect(screen.getByTestId("playback-status-pill").textContent).toContain("Offline");
    });
  });

  describe("Sidebar", () => {
    it("covers SidebarBtn focus, feature gating, now-playing callbacks, and footer close", () => {
      vi.useFakeTimers();
      vi.setSystemTime(1000);
      const onSelectMode = vi.fn(); const onFocusTrack = vi.fn(); const onOpenActions = vi.fn(); const closeModal = vi.fn();
      const { rerender } = render(
        <div>
          <SidebarBtn id="discovery" label="DiscoveryBtn" icon={<span />} active={false} onSelect={onSelectMode} />
          <Sidebar
            mode="now_playing" onSelectMode={onSelectMode}
            status={{ track: makeTrack({ artwork_url: "data:image/png;base64,AA==" }) } as unknown as StatusResponse}
            closeModal={closeModal} onFocusTrack={onFocusTrack} onOpenActions={onOpenActions}
            featureStatuses={[
              { feature_id: "stats", running: false, quarantined: true } as unknown as FeatureStatus,
              { feature_id: "soundtrack", running: false, quarantined: true } as unknown as FeatureStatus,
            ]}
          />
        </div>,
      );
      const homeBtn = screen.getByText("DiscoveryBtn");
      fireEvent.focus(homeBtn); fireEvent.blur(homeBtn); fireEvent.click(homeBtn);
      expect(onSelectMode).toHaveBeenCalledWith("discovery");
      const np = screen.getByText("Track 1").closest('[tabindex="0"]')!;
      fireEvent.focus(np); fireEvent.blur(np); fireEvent.click(np);
      expect(onFocusTrack).toHaveBeenCalledTimes(4);
      expect(onSelectMode).toHaveBeenCalledWith("now_playing");
      expect(onOpenActions).not.toHaveBeenCalled();
      fireEvent.click(screen.getByText(/Back to Steam/i));
      expect(closeModal).toHaveBeenCalledTimes(1);

      rerender(<Sidebar mode="playlists" onSelectMode={onSelectMode} status={{ track: makeTrack() } as unknown as StatusResponse} />);
      vi.setSystemTime(1200);
      fireEvent.click(screen.getByText("Track 1").closest('[tabindex="0"]')!);
      expect(onSelectMode).toHaveBeenCalledWith("now_playing");
      fireEvent.click(screen.getByText(/Back to Steam/i));
    });
  });
});
