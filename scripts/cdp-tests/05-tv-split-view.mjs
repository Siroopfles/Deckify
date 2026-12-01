import { sleep } from "./_bootstrap.mjs";

export const name = "05-tv-split-view";

export async function run(ctx) {
  await ctx.ensureModalOpen();
  await ctx.clickSidebarTab("Now Playing");
  await sleep(300);
  await ctx.bpm.evaluate(() => document.querySelector('[data-testid="now-playing-tv-mode-btn"]')?.click());
  await sleep(1000);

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
  const pillFocusChecks = [];
  if (tvLayout.mounted) {
    for (const id of pillIds) {
      await ctx.bpm.locator(`[data-testid="${id}"]`).focus({ timeout: 3000 });
      await sleep(120);
      const check = await ctx.bpm.evaluate((pillId) => {
        const el = document.querySelector(`[data-testid="${pillId}"]`);
        if (!el) return { id: pillId, found: false };
        const cs = window.getComputedStyle(el);
        return {
          id: pillId,
          found: true,
          hasFocusHalo: cs.boxShadow.includes("2px") && cs.transform.includes("1.02"),
        };
      }, id);
      pillFocusChecks.push(check);
    }
  }

  let jamModalCheck = { tested: false };
  if (tvLayout.mounted) {
    await ctx.bpm.evaluate(() => document.querySelector('[data-testid="tv-jam-btn"]')?.click());
    await sleep(500);
    const jamOpened = await ctx.bpm.evaluate(
      () => document.body.innerText.includes("Spotify Jam") || document.body.innerText.includes("QR")
    );
    await ctx.bpm.keyboard.press("Escape");
    await sleep(400);
    const stayedInTv = await ctx.bpm.evaluate(() => !!document.querySelector('[data-testid="tv-split-view"]'));
    jamModalCheck = { tested: true, jamOpened, stayedInTv };
  }

  let spectrumLiveCheck = { tested: false };
  if (tvLayout.mounted) {
    const togglePlay = () =>
      ctx.bpm.evaluate(() => {
        const root = document.querySelector('[data-testid="tv-split-view"]');
        if (!root) return false;
        const playEl = Array.from(root.querySelectorAll("div[tabindex], button")).find((el) => {
          const r = el.getBoundingClientRect();
          return r.width >= 52 && r.width <= 62;
        });
        if (!playEl) return false;
        const pk = Object.keys(playEl).find((k) => k.startsWith("__reactProps"));
        if (pk && playEl[pk]?.onClick) playEl[pk].onClick({ preventDefault: () => {}, stopPropagation: () => {} });
        else playEl.click();
        return true;
      });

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
    }
    const playingNonIdle = await getNonIdle();

    await togglePlay();
    await sleep(600);
    const pausedNonIdle = await getNonIdle();
    spectrumLiveCheck = { tested: true, alreadyPlaying, playingNonIdle, pausedNonIdle };
  }

  const ok =
    tvLayout.mounted &&
    tvLayout.noHorizontalOverflow &&
    tvLayout.barsCount === 16 &&
    pillFocusChecks.every((p) => p.found && p.hasFocusHalo) &&
    jamModalCheck.jamOpened &&
    jamModalCheck.stayedInTv &&
    spectrumLiveCheck.playingNonIdle > 0 &&
    spectrumLiveCheck.pausedNonIdle === 0;

  return { ok, tvLayout, pillFocusChecks, jamModalCheck, spectrumLiveCheck };
}
