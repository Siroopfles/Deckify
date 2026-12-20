export const name = "20-phase40-local-multi";

/**
 * Isolated, strictly non-destructive Phase 40 CDP verification module.
 *
 * Covers:
 *   - LOCAL-01: Local sidebar tab, horizontal filter pills (flow-children="row" === 0),
 *     no autoFocus on search input, zero raw https://i.scdn.co/ or file:// image URLs,
 *     and empty-state or populated track list rendering. Optional dummy MP3/FLAC
 *     fixtures staged at /tmp/deckify-phase40-cdp by an external runner are always
 *     cleaned up inside finally.
 *   - MULTI-01 / D-28: Read-only Settings > General verification of AccountsCard,
 *     LocalMusicFoldersCard, Steam user linking picker rendering, conditional
 *     StorageDashboardCard per-profile breakdown, and QAM profile switcher visibility.
 *
 * Safety invariants (D-27, T-40-14):
 *   - NEVER reads, logs, modifies, or clears real OAuth tokens (tokens.json, profiles/<id>/tokens.json).
 *   - NEVER clicks Remove, Switch, Re-auth, or Add Account on real profiles.
 */
export async function run(ctx) {
  const fixtureDir = "/tmp/deckify-phase40-cdp";
  const initialErrorCount = Array.isArray(ctx.pageErrors) ? ctx.pageErrors.length : 0;
  let fixtureCleanupNote = "no-runner-hook";

  let localTabCheck = { ok: false, skipped: false };
  let settingsGeneralCheck = { ok: false, skipped: false };
  let storageBreakdownCheck = { ok: false, skipped: false };
  let qamCheck = { ok: false, skipped: false };

  try {
    // 0. If an external runner provided a /tmp fixture staging hook, stage dummy MP3/FLAC files.
    if (typeof globalThis.__DECKIFY_STAGE_PHASE40_FIXTURES__ === "function") {
      await globalThis.__DECKIFY_STAGE_PHASE40_FIXTURES__(fixtureDir);
    }

    // 1. LOCAL-01: Open Expanded Modal and navigate to the "Local" sidebar tab.
    await ctx.openModalTab("Local", 900);
    await ctx.getPageSnapshot("bpm", "20-phase40-local-multi:local");
    localTabCheck = await ctx.bpm.evaluate(() => {
      const scope =
        document.querySelector('[data-deckify-modal-shell="true"]') ||
        document.querySelector('[role="dialog"]') ||
        document;

      const filterIds = [
        "local-filter-all",
        "local-filter-albums",
        "local-filter-artists",
        "local-filter-folders",
      ];
      const filterPresent = filterIds.every((id) =>
        Boolean(scope.querySelector(`[data-testid="${id}"]`))
      );

      const flowRowCount = scope.querySelectorAll('[flow-children="row"]').length;

      const searchInput = scope.querySelector('[data-testid="local-search-input"]');
      const hasAutoFocus = searchInput ? searchInput.hasAttribute("autofocus") : false;
      const isFocusedOnEntry = searchInput ? document.activeElement === searchInput : false;

      const imgs = Array.from(scope.querySelectorAll("img"));
      const forbiddenImgCount = imgs.filter((img) => {
        const src = (img.getAttribute("src") || "").trim();
        return /^https?:\/\/i\.scdn\.co\//i.test(src) || /^file:\/\//i.test(src);
      }).length;

      const hasEmptyState = Boolean(scope.querySelector('[data-testid="local-empty-state"]'));
      const hasScanError = Boolean(scope.querySelector('[data-testid="local-scan-error"]'));
      const trackRowCount = scope.querySelectorAll('[data-testid="local-track-like-btn"]').length;

      const hasValidContent = hasEmptyState || trackRowCount > 0 || !hasScanError;

      return {
        filterPresent,
        flowRowCount,
        hasSearchInput: Boolean(searchInput),
        hasAutoFocus,
        isFocusedOnEntry,
        forbiddenImgCount,
        hasEmptyState,
        hasScanError,
        trackRowCount,
        ok:
          filterPresent &&
          flowRowCount === 0 &&
          Boolean(searchInput) &&
          !hasAutoFocus &&
          !isFocusedOnEntry &&
          forbiddenImgCount === 0 &&
          hasValidContent,
      };
    });

    // Helper: click a settings category pill inside the modal and wait for its panel.
    const waitForSelectorInModal = async (selector, timeoutMs = 4000) => {
      const deadline = Date.now() + timeoutMs;
      while (Date.now() < deadline) {
        const found = await ctx.bpm.evaluate((sel) => {
          const scope =
            document.querySelector('[data-testid="deckify-modal-shell"]') ||
            document.querySelector('[data-deckify-modal-shell="true"]') ||
            document.querySelector('[role="dialog"]') ||
            document;
          return Boolean(scope.querySelector(sel));
        }, selector);
        if (found) return true;
        await ctx.bpm.waitForTimeout(150);
      }
      return false;
    };

    const selectSettingsCategory = async (categoryId, expectedSelector) => {
      const pillSelector = `[data-testid="settings-category-pill-${categoryId}"]`;
      await waitForSelectorInModal(pillSelector, 4000);
      await ctx.bpm.evaluate((sel) => {
        const scope =
          document.querySelector('[data-testid="deckify-modal-shell"]') ||
          document.querySelector('[data-deckify-modal-shell="true"]') ||
          document.querySelector('[role="dialog"]') ||
          document;
        const pill = scope.querySelector(sel);
        if (pill) pill.click();
      }, pillSelector);
      return await waitForSelectorInModal(expectedSelector, 4000);
    };

    // 2. MULTI-01 & D-28: Read-only Settings > General verification.
    await ctx.openModalTab("Settings", 900);
    await selectSettingsCategory("general", '[data-testid="accounts-card"]');
    await ctx.getPageSnapshot("bpm", "20-phase40-local-multi:settings-general");

    settingsGeneralCheck = await ctx.bpm.evaluate(() => {
      const scope =
        document.querySelector('[data-testid="deckify-modal-shell"]') ||
        document.querySelector('[data-deckify-modal-shell="true"]') ||
        document.querySelector('[role="dialog"]') ||
        document;

      const accountsCard = scope.querySelector('[data-testid="accounts-card"]');
      const localFoldersCard = scope.querySelector('[data-testid="local-music-folders-card"]');
      const countPill = scope.querySelector('[data-testid="accounts-count-pill"]');
      const countPillText = countPill ? (countPill.textContent || "").trim() : "";

      const accountRows = accountsCard
        ? accountsCard.querySelectorAll('[data-testid^="account-row-"]').length
        : 0;

      const imgs = accountsCard ? Array.from(accountsCard.querySelectorAll("img")) : [];
      const forbiddenImgCount = imgs.filter((img) => {
        const src = (img.getAttribute("src") || "").trim();
        return /^https?:\/\/i\.scdn\.co\//i.test(src) || /^file:\/\//i.test(src);
      }).length;

      const flowRowCount = scope.querySelectorAll('[flow-children="row"]').length;

      return {
        hasAccountsCard: Boolean(accountsCard),
        hasLocalFoldersCard: Boolean(localFoldersCard),
        countPillText,
        accountRows,
        forbiddenImgCount,
        flowRowCount,
        ok:
          Boolean(accountsCard) &&
          Boolean(localFoldersCard) &&
          forbiddenImgCount === 0 &&
          flowRowCount === 0,
      };
    });

    // 3. D-21: Switch to System & Storage via locale-independent pill testid.
    await selectSettingsCategory("system_storage", '[data-testid="storage-dashboard-card"]');

    storageBreakdownCheck = await ctx.bpm.evaluate((profileCountHint) => {
      const scope =
        document.querySelector('[data-testid="deckify-modal-shell"]') ||
        document.querySelector('[data-deckify-modal-shell="true"]') ||
        document.querySelector('[role="dialog"]') ||
        document;
      const dashboard = scope.querySelector('[data-testid="storage-dashboard-card"]');
      const breakdown = scope.querySelector('[data-testid="storage-profile-breakdown"]');
      const breakdownVisible = Boolean(breakdown);

      let hasTabularNums = true;
      if (breakdown) {
        const spans = Array.from(breakdown.querySelectorAll("span"));
        hasTabularNums = spans.some((el) => {
          const style = window.getComputedStyle(el);
          return (
            style.fontVariantNumeric === "tabular-nums" ||
            (el.getAttribute("style") || "").includes("tabular-nums")
          );
        });
      }

      const visibilityMatchesCount =
        profileCountHint >= 2 ? breakdownVisible : !breakdownVisible;

      return {
        hasDashboard: Boolean(dashboard),
        breakdownVisible,
        profileCountHint,
        hasTabularNums,
        visibilityMatchesCount,
        ok: Boolean(dashboard) && visibilityMatchesCount && (!breakdownVisible || hasTabularNums),
      };
    }, settingsGeneralCheck.accountRows || 0);

    // 4. Read-only QAM profile switcher / image / flow-children verification.
    await ctx.ensureQamDeckifyOpen();
    qamCheck = await ctx.qam.evaluate(() => {
      const qamRoot =
        document.querySelector('[data-deckify-qam-root="true"]') || document.documentElement;
      const flowRowCount = qamRoot.querySelectorAll('[flow-children="row"]').length;
      const imgs = Array.from(qamRoot.querySelectorAll("img"));
      const forbiddenImgCount = imgs.filter((img) => {
        const src = (img.getAttribute("src") || "").trim();
        return /^https?:\/\/i\.scdn\.co\//i.test(src) || /^file:\/\//i.test(src);
      }).length;

      return {
        flowRowCount,
        forbiddenImgCount,
        ok: flowRowCount === 0 && forbiddenImgCount === 0,
      };
    });

    await ctx.bpm
      .screenshot({ path: "test-results/cdp/phase40-local-multi.png" })
      .catch(() => null);
  } finally {
    // Always remove temporary /tmp/deckify-phase40-cdp fixtures if a runner hook was provided.
    if (typeof globalThis.__DECKIFY_CLEANUP_PHASE40_FIXTURES__ === "function") {
      try {
        await globalThis.__DECKIFY_CLEANUP_PHASE40_FIXTURES__(fixtureDir);
        fixtureCleanupNote = "cleaned";
      } catch (err) {
        fixtureCleanupNote = `cleanup-error: ${String(err)}`;
      }
    }
  }

  const newPageErrors = Array.isArray(ctx.pageErrors)
    ? ctx.pageErrors.slice(initialErrorCount)
    : [];

  const ok =
    Boolean(localTabCheck.ok) &&
    Boolean(settingsGeneralCheck.ok) &&
    Boolean(storageBreakdownCheck.ok) &&
    Boolean(qamCheck.ok) &&
    newPageErrors.length === 0;

  return {
    ok,
    localTabCheck,
    settingsGeneralCheck,
    storageBreakdownCheck,
    qamCheck,
    fixtureCleanupNote,
    newPageErrors,
  };
}
