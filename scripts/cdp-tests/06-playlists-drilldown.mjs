import { sleep } from "./_bootstrap.mjs";

export const name = "06-playlists-drilldown";

export async function run(ctx) {
  await ctx.ensureModalOpen();
  await ctx.clickSidebarTab("Playlists");
  await sleep(1200);

  // Pick a real playlist row/card (prefer Liked Songs or a row mentioning "tracks" / containing an image)
  const clickedPlaylist = await ctx.bpm.evaluate(() => {
    const items = Array.from(document.querySelectorAll('div[tabindex], [data-deckify-list-item], button')).filter((el) => {
      const r = el.getBoundingClientRect();
      const t = el.innerText?.trim() || "";
      return (
        r.left > 280 &&
        r.top > 80 &&
        r.width > 120 &&
        r.height >= 40 &&
        t.length > 0 &&
        t.length < 180 &&
        !t.includes("Back to Steam") &&
        !t.includes("View more in your Library") &&
        !t.includes("Recent Games") &&
        !t.includes("Refresh")
      );
    });
    if (items.length === 0) return null;
    const preferred =
      items.find((el) => el.querySelector("img") && /track|song|nummer/i.test(el.innerText)) ||
      items.find((el) => el.querySelector("img")) ||
      items[0];
    const pk = Object.keys(preferred).find((k) => k.startsWith("__reactProps"));
    if (pk && preferred[pk]?.onClick) preferred[pk].onClick({ preventDefault: () => {}, stopPropagation: () => {} });
    else preferred.click();
    return preferred.innerText.trim().split("\n")[0].slice(0, 40);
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
  await ctx.bpm.evaluate(() => {
    const backBtn = Array.from(document.querySelectorAll("button, div[tabindex]")).find((b) => {
      const t = b.innerText.trim();
      return t === "Back" || t.includes("← Back") || t.includes("Back to Playlists");
    });
    if (backBtn) {
      const pk = Object.keys(backBtn).find((k) => k.startsWith("__reactProps"));
      if (pk && backBtn[pk]?.onClick) backBtn[pk].onClick({ preventDefault: () => {}, stopPropagation: () => {} });
      else backBtn.click();
    }
  });
  await sleep(500);

  return {
    ok: hasBack && (metrics.trackCount > 0 || metrics.itemCount > 0),
    clickedPlaylist,
    hasBack,
    trackCount: metrics.trackCount,
    itemCount: metrics.itemCount,
    loadedImgs: metrics.loadedImgs,
  };
}
