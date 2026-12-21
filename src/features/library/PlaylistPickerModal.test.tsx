import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

const mockGetPlaylists = vi.fn();
const mockGetSavedAlbums = vi.fn();
const mockSearchSpotify = vi.fn();

vi.mock("@decky/api", () => ({
  callable: (name: string) => {
    if (name === "get_playlists") return (...args: unknown[]) => mockGetPlaylists(...args);
    if (name === "get_saved_albums") return (...args: unknown[]) => mockGetSavedAlbums(...args);
    if (name === "search_spotify") return (...args: unknown[]) => mockSearchSpotify(...args);
    return vi.fn().mockResolvedValue({ ok: true });
  },
}));

vi.mock("@decky/ui", async () => {
  const { createDeckyUiMock } = await import("../../test/deckyUiMock");
  return createDeckyUiMock();
});

vi.mock("../../shared/components/DeckifyImage", () => ({
  DeckifyImage: (props: Record<string, unknown>) => (
    <div data-testid="deckify-image" data-src={String(props.src ?? "")} />
  ),
}));

import { PlaylistPickerModal } from "./PlaylistPickerModal";
import { toSelection } from "../soundtracks/soundtrackUtils";
import { setUiLanguage } from "../../i18n";

const samplePlaylists = [
  { id: "p1", name: "Synthwave Mix", uri: "spotify:playlist:p1", image_url: "https://i.scdn.co/p1.jpg", track_count: 25 },
];
const sampleAlbums = [
  { id: "a1", name: "Tron Legacy OST", artist: "Daft Punk", uri: "spotify:album:a1", image_url: "https://i.scdn.co/a1.jpg" },
];

describe("PlaylistPickerModal Component", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setUiLanguage("en");
    mockGetPlaylists.mockResolvedValue({ ok: true, playlists: samplePlaylists });
    mockGetSavedAlbums.mockResolvedValue({ ok: true, albums: sampleAlbums });
    mockSearchSpotify.mockResolvedValue({ ok: true, playlists: samplePlaylists, albums: sampleAlbums });
  });

  it("renders null when closed", () => {
    const { container } = render(
      <PlaylistPickerModal isOpen={false} onClose={vi.fn()} onSelect={vi.fn()} />,
    );
    expect(container.firstChild).toBeNull();
  });

  it("renders My Playlists, My Albums, and Spotify Search tabs and switches with focus feedback (D-05)", async () => {
    render(
      <PlaylistPickerModal
        isOpen={true}
        onClose={vi.fn()}
        onSelect={vi.fn()}
        initialPlaylists={samplePlaylists}
        initialAlbums={sampleAlbums}
      />,
    );

    expect(screen.getByText("Select Soundtrack Music")).not.toBeNull();
    expect(screen.getByText("My Playlists")).not.toBeNull();
    expect(screen.getByText("My Albums")).not.toBeNull();
    expect(screen.getByText("Spotify Search")).not.toBeNull();

    const albumsTabBtn = screen.getByText("My Albums").closest('[data-decky-ui="Focusable"]') as HTMLElement;
    expect(albumsTabBtn).not.toBeNull();
    fireEvent.focus(albumsTabBtn);
    fireEvent.click(albumsTabBtn);
    await waitFor(() => {
      expect(screen.getByText("Tron Legacy OST")).not.toBeNull();
    });

    const searchTabBtn = screen.getByText("Spotify Search").closest('[data-decky-ui="Focusable"]') as HTMLElement;
    expect(searchTabBtn).not.toBeNull();
    fireEvent.focus(searchTabBtn);
    fireEvent.click(searchTabBtn);
    await waitFor(() => {
      expect(screen.getByPlaceholderText(/search/i)).not.toBeNull();
    });
  });

  it("invokes onSelect with { uri, name, image } and closes modal when clicking an item", () => {
    const onSelect = vi.fn();
    const onClose = vi.fn();

    render(
      <PlaylistPickerModal
        isOpen={true}
        onClose={onClose}
        onSelect={onSelect}
        initialPlaylists={samplePlaylists}
        initialAlbums={sampleAlbums}
      />,
    );

    const itemRow = screen.getByText("Synthwave Mix").closest('[data-decky-ui="Focusable"]') as HTMLElement;
    expect(itemRow).not.toBeNull();

    fireEvent.focus(itemRow);
    fireEvent.click(itemRow);
    expect(onSelect).toHaveBeenCalledWith({
      uri: "spotify:playlist:p1",
      name: "Synthwave Mix",
      image: "https://i.scdn.co/p1.jpg",
    });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("closes modal when clicking Close button", () => {
    const onClose = vi.fn();
    render(
      <PlaylistPickerModal
        isOpen={true}
        onClose={onClose}
        onSelect={vi.fn()}
        initialPlaylists={samplePlaylists}
      />,
    );

    const closeBtn = screen.getByRole("button", { name: /Close/i });
    fireEvent.focus(closeBtn);
    fireEvent.click(closeBtn);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("queries playlists and saved albums at offset 0 and supports showModal closeModal (Gap 2)", async () => {
    const closeModal = vi.fn();
    const onSelect = vi.fn();

    render(<PlaylistPickerModal closeModal={closeModal} onSelect={onSelect} />);

    await waitFor(() => {
      expect(mockGetPlaylists).toHaveBeenCalledWith(0);
    });

    const albumsTabBtn = screen.getByText("My Albums").closest('[data-decky-ui="Focusable"]') as HTMLElement;
    fireEvent.click(albumsTabBtn);
    await waitFor(() => {
      expect(mockGetSavedAlbums).toHaveBeenCalledWith(0);
    });

    const closeBtn = screen.getByRole("button", { name: /Close/i });
    fireEvent.click(closeBtn);
    expect(closeModal).toHaveBeenCalledTimes(1);
  });

  it("builds fallback spotify:playlist and spotify:album URIs in toSelection when uri is omitted (Gap 2)", () => {
    expect(toSelection({ id: "pl123", name: "No URI Playlist" })).toEqual({
      uri: "spotify:playlist:pl123",
      name: "No URI Playlist",
      image: undefined,
    });
    expect(toSelection({ id: "alb456", name: "No URI Album", artist: "Artist" })).toEqual({
      uri: "spotify:album:alb456",
      name: "No URI Album",
      image: undefined,
    });
  });
});
