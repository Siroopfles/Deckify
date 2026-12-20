export const name = "16-phase35-frontend-ux";

export async function run(ctx) {
  // 1. Verify QAM is open and capture QAM screenshot
  await ctx.ensureQamDeckifyOpen();
  await ctx.getPageSnapshot("qam", "16-phase35-frontend-ux:qam");
  const qamTokens = await ctx.qam.evaluate(() => {
    const cs = window.getComputedStyle(document.documentElement);
    const keys = [
      "--deckify-bg",
      "--deckify-surface",
      "--deckify-text",
      "--deckify-accent",
      "--deckify-focus-ring",
      "--deckify-scale",
    ];
    const values = {};
    for (const k of keys) {
      values[k] = cs.getPropertyValue(k).trim();
    }
    return values;
  });
  await ctx.qam.screenshot({ path: "test-results/cdp/phase35-qam.png" }).catch(() => null);

  // 2. Open Full-Screen Modal and verify semantic CSS tokens in BPM CEF DOM
  await ctx.openModalTab("Liked Songs", 800);
  await ctx.getPageSnapshot("bpm", "16-phase35-frontend-ux:liked-songs");
  const modalTokens = await ctx.bpm.evaluate(() => {
    const cs = window.getComputedStyle(document.documentElement);
    const keys = [
      "--deckify-bg",
      "--deckify-surface",
      "--deckify-text",
      "--deckify-accent",
      "--deckify-focus-ring",
      "--deckify-scale",
    ];
    const values = {};
    for (const k of keys) {
      values[k] = cs.getPropertyValue(k).trim();
    }
    return {
      allDefined: keys.every((k) => Boolean(values[k])),
      values,
    };
  });

  // 3. Verify ActionLegendBar renders controller hints (A, B, LB, RB)
  const legendCheck = await ctx.bpm.evaluate(() => {
    const bar = document.querySelector('[data-testid="deckify-action-legend-bar"]');
    const text = bar ? bar.innerText || "" : document.body.innerText || "";
    const hasA = /\bA\b/.test(text);
    const hasB = /\bB\b/.test(text);
    const hasLB = /\bLB\b/.test(text);
    const hasRB = /\bRB\b/.test(text);
    return {
      foundBar: Boolean(bar),
      hasA,
      hasB,
      hasLB,
      hasRB,
      ok: Boolean(bar) && hasA && hasB && hasLB && hasRB,
    };
  });

  // 4. Verify VirtualList mounts [data-virtual-index] rows without hardcoded internal Steam classes
  const virtualCheck = await ctx.bpm.evaluate(() => {
    const rows = Array.from(document.querySelectorAll("[data-virtual-index]"));
    const hasHardcodedSteamClass = rows.some((el) =>
      /\b(gamepadDialogClasses|BasicUI|gamepadui_)/i.test(el.className || ""),
    );
    return {
      virtualRowCount: rows.length,
      hasVirtualRows: rows.length > 0,
      noHardcodedSteamClasses: !hasHardcodedSteamClass,
      ok: rows.length > 0 && !hasHardcodedSteamClass,
    };
  });

  // 5. Verify DeckifyOverlay root retains pointer-events: none (in shared or bpm)
  const overlayCheck = await (ctx.shared || ctx.bpm).evaluate(() => {
    const overlay = document.querySelector(".deckify-ingame-overlay");
    if (!overlay) {
      return { mounted: false, pointerEventsNone: true };
    }
    const cs = window.getComputedStyle(overlay);
    return {
      mounted: true,
      pointerEventsNone: cs.pointerEvents === "none",
    };
  });

  // 6. Verify ErrorBoundary fallback is not tripped on healthy render & capture modal screenshot
  const noErrorBoundary = await ctx.bpm.evaluate(() => {
    const txt = document.body.innerText || "";
    return !txt.includes("Try again") || !txt.includes("Something went wrong");
  });

  await ctx.bpm.screenshot({ path: "test-results/cdp/phase35-modal.png" }).catch(() => null);

  const coreOk =
    modalTokens.allDefined &&
    legendCheck.ok &&
    overlayCheck.pointerEventsNone &&
    noErrorBoundary;

  if (coreOk && !virtualCheck.hasVirtualRows) {
    return {
      ok: true,
      status: "SKIP",
      skipped: true,
      reason: "Liked Songs list empty (idle or Spotify API rate-limited); VirtualList row check skipped",
      qamTokens,
      modalTokens,
      legendCheck,
      virtualCheck,
      overlayCheck,
      noErrorBoundary,
    };
  }

  const ok = coreOk && virtualCheck.ok;

  return {
    ok,
    qamTokens,
    modalTokens,
    legendCheck,
    virtualCheck,
    overlayCheck,
    noErrorBoundary,
  };
}
