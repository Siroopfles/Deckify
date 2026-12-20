export const name = "26-phase48-contracts-i18n";

/**
 * Phase 48 modular SteamOS GamepadUI CDP verification (D-20, updated for G-48-2).
 *
 * Verifies:
 *   1. Zero `[Deckify RPC] Validation failed` / `RpcError` console warnings
 *      while inspecting QAM and navigating across DeckifyExpandedModal tabs.
 *   2. Structured per-tab snapshots (`Home`, `Library`, `Search`, `Settings`,
 *      plus `General` and `Appearance & HUD` settings categories) checking
 *      `flow-children="row"`, leaked raw i18n keys, `NaN`/`undefined` tokens,
 *      and broken images.
 *   3. Real UI language selector under Settings -> General
 *      (`[data-testid="ui-language-section"]` / `[data-testid="ui-language-dropdown"]`)
 *      and optional `globalThis.__DECKIFY_I18N_TEST__` hook switch check.
 *   4. Zero new `pageerror` exceptions and zero React hook / RPC errors.
 */
export async function run(ctx) {
  const offsets = ctx.getSuiteLogOffsets();
  const checks = [];
  const tabChecks = [];
  let qamCheck = { ok: false };
  let languageCheck = { ok: false, status: "SKIP", reason: "Not executed" };

  try {
    // 1. Inspect QAM surface read-only.
    const qamSnap = await ctx.getPageSnapshot("qam", "phase48:qam");
    qamCheck = {
      checkedQamPage: Boolean(ctx.qam),
      flowRowCount: qamSnap.flowRowCount ?? 0,
      rawI18nKeys: qamSnap.rawI18nKeys || [],
      leakTokens: qamSnap.leakTokens || [],
      ok: (qamSnap.flowRowCount ?? 0) === 0 && (qamSnap.rawI18nKeys?.length || 0) === 0,
    };
    checks.push(
      ctx.checkAssertion(
        "phase48.qam.flowChildren",
        qamCheck.flowRowCount === 0,
        `flowRowCount=${qamCheck.flowRowCount}`
      )
    );

    // 2. Navigate DeckifyExpandedModal tabs to exercise typed RPC paths and capture page data.
    const tabsToVisit = [
      { tab: "Discovery", expectedHeading: /Discovery|Discover|Ontdek/i },
      { tab: "Playlists", expectedHeading: /Playlists|Folders|Afspeellijsten/i },
      { tab: "Search", expectedHeading: /Search|Zoeken/i },
      { tab: "Settings", expectedHeading: /Settings|Instellingen/i },
    ];
    for (const { tab, expectedHeading } of tabsToVisit) {
      try {
        await ctx.openModalTab(tab, 500);
        const snap = await ctx.getPageSnapshot("bpm", `phase48:tab-${tab}`);
        const hasContent = (snap.textLength || 0) > 0;
        const headings = Array.isArray(snap.headings) ? snap.headings : [];
        const headingMatched =
          headings.length === 0 ? hasContent : headings.some((h) => expectedHeading.test(String(h)));
        const ok =
          (snap.flowRowCount ?? 0) === 0 &&
          hasContent &&
          headingMatched &&
          (snap.rawI18nKeys?.length || 0) === 0 &&
          (snap.leakTokens?.length || 0) === 0;
        tabChecks.push({
          tab,
          ok,
          headingMatched,
          headings: headings.slice(0, 4),
          flowRowCount: snap.flowRowCount ?? 0,
          hasContent,
          textLength: snap.textLength || 0,
          brokenImgs: snap.images?.broken || 0,
          rawI18nKeys: snap.rawI18nKeys || [],
          leakTokens: snap.leakTokens || [],
        });
        checks.push(
          ctx.checkAssertion(
            `phase48.tab.${tab}`,
            ok,
            `text=${snap.textLength}ch headingOk=${headingMatched} flowRow=${snap.flowRowCount} rawKeys=${snap.rawI18nKeys?.length || 0} leaks=${snap.leakTokens?.length || 0} brokenImgs=${snap.images?.broken || 0}`
          )
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        tabChecks.push({ tab, ok: false, error: msg });
        checks.push(ctx.checkAssertion(`phase48.tab.${tab}`, false, msg));
      }
    }

    // 3. Open Settings -> General (where renderUiLanguageCard actually lives, G-48-2).
    const openedGeneral = await ctx.bpm.evaluate(() => {
      const scope =
        document.querySelector('[data-testid="deckify-modal-shell"]') ||
        document.querySelector('[data-deckify-modal-shell="true"]') ||
        document.querySelector('[role="dialog"]') ||
        document;
      const byTestId =
        scope.querySelector('[data-testid="settings-category-pill-general"]') ||
        scope.querySelector('[data-testid="settings-cat-general"]');
      if (byTestId instanceof HTMLElement) {
        byTestId.click();
        return "testid";
      }
      const candidates = Array.from(scope.querySelectorAll("button, [role='tab'], div, span"));
      const match = candidates.find((el) => {
        if (!(el instanceof HTMLElement)) return false;
        const txt = (el.textContent || "").trim();
        return (txt === "General" || txt === "Algemeen") && el.children.length === 0;
      });
      if (match instanceof HTMLElement) {
        match.click();
        return "text";
      }
      return null;
    });
    await ctx.bpm.waitForTimeout(350);
    await ctx.getPageSnapshot("bpm", "phase48:settings-general");

    const langResult = await ctx.bpm.evaluate(async (generalOpenMode) => {
      const hook = globalThis.__DECKIFY_I18N_TEST__;
      if (hook && typeof hook.setUiLanguage === "function") {
        const beforeText = (
          document.querySelector('[data-testid="deckify-modal-shell"]')?.textContent || ""
        ).slice(0, 200);
        await hook.setUiLanguage("nl");
        await new Promise((r) => setTimeout(r, 150));
        const nlText = (
          document.querySelector('[data-testid="deckify-modal-shell"]')?.textContent || ""
        ).slice(0, 200);
        await hook.setUiLanguage("auto");
        await new Promise((r) => setTimeout(r, 150));
        return {
          ok: nlText !== beforeText,
          status: nlText !== beforeText ? "PASS" : "FAIL",
          mode: "hook",
          changedOnNl: nlText !== beforeText,
          hasGeneralTab: Boolean(generalOpenMode),
        };
      }

      const sectionEl = document.querySelector('[data-testid="ui-language-section"]');
      const dropdownEl =
        document.querySelector('[data-testid="ui-language-dropdown"]') ||
        (sectionEl ? sectionEl.querySelector("button, [role='combobox'], select") : null);
      const found = Boolean(sectionEl && dropdownEl);
      const sectionText = sectionEl ? (sectionEl.textContent || "").trim().slice(0, 120) : "";
      const visibleTestIds = Array.from(document.querySelectorAll("[data-testid]"))
        .map((el) => el.getAttribute("data-testid"))
        .filter((id) => id && /lang|general|settings-cat/i.test(id))
        .slice(0, 20);
      return {
        ok: found,
        status: found ? "PASS" : "FAIL",
        mode: found ? "general-ui-language-present" : "selector-missing",
        hasGeneralTab: Boolean(generalOpenMode),
        generalOpenMode,
        hasLanguageSection: Boolean(sectionEl),
        hasLanguageDropdown: Boolean(dropdownEl),
        sectionText,
        visibleTestIds,
        note: found
          ? "Verified Settings -> General renders ui-language-section and language dropdown cleanly."
          : "Settings -> General opened, but ui-language-section / dropdown was not found.",
      };
    }, openedGeneral);

    languageCheck = langResult;
    checks.push(
      ctx.checkAssertion(
        "phase48.i18n.languageSelector",
        languageCheck.ok,
        languageCheck.note || `mode=${languageCheck.mode}`
      )
    );

    // 4. Also check Appearance & HUD category for regressions.
    const openedAppearance = await ctx.bpm.evaluate(() => {
      const scope =
        document.querySelector('[data-testid="deckify-modal-shell"]') ||
        document.querySelector('[data-deckify-modal-shell="true"]') ||
        document.querySelector('[role="dialog"]') ||
        document;
      const byTestId = scope.querySelector('[data-testid="settings-cat-appearance_hud"]');
      if (byTestId instanceof HTMLElement) {
        byTestId.click();
        return true;
      }
      return false;
    });
    if (openedAppearance) {
      await ctx.bpm.waitForTimeout(300);
      const appSnap = await ctx.getPageSnapshot("bpm", "phase48:settings-appearance");
      checks.push(
        ctx.checkAssertion(
          "phase48.settings.appearance",
          (appSnap.flowRowCount ?? 0) === 0 && (appSnap.rawI18nKeys?.length || 0) === 0,
          `flowRow=${appSnap.flowRowCount} rawKeys=${appSnap.rawI18nKeys?.length || 0}`
        )
      );
    }
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : String(err),
      qamCheck,
      tabChecks,
      languageCheck,
      checks,
    };
  }

  const slice = ctx.getSuiteLogSlice(offsets);
  const rpcWarnings = slice.rpcWarnings.map((w) => w.text);
  const consoleErrors = slice.consoleErrors.map((e) => e.text);
  const newErrors = slice.pageErrors.length;
  const allTabsOk = tabChecks.length > 0 && tabChecks.every((t) => t.ok);

  checks.push(
    ctx.checkAssertion("phase48.rpcWarnings", rpcWarnings.length === 0, `count=${rpcWarnings.length}`),
    ctx.checkAssertion("phase48.consoleErrors", consoleErrors.length === 0, `count=${consoleErrors.length}`),
    ctx.checkAssertion("phase48.pageErrors", newErrors === 0, `count=${newErrors}`)
  );

  const ok =
    qamCheck.ok &&
    allTabsOk &&
    languageCheck.ok &&
    rpcWarnings.length === 0 &&
    consoleErrors.length === 0 &&
    newErrors === 0;

  return {
    ok,
    status: ok ? "PASS" : "FAIL",
    passed: checks.filter((c) => c.status === "PASS").length,
    total: checks.length,
    checks,
    qamCheck,
    tabChecks,
    languageCheck,
    rpcWarningCount: rpcWarnings.length,
    rpcWarnings,
    consoleErrorCount: consoleErrors.length,
    consoleErrors,
    newErrors,
  };
}
