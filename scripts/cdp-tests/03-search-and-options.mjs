import { sleep } from "./_bootstrap.mjs";

export const name = "03-search-and-options";

export async function run(ctx) {
  await ctx.ensureModalOpen();
  await ctx.clickSidebarTab("Search");

  const hasInput = await ctx.bpm.evaluate(() => {
    const inputs = Array.from(document.querySelectorAll("input")).filter((i) => {
      const r = i.getBoundingClientRect();
      return r.width > 100 && r.height > 15;
    });
    if (inputs.length === 0) return false;
    const inp = inputs[inputs.length - 1];
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set;
    if (inp.value === "Daft Punk") {
      setter.call(inp, "");
      inp.dispatchEvent(new Event("input", { bubbles: true }));
    }
    setter.call(inp, "Daft Punk");
    inp.dispatchEvent(new Event("input", { bubbles: true }));
    return true;
  });
  await sleep(1800);

  const resultCount = await ctx.bpm.evaluate(
    () =>
      Array.from(document.querySelectorAll('div[tabindex="0"]')).filter(
        (el) => el.innerText && el.innerText.length < 160 && el.innerText.toLowerCase().includes("daft punk")
      ).length
  );

  return { ok: hasInput && resultCount > 0, hasInput, resultCount };
}
