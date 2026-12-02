import { sleep } from "./_bootstrap.mjs";

export const name = "07-options-and-queue";

export async function run(ctx) {
  await ctx.openModalTab("Search", 500);
  await ctx.fillSearchInput("Daft Punk", 1800);

  // Open Options (Y) modal on first track result (SearchTab renders Options (Y) inside span/div/button)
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

  await ctx.clickSidebarTab("Queue", 500);
  const { anyPresent: queueOk } = await ctx.checkBodyText("bpm", [
    "Queue",
    "Up Next",
    "Queue is empty",
  ]);

  return {
    ok: openedOptions && modalVisible && closedCleanly && queueOk,
    openedOptions,
    modalVisible,
    closedCleanly,
    queueOk,
  };
}
