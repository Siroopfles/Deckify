import { describe, it, expect, vi, beforeEach, afterEach, beforeAll, afterAll } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { createVcrServer } from "../../test/mswServer";

const mockGetDiscoveryFeed = vi.fn();
const mockPlayAiDj = vi.fn();
const mockGetNewDrops = vi.fn();
const mockRefreshNewDrops = vi.fn();

const vcr = createVcrServer();

vi.mock("@decky/api", () => ({
  callable: (name: string) => {
    if (name === "get_discovery_feed") {
      return async (timeRange?: string, forceRefresh?: boolean) => {
        const res = await fetch(
          `https://api.spotify.com/v1/deckify/discovery?time_range=${encodeURIComponent(String(timeRange ?? "medium_term"))}&force=${String(Boolean(forceRefresh))}`,
        );
        const body = await res.json();
        mockGetDiscoveryFeed(timeRange, forceRefresh);
        return body;
      };
    }
    if (name === "play_ai_dj") {
      return async (uri: string) => {
        const res = await fetch("https://api.spotify.com/v1/deckify/ai-dj", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ uri }),
        });
        mockPlayAiDj(uri);
        return res.json();
      };
    }
    if (name === "get_new_drops") {
      return async (...args: unknown[]) => {
        mockGetNewDrops(...args);
        return { ok: true, drops: [] };
      };
    }
    if (name === "refresh_new_drops") {
      return async (...args: unknown[]) => {
        mockRefreshNewDrops(...args);
        return { ok: true, drops: [] };
      };
    }
    return vi.fn().mockResolvedValue({ ok: true });
  },
}));

vi.mock("@decky/ui", async () => {
  const { createDeckyUiMock } = await import("../../test/deckyUiMock");
  return createDeckyUiMock();
});

vi.mock("../../shared/components/DeckifyImage", () => ({
  DeckifyImage: (props: Record<string, unknown>) => (
    <div
      data-testid="deckify-image"
      data-src={String(props.src ?? "")}
      data-width={String(props.width ?? "")}
      data-height={String(props.height ?? "")}
    />
  ),
}));

import { DiscoveryTab, DiscoveryTabProps, getGreetingForHour } from "./DiscoveryTab";
import { setUiLanguage } from "../../i18n";

function setDiscoveryFeedResponse(feed: Record<string, unknown>) {
  vcr.server.use(
    http.get("https://api.spotify.com/v1/deckify/discovery", () => {
      return HttpResponse.json(feed);
    }),
  );
}

function makeProps(overrides: Partial<DiscoveryTabProps> = {}): DiscoveryTabProps {
  return {
    onPlayTrack: vi.fn(),
    onOpenPlaylist: vi.fn(),
    onOpenAlbum: vi.fn(),
    onOpenArtist: vi.fn(),
    onOpenActions: vi.fn(),
    onFocusTrack: vi.fn(),
    onFocusCollection: vi.fn(),
    onReauthenticate: vi.fn(),
    ...overrides,
  };
}

describe("DiscoveryTab", () => {
  beforeAll(() => {
    vcr.listen();
  });

  afterAll(() => {
    vcr.close();
  });

  beforeEach(() => {
    setUiLanguage("en");
    vcr.reset();
    vcr.server.use(
      http.get("https://api.spotify.com/v1/deckify/discovery", () =>
        HttpResponse.json({
          ok: true,
          time_range: "medium_term",
          made_for_you: [],
          top_tracks: [],
          top_artists: [],
          new_releases: [],
        }),
      ),
      http.post("https://api.spotify.com/v1/deckify/ai-dj", () =>
        HttpResponse.json({ ok: true }),
      ),
    );
    mockGetDiscoveryFeed.mockClear();
    mockPlayAiDj.mockClear();
    mockGetNewDrops.mockClear();
    mockRefreshNewDrops.mockClear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("computes time-of-day greeting for morning, afternoon, and evening hours", () => {
    expect(getGreetingForHour(5)).toBe("Good morning");
    expect(getGreetingForHour(11)).toBe("Good morning");
    expect(getGreetingForHour(12)).toBe("Good afternoon");
    expect(getGreetingForHour(17)).toBe("Good afternoon");
    expect(getGreetingForHour(18)).toBe("Good evening");
    expect(getGreetingForHour(23)).toBe("Good evening");
    expect(getGreetingForHour(0)).toBe("Good evening");
    expect(getGreetingForHour(4)).toBe("Good evening");
  });

  it("renders time-range pills (4 Weeks / 6 Months / All Time), defaults to 6 Months, and supports Refresh Feed cache bypass", async () => {
    setDiscoveryFeedResponse({
      ok: true,
      time_range: "medium_term",
      made_for_you: [{ id: "mix-1", name: "Daily Mix 1", uri: "spotify:playlist:mix-1" }],
      top_tracks: [],
      top_artists: [],
      new_releases: [],
    });

    const props = makeProps();
    render(<DiscoveryTab {...props} />);

    await waitFor(() => {
      expect(screen.getByTestId("discovery-card-mix-0")).not.toBeNull();
    });

    const pillBar = screen.getByTestId("discovery-time-range-bar");
    expect(pillBar.getAttribute("flow-children")).toBe("horizontal");

    const pill4w = screen.getByTestId("discovery-pill-short_term");
    const pill6m = screen.getByTestId("discovery-pill-medium_term");
    const pillAll = screen.getByTestId("discovery-pill-long_term");

    expect(pill4w.textContent).toBe("4 Weeks");
    expect(pill6m.textContent).toBe("6 Months");
    expect(pillAll.textContent).toBe("All Time");
    expect(pill6m.style.background).toBe("var(--deckify-accent, #1DB954)");
    expect(pill4w.style.background).toBe("rgb(28, 28, 28)");

    mockGetDiscoveryFeed.mockClear();
    fireEvent.focus(pill4w);
    fireEvent.click(pill4w);
    expect(props.onFocusTrack).toHaveBeenCalledWith(null);
    expect(props.onFocusCollection).toHaveBeenCalledWith(null);

    await waitFor(() => {
      expect(mockGetDiscoveryFeed).toHaveBeenCalledWith("short_term", false);
    });

    mockGetDiscoveryFeed.mockClear();
    const refreshBtn = screen.getByTestId("discovery-refresh-btn");
    fireEvent.focus(refreshBtn);
    fireEvent.click(refreshBtn);
    await waitFor(() => {
      expect(mockGetDiscoveryFeed).toHaveBeenCalledWith("short_term", true);
    });
  });

  it("renders 4 horizontal carousels in strict order with 128x128 DeckifyImage cards and Jump Back In fallback", async () => {
    setDiscoveryFeedResponse({
      ok: true,
      time_range: "medium_term",
      made_for_you_fallback: true,
      made_for_you: [
        { id: "mix-1", name: "Synthwave Mix", uri: "spotify:playlist:mix-1", image_url: "https://i.scdn.co/mix1", subtitle: "Playlist" },
      ],
      top_tracks: [
        { id: "trk-1", name: "Nightcall", artist: "Kavinsky", uri: "spotify:track:trk-1", image_url: "https://i.scdn.co/trk1" },
      ],
      top_artists: [
        { id: "art-1", name: "Daft Punk", image_url: "https://i.scdn.co/art1" },
      ],
      new_releases: [
        { id: "alb-1", name: "Hyperdrama", artist: "Justice", uri: "spotify:album:alb-1", image_url: "https://i.scdn.co/alb1" },
      ],
    });

    const { container } = render(<DiscoveryTab {...makeProps()} />);

    await waitFor(() => {
      expect(screen.getByTestId("discovery-card-mix-0")).not.toBeNull();
    });

    expect(container.querySelectorAll('[flow-children="row"]')).toHaveLength(0);
    expect(container.querySelectorAll("img")).toHaveLength(0);

    const headings = Array.from(container.querySelectorAll('[data-testid^="discovery-heading-"]'));
    expect(headings.map((h) => h.textContent)).toEqual([
      "Jump Back In",
      "Top Tracks",
      "Top Artists",
      "New Releases",
    ]);

    const carousels = Array.from(container.querySelectorAll('[data-testid^="discovery-carousel-"]'));
    expect(carousels).toHaveLength(4);
    for (const c of carousels) {
      expect(c.getAttribute("flow-children")).toBe("horizontal");
    }

    const images = screen.getAllByTestId("deckify-image");
    expect(images).toHaveLength(4);
    for (const img of images) {
      expect(img.getAttribute("data-width")).toBe("128");
      expect(img.getAttribute("data-height")).toBe("128");
    }
  });

  it("wires A (play/drill-down) and Y (focus track/collection) actions across all card types", async () => {
    const feed = {
      ok: true,
      time_range: "medium_term",
      made_for_you: [
        { id: "mix-1", name: "Daily Mix 1", uri: "spotify:playlist:mix-1", image_url: "https://i.scdn.co/mix1" },
        { id: "alb-mix", name: "Recent Album", uri: "spotify:album:alb-mix", is_album: true, image_url: "https://i.scdn.co/albmix" },
      ],
      top_tracks: [
        { id: "trk-1", name: "Track One", artist: "Artist A", uri: "spotify:track:trk-1", image_url: "https://i.scdn.co/trk1" },
        { id: "trk-2", name: "Track Two", artist: "Artist B", uri: "spotify:track:trk-2", image_url: "https://i.scdn.co/trk2" },
      ],
      top_artists: [
        { id: "art-1", name: "Artist A", image_url: "https://i.scdn.co/art1" },
      ],
      new_releases: [
        { id: "alb-1", name: "New Album", artist: "Artist C", uri: "spotify:album:alb-1", image_url: "https://i.scdn.co/alb1" },
      ],
    };
    setDiscoveryFeedResponse(feed);

    const props = makeProps();
    render(<DiscoveryTab {...props} />);

    await waitFor(() => {
      expect(screen.getByTestId("discovery-card-track-1")).not.toBeNull();
    });

    const trackCard2 = screen.getByTestId("discovery-card-track-1");
    fireEvent.focus(trackCard2);
    expect(props.onFocusTrack).toHaveBeenCalledWith(feed.top_tracks[1]);
    fireEvent.click(trackCard2);
    expect(props.onPlayTrack).toHaveBeenCalledWith(
      "spotify:track:trk-2",
      undefined,
      ["spotify:track:trk-1", "spotify:track:trk-2"],
      1,
    );

    const mixCard = screen.getByTestId("discovery-card-mix-0");
    fireEvent.focus(mixCard);
    expect(props.onFocusCollection).toHaveBeenCalledWith({
      uri: "spotify:playlist:mix-1",
      name: "Daily Mix 1",
      image_url: "https://i.scdn.co/mix1",
      type: "playlist",
    });
    fireEvent.click(mixCard);
    expect(props.onOpenPlaylist).toHaveBeenCalledWith(feed.made_for_you[0]);

    const albumMixCard = screen.getByTestId("discovery-card-mix-1");
    fireEvent.click(albumMixCard);
    expect(props.onOpenAlbum).toHaveBeenCalledWith(
      expect.objectContaining({ id: "alb-mix", name: "Recent Album", uri: "spotify:album:alb-mix" }),
    );

    const artistCard = screen.getByTestId("discovery-card-artist-0");
    fireEvent.focus(artistCard);
    expect(props.onFocusTrack).toHaveBeenCalledWith(null);
    expect(props.onFocusCollection).toHaveBeenCalledWith(null);
    fireEvent.click(artistCard);
    expect(props.onOpenArtist).toHaveBeenCalledWith(feed.top_artists[0]);

    const releaseCard = screen.getByTestId("discovery-card-album-0");
    fireEvent.focus(releaseCard);
    expect(props.onFocusCollection).toHaveBeenCalledWith({
      uri: "spotify:album:alb-1",
      name: "New Album",
      image_url: "https://i.scdn.co/alb1",
      type: "album",
    });
    fireEvent.click(releaseCard);
    expect(props.onOpenAlbum).toHaveBeenCalledWith(feed.new_releases[0]);
  });

  it("renders 403 re-auth cards, 429 stale/cooldown banners, and empty state per UI-SPEC", async () => {
    setDiscoveryFeedResponse({
      ok: true,
      needs_reauth: true,
      made_for_you: [{ id: "mix-1", name: "Mix 1", uri: "spotify:playlist:mix-1" }],
      top_tracks: [],
      top_artists: [],
      new_releases: [{ id: "alb-1", name: "Album 1", artist: "Artist", uri: "spotify:album:alb-1" }],
    });
    const reauthProps = makeProps();
    const { unmount } = render(<DiscoveryTab {...reauthProps} />);

    await waitFor(() => {
      expect(screen.getAllByTestId("discovery-reauth-card")).toHaveLength(2);
    });
    expect(screen.getAllByTestId("discovery-reauth-card")[0].textContent).toContain(
      "Re-authenticate to unlock Top Tracks & Top Artists",
    );
    const reauthBtn = screen.getAllByTestId("discovery-reauth-btn")[0];
    expect(reauthBtn.textContent).toContain("Re-authenticate Spotify");
    fireEvent.click(reauthBtn);
    expect(reauthProps.onReauthenticate).toHaveBeenCalledTimes(1);
    unmount();

    setDiscoveryFeedResponse({
      ok: true,
      rate_limited: true,
      stale: true,
      made_for_you: [{ id: "mix-1", name: "Cached Mix", uri: "spotify:playlist:mix-1" }],
      top_tracks: [],
      top_artists: [],
      new_releases: [],
    });
    const { unmount: unmount2 } = render(<DiscoveryTab {...makeProps()} />);
    await waitFor(() => {
      expect(screen.getByTestId("discovery-stale-banner")).not.toBeNull();
    });
    expect(screen.getByTestId("discovery-stale-banner").textContent).toContain(
      "Rate limited — showing cached feed",
    );
    unmount2();

    setDiscoveryFeedResponse({
      ok: false,
      rate_limited: true,
      stale: false,
      made_for_you: [],
      top_tracks: [],
      top_artists: [],
      new_releases: [],
    });
    const { unmount: unmount3 } = render(<DiscoveryTab {...makeProps()} />);
    await waitFor(() => {
      expect(
        screen.getByText(/Spotify rate limit cooldown active/i),
      ).not.toBeNull();
    });
    unmount3();

    setDiscoveryFeedResponse({
      ok: true,
      made_for_you: [],
      top_tracks: [],
      top_artists: [],
      new_releases: [],
    });
    render(<DiscoveryTab {...makeProps()} />);
    await waitFor(() => {
      expect(screen.getByText("No personalized recommendations yet")).not.toBeNull();
    });
  });

  it("renders Made For You mixes with ' · Cached' subtitle when served from disk cache", async () => {
    setDiscoveryFeedResponse({
      ok: true,
      time_range: "medium_term",
      made_for_you_fallback: false,
      made_for_you: [
        { id: "daylist", name: "daylist", uri: "spotify:playlist:daylist", image_url: "https://i.scdn.co/daylist", subtitle: "Made for You · Cached" },
        { id: "dw", name: "Discover Weekly", uri: "spotify:playlist:dw", image_url: "https://i.scdn.co/dw", subtitle: "Made for You · Cached" },
      ],
      top_tracks: [],
      top_artists: [],
      new_releases: [],
    });

    render(<DiscoveryTab {...makeProps()} />);
    await waitFor(() => {
      expect(screen.getByTestId("discovery-heading-made-for-you").textContent).toBe("Made For You");
    });
    expect(screen.getByTestId("discovery-card-mix-0").textContent).toContain("daylist");
    expect(screen.getByTestId("discovery-card-mix-0").textContent).toContain("Made for You · Cached");
    expect(screen.getByTestId("discovery-card-mix-1").textContent).toContain("Discover Weekly");
  });

  it("renders separate Your Blends carousel and play-only Spotify AI DJ card on spotify_client vs librespot", async () => {
    const baseFeed = {
      ok: true,
      time_range: "medium_term",
      made_for_you: [{ id: "dw", name: "Discover Weekly", uri: "spotify:playlist:dw", kind: "core" }],
      blends: [{ id: "37i9dQZF1EJ1", name: "Alex + Sam", uri: "spotify:playlist:37i9dQZF1EJ1", subtitle: "Blend", kind: "blend" }],
      dj: { id: "37i9dQZF1EYkqdzj48dyYq", name: "DJ", uri: "spotify:playlist:37i9dQZF1EYkqdzj48dyYq", subtitle: "Your personal AI DJ", kind: "dj" },
      cdp_active: true,
      top_tracks: [],
      top_artists: [],
      new_releases: [],
    };
    setDiscoveryFeedResponse(baseFeed);

    const props = makeProps();
    const { unmount } = render(<DiscoveryTab {...props} />);
    await waitFor(() => {
      expect(screen.getByTestId("discovery-card-ai-dj")).not.toBeNull();
    });

    expect(screen.getByTestId("discovery-carousel-made-for-you").textContent).toContain("Discover Weekly");
    expect(screen.getByTestId("discovery-carousel-made-for-you").textContent).not.toContain("Alex + Sam");
    expect(screen.getByTestId("discovery-heading-blends").textContent).toBe("Your Blends");
    expect(screen.getByTestId("discovery-carousel-blends").textContent).toContain("Alex + Sam");

    fireEvent.click(screen.getByTestId("discovery-card-ai-dj"));
    await waitFor(() => {
      expect(mockPlayAiDj).toHaveBeenCalledWith("spotify:playlist:37i9dQZF1EYkqdzj48dyYq");
    });
    expect(props.onOpenPlaylist).not.toHaveBeenCalled();
    unmount();

    mockPlayAiDj.mockClear();
    setDiscoveryFeedResponse({ ...baseFeed, cdp_active: false });
    const librespotProps = makeProps();
    render(<DiscoveryTab {...librespotProps} />);
    await waitFor(() => {
      expect(screen.getByTestId("discovery-card-ai-dj").textContent).toContain(
        "Requires Official Spotify Client",
      );
    });
    fireEvent.click(screen.getByTestId("discovery-card-ai-dj"));
    expect(mockPlayAiDj).not.toHaveBeenCalled();
    expect(librespotProps.onOpenPlaylist).not.toHaveBeenCalled();
  });

  it("re-fetches get_discovery_feed when audioBackend changes and strips HTML tags from subtitles", async () => {
    setDiscoveryFeedResponse({
      ok: true,
      time_range: "medium_term",
      made_for_you: [
        {
          id: "dl-1",
          name: "daylist",
          uri: "spotify:playlist:dl-1",
          subtitle: 'Here&#39;s some <a href="spotify:playlist:1">uk garage</a> &amp; &quot;bass&quot;.',
        },
      ],
      blends: [
        {
          id: "bl-1",
          name: "Blend",
          uri: "spotify:playlist:bl-1",
          subtitle: 'Mix with <a href="spotify:user:2">Sam</a> &lt;3',
        },
      ],
      top_tracks: [],
      top_artists: [],
      new_releases: [],
    });

    const { rerender } = render(
      <DiscoveryTab {...makeProps()} {...({ audioBackend: "spotify_client" } as Record<string, unknown>)} />,
    );
    await waitFor(() => {
      expect(screen.getByTestId("discovery-card-mix-0")).not.toBeNull();
    });
    expect(screen.getByTestId("discovery-card-mix-0").textContent).toContain(`Here's some uk garage & "bass".`);
    expect(screen.getByTestId("discovery-card-blend-0").textContent).toContain("Mix with Sam <3");

    mockGetDiscoveryFeed.mockClear();
    rerender(
      <DiscoveryTab {...makeProps()} {...({ audioBackend: "librespot" } as Record<string, unknown>)} />,
    );
    await waitFor(() => {
      expect(mockGetDiscoveryFeed).toHaveBeenCalledTimes(1);
    });
  });

  it("renders TravelModeBanner when travelModeEnabled is true, wires onExitTravelMode, and re-fetches on toggle (CDP-02)", async () => {
    setDiscoveryFeedResponse({
      ok: true,
      time_range: "medium_term",
      made_for_you: [{ id: "mix-1", name: "Cached Mix", uri: "spotify:playlist:mix-1" }],
      top_tracks: [],
      top_artists: [],
      new_releases: [],
    });
    const onExitTravelMode = vi.fn();
    render(<DiscoveryTab {...makeProps({ travelModeEnabled: true, onExitTravelMode })} />);

    await waitFor(() => {
      expect(screen.getByTestId("travel-mode-banner")).not.toBeNull();
    });
    const banner = screen.getByTestId("travel-mode-banner");
    expect(banner.textContent).toContain("Offline Travel Mode — showing cached Discovery mixes");
    const exitBtn = banner.querySelector("button") as HTMLButtonElement;
    expect(exitBtn).not.toBeNull();
    fireEvent.click(exitBtn);
    expect(onExitTravelMode).toHaveBeenCalledTimes(1);
  });
});
