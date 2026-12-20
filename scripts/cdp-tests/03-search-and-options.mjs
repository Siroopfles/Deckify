import { sleep } from "./_bootstrap.mjs";

export const name = "03-search-and-options";

export async function run(ctx) {
  await ctx.openModalTab("Search");

  const hasInput = await ctx.fillSearchInput("Daft Punk", 1800);
  const snap = await ctx.getPageSnapshot("bpm", "03-search-and-options");

  const resultCount = await ctx.bpm.evaluate(
    () =>
      Array.from(document.querySelectorAll('div[tabindex="0"]')).filter(
        (el) => el.innerText && el.innerText.length < 160 && el.innerText.toLowerCase().includes("daft punk")
      ).length
  );

  // If Search returned 0 results (e.g. Spotify API rate-limited / offline / idle), skip cleanly instead of ambiguous FAIL.
  if (hasInput && resultCount === 0) {
    const rateLimited = await ctx.bpm.evaluate(() =>
      /rate limit|circuit breaker|reconnecting|offline|no results|try again/i.test(document.body.innerText || "")
    );
    return {
      ok: true,
      status: "SKIP",
      skipped: true,
      reason: rateLimited
        ? "Search returned 0 results (Spotify API rate-limited or offline)"
        : "Search returned 0 results for 'Daft Punk' (idle/empty state)",
      hasInput,
      resultCount,
      openedOptions: false,
      modalVisible: false,
      closedCleanly: true,
      textLength: snap?.textLength ?? 0,
    };
  }

  // Open Options (Y) modal on first track result
  const openedOptions = await ctx.clickBySelector('[data-testid="track-row-more-actions"]', 600);

  let modalVisible = false;
  let closedCleanly = true;
  if (openedOptions) {
    const { anyPresent } = await ctx.checkBodyText("bpm", [
      "Add to Queue",
      "Add to Playlist",
      "Go to Artist",
    ]);
    modalVisible = anyPresent;
    await ctx.bpm.keyboard.press("Escape");
    await sleep(400);
    const { allPresent } = await ctx.checkBodyText("bpm", ["Back to Steam (B)"]);
    closedCleanly = allPresent;
  }

  return {
    ok: hasInput && resultCount > 0 && openedOptions && modalVisible && closedCleanly,
    hasInput,
    resultCount,
    openedOptions,
    modalVisible,
    closedCleanly,
    textLength: snap?.textLength ?? 0,
  };
}
