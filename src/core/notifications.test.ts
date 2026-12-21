import { beforeEach, describe, expect, it, vi } from "vitest";

const toastMock = vi.fn();

vi.mock("@decky/api", () => ({
  toaster: {
    toast: (...args: unknown[]) => toastMock(...args),
  },
}));

import {
  DEFAULT_NOTIFICATION_CHANNELS,
  dispatchNotification,
  getNotificationChannel,
  getNotificationChannelPrefs,
  resetNotificationPrefsForTests,
  setNotificationChannel,
  syncNotificationChannelPrefs,
} from "./notifications";
import { resetBannerBusForTests } from "./bannerBus";

describe("core/notifications (single-channel router)", () => {
  beforeEach(() => {
    toastMock.mockClear();
    resetNotificationPrefsForTests();
    resetBannerBusForTests();
  });

  it("manages channel prefs and ignores invalid channel values", () => {
    expect(getNotificationChannel("track_change")).toBe(DEFAULT_NOTIFICATION_CHANNELS.track_change);
    expect(getNotificationChannelPrefs()).toEqual(DEFAULT_NOTIFICATION_CHANNELS);

    setNotificationChannel("track_change", "off");
    expect(getNotificationChannel("track_change")).toBe("off");

    setNotificationChannel("track_change", "invalid" as any);
    expect(getNotificationChannel("track_change")).toBe("off");
  });

  it("syncs legacy silentBannerEnabled=false and explicit prefs", () => {
    syncNotificationChannelPrefs(undefined, false);
    expect(getNotificationChannel("track_change")).toBe("toast");
    expect(getNotificationChannel("chord_action")).toBe("toast");
    expect(getNotificationChannel("offline_sync")).toBe("toast");
    expect(getNotificationChannel("bt_profile_switch")).toBe("toast");

    syncNotificationChannelPrefs({ track_change: "silent_banner", chord_action: "bad" }, true);
    expect(getNotificationChannel("track_change")).toBe("silent_banner");
    expect(getNotificationChannel("chord_action")).toBe("silent_banner");
  });

  it("suppresses events when channel is off", () => {
    setNotificationChannel("track_change", "off");
    const res = dispatchNotification({ type: "track_change", text: "Hello" });
    expect(res).toEqual({ channel: "off", delivered: false });
    expect(toastMock).not.toHaveBeenCalled();
  });

  it("routes silent_banner events and handles chime success/failure", () => {
    const okChime = vi.fn();
    const res1 = dispatchNotification({
      type: "track_change",
      text: "Song A",
      onBannerChime: okChime,
    });
    expect(res1).toEqual({ channel: "silent_banner", delivered: true });
    expect(okChime).toHaveBeenCalledTimes(1);

    const badChime = vi.fn(() => {
      throw new Error("audio fail");
    });
    const res2 = dispatchNotification({
      type: "track_change",
      text: "Song B",
      tone: "error",
      onBannerChime: badChime,
    });
    expect(res2).toEqual({ channel: "silent_banner", delivered: true });
    expect(badChime).toHaveBeenCalledTimes(1);
    expect(toastMock).not.toHaveBeenCalled();
  });

  it("routes toast events with optional fields and catches toaster throws", () => {
    setNotificationChannel("audio_sink", "toast");
    const onClick = vi.fn();
    const res = dispatchNotification({
      type: "audio_sink",
      title: "Audio",
      text: "Output changed",
      secondaryText: "Bluetooth",
      duration: 2000,
      playSound: true,
      sound: 1,
      onClick,
      logo: "icon",
    });
    expect(res).toEqual({ channel: "toast", delivered: true });
    expect(toastMock).toHaveBeenCalledWith({
      title: "Audio",
      body: "Output changed — Bluetooth",
      duration: 2000,
      playSound: true,
      sound: 1,
      onClick,
      logo: "icon",
    });

    toastMock.mockImplementationOnce(() => {
      throw new Error("toast crash");
    });
    const resErr = dispatchNotification({
      type: "playback_error",
      text: "Oops",
    });
    expect(resErr).toEqual({ channel: "toast", delivered: false });
  });
});
