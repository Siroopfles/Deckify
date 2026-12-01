import { sleep } from "./_bootstrap.mjs";

export const name = "06-playlists-drilldown";

export async function run(ctx) {
  await ctx.ensureModalOpen();
  await ctx.clickSidebarTab("Playlists");
  await sleep(600);

  // Click first playlist card/row in content area (left > 240)
  const clickedPlaylist = await ctx.bpm.evaluate(() => {
    const items = Array.from(document.querySelectorAll('div[tabindex], button, [role="button"]')).filter((el) => {
      const r = el.getBoundingClientRect();
      return r.left > 240 && r.width > 120 && r.height > 36 && el.innerText.trim().length > 0;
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

  await sleep(1200);
  const drillState = await ctx.bpm.evaluate(() => {
    const txt = document.body.innerText;
    const hasBack = txt.includes("Back") || !!document.querySelector('button[aria-label*="Back"]');
    const trackCount = Array.from(document.querySelectorAll('div[tabindex="0"]')).filter((el) => {
      const r = el.getBoundingClientRect();
      return r.left > 240 && r.height >= 36 && el.innerText.includes(":");
    }).length;
    return { hasBack, trackCount };
  });

  // Navigate back to Playlists root
  await ctx.bpm.evaluate(() => {
    const backBtn = Array.from(document.querySelectorAll("button")).find(
      (b) => b.innerText.trim() === "Back" || b.innerText.includes("← Back")
    );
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
