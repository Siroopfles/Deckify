import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { mockGetImage } = vi.hoisted(() => ({
  mockGetImage: vi.fn(),
}));

vi.mock("../../core/rpcClient", () => ({
  rpcClient: {
    getImage: mockGetImage,
  },
}));

import {
  clearImageCache,
  fetchWithQueueAndCache,
  imgMemoryCache,
  isSafeDirectImageUrl,
  isSafeImageDataUri,
  isSafeRemoteImageUrl,
  isValidCanvasUrl,
  resolveSafeArtworkUrl,
  safeCssBackgroundImage,
} from "./imagePipeline";

describe("imagePipeline", () => {
  beforeEach(() => {
    clearImageCache();
    mockGetImage.mockReset();
  });

  afterEach(() => {
    clearImageCache();
  });

  it("test_image_pipeline_memory_cache_hit", async () => {
    const src = "https://i.scdn.co/image/cached-cover";
    const dataUrl = "data:image/jpeg;base64,ZmFrZQ==";
    imgMemoryCache.set(src, dataUrl);

    const result = await fetchWithQueueAndCache(src);

    expect(result).toBe(dataUrl);
    expect(mockGetImage).not.toHaveBeenCalled();
  });

  it("fetches from backend and populates imgMemoryCache on miss", async () => {
    const src = "https://i.scdn.co/image/new-cover";
    const dataUrl = "data:image/jpeg;base64,bmV3";
    mockGetImage.mockResolvedValueOnce({ ok: true, data_url: dataUrl });

    const first = await fetchWithQueueAndCache(src);
    expect(first).toBe(dataUrl);
    expect(mockGetImage).toHaveBeenCalledTimes(1);
    expect(imgMemoryCache.get(src)).toBe(dataUrl);

    const second = await fetchWithQueueAndCache(src);
    expect(second).toBe(dataUrl);
    expect(mockGetImage).toHaveBeenCalledTimes(1);
  });
});

describe("47-05 strict URL/MIME validators (FE-CORE-17, APP-03/22/25, SH-03/05)", () => {
  it("accepts only raster base64 data URIs", () => {
    expect(isSafeImageDataUri("data:image/png;base64,iVBORw0KGgo=")).toBe(true);
    expect(isSafeImageDataUri("data:image/jpeg;base64,/9j/4AAQ")).toBe(true);
    expect(isSafeImageDataUri("data:image/svg+xml;base64,PHN2Zz4=")).toBe(false);
    expect(isSafeImageDataUri("data:text/html;base64,PHNjcmlwdD4=")).toBe(false);
    expect(isSafeImageDataUri("data:image/png,notbase64")).toBe(false);
  });

  it("enforces exact loopback hostname, never prefix matching", () => {
    expect(isSafeDirectImageUrl("http://127.0.0.1:39281/art.jpg")).toBe(true);
    expect(isSafeDirectImageUrl("http://localhost/art.jpg")).toBe(true);
    expect(isSafeDirectImageUrl("http://127.0.0.1.evil.com/img.png")).toBe(false);
    expect(isSafeDirectImageUrl("http://127.0.0.1@evil.com/img.png")).toBe(false);
    expect(isSafeDirectImageUrl("https://i.scdn.co/image/abc")).toBe(false);
  });

  it("enforces exact remote CDN hosts for the backend proxy", () => {
    expect(isSafeRemoteImageUrl("https://i.scdn.co/image/abc")).toBe(true);
    expect(isSafeRemoteImageUrl("https://image-cdn-ak.spotifycdn.com/image/abc")).toBe(true);
    expect(isSafeRemoteImageUrl("https://cdn.cloudflare.steamstatic.com/apps/440.jpg")).toBe(true);
    expect(isSafeRemoteImageUrl("https://i.scdn.co.evil.example/image/abc")).toBe(false);
    expect(isSafeRemoteImageUrl("https://evil.example/image/abc")).toBe(false);
    expect(isSafeRemoteImageUrl("http://i.scdn.co/image/abc")).toBe(false);
    expect(resolveSafeArtworkUrl(`local-cover://${"a".repeat(64)}`)).toBe(
      `local-cover://${"a".repeat(64)}`,
    );
    expect(resolveSafeArtworkUrl("local-cover://../../etc/passwd")).toBeNull();
  });

  it("validates canvas URLs against the scdn.co family only", () => {
    expect(isValidCanvasUrl("https://canvaz.scdn.co/upload/video.mp4")).toBe(true);
    expect(isValidCanvasUrl("https://evil.example/video.mp4")).toBe(false);
    expect(isValidCanvasUrl("https://canvaz.scdn.co.evil.example/video.mp4")).toBe(false);
  });

  it("quotes validated artwork into CSS url() and omits unsafe values (APP-03)", () => {
    expect(safeCssBackgroundImage("data:image/jpeg;base64,ABC123")).toBe(
      'url("data:image/jpeg;base64,ABC123")',
    );
    expect(safeCssBackgroundImage('https://i.scdn.co/image/x");}body{display:none}')).toBeUndefined();
    expect(safeCssBackgroundImage("https://i.scdn.co/image/abc")).toBeUndefined();
    expect(
      safeCssBackgroundImage(
        "https://i.scdn.co/image/abc",
        "data:image/jpeg;base64,ABC123",
      ),
    ).toBe('url("data:image/jpeg;base64,ABC123")');
    expect(safeCssBackgroundImage("data:image/svg+xml;base64,PHN2Zz4=")).toBeUndefined();
    expect(safeCssBackgroundImage(null)).toBeUndefined();
  });
});
