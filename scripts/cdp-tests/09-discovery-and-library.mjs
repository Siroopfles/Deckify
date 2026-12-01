import { sleep } from "./_bootstrap.mjs";

export const name = "09-discovery-and-library";

export async function run(ctx) {
  await ctx.ensureModalOpen();
  await ctx.clickSidebarTab("Discovery");
  await sleep(800);

  // Cycle timeframe pills in Discovery (4 Weeks -> 6 Months -> All Time)
  const timeframes = ["4 Weeks", "6 Months", "All Time"];
  const timeframeClicks = [];
  for (const tf of timeframes) {
    const clicked = await ctx.bpm.evaluate((label) => {
      const btn = Array.from(document.querySelectorAll("button, div[tabindex]")).find(
        (b) => b.innerText?.trim() === label
      );
      if (!btn) return false;
      const pk = Object.keys(btn).find((k) => k.startsWith("__reactProps"));
      if (pk && btn[pk]?.onClick) btn[pk].onClick({ preventDefault: () => {}, stopPropagation: () => {} });
      else btn.click();
      return true;
    }, tf);
    await sleep(300);
    timeframeClicks.push({ tf, clicked });
  }

  // Verify library & soundtrack tabs render substantive content
  const libraryTabs = ["Albums", "Artists", "Recently Played", "Podcasts", "Soundtracks"];
  const tabContentChecks = [];
  for (const tab of libraryTabs) {
    await ctx.clickSidebarTab(tab);
    await sleep(500);
    const nonEmpty = await ctx.bpm.evaluate(() => document.body.innerText.trim().length > 60);
    tabContentChecks.push({ tab, nonEmpty });
  }

  const ok =
    timeframeClicks.every((x) => x.clicked) &&
    tabContentChecks.every((x) => x.nonEmpty);

  return { ok, timeframeClicks, tabContentChecks };
}
