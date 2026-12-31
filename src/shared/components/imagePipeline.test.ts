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
  ImageRequestQueue,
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

describe("47-05 SH-05 imagePipeline guard + cancellation", () => {
  beforeEach(() => {
    clearImageCache();
    mockGetImage.mockReset();
  });

  afterEach(() => {
    clearImageCache();
  });

  it("rejects non-https, prefix-bypass and non-raster data URIs without calling the backend", async () => {
    await expect(fetchWithQueueAndCache("http://i.scdn.co/image/abc")).resolves.toBeNull();
    await expect(
      fetchWithQueueAndCache("http://127.0.0.1.attacker.tld/a.png"),
    ).resolves.toBeNull();
    await expect(
      fetchWithQueueAndCache("data:image/svg+xml;base64,PHN2Zz4="),
    ).resolves.toBeNull();
    await expect(fetchWithQueueAndCache("https://evil.example/a.png")).resolves.toBeNull();
    expect(mockGetImage).not.toHaveBeenCalled();
  });

  it("returns raster data URIs as-is and drops non-raster proxy responses", async () => {
    await expect(fetchWithQueueAndCache("data:image/png;base64,iVBORw0KGgo=")).resolves.toBe(
      "data:image/png;base64,iVBORw0KGgo=",
    );
    mockGetImage.mockResolvedValueOnce({
      ok: true,
      data_url: "data:image/svg+xml;base64,PHN2Zz4=",
    });
    await expect(fetchWithQueueAndCache("https://i.scdn.co/image/svg-resp")).resolves.toBeNull();
    expect(imgMemoryCache.has("https://i.scdn.co/image/svg-resp")).toBe(false);
  });

  it("cancels queued requests on abort so they never block the FIFO queue", async () => {
    const queue = new ImageRequestQueue(1);
    let releaseFirst: () => void = () => {};
    const first = queue.enqueue(
      () => new Promise<string>((resolve) => { releaseFirst = () => resolve("first"); }),
    );
    const controller = new AbortController();
    const secondTask = vi.fn(async () => "second");
    const second = queue.enqueue(secondTask, controller.signal);
    const third = queue.enqueue(async () => "third");
    expect(queue.pending).toBe(2);

    controller.abort();
    await expect(second).rejects.toMatchObject({ name: "AbortError" });
    expect(queue.pending).toBe(1);
    expect(secondTask).not.toHaveBeenCalled();

    releaseFirst();
    await expect(first).resolves.toBe("first");
    await expect(third).resolves.toBe("third");
    expect(queue.pending).toBe(0);
  });

  it("fetchWithQueueAndCache resolves null when aborted while queued", async () => {
    // Saturate the shared queue (maxConcurrent 4) with hanging backend calls.
    // Collect every resolver: overwriting a single `release` would leave
    // 3 of the 4 hanging promises unresolved and Promise.all below would
    // never settle (test timeout).
    const releases: Array<() => void> = [];
    mockGetImage.mockImplementation((url: string) => {
      if (url === "https://i.scdn.co/image/queued-abort") {
        return Promise.resolve({ ok: true, data_url: "data:image/jpeg;base64,QQ==" });
      }
      return new Promise((resolve) => {
        releases.push(() => resolve({ ok: true, data_url: "data:image/jpeg;base64,QQ==" }));
      });
    });
    const hanging = [0, 1, 2, 3].map((i) =>
      fetchWithQueueAndCache(`https://i.scdn.co/image/hang-${i}`),
    );
    const controller = new AbortController();
    const queued = fetchWithQueueAndCache("https://i.scdn.co/image/queued-abort", {
      signal: controller.signal,
    });
    controller.abort();
    await expect(queued).resolves.toBeNull();
    expect(mockGetImage).toHaveBeenCalledTimes(4);
    releases.forEach((release) => release());
    await Promise.all(hanging);
    // Flush microtasks so the un-cancelled shared queued-abort task drains activeCount to 0.
    await new Promise((resolve) => setTimeout(resolve, 0));
  });

  it("handles shared in-flight requests with and without AbortSignal", async () => {
    const dataUrl = "data:image/jpeg;base64,U0hBUkVE";
    let resolveReq: (val: { ok: boolean; data_url: string }) => void = () => {};
    mockGetImage.mockImplementationOnce(
      () => new Promise((resolve) => { resolveReq = resolve; }),
    );
    const src = "https://i.scdn.co/image/shared-inflight";
    const first = fetchWithQueueAndCache(src);
    const secondNoSignal = fetchWithQueueAndCache(src);
    const keepController = new AbortController();
    const thirdWithSignal = fetchWithQueueAndCache(src, { signal: keepController.signal });
    const abortController = new AbortController();
    const fourthAborted = fetchWithQueueAndCache(src, { signal: abortController.signal });

    abortController.abort();
    await expect(fourthAborted).resolves.toBeNull();

    resolveReq({ ok: true, data_url: dataUrl });
    await expect(first).resolves.toBe(dataUrl);
    await expect(secondNoSignal).resolves.toBe(dataUrl);
    await expect(thirdWithSignal).resolves.toBe(dataUrl);
    expect(mockGetImage).toHaveBeenCalledTimes(1);
  });

  it("does not poison sibling callers when the first caller aborts while queued (54-03)", async () => {
    const dataUrl = "data:image/jpeg;base64,UVVFVUVEX1NJQg==";
    const releases: Array<() => void> = [];
    mockGetImage.mockImplementation((url: string) => {
      if (url === "https://i.scdn.co/image/queued-shared") {
        return Promise.resolve({ ok: true, data_url: dataUrl });
      }
      return new Promise((resolve) => {
        releases.push(() => resolve({ ok: true, data_url: "data:image/jpeg;base64,QQ==" }));
      });
    });

    const hanging = [0, 1, 2, 3].map((i) =>
      fetchWithQueueAndCache(`https://i.scdn.co/image/hang-q-${i}`),
    );
    const ctrlA = new AbortController();
    const ctrlB = new AbortController();
    const src = "https://i.scdn.co/image/queued-shared";
    const callerA = fetchWithQueueAndCache(src, { signal: ctrlA.signal });
    const callerB = fetchWithQueueAndCache(src, { signal: ctrlB.signal });

    ctrlA.abort();
    await expect(callerA).resolves.toBeNull();

    releases.forEach((release) => release());
    await Promise.all(hanging);
    await expect(callerB).resolves.toBe(dataUrl);
    expect(imgMemoryCache.get(src)).toBe(dataUrl);
    expect(mockGetImage).toHaveBeenCalledTimes(5);
  });

  it("does not poison sibling callers when the first caller aborts while in-flight (54-03)", async () => {
    const dataUrl = "data:image/jpeg;base64,SU5GTElHSFRfU0lC";
    let resolveReq: (val: { ok: boolean; data_url: string }) => void = () => {};
    mockGetImage.mockImplementationOnce(
      () => new Promise((resolve) => { resolveReq = resolve; }),
    );

    const ctrlA = new AbortController();
    const ctrlB = new AbortController();
    const src = "https://i.scdn.co/image/inflight-shared";
    const callerA = fetchWithQueueAndCache(src, { signal: ctrlA.signal });
    const callerB = fetchWithQueueAndCache(src, { signal: ctrlB.signal });

    ctrlA.abort();
    await expect(callerA).resolves.toBeNull();

    resolveReq({ ok: true, data_url: dataUrl });
    await expect(callerB).resolves.toBe(dataUrl);
    expect(imgMemoryCache.get(src)).toBe(dataUrl);
    expect(mockGetImage).toHaveBeenCalledTimes(1);

    // Cache hit persists across subsequent callers
    const callerC = await fetchWithQueueAndCache(src);
    expect(callerC).toBe(dataUrl);
    expect(mockGetImage).toHaveBeenCalledTimes(1);
  });
});
