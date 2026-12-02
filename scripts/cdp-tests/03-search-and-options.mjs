import { sleep } from "./_bootstrap.mjs";

export const name = "03-search-and-options";

export async function run(ctx) {
  await ctx.openModalTab("Search");

  const hasInput = await ctx.fillSearchInput("Daft Punk", 1800);

  const resultCount = await ctx.bpm.evaluate(
    () =>
      Array.from(document.querySelectorAll('div[tabindex="0"]')).filter(
        (el) => el.innerText && el.innerText.length < 160 && el.innerText.toLowerCase().includes("daft punk")
      ).length
  );

  // Open Options (Y) modal on first track result
  const openedOptions = await ctx.clickButtonByText("Options (Y)", {
    leafSelector: "button, div, span",
    waitMs: 600,
  });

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
  };
}
