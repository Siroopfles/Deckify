export const name = "11-stats-and-backup";

export async function run(ctx) {
  // 1. Navigate to Deck Wrapped tab
  const switchedToStats = await ctx.openModalTab("Deck Wrapped", 600);
  const rangeClicks = await ctx.clickAllByText(["Week", "Month", "All Time"], 350);

  const { anyPresent: hasContentOrEmpty } = await ctx.checkBodyText("bpm", [
    "Total Listening Time",
    "No Listening Stats Yet",
    "Music vs Podcasts",
  ]);
  const statsCheck = { hasContentOrEmpty };

  // 2. Navigate to Settings tab and verify Deck Wrapped opt-out, Reset Stats, & Profile Backup & Restore card
  const switchedToSettings = await ctx.clickSidebarTab("Settings", 600);
  const { matches: settingsMatches } = await ctx.checkBodyText("bpm", {
    hasTrackingToggle: "Track Deck Wrapped Listening Stats",
    hasBackupHeading: "Profile Backup & Restore",
  });
  const hasResetBtn = await ctx.hasButtonByText("Reset Stats");
  const hasCreateBackupBtn = await ctx.hasButtonByText("Create Backup");
  const settingsCheck = { ...settingsMatches, hasResetBtn, hasCreateBackupBtn };

  const ok =
    switchedToStats &&
    rangeClicks.every((r) => r.clicked) &&
    statsCheck.hasContentOrEmpty &&
    switchedToSettings &&
    settingsCheck.hasTrackingToggle &&
    settingsCheck.hasResetBtn &&
    settingsCheck.hasBackupHeading &&
    settingsCheck.hasCreateBackupBtn;

  return {
    ok,
    switchedToStats,
    rangeClicks,
    statsCheck,
    switchedToSettings,
    settingsCheck,
  };
}
