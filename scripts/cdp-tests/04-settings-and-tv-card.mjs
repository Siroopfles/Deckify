export const name = "04-settings-and-tv-card";

export async function run(ctx) {
  await ctx.ensureModalOpen();
  await ctx.clickSidebarTab("Settings");

  const settings = await ctx.bpm.evaluate(() => {
    const t = document.body.innerText;
    return {
      hasAutoActivate: t.includes("Auto-Activate"),
      hasVisualizer: t.includes("Spectrum Visualizer"),
      hasStyle: t.includes("Visualizer Style"),
      hasBurnIn: t.includes("Burn-in Guard") || t.includes("Burn-In"),
      hasEqSection: t.includes("Equalizer") || t.includes("EQ"),
    };
  });

  const ok =
    settings.hasAutoActivate &&
    settings.hasVisualizer &&
    settings.hasStyle &&
    settings.hasBurnIn &&
    settings.hasEqSection;
  return { ok, ...settings };
}
