import { sleep } from "./_bootstrap.mjs";

export const name = "07-options-and-queue";

export async function run(ctx) {
  await ctx.ensureModalOpen();
  await ctx.clickSidebarTab("Search");
  await sleep(500);

  await ctx.bpm.evaluate(() => {
    const inputs = Array.from(document.querySelectorAll("input")).filter((i) => {
      const r = i.getBoundingClientRect();
      return r.width > 100 && r.height > 15;
    });
    if (inputs.length === 0) return;
    const inp = inputs[inputs.length - 1];
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set;
    if (inp.value === "Daft Punk") {
      setter.call(inp, "");
      inp.dispatchEvent(new Event("input", { bubbles: true }));
    }
    setter.call(inp, "Daft Punk");
    inp.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await sleep(1800);

  // Open Options (Y) modal on first track result (SearchTab renders Options (Y) inside span/div/button)
  const openedOptions = await ctx.bpm.evaluate(() => {
    const el = Array.from(document.querySelectorAll("button, div, span")).find(
      (b) => b.children.length === 0 && b.textContent?.trim() === "Options (Y)"
    );
    if (!el) return false;
    const clickable = el.closest("button, [tabindex]") || el;
    const pk = Object.keys(clickable).find((k) => k.startsWith("__reactProps"));
    if (pk && clickable[pk]?.onClick) clickable[pk].onClick({ preventDefault: () => {}, stopPropagation: () => {} });
    else clickable.click();
    return true;
  });

  let modalVisible = false;
  let closedCleanly = true;
  if (openedOptions) {
    await sleep(600);
    modalVisible = await ctx.bpm.evaluate(
      () =>
        document.body.innerText.includes("Add to Queue") ||
        document.body.innerText.includes("Add to Playlist") ||
        document.body.innerText.includes("Go to Artist")
    );
    await ctx.bpm.keyboard.press("Escape");
    await sleep(400);
    closedCleanly = await ctx.bpm.evaluate(() => document.body.innerText.includes("Back to Steam (B)"));
  }

  await ctx.clickSidebarTab("Queue");
  await sleep(500);
  const queueOk = await ctx.bpm.evaluate(() => {
    const t = document.body.innerText;
    return t.includes("Queue") || t.includes("Up Next") || t.includes("Queue is empty");
  });

  return {
    ok: openedOptions && modalVisible && closedCleanly && queueOk,
    openedOptions,
    modalVisible,
    closedCleanly,
    queueOk,
  };
}
