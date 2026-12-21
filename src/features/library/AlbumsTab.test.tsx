import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import type { AlbumsTabProps } from "./AlbumsTab";

vi.mock("@decky/ui", async () => {
  const { createDeckyUiMock } = await import("../../test/deckyUiMock");
  return createDeckyUiMock();
});

vi.mock("../../shared/components/DeckifyImage", () => ({
  DeckifyImage: (props: Record<string, unknown>) => (
    <div data-testid="deckify-image" data-src={String(props.src ?? "")} />
  ),
}));

import { AlbumsTab } from "./AlbumsTab";
import { setUiLanguage } from "../../i18n";

const albumA = {
  id: "alb-1",
  name: "Discovery",
  artist: "Daft Punk",
  uri: "spotify:album:alb-1",
  track_count: 14,
  image_url: "https://i.scdn.co/alb1",
};

const albumB = {
  id: "alb-2",
  name: "Homework",
  artist: "Daft Punk",
  uri: "spotify:album:alb-2",
  track_count: 16,
};

function makeProps(overrides: Partial<AlbumsTabProps> = {}): AlbumsTabProps {
  return {
    savedAlbums: [albumA, albumB],
    activeAlbum: null,
    albumTracks: [
      { id: "t1", name: "One More Time", artist: "Daft Punk", uri: "spotify:track:t1" },
    ],
    loadingContent: false,
    onOpenAlbum: vi.fn(),
    onCloseAlbum: vi.fn(),
    onPlayTrack: vi.fn(),
    onToggleLike: vi.fn(),
    onOpenActions: vi.fn(),
    ...overrides,
  };
}

describe("AlbumsTab (RADIO-01 & Travel Mode / Offline)", () => {
  beforeEach(() => {
    setUiLanguage("en");
  });

  it("renders Album Radio button in detail view and invokes onStartAlbumRadio(activeAlbum)", () => {
    const onStartAlbumRadio = vi.fn();
    const onPlayTrack = vi.fn();

    const { rerender } = render(
      <AlbumsTab
        {...makeProps({
          activeAlbum: albumA,
          onStartAlbumRadio,
          onPlayTrack,
        })}
      />,
    );

    const radioBtn = screen.getByText("Album Radio").closest('[data-decky-ui="Focusable"]') as HTMLElement;
    expect(radioBtn).not.toBeNull();
    fireEvent.focus(radioBtn);
    fireEvent.click(radioBtn);
    expect(onStartAlbumRadio).toHaveBeenCalledWith(albumA);

    const playBtn = screen.getByText("Play Album").closest('[data-decky-ui="Focusable"]') as HTMLElement;
    expect(playBtn).not.toBeNull();
    fireEvent.focus(playBtn);
    fireEvent.click(playBtn);
    expect(onPlayTrack).toHaveBeenCalledWith("", albumA.uri);

    rerender(<AlbumsTab {...makeProps({ activeAlbum: albumA, onStartAlbumRadio: undefined })} />);
    expect(screen.queryByText("Album Radio")).toBeNull();
  });

  it("filters savedAlbums to downloaded items in Travel Mode and shows empty state when none downloaded", () => {
    const offlineDownloads = {
      [albumA.uri]: {
        uri: albumA.uri,
        name: albumA.name,
        type: "album" as const,
        offline_state: "downloaded" as const,
        offline_progress: 100,
      },
    };
    const onExitTravelMode = vi.fn();

    const { container, rerender } = render(
      <AlbumsTab
        {...makeProps({
          travelModeEnabled: true,
          onExitTravelMode,
          offlineDownloads,
        })}
      />,
    );

    expect(screen.getByTestId("travel-mode-banner")).not.toBeNull();
    const rows = container.querySelectorAll('[data-deckify-list-item="true"]');
    expect(rows).toHaveLength(1);
    expect(rows[0].textContent).toContain("Discovery");
    expect(rows[0].textContent).not.toContain("Homework");
    expect(rows[0].querySelector('[aria-label="Downloaded for offline"]')).not.toBeNull();

    rerender(<AlbumsTab {...makeProps({ travelModeEnabled: true, offlineDownloads: {} })} />);
    expect(screen.getByTestId("travel-mode-empty")).not.toBeNull();
    expect(screen.getByText(/No offline downloads yet/i)).not.toBeNull();
  });

  it("renders OfflineDownloadButton and OfflineProgressBar in album detail when downloading", () => {
    const onToggleOfflineDownload = vi.fn();
    render(
      <AlbumsTab
        {...makeProps({
          activeAlbum: albumA,
          offlineDownloads: {
            [albumA.uri]: {
              uri: albumA.uri,
              name: albumA.name,
              type: "album",
              offline_state: "downloading",
              offline_progress: 45,
            },
          },
          onToggleOfflineDownload,
        })}
      />,
    );

    expect(screen.getByTestId("offline-progress-bar")).not.toBeNull();
    const dlBtn = screen.getByRole("button", { name: /Downloading 45%/i });
    fireEvent.focus(dlBtn);
    fireEvent.click(dlBtn);
    expect(onToggleOfflineDownload).toHaveBeenCalledWith({
      uri: albumA.uri,
      name: albumA.name,
      type: "album",
      image_url: albumA.image_url,
      isDownloaded: false,
    });
  });
});
