import { describe, it, expect, vi, beforeEach } from "vitest";
import { setUiLanguage } from "../i18n";

const mockGetImage = vi.fn().mockResolvedValue({ ok: true, data_url: "data:image/jpeg;base64,MOCKCOVER" });

vi.mock("@decky/api", () => ({
  callable: (name: string) => {
    if (name === "get_image") return (...args: unknown[]) => mockGetImage(...args);
    return vi.fn().mockResolvedValue({ ok: true });
  },
  definePlugin: (fn: () => unknown) => fn,
  addEventListener: vi.fn(),
  removeEventListener: vi.fn(),
  toaster: { toast: vi.fn() },
}));

vi.mock("@decky/ui", () => ({
  PanelSection: vi.fn(),
  PanelSectionRow: vi.fn(),
  ToggleField: vi.fn(),
  Field: vi.fn(),
  DropdownItem: vi.fn(),
  ButtonItem: vi.fn(),
  SliderField: vi.fn(),
  TextField: vi.fn(),
  Focusable: vi.fn(),
  DialogButton: vi.fn(),
  ModalRoot: vi.fn(),
  Navigation: { Navigate: vi.fn() },
  Router: { MainRunningApp: null },
  showModal: vi.fn(),
  staticClasses: { Title: "title" },
}));

describe("47-05 FE-CORE-17 pluginRuntime artwork URL validation", () => {
  beforeEach(() => {
    setUiLanguage("en");
    mockGetImage.mockClear();
    mockGetImage.mockResolvedValue({ ok: true, data_url: "data:image/jpeg;base64,MOCKCOVER" });
  });

  it("rejects prefix-bypass loopback and non-raster data URIs without proxying them", async () => {
    const { resolveCachedArtworkSync, resolveProxiedArtworkAsync } = await import(
      "./pluginRuntime"
    );
    for (const evil of [
      "http://127.0.0.1.evil.com/img.png",
      "data:image/svg+xml;base64,PHN2Zz4=",
      "data:text/html;base64,PHNjcmlwdD4=",
      "javascript:alert(1)",
      "https://evil.example/img.png",
    ]) {
      expect(resolveCachedArtworkSync(evil)).toBeNull();
      await expect(resolveProxiedArtworkAsync(evil)).resolves.toBeNull();
    }
    expect(mockGetImage).not.toHaveBeenCalled();
  });

  it("accepts raster data URIs and exact loopback, proxies allowlisted CDN artwork", async () => {
    const { resolveCachedArtworkSync, resolveProxiedArtworkAsync } = await import(
      "./pluginRuntime"
    );
    expect(resolveCachedArtworkSync("data:image/jpeg;base64,ABC123")).toBe(
      "data:image/jpeg;base64,ABC123",
    );
    expect(resolveCachedArtworkSync("http://127.0.0.1:39281/art.jpg")).toBe(
      "http://127.0.0.1:39281/art.jpg",
    );
    await expect(
      resolveProxiedArtworkAsync("https://i.scdn.co/image/47-05-cover"),
    ).resolves.toBe("data:image/jpeg;base64,MOCKCOVER");
  });

  it("handles backend image rejections without unhandled promise rejections", async () => {
    const { resolveProxiedArtworkAsync } = await import("./pluginRuntime");
    mockGetImage.mockRejectedValueOnce(new Error("RPC failed"));
    await expect(
      resolveProxiedArtworkAsync("https://i.scdn.co/image/47-05-reject"),
    ).resolves.toBeNull();
  });
});
