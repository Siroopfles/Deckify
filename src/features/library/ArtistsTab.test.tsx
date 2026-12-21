import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import type { ArtistsTabProps } from "./ArtistsTab";

vi.mock("@decky/ui", async () => {
  const { createDeckyUiMock } = await import("../../test/deckyUiMock");
  return createDeckyUiMock();
});

vi.mock("../../shared/components/DeckifyImage", () => ({
  DeckifyImage: (props: Record<string, unknown>) => (
    <div data-testid="deckify-image" data-src={String(props.src ?? "")} />
  ),
}));

import { ArtistsTab } from "./ArtistsTab";
import { setUiLanguage } from "../../i18n";

function makeProps(overrides: Partial<ArtistsTabProps> = {}): ArtistsTabProps {
  return {
    followedArtists: [
      { id: "art-1", name: "Daft Punk", image_url: "https://i.scdn.co/art1" },
    ],
    activeArtist: null,
    artistTopTracks: [
      { id: "t1", name: "Around the World", artist: "Daft Punk", uri: "spotify:track:t1" },
    ],
    artistAlbums: [
      { id: "alb-1", name: "Discovery", artist: "Daft Punk", uri: "spotify:album:alb-1" },
    ],
    artistAllTracks: [
      { id: "t2", name: "One More Time", artist: "Daft Punk", uri: "spotify:track:t2" },
    ],
    hasMoreAllTracks: false,
    loadingAllTracks: false,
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

describe("ArtistsTab (RADIO-01 & All Tracks pagination)", () => {
  beforeEach(() => {
    setUiLanguage("en");
  });

  it("renders Followed Artists list and opens artist on click with focus feedback", () => {
    const onOpenArtist = vi.fn();
    const { container } = render(<ArtistsTab {...makeProps({ onOpenArtist })} />);
    expect(screen.getByText(/Followed Artists/i)).not.toBeNull();
    expect(screen.getByText("Daft Punk")).not.toBeNull();

    const row = container.querySelector('[data-deckify-label="Daft Punk"]') as HTMLElement;
    expect(row).not.toBeNull();
    fireEvent.focus(row);
    fireEvent.click(row);
    expect(onOpenArtist).toHaveBeenCalledWith({
      id: "art-1",
      name: "Daft Punk",
      image_url: "https://i.scdn.co/art1",
    });
  });

  it("renders Start Artist Radio button in detail header and invokes onStartArtistRadio(activeArtist)", () => {
    const artist = { id: "art-1", name: "Daft Punk", image_url: "https://i.scdn.co/art1" };
    const onStartArtistRadio = vi.fn();
    const onCloseArtist = vi.fn();

    const { rerender } = render(
      <ArtistsTab
        {...makeProps({
          activeArtist: artist,
          onStartArtistRadio,
          onCloseArtist,
        })}
      />,
    );

    const radioBtn = screen.getByText("Start Artist Radio").closest('[data-decky-ui="Focusable"]') as HTMLElement;
    expect(radioBtn).not.toBeNull();
    fireEvent.focus(radioBtn);
    fireEvent.click(radioBtn);
    expect(onStartArtistRadio).toHaveBeenCalledWith(artist);

    const backBtn = screen.getByText(/Back \(B\)/).closest('[data-decky-ui="Focusable"]') as HTMLElement;
    expect(backBtn).not.toBeNull();
    fireEvent.focus(backBtn);
    fireEvent.click(backBtn);
    expect(onCloseArtist).toHaveBeenCalledTimes(1);

    rerender(<ArtistsTab {...makeProps({ activeArtist: artist, onStartArtistRadio: undefined })} />);
    expect(screen.queryByText("Start Artist Radio")).toBeNull();
  });

  it("renders All Tracks section with Load More Tracks button when hasMoreAllTracks is true and invokes onLoadMoreArtistTracks", () => {
    const artist = { id: "art-1", name: "Daft Punk" };
    const onLoadMoreArtistTracks = vi.fn();

    const { rerender } = render(
      <ArtistsTab
        {...makeProps({
          activeArtist: artist,
          hasMoreAllTracks: true,
          loadingAllTracks: false,
          onLoadMoreArtistTracks,
        })}
      />,
    );

    expect(screen.getByText(/All Tracks/i)).not.toBeNull();
    const loadMoreBtn = screen.getByText("Load More Tracks").closest('[data-decky-ui="Focusable"]') as HTMLElement;
    expect(loadMoreBtn).not.toBeNull();
    fireEvent.focus(loadMoreBtn);
    fireEvent.click(loadMoreBtn);
    expect(onLoadMoreArtistTracks).toHaveBeenCalledTimes(1);

    rerender(
      <ArtistsTab
        {...makeProps({
          activeArtist: artist,
          hasMoreAllTracks: true,
          loadingAllTracks: true,
          onLoadMoreArtistTracks,
        })}
      />,
    );
    expect(screen.getByText(/Loading more tracks/i)).not.toBeNull();

    rerender(
      <ArtistsTab
        {...makeProps({
          activeArtist: artist,
          hasMoreAllTracks: false,
          onLoadMoreArtistTracks,
        })}
      />,
    );
    expect(screen.queryByText("Load More Tracks")).toBeNull();
  });
});
