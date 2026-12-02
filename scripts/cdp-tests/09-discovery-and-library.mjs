export const name = "09-discovery-and-library";

export async function run(ctx) {
  await ctx.openModalTab("Discovery", 800);

  // Cycle timeframe pills in Discovery (4 Weeks -> 6 Months -> All Time)
  const rawClicks = await ctx.clickAllByText(["4 Weeks", "6 Months", "All Time"], 300);
  const timeframeClicks = rawClicks.map((r) => ({ tf: r.label, clicked: r.clicked }));

  // Verify library & soundtrack tabs render substantive content
  const libraryTabs = ["Albums", "Artists", "Recently Played", "Podcasts", "Soundtracks"];
  const tabContentChecks = [];
  for (const tab of libraryTabs) {
    await ctx.clickSidebarTab(tab, 500);
    const nonEmpty = await ctx.bpm.evaluate(() => document.body.innerText.trim().length > 60);
    tabContentChecks.push({ tab, nonEmpty });
  }

  const ok =
    timeframeClicks.every((x) => x.clicked) &&
    tabContentChecks.every((x) => x.nonEmpty);

  return { ok, timeframeClicks, tabContentChecks };
}
