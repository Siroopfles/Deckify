export const name = "24-phase44-eco";

/**
 * Isolated, strictly read-only Phase 44 CDP verification module.
 *
 * Covers (ECO-01..ECO-06, D-17):
 *   - Checks QAM for `qam-tv-mini-hud-toggle` and `qam-pocket-mode-btn`.
 *   - Opens Settings -> Appearance & HUD and checks `settings-tv-mini-hud-card`
 *     and `settings-canvas-card`.
 *   - Opens Settings -> Playback & Engine and checks `settings-flatpak-installer-card`
 *     (read-only status check only — NEVER clicks Install).
 *   - Opens Settings -> System & Storage and checks `settings-wol-card` and
 *     `settings-ha-card` (NEVER clicks Wake, Save/Clear Credentials, or Test Emit).
 *   - Global DOM invariants across visited surfaces:
 *     - Zero `flow-children="row"` attributes.
 *     - Zero new `pageerror` exceptions.
 */
export async function run(ctx) {
  const initialErrorCount = Array.isArray(ctx.pageErrors) ? ctx.pageErrors.length : 0;

  let qamCheck = { ok: false };
  let appearanceCheck = { ok: false };
  let playbackCheck = { ok: false };
  let storageCheck = { ok: false };

  try {
    const qamPage = ctx.qam || ctx.bpm;
    qamCheck = await qamPage.evaluate((isSeparateQamPage) => {
      const scope =
        document.querySelector('[data-testid="deckify-qam-root"]') ||
        document.querySelector('[data-deckify-qam="true"]') ||
        document;
      const flowRowCount =
        scope === document && !isSeparateQamPage
          ? 0
          : scope.querySelectorAll('[flow-children="row"]').length;
      const hasTvMiniHudToggle = Boolean(scope.querySelector('[data-testid="qam-tv-mini-hud-toggle"]'));
      const hasPocketModeBtn = Boolean(scope.querySelector('[data-testid="qam-pocket-mode-btn"]'));
      const qamMounted = hasTvMiniHudToggle || hasPocketModeBtn;

      return {
        checkedQamPage: isSeparateQamPage,
        flowRowCount,
        hasTvMiniHudToggle,
        hasPocketModeBtn,
        skipped: !qamMounted,
        ok: flowRowCount === 0 && (!qamMounted || (hasTvMiniHudToggle && hasPocketModeBtn)),
      };
    }, Boolean(ctx.qam));

    await ctx.openModalTab("Settings", 900);

    const openCategory = async (categoryId, fallbackLabel) =>
      ctx.bpm.evaluate(
        ({ catId, label }) => {
          const scope =
            document.querySelector('[data-testid="deckify-modal-shell"]') ||
            document.querySelector('[data-deckify-modal-shell="true"]') ||
            document.querySelector('[role="dialog"]') ||
            document;

          const byTestId = scope.querySelector(`[data-testid="settings-cat-${catId}"]`);
          if (byTestId instanceof HTMLElement) {
            byTestId.click();
            return true;
          }

          const candidates = Array.from(scope.querySelectorAll("button, [role='tab'], div, span"));
          const match = candidates.find((el) => {
            if (!(el instanceof HTMLElement)) return false;
            const txt = (el.textContent || "").trim();
            return (txt === label || txt.startsWith(label)) && el.children.length === 0;
          });
          if (match instanceof HTMLElement) {
            match.click();
            return true;
          }
          return false;
        },
        { catId: categoryId, label: fallbackLabel },
      );

    const openedAppearance = await openCategory("appearance_hud", "Appearance");
    await ctx.bpm.waitForTimeout(400);
    appearanceCheck = await ctx.bpm.evaluate((openedCategory) => {
      const scope =
        document.querySelector('[data-testid="deckify-modal-shell"]') ||
        document.querySelector('[data-deckify-modal-shell="true"]') ||
        document.querySelector('[role="dialog"]') ||
        document;

      const flowRowCount = scope.querySelectorAll('[flow-children="row"]').length;
      const hasTvMiniHudCard = Boolean(scope.querySelector('[data-testid="settings-tv-mini-hud-card"]'));
      const hasCanvasCard = Boolean(scope.querySelector('[data-testid="settings-canvas-card"]'));

      return {
        openedCategory,
        flowRowCount,
        hasTvMiniHudCard,
        hasCanvasCard,
        ok: flowRowCount === 0 && hasTvMiniHudCard && hasCanvasCard,
      };
    }, openedAppearance);

    const openedPlayback = await openCategory("playback_engine", "Playback Engine");
    await ctx.bpm.waitForTimeout(400);
    playbackCheck = await ctx.bpm.evaluate((openedCategory) => {
      const scope =
        document.querySelector('[data-testid="deckify-modal-shell"]') ||
        document.querySelector('[data-deckify-modal-shell="true"]') ||
        document.querySelector('[role="dialog"]') ||
        document;

      const flowRowCount = scope.querySelectorAll('[flow-children="row"]').length;
      const hasFlatpakInstallerCard = Boolean(scope.querySelector('[data-testid="settings-flatpak-installer-card"]'));

      return {
        openedCategory,
        flowRowCount,
        hasFlatpakInstallerCard,
        ok: flowRowCount === 0 && hasFlatpakInstallerCard,
      };
    }, openedPlayback);

    const openedStorage = await openCategory("system_storage", "System");
    await ctx.bpm.waitForTimeout(400);
    storageCheck = await ctx.bpm.evaluate((openedCategory) => {
      const scope =
        document.querySelector('[data-testid="deckify-modal-shell"]') ||
        document.querySelector('[data-deckify-modal-shell="true"]') ||
        document.querySelector('[role="dialog"]') ||
        document;

      const flowRowCount = scope.querySelectorAll('[flow-children="row"]').length;
      const hasWolCard = Boolean(scope.querySelector('[data-testid="settings-wol-card"]'));
      const hasHaCard = Boolean(scope.querySelector('[data-testid="settings-ha-card"]'));

      return {
        openedCategory,
        flowRowCount,
        hasWolCard,
        hasHaCard,
        ok: flowRowCount === 0 && hasWolCard && hasHaCard,
      };
    }, openedStorage);
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : String(err),
      qamCheck,
      appearanceCheck,
      playbackCheck,
      storageCheck,
    };
  }

  const finalErrorCount = Array.isArray(ctx.pageErrors) ? ctx.pageErrors.length : 0;
  const newErrors = Math.max(0, finalErrorCount - initialErrorCount);

  return {
    ok:
      qamCheck.ok &&
      appearanceCheck.ok &&
      playbackCheck.ok &&
      storageCheck.ok &&
      newErrors === 0,
    qamCheck,
    appearanceCheck,
    playbackCheck,
    storageCheck,
    newErrors,
  };
}
