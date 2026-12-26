import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";

const mockGetDevices = vi.fn();
const mockTransferPlayback = vi.fn();
const mockPullPlaybackToDeck = vi.fn();
const mockSetDeviceVolume = vi.fn();
const mockStartLibrespot = vi.fn();
const mockSendWolPacket = vi.fn();
const mockCheckWolHostStatus = vi.fn();

vi.mock("@decky/api", () => ({
  callable: (name: string) => {
    if (name === "get_devices") return (...args: unknown[]) => mockGetDevices(...args);
    if (name === "transfer_playback") return (...args: unknown[]) => mockTransferPlayback(...args);
    if (name === "pull_playback_to_deck") return (...args: unknown[]) => mockPullPlaybackToDeck(...args);
    if (name === "set_device_volume") return (...args: unknown[]) => mockSetDeviceVolume(...args);
    if (name === "start_librespot") return (...args: unknown[]) => mockStartLibrespot(...args);
    if (name === "send_wol_packet") return (...args: unknown[]) => mockSendWolPacket(...args);
    if (name === "check_wol_host_status") return (...args: unknown[]) => mockCheckWolHostStatus(...args);
    return vi.fn().mockResolvedValue({ ok: true });
  },
}));

vi.mock("@decky/ui", async () => {
  const { createDeckyUiMock } = await import("../../test/deckyUiMock");
  return createDeckyUiMock();
});

import {
  DevicesTab,
  getDeviceTypeIcon,
  getEngineBadgeLabel,
} from "./DevicesTab";
import { setUiLanguage } from "../../i18n";

describe("DevicesTab (Spotify Connect Hub 2.0)", () => {
  beforeEach(() => {
    setUiLanguage("en");
    vi.clearAllMocks();
    mockTransferPlayback.mockResolvedValue({ ok: true });
    mockPullPlaybackToDeck.mockResolvedValue({ ok: true });
    mockSetDeviceVolume.mockResolvedValue({ ok: true, volume_percent: 65 });
    mockStartLibrespot.mockResolvedValue({ ok: true });
    mockSendWolPacket.mockResolvedValue({ ok: true });
    mockCheckWolHostStatus.mockResolvedValue({ ok: true, reachable: true, method: "tcp" });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("renders pinned local Steam Deck status card with engine pill badge and compact Refresh button", async () => {
    mockGetDevices.mockResolvedValue({
      ok: true,
      local_device_name: "Deckify-OLED",
      audio_backend: "spotify_client",
      engine_running: true,
      engine_sleeping: false,
      devices: [
        { id: "deck-1", name: "Deckify-OLED", type: "Computer", is_active: true, volume_percent: 80 },
      ],
    });

    render(<DevicesTab showToast={vi.fn()} />);
    await waitFor(() => {
      expect(screen.getAllByText(/Deckify-OLED/).length).toBeGreaterThanOrEqual(1);
    });

    expect(getEngineBadgeLabel("spotify_client")).toBe("Spotify Client");
    expect(getEngineBadgeLabel("spotifyd")).toBe("spotifyd");
    expect(getEngineBadgeLabel("librespot")).toBe("librespot");
    expect(screen.getByText(/Spotify Client/)).not.toBeNull();

    const refreshBtn = screen.getByRole("button", { name: /Refresh/i });
    expect(refreshBtn.style.width).toBe("auto");
    expect(refreshBtn.style.minWidth).toBe("auto");
  });

  it("shows 'Pull Playback to Steam Deck' when external device is active and hides it when local device is active", async () => {
    mockGetDevices.mockResolvedValueOnce({
      ok: true,
      local_device_name: "Deckify",
      local_hardware_label: "Steam Deck",
      audio_backend: "librespot",
      engine_running: true,
      engine_sleeping: false,
      devices: [
        { id: "phone-1", name: "Pixel 8", type: "Smartphone", is_active: true, volume_percent: 60 },
        { id: "deck-1", name: "Deckify", type: "Computer", is_active: false, volume_percent: 75 },
      ],
    });

    const { unmount } = render(<DevicesTab showToast={vi.fn()} />);
    await waitFor(() => {
      expect(screen.getByRole("button", { name: /Pull Playback to Steam Deck/i })).not.toBeNull();
    });

    const pullBtn = screen.getByRole("button", { name: /Pull Playback to Steam Deck/i });
    expect(pullBtn.style.width).toBe("auto");
    fireEvent.focus(pullBtn);
    fireEvent.click(pullBtn);
    await waitFor(() => {
      expect(mockPullPlaybackToDeck).toHaveBeenCalledTimes(1);
    });
    unmount();

    mockGetDevices.mockResolvedValueOnce({
      ok: true,
      local_device_name: "Deckify",
      audio_backend: "librespot",
      engine_running: true,
      engine_sleeping: false,
      devices: [
        { id: "deck-1", name: "Deckify", type: "Computer", is_active: true, volume_percent: 75 },
      ],
    });
    render(<DevicesTab showToast={vi.fn()} />);
    await waitFor(() => {
      expect(screen.getByText(/Deckify/)).not.toBeNull();
    });
    expect(screen.queryByRole("button", { name: /Pull Playback to Steam Deck/i })).toBeNull();
  });

  it("maps Connect device types to distinct react-icons/fa icons and truncates long device names", async () => {
    expect(getDeviceTypeIcon("Computer", false)).toBeTruthy();
    expect(getDeviceTypeIcon("Smartphone", false)).toBeTruthy();
    expect(getDeviceTypeIcon("Tablet", false)).toBeTruthy();
    expect(getDeviceTypeIcon("Speaker", false)).toBeTruthy();
    expect(getDeviceTypeIcon("CastAudio", false)).toBeTruthy();
    expect(getDeviceTypeIcon("TV", false)).toBeTruthy();
    expect(getDeviceTypeIcon("Automobile", false)).toBeTruthy();
    expect(getDeviceTypeIcon("Unknown", false)).toBeTruthy();
    expect(getDeviceTypeIcon("Computer", true)).toBeTruthy();

    const longName = "Very Long Living Room Sonos Arc Ultra Soundbar Name";
    mockGetDevices.mockResolvedValue({
      ok: true,
      local_device_name: "Deckify",
      audio_backend: "librespot",
      engine_running: true,
      engine_sleeping: false,
      devices: [{ id: "spk-1", name: longName, type: "Speaker", is_active: true, volume_percent: 50 }],
    });

    render(<DevicesTab showToast={vi.fn()} />);
    await waitFor(() => {
      expect(screen.getByText(longName)).not.toBeNull();
    });
    const nameEl = screen.getByText(longName) as HTMLElement;
    expect(nameEl.style.textOverflow).toBe("ellipsis");
    expect(nameEl.style.overflow).toBe("hidden");
    expect(nameEl.style.whiteSpace).toBe("nowrap");
  });

  it("debounces remote volume SliderField by 300ms and renders Fixed Volume badge for restricted/null devices", async () => {
    vi.useFakeTimers();
    mockGetDevices.mockResolvedValueOnce({
      ok: true,
      local_device_name: "Deckify",
      audio_backend: "librespot",
      engine_running: true,
      engine_sleeping: false,
      devices: [
        { id: "spk-1", name: "Bedroom Speaker", type: "Speaker", is_active: true, volume_percent: 45, is_restricted: false, supports_volume: true },
        { id: "tv-1", name: "Living Room TV", type: "TV", is_active: false, volume_percent: null, is_restricted: true, supports_volume: false },
      ],
    });

    const { container, unmount } = render(<DevicesTab showToast={vi.fn()} />);
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });

    const slider = container.querySelector('input[type="range"]') as HTMLInputElement;
    expect(slider).not.toBeNull();
    expect(slider.getAttribute("aria-label")).toContain("Remote Volume — Bedroom Speaker");

    fireEvent.change(slider, { target: { value: "65" } });
    expect(mockSetDeviceVolume).not.toHaveBeenCalled();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(299);
    });
    expect(mockSetDeviceVolume).not.toHaveBeenCalled();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });
    expect(mockSetDeviceVolume).toHaveBeenCalledWith("spk-1", 65);
    expect(container.textContent).toContain("Fixed Volume");
    unmount();

    mockGetDevices.mockResolvedValueOnce({
      ok: true,
      local_device_name: "Deckify",
      audio_backend: "librespot",
      engine_running: true,
      engine_sleeping: false,
      devices: [
        { id: "tv-1", name: "Living Room TV", type: "TV", is_active: true, volume_percent: null, is_restricted: true, supports_volume: false },
      ],
    });
    const { container: fixedContainer } = render(<DevicesTab showToast={vi.fn()} />);
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(fixedContainer.querySelectorAll('input[type="range"]')).toHaveLength(0);
    expect(fixedContainer.textContent).toContain("This device does not support remote volume control.");
  });

  it("renders empty state card with Wake Local Engine and Refresh buttons in horizontal Focusable", async () => {
    mockGetDevices.mockResolvedValue({
      ok: true,
      local_device_name: "Deckify",
      audio_backend: "librespot",
      engine_running: false,
      engine_sleeping: false,
      devices: [],
    });

    const { container } = render(<DevicesTab showToast={vi.fn()} />);
    await waitFor(() => {
      expect(screen.getByText(/No Spotify Connect Devices Found/i)).not.toBeNull();
    });

    const horiz = Array.from(container.querySelectorAll('[flow-children="horizontal"]'));
    expect(
      horiz.some((el) => el.textContent?.includes("Wake Local Engine") && el.textContent?.includes("Refresh")),
    ).toBe(true);
  });

  it("renders Steam Machine hardware labels when local_hardware_label is 'Steam Machine'", async () => {
    mockGetDevices.mockResolvedValue({
      ok: true,
      local_device_name: "Bazzite",
      local_hostname: "bazzite",
      local_hardware_label: "Steam Machine",
      audio_backend: "librespot",
      engine_running: true,
      engine_sleeping: false,
      devices: [{ id: "phone-1", name: "Pixel 8", type: "Smartphone", is_active: true, volume_percent: 60 }],
    });

    const { container } = render(<DevicesTab showToast={vi.fn()} />);
    await waitFor(() => {
      expect(container.textContent).toContain("Steam Machine Engine");
    });
    expect(container.textContent).toContain("Pull Playback to Steam Machine");
    expect(container.textContent).not.toContain("Steam Deck Engine");
    expect(container.textContent).not.toContain("Pull Playback to Steam Deck");
  });

  it("deduplicates local device across differing hostname capitalization", async () => {
    mockGetDevices.mockResolvedValue({
      ok: true,
      local_device_name: "bazzite",
      local_hostname: "bazzite",
      local_hardware_label: "Steam Machine",
      audio_backend: "librespot",
      engine_running: true,
      engine_sleeping: false,
      devices: [
        { id: "local-1", name: "Bazzite", type: "Computer", is_active: true, volume_percent: 80 },
        { id: "phone-1", name: "Pixel 8", type: "Smartphone", is_active: false, volume_percent: 50 },
      ],
    });

    const { container } = render(<DevicesTab showToast={vi.fn()} />);
    await waitFor(() => {
      expect(screen.getByText("Pixel 8")).not.toBeNull();
    });
    const rows = container.querySelectorAll('[data-decky-ui="Focusable"][tabindex="0"]');
    expect(rows).toHaveLength(1);
    expect(rows[0].textContent).toContain("Pixel 8");
    expect(rows[0].textContent).not.toContain("Bazzite");
  });

  it("renders 'Start / Share Spotify Jam' and 'Jam Active' pill + 'End Jam' in DevicesTab", async () => {
    mockGetDevices.mockResolvedValue({
      ok: true,
      local_device_name: "Deckify",
      local_hostname: "steamdeck",
      audio_backend: "spotify_client",
      engine_running: true,
      engine_sleeping: false,
      devices: [],
    });
    const onOpenJamModal = vi.fn();
    const onEndJam = vi.fn();
    const { rerender } = render(
      <DevicesTab showToast={vi.fn()} jamSession={{ active: false }} onOpenJamModal={onOpenJamModal} />,
    );
    const startBtn = screen.getByTestId("devices-start-jam-btn");
    fireEvent.click(startBtn);
    expect(onOpenJamModal).toHaveBeenCalledTimes(1);

    rerender(
      <DevicesTab
        showToast={vi.fn()}
        jamSession={{ active: true, guest_count: 2, is_host: true }}
        onOpenJamModal={onOpenJamModal}
        onEndJam={onEndJam}
      />,
    );
    expect(screen.getByTestId("devices-jam-pill").textContent).toContain("Jam Active · 2");
    fireEvent.click(screen.getByTestId("devices-end-jam-btn"));
    expect(onEndJam).toHaveBeenCalledTimes(1);
  });

  it("renders Wake-on-LAN empty state and host rows with Wake and Check RPC dispatch", async () => {
    mockGetDevices.mockResolvedValue({ ok: true, devices: [] });
    const { container, rerender } = render(<DevicesTab showToast={vi.fn()} wolHosts={[]} />);
    expect(screen.getByTestId("wol-devices-section")).not.toBeNull();
    expect(screen.getByTestId("wol-empty-state")).not.toBeNull();
    expect(container.querySelectorAll('[flow-children="row"]')).toHaveLength(0);

    const wolHosts = [
      { id: "pc-1", name: "Steam Machine", mac: "AA:BB:CC:DD:EE:FF", broadcast_ip: "192.168.1.255", port: 9, host: "192.168.1.42", check_port: 22 },
    ];
    rerender(<DevicesTab showToast={vi.fn()} wolHosts={wolHosts} />);
    const row = screen.getByTestId("wol-host-row-pc-1");
    expect(row.textContent).toContain("Steam Machine");
    expect(row.textContent).toContain("AA:BB:CC:DD:EE:FF");

    fireEvent.click(screen.getByTestId("wol-wake-btn-pc-1"));
    await waitFor(() => {
      expect(mockSendWolPacket).toHaveBeenCalledWith("AA:BB:CC:DD:EE:FF", "192.168.1.255", 9);
    });

    fireEvent.click(screen.getByTestId("wol-check-btn-pc-1"));
    await waitFor(() => {
      expect(mockCheckWolHostStatus).toHaveBeenCalledWith("192.168.1.42", 22);
    });
  });

  it("handles omitted devices array, stale load rejection, and wake RPC failure fallback", async () => {
    const showToast = vi.fn();
    mockGetDevices.mockResolvedValueOnce({ ok: true });
    mockStartLibrespot.mockResolvedValueOnce({ ok: false });

    render(<DevicesTab showToast={showToast} />);
    await waitFor(() => {
      expect(screen.getByText(/No Spotify Connect Devices Found/i)).not.toBeNull();
    });

    // Wake RPC omits error message -> fallback toast
    mockGetDevices.mockResolvedValueOnce({ ok: true, devices: [] });
    fireEvent.click(screen.getByRole("button", { name: /Wake Local Engine/i }));
    await waitFor(() => {
      expect(showToast).toHaveBeenCalledWith("Failed to wake local engine");
    });

    // Stale load rejection is ignored, while active load rejection shows error toast
    showToast.mockClear();
    let rejectStale!: (err: unknown) => void;
    mockGetDevices.mockImplementationOnce(
      () => new Promise((_resolve, reject) => { rejectStale = reject; }),
    );
    fireEvent.click(screen.getAllByRole("button", { name: /Refresh/i })[0]);

    mockPullPlaybackToDeck.mockResolvedValueOnce({ ok: true });
    mockGetDevices.mockRejectedValueOnce(new Error("network down"));
    fireEvent.click(screen.getByRole("button", { name: /Pull Playback to Local Device/i }));
    await waitFor(() => {
      expect(showToast).toHaveBeenCalledWith(
        "Could not load Spotify Connect devices — check your network and press Refresh.",
      );
    });

    showToast.mockClear();
    await act(async () => {
      rejectStale(new Error("stale failure"));
      await Promise.resolve();
    });
    expect(showToast).not.toHaveBeenCalled();
  });
});
