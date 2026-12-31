import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";

vi.mock("@decky/ui", async () => {
  const { createDeckyUiMock } = await import("../../test/deckyUiMock");
  return createDeckyUiMock();
});

import { ContextJumpChips, extractContextTargets } from "./ContextJumpChips";
import type { StatusResponse, TrackMeta } from "../../contracts/types";

function makeStatus(overrides: Partial<StatusResponse> = {}): StatusResponse {
  return {
    authenticated: true,
    running: true,
    librespot_running: false,
    spotify_client_running: true,
    play_state: "playing",
    track: null,
    position_ms: 0,
    is_playing: true,
    volume: 60,
    ...overrides,
  };
}

const MUSIC_TRACK: TrackMeta = {
  id: "trk-1",
  name: "Test Song",
  artist: "Test Artist",
  artist_id: "art-123",
  album: "Test Album",
  album_id: "alb-456",
  duration_ms: 210000,
  uri: "spotify:track:trk-1",
  media_type: "track",
};

describe("ContextJumpChips (FEAT-01)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("renders nothing when no track is playing or no valid context targets exist", () => {
    const { container: empty1 } = render(<ContextJumpChips status={makeStatus()} track={null} />);
    expect(empty1.innerHTML).toBe("");

    const { container: empty2 } = render(
      <ContextJumpChips
        status={makeStatus({ context_uri: null })}
        track={{
          id: "t-no-ids",
          name: "Unknown",
          artist: "Somebody",
          album: "Somewhere",
          duration_ms: 120000,
        }}
      />,
    );
    expect(empty2.innerHTML).toBe("");
  });

  it("renders separate horizontal D-pad focusable chips for artist, album, and active playlist", () => {
    const onOpenArtist = vi.fn();
    const onOpenAlbum = vi.fn();
    const onOpenPlaylist = vi.fn();
    const onOpenShow = vi.fn();

    render(
      <ContextJumpChips
        status={makeStatus({ context_uri: "spotify:playlist:pl-789" })}
        track={MUSIC_TRACK}
        onOpenArtist={onOpenArtist}
        onOpenAlbum={onOpenAlbum}
        onOpenPlaylist={onOpenPlaylist}
        onOpenShow={onOpenShow}
      />,
    );

    const row = screen.getByTestId("context-jump-chips");
    expect(row.getAttribute("data-decky-ui")).toBe("Focusable");
    expect(row.getAttribute("flow-children")).toBe("horizontal");

    const artistChip = screen.getByTestId("context-jump-artist");
    const albumChip = screen.getByTestId("context-jump-album");
    const contextChip = screen.getByTestId("context-jump-context");

    expect(artistChip.textContent).toContain("Test Artist");
    expect(albumChip.textContent).toContain("Test Album");
    expect(contextChip.textContent).toContain("Playlist");

    // Hover and focus trigger zero callbacks (on-demand only per D-01)
    fireEvent.mouseEnter(artistChip);
    fireEvent.focus(artistChip);
    fireEvent.mouseEnter(albumChip);
    fireEvent.focus(albumChip);
    fireEvent.mouseEnter(contextChip);
    fireEvent.focus(contextChip);
    expect(onOpenArtist).not.toHaveBeenCalled();
    expect(onOpenAlbum).not.toHaveBeenCalled();
    expect(onOpenPlaylist).not.toHaveBeenCalled();
    expect(onOpenShow).not.toHaveBeenCalled();

    // Activating invokes only the corresponding callback
    fireEvent.click(artistChip);
    expect(onOpenArtist).toHaveBeenCalledWith("art-123", "Test Artist");
    expect(onOpenAlbum).not.toHaveBeenCalled();
    expect(onOpenPlaylist).not.toHaveBeenCalled();

    fireEvent.click(albumChip);
    expect(onOpenAlbum).toHaveBeenCalledWith("alb-456", "Test Album");

    fireEvent.click(contextChip);
    expect(onOpenPlaylist).toHaveBeenCalledWith("pl-789", "Playlist");
    expect(onOpenShow).not.toHaveBeenCalled();
  });

  it("renders Show chip instead of Album for spoken episodes with show_id", () => {
    const onOpenAlbum = vi.fn();
    const onOpenShow = vi.fn();

    render(
      <ContextJumpChips
        status={makeStatus({ context_uri: "spotify:playlist:ignored-pl" })}
        track={{
          id: "ep-1",
          name: "Episode 1",
          artist: "Host Name",
          album: "Fallback Show",
          album_id: "should-not-render",
          duration_ms: 1800000,
          uri: "spotify:episode:ep-1",
          media_type: "episode",
          ...({ show_id: "show-42", show_name: "Great Podcast" } as Record<string, unknown>),
        } as TrackMeta}
        onOpenAlbum={onOpenAlbum}
        onOpenShow={onOpenShow}
      />,
    );

    expect(screen.queryByTestId("context-jump-album")).toBeNull();
    const showChip = screen.getByTestId("context-jump-context");
    expect(showChip.textContent).toContain("Great Podcast");

    fireEvent.click(showChip);
    expect(onOpenShow).toHaveBeenCalledWith("show-42", "Great Podcast");
    expect(onOpenAlbum).not.toHaveBeenCalled();
  });

  it("extracts show context from status.context_uri when show_id is absent on episode", () => {
    const targets = extractContextTargets(
      makeStatus({ context_uri: "spotify:show:show-ctx-9" }),
      {
        id: "ep-2",
        name: "Episode 2",
        artist: "Host",
        album: "Context Show Name",
        duration_ms: 900000,
        uri: "spotify:episode:ep-2",
        media_type: "episode",
      },
    );

    expect(targets.album).toBeNull();
    expect(targets.playlist).toBeNull();
    expect(targets.show).toEqual({
      id: "show-ctx-9",
      label: "Context Show Name",
      uri: "spotify:show:show-ctx-9",
    });
  });

  it("omits playlist context chip when context_uri is missing or not a playlist", () => {
    render(
      <ContextJumpChips
        status={makeStatus({ context_uri: "spotify:album:alb-456" })}
        track={MUSIC_TRACK}
      />,
    );

    expect(screen.getByTestId("context-jump-artist")).toBeTruthy();
    expect(screen.getByTestId("context-jump-album")).toBeTruthy();
    expect(screen.queryByTestId("context-jump-context")).toBeNull();
  });
});
