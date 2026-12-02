import { sleep } from "./_bootstrap.mjs";

export const name = "02-tabs-and-dpad";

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

  for (const tabName of ALL_TABS) {
    const switched = await ctx.clickSidebarTab(tabName);
    // Give network-backed tabs time to finish loading real items
    await sleep(DATA_TABS.has(tabName) ? 750 : 350);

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

    tabResults.push({
      tab: tabName,
      switched,
      ...metrics,
      focusRetained,
      dataLoaded,
      ok: switched && metrics.noHorizOverflow && metrics.brokenImgs === 0 && focusRetained && dataLoaded,
    });
  }

  const failures = tabResults.filter((t) => !t.ok);
  return {
    ok: failures.length === 0,
    passed: tabResults.length - failures.length,
    total: tabResults.length,
    tabSummary: tabResults.map((t) => ({
      tab: t.tab,
      ok: t.ok,
      items: t.itemCount,
      tracks: t.trackCount,
      imgs: t.loadedImgs,
    })),
    failures,
  };
}
