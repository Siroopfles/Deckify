import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";

vi.mock("@decky/ui", async () => {
  const { createDeckyUiMock } = await import("../../test/deckyUiMock");
  return createDeckyUiMock();
});

vi.mock("./DeckifyImage", () => ({
  DeckifyImage: ({ src, width, height }: { src?: string | null; width?: number; height?: number }) => (
    <div
      data-testid="mock-deckify-image"
      data-src={src ?? ""}
      data-width={String(width ?? "")}
      data-height={String(height ?? "")}
    />
  ),
}));

import {
  TrackActionModal,
  TrackActionModalProps,
  getPlaylistAddCounts,
  recordPlaylistAddCount,
} from "./TrackActionModal";

function makeProps(overrides: Partial<TrackActionModalProps> = {}): TrackActionModalProps {
  return {
    actionTrack: { id: "trk-1", name: "Song One", artist: "Artist", uri: "spotify:track:trk-1" },
    activePlaylist: null,
    showAddToPlaylistModal: false,
    allUserPlaylists: [{ id: "pl-1", name: "Favorites", uri: "spotify:playlist:pl-1" }],
    onClose: vi.fn(),
    onPlayTrack: vi.fn(),
    onAddToQueue: vi.fn(),
    onOpenAddToPlaylist: vi.fn(),
    onCloseAddToPlaylist: vi.fn(),
    onAddTrackToPlaylist: vi.fn(),
    onStartRadio: vi.fn(),
    onOpenArtist: vi.fn(),
    onOpenAlbum: vi.fn(),
    onToggleLike: vi.fn(),
    setMode: vi.fn(),
    ...overrides,
  };
}

describe("TrackActionModal focus management (RTL)", () => {
  let rafQueue: Array<{ id: number; cb: FrameRequestCallback }>;
  let nextRafId: number;
  let origRaf: typeof requestAnimationFrame;
  let origCancelRaf: typeof cancelAnimationFrame;

  beforeEach(() => {
    rafQueue = [];
    nextRafId = 1;
    origRaf = globalThis.requestAnimationFrame;
    origCancelRaf = globalThis.cancelAnimationFrame;
    vi.stubGlobal("navigator", { language: "en-US" });
    globalThis.requestAnimationFrame = vi.fn((cb: FrameRequestCallback) => {
      const id = nextRafId++;
      rafQueue.push({ id, cb });
      return id;
    });
    globalThis.cancelAnimationFrame = vi.fn((id: number) => {
      rafQueue = rafQueue.filter((item) => item.id !== id);
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    globalThis.requestAnimationFrame = origRaf;
    globalThis.cancelAnimationFrame = origCancelRaf;
  });

  it("saves activeElement and focuses first InteractiveRow (tabIndex=0) via requestAnimationFrame on open", () => {
    const prevBtn = document.createElement("button");
    document.body.appendChild(prevBtn);
    prevBtn.focus();

    render(<TrackActionModal {...makeProps()} />);
    const modal = screen.getByTestId("track-action-modal");
    const firstRow = modal.querySelector("[data-decky-ui='Focusable'][tabindex='0']") as HTMLElement;
    expect(firstRow).not.toBeNull();
    const focusSpy = vi.spyOn(firstRow, "focus");

    expect(rafQueue.length).toBe(1);
    rafQueue.shift()!.cb(16);
    expect(focusSpy).toHaveBeenCalledTimes(1);
    prevBtn.remove();
  });

  it("restores focus to previously active element when actionTrack becomes null or unmounts", () => {
    const prevBtn = document.createElement("button");
    document.body.appendChild(prevBtn);
    prevBtn.focus();
    const restoreSpy = vi.spyOn(prevBtn, "focus");

    const { rerender, unmount } = render(<TrackActionModal {...makeProps()} />);
    expect(restoreSpy).not.toHaveBeenCalled();

    rerender(<TrackActionModal {...makeProps({ actionTrack: null })} />);
    expect(restoreSpy).toHaveBeenCalledTimes(1);

    restoreSpy.mockClear();
    rerender(<TrackActionModal {...makeProps()} />);
    unmount();
    expect(restoreSpy).toHaveBeenCalledTimes(1);
    prevBtn.remove();
  });

  it("transfers focus to first playlist row (or Cancel when empty) inside playlist-picker-overlay", () => {
    const { rerender } = render(<TrackActionModal {...makeProps({ showAddToPlaylistModal: true })} />);
    const picker = screen.getByTestId("playlist-picker-overlay");
    const rows = Array.from(picker.querySelectorAll("[data-decky-ui='Focusable']:not([flow-children])")) as HTMLElement[];
    expect(rows[1].getAttribute("tabindex")).toBe("0");
    expect(rows[2].getAttribute("tabindex")).toBe("0");

    const focusSpy = vi.spyOn(rows[0], "focus");
    rafQueue.shift()!.cb(16);
    expect(focusSpy).toHaveBeenCalledTimes(1);

    rerender(
      <TrackActionModal {...makeProps({ showAddToPlaylistModal: true, allUserPlaylists: [] })} />,
    );
    const emptyPicker = screen.getByTestId("playlist-picker-overlay");
    const emptyRows = Array.from(emptyPicker.querySelectorAll("[data-decky-ui='Focusable']:not([flow-children])")) as HTMLElement[];
    expect(emptyRows.length).toBe(2);
    expect(emptyRows[1].getAttribute("tabindex")).toBe("0");
  });
});

describe("TrackActionModal spoken content labels (RTL)", () => {
  beforeEach(() => {
    vi.stubGlobal("navigator", { language: "en-US" });
    vi.stubGlobal("requestAnimationFrame", vi.fn(() => 1));
    vi.stubGlobal("cancelAnimationFrame", vi.fn());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("renders music track labels", () => {
    const { container } = render(
      <TrackActionModal
        {...makeProps({
          actionTrack: {
            id: "trk-1",
            name: "Song One",
            artist: "Band Name",
            artist_id: "art-1",
            album: "Album Name",
            album_id: "alb-1",
            uri: "spotify:track:trk-1",
            media_type: "track",
          },
        })}
      />,
    );
    expect(container.textContent).toContain("Play Track");
    expect(container.textContent).toContain("Start Song Radio");
    expect(container.textContent).toContain("Go to Artist (Band Name)");
    expect(container.textContent).toContain("Go to Album");
    expect(container.textContent).not.toContain("Play Episode");
    expect(container.textContent).not.toContain("Go to Show");
  });

  it("renders episode/show labels and hides Start Song Radio and Go to Album for podcast episodes and audiobooks", () => {
    for (const mediaType of ["episode", "audiobook"] as const) {
      const { container, unmount } = render(
        <TrackActionModal
          {...makeProps({
            actionTrack: {
              id: "ep-1",
              name: "Episode One",
              artist: "Podcast Show",
              artist_id: "show-1",
              album: "Podcast Show",
              album_id: "alb-should-hide",
              uri: `spotify:${mediaType}:ep-1`,
              media_type: mediaType,
            },
          })}
        />,
      );
      expect(container.textContent).toContain("Play Episode");
      expect(container.textContent).toContain("Go to Show (Podcast Show)");
      expect(container.textContent).not.toContain("Play Track");
      expect(container.textContent).not.toContain("Start Song Radio");
      expect(container.textContent).not.toContain("Go to Artist");
      expect(container.textContent).not.toContain("Go to Album");
      unmount();
    }
  });
});

describe("TrackActionModal Phase 27 Queue & Playlist actions (RTL)", () => {
  beforeEach(() => {
    vi.stubGlobal("navigator", { language: "en-US" });
    vi.stubGlobal("requestAnimationFrame", vi.fn(() => 1));
    vi.stubGlobal("cancelAnimationFrame", vi.fn());
    localStorage.clear();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    localStorage.clear();
  });

  it("renders Move in Queue and Remove from Queue in queue mode", () => {
    const onMoveInQueue = vi.fn();
    const onRemoveFromQueue = vi.fn();
    render(
      <TrackActionModal
        {...makeProps({ mode: "queue", onMoveInQueue, onRemoveFromQueue })}
      />,
    );

    fireEvent.click(screen.getByText("Move in Queue"));
    fireEvent.click(screen.getByText("Remove from Queue"));
    expect(onMoveInQueue).toHaveBeenCalledTimes(1);
    expect(onRemoveFromQueue).toHaveBeenCalledTimes(1);
  });

  it("renders Move Track and Remove from Playlist only when playlist is editable", () => {
    const { container, rerender } = render(
      <TrackActionModal
        {...makeProps({
          mode: "playlists",
          isEditablePlaylist: true,
          canReorderPlaylist: true,
          onMoveInPlaylist: vi.fn(),
          onRemoveFromPlaylist: vi.fn(),
        })}
      />,
    );
    expect(container.textContent).toContain("Move Track");
    expect(container.textContent).toContain("Remove from Playlist");

    rerender(
      <TrackActionModal
        {...makeProps({
          mode: "playlists",
          isEditablePlaylist: false,
          onMoveInPlaylist: vi.fn(),
          onRemoveFromPlaylist: vi.fn(),
        })}
      />,
    );
    expect(container.textContent).not.toContain("Move Track");
    expect(container.textContent).not.toContain("Remove from Playlist");
  });

  it("filters out non-editable playlists in picker, renders + New Playlist with Track at top, and includes TextField search", () => {
    render(
      <TrackActionModal
        {...makeProps({
          showAddToPlaylistModal: true,
          allUserPlaylists: [
            { id: "pl-edit", name: "My Mix", uri: "spotify:playlist:pl-edit", is_editable: true },
            { id: "pl-ro", name: "Discover Weekly", uri: "spotify:playlist:pl-ro", is_editable: false },
          ],
        })}
      />,
    );
    const picker = screen.getByTestId("playlist-picker-overlay");
    expect(picker.textContent).toContain("+ New Playlist with Track");
    expect(picker.textContent).toContain("My Mix");
    expect(picker.textContent).not.toContain("Discover Weekly");
    expect(screen.getByLabelText("Search playlists")).toBeTruthy();

    const rows = Array.from(picker.querySelectorAll("[data-decky-ui='Focusable']"));
    expect(rows[0].textContent).toContain("+ New Playlist with Track");
  });

  it("renders DeckifyImage cover art on playlist picker rows and sorts frequent playlists first while preserving tie order", () => {
    localStorage.setItem("deckify_playlist_add_counts", JSON.stringify({ "pl-3": 5, "pl-1": 2 }));

    render(
      <TrackActionModal
        {...makeProps({
          showAddToPlaylistModal: true,
          allUserPlaylists: [
            { id: "pl-1", name: "Alpha", uri: "spotify:playlist:pl-1", image_url: "https://img/1.jpg", is_editable: true },
            { id: "pl-2", name: "Beta", uri: "spotify:playlist:pl-2", image_url: "https://img/2.jpg", is_editable: true },
            { id: "pl-3", name: "Gamma", uri: "spotify:playlist:pl-3", image_url: "https://img/3.jpg", is_editable: true },
            { id: "pl-4", name: "Delta", uri: "spotify:playlist:pl-4", is_editable: true },
          ],
        })}
      />,
    );
    const picker = screen.getByTestId("playlist-picker-overlay");
    const images = screen.getAllByTestId("mock-deckify-image");
    expect(images).toHaveLength(4);
    expect(images[0].getAttribute("data-src")).toBe("https://img/3.jpg");
    expect(images[0].getAttribute("data-width")).toBe("28");
    expect(images[0].getAttribute("data-height")).toBe("28");
    expect(images[1].getAttribute("data-src")).toBe("https://img/1.jpg");
    expect(images[2].getAttribute("data-src")).toBe("https://img/2.jpg");
    expect(images[3].getAttribute("data-src")).toBe("");

    const rows = Array.from(picker.querySelectorAll("[data-decky-ui='Focusable']:not([flow-children])"));
    expect(rows[1].textContent).toContain("Gamma");
    expect(rows[2].textContent).toContain("Alpha");
    expect(rows[3].textContent).toContain("Beta");
    expect(rows[4].textContent).toContain("Delta");

    recordPlaylistAddCount("pl-2");
    expect(getPlaylistAddCounts()["pl-2"]).toBe(1);

    localStorage.setItem("deckify_playlist_add_counts", "{bad-json");
    expect(getPlaylistAddCounts()).toEqual({});
  });
});
