import { sleep } from "./_bootstrap.mjs";

export const name = "08-eq-and-overlay";

export async function run(ctx) {
  await ctx.ensureModalOpen();
  await ctx.clickSidebarTab("Settings");
  await sleep(500);

  // Check if Equalizer / Per-Game EQ modal button exists and opens cleanly
  const eqBtnClicked = await ctx.bpm.evaluate(() => {
    const btn = Array.from(document.querySelectorAll("button")).find(
      (b) => b.innerText.includes("Configure EQ") || b.innerText.includes("Per-Game EQ") || b.innerText.includes("Equalizer")
    );
    if (!btn) return false;
    const pk = Object.keys(btn).find((k) => k.startsWith("__reactProps"));
    if (pk && btn[pk]?.onClick) btn[pk].onClick({ preventDefault: () => {}, stopPropagation: () => {} });
    else btn.click();
    return true;
  });

  let eqModalRendered = false;
  let mainStillOpen = true;
  if (eqBtnClicked) {
    await sleep(500);
    eqModalRendered = await ctx.bpm.evaluate(
      () =>
        document.body.innerText.includes("60 Hz") ||
        document.body.innerText.includes("Preset") ||
        document.body.innerText.includes("Equalizer")
    );
    await ctx.bpm.keyboard.press("Escape");
    await sleep(400);
    mainStillOpen = await ctx.bpm.evaluate(() => document.body.innerText.includes("Back to Steam (B)"));
  }

  // Verify QAM In-Game Overlay toggle is present
  await ctx.ensureQamDeckifyOpen();
  const hasOverlayControl = await ctx.qam.evaluate(() =>
    document.body.innerText.includes("In-Game Overlay")
  );

  return {
    ok: (!eqBtnClicked || (eqModalRendered && mainStillOpen)) && hasOverlayControl,
    eqBtnClicked,
    eqModalRendered,
    mainStillOpen,
    hasOverlayControl,
  };
}
