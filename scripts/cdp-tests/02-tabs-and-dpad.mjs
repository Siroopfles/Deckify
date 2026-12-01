import { sleep } from "./_bootstrap.mjs";

export const name = "02-tabs-and-dpad";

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
    await ctx.bpm.evaluate(() => {
      const target = Array.from(document.querySelectorAll('button, [tabindex="0"]')).find((el) => {
        const r = el.getBoundingClientRect();
        return r.left > 240 && r.width > 20 && r.height > 20;
      });
      if (target) target.focus();
    });
    await ctx.bpm.keyboard.press("ArrowDown");
    await sleep(120);

    const check = await ctx.bpm.evaluate((tab) => {
      const brokenImgs = Array.from(document.querySelectorAll("img")).filter(
        (img) => img.getBoundingClientRect().width > 0 && img.complete && img.naturalWidth === 0
      ).length;
      const activeTag = document.activeElement?.tagName || null;
      return {
        tab,
        noHorizOverflow: document.documentElement.scrollWidth <= window.innerWidth + 2,
        brokenImgs,
        hasContent: document.body.innerText.trim().length > 40,
        focusRetained: activeTag !== null && activeTag !== "BODY",
      };
    }, tabName);
    tabResults.push({ switched, ...check });
  }

  const failures = tabResults.filter(
    (t) => !t.switched || !t.noHorizOverflow || t.brokenImgs > 0 || !t.hasContent || !t.focusRetained
  );
  return { ok: failures.length === 0, passed: tabResults.length - failures.length, total: tabResults.length, failures };
}
