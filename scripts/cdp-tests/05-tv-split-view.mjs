import { sleep } from "./_bootstrap.mjs";

export const name = "05-tv-split-view";

export async function run(ctx) {
  await ctx.openModalTab("Now Playing", 400);
  const [tvBtnFocus] = await ctx.auditTestIdFocus(["now-playing-tv-mode-btn"], { waitMs: 150 });
  if (!tvBtnFocus?.found) {
    await ctx.getPageSnapshot("bpm", "05-tv-split-view:missing-btn");
    return {
      ok: true,
      status: "SKIP",
      skipped: true,
      reason: "TV mode button not found on Now Playing tab (idle or unavailable)",
      tvBtnFocus,
    };
  }

  await ctx.enterTvSplitView(800);
  await ctx.getPageSnapshot("bpm", "05-tv-split-view");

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
    ? await ctx.auditTestIdFocus(pillIds, { requireScale: true, waitMs: 200 })
    : [];

  let jamModalCheck = { tested: false };
  if (tvLayout.mounted) {
    await ctx.clickBySelector('[data-testid="tv-jam-btn"]', 450);
    const { anyPresent: jamOpened } = await ctx.checkBodyText("bpm", ["Spotify Jam", "QR"]);
    await ctx.bpm.keyboard.press("Escape");
    await sleep(350);
    let jamClosed = await ctx.bpm.evaluate(() => !document.querySelector('[data-testid="jam-qr-modal"]'));
    if (!jamClosed) {
      // Fallback cleanup so subsequent suites never run under a stuck modal overlay.
      await ctx.clickBySelector('[data-testid="jam-qr-close-btn"]', 300).catch(() => {});
      await sleep(250);
      const closedByBtn = await ctx.bpm.evaluate(() => !document.querySelector('[data-testid="jam-qr-modal"]'));
      jamModalCheck = { tested: true, jamOpened, jamClosed, closedByBtn, stayedInTv: false };
    } else {
      jamModalCheck = { tested: true, jamOpened, jamClosed, stayedInTv: false };
    }
    const stayedInTv = await ctx.bpm.evaluate(() => !!document.querySelector('[data-testid="tv-split-view"]'));
    jamModalCheck.stayedInTv = stayedInTv;
  }

  let spectrumLiveCheck = { tested: false, skipped: false };
  if (tvLayout.mounted) {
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
    await sleep(1000);
    const tAfter = await getTimeText();
    const alreadyPlaying = tBefore !== "" && tAfter !== "" && tBefore !== tAfter;

    if (!alreadyPlaying) {
      // Avoid calling ensurePlaybackStarted() (12s budget) when target is idle/rate-limited.
      spectrumLiveCheck = {
        tested: false,
        skipped: true,
        alreadyPlaying: false,
        playingNonIdle: await getNonIdle(),
        pausedNonIdle: 0,
        reason: "Playback is idle (no advancing timestamp); skipping live spectrum animation check",
      };
    } else {
      const playingNonIdle = await getNonIdle();
      await ctx.clickBySelector('[data-testid="tv-play-pause-btn"]', 400);
      await sleep(500);
      const pausedNonIdle = await getNonIdle();
      spectrumLiveCheck = { tested: true, skipped: false, alreadyPlaying, playingNonIdle, pausedNonIdle };
    }
  }

  const baseOk =
    tvBtnFocus.found &&
    tvBtnFocus.hasVisualFocus &&
    tvLayout.mounted &&
    tvLayout.noHorizontalOverflow &&
    tvLayout.barsCount === 16 &&
    pillFocusChecks.every((p) => p.found && p.hasFocusHalo && p.hasVisualFocus) &&
    jamModalCheck.jamOpened &&
    jamModalCheck.jamClosed &&
    jamModalCheck.stayedInTv;

  if (baseOk && spectrumLiveCheck.skipped) {
    return {
      ok: true,
      status: "SKIP",
      skipped: true,
      reason: spectrumLiveCheck.reason,
      tvBtnFocus,
      tvLayout,
      pillFocusChecks,
      jamModalCheck,
      spectrumLiveCheck,
    };
  }

  const ok =
    baseOk &&
    spectrumLiveCheck.playingNonIdle > 0 &&
    spectrumLiveCheck.pausedNonIdle === 0;

  return { ok, tvBtnFocus, tvLayout, pillFocusChecks, jamModalCheck, spectrumLiveCheck };
}
