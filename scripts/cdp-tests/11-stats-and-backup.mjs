import { sleep } from "./_bootstrap.mjs";

export const name = "11-stats-and-backup";

export async function run(ctx) {
  await ctx.ensureModalOpen();

  // 1. Navigate to Deck Wrapped tab
  const switchedToStats = await ctx.clickSidebarTab("Deck Wrapped");
  await sleep(600);

  const ranges = ["Week", "Month", "All Time"];
  const rangeClicks = [];
  for (const label of ranges) {
    const clicked = await ctx.bpm.evaluate((targetLabel) => {
      const btn = Array.from(document.querySelectorAll("button, div[tabindex]")).find(
        (b) => b.innerText?.trim() === targetLabel
      );
      if (!btn) return false;
      const pk = Object.keys(btn).find((k) => k.startsWith("__reactProps"));
      if (pk && btn[pk]?.onClick) {
        btn[pk].onClick({ preventDefault: () => {}, stopPropagation: () => {} });
      } else {
        btn.click();
      }
      return true;
    }, label);
    await sleep(350);
    rangeClicks.push({ label, clicked });
  }

  const statsCheck = await ctx.bpm.evaluate(() => {
    const text = document.body.innerText || "";
    const hasResetBtn = Array.from(document.querySelectorAll("button, div[tabindex]")).some(
      (b) => b.innerText?.trim() === "Reset Stats"
    );
    const hasContentOrEmpty =
      text.includes("Total Listening Time") ||
      text.includes("No Listening Stats Yet") ||
      text.includes("Music vs Podcasts");
    return { hasResetBtn, hasContentOrEmpty };
  });

  // 2. Navigate to Settings tab and verify Deck Wrapped opt-out + Profile Backup & Restore card
  const switchedToSettings = await ctx.clickSidebarTab("Settings");
  await sleep(600);

  const settingsCheck = await ctx.bpm.evaluate(() => {
    const text = document.body.innerText || "";
    const hasTrackingToggle = text.includes("Track Deck Wrapped Listening Stats");
    const hasBackupHeading = text.includes("Profile Backup & Restore");
    const hasCreateBackupBtn = Array.from(document.querySelectorAll("button, div[tabindex]")).some(
      (b) => b.innerText?.trim() === "Create Backup"
    );
    return { hasTrackingToggle, hasBackupHeading, hasCreateBackupBtn };
  });

  const ok =
    switchedToStats &&
    rangeClicks.every((r) => r.clicked) &&
    statsCheck.hasResetBtn &&
    statsCheck.hasContentOrEmpty &&
    switchedToSettings &&
    settingsCheck.hasTrackingToggle &&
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
