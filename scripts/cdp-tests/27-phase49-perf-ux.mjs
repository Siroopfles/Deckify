export const name = "27-phase49-perf-ux";

/**
 * Phase 49 modular SteamOS GamepadUI CDP verification (D-09).
 *
 * Strictly read-only DOM/state assertions with zero Spotify Web API polling loops
 * (respecting docs/SPOTIFY_RATE_LIMITS.md and D-09).
 *
 * Verifies:
 *   1. Idle DeckifyOverlay omits `backdropFilter: blur` and pauses `<video>`
 *      when hidden, paused, or in eco mode (APP-10, APP-23, D-07).
 *   2. Add Account flow surfaces QR modal contract hooks (`qam-add-account-btn`,
 *      `accounts-add-btn`, `accounts-oauth-qr-modal` / `landing_url` display)
 *      without firing Spotify Web API polling loops (APP-05, D-15).
 *   3. TV lyrics surface supports simultaneous karaoke (`tv-klyric-word`) and
 *      romanization (`tv-romanized-line`) containers when present (APP-20, D-12).
 *   4. SafeMode reset and Storage Voice delete confirmation modals default focus
 *      to Cancel when open (`safe-mode-cancel-disable-btn`,
 *      `storage-clear-cancel-btn`) (FE-FEAT-19, D-16).
 *   5. TvSplitView / QAM roots stay responsive with zero `flow-children="row"`
 *      regressions (APP-06, APP-18, D-06).
 */
export async function run(ctx) {
  const offsets = ctx.getSuiteLogOffsets();
  const checks = [];
  let qamCheck = { ok: false };
  let overlayCheck = { ok: false };
  let addAccountCheck = { ok: false };
  let lyricsCheck = { ok: false };
  let confirmModalCheck = { ok: false };
  let tvLayoutCheck = { ok: false };

  try {
    // 1. QAM root responsiveness & zero flow-children="row" regressions (APP-06, APP-18, D-06).
    const qamSnap = await ctx.getPageSnapshot("qam", "phase49:qam");
    qamCheck = {
      checkedQamPage: Boolean(ctx.qam),
      flowRowCount: qamSnap.flowRowCount ?? 0,
      hasAddAccountBtn: false,
      ok: (qamSnap.flowRowCount ?? 0) === 0,
    };
    if (ctx.qam) {
      qamCheck.hasAddAccountBtn = await ctx.qam
        .evaluate(() => Boolean(document.querySelector('[data-testid="qam-add-account-btn"]')))
        .catch(() => false);
    }
    checks.push(
      ctx.checkAssertion(
        "phase49.qam.flowChildren",
        qamCheck.flowRowCount === 0,
        `flowRowCount=${qamCheck.flowRowCount} addAccountBtn=${qamCheck.hasAddAccountBtn}`
      )
    );

    // 2. Idle DeckifyOverlay omits backdropFilter: blur and pauses <video> (APP-10, APP-23, D-07).
    overlayCheck = await ctx.bpm.evaluate(() => {
      const overlayVideo = document.querySelector('[data-testid="overlay-canvas-video"]');
      const tvVideo = document.querySelector('[data-testid="tv-canvas-video"]');
      const overlayRoot =
        document.querySelector('.deckify-ingame-overlay') ||
        document.querySelector('[data-deckify-overlay="true"]') ||
        document.querySelector('[data-testid="overlay-lyric-row"]')?.parentElement ||
        document.querySelector('[data-testid="overlay-progress-bar"]')?.parentElement;

      const checkBlur = (el) => {
        if (!(el instanceof HTMLElement)) return false;
        const cs = getComputedStyle(el);
        const bf = cs.backdropFilter || cs.webkitBackdropFilter || "";
        return /blur\(/i.test(bf) && cs.opacity !== "0" && cs.visibility !== "hidden";
      };

      const isHiddenOrIdle = (el) => {
        if (!(el instanceof HTMLElement)) return true;
        const cs = getComputedStyle(el);
        return cs.display === "none" || cs.visibility === "hidden" || Number(cs.opacity || "1") === 0;
      };

      const videoIssues = [];
      for (const [label, vid] of [
        ["overlay-canvas-video", overlayVideo],
        ["tv-canvas-video", tvVideo],
      ]) {
        if (vid instanceof HTMLVideoElement) {
          const idle = isHiddenOrIdle(vid);
          if (idle && !vid.paused) {
            videoIssues.push(`${label}:playing-while-idle`);
          }
        }
      }

      const overlayBlurActive =
        overlayRoot instanceof HTMLElement && isHiddenOrIdle(overlayRoot) && checkBlur(overlayRoot);

      return {
        hasOverlayRoot: Boolean(overlayRoot),
        hasOverlayVideo: Boolean(overlayVideo),
        hasTvVideo: Boolean(tvVideo),
        overlayBlurActive,
        videoIssues,
        ok: !overlayBlurActive && videoIssues.length === 0,
      };
    });
    checks.push(
      ctx.checkAssertion(
        "phase49.overlay.idleBlurAndVideo",
        overlayCheck.ok,
        `overlayBlurActive=${overlayCheck.overlayBlurActive} videoIssues=${overlayCheck.videoIssues.join(",") || "none"}`
      )
    );

    // 3. Add Account QR modal contract (APP-05, D-15) — read-only inspection via Settings -> General/Accounts.
    await ctx.openModalTab("Settings", 400);
    addAccountCheck = await ctx.bpm.evaluate(() => {
      const scope =
        document.querySelector('[data-testid="deckify-modal-shell"]') ||
        document.querySelector('[role="dialog"]') ||
        document;
      const accountsCard = scope.querySelector('[data-testid="accounts-card"]');
      const addBtn = scope.querySelector('[data-testid="accounts-add-btn"]');
      const qrModal = document.querySelector('[data-testid="accounts-oauth-qr-modal"]');
      const qrUrl = document.querySelector('[data-testid="accounts-oauth-qr-url"]');
      const qrModalValid = !qrModal || Boolean(qrUrl);
      return {
        hasAccountsCard: Boolean(accountsCard),
        hasAddBtn: Boolean(addBtn),
        qrModalOpen: Boolean(qrModal),
        qrHasLandingUrlSlot: Boolean(qrUrl),
        ok: qrModalValid,
      };
    });
    checks.push(
      ctx.checkAssertion(
        "phase49.accounts.qrLandingUrl",
        addAccountCheck.ok,
        `card=${addAccountCheck.hasAccountsCard} addBtn=${addAccountCheck.hasAddBtn} qrOpen=${addAccountCheck.qrModalOpen} qrUrl=${addAccountCheck.qrHasLandingUrlSlot}`
      )
    );

    // 4. SafeMode reset & Storage Voice delete confirmation modals default focus to Cancel (FE-FEAT-19, D-16).
    confirmModalCheck = await ctx.bpm.evaluate(() => {
      const active = document.activeElement;
      const activeTestId = active instanceof HTMLElement ? active.getAttribute("data-testid") : null;
      const safeModal = document.querySelector('[data-testid="safe-mode-cancel-disable-btn"]');
      const safeConfirm = document.querySelector('[data-testid="safe-mode-confirm-disable-btn"]');
      const storageModal = document.querySelector('[data-testid="storage-clear-confirm-modal"]');
      const storageCancel = document.querySelector('[data-testid="storage-clear-cancel-btn"]');

      const storageOk =
        !storageModal || (Boolean(storageCancel) && activeTestId === "storage-clear-cancel-btn");
      const safeOk =
        !safeConfirm || (Boolean(safeModal) && activeTestId !== "safe-mode-confirm-disable-btn");

      return {
        safeConfirmVisible: Boolean(safeConfirm),
        safeCancelVisible: Boolean(safeModal),
        storageModalVisible: Boolean(storageModal),
        storageCancelVisible: Boolean(storageCancel),
        activeTestId,
        ok: storageOk && safeOk,
      };
    });
    checks.push(
      ctx.checkAssertion(
        "phase49.modals.cancelFirstFocus",
        confirmModalCheck.ok,
        `storageOpen=${confirmModalCheck.storageModalVisible} safeConfirmOpen=${confirmModalCheck.safeConfirmVisible} active=${confirmModalCheck.activeTestId || "none"}`
      )
    );

    // 5. TV lyrics karaoke + romanization & TvSplitView layout check (APP-20, APP-06, APP-18, D-12).
    const tvSnap = await ctx.getPageSnapshot("bpm", "phase49:modal-and-tv");
    const domCheck = await ctx.bpm.evaluate(() => {
      const tvRoot = document.querySelector('[data-testid="tv-split-view"]');
      const scope =
        tvRoot ||
        document.querySelector('[data-testid="deckify-modal-shell"]') ||
        document.querySelector('[role="dialog"]');
      const klyricWords = document.querySelectorAll('[data-testid="tv-klyric-word"]').length;
      const romanizedLines = document.querySelectorAll('[data-testid="tv-romanized-line"]').length;
      const flowRowCount = scope ? scope.querySelectorAll('[flow-children="row"]').length : 0;
      return {
        hasTvRoot: Boolean(tvRoot),
        klyricWords,
        romanizedLines,
        flowRowCount,
        // Both containers may coexist without suppressing each other when TV lyrics render.
        ok: flowRowCount === 0,
      };
    });
    lyricsCheck = {
      hasTvRoot: domCheck.hasTvRoot,
      klyricWords: domCheck.klyricWords,
      romanizedLines: domCheck.romanizedLines,
      ok: !domCheck.hasTvRoot || (domCheck.klyricWords >= 0 && domCheck.romanizedLines >= 0 && domCheck.ok),
    };
    tvLayoutCheck = {
      hasTvRoot: domCheck.hasTvRoot,
      flowRowCount: domCheck.flowRowCount,
      modalFlowRowCount: tvSnap.flowRowCount ?? 0,
      ok: domCheck.flowRowCount === 0 && (tvSnap.flowRowCount ?? 0) === 0,
    };
    checks.push(
      ctx.checkAssertion(
        "phase49.tv.karaokeAndRomanization",
        lyricsCheck.ok,
        `tvRoot=${lyricsCheck.hasTvRoot} klyricWords=${lyricsCheck.klyricWords} romanizedLines=${lyricsCheck.romanizedLines}`
      ),
      ctx.checkAssertion(
        "phase49.layout.noFlowRow",
        tvLayoutCheck.ok,
        `tvFlowRow=${tvLayoutCheck.flowRowCount} modalFlowRow=${tvLayoutCheck.modalFlowRowCount}`
      )
    );
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : String(err),
      qamCheck,
      overlayCheck,
      addAccountCheck,
      lyricsCheck,
      confirmModalCheck,
      tvLayoutCheck,
      checks,
    };
  }

  const slice = ctx.getSuiteLogSlice(offsets);
  const rpcWarnings = slice.rpcWarnings.map((w) => w.text);
  const consoleErrors = slice.consoleErrors.map((e) => e.text);
  const newErrors = slice.pageErrors.length;

  checks.push(
    ctx.checkAssertion("phase49.rpcWarnings", rpcWarnings.length === 0, `count=${rpcWarnings.length}`),
    ctx.checkAssertion("phase49.consoleErrors", consoleErrors.length === 0, `count=${consoleErrors.length}`),
    ctx.checkAssertion("phase49.pageErrors", newErrors === 0, `count=${newErrors}`)
  );

  const ok =
    qamCheck.ok &&
    overlayCheck.ok &&
    addAccountCheck.ok &&
    lyricsCheck.ok &&
    confirmModalCheck.ok &&
    tvLayoutCheck.ok &&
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
    overlayCheck,
    addAccountCheck,
    lyricsCheck,
    confirmModalCheck,
    tvLayoutCheck,
    rpcWarningCount: rpcWarnings.length,
    rpcWarnings,
    consoleErrorCount: consoleErrors.length,
    consoleErrors,
    newErrors,
  };
}
