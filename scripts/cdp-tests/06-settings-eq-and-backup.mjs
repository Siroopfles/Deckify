export const name = "06-settings-eq-and-backup";

export async function run(ctx) {
  await ctx.openModalTab("Settings", 600);

  const { allPresent, matches } = await ctx.checkBodyText("bpm", {
    hasAutoActivate: "Auto-Activate",
    hasVisualizer: "Spectrum Visualizer",
    hasStyle: "Visualizer Style",
    hasBurnIn: ["Burn-in Guard", "Burn-In"],
    hasEqSection: ["Equalizer", "EQ"],
    hasFlatPreset: "Flat",
    hasAltPreset: ["Bass Boost", "Rock"],
    hasTrackingToggle: "Track Deck Wrapped Listening Stats",
    hasBackupHeading: "Profile Backup & Restore",
  });

  const hasResetBtn = await ctx.hasButtonByText("Reset Stats");
  const hasCreateBackupBtn = await ctx.hasButtonByText("Create Backup");

  const ok = allPresent && hasResetBtn && hasCreateBackupBtn;

  return {
    ok,
    ...matches,
    hasResetBtn,
    hasCreateBackupBtn,
  };
}
