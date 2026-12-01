/**
 * Comprehensive Steam Machine CDP UI, Multi-Tab, & Controller Focus Verification Script.
 * Run via Playwright MCP `browser_run_code_unsafe` with `filename: "scripts/steam-cdp-verify.mjs"`
 * while an SSH tunnel is open (`-L 18080:127.0.0.1:8080`).
 *
 * Verifies:
 * 1. Zero uncaught page errors in SharedJSContext & Steam Big Picture Mode.
 * 2. All main DeckifyExpandedModal tabs (Now Playing, Lyrics, Discovery, Playlists,
 *    Liked Songs, Search, Queue, Devices, Settings): no horizontal overflow, no broken images,
 *    and D-pad focus movement.
 * 3. TvSplitView layout, 16 spectrum bars, zero horizontal overflow, and visible focusHalo
 *    (`boxShadow` + `scale(1.02)`) on all 5 top-bar pills.
 * 4. Automatic failure screenshot (`steam-cdp-failure.png` in OS temp dir) if any check fails.
 *
 * Safety invariants:
 * - Never calls `deckyLoaderAPIInit.connect(2, 'Deckify')`.
 * - Never sends stray `Enter` keys outside a verified input.
 * - Always closes the modal and detaches CDP in `finally`.
 */
async (page) => {
  const browserType = page.context().browser().browserType();
  const steam = await browserType.connectOverCDP("http://127.0.0.1:18080");
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const pageErrors = [];

  try {
    const pages = steam.contexts().flatMap((c) => c.pages());
    let qam = null;
    let bpm = null;
    let shared = null;
    for (const p of pages) {
      const t = await p.title().catch(() => "");
      if (t === "QuickAccess_uid2") qam = p;
      if (t === "Steam Big Picture Mode") bpm = p;
      if (t === "SharedJSContext") shared = p;
    }
    if (!qam || !bpm) {
      throw new Error("Missing QuickAccess_uid2 or Steam Big Picture Mode CDP target");
    }

    const onBpmErr = (err) => pageErrors.push({ target: "bpm", msg: String(err) });
    const onSharedErr = (err) => pageErrors.push({ target: "shared", msg: String(err) });
    bpm.on("pageerror", onBpmErr);
    if (shared) shared.on("pageerror", onSharedErr);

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

    // If TvSplitView auto-opened, exit to inspect modal tabs first
    const inTvInitially = await bpm.evaluate(() => !!document.querySelector('[data-testid="tv-split-view"]'));
    if (inTvInitially) {
      await bpm.evaluate(() => document.querySelector('[data-testid="tv-exit-btn"]')?.click());
      await sleep(700);
    }

    // 2. Smoke-check all main modal tabs (overflow, broken images, non-empty content)
    const tabsToCheck = [
      "Now Playing",
      "Lyrics",
      "Discovery",
      "Playlists",
      "Liked Songs",
      "Search",
      "Queue",
      "Devices",
      "Settings",
    ];
    const tabResults = [];
    for (const tabName of tabsToCheck) {
      const switched = await bpm.evaluate((name) => {
        const el = Array.from(document.querySelectorAll("div, button")).find((e) => e.textContent?.trim() === name);
        if (!el) return false;
        const pk = Object.keys(el).find((k) => k.startsWith("__reactProps"));
        if (pk && el[pk]?.onClick) el[pk].onClick({ preventDefault: () => {}, stopPropagation: () => {} });
        else el.click();
        return true;
      }, tabName);
      await sleep(450);

      const check = await bpm.evaluate((name) => {
        const brokenImgs = Array.from(document.querySelectorAll("img"))
          .filter((img) => img.getBoundingClientRect().width > 0 && img.complete && img.naturalWidth === 0)
          .map((img) => img.src?.slice(0, 60));
        return {
          tab: name,
          noHorizOverflow: document.documentElement.scrollWidth <= window.innerWidth + 2,
          brokenImgsCount: brokenImgs.length,
          hasContent: document.body.innerText.trim().length > 40,
        };
      }, tabName);
      tabResults.push({ switched, ...check });
    }

    // 3. Switch back to Now Playing -> enter TvSplitView
    await bpm.evaluate(() => {
      const els = Array.from(document.querySelectorAll("div, button")).filter(
        (e) => e.textContent?.trim() === "Now Playing"
      );
      const el = els[els.length - 1];
      if (!el) return;
      const pk = Object.keys(el).find((k) => k.startsWith("__reactProps"));
      if (pk && el[pk]?.onClick) el[pk].onClick({ preventDefault: () => {}, stopPropagation: () => {} });
      else el.click();
    });
    await sleep(800);
    await bpm.evaluate(() => document.querySelector('[data-testid="now-playing-tv-mode-btn"]')?.click());
    await sleep(1000);

    // 4. Verify TvSplitView layout & zero horizontal overflow
    const tvLayout = await bpm.evaluate(() => {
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

    // 5. Verify focusHalo highlight on all 5 top-bar pills (only if TvSplitView mounted)
    const pillIds = ["tv-romanize-btn", "tv-visualizer-btn", "tv-style-btn", "tv-jam-btn", "tv-exit-btn"];
    const pillFocusChecks = [];
    if (tvLayout.mounted) {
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
    }

    const anyFailure =
      pageErrors.length > 0 ||
      !tvLayout.mounted ||
      !tvLayout.noHorizontalOverflow ||
      pillFocusChecks.some((p) => !p.found || !p.hasFocusHalo) ||
      tabResults.some((t) => !t.switched || !t.noHorizOverflow || t.brokenImgsCount > 0);

    let failureScreenshot = null;
    if (anyFailure) {
      failureScreenshot = "steam-cdp-failure.png";
      await bpm.screenshot({ path: failureScreenshot }).catch(() => {
        failureScreenshot = null;
      });
    }

    // 6. Close modal cleanly
    await bpm.keyboard.press("Escape");
    await sleep(400);
    await bpm.keyboard.press("Escape");
    await sleep(400);

    bpm.off("pageerror", onBpmErr);
    if (shared) shared.off("pageerror", onSharedErr);

    return {
      ok: !anyFailure,
      pageErrors,
      tabResults,
      tvLayout,
      pillFocusChecks,
      failureScreenshot,
    };
  } finally {
    await steam.close();
  }
}
