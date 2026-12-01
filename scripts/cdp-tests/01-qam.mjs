export const name = "01-qam";

export async function run(ctx) {
  await ctx.ensureQamDeckifyOpen();
  const qamCheck = await ctx.qam.evaluate(() => {
    const txt = document.body.innerText;
    const brokenImgs = Array.from(document.querySelectorAll("img")).filter(
      (img) => img.getBoundingClientRect().width > 0 && img.complete && img.naturalWidth === 0
    ).length;
    return {
      hasFullScreenBtn: txt.includes("Open Deckify (Full Screen)"),
      hasVolume: txt.includes("Volume"),
      hasTravelMode: txt.includes("Offline / Travel Mode"),
      hasOverlayToggle: txt.includes("In-Game Overlay"),
      brokenImgs,
    };
  });
  const ok =
    qamCheck.hasFullScreenBtn &&
    qamCheck.hasVolume &&
    qamCheck.hasTravelMode &&
    qamCheck.hasOverlayToggle &&
    qamCheck.brokenImgs === 0;
  return { ok, ...qamCheck };
}
