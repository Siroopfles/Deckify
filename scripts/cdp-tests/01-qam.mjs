export const name = "01-qam";

export async function run(ctx) {
  await ctx.ensureQamDeckifyOpen();
  const { allPresent, matches } = await ctx.checkBodyText("qam", {
    hasFullScreenBtn: "Open Deckify (Full Screen)",
    hasVolume: "Volume",
    hasTravelMode: "Offline / Travel Mode",
    hasOverlayToggle: "In-Game Overlay",
  });
  const brokenImgs = await ctx.countBrokenImages("qam");
  const ok = allPresent && brokenImgs === 0;
  return { ok, ...matches, brokenImgs };
}
