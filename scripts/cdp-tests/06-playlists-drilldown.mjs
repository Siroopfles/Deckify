import { sleep } from "./_bootstrap.mjs";

export const name = "06-playlists-drilldown";

export async function run(ctx) {
  await ctx.openModalTab("Playlists", 1200);

  // Pick a real playlist row/card (prefer a clickable item with a cover <img> in the content pane)
  const clickedPlaylist = await ctx.clickFirstContentItem({
    excludeTexts: ["Recent Games", "Refresh"],
    preferRegexSource: "track|song|nummer",
  });

  if (!clickedPlaylist) {
    return { ok: false, reason: "no_playlist_item_found" };
  }

  await sleep(1800);
  const metrics = await ctx.getContentPaneMetrics();
  const hasBack = await ctx.bpm.evaluate(
    () =>
      document.body.innerText.includes("Back") ||
      !!document.querySelector('button[aria-label*="Back"]')
  );

  // Navigate back to Playlists root
  (await ctx.clickButtonByText("Back", { waitMs: 500 })) ||
    (await ctx.clickButtonByText(["← Back", "Back to Playlists"], { matchMode: "includes", waitMs: 500 }));

  return {
    ok: hasBack && (metrics.trackCount > 0 || metrics.itemCount > 0),
    clickedPlaylist,
    hasBack,
    trackCount: metrics.trackCount,
    itemCount: metrics.itemCount,
    loadedImgs: metrics.loadedImgs,
  };
}
