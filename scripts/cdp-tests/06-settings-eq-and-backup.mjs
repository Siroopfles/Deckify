export const name = "06-settings-eq-and-backup";

async function clickCategory(ctx, id) {
  await ctx.bpm.evaluate((catId) => {
    const btn = document.querySelector(`[data-testid="settings-category-pill-${catId}"]`);
    if (btn) btn.click();
  }, id);
  await ctx.bpm.waitForTimeout(350);
}

export async function run(ctx) {
  await ctx.openModalTab("Settings", 600);

  await clickCategory(ctx, "general");
  const generalCheck = await ctx.checkBodyText("bpm", {
    hasTrackingToggle: "Track Deck Wrapped Listening Stats",
  });
  const hasResetBtn = await ctx.hasButtonByText("Reset Stats");

  await clickCategory(ctx, "appearance_hud");
  const tvCheck = await ctx.checkBodyText("bpm", {
    hasVisualizer: "Spectrum Visualizer",
    hasStyle: "Visualizer Style",
    hasBurnIn: ["Burn-in Guard", "Burn-In"],
  });

  await clickCategory(ctx, "audio_dsp");
  const eqCheck = await ctx.checkBodyText("bpm", {
    hasEqSection: ["Equalizer", "EQ"],
    hasFlatPreset: "Flat",
    hasAltPreset: ["Bass Boost", "Rock"],
  });

  await clickCategory(ctx, "system_storage");
  const sysCheck = await ctx.checkBodyText("bpm", {
    hasAutoActivate: "Auto-Activate",
    hasBackupHeading: "Profile Backup & Restore",
  });
  const hasCreateBackupBtn = await ctx.hasButtonByText("Create Backup");

  const ok =
    generalCheck.allPresent &&
    tvCheck.allPresent &&
    eqCheck.allPresent &&
    sysCheck.allPresent &&
    hasResetBtn &&
    hasCreateBackupBtn;

  return {
    ok,
    ...generalCheck.matches,
    ...tvCheck.matches,
    ...eqCheck.matches,
    ...sysCheck.matches,
    hasResetBtn,
    hasCreateBackupBtn,
  };
}
