export const name = "10-controller-focus-audit";

export async function run(ctx) {
  await ctx.openModalTab("Now Playing", 400);

  // Audit visible focus highlight on Now Playing TV Mode button & Settings controls
  const [tvBtnFocus] = await ctx.auditTestIdFocus(["now-playing-tv-mode-btn"], { waitMs: 150 });

  // Audit TvSplitView top-bar pills focusHalo
  await ctx.enterTvSplitView(900);

  const pillIds = ["tv-romanize-btn", "tv-visualizer-btn", "tv-style-btn", "tv-jam-btn", "tv-exit-btn"];
  const tvPills = await ctx.auditTestIdFocus(pillIds, { requireScale: true, waitMs: 120 });

  const ok =
    tvBtnFocus.found &&
    tvBtnFocus.hasVisualFocus &&
    tvPills.every((p) => p.found && p.hasVisualFocus);

  return { ok, tvBtnFocus, tvPills };
}
