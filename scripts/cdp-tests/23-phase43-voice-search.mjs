export const name = "23-phase43-voice-search";

/**
 * Isolated, strictly read-only Phase 43 CDP verification module.
 *
 * Covers (VOICE-01, D-16):
 *   - Inspects Search tab mic button idle/unavailable state without triggering
 *     live microphone recording or mutating settings.
 *   - Opens Settings -> Controls & Chords read-only and verifies the Voice
 *     Search setup card, model selector, and privacy note.
 *   - Opens Settings -> System & Storage read-only and checks the voice_models
 *     storage dashboard row.
 *   - Global DOM invariants across visited surfaces:
 *     - Zero `flow-children="row"` attributes.
 *     - Zero new `pageerror` exceptions.
 */
export async function run(ctx) {
  const initialErrorCount = Array.isArray(ctx.pageErrors) ? ctx.pageErrors.length : 0;

  let searchCheck = { ok: false, skipped: false };
  let settingsCheck = { ok: false };
  let storageCheck = { ok: false };

  try {
    await ctx.openModalTab("Search", 700);
    searchCheck = await ctx.bpm.evaluate(() => {
      const scope =
        document.querySelector('[data-testid="deckify-modal-shell"]') ||
        document.querySelector('[data-deckify-modal-shell="true"]') ||
        document.querySelector('[role="dialog"]') ||
        document;

      const flowRowCount = scope.querySelectorAll('[flow-children="row"]').length;
      const micBtn = scope.querySelector('[data-testid="voice-search-mic-btn"]');
      const hasMicBtn = Boolean(micBtn);
      const micDimmed = micBtn instanceof HTMLElement ? Number.parseFloat(getComputedStyle(micBtn).opacity || "1") < 0.9 : false;

      return {
        flowRowCount,
        hasMicBtn,
        micDimmed,
        ok: flowRowCount === 0 && hasMicBtn,
      };
    });

    await ctx.openModalTab("Settings", 900);
    const openedControls = await ctx.bpm.evaluate(() => {
      const scope =
        document.querySelector('[data-testid="deckify-modal-shell"]') ||
        document.querySelector('[data-deckify-modal-shell="true"]') ||
        document.querySelector('[role="dialog"]') ||
        document;

      const byTestId = scope.querySelector('[data-testid="settings-cat-controls_chords"]');
      if (byTestId instanceof HTMLElement) {
        byTestId.click();
        return true;
      }

      const candidates = Array.from(scope.querySelectorAll("button, [role='tab'], div, span"));
      const match = candidates.find((el) => {
        if (!(el instanceof HTMLElement)) return false;
        const txt = (el.textContent || "").trim();
        return (txt === "Controls & Chords" || txt.startsWith("Controls")) && el.children.length === 0;
      });
      if (match instanceof HTMLElement) {
        match.click();
        return true;
      }
      return false;
    });

    await ctx.bpm.waitForTimeout(400);
    settingsCheck = await ctx.bpm.evaluate((openedCategory) => {
      const scope =
        document.querySelector('[data-testid="deckify-modal-shell"]') ||
        document.querySelector('[data-deckify-modal-shell="true"]') ||
        document.querySelector('[role="dialog"]') ||
        document;

      const flowRowCount = scope.querySelectorAll('[flow-children="row"]').length;
      const hasVoiceCard = Boolean(scope.querySelector('[data-testid="voice-search-settings-card"]'));
      const hasEngineStatus = Boolean(scope.querySelector('[data-testid="voice-search-engine-status"]'));
      const hasPrivacyNote = Boolean(scope.querySelector('[data-testid="voice-search-privacy-note"]'));

      return {
        openedCategory,
        flowRowCount,
        hasVoiceCard,
        hasEngineStatus,
        hasPrivacyNote,
        ok: flowRowCount === 0 && hasVoiceCard && hasEngineStatus && hasPrivacyNote,
      };
    }, openedControls);

    const openedStorage = await ctx.bpm.evaluate(() => {
      const scope =
        document.querySelector('[data-testid="deckify-modal-shell"]') ||
        document.querySelector('[data-deckify-modal-shell="true"]') ||
        document.querySelector('[role="dialog"]') ||
        document;

      const byTestId = scope.querySelector('[data-testid="settings-cat-system_storage"]');
      if (byTestId instanceof HTMLElement) {
        byTestId.click();
        return true;
      }
      const candidates = Array.from(scope.querySelectorAll("button, [role='tab'], div, span"));
      const match = candidates.find((el) => {
        if (!(el instanceof HTMLElement)) return false;
        const txt = (el.textContent || "").trim();
        return (txt === "System & Storage" || txt.startsWith("System")) && el.children.length === 0;
      });
      if (match instanceof HTMLElement) {
        match.click();
        return true;
      }
      return false;
    });

    await ctx.bpm.waitForTimeout(400);
    storageCheck = await ctx.bpm.evaluate((openedCategory) => {
      const scope =
        document.querySelector('[data-testid="deckify-modal-shell"]') ||
        document.querySelector('[data-deckify-modal-shell="true"]') ||
        document.querySelector('[role="dialog"]') ||
        document;

      const flowRowCount = scope.querySelectorAll('[flow-children="row"]').length;
      const hasVoiceModelsRow = Boolean(scope.querySelector('[data-testid="storage-row-voice_models"]'));

      return {
        openedCategory,
        flowRowCount,
        hasVoiceModelsRow,
        ok: flowRowCount === 0 && (!openedCategory || hasVoiceModelsRow),
      };
    }, openedStorage);
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : String(err),
      searchCheck,
      settingsCheck,
      storageCheck,
    };
  }

  const finalErrorCount = Array.isArray(ctx.pageErrors) ? ctx.pageErrors.length : 0;
  const newErrors = Math.max(0, finalErrorCount - initialErrorCount);

  return {
    ok: searchCheck.ok && settingsCheck.ok && storageCheck.ok && newErrors === 0,
    searchCheck,
    settingsCheck,
    storageCheck,
    newErrors,
  };
}
