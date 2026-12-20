export const name = "25-phase45-safe-mode-layout";

/**
 * Isolated, strictly read-only Phase 45 CDP verification module.
 *
 * Covers (SAFE-01, SAFE-02, LIVE-01, D-07, D-08):
 *   - Checks QAM quarantine banner read-only (present only when quarantined
 *     modules exist, absent when healthy) without mutating feature state.
 *   - Opens Settings -> System & Storage read-only and verifies:
 *     - `[data-testid="safe-mode-recovery-card"]` renders cleanly.
 *     - `[data-testid="backup-mode-toggle"]` renders both Full Profile and
 *       Layout & Device Profile options with `flow-children="horizontal"`.
 *   - Never triggers Safe Mode disable/restore, backup writes/restores,
 *     Flatpak installs, or destructive playlist cleanup.
 *   - Emits explicit `SKIP` results with clear reasons (D-08) for hardware-,
 *     service-dependent, or destructive checks.
 *   - Global DOM invariants across visited surfaces:
 *     - Zero `flow-children="row"` attributes.
 *     - Zero new `pageerror` exceptions.
 */
export async function run(ctx) {
  const initialErrorCount = Array.isArray(ctx.pageErrors) ? ctx.pageErrors.length : 0;

  let qamCheck = { ok: false };
  let storageCheck = { ok: false };

  const skippedChecks = {
    microphone: {
      status: "SKIP",
      reason: "Hardware microphone capture (Voice Search) requires a live physical mic and is kept read-only (D-08).",
    },
    bluetoothHeadset: {
      status: "SKIP",
      reason: "Bluetooth headset audio profile switching requires a paired physical BT headset (D-08).",
    },
    flatpakInstaller: {
      status: "SKIP",
      reason: "Flatpak com.spotify.Client installer execution mutates host packages and is skipped in read-only verification (D-08).",
    },
    playlistCleaner: {
      status: "SKIP",
      reason: "Destructive playlist duplicate/dead-track cleaner mutation is skipped in read-only verification (D-08).",
    },
  };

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
      const banner = scope.querySelector('[data-testid="qam-quarantine-banner"]');
      const hasBanner = Boolean(banner);
      const hasBannerAction = Boolean(scope.querySelector('[data-testid="qam-quarantine-action-btn"]'));

      return {
        checkedQamPage: isSeparateQamPage,
        flowRowCount,
        hasQuarantineBanner: hasBanner,
        hasQuarantineBannerAction: hasBannerAction,
        bannerValid: !hasBanner || hasBannerAction,
        ok: flowRowCount === 0 && (!hasBanner || hasBannerAction),
      };
    }, Boolean(ctx.qam));

    await ctx.openModalTab("Settings", 900);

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
      const safeModeCard = scope.querySelector('[data-testid="safe-mode-recovery-card"]');
      const backupModeToggle = scope.querySelector('[data-testid="backup-mode-toggle"]');
      const backupModeFullBtn = scope.querySelector('[data-testid="backup-mode-full-btn"]');
      const backupModeLayoutBtn = scope.querySelector('[data-testid="backup-mode-layout-btn"]');

      const hasSafeModeCard = Boolean(safeModeCard);
      const hasBackupModeToggle = Boolean(backupModeToggle);
      const toggleFlowDirection = backupModeToggle ? backupModeToggle.getAttribute("flow-children") : null;
      const toggleStyle = backupModeToggle ? window.getComputedStyle(backupModeToggle) : null;
      // Note: @decky/ui <Focusable flow-children="horizontal"> consumes the prop in Steam CEF
      // and may omit the literal DOM attribute while rendering a horizontal flex row.
      const toggleIsHorizontal =
        Boolean(backupModeToggle) &&
        toggleFlowDirection !== "row" &&
        (toggleFlowDirection === "horizontal" ||
          (toggleStyle?.display === "flex" && toggleStyle?.flexDirection === "row"));
      const hasBothBackupModes = Boolean(backupModeFullBtn) && Boolean(backupModeLayoutBtn);

      return {
        openedCategory,
        flowRowCount,
        hasSafeModeCard,
        hasBackupModeToggle,
        toggleFlowDirection,
        toggleIsHorizontal,
        hasBothBackupModes,
        ok:
          flowRowCount === 0 &&
          hasSafeModeCard &&
          hasBackupModeToggle &&
          toggleIsHorizontal &&
          hasBothBackupModes,
      };
    }, openedStorage);
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : String(err),
      qamCheck,
      storageCheck,
      skippedChecks,
    };
  }

  const finalErrorCount = Array.isArray(ctx.pageErrors) ? ctx.pageErrors.length : 0;
  const newErrors = Math.max(0, finalErrorCount - initialErrorCount);

  return {
    ok: qamCheck.ok && storageCheck.ok && newErrors === 0,
    qamCheck,
    storageCheck,
    skippedChecks,
    newErrors,
  };
}
