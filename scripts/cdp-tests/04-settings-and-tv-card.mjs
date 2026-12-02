export const name = "04-settings-and-tv-card";

export async function run(ctx) {
  await ctx.openModalTab("Settings");

  const { allPresent, matches } = await ctx.checkBodyText("bpm", {
    hasAutoActivate: "Auto-Activate",
    hasVisualizer: "Spectrum Visualizer",
    hasStyle: "Visualizer Style",
    hasBurnIn: ["Burn-in Guard", "Burn-In"],
    hasEqSection: ["Equalizer", "EQ"],
  });

  return { ok: allPresent, ...matches };
}
