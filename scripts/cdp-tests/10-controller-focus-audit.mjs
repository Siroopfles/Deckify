import { sleep } from "./_bootstrap.mjs";

export const name = "10-controller-focus-audit";

export async function run(ctx) {
  await ctx.ensureModalOpen();

  // Audit visible focus highlight on Now Playing TV Mode button & Settings controls
  await ctx.clickSidebarTab("Now Playing");
  await sleep(400);

  const nowPlayingBtn = ctx.bpm.locator('[data-testid="now-playing-tv-mode-btn"]');
  await nowPlayingBtn.focus({ timeout: 3000 });
  await sleep(150);
  const tvBtnFocus = await ctx.bpm.evaluate(() => {
    const el = document.querySelector('[data-testid="now-playing-tv-mode-btn"]');
    if (!el) return { found: false };
    const cs = window.getComputedStyle(el);
    return {
      found: true,
      hasVisualFocus:
        el.classList.contains("gpfocus") ||
        cs.boxShadow !== "none" ||
        cs.outlineStyle !== "none",
    };
  });

  // Audit TvSplitView top-bar pills focusHalo
  await ctx.bpm.evaluate(() => document.querySelector('[data-testid="now-playing-tv-mode-btn"]')?.click());
  await sleep(900);

  const pillIds = ["tv-romanize-btn", "tv-visualizer-btn", "tv-style-btn", "tv-jam-btn", "tv-exit-btn"];
  const tvPills = [];
  for (const id of pillIds) {
    await ctx.bpm.locator(`[data-testid="${id}"]`).focus({ timeout: 3000 });
    await sleep(120);
    const res = await ctx.bpm.evaluate((pillId) => {
      const el = document.querySelector(`[data-testid="${pillId}"]`);
      if (!el) return { id: pillId, found: false };
      const cs = window.getComputedStyle(el);
      return {
        id: pillId,
        found: true,
        hasVisualFocus: cs.boxShadow !== "none" && cs.transform.includes("1.02"),
      };
    }, id);
    tvPills.push(res);
  }

  const ok =
    tvBtnFocus.found &&
    tvBtnFocus.hasVisualFocus &&
    tvPills.every((p) => p.found && p.hasVisualFocus);

  return { ok, tvBtnFocus, tvPills };
}
