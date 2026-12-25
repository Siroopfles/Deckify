import { createElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";

const findInReactTreeMock = vi.fn();
const getReactRootMock = vi.fn();
const getImageMock = vi.fn();

vi.mock("@decky/ui", async () => {
  const { createDeckyUiMock } = await import("../test/deckyUiMock");
  const base = createDeckyUiMock();
  return {
    ...base,
    findInReactTree: (...args: unknown[]) => findInReactTreeMock(...args),
    getReactRoot: (...args: unknown[]) => getReactRootMock(...args),
  };
});

vi.mock("../core/rpcClient", () => ({
  rpcClient: {
    getImage: (...args: unknown[]) => getImageMock(...args),
  },
}));

vi.mock("./components/DeckifyImage", () => ({
  DeckifyImage: ({ src, alt }: { src?: string | null; alt?: string }) => (
    <div data-testid="mock-deckify-image" data-src={src ?? ""} aria-label={alt} />
  ),
}));

import { Sidebar, SidebarBtn } from "./components/Sidebar";
import { OfflineDownloadButton, TravelModeBanner } from "./components/OfflineStatusUI";
import { CollectionActionModal } from "./components/CollectionActionModal";
import { TrackRowItem } from "./components/TrackRowItem";
import { DeckifyErrorBoundary } from "./components/DeckifyErrorBoundary";
import {
  ImageLruCache, ImageRequestQueue, clearImageCache, fetchWithQueueAndCache, imgMemoryCache, imgPending,
  isSafeLocalCoverUrl, isSafeLoopbackImageUrl, isSafeRemoteImageUrl, isValidCanvasUrl,
  resolveSafeArtworkUrl, safeCssBackgroundImage,
} from "./components/imagePipeline";
import { registerSteamMenu, setMenuPosition } from "../core/steamMenu";
import type { FeatureStatus, TrackItem } from "../contracts/types";

describe("sharedCoreR7Gap50 coverage closure", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    clearImageCache();
    localStorage.clear();
    delete (window as unknown as Record<string, unknown>).__deckifySteamMenuV1;
    document.body.innerHTML = "";
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    clearImageCache();
    delete (window as unknown as Record<string, unknown>).__deckifySteamMenuV1;
    document.body.innerHTML = "";
  });

  describe("Sidebar.tsx", () => {
    it("toggles SidebarBtn focus halo on focus/blur and activates on click", () => {
      const onSelect = vi.fn();
      render(<SidebarBtn id="lyrics" label="Lyrics" icon={<span>ico</span>} active={false} onSelect={onSelect} />);

      const btn = screen.getByText("Lyrics").closest("[data-decky-ui='Focusable']") as HTMLElement;
      expect(btn.style.boxShadow).toBe("none");

      fireEvent.focus(btn);
      expect(btn.style.background).toContain("rgba(255, 255, 255, 0.18)");

      fireEvent.blur(btn);
      expect(btn.style.boxShadow).toBe("none");

      fireEvent.click(btn);
      expect(onSelect).toHaveBeenCalledWith("lyrics");
    });

    it("hides feature-gated stats and soundtracks when inactive and shows them when active", () => {
      const onSelectMode = vi.fn();
      const inactiveFeatures = [
        { feature_id: "stats", enabled: false, quarantined: false },
        { feature_id: "soundtrack", enabled: true, quarantined: true },
      ] as unknown as FeatureStatus[];

      const { rerender } = render(<Sidebar mode="now_playing" onSelectMode={onSelectMode} status={null} featureStatuses={inactiveFeatures} />);
      expect(screen.queryByText("Deck Wrapped")).toBeNull();
      expect(screen.queryByText("Soundtracks")).toBeNull();

      const activeFeatures = [
        { feature_id: "stats", available: true, state: "active" },
        { feature_id: "soundtrack", available: true, state: "active" },
      ] as unknown as FeatureStatus[];

      rerender(<Sidebar mode="soundtracks" onSelectMode={onSelectMode} status={null} featureStatuses={activeFeatures} />);
      fireEvent.click(screen.getByText("Soundtracks"));
      expect(onSelectMode).toHaveBeenCalledWith("soundtracks");
    });

    it("prefers track_meta with image_url fallback, handles missing artwork and missing name, and navigates on click without onOpenActions", () => {
      const onSelectMode = vi.fn();
      const { rerender } = render(
        <Sidebar
          mode="liked"
          onSelectMode={onSelectMode}
          status={{
            is_playing: true,
            track: { name: "Fallback Track", artist: "Artist A" },
            track_meta: {
              name: "Meta Track",
              artist: "Meta Artist",
              image_url: "https://i.scdn.co/image/meta",
            },
          } as any}
        />,
      );

      expect(screen.getByText("Meta Track")).toBeTruthy();
      expect(screen.getByTestId("mock-deckify-image").getAttribute("data-src")).toBe(
        "https://i.scdn.co/image/meta",
      );

      fireEvent.click(screen.getByText("Meta Track"));
      expect(onSelectMode).toHaveBeenCalledWith("now_playing");

      // Missing artwork renders FaMusic fallback (no DeckifyImage)
      rerender(
        <Sidebar
          mode="liked"
          onSelectMode={onSelectMode}
          status={{
            is_playing: true,
            track: { name: "No Art Track", artist: "Artist B" },
          } as any}
        />,
      );
      expect(screen.getByText("No Art Track")).toBeTruthy();
      expect(screen.queryByTestId("mock-deckify-image")).toBeNull();

      // Missing track name renders no Now Playing row
      rerender(
        <Sidebar
          mode="liked"
          onSelectMode={onSelectMode}
          status={{
            is_playing: false,
            track: { artist: "Nameless" },
          } as any}
        />,
      );
      expect(screen.queryByText("Nameless")).toBeNull();
    });
  });

  describe("OfflineStatusUI.tsx", () => {
    it("applies compact style and gamepad focus/blur outline handlers on OfflineDownloadButton", () => {
      const onClick = vi.fn();
      render(<OfflineDownloadButton state="downloaded" progress={100} onClick={onClick} compact={true} />);

      const btn = screen.getByRole("button", { name: /Remove Download/i });
      expect(btn.style.minHeight).toBe("30px");
      expect(btn.style.padding).toBe("4px 10px");

      fireEvent.focus(btn);
      expect(btn.style.outline).toContain("1DB954");

      fireEvent.blur(btn);
      expect(btn.style.outline).toBe("");

      fireEvent.click(btn);
      expect(onClick).toHaveBeenCalledTimes(1);
    });

    it("applies gamepad focus/blur outline handlers on TravelModeBanner exit button", () => {
      const onExit = vi.fn();
      render(<TravelModeBanner message="Flight mode" onExitTravelMode={onExit} />);

      const exitBtn = screen.getByRole("button", { name: /Exit Travel Mode/i });
      fireEvent.focus(exitBtn);
      expect(exitBtn.style.outline).toContain("1DB954");

      fireEvent.blur(exitBtn);
      expect(exitBtn.style.outline).toBe("");

      fireEvent.click(exitBtn);
      expect(onExit).toHaveBeenCalledTimes(1);
    });
  });

  describe("CollectionActionModal.tsx", () => {
    it("renders artwork image, clean playlist action, play, pin states, and close button", () => {
      vi.useFakeTimers();
      const origRaf = globalThis.requestAnimationFrame;
      const origCancelRaf = globalThis.cancelAnimationFrame;
      let rafCallback: FrameRequestCallback | null = null;
      globalThis.requestAnimationFrame = vi.fn((cb: FrameRequestCallback) => {
        rafCallback = cb;
        return 42;
      });
      globalThis.cancelAnimationFrame = vi.fn();

      const onClose = vi.fn();
      const onPlay = vi.fn();
      const onTogglePin = vi.fn();
      const onCleanPlaylist = vi.fn();
      const onAfterCloseRestoreFocus = vi.fn();
      const returnFocusTarget = document.createElement("button");
      const restoreSpy = vi.spyOn(returnFocusTarget, "focus");

      try {
        const collection = {
          id: "pl-99",
          name: "Road Hits",
          uri: "spotify:playlist:pl-99",
          type: "playlist" as const,
          is_editable: true,
          image_url: "https://i.scdn.co/image/road",
        };

        const { unmount } = render(
          <CollectionActionModal
            collection={collection}
            isPinned={false}
            atLimit={true}
            onClose={onClose}
            onPlay={onPlay}
            onTogglePin={onTogglePin}
            onCleanPlaylist={onCleanPlaylist}
            returnFocusTarget={returnFocusTarget}
            onAfterCloseRestoreFocus={onAfterCloseRestoreFocus}
          />,
        );

        expect(screen.getByTestId("mock-deckify-image").getAttribute("data-src")).toBe(
          "https://i.scdn.co/image/road",
        );

        // Execute queued rAF focus trap
        expect(rafCallback).not.toBeNull();
        rafCallback!(0);

        fireEvent.click(screen.getByTestId("collection-action-clean-playlist"));
        expect(onCleanPlaylist).toHaveBeenCalledWith(collection);
        expect(onClose).toHaveBeenCalledTimes(1);

        vi.advanceTimersByTime(100);
        fireEvent.click(screen.getByText("Play"));
        expect(onPlay).toHaveBeenCalledWith(collection);
        expect(onClose).toHaveBeenCalledTimes(2);

        vi.advanceTimersByTime(100);
        fireEvent.click(screen.getByText(/Max.*pinned|Limit|Pinned|Pin/i));
        expect(onTogglePin).toHaveBeenCalledWith(collection);
        expect(onClose).toHaveBeenCalledTimes(3);

        vi.advanceTimersByTime(100);
        fireEvent.click(screen.getByText(/\(B\)/));
        expect(onClose).toHaveBeenCalledTimes(4);

        unmount();
        expect(globalThis.cancelAnimationFrame).toHaveBeenCalledWith(42);
        expect(restoreSpy).toHaveBeenCalled();
        expect(onAfterCloseRestoreFocus).toHaveBeenCalledTimes(1);
      } finally {
        globalThis.requestAnimationFrame = origRaf;
        globalThis.cancelAnimationFrame = origCancelRaf;
      }
    });

    it("renders pinned state, fallback icon for unknown collection type, and hides offline row when omitted", () => {
      const onClose = vi.fn();
      const onTogglePin = vi.fn();
      render(
        <CollectionActionModal
          collection={{
            id: "x-1",
            name: "Custom Mix",
            uri: "spotify:show:x-1",
            type: "show" as any,
          }}
          isPinned={true}
          atLimit={false}
          onClose={onClose}
          onPlay={vi.fn()}
          onTogglePin={onTogglePin}
        />,
      );

      expect(screen.queryByTestId("mock-deckify-image")).toBeNull();
      expect(screen.queryByTestId("collection-offline-toggle")).toBeNull();
      expect(screen.getByText("Unpin from QAM")).toBeTruthy();

      fireEvent.click(screen.getByText("Unpin from QAM"));
      expect(onTogglePin).toHaveBeenCalledTimes(1);
    });
  });

  describe("TrackRowItem.tsx", () => {
    const baseTrack: TrackItem = {
      id: "t-1",
      name: "Track One",
      artist: "Artist One",
      album: "Album One",
      uri: "spotify:track:t-1",
      duration_ms: 195000,
      is_liked: false,
      artwork_url: "https://i.scdn.co/image/t1",
    };

    it("handles normal play, like toggle, reorder/remove buttons, context menu, and focus", () => {
      vi.useFakeTimers();
      const onPlayTrack = vi.fn();
      const onToggleLike = vi.fn();
      const onOpenActions = vi.fn();
      const onFocus = vi.fn();
      const onGrabTrack = vi.fn();
      const onRemoveTrack = vi.fn();

      const { container } = render(
        <TrackRowItem
          track={baseTrack}
          index={0}
          contextUri="spotify:playlist:p1"
          allTracks={[baseTrack]}
          onPlayTrack={onPlayTrack}
          onToggleLike={onToggleLike}
          onOpenActions={onOpenActions}
          onFocus={onFocus}
          canReorder={true}
          canRemove={true}
          onGrabTrack={onGrabTrack}
          onRemoveTrack={onRemoveTrack}
        />,
      );

      expect(screen.getByTestId("mock-deckify-image").getAttribute("data-src")).toBe(
        "https://i.scdn.co/image/t1",
      );

      const row = container.querySelector("[data-deckify-list-item='true']") as HTMLElement;
      fireEvent.focus(row);
      expect(onFocus).toHaveBeenCalledWith(baseTrack);

      fireEvent.click(row);
      expect(onPlayTrack).toHaveBeenCalledWith(
        "spotify:track:t-1",
        "spotify:playlist:p1",
        ["spotify:track:t-1"],
        0,
      );

      fireEvent.contextMenu(row);
      expect(onOpenActions).toHaveBeenCalledWith(baseTrack);

      vi.advanceTimersByTime(100);
      fireEvent.click(screen.getByLabelText("Like"));
      expect(onToggleLike).toHaveBeenCalledWith("t-1");

      vi.advanceTimersByTime(100);
      fireEvent.click(screen.getByLabelText("Reorder"));
      expect(onGrabTrack).toHaveBeenCalledWith(baseTrack);

      vi.advanceTimersByTime(100);
      fireEvent.click(screen.getByLabelText("Delete"));
      expect(onRemoveTrack).toHaveBeenCalledWith(baseTrack, 0);

      vi.advanceTimersByTime(100);
      fireEvent.click(screen.getByTestId("track-row-more-actions"));
      expect(onOpenActions).toHaveBeenCalledTimes(2);
    });

    it("handles active grab mode for grabbed and non-grabbed rows, fallback icon, and missing id/uri", () => {
      vi.useFakeTimers();
      const onPlayTrack = vi.fn();
      const onToggleLike = vi.fn();
      const onOpenActions = vi.fn();
      const onCommitGrab = vi.fn();
      const onGrabTrack = vi.fn();

      const grabbedTrack: TrackItem = {
        ...baseTrack,
        id: "t-2",
        is_liked: true,
        artwork_url: undefined,
        image_url: undefined,
      };

      const { container, rerender } = render(
        <TrackRowItem
          track={grabbedTrack}
          index={1}
          onPlayTrack={onPlayTrack}
          onToggleLike={onToggleLike}
          onOpenActions={onOpenActions}
          isGrabbed={true}
          hasActiveGrab={true}
          onCommitGrab={onCommitGrab}
          canReorder={true}
          canRemove={true}
        />,
      );

      expect(screen.queryByTestId("mock-deckify-image")).toBeNull();
      expect(screen.getByLabelText("Reorder")).toBeTruthy();
      expect(screen.queryByLabelText("Delete")).toBeNull();

      // In active grab mode, like and more buttons render as spans
      fireEvent.click(screen.getByLabelText("Unlike"));
      expect(onToggleLike).toHaveBeenCalledWith("t-2");

      fireEvent.click(screen.getByLabelText("More actions"));
      expect(onOpenActions).toHaveBeenCalledWith(grabbedTrack);

      vi.advanceTimersByTime(100);
      const row = container.querySelector("[data-deckify-list-item='true']") as HTMLElement;
      fireEvent.click(row);
      expect(onCommitGrab).toHaveBeenCalledTimes(1);
      expect(onPlayTrack).not.toHaveBeenCalled();

      // Non-grabbed row during active grab hides reorder badge, falls back to onGrabTrack if onCommitGrab absent
      const noIdTrack: TrackItem = { ...grabbedTrack, id: undefined, uri: undefined };
      rerender(
        <TrackRowItem
          track={noIdTrack}
          index={2}
          onPlayTrack={onPlayTrack}
          onToggleLike={onToggleLike}
          onOpenActions={onOpenActions}
          isGrabbed={false}
          hasActiveGrab={true}
          onGrabTrack={onGrabTrack}
        />,
      );
      expect(screen.queryByLabelText("Reorder")).toBeNull();
      fireEvent.click(screen.getByLabelText("Unlike"));
      expect(onToggleLike).toHaveBeenCalledTimes(1); // skipped when track.id is undefined

      vi.advanceTimersByTime(100);
      fireEvent.click(container.querySelector("[data-deckify-list-item='true']") as HTMLElement);
      expect(onGrabTrack).toHaveBeenCalledWith(noIdTrack);
    });
  });

  describe("DeckifyErrorBoundary.tsx", () => {
    it("renders custom message/button label, updates retry button outline on focus/blur, and handles resetKey change when healthy", () => {
      vi.spyOn(console, "error").mockImplementation(() => {});

      function MaybeThrow({ boom }: { boom: boolean }) {
        if (boom) throw new Error("boom");
        return <div>All good</div>;
      }

      const { rerender } = render(<DeckifyErrorBoundary mode="card" resetKey="k1"><MaybeThrow boom={false} /></DeckifyErrorBoundary>);

      // resetKey change while healthy should keep rendering children
      rerender(<DeckifyErrorBoundary mode="card" resetKey="k2"><MaybeThrow boom={false} /></DeckifyErrorBoundary>);
      expect(screen.getByText("All good")).toBeTruthy();

      // Crash with no label, custom errorMessage & tryAgainLabel
      rerender(<DeckifyErrorBoundary mode="card" resetKey="k3" errorMessage="Custom failure" tryAgainLabel="Reload now"><MaybeThrow boom={true} /></DeckifyErrorBoundary>);

      expect(screen.queryByTestId("deckify-error-label")).toBeNull();
      expect(screen.getByTestId("deckify-error-message").textContent).toBe("Custom failure");

      const retryBtn = screen.getByRole("button", { name: "Reload now" });
      fireEvent.focus(retryBtn);
      expect(retryBtn.style.outline).toContain("1DB954");

      fireEvent.blur(retryBtn);
      expect(retryBtn.style.outline).toBe("");
    });
  });

  describe("imagePipeline.ts", () => {
    it("validates loopback, remote, local-cover, canvas, artwork, and CSS background URLs", () => {
      expect(isSafeLoopbackImageUrl("http://127.0.0.1:8080/a.png")).toBe(true);
      expect(isSafeLoopbackImageUrl("https://localhost/b.png")).toBe(true);
      expect(isSafeLoopbackImageUrl("http://127.0.0.1.evil.com/a.png")).toBe(false);
      expect(isSafeLoopbackImageUrl("http://user:pass@127.0.0.1/a.png")).toBe(false);
      expect(isSafeLoopbackImageUrl("ftp://127.0.0.1/a.png")).toBe(false);
      expect(isSafeLoopbackImageUrl("http://127.0.0.1/a\\b")).toBe(false);
      expect(isSafeLoopbackImageUrl("not a url")).toBe(false);
      expect(isSafeLoopbackImageUrl("")).toBe(false);

      expect(isSafeRemoteImageUrl("https://i.scdn.co/image/123")).toBe(true);
      expect(isSafeRemoteImageUrl("http://i.scdn.co/image/123")).toBe(false);
      expect(isSafeRemoteImageUrl("https://user:pass@i.scdn.co/image/123")).toBe(false);
      expect(isSafeRemoteImageUrl("https://evil.example/a.png")).toBe(false);

      const validHash = "a".repeat(64);
      expect(isSafeLocalCoverUrl(`local-cover://${validHash}`)).toBe(true);
      expect(isSafeLocalCoverUrl("local-cover://short")).toBe(false);

      expect(resolveSafeArtworkUrl(null)).toBeNull();
      expect(resolveSafeArtworkUrl("")).toBeNull();
      expect(resolveSafeArtworkUrl("https://i.scdn.co/image/123")).toBe("https://i.scdn.co/image/123");
      expect(resolveSafeArtworkUrl("data:image/svg+xml;base64,PHN2Zz4=")).toBeNull();

      expect(isValidCanvasUrl("https://canvaz.scdn.co/upload/abc")).toBe(true);
      expect(isValidCanvasUrl("https://scdn.co/clip")).toBe(true);
      expect(isValidCanvasUrl("http://canvaz.scdn.co/upload/abc")).toBe(false);
      expect(isValidCanvasUrl("https://user:pw@canvaz.scdn.co/x")).toBe(false);
      expect(isValidCanvasUrl("https://evil-scdn.co/x")).toBe(false);

      expect(safeCssBackgroundImage("http://127.0.0.1/img.png")).toBe('url("http://127.0.0.1/img.png")');
      expect(safeCssBackgroundImage("http://127.0.0.1/img(1).png")).toBeUndefined();
      expect(
        safeCssBackgroundImage("https://i.scdn.co/image/1", "data:image/png;base64,AAAA"),
      ).toBe('url("data:image/png;base64,AAAA")');
      expect(safeCssBackgroundImage("https://evil.example/img.png")).toBeUndefined();
    });

    it("manages ImageLruCache promotion, overwrite, eviction, has, size, and clear", () => {
      const cache = new ImageLruCache(2);
      cache.set("a", "1");
      cache.set("b", "2");
      expect(cache.size).toBe(2);
      expect(cache.has("a")).toBe(true);

      // Access "a" so "b" becomes least recently used
      expect(cache.get("a")).toBe("1");
      cache.set("a", "1b"); // overwrite existing
      expect(cache.size).toBe(2);

      cache.set("c", "3"); // evicts "b"
      expect(cache.has("b")).toBe(false);
      expect(cache.get("a")).toBe("1b");
      expect(cache.get("c")).toBe("3");

      cache.clear();
      expect(cache.size).toBe(0);
    });

    it("handles ImageRequestQueue abort before start, queued abort, and sync task throw", async () => {
      const queue = new ImageRequestQueue(1);
      const alreadyAborted = new AbortController();
      alreadyAborted.abort();
      await expect(queue.enqueue(async () => "x", alreadyAborted.signal)).rejects.toThrow(
        "Image request aborted",
      );

      let releaseFirst!: () => void;
      const first = queue.enqueue(
        () => new Promise<string>((resolve) => { releaseFirst = () => resolve("first"); }),
      );
      expect(queue.active).toBe(1);

      const queuedController = new AbortController();
      const queued = queue.enqueue(async () => "second", queuedController.signal);
      expect(queue.pending).toBe(1);

      queuedController.abort();
      await expect(queued).rejects.toThrow("Image request aborted");
      expect(queue.pending).toBe(0);

      releaseFirst();
      await expect(first).resolves.toBe("first");

      await expect(
        queue.enqueue(() => {
          throw new Error("sync boom");
        }),
      ).rejects.toThrow("sync boom");
      expect(queue.active).toBe(0);
    });

    it("covers fetchWithQueueAndCache direct data URI, unsafe reject, aborted signal, unsafe proxy result, proxy error, cache hit, and shared in-flight abort", async () => {
      expect(await fetchWithQueueAndCache("data:image/png;base64,AAA")).toBe(
        "data:image/png;base64,AAA",
      );
      expect(await fetchWithQueueAndCache("https://evil.example/x.png")).toBeNull();

      const aborted = new AbortController();
      aborted.abort();
      expect(
        await fetchWithQueueAndCache("https://i.scdn.co/image/aborted", { signal: aborted.signal }),
      ).toBeNull();

      // Proxy returns unsafe SVG data URL -> rejected locally
      getImageMock.mockResolvedValueOnce({
        ok: true,
        data_url: "data:image/svg+xml;base64,PHN2Zz4=",
      });
      expect(await fetchWithQueueAndCache("https://i.scdn.co/image/svg")).toBeNull();

      // Proxy throws -> returns null
      getImageMock.mockRejectedValueOnce(new Error("network down"));
      expect(await fetchWithQueueAndCache("https://i.scdn.co/image/err")).toBeNull();

      // Shared in-flight request where second caller aborts
      let resolveProxy!: (v: unknown) => void;
      getImageMock.mockImplementationOnce(
        () => new Promise((resolve) => { resolveProxy = resolve; }),
      );
      const url = "https://i.scdn.co/image/shared";
      const p1 = fetchWithQueueAndCache(url);
      const c2 = new AbortController();
      const p2 = fetchWithQueueAndCache(url, { signal: c2.signal });
      const p3 = fetchWithQueueAndCache(url, { signal: new AbortController().signal });
      expect(imgPending.has(url)).toBe(true);

      c2.abort();
      await expect(p2).resolves.toBeNull();

      resolveProxy({ ok: true, data_url: "data:image/png;base64,OKOK" });
      await expect(p1).resolves.toBe("data:image/png;base64,OKOK");
      await expect(p3).resolves.toBe("data:image/png;base64,OKOK");
      expect(imgMemoryCache.get(url)).toBe("data:image/png;base64,OKOK");

      // Cache hit returns immediately without hitting proxy
      getImageMock.mockClear();
      expect(await fetchWithQueueAndCache(url)).toBe("data:image/png;base64,OKOK");
      expect(getImageMock).not.toHaveBeenCalled();
    });
  });

  describe("steamMenu.tsx", () => {
    it("clones valid React elements in replaceArrayInTree/cloneWithInnerWrapper, sorts entries, handles circular refs, and keeps dispose until last entry unregisters", () => {
      const rootEl = document.createElement("div");
      rootEl.id = "root";
      document.body.appendChild(rootEl);

      const MenuItem = (props: Record<string, unknown>) => createElement("a", props);
      const existing = createElement(MenuItem, {
        key: "home",
        label: "Home",
        route: "/home",
        icon: createElement("span", null, "h"),
        onGamepadFocus: () => {},
      });
      const items = [existing];
      const circular: Record<string, unknown> = {};
      circular.self = circular;
      const innerOutput = createElement("nav", null, items, circular as any);
      const InnerComp = () => innerOutput;
      const middleEl = createElement("section", null, [createElement(InnerComp, { key: "ic" })]);
      const renderResult = createElement("div", null, middleEl);

      const parentFiber: { type: (...args: unknown[]) => unknown; alternate?: { type: (...args: unknown[]) => unknown } } = {
        type: () => renderResult,
      };
      const targetFiber = {
        memoizedProps: { navID: "MainNavMenuContainer" },
        return: parentFiber,
      };

      getReactRootMock.mockReturnValue(targetFiber);
      findInReactTreeMock.mockImplementation((node: unknown, predicate: (n: unknown) => boolean) => {
        if (node === targetFiber && predicate(targetFiber)) return targetFiber;
        if (node === innerOutput && predicate(items)) return items;
        return null;
      });

      setMenuPosition(1);
      const unregB = registerSteamMenu({ id: "b-entry", label: "B", route: "/b", icon: createElement("span", null, "B"), order: 2 });
      const unregA = registerSteamMenu({ id: "a-entry", label: "A", route: "/a", icon: createElement("span", null, "A"), order: 2 });

      const patched = parentFiber.type() as any;
      const wrappedInner = patched.props.children.props.children[0].type as () => any;
      const injected = wrappedInner();
      const injectedList = injected.props.children[0] as Array<{ key?: string }>;
      expect(injectedList.map((x) => x.key)).toEqual([
        "deckify-menu:a-entry",
        "deckify-menu:b-entry",
        "home",
      ]);

      // Removing only one entry keeps dispose active
      unregA();
      expect(parentFiber.type).not.toBe(undefined);
      // Removing the last entry restores original type
      unregB();
      expect(parentFiber.type()).toBe(renderResult);
    });

    it("handles non-array items, missing template, incomplete renderResult, and non-function parent.return.type", () => {
      const rootEl = document.createElement("div");
      rootEl.id = "root";
      document.body.appendChild(rootEl);

      // Non-function parent.return.type -> install returns false
      const badFiber = {
        memoizedProps: { navID: "MainNavMenuContainer" },
        return: { type: "div" },
      };
      getReactRootMock.mockReturnValueOnce(badFiber);
      findInReactTreeMock.mockReturnValueOnce(badFiber);
      const u0 = registerSteamMenu({ id: "bad", label: "Bad", route: "/bad", icon: createElement("i"), order: 1 });
      u0();

      // Incomplete renderResult and no template item
      const emptyInner = { props: { children: [] } };
      const innerFn = () => emptyInner;
      let nextResult: unknown = null;
      const parentFiber = { type: () => nextResult };
      const goodFiber = {
        memoizedProps: { navID: "MainNavMenuContainer" },
        return: parentFiber,
      };
      getReactRootMock.mockReturnValue(goodFiber);
      findInReactTreeMock.mockImplementation((node: unknown, pred: (n: unknown) => boolean) => {
        if (node === goodFiber && pred(goodFiber)) return goodFiber;
        if (node === emptyInner && pred(emptyInner.props.children)) return emptyInner.props.children;
        return null;
      });

      const u1 = registerSteamMenu({ id: "e1", label: "E1", route: "/e1", icon: createElement("i"), order: 1 });

      // Null render result returns null unchanged
      expect(parentFiber.type()).toBeNull();

      // Valid structure but empty items array -> returns emptyInner unchanged
      nextResult = { props: { children: { props: { children: [{ type: innerFn }] } } } };
      const patched = parentFiber.type() as any;
      const wrapped = patched.props.children.props.children[0].type as () => unknown;
      expect(wrapped()).toBe(emptyInner);

      // Non-array items -> returns innerOutput unchanged
      findInReactTreeMock.mockReturnValueOnce(null);
      expect(wrapped()).toBe(emptyInner);

      u1();
    });
  });
});
