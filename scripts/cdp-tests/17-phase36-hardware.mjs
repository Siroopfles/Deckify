export const name = "17-phase36-hardware";

export async function run(ctx) {
  // 1. Verify QAM TV layout override controls (and optional Offline Sync Queue if visible)
  await ctx.ensureQamDeckifyOpen();
  const qamCheck = await ctx.qam.evaluate(() => {
    const tvOverride = document.querySelector('[data-testid="qam-tv-layout-override"]');
    const autoBtn = document.querySelector('[data-testid="qam-tv-override-auto"]');
    const tvBtn = document.querySelector('[data-testid="qam-tv-override-tv"]');
    const handheldBtn = document.querySelector('[data-testid="qam-tv-override-handheld"]');
    const outbox = document.querySelector('[data-testid="qam-offline-outbox"]');
    return {
      hasTvOverride: Boolean(tvOverride && autoBtn && tvBtn && handheldBtn),
      hasOutboxSection: Boolean(outbox),
      ok: Boolean(tvOverride && autoBtn && tvBtn && handheldBtn),
    };
  });
  await ctx.qam.screenshot({ path: "test-results/cdp/phase36-qam.png" }).catch(() => null);

  // 2. Open Full-Screen Modal Settings tab -> System & Storage and inspect Phase 36 controls
  await ctx.openModalTab("Settings", 900);
  await ctx.bpm.evaluate(() => {
    document.querySelector('[data-testid="settings-category-pill-system_storage"]')?.click();
  });
  await ctx.bpm.waitForTimeout(350);
  const settingsCheck = await ctx.bpm.evaluate(() => {
    const shell = document.querySelector('[data-testid="deckify-modal-shell"]');
    const tvToggleBtn = document.querySelector('[data-testid="modal-tv-toggle-btn"]');
    const bodyText = document.body.innerText || "";
    const hasCacheQuota =
      bodyText.includes("Disk Cache Quota") || bodyText.includes("Clear Cache");
    const hasBackupControls =
      bodyText.includes("Plugin Backups") || bodyText.includes("~/Downloads");
    const hasOfflineQueue = bodyText.includes("Offline Sync Queue");
    const hasDesktopChords = bodyText.includes("Enable Chords in Desktop Mode");
    return {
      hasShell: Boolean(shell),
      activeTab: shell?.getAttribute("data-active-tab") || null,
      tvMode: shell?.getAttribute("data-tv-mode") || null,
      hasTvToggleBtn: Boolean(tvToggleBtn),
      hasCacheQuota,
      hasBackupControls,
      hasOfflineQueue,
      hasDesktopChords,
      ok: Boolean(shell) && hasCacheQuota && hasBackupControls && hasOfflineQueue,
    };
  });
  await ctx.bpm.screenshot({ path: "test-results/cdp/phase36-settings.png" }).catch(() => null);

  const ok = qamCheck.ok && settingsCheck.ok;
  return {
    ok,
    qamCheck,
    settingsCheck,
  };
}
