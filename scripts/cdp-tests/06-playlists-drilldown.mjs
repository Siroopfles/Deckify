import { sleep } from "./_bootstrap.mjs";

export const name = "06-playlists-drilldown";

export async function run(ctx) {
  await ctx.ensureModalOpen();
  await ctx.clickSidebarTab("Playlists");
  await sleep(1000);

  // Scope inside the Deckify modal (exclude Steam BPM background like "View more in your Library")
  const clickedPlaylist = await ctx.bpm.evaluate(() => {
    const items = Array.from(document.querySelectorAll('div[tabindex], [data-deckify-list-item], button')).filter((el) => {
      const r = el.getBoundingClientRect();
      const t = el.innerText.trim();
      return (
        r.left > 280 &&
        r.top > 80 &&
        r.width > 120 &&
        r.height >= 36 &&
        t.length > 0 &&
        t.length < 180 &&
        !t.includes("Back to Steam") &&
        !t.includes("View more in your Library") &&
        !t.includes("Recent Games")
      );
    });
    if (items.length === 0) return null;
    const target = items[0];
    const pk = Object.keys(target).find((k) => k.startsWith("__reactProps"));
    if (pk && target[pk]?.onClick) target[pk].onClick({ preventDefault: () => {}, stopPropagation: () => {} });
    else target.click();
    return target.innerText.trim().split("\n")[0].slice(0, 40);
  });

  if (!clickedPlaylist) {
    return { ok: false, reason: "no_playlist_item_found" };
  }

  await sleep(1400);
  const drillState = await ctx.bpm.evaluate(() => {
    const txt = document.body.innerText;
    const hasBack = txt.includes("Back") || !!document.querySelector('button[aria-label*="Back"]');
    const trackCount = Array.from(document.querySelectorAll('div[tabindex], [data-testid*="track"]')).filter((el) => {
      const r = el.getBoundingClientRect();
      return r.left > 240 && r.height >= 32 && /\d+:\d{2}/.test(el.innerText);
    }).length;
    return { hasBack, trackCount };
  });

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
    ok: drillState.hasBack || drillState.trackCount > 0,
    clickedPlaylist,
    ...drillState,
  };
}
