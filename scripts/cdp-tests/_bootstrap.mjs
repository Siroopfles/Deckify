/**
 * Shared Steam Machine CDP Startup & Teardown Helpers.
 * Guarantees consistent QAM/Modal opening, error tracking, and clean teardown.
 */
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function connectAndBootstrap(page) {
  const browserType = page.context().browser().browserType();
  const steam = await browserType.connectOverCDP("http://127.0.0.1:18080");
  const pageErrors = [];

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
    await steam.close();
    throw new Error("Missing QuickAccess_uid2 or Steam Big Picture Mode CDP target");
  }

  const onBpmErr = (err) => pageErrors.push({ target: "bpm", msg: String(err) });
  const onQamErr = (err) => pageErrors.push({ target: "qam", msg: String(err) });
  const onSharedErr = (err) => pageErrors.push({ target: "shared", msg: String(err) });
  bpm.on("pageerror", onBpmErr);
  qam.on("pageerror", onQamErr);
  if (shared) shared.on("pageerror", onSharedErr);

  const ensureQamDeckifyOpen = async () => {
    const qamOpen = await qam.evaluate(() =>
      document.body.innerText.includes("Open Deckify (Full Screen)")
    );
    if (qamOpen) return;

    const hasDeckifyRoot = await qam.evaluate(() => document.body.innerText.includes("DECKIFY"));
    if (!hasDeckifyRoot) {
      await bpm.keyboard.press("Control+2");
      await sleep(900);
      await qam.evaluate(() => {
        const tabs = Array.from(document.querySelectorAll('[class*="Tab_"], [role="tab"], button')).filter((el) => {
          const r = el.getBoundingClientRect();
          return r.width > 20 && r.width < 80 && r.height > 20 && r.height < 80 && r.left < 80;
        });
        if (tabs.length > 0) tabs[tabs.length - 1].click();
      });
      await sleep(700);
      const inPluginList = await qam.evaluate(
        () => document.body.innerText.includes("Deckify") && !document.body.innerText.includes("DECKIFY")
      );
      if (inPluginList) {
        await qam.getByText("Deckify", { exact: true }).last().click({ timeout: 3000 });
        await sleep(900);
      }
    }

    const hasOpenBtn = await qam.evaluate(() => document.body.innerText.includes("Open Deckify (Full Screen)"));
    if (!hasOpenBtn) {
      await qam.evaluate(() => {
        const btn = Array.from(document.querySelectorAll("button")).find((b) =>
          b.innerText.includes("Controls & Settings")
        );
        if (!btn) return;
        const pk = Object.keys(btn).find((k) => k.startsWith("__reactProps"));
        if (pk && btn[pk]?.onClick) btn[pk].onClick({ preventDefault: () => {}, stopPropagation: () => {} });
      });
      await sleep(600);
    }
  };

  const ensureModalOpen = async () => {
    await ensureQamDeckifyOpen();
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
    if (await bpm.evaluate(() => !!document.querySelector('[data-testid="tv-split-view"]'))) {
      await bpm.evaluate(() => document.querySelector('[data-testid="tv-exit-btn"]')?.click());
      await sleep(600);
    }
    // Dismiss QAM overlay if still visible over the right side of the modal
    const qamOverlayOpen = await qam.evaluate(() => document.body.getBoundingClientRect().width > 0 && document.body.innerText.includes("Open Deckify (Full Screen)"));
    if (qamOverlayOpen) {
      await bpm.keyboard.press("Control+2");
      await sleep(400);
    }
  };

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

  const cleanup = async () => {
    try {
      await bpm.keyboard.press("Escape");
      await sleep(350);
      await bpm.keyboard.press("Escape");
      await sleep(350);
      bpm.off("pageerror", onBpmErr);
      qam.off("pageerror", onQamErr);
      if (shared) shared.off("pageerror", onSharedErr);
    } finally {
      await steam.close();
    }
  };

  const getContentPaneMetrics = async () => {
    return bpm.evaluate(() => {
      const contentItems = Array.from(document.querySelectorAll('div[tabindex], [data-deckify-list-item], button')).filter((el) => {
        const r = el.getBoundingClientRect();
        const t = el.innerText?.trim() || "";
        return (
          r.left > 260 &&
          r.top > 40 &&
          r.width > 80 &&
          r.height >= 32 &&
          t.length > 0 &&
          !t.includes("Back to Steam") &&
          !t.includes("View more in your Library")
        );
      });
      const trackRows = contentItems.filter((el) => /\d+:\d{2}/.test(el.innerText || ""));
      const contentImgs = Array.from(document.querySelectorAll("img")).filter((img) => {
        const r = img.getBoundingClientRect();
        return r.left > 240 && r.width > 0;
      });
      const brokenImgs = contentImgs.filter((img) => img.complete && img.naturalWidth === 0).length;
      const loadedImgs = contentImgs.filter((img) => img.complete && img.naturalWidth > 0).length;
      const rightText = Array.from(document.querySelectorAll("div, p, h1, h2, h3, span"))
        .filter((el) => {
          const r = el.getBoundingClientRect();
          return el.children.length === 0 && r.left > 260 && r.top > 40 && el.innerText?.trim().length > 0;
        })
        .map((el) => el.innerText.trim());
      const joined = rightText.join(" ");
      return {
        itemCount: contentItems.length,
        trackCount: trackRows.length,
        loadedImgs,
        brokenImgs,
        contentTextLen: joined.length,
        isLoadingOnly: rightText.length > 0 && rightText.every((t) => /^loading/i.test(t)),
        noHorizOverflow: document.documentElement.scrollWidth <= window.innerWidth + 2,
      };
    });
  };

  return {
    steam,
    qam,
    bpm,
    shared,
    pageErrors,
    ensureQamDeckifyOpen,
    ensureModalOpen,
    clickSidebarTab,
    getContentPaneMetrics,
    cleanup,
  };
}
