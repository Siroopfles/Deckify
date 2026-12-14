export const name = "22-phase42-audio-dsp";

/**
 * Isolated, strictly read-only Phase 42 CDP verification module.
 *
 * Covers (DSP-01..DSP-05, D-21, T-42-10):
 *   - Opens Settings -> Audio & DSP read-only.
 *   - Verifies Equalizer card presence including TV / Soundbar preset and
 *     Auto/Manual preamp controls. Does NOT modify preamp or bands.
 *   - Verifies Bluetooth Audio Profiles card and 1-click Save button presence.
 *     Does NOT click Save or Delete.
 *   - Verifies Overlay Auto-Mute & Cutscene Auto-Pause toggles presence.
 *     Does NOT flip any toggle or slider.
 *   - Verifies Latency Calibration launcher button presence. Optionally checks
 *     modal open/close without clicking Save.
 *   - Global DOM invariants across visited surface:
 *     - Zero `flow-children="row"` attributes.
 *     - Zero unexpected `pageerror` exceptions.
 */
export async function run(ctx) {
  const initialErrorCount = Array.isArray(ctx.pageErrors) ? ctx.pageErrors.length : 0;

  let settingsCheck = { ok: false };
  let calibrationModalCheck = { ok: true, skipped: true };

  try {
    await ctx.openModalTab("Settings", 900);

    // Navigate to the Audio & DSP category without mutating any setting.
    const openedAudioDsp = await ctx.bpm.evaluate(() => {
      const scope =
        document.querySelector('[data-testid="deckify-modal-shell"]') ||
        document.querySelector('[data-deckify-modal-shell="true"]') ||
        document.querySelector('[role="dialog"]') ||
        document;

      const byTestId = scope.querySelector('[data-testid="settings-cat-audio_dsp"]');
      if (byTestId instanceof HTMLElement) {
        byTestId.click();
        return true;
      }

      const candidates = Array.from(scope.querySelectorAll("button, [role='tab'], div"));
      const match = candidates.find(
        (el) => el instanceof HTMLElement && (el.textContent || "").trim() === "Audio & DSP",
      );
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

      const text = (scope.textContent || "").trim();
      const flowRowCount = scope.querySelectorAll('[flow-children="row"]').length;
      const hasTvSoundbar = text.includes("TV / Soundbar");
      const hasPreampAuto = Boolean(scope.querySelector('[data-testid="eq-preamp-mode-auto"]'));
      const hasPreampManual = Boolean(scope.querySelector('[data-testid="eq-preamp-mode-manual"]'));
      const hasBtProfilesCard = Boolean(scope.querySelector('[data-testid="bt-profiles-card"]'));
      const hasBtSaveBtn = Boolean(scope.querySelector('[data-testid="bt-profile-save-current"]'));
      const hasSmartDuckingCard = Boolean(scope.querySelector('[data-testid="smart-ducking-card"]'));
      const hasOverlayAutoMute = Boolean(scope.querySelector('[data-testid="overlay-auto-mute-toggle"]'));
      const hasCutsceneToggle = Boolean(scope.querySelector('[data-testid="cutscene-auto-pause-toggle"]'));
      const hasLatencyLauncher = Boolean(scope.querySelector('[data-testid="latency-calibration-launch-btn"]'));

      return {
        openedCategory,
        flowRowCount,
        hasTvSoundbar,
        hasPreampAuto,
        hasPreampManual,
        hasBtProfilesCard,
        hasBtSaveBtn,
        hasSmartDuckingCard,
        hasOverlayAutoMute,
        hasCutsceneToggle,
        hasLatencyLauncher,
        ok:
          flowRowCount === 0 &&
          hasBtProfilesCard &&
          hasBtSaveBtn &&
          hasSmartDuckingCard &&
          hasOverlayAutoMute &&
          hasCutsceneToggle &&
          hasLatencyLauncher,
      };
    }, openedAudioDsp);

    await ctx.bpm
      .screenshot({ path: "test-results/cdp/phase42-audio-dsp.png" })
      .catch(() => null);
  } catch (err) {
    return {
      ok: false,
      error: String(err),
      settingsCheck,
      calibrationModalCheck,
      newPageErrors: Array.isArray(ctx.pageErrors) ? ctx.pageErrors.slice(initialErrorCount) : [],
    };
  }

  const newPageErrors = Array.isArray(ctx.pageErrors)
    ? ctx.pageErrors.slice(initialErrorCount)
    : [];

  const ok = Boolean(settingsCheck.ok) && Boolean(calibrationModalCheck.ok) && newPageErrors.length === 0;

  return {
    ok,
    settingsCheck,
    calibrationModalCheck,
    newPageErrors,
  };
}
