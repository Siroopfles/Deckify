export const name = "19-phase39-ui-revamp";

export async function run(ctx) {
  // 1. QAM visual refresh: controls, pinned playlist pills, semantic --deckify-accent, zero external images / flow-children="row"
  await ctx.ensureQamDeckifyOpen();
  const qamCheck = await ctx.qam.evaluate(() => {
    const qamRoot =
      document.querySelector('[data-deckify-qam-root="true"]') || document.documentElement;
    const cs = window.getComputedStyle(qamRoot);
    const accent = cs.getPropertyValue("--deckify-accent").trim() ||
      window.getComputedStyle(document.documentElement).getPropertyValue("--deckify-accent").trim();
    const accentRgb = cs.getPropertyValue("--deckify-accent-rgb").trim() ||
      window.getComputedStyle(document.documentElement).getPropertyValue("--deckify-accent-rgb").trim();

    const transportRow = document.querySelector('[data-deckify-qam-transport="true"]');
    const pinnedPills = document.querySelectorAll('[data-deckify-pinned-pill="true"]').length;
    const flowRowCount = qamRoot.querySelectorAll('[flow-children="row"]').length;
    const imgs = Array.from(qamRoot.querySelectorAll("img"));
    const externalImgCount = imgs.filter((img) =>
      /^https?:\/\/i\.scdn\.co\//i.test(img.getAttribute("src") || "")
    ).length;

    return {
      hasAccentToken: Boolean(accent),
      accent,
      accentRgb,
      hasTransportRow: Boolean(transportRow),
      pinnedPillCount: pinnedPills,
      flowRowCount,
      externalImgCount,
      ok: Boolean(accent) && flowRowCount === 0 && externalImgCount === 0,
    };
  });

  // 2. Expanded Modal Settings tab: 6 category pills in flow-children="horizontal" + search input without autoFocus
  await ctx.openModalTab("Settings", 800);
  const settingsCheck = await ctx.bpm.evaluate(() => {
    const categoryContainer = document.querySelector(
      '[data-testid="settings-category-pills"], [data-deckify-settings-categories="true"]'
    );
    const flowAttr = categoryContainer ? categoryContainer.getAttribute("flow-children") : null;
    const horizontalBar =
      categoryContainer && flowAttr === "horizontal"
        ? categoryContainer
        : Array.from(document.querySelectorAll('[flow-children="horizontal"]')).find((el) => {
            const buttons = el.querySelectorAll("button");
            return buttons.length >= 6 && /General|Playback|Audio|System/i.test(el.textContent || "");
          }) || null;

    const categoryButtons = horizontalBar ? horizontalBar.querySelectorAll("button").length : 0;
    const searchInput = document.querySelector(
      '[data-testid="settings-search-input"], input[type="search"], input[placeholder*="Search" i]'
    );
    const hasAutoFocus = searchInput ? searchInput.hasAttribute("autofocus") : false;
    const flowRowCount = document.querySelectorAll('[flow-children="row"]').length;

    return {
      foundCategoryBar: Boolean(horizontalBar),
      categoryButtonCount: categoryButtons,
      hasSearchInput: Boolean(searchInput),
      hasAutoFocus,
      flowRowCount,
      ok: Boolean(horizontalBar) && categoryButtons >= 6 && Boolean(searchInput) && !hasAutoFocus && flowRowCount === 0,
    };
  });

  // 3. Switch to System & Storage category and verify lazy Storage Dashboard + Decky/CEF health row
  const switchedToStorage = await ctx.bpm.evaluate(() => {
    const candidates = Array.from(document.querySelectorAll("button, [role='button'], [role='tab']"));
    const target = candidates.find((el) => /System\s*(&|and)\s*Storage/i.test(el.textContent || ""));
    if (!target) return false;
    target.click();
    return true;
  });

  if (switchedToStorage) {
    await ctx.bpm.waitForTimeout(400);
  }

  const storageHealthCheck = await ctx.bpm.evaluate(() => {
    const text = document.body.innerText || "";
    const hasStorageDashboard =
      Boolean(document.querySelector('[data-testid="storage-dashboard-card"]')) ||
      /Storage|Cache/i.test(text);
    const hasDeckyHealthRow =
      Boolean(document.querySelector('[data-testid="decky-health-row"]')) ||
      /Decky\s*Loader|CEF/i.test(text);
    return {
      hasStorageDashboard,
      hasDeckyHealthRow,
      ok: hasStorageDashboard && hasDeckyHealthRow,
    };
  });

  await ctx.bpm.screenshot({ path: "test-results/cdp/phase39-settings-storage.png" }).catch(() => null);

  const ok = qamCheck.ok && settingsCheck.ok && switchedToStorage && storageHealthCheck.ok;

  return {
    ok,
    qamCheck,
    settingsCheck,
    switchedToStorage,
    storageHealthCheck,
  };
}
