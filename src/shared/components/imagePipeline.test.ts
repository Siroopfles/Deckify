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
