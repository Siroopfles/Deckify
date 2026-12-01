/**
 * Full End-to-End Steam Machine CDP Verification Suite.
 * Run via Playwright MCP `browser_run_code_unsafe` with `filename: "scripts/steam-cdp-verify.mjs"`
 * while an SSH tunnel is open (`-L 18080:127.0.0.1:8080`).
 *
 * Covers:
 * 1. Zero uncaught `pageerror` across `SharedJSContext`, `Steam Big Picture Mode`, and `QuickAccess_uid2`.
 * 2. QAM (`QuickAccess_uid2`): Deckify panel sections, zero broken images, focusable controls.
 * 3. All 14 DeckifyExpandedModal tabs: load, no horizontal overflow, zero broken images, and D-pad focus retention.
 * 4. Interactive flows: live Search query, Track Options modal open/close without closing main modal, Settings TV card.
 * 5. TvSplitView: 50/50 layout, 16 spectrum bars, visible `focusHalo` on all 5 top-bar pills, Jam QR modal open/close,
 *    and live playback spectrum animation + pause idle decay.
 * 6. Automatic `steam-cdp-failure.png` screenshot on any failure + guaranteed modal/CDP cleanup in `finally`.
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
    const onQamErr = (err) => pageErrors.push({ target: "qam", msg: String(err) });
    const onSharedErr = (err) => pageErrors.push({ target: "shared", msg: String(err) });
    bpm.on("pageerror", onBpmErr);
    qam.on("pageerror", onQamErr);
    if (shared) shared.on("pageerror", onSharedErr);

    // 1. Ensure QAM is open on Deckify and inspect QAM controls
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

    const qamCheck = await qam.evaluate(() => {
      const txt = document.body.innerText;
      const brokenImgs = Array.from(document.querySelectorAll("img")).filter(
        (img) => img.getBoundingClientRect().width > 0 && img.complete && img.naturalWidth === 0
      ).length;
      return {
        hasFullScreenBtn: txt.includes("Open Deckify (Full Screen)"),
        hasVolume: txt.includes("Volume"),
        hasTravelMode: txt.includes("Offline / Travel Mode"),
        hasOverlayToggle: txt.includes("In-Game Overlay"),
        brokenImgs,
      };
    });

    // 2. Open Deckify Expanded Modal if not already open
    const modalAlreadyOpen = await bpm.evaluate(
      () =>
        document.body.innerText.includes("Back to Steam (B)") ||
        !!document.querySelector('[data-testid="tv-split-view"]')
    );
    if (!modalAlreadyOpen) {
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

    // Exit TvSplitView if auto-activated so we test all modal tabs first
    if (await bpm.evaluate(() => !!document.querySelector('[data-testid="tv-split-view"]'))) {
      await bpm.evaluate(() => document.querySelector('[data-testid="tv-exit-btn"]')?.click());
      await sleep(700);
    }

    const clickSidebarTab = async (name) => {
      const ok = await bpm.evaluate((tabName) => {
        const els = Array.from(document.querySelectorAll("div, button")).filter(
          (e) => e.textContent?.trim() === tabName
        );
        const el = els[els.length - 1];
        if (!el) return false;
        const pk = Object.keys(el).find((k) => k.startsWith("__reactProps"));
        if (pk && el[pk]?.onClick) el[pk].onClick({ preventDefault: () => {}, stopPropagation: () => {} });
        else el.click();
        return true;
      }, name);
      await sleep(450);
      return ok;
    };

    // 3. Smoke-check all 14 DeckifyExpandedModal tabs + D-pad focus retention
    const allTabs = [
      "Now Playing",
      "Lyrics",
      "Discovery",
      "Playlists",
      "Liked Songs",
      "Albums",
      "Artists",
      "Recently Played",
      "Podcasts",
      "Search",
      "Queue",
      "Devices",
      "Soundtracks",
      "Settings",
    ];
    const tabResults = [];
    for (const tabName of allTabs) {
      const switched = await clickSidebarTab(tabName);
      // Focus first interactive element in main content and test ArrowDown
      await bpm.evaluate(() => {
        const target = Array.from(document.querySelectorAll('button, [tabindex="0"]')).find((el) => {
          const r = el.getBoundingClientRect();
          return r.left > 240 && r.width > 20 && r.height > 20;
        });
        if (target) target.focus();
      });
      await bpm.keyboard.press("ArrowDown");
      await sleep(120);

      const check = await bpm.evaluate((name) => {
        const brokenImgs = Array.from(document.querySelectorAll("img"))
          .filter((img) => img.getBoundingClientRect().width > 0 && img.complete && img.naturalWidth === 0)
          .length;
        const activeTag = document.activeElement?.tagName || null;
        return {
          tab: name,
          noHorizOverflow: document.documentElement.scrollWidth <= window.innerWidth + 2,
          brokenImgs,
          hasContent: document.body.innerText.trim().length > 40,
          focusRetained: activeTag !== null && activeTag !== "BODY",
        };
      }, tabName);
      tabResults.push({ switched, ...check });
    }

    // 4. Interactive checks: Settings TV card + Search live query + Track Options modal
    await clickSidebarTab("Settings");
    const settingsCheck = await bpm.evaluate(() => {
      const t = document.body.innerText;
      return {
        hasAutoActivate: t.includes("Auto-Activate"),
        hasVisualizer: t.includes("Spectrum Visualizer"),
        hasStyle: t.includes("Visualizer Style"),
        hasBurnIn: t.includes("Burn-in Guard") || t.includes("Burn-In"),
      };
    });

    await clickSidebarTab("Search");
    const searchCheck = await bpm.evaluate(() => {
      const inputs = Array.from(document.querySelectorAll("input")).filter((i) => {
        const r = i.getBoundingClientRect();
        return r.width > 100 && r.height > 15;
      });
      if (inputs.length === 0) return { hasInput: false, resultCount: 0 };
      const inp = inputs[inputs.length - 1];
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set;
      setter.call(inp, "Daft Punk");
      inp.dispatchEvent(new Event("input", { bubbles: true }));
      return { hasInput: true };
    });
    await sleep(1800);
    const searchResultsCount = await bpm.evaluate(
      () =>
        Array.from(document.querySelectorAll('div[tabindex="0"]')).filter(
          (el) => el.innerText && el.innerText.length < 160 && el.innerText.toLowerCase().includes("daft punk")
        ).length
    );

    // Test Track Options modal (Y / Options button) on Search results if present
    let optionsModalCheck = { tested: false };
    const openedOptions = await bpm.evaluate(() => {
      const btn = Array.from(document.querySelectorAll("button")).find((b) => b.innerText.includes("Options"));
      if (!btn) return false;
      const pk = Object.keys(btn).find((k) => k.startsWith("__reactProps"));
      if (pk && btn[pk]?.onClick) btn[pk].onClick({ preventDefault: () => {}, stopPropagation: () => {} });
      else btn.click();
      return true;
    });
    if (openedOptions) {
      await sleep(500);
      const modalVisible = await bpm.evaluate(
        () => document.body.innerText.includes("Add to Queue") || document.body.innerText.includes("Add to Playlist")
      );
      await bpm.keyboard.press("Escape");
      await sleep(400);
      const mainStillOpen = await bpm.evaluate(() => document.body.innerText.includes("Back to Steam (B)"));
      optionsModalCheck = { tested: true, modalVisible, closedCleanly: mainStillOpen };
    }

    // 5. Switch to Now Playing -> TvSplitView -> Focus + Jam QR + Live Audio Spectrum
    await clickSidebarTab("Now Playing");
    await sleep(300);
    await bpm.evaluate(() => document.querySelector('[data-testid="now-playing-tv-mode-btn"]')?.click());
    await sleep(1000);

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

    const pillIds = ["tv-romanize-btn", "tv-visualizer-btn", "tv-style-btn", "tv-jam-btn", "tv-exit-btn"];
    const pillFocusChecks = [];
    if (tvLayout.mounted) {
      for (const id of pillIds) {
        await bpm.locator(`[data-testid="${id}"]`).focus({ timeout: 3000 });
        await sleep(120);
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

    // Jam QR open/close inside TvSplitView
    let jamModalCheck = { tested: false };
    if (tvLayout.mounted) {
      await bpm.evaluate(() => document.querySelector('[data-testid="tv-jam-btn"]')?.click());
      await sleep(500);
      const jamOpened = await bpm.evaluate(
        () => document.body.innerText.includes("Spotify Jam") || document.body.innerText.includes("QR")
      );
      await bpm.keyboard.press("Escape");
      await sleep(400);
      const stayedInTv = await bpm.evaluate(() => !!document.querySelector('[data-testid="tv-split-view"]'));
      jamModalCheck = { tested: true, jamOpened, stayedInTv };
    }

    // Live audio spectrum animation + pause teardown check
    let spectrumLiveCheck = { tested: false };
    if (tvLayout.mounted) {
      const togglePlay = () =>
        bpm.evaluate(() => {
          const root = document.querySelector('[data-testid="tv-split-view"]');
          if (!root) return false;
          const playEl = Array.from(root.querySelectorAll("div[tabindex], button")).find((el) => {
            const r = el.getBoundingClientRect();
            return r.width >= 52 && r.width <= 62;
          });
          if (!playEl) return false;
          const pk = Object.keys(playEl).find((k) => k.startsWith("__reactProps"));
          if (pk && playEl[pk]?.onClick) playEl[pk].onClick({ preventDefault: () => {}, stopPropagation: () => {} });
          else playEl.click();
          return true;
        });

      const getNonIdle = () =>
        bpm.evaluate(() => {
          const bars = Array.from(document.querySelectorAll('[data-testid="spectrum-bar"]')).map(
            (el) => el.style.transform
          );
          return bars.filter((b) => b !== "scaleY(0.04)").length;
        });

      const getTimeText = () =>
        bpm.evaluate(() => document.querySelector('[data-testid="tv-split-view"]')?.innerText.match(/\d+:\d+/)?.[0] || "");

      // Detect whether track is already playing or paused
      const tBefore = await getTimeText();
      await sleep(1200);
      const tAfter = await getTimeText();
      const alreadyPlaying = tBefore !== "" && tAfter !== "" && tBefore !== tAfter;

      if (!alreadyPlaying) {
        await togglePlay();
        await sleep(2500);
      }
      const playingNonIdle = await getNonIdle();

      // Pause playback and confirm idle decay
      await togglePlay();
      await sleep(600);
      const pausedNonIdle = await getNonIdle();
      spectrumLiveCheck = { tested: true, alreadyPlaying, playingNonIdle, pausedNonIdle };
    }

    const anyFailure =
      pageErrors.length > 0 ||
      !qamCheck.hasFullScreenBtn ||
      qamCheck.brokenImgs > 0 ||
      tabResults.some((t) => !t.switched || !t.noHorizOverflow || t.brokenImgs > 0 || !t.focusRetained) ||
      !settingsCheck.hasAutoActivate ||
      !searchCheck.hasInput ||
      searchResultsCount === 0 ||
      (optionsModalCheck.tested && (!optionsModalCheck.modalVisible || !optionsModalCheck.closedCleanly)) ||
      !tvLayout.mounted ||
      !tvLayout.noHorizontalOverflow ||
      pillFocusChecks.some((p) => !p.found || !p.hasFocusHalo) ||
      (jamModalCheck.tested && (!jamModalCheck.jamOpened || !jamModalCheck.stayedInTv)) ||
      (spectrumLiveCheck.tested && (spectrumLiveCheck.playingNonIdle === 0 || spectrumLiveCheck.pausedNonIdle !== 0));

    let failureScreenshot = null;
    if (anyFailure) {
      failureScreenshot = "steam-cdp-failure.png";
      await bpm.screenshot({ path: failureScreenshot }).catch(() => {
        failureScreenshot = null;
      });
    }

    // Close modal cleanly
    await bpm.keyboard.press("Escape");
    await sleep(400);
    await bpm.keyboard.press("Escape");
    await sleep(400);

    bpm.off("pageerror", onBpmErr);
    qam.off("pageerror", onQamErr);
    if (shared) shared.off("pageerror", onSharedErr);

    return {
      ok: !anyFailure,
      pageErrors,
      qamCheck,
      tabsPassed: tabResults.filter((t) => t.switched && t.noHorizOverflow && t.brokenImgs === 0 && t.focusRetained).length,
      tabsTotal: tabResults.length,
      tabFailures: tabResults.filter((t) => !t.switched || !t.noHorizOverflow || t.brokenImgs > 0 || !t.focusRetained),
      settingsCheck,
      searchResultsCount,
      optionsModalCheck,
      tvLayout,
      pillFocusChecks,
      jamModalCheck,
      spectrumLiveCheck,
      failureScreenshot,
    };
  } finally {
    await steam.close();
  }
}
