export const name = "08-eq-and-overlay";

export async function run(ctx) {
  await ctx.openModalTab("Settings", 600);

  // Verify Settings EQ section & preset pills exist
  const { matches: eqMatches } = await ctx.checkBodyText("bpm", {
    hasEqHeader: ["Equalizer", "EQ"],
    hasFlat: "Flat",
    hasAltPreset: ["Bass Boost", "Rock"],
  });
  const hasEqHeader = eqMatches.hasEqHeader;
  const hasPresets = eqMatches.hasFlat && eqMatches.hasAltPreset;

  // Verify QAM In-Game Overlay toggle is present
  await ctx.ensureQamDeckifyOpen();
  const { allPresent: hasOverlayControl } = await ctx.checkBodyText("qam", ["In-Game Overlay"]);

  // Dismiss QAM overlay again so subsequent tests have an unobstructed modal
  await ctx.dismissQamOverlay();

  return {
    ok: hasEqHeader && hasPresets && hasOverlayControl,
    hasEqHeader,
    hasPresets,
    hasOverlayControl,
  };
}
