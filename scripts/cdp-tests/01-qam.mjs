export const name = "01-qam";

export async function run(ctx) {
  const playback = await ctx.ensurePlaybackStarted();
  await ctx.ensureQamDeckifyOpen();
  const { allPresent, matches } = await ctx.checkBodyText("qam", {
    hasFullScreenBtn: "Open Deckify (Full Screen)",
    hasVolume: "Volume",
    hasTravelMode: "Offline / Travel Mode",
    hasOverlayToggle: "In-Game Overlay",
  });
  const brokenImgs = await ctx.countBrokenImages("qam");
  const ok = playback.started && allPresent && brokenImgs === 0;
  return { ok, playbackStarted: playback.started, ...matches, brokenImgs };
}
