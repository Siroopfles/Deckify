export const name = "01-qam";

export async function run(ctx) {
  const playback = await ctx.ensurePlaybackStarted();
  await ctx.ensureQamDeckifyOpen();

  const snapshot = await ctx.getPageSnapshot("qam", "qam-deckify-root");
  const { matches } = await ctx.checkBodyText("qam", {
    hasFullScreenBtn: "Open Deckify (Full Screen)",
    hasVolume: "Volume",
    hasTravelMode: "Offline / Travel Mode",
    hasOverlayToggle: "In-Game Overlay",
  });
  const brokenImgs = await ctx.countBrokenImages("qam");

  const coreControlsOk =
    Boolean(matches.hasFullScreenBtn) &&
    Boolean(matches.hasTravelMode) &&
    Boolean(matches.hasOverlayToggle);

  const checks = [
    ctx.checkAssertion("qam.hasFullScreenBtn", matches.hasFullScreenBtn),
    ctx.checkAssertion("qam.hasTravelMode", matches.hasTravelMode),
    ctx.checkAssertion("qam.hasOverlayToggle", matches.hasOverlayToggle),
    ctx.checkAssertion(
      "qam.brokenImgs",
      brokenImgs === 0,
      brokenImgs === 0 ? "0 broken images" : `${brokenImgs} broken image(s)`
    ),
    ctx.checkAssertion(
      "qam.rawI18nKeys",
      !snapshot.rawI18nKeys || snapshot.rawI18nKeys.length === 0,
      snapshot.rawI18nKeys?.length ? `Leaked keys: ${snapshot.rawI18nKeys.join(", ")}` : "0 leaked keys"
    ),
    ctx.checkAssertion(
      "qam.hasVolume",
      matches.hasVolume,
      playback.started
        ? matches.hasVolume
          ? "Volume slider visible during active playback"
          : "Volume slider missing while playback is active"
        : `Skipped (idle): ${playback.reason || "No active playback"}`,
      playback.started ? (matches.hasVolume ? "PASS" : "FAIL") : "SKIP"
    ),
  ];

  const hardFailed = !coreControlsOk || brokenImgs > 0 || (playback.started && !matches.hasVolume);
  const status = hardFailed ? "FAIL" : playback.started ? "PASS" : "SKIP";

  return {
    ok: !hardFailed,
    status,
    skipped: status === "SKIP",
    reason: status === "SKIP" ? `Idle target (UI healthy): ${playback.reason}` : undefined,
    playbackIdle: !playback.started,
    playbackStarted: playback.started,
    playbackDetails: playback,
    ...matches,
    brokenImgs,
    passed: checks.filter((c) => c.status === "PASS").length,
    total: checks.length,
    checks,
  };
}
