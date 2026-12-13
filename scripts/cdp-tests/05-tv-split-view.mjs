import { sleep } from "./_bootstrap.mjs";

export const name = "05-tv-split-view";

export async function run(ctx) {
  await ctx.openModalTab("Now Playing", 400);
  const [tvBtnFocus] = await ctx.auditTestIdFocus(["now-playing-tv-mode-btn"], { waitMs: 150 });

  await ctx.enterTvSplitView(1000);

  const tvLayout = await ctx.bpm.evaluate(() => {
    const root = document.querySelector('[data-testid="tv-split-view"]');
    if (!root) return { mounted: false };
    const r = root.getBoundingClientRect();
    return {
      mounted: true,
      width: Math.round(r.width),
      height: Math.round(r.height),
      noHorizontalOverflow: root.scrollWidth <= root.clientWidth + 1,
      barsCount: root.querySelectorAll('[data-testid="spectrum-bar"]').length,
    };
  });

  const pillIds = ["tv-romanize-btn", "tv-visualizer-btn", "tv-style-btn", "tv-jam-btn", "tv-exit-btn"];
  const pillFocusChecks = tvLayout.mounted
    ? await ctx.auditTestIdFocus(pillIds, { requireScale: true, waitMs: 120 })
    : [];

  let jamModalCheck = { tested: false };
  if (tvLayout.mounted) {
    await ctx.clickBySelector('[data-testid="tv-jam-btn"]', 500);
    const { anyPresent: jamOpened } = await ctx.checkBodyText("bpm", ["Spotify Jam", "QR"]);
    await ctx.bpm.keyboard.press("Escape");
    await sleep(400);
    const stayedInTv = await ctx.bpm.evaluate(() => !!document.querySelector('[data-testid="tv-split-view"]'));
    jamModalCheck = { tested: true, jamOpened, stayedInTv };
  }

  let spectrumLiveCheck = { tested: false };
  if (tvLayout.mounted) {
    const togglePlay = () => ctx.clickBySelector('[data-testid="tv-play-pause-btn"]', 400);

    const getNonIdle = () =>
      ctx.bpm.evaluate(() => {
        const bars = Array.from(document.querySelectorAll('[data-testid="spectrum-bar"]')).map(
          (el) => el.style.transform
        );
        return bars.filter((b) => b !== "scaleY(0.04)").length;
      });

    const getTimeText = () =>
      ctx.bpm.evaluate(() => document.querySelector('[data-testid="tv-split-view"]')?.innerText.match(/\d+:\d+/)?.[0] || "");

    const tBefore = await getTimeText();
    await sleep(1200);
    const tAfter = await getTimeText();
    const alreadyPlaying = tBefore !== "" && tAfter !== "" && tBefore !== tAfter;

    if (!alreadyPlaying) {
      await togglePlay();
      await sleep(2500);
      const tRetry1 = await getTimeText();
      await sleep(1200);
      const tRetry2 = await getTimeText();
      if (!tRetry1 || tRetry1 === tRetry2) {
        await ctx.ensurePlaybackStarted();
        await ctx.enterTvSplitView(1000);
      }
    }
    const playingNonIdle = await getNonIdle();

    await togglePlay();
    await sleep(600);
    const pausedNonIdle = await getNonIdle();
    spectrumLiveCheck = { tested: true, alreadyPlaying, playingNonIdle, pausedNonIdle };
  }

  const ok =
    tvBtnFocus.found &&
    tvBtnFocus.hasVisualFocus &&
    tvLayout.mounted &&
    tvLayout.noHorizontalOverflow &&
    tvLayout.barsCount === 16 &&
    pillFocusChecks.every((p) => p.found && p.hasFocusHalo && p.hasVisualFocus) &&
    jamModalCheck.jamOpened &&
    jamModalCheck.stayedInTv &&
    spectrumLiveCheck.playingNonIdle > 0 &&
    spectrumLiveCheck.pausedNonIdle === 0;

  return { ok, tvBtnFocus, tvLayout, pillFocusChecks, jamModalCheck, spectrumLiveCheck };
}
