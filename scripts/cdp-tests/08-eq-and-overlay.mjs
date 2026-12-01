import { sleep } from "./_bootstrap.mjs";

export const name = "08-eq-and-overlay";

export async function run(ctx) {
  await ctx.ensureModalOpen();
  await ctx.clickSidebarTab("Settings");
  await sleep(600);

  // Verify Settings EQ section & preset pills exist
  const eqCheck = await ctx.bpm.evaluate(() => {
    const t = document.body.innerText;
    const hasEqHeader = t.includes("Equalizer") || t.includes("EQ");
    const hasPresets = t.includes("Flat") && (t.includes("Bass Boost") || t.includes("Rock"));
    return { hasEqHeader, hasPresets };
  });

  // Verify QAM In-Game Overlay toggle is present
  await ctx.ensureQamDeckifyOpen();
  const hasOverlayControl = await ctx.qam.evaluate(() =>
    document.body.innerText.includes("In-Game Overlay")
  );
  // Dismiss QAM overlay again so subsequent tests have an unobstructed modal
  if (
    await ctx.qam.evaluate(
      () => document.body.getBoundingClientRect().width > 0 && document.body.innerText.includes("Open Deckify (Full Screen)")
    )
  ) {
    await ctx.bpm.keyboard.press("Control+2");
    await sleep(400);
  }

  return {
    ok: eqCheck.hasEqHeader && eqCheck.hasPresets && hasOverlayControl,
    ...eqCheck,
    hasOverlayControl,
  };
}
