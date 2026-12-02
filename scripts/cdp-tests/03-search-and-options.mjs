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

  return { ok: hasInput && resultCount > 0, hasInput, resultCount };
}
