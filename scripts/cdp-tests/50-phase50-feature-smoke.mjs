export const name = "50-phase50-feature-smoke";

/**
 * Phase 50 modular SteamOS GamepadUI feature smoke (D-12, P46-FU-03).
 *
 * Strictly read-only DOM/focus/layout assertions (no Spotify Web API polling loops,
 * no connect-hijack of deckyLoaderAPIInit in SharedJSContext).
 *
 * Verifies:
 *   1. QAM Deckify root renders non-empty controls with zero broken images and
 *      zero leaked raw i18n keys.
 *   2. Zero `flow-children="row"` regressions; horizontal button groups use
 *      `flow-children="horizontal"`.
 *   3. D-pad / focus navigation moves `document.activeElement` across focusable
 *      elements without a focus trap.
 *   4. In-game HUD overlay container keeps `pointerEvents: "none"` when mounted.
 *   5. Settings tab opens and renders without console/page/RPC validation errors.
 */
export async function run(ctx) {
  const offsets = ctx.getSuiteLogOffsets();
  const checks = [];

  try {
    await ctx.ensureQamDeckifyOpen();

    // 1. QAM render & basic integrity
    const qamSnap = await ctx.getPageSnapshot("qam", "phase50:qam");
    const brokenImgs = await ctx.countBrokenImages("qam");
    const qamControls = await ctx.checkBodyText("qam", {
      hasFullScreenBtn: "Open Deckify (Full Screen)",
      hasTravelMode: "Offline / Travel Mode",
      hasOverlayToggle: "In-Game Overlay",
    });

    checks.push(
      ctx.checkAssertion(
        "phase50.qam.rendered",
        Boolean(
          qamControls.matches.hasFullScreenBtn &&
            qamControls.matches.hasTravelMode &&
            qamControls.matches.hasOverlayToggle
        ),
        `fullScreen=${Boolean(qamControls.matches.hasFullScreenBtn)} travel=${Boolean(qamControls.matches.hasTravelMode)} overlay=${Boolean(qamControls.matches.hasOverlayToggle)}`
      ),
      ctx.checkAssertion(
        "phase50.qam.brokenImgs",
        brokenImgs === 0,
        brokenImgs === 0 ? "0 broken images" : `${brokenImgs} broken image(s)`
      ),
      ctx.checkAssertion(
        "phase50.qam.rawI18nKeys",
        (qamSnap.rawI18nKeys || []).length === 0,
        qamSnap.rawI18nKeys?.length ? `Leaked keys: ${qamSnap.rawI18nKeys.join(", ")}` : "0 leaked keys"
      )
    );

    // 2. Spatial navigation & flow-children contract
    const layoutCheck = await ctx.qam.evaluate(() => {
      const flowRows = document.querySelectorAll('[flow-children="row"]').length;
      const flowHorizontal = document.querySelectorAll('[flow-children="horizontal"]').length;
      const focusables = Array.from(
        document.querySelectorAll('button, [tabindex="0"], [role="button"], a[href]')
      ).filter((el) => {
        if (!(el instanceof HTMLElement)) return false;
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0 && !el.hasAttribute("disabled");
      });
      return { flowRows, flowHorizontal, focusableCount: focusables.length };
    });

    checks.push(
      ctx.checkAssertion(
        "phase50.qam.noFlowRow",
        layoutCheck.flowRows === 0,
        `flowRow=${layoutCheck.flowRows} flowHorizontal=${layoutCheck.flowHorizontal} focusables=${layoutCheck.focusableCount}`
      )
    );

    // 3. Focus movement check (no focus trap)
    const focusCheck = await ctx.qam.evaluate(() => {
      const focusables = Array.from(
        document.querySelectorAll('button, [tabindex="0"], [role="button"]')
      ).filter((el) => {
        if (!(el instanceof HTMLElement)) return false;
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0 && !el.hasAttribute("disabled");
      });
      if (focusables.length < 2) {
        return { ok: focusables.length === 1, moved: false, count: focusables.length };
      }
      const first = focusables[0];
      const second = focusables[1];
      first.focus();
      const afterFirst = document.activeElement;
      second.focus();
      const afterSecond = document.activeElement;
      return {
        ok: afterFirst !== afterSecond || afterSecond === second,
        moved: afterFirst !== afterSecond,
        count: focusables.length,
      };
    });

    checks.push(
      ctx.checkAssertion(
        "phase50.qam.focusMoves",
        focusCheck.ok,
        `moved=${focusCheck.moved} focusables=${focusCheck.count}`
      )
    );

    // 4. HUD overlay pointerEvents: "none" contract on BPM page
    const overlayCheck = await ctx.bpm.evaluate(() => {
      const el =
        document.querySelector('[data-deckify-overlay="true"]') ||
        document.querySelector('.deckify-ingame-overlay') ||
        document.querySelector('[data-testid="deckify-overlay-root"]');
      if (!el) return { mounted: false, pointerEvents: null, ok: true };
      const pe = getComputedStyle(el).pointerEvents;
      return { mounted: true, pointerEvents: pe, ok: pe === "none" };
    });

    checks.push(
      ctx.checkAssertion(
        "phase50.overlay.pointerEventsNone",
        overlayCheck.ok,
        overlayCheck.mounted
          ? `pointerEvents=${overlayCheck.pointerEvents}`
          : "overlay not mounted (ok)"
      )
    );

    // 5. Settings tab smoke inside full-screen modal
    await ctx.openModalTab("Settings", 400);
    const settingsSnap = await ctx.getPageSnapshot("bpm", "phase50:settings");
    const settingsFlowRows = settingsSnap.flowRowCount ?? 0;

    checks.push(
      ctx.checkAssertion(
        "phase50.settings.noFlowRow",
        settingsFlowRows === 0,
        `settingsFlowRow=${settingsFlowRows} textLen=${settingsSnap.textLength ?? 0}`
      ),
      ctx.checkAssertion(
        "phase50.settings.rendered",
        (settingsSnap.textLength ?? 0) > 0,
        `textLen=${settingsSnap.textLength ?? 0} buttons=${settingsSnap.buttonCount ?? 0}`
      )
    );
  } catch (err) {
    return {
      ok: false,
      status: "FAIL",
      error: err instanceof Error ? err.message : String(err),
      passed: checks.filter((c) => c.status === "PASS").length,
      total: checks.length,
      checks,
    };
  }

  const slice = ctx.getSuiteLogSlice(offsets);
  const rpcWarnings = slice.rpcWarnings.length;
  const consoleErrors = slice.consoleErrors.length;
  const pageErrors = slice.pageErrors.length;

  checks.push(
    ctx.checkAssertion("phase50.rpcWarnings", rpcWarnings === 0, `count=${rpcWarnings}`),
    ctx.checkAssertion("phase50.consoleErrors", consoleErrors === 0, `count=${consoleErrors}`),
    ctx.checkAssertion("phase50.pageErrors", pageErrors === 0, `count=${pageErrors}`)
  );

  const ok = checks.every((c) => c.ok || c.status === "SKIP");
  return {
    ok,
    status: ok ? "PASS" : "FAIL",
    passed: checks.filter((c) => c.status === "PASS").length,
    total: checks.length,
    checks,
    rpcWarningCount: rpcWarnings,
    consoleErrorCount: consoleErrors,
    pageErrorCount: pageErrors,
  };
}
