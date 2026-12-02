import { sleep } from "./_bootstrap.mjs";

export const name = "02-tabs-and-library";

const DATA_TABS = new Set([
  "Discovery",
  "Playlists",
  "Liked Songs",
  "Albums",
  "Artists",
  "Recently Played",
  "Podcasts",
  "Devices",
  "Settings",
]);

const CONTENT_CHECK_TABS = new Set([
  "Albums",
  "Artists",
  "Recently Played",
  "Podcasts",
  "Soundtracks",
]);

const ALL_TABS = [
  "Now Playing",
  "Lyrics",
  "Discovery",
  "Playlists",
  "Liked Songs",
  "Albums",
  "Artists",
  "Recently Played",
  "Podcasts",
  "Deck Wrapped",
  "Search",
  "Queue",
  "Devices",
  "Soundtracks",
  "Settings",
];

export async function run(ctx) {
  await ctx.ensureModalOpen();
  const tabResults = [];
  let discoveryTimeframes = [];
  let statsRanges = [];
  let statsHasContentOrEmpty = false;
  let queueOk = false;

  for (const tabName of ALL_TABS) {
    const switched = await ctx.clickSidebarTab(tabName, DATA_TABS.has(tabName) ? 750 : 350);

    await ctx.bpm.evaluate(() => {
      const target = Array.from(document.querySelectorAll('button, [tabindex="0"]')).find((el) => {
        const r = el.getBoundingClientRect();
        return r.left > 260 && r.width > 20 && r.height > 20;
      });
      if (target) target.focus();
    });
    await ctx.bpm.keyboard.press("ArrowDown");
    await sleep(120);

    const metrics = await ctx.getContentPaneMetrics();
    const activeTag = await ctx.bpm.evaluate(() => document.activeElement?.tagName || null);
    const focusRetained = activeTag !== null && activeTag !== "BODY";
    const needsItems = DATA_TABS.has(tabName);
    const dataLoaded = needsItems ? metrics.itemCount > 0 && !metrics.isLoadingOnly : metrics.contentTextLen > 10;
    const substantiveContent = CONTENT_CHECK_TABS.has(tabName)
      ? await ctx.bpm.evaluate(() => document.body.innerText.trim().length > 60)
      : true;

    if (tabName === "Discovery") {
      const rawClicks = await ctx.clickAllByText(["4 Weeks", "6 Months", "All Time"], 300);
      discoveryTimeframes = rawClicks.map((r) => ({ tf: r.label, clicked: r.clicked }));
    } else if (tabName === "Deck Wrapped") {
      statsRanges = await ctx.clickAllByText(["Week", "Month", "All Time"], 300);
      const { anyPresent } = await ctx.checkBodyText("bpm", [
        "Total Listening Time",
        "No Listening Stats Yet",
        "Music vs Podcasts",
      ]);
      statsHasContentOrEmpty = anyPresent;
    } else if (tabName === "Queue") {
      const { anyPresent } = await ctx.checkBodyText("bpm", [
        "Queue",
        "Up Next",
        "Queue is empty",
      ]);
      queueOk = anyPresent;
    }

    tabResults.push({
      tab: tabName,
      switched,
      ...metrics,
      focusRetained,
      dataLoaded,
      substantiveContent,
      ok:
        switched &&
        metrics.noHorizOverflow &&
        metrics.brokenImgs === 0 &&
        focusRetained &&
        dataLoaded &&
        substantiveContent,
    });
  }

  const failures = tabResults.filter((t) => !t.ok);
  const discoveryOk = discoveryTimeframes.length === 3 && discoveryTimeframes.every((x) => x.clicked);
  const statsOk = statsRanges.length === 3 && statsRanges.every((r) => r.clicked) && statsHasContentOrEmpty;

  return {
    ok: failures.length === 0 && discoveryOk && statsOk && queueOk,
    passed: tabResults.length - failures.length,
    total: tabResults.length,
    tabSummary: tabResults.map((t) => ({
      tab: t.tab,
      ok: t.ok,
      items: t.itemCount,
      tracks: t.trackCount,
      imgs: t.loadedImgs,
    })),
    discoveryTimeframes,
    statsRanges,
    statsHasContentOrEmpty,
    queueOk,
    failures,
  };
}
