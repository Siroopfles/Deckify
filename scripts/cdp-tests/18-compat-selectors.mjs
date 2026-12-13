export const name = "18-compat-selectors";

export async function run(ctx) {
  const consoleErrors = [];
  const onQamConsole = (msg) => {
    if (msg.type && msg.type() === "error") {
      consoleErrors.push(msg.text());
    }
  };
  const pageErrorsBefore = Array.isArray(ctx.pageErrors) ? ctx.pageErrors.length : 0;
  ctx.qam.on("console", onQamConsole);

  try {
    // 1. CDP target discovery resilience across Stable vs. Beta Steam Client window titles
    const pages = ctx.steam.contexts().flatMap((c) => c.pages());
    const titles = [];
    for (const p of pages) {
      const t = await p.title().catch(() => "");
      if (t) titles.push(t);
    }

    const qamTitle = await ctx.qam.title().catch(() => "");
    const bpmTitle = await ctx.bpm.title().catch(() => "");
    const sharedTitle = ctx.shared ? await ctx.shared.title().catch(() => "") : "";

    const hasQamTarget =
      /^QuickAccess(_uid\d+)?$/i.test(qamTitle) ||
      titles.some((t) => /^QuickAccess(_uid\d+)?$/i.test(t));
    const hasBpmTarget =
      /Steam Big Picture Mode/i.test(bpmTitle) ||
      titles.some((t) => /Steam Big Picture Mode/i.test(t));
    const hasSharedTarget =
      /SharedJSContext/i.test(sharedTitle) ||
      titles.some((t) => /SharedJSContext/i.test(t));

    // 2. Non-destructive DOM & React fiber fallback checks inside ctx.qam
    await ctx.ensureQamDeckifyOpen();

    const qamDomCheck = await ctx.qam.evaluate(() => {
      const root =
        document.querySelector('[data-testid="qam-deckify-root"]') ||
        document.querySelector('[data-testid^="qam-"]')?.closest("div") ||
        document.body;

      const hasDeckifyRoot = Boolean(
        document.querySelector('[data-testid="qam-deckify-root"]') ||
          document.querySelector('[data-testid^="qam-"]') ||
          (document.body.innerText || "").includes("Open Deckify (Full Screen)")
      );

      // React fiber / props fallback resilience on interactive QAM buttons
      const buttons = Array.from(root.querySelectorAll("button"));
      const reactResilientButtons = buttons.filter((btn) =>
        Object.keys(btn).some((k) => k.startsWith("__reactProps") || k.startsWith("__reactFiber"))
      ).length;

      // Guardrail: zero flow-children="row" attributes in rendered Deckify QAM nodes
      const flowChildrenRowCount = root.querySelectorAll('[flow-children="row"]').length;

      // CSP guardrail: zero external http:// or https:// <img> src attributes (only data:image/ Base64 URIs)
      const imgs = Array.from(root.querySelectorAll("img"));
      const externalImgSrcs = imgs
        .map((img) => img.getAttribute("src") || "")
        .filter((src) => /^https?:\/\//i.test(src));
      const base64ImgCount = imgs.filter((img) =>
        /^data:image\//i.test(img.getAttribute("src") || "")
      ).length;

      return {
        hasDeckifyRoot,
        buttonCount: buttons.length,
        reactResilientButtons,
        flowChildrenRowCount,
        imgCount: imgs.length,
        base64ImgCount,
        externalImgSrcCount: externalImgSrcs.length,
        ok:
          hasDeckifyRoot &&
          flowChildrenRowCount === 0 &&
          externalImgSrcs.length === 0,
      };
    });

    const pageErrorsAfter = Array.isArray(ctx.pageErrors) ? ctx.pageErrors.length : 0;
    const newPageErrors = pageErrorsAfter - pageErrorsBefore;
    const errorCheckOk = consoleErrors.length === 0 && newPageErrors === 0;

    const targetsOk = hasQamTarget && hasBpmTarget && hasSharedTarget;
    const ok = targetsOk && qamDomCheck.ok && errorCheckOk;

    return {
      ok,
      targets: {
        qamTitle,
        bpmTitle,
        sharedTitle,
        hasQamTarget,
        hasBpmTarget,
        hasSharedTarget,
        ok: targetsOk,
      },
      qamDomCheck,
      errorCheck: {
        consoleErrorCount: consoleErrors.length,
        consoleErrors: consoleErrors.slice(0, 5),
        newPageErrors,
        ok: errorCheckOk,
      },
    };
  } finally {
    if (typeof ctx.qam.off === "function") {
      ctx.qam.off("console", onQamConsole);
    } else if (typeof ctx.qam.removeListener === "function") {
      ctx.qam.removeListener("console", onQamConsole);
    }
  }
}
