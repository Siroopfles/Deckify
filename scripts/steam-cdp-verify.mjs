/**
 * Reusable Steam Machine CDP UI & Controller Focus Verification Script.
 * Run via Playwright MCP `browser_run_code_unsafe` with `filename: "scripts/steam-cdp-verify.mjs"`
 * while an SSH tunnel is open (`-L 18080:127.0.0.1:8080`).
 *
 * Safety invariants:
 * - Never calls `deckyLoaderAPIInit.connect(2, 'Deckify')` (avoids hijacking plugin event listeners).
 * - Never sends stray `Enter` keys outside a verified input.
 * - Always closes the modal and detaches CDP in `finally`.
 */
async (page) => {
  const browserType = page.context().browser().browserType();
  const steam = await browserType.connectOverCDP("http://127.0.0.1:18080");
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  try {
    const pages = steam.contexts().flatMap((c) => c.pages());
    let qam = null;
    let bpm = null;
    for (const p of pages) {
      const t = await p.title().catch(() => "");
      if (t === "QuickAccess_uid2") qam = p;
      if (t === "Steam Big Picture Mode") bpm = p;
    }
    if (!qam || !bpm) {
      throw new Error("Missing QuickAccess_uid2 or Steam Big Picture Mode CDP target");
    }

    // 1. Open Deckify Expanded Modal if not already open
    const modalAlreadyOpen = await bpm.evaluate(
      () =>
        document.body.innerText.includes("Back to Steam (B)") ||
        !!document.querySelector('[data-testid="tv-split-view"]')
    );

    if (!modalAlreadyOpen) {
      const qamOpen = await qam.evaluate(() =>
        document.body.innerText.includes("Open Deckify (Full Screen)")
      );
      if (!qamOpen) {
        const qamHasText = await qam.evaluate(
          () => document.body.getBoundingClientRect().width > 0 && document.body.innerText.trim().length > 0
        );
        if (!qamHasText) {
          await bpm.keyboard.press("Control+2");
          await sleep(800);
        }
        const inDeckify = await qam.evaluate(
          () =>
            document.body.innerText.includes("Controls & Settings") ||
            document.body.innerText.includes("Open Deckify (Full Screen)")
        );
        if (!inDeckify) {
          await qam.evaluate(() => {
            const tabs = Array.from(document.querySelectorAll('[class*="Tab_"], [role="tab"], button')).filter((el) => {
              const r = el.getBoundingClientRect();
              return r.width > 20 && r.width < 80 && r.height > 20 && r.height < 80 && r.left < 80;
            });
            if (tabs.length > 0) tabs[tabs.length - 1].click();
          });
          await sleep(700);
          const hasDeckifyItem = await qam.evaluate(() => document.body.innerText.includes("Deckify"));
          if (hasDeckifyItem && !(await qam.evaluate(() => document.body.innerText.includes("Controls & Settings")))) {
            await qam.getByText("Deckify", { exact: true }).last().click({ timeout: 3000 });
            await sleep(800);
          }
        }
        await qam.evaluate(() => {
          const btn = Array.from(document.querySelectorAll("button")).find((b) =>
            b.innerText.includes("Controls & Settings")
          );
          if (!btn) return;
          const pk = Object.keys(btn).find((k) => k.startsWith("__reactProps"));
          if (pk && btn[pk]?.onClick) btn[pk].onClick({ preventDefault: () => {}, stopPropagation: () => {} });
        });
        await sleep(500);
      }

      await qam.evaluate(() => {
        const btn = Array.from(document.querySelectorAll("button")).find((b) =>
          b.innerText.includes("Open Deckify (Full Screen)")
        );
        if (!btn) return;
        const pk = Object.keys(btn).find((k) => k.startsWith("__reactProps"));
        if (pk && btn[pk]?.onClick) btn[pk].onClick({ preventDefault: () => {}, stopPropagation: () => {} });
      });
      await sleep(1200);
    }

    // 2. Ensure Now Playing -> TV Split-View is open
    const inTvInitially = await bpm.evaluate(() => !!document.querySelector('[data-testid="tv-split-view"]'));
    if (!inTvInitially) {
      await bpm.evaluate(() => {
        const el = Array.from(document.querySelectorAll("div, button")).find(
          (e) => e.textContent?.trim() === "Now Playing"
        );
        if (!el) return;
        const pk = Object.keys(el).find((k) => k.startsWith("__reactProps"));
        if (pk && el[pk]?.onClick) el[pk].onClick({ preventDefault: () => {}, stopPropagation: () => {} });
        else el.click();
      });
      await sleep(700);
      await bpm.evaluate(() => document.querySelector('[data-testid="now-playing-tv-mode-btn"]')?.click());
      await sleep(1000);
    }

    // 3. Verify TvSplitView layout & zero horizontal overflow
    const layout = await bpm.evaluate(() => {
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

    // 4. Verify focusHalo highlight on all 5 top-bar pills
    const pillIds = ["tv-romanize-btn", "tv-visualizer-btn", "tv-style-btn", "tv-jam-btn", "tv-exit-btn"];
    const pillFocusChecks = [];
    for (const id of pillIds) {
      await bpm.locator(`[data-testid="${id}"]`).focus({ timeout: 3000 });
      await sleep(150);
      const check = await bpm.evaluate((pillId) => {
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

    // 5. Close modal cleanly
    await bpm.keyboard.press("Escape");
    await sleep(400);
    await bpm.keyboard.press("Escape");
    await sleep(400);

    return { layout, pillFocusChecks };
  } finally {
    await steam.close();
  }
}
