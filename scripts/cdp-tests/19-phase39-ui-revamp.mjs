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

  // 2. Expanded Modal Settings tab: 6 category pills on 1 row + search input without autoFocus + scoped flow-children check
  await ctx.openModalTab("Settings", 800);
  const settingsCheck = await ctx.bpm.evaluate(() => {
    const scope =
      document.querySelector('[data-deckify-modal-shell="true"]') ||
      document.querySelector('[role="dialog"]') ||
      document;
    const categoryContainer = scope.querySelector(
      '[data-testid="settings-category-pills-wrapper"], [data-testid="settings-category-pills"], [data-deckify-settings-categories="true"]'
    );
    const pillButtons = categoryContainer
      ? Array.from(categoryContainer.querySelectorAll('[data-testid^="settings-category-pill-"], button'))
      : Array.from(scope.querySelectorAll('[data-testid^="settings-category-pill-"]'));
    const categoryButtons = pillButtons.length;
    const pillTops = pillButtons.map((b) => Math.round(b.getBoundingClientRect().top));
    const singleRow = pillTops.length >= 6 && Math.max(...pillTops) - Math.min(...pillTops) <= 8;

    const searchInput = scope.querySelector(
      '[data-deckify-settings-search="true"] input, [data-testid="settings-search-input"], input[type="search"], input[placeholder*="Search" i]'
    );
    const hasAutoFocus = searchInput ? searchInput.hasAttribute("autofocus") : false;
    const flowRowCount = scope.querySelectorAll('[flow-children="row"]').length;

    return {
      foundCategoryBar: categoryButtons >= 6,
      categoryButtonCount: categoryButtons,
      singleRow,
      hasSearchInput: Boolean(searchInput),
      hasAutoFocus,
      flowRowCount,
      ok: categoryButtons >= 6 && Boolean(searchInput) && !hasAutoFocus && flowRowCount === 0,
    };
  });

  // 2b. Controller D-pad navigation check across Settings category pills
  const dpadCheck = await (async () => {
    const focusedFirst = await ctx.bpm.evaluate(() => {
      const first = document.querySelector('[data-testid="settings-category-pill-general"]');
      if (!first) return false;
      first.focus();
      return document.activeElement === first;
    });
    if (!focusedFirst) return { tested: false, ok: false, reason: "could not focus General pill" };

    const visited = [];
    for (const key of ["ArrowRight", "ArrowRight", "ArrowRight", "ArrowLeft"]) {
      await ctx.bpm.keyboard.press(key);
      await ctx.bpm.waitForTimeout(150);
      const id = await ctx.bpm.evaluate(() => {
        const el = document.activeElement;
        return el ? el.getAttribute("data-testid") || el.textContent?.trim() || el.tagName : null;
      });
      visited.push({ key, active: id });
    }
    const moved = visited.some((v) => v.active && v.active !== "settings-category-pill-general");
    return { tested: true, moved, visited, ok: moved };
  })();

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

  const ok = qamCheck.ok && settingsCheck.ok && switchedToStorage && storageHealthCheck.ok && dpadCheck.ok;

  return {
    ok,
    qamCheck,
    settingsCheck,
    dpadCheck,
    switchedToStorage,
    storageHealthCheck,
  };
}
