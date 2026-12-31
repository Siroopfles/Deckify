import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { AlbumItem, ArtistItem, PlaylistItem, TrackItem } from "../../contracts/types";

const mockState = vi.hoisted(() => ({
  getLocalLibrary: vi.fn(),
  scanLocalMusic: vi.fn(),
  playLocalTrack: vi.fn(),
  queueLocalTrackNext: vi.fn(),
  refreshLocalTrackMetadata: vi.fn(),
  addLocalMusicFolder: vi.fn(),
  removeLocalMusicFolder: vi.fn(),
  getPlaylists: vi.fn(),
  getSavedAlbums: vi.fn(),
  searchSpotify: vi.fn(),
  toast: vi.fn(),
  virtualizerEmpty: false,
  virtualizerIncludeOob: false,
  lastModalOnCancel: null as (() => void) | null,
  lastCancelButton: null as (() => void) | null,
  lastVgpCancel: null as (() => void) | null,
  lastTextFieldOnChange: null as ((e: unknown) => void) | null,
}));

vi.mock("@tanstack/react-virtual", () => ({
  useVirtualizer: ({
    count,
    getScrollElement,
    estimateSize,
  }: {
    count: number;
    getScrollElement: () => unknown;
    estimateSize: () => number;
  }) => {
    getScrollElement();
    const size = estimateSize();
    return {
      getTotalSize: () => count * size,
      getVirtualItems: () => {
        if (mockState.virtualizerEmpty) return [];
        const items = Array.from({ length: count }, (_, index) => ({
          index,
          key: index,
          start: index * size,
          size,
        }));
        if (mockState.virtualizerIncludeOob) {
          items.push({ index: count + 2, key: count + 2, start: (count + 2) * size, size });
        }
        return items;
      },
    };
  },
}));

vi.mock("@decky/ui", async () => {
  const React = await import("react");
  const { createDeckyUiMock } = await import("../../test/deckyUiMock");
  const base = createDeckyUiMock();
  return {
    ...base,
    Focusable: React.forwardRef<HTMLDivElement, Record<string, unknown>>(
      function CapturingFocusable(props, ref) {
        if (typeof props.onCancelButton === "function") {
          mockState.lastCancelButton = props.onCancelButton as () => void;
        }
        if (typeof props.vgp_oncancel === "function") {
          mockState.lastVgpCancel = props.vgp_oncancel as () => void;
        }
        return React.createElement(base.Focusable, { ...props, ref } as unknown as Parameters<typeof base.Focusable>[0]);
      },
    ),
    ModalRoot: (props: Record<string, unknown>) => {
      if (typeof props.onCancel === "function") {
        mockState.lastModalOnCancel = props.onCancel as () => void;
      }
      return React.createElement(base.ModalRoot, props as unknown as Parameters<typeof base.ModalRoot>[0]);
    },
    TextField: (props: Record<string, unknown>) => {
      if (typeof props.onChange === "function") {
        mockState.lastTextFieldOnChange = props.onChange as (e: unknown) => void;
      }
      return React.createElement(base.TextField, props as unknown as Parameters<typeof base.TextField>[0]);
    },
  };
});

vi.mock("@decky/api", () => ({
  callable: () => vi.fn().mockResolvedValue({ ok: true }),
  toaster: { toast: mockState.toast },
  addEventListener: vi.fn(() => () => {}),
  removeEventListener: vi.fn(),
}));

vi.mock("../../core/rpcClient", () => ({
  rpcClient: new Proxy(
    {},
    {
      get: (_target, prop: string | symbol) => {
        if (typeof prop === "symbol" || prop === "then") return undefined;
        if (prop in mockState) {
          return (...args: unknown[]) =>
            (mockState as unknown as Record<string, (...a: unknown[]) => unknown>)[prop](...args);
        }
        return vi.fn().mockResolvedValue({ ok: true });
      },
    },
  ),
}));

vi.mock("../../shared/components/DeckifyImage", () => ({
  DeckifyImage: (props: { src?: string | null; fallback?: React.ReactNode }) => (
    <div data-testid="deckify-image" data-src={String(props.src ?? "")}>
      {!props.src ? props.fallback : null}
    </div>
  ),
}));

vi.mock("../../shared/components/VirtualList", async () => {
  const React = await import("react");
  return {
    VirtualList: React.forwardRef(function MockVirtualList(
      p: {
        items: unknown[];
        renderItem: (item: unknown, idx: number) => React.ReactNode;
        emptyState?: React.ReactNode;
        getItemKey?: (item: unknown, idx: number) => React.Key;
      },
      _ref: React.ForwardedRef<unknown>,
    ) {
      if (!p.items.length) return p.emptyState ?? null;
      return (
        <div data-testid="mock-virtual-list">
          {p.items.map((item, idx) => (
            <div key={p.getItemKey ? p.getItemKey(item, idx) : idx}>
              {p.renderItem(item, idx)}
            </div>
          ))}
        </div>
      );
    }),
  };
});

import {
  LocalMusicTab,
  getCoverSrc,
  getFolderDisplayName,
  getParentFolder,
  getTrackDisplayTitle,
  isSafeLocalCoverValue,
  type LocalTrackRecord,
} from "./LocalMusicTab";
import { PlaylistPickerModal } from "../library/PlaylistPickerModal";
import { ArtistsTab, type ArtistsTabProps } from "../library/ArtistsTab";
import { setUiLanguage } from "../../i18n";

function advanceDedupeClock() {
  vi.spyOn(Date, "now").mockImplementation(() => {
    const base = mockNow;
    mockNow += 200;
    return base;
  });
}

let mockNow = 10000;

function makeLocalTracks(count: number): LocalTrackRecord[] {
  return Array.from({ length: count }, (_, i) => ({
    path: i % 2 === 0 ? `/music/alpha/song-${i}.ogg` : `/music/beta/song-${i}`,
    title: i === 0 ? "" : `Track ${i}`,
    artist: i % 3 === 0 ? null : `Artist ${i % 2}`,
    album: i % 4 === 0 ? null : `Album ${i % 2}`,
    format: i === 1 ? "" : i % 2 === 0 ? "" : "flac",
    duration_ms: i === 0 ? null : 120000 + i * 1000,
    cover_key: i === 1 ? "coverkey1" : null,
    artwork_url: i === 2 ? "https://example.com/not-local.jpg" : null,
    folder_path: i % 2 === 0 ? "/music/alpha" : null,
  }));
}

function makeArtistProps(overrides: Partial<ArtistsTabProps> = {}): ArtistsTabProps {
  return {
    followedArtists: [],
    activeArtist: null,
    artistTopTracks: [],
    artistAlbums: [],
    loadingContent: false,
    onOpenArtist: vi.fn(),
    onCloseArtist: vi.fn(),
    onOpenAlbum: vi.fn(),
    onPlayTrack: vi.fn(),
    onToggleLike: vi.fn(),
    onOpenActions: vi.fn(),
    ...overrides,
  };
}

describe("R14 Gap50: LocalMusicTab, PlaylistPickerModal, ArtistsTab", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setUiLanguage("en");
    mockNow = 10000;
    advanceDedupeClock();
    mockState.virtualizerEmpty = false;
    mockState.virtualizerIncludeOob = false;
    mockState.lastModalOnCancel = null;
    mockState.lastCancelButton = null;
    mockState.lastVgpCancel = null;
    mockState.lastTextFieldOnChange = null;
    mockState.scanLocalMusic.mockResolvedValue({ ok: true });
    mockState.getLocalLibrary.mockResolvedValue({
      ok: true,
      tracks: [],
      artists: [],
      albums: [],
      folders: [],
    });
    mockState.playLocalTrack.mockResolvedValue({ ok: true });
    mockState.queueLocalTrackNext.mockResolvedValue({ ok: true });
    mockState.refreshLocalTrackMetadata.mockResolvedValue({ ok: true });
    mockState.getPlaylists.mockResolvedValue({ ok: true, playlists: [] });
    mockState.getSavedAlbums.mockResolvedValue({ ok: true, albums: [] });
    mockState.searchSpotify.mockResolvedValue({ ok: true, playlists: [], albums: [] });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  describe("LocalMusicTab uncovered helpers and branches", () => {
    it("covers helper edge cases for titles, folders, and cover safety", () => {
      expect(getTrackDisplayTitle({ path: "C:\\music\\song.wav", title: "   " })).toBe("song");
      expect(getTrackDisplayTitle({ path: "/music/", title: null })).toBe("/music/");
      expect(getTrackDisplayTitle({ path: "/music/.mp3", title: null })).toBe(".mp3");
      expect(getParentFolder("/song.mp3")).toBe("/song.mp3");
      expect(getParentFolder("song.mp3")).toBe("song.mp3");
      expect(getFolderDisplayName("/")).toBe("");
      expect(isSafeLocalCoverValue("a".repeat(513))).toBe(false);
      expect(isSafeLocalCoverValue("a?b")).toBe(false);
      expect(isSafeLocalCoverValue("a#b")).toBe(false);
      expect(isSafeLocalCoverValue("a\\b")).toBe(false);
      expect(isSafeLocalCoverValue("a\x7fb")).toBe(false);
      expect(getCoverSrc({ path: "/a.mp3", artwork_url: "https://example.com/x.jpg" })).toBeNull();
    });

    it("renders virtualized list (>40 tracks), handles OOB virtual item, focus/blur, and format/count branches", async () => {
      const tracks = makeLocalTracks(42);
      mockState.virtualizerIncludeOob = true;
      mockState.getLocalLibrary.mockResolvedValue({
        ok: true,
        tracks,
        artists: [
          { name: "Unknown Artist", track_count: 3, artwork_url: "local-cover://art1" },
          { name: "Artist 1", track_count: 1, artwork_url: null },
        ],
        albums: [
          { name: "Unknown Album", artist: "Unknown Artist", track_count: 2, artwork_url: "local-cover://alb1" },
          { name: "Album 1", artist: "Artist 1", track_count: 1, artwork_url: null },
        ],
        folders: [{ path: "/music/alpha", is_default: false, exists: true }],
      });
      const onFocusTrack = vi.fn();
      const showToast = vi.fn();
      render(<LocalMusicTab onFocusTrack={onFocusTrack} showToast={showToast} />);

      await waitFor(() => expect(screen.getByTestId("local-tracks-virtual-list")).toBeTruthy());
      const rows = screen.getAllByTestId("local-track-row");
      expect(rows.length).toBe(42);

      // Format fallback badges: .ogg -> OGG, no ext -> AUDIO
      expect(screen.getAllByText("OGG").length).toBeGreaterThan(0);
      expect(screen.getAllByText("AUDIO").length).toBeGreaterThan(0);

      // Focus & blur callbacks
      fireEvent.focus(rows[0]);
      expect(onFocusTrack).toHaveBeenCalledWith(tracks[0]);
      fireEvent.blur(rows[0]);
      expect(onFocusTrack).toHaveBeenCalledWith(null);

      // Play non-decoder error, empty error, and success
      mockState.playLocalTrack.mockResolvedValueOnce({ ok: false, error: "file missing" });
      fireEvent.click(rows[0]);
      await waitFor(() => expect(showToast).toHaveBeenCalledWith("file missing"));

      mockState.playLocalTrack.mockResolvedValueOnce({ ok: false, error: "" });
      fireEvent.click(rows[1]);
      await waitFor(() => expect(showToast).toHaveBeenCalledWith("Could not scan local music folders. Check folder permissions and press Scan / Refresh."));

      mockState.playLocalTrack.mockResolvedValueOnce({ ok: true });
      fireEvent.click(rows[2]);
      await waitFor(() => expect(mockState.playLocalTrack).toHaveBeenCalledTimes(3));

      // Action modal close + rejecting actions
      fireEvent.click(screen.getAllByTestId("local-track-options-btn")[0]);
      expect(screen.getByTestId("local-track-action-modal")).toBeTruthy();
      fireEvent.click(screen.getByTestId("local-action-close-btn"));
      expect(screen.queryByTestId("local-track-action-modal")).toBeNull();

      mockState.queueLocalTrackNext.mockRejectedValueOnce(new Error("queue fail"));
      fireEvent.click(screen.getAllByTestId("local-track-options-btn")[0]);
      fireEvent.click(screen.getByTestId("local-action-play-next-btn"));
      await waitFor(() => expect(showToast).toHaveBeenCalledWith("Could not scan local music folders. Check folder permissions and press Scan / Refresh."));

      mockState.refreshLocalTrackMetadata.mockRejectedValueOnce(new Error("meta fail"));
      fireEvent.click(screen.getAllByTestId("local-track-options-btn")[0]);
      fireEvent.click(screen.getByTestId("local-action-refresh-meta-btn"));
      await waitFor(() => expect(showToast).toHaveBeenCalledWith("Could not scan local music folders. Check folder permissions and press Scan / Refresh."));

      // Filter albums -> drill into Unknown Album -> test keyboard/cancel guards
      fireEvent.click(screen.getByTestId("local-filter-albums"));
      fireEvent.click(screen.getAllByTestId("local-album-row")[0]);
      await waitFor(() => expect(screen.getByTestId("local-drill-back-btn")).toBeTruthy());

      // INPUT target ignores Escape/Backspace
      fireEvent.keyDown(screen.getByTestId("local-search-input"), { key: "Escape" });
      expect(screen.getByTestId("local-drill-back-btn")).toBeTruthy();

      // Non-Escape key ignored
      fireEvent.keyDown(screen.getByTestId("local-drill-back-btn"), { key: "Enter" });
      expect(screen.getByTestId("local-drill-back-btn")).toBeTruthy();

      // Action modal open prevents Escape closing drill
      fireEvent.click(screen.getAllByTestId("local-track-options-btn")[0]);
      fireEvent.keyDown(screen.getByTestId("local-drill-back-btn"), { key: "Backspace" });
      expect(screen.getByTestId("local-drill-back-btn")).toBeTruthy();
      fireEvent.click(screen.getByTestId("local-action-close-btn"));

      // vgp_oncancel closes drill
      act(() => {
        screen.getByTestId("local-drill-back-btn").dispatchEvent(
          new Event("vgp_oncancel", { bubbles: true, cancelable: true }),
        );
      });
      expect(screen.queryByTestId("local-drill-back-btn")).toBeNull();

      // Filter artists -> drill into Unknown Artist -> onCancelButton closes drill
      fireEvent.click(screen.getByTestId("local-filter-artists"));
      fireEvent.click(screen.getAllByTestId("local-artist-row")[0]);
      await waitFor(() => expect(screen.getByTestId("local-drill-back-btn")).toBeTruthy());
      act(() => { mockState.lastCancelButton?.(); });
      expect(screen.queryByTestId("local-drill-back-btn")).toBeNull();

      // Filter folders -> drill into folder -> Backspace closes drill
      fireEvent.click(screen.getByTestId("local-filter-folders"));
      fireEvent.click(screen.getAllByTestId("local-folder-row")[0]);
      await waitFor(() => expect(screen.getByTestId("local-drill-back-btn")).toBeTruthy());
      fireEvent.keyDown(screen.getByTestId("local-drill-back-btn"), { key: "Backspace" });
      expect(screen.queryByTestId("local-drill-back-btn")).toBeNull();
    });

    it("handles empty folders list, loadLibrary errors, non-array payloads, and stale race", async () => {
      let resolveFirst!: (val: unknown) => void;
      const firstPromise = new Promise((r) => { resolveFirst = r; });

      // Initial mount loadLibrary returns ok:false with no error text
      mockState.getLocalLibrary.mockResolvedValueOnce({ ok: false });
      render(<LocalMusicTab />);
      await waitFor(() => expect(screen.getByTestId("local-empty-state")).toBeTruthy());
      expect(screen.queryByTestId("local-empty-folders-list")).toBeNull();

      // Click settings without handler (optional chaining)
      fireEvent.click(screen.getByTestId("local-empty-settings-btn"));

      // Stale request ignored + second request returns non-array fields
      mockState.getLocalLibrary.mockReturnValueOnce(firstPromise);
      fireEvent.change(screen.getByTestId("local-search-input"), { target: { value: "a" } });

      mockState.getLocalLibrary.mockResolvedValueOnce({
        ok: true,
        tracks: "bad",
        artists: null,
        albums: {},
        folders: [{ path: "/extra", is_default: false, exists: true }],
      });
      fireEvent.change(screen.getByTestId("local-search-input"), { target: { value: "ab" } });

      await waitFor(() => expect(screen.getByTestId("local-search-empty")).toBeTruthy());
      await act(async () => { resolveFirst({ ok: true, tracks: makeLocalTracks(1) }); });
      expect(screen.queryByTestId("local-track-row")).toBeNull();

      // Clear via search-empty button
      fireEvent.click(screen.getByText("Clear search"));

      // loadLibrary reject sets scanError
      mockState.getLocalLibrary.mockRejectedValueOnce(new Error("boom"));
      fireEvent.click(screen.getByTestId("local-scan-btn"));
      await waitFor(() => expect(screen.getByTestId("local-scan-error")).toBeTruthy());

      // Virtualizer returning empty items falls back to non-virtualized flex list
      mockState.virtualizerEmpty = true;
      mockState.getLocalLibrary.mockResolvedValueOnce({
        ok: true,
        tracks: makeLocalTracks(41),
        artists: [],
        albums: [],
        folders: [],
      });
      fireEvent.click(screen.getByTestId("local-scan-btn"));
      await waitFor(() => expect(screen.queryByTestId("local-tracks-virtual-list")).toBeNull());
      expect(screen.getAllByTestId("local-track-row").length).toBe(41);
    });
  });

  describe("PlaylistPickerModal uncovered branches and debounced search", () => {
    it("covers debounced Spotify search, error handling, loading/empty states, and fallbacks", async () => {
      vi.useFakeTimers();
      const playlistNoImg: PlaylistItem = { id: "p-noimg", name: "No Img Playlist", uri: "spotify:playlist:p-noimg" };
      const albumNoUri: AlbumItem = { id: "a-nouri", name: "No URI Album", artist: "Daft", uri: "" };

      let resolveSearch!: (val: unknown) => void;
      const searchPromise = new Promise((r) => { resolveSearch = r; });

      mockState.getPlaylists.mockRejectedValueOnce(new Error("pl fail"));
      mockState.getSavedAlbums.mockResolvedValueOnce({ ok: false });
      mockState.searchSpotify.mockReturnValueOnce(searchPromise);

      const onSelect = vi.fn();
      const onClose = vi.fn();
      const onAfterCloseRestoreFocus = vi.fn();
      const focusTarget = document.createElement("button");
      const focusSpy = vi.spyOn(focusTarget, "focus");

      const { rerender, unmount } = render(
        <PlaylistPickerModal
          isOpen={true}
          onClose={onClose}
          onSelect={onSelect}
          returnFocusTarget={focusTarget}
          onAfterCloseRestoreFocus={onAfterCloseRestoreFocus}
        />,
      );

      // Flush getPlaylists rejection
      await act(async () => { await Promise.resolve(); await Promise.resolve(); });
      expect(screen.getByText("No playlists found.")).toBeTruthy();

      // Switch to albums tab (ok:false branch)
      fireEvent.click(screen.getByText("My Albums"));
      await act(async () => { await Promise.resolve(); await Promise.resolve(); });
      expect(screen.getByText("No saved albums found.")).toBeTruthy();

      // Switch to search tab: empty query msg
      fireEvent.click(screen.getByText("Spotify Search"));
      expect(screen.getByText("Type to search Spotify.")).toBeTruthy();

      // Exercise TextField onChange with string, object, and undefined
      act(() => { mockState.lastTextFieldOnChange?.("a"); });
      act(() => { mockState.lastTextFieldOnChange?.({ target: { value: "daft" } }); });
      act(() => { vi.advanceTimersByTime(300); });
      expect(mockState.searchSpotify).toHaveBeenCalledWith("daft", "playlist,album", 20);
      expect(screen.getByText("Loading...")).toBeTruthy();

      // Resolve search with items missing image_url / track_count / uri
      await act(async () => {
        resolveSearch({ ok: true, playlists: [playlistNoImg], albums: [albumNoUri] });
        await Promise.resolve();
      });
      expect(screen.getByText("Playlist")).toBeTruthy();
      expect(screen.getByText("Daft")).toBeTruthy();

      // Pick album without uri
      fireEvent.click(screen.getByText("No URI Album"));
      expect(onSelect).toHaveBeenCalledWith(expect.objectContaining({ name: "No URI Album" }));
      expect(onClose).toHaveBeenCalled();

      // Reopen & test search empty result + ok:true missing arrays + reject
      mockState.searchSpotify.mockResolvedValueOnce({ ok: true });
      act(() => { mockState.lastTextFieldOnChange?.({ target: { value: "zzz" } }); });
      act(() => { vi.advanceTimersByTime(300); });
      await act(async () => { await Promise.resolve(); await Promise.resolve(); });
      expect(screen.getByText("No matching playlists or albums.")).toBeTruthy();

      mockState.searchSpotify.mockResolvedValueOnce({ ok: false });
      act(() => { mockState.lastTextFieldOnChange?.("yyy"); });
      act(() => { vi.advanceTimersByTime(300); });
      await act(async () => { await Promise.resolve(); await Promise.resolve(); });

      mockState.searchSpotify.mockRejectedValueOnce(new Error("search boom"));
      act(() => { mockState.lastTextFieldOnChange?.("xxx"); });
      act(() => { vi.advanceTimersByTime(300); });
      await act(async () => { await Promise.resolve(); await Promise.resolve(); });

      // Clear query sets results empty
      act(() => { mockState.lastTextFieldOnChange?.(undefined); });
      expect(screen.getByText("Type to search Spotify.")).toBeTruthy();

      // Close button gamepad focus/blur
      const closeBtn = screen.getByRole("button", { name: /Close/i });
      fireEvent.focus(closeBtn);
      fireEvent.blur(closeBtn);

      // ModalRoot onCancel & Focusable onCancelButton
      act(() => { mockState.lastModalOnCancel?.(); });
      act(() => { mockState.lastCancelButton?.(); });

      // Closing restores focus (with requestAnimationFrame)
      rerender(
        <PlaylistPickerModal
          isOpen={false}
          onClose={onClose}
          onSelect={onSelect}
          returnFocusTarget={focusTarget}
          onAfterCloseRestoreFocus={onAfterCloseRestoreFocus}
        />,
      );
      await act(async () => { vi.runAllTimers(); });
      expect(focusSpy).toHaveBeenCalled();
      expect(onAfterCloseRestoreFocus).toHaveBeenCalled();

      // Unmount cleanup
      unmount();
    });

    it("restores focus synchronously when requestAnimationFrame is unavailable", () => {
      const origRaf = globalThis.requestAnimationFrame;
      Object.defineProperty(globalThis, "requestAnimationFrame", {
        value: undefined,
        configurable: true,
        writable: true,
      });
      try {
        const target = document.createElement("button");
        const focusSpy = vi.spyOn(target, "focus");
        const afterClose = vi.fn();
        const { unmount } = render(
          <PlaylistPickerModal
            isOpen={true}
            onSelect={vi.fn()}
            returnFocusTarget={target}
            onAfterCloseRestoreFocus={afterClose}
            initialPlaylists={[{ id: "p1", name: "P1", uri: "spotify:playlist:p1", track_count: 5 }]}
          />,
        );
        unmount();
        expect(focusSpy).toHaveBeenCalled();
        expect(afterClose).toHaveBeenCalled();
      } finally {
        Object.defineProperty(globalThis, "requestAnimationFrame", {
          value: origRaf,
          configurable: true,
          writable: true,
        });
      }
    });
  });

  describe("ArtistsTab uncovered branches and abortable actions", () => {
    it("covers loading skeletons, empty states, missing image/name/id fallbacks", () => {
      const { rerender } = render(
        <ArtistsTab {...makeArtistProps({ loadingContent: true, followedArtists: [] })} />,
      );
      expect(screen.getByText("Followed Artists")).toBeTruthy();

      rerender(
        <ArtistsTab
          {...makeArtistProps({
            loadingContent: false,
            followedArtists: [
              { id: undefined as unknown as string, name: undefined as unknown as string },
            ],
          })}
        />,
      );
      expect(screen.getByTestId("mock-virtual-list")).toBeTruthy();

      // Detail view: loading skeletons for top tracks & all tracks
      const artistNoImg: ArtistItem = { id: "a1", name: "Solo Artist" };
      rerender(
        <ArtistsTab
          {...makeArtistProps({
            activeArtist: artistNoImg,
            loadingContent: true,
            artistTopTracks: [],
            artistAllTracks: [],
            artistAlbums: [{ id: "alb1", name: "Debut", artist: "Solo Artist", uri: "spotify:album:alb1" }],
          })}
        />,
      );
      expect(screen.getByText("Top Tracks")).toBeTruthy();
      expect(screen.getByText("All Tracks")).toBeTruthy();

      // Detail view: empty states for top tracks & all tracks + album click + image
      const onOpenAlbum = vi.fn();
      const albumWithImg: AlbumItem = {
        id: "alb2",
        name: "Second",
        artist: "Solo Artist",
        uri: "spotify:album:alb2",
        image_url: "https://i.scdn.co/alb2.jpg",
      };
      rerender(
        <ArtistsTab
          {...makeArtistProps({
            activeArtist: { ...artistNoImg, image_url: "https://i.scdn.co/a1.jpg" },
            loadingContent: false,
            artistTopTracks: [],
            artistAllTracks: [],
            artistAlbums: [albumWithImg, { id: "alb3", name: undefined as unknown as string, artist: "Solo Artist", uri: "spotify:album:alb3" }],
            onOpenAlbum,
          })}
        />,
      );
      fireEvent.click(screen.getByText("Second"));
      expect(onOpenAlbum).toHaveBeenCalledWith(albumWithImg);
    });

    it("covers abortable actions: abort previous, AbortError swallow, non-abort console.error, and unmount abort", async () => {
      const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
      const artist: ArtistItem = { id: "a1", name: "Radio Artist" };
      const topTrack: TrackItem = { id: "t1", name: "Hit", artist: "Radio Artist", uri: "spotify:track:t1" };
      const allTrackNoKey: TrackItem = { id: undefined as unknown as string, name: "B-Side", artist: "Radio Artist" };

      const onLoadMoreArtistTracks = vi
        .fn()
        .mockRejectedValueOnce(new Error("network down"))
        .mockImplementationOnce(() => new Promise(() => {}));
      const onStartArtistRadio = vi
        .fn()
        .mockRejectedValueOnce(Object.assign(new Error("aborted"), { name: "AbortError" }));

      const { unmount } = render(
        <ArtistsTab
          {...makeArtistProps({
            activeArtist: artist,
            artistTopTracks: [topTrack],
            artistAllTracks: [allTrackNoKey],
            hasMoreAllTracks: true,
            onLoadMoreArtistTracks,
            onStartArtistRadio,
          })}
        />,
      );

      // Non-abort error logs via console.error
      fireEvent.click(screen.getByText("Load More Tracks"));
      await waitFor(() =>
        expect(errorSpy).toHaveBeenCalledWith(
          "[Deckify ArtistsTab] Load more tracks error:",
          expect.any(Error),
        ),
      );

      // AbortError is swallowed without extra console.error
      const callsBefore = errorSpy.mock.calls.length;
      fireEvent.click(screen.getByText("Start Artist Radio"));
      await act(async () => { await Promise.resolve(); await Promise.resolve(); });
      expect(errorSpy.mock.calls.length).toBe(callsBefore);

      // Trigger pending action then unmount to exercise unmount abort
      fireEvent.click(screen.getByText("Load More Tracks"));
      unmount();
    });
  });
});
