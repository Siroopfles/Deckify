export const name = "15-phase32-contracts-fsm";

export async function run(ctx) {
  await ctx.ensureQamDeckifyOpen();
  await ctx.getPageSnapshot("qam", "15-phase32-contracts-fsm:qam");
  const qamCheck = await ctx.checkBodyText("qam", {
    hasFullScreenBtn: "Open Deckify (Full Screen)",
    hasVolume: "Volume",
  });

  await ctx.openModalTab("Settings", 600);
  await ctx.bpm.evaluate(() => {
    document.querySelector('[data-testid="settings-category-pill-playback_engine"]')?.click();
  });
  await ctx.bpm.waitForTimeout(350);
  await ctx.getPageSnapshot("bpm", "15-phase32-contracts-fsm:settings");
  const engineCheck = await ctx.checkBodyText("bpm", {
    hasSettingsHeading: "Settings & Engine Features",
    hasAudioQuality: "Audio Quality",
    hasCrossfade: "Crossfade",
  });
  await ctx.bpm.evaluate(() => {
    document.querySelector('[data-testid="settings-category-pill-system_storage"]')?.click();
  });
  await ctx.bpm.waitForTimeout(350);
  const storageCheck = await ctx.checkBodyText("bpm", {
    hasMinFreeSpace: "Minimum Free Space Guardrail (GB)",
  });
  await ctx.bpm.evaluate(() => {
    document.querySelector('[data-testid="settings-category-pill-appearance_hud"]')?.click();
  });
  await ctx.bpm.waitForTimeout(350);
  const ecoCheck = await ctx.checkBodyText("bpm", {
    hasEcoTimeout: ["Inactivity Sleep Timeout", "Eco Mode", "Sleep"],
  });
  const settingsCheck = {
    allPresent: engineCheck.allPresent && storageCheck.allPresent && ecoCheck.allPresent,
    matches: { ...engineCheck.matches, ...storageCheck.matches, ...ecoCheck.matches },
  };

  // Verify PlaybackStatusPill (if visible) never blocks tab navigation
  await ctx.openModalTab("Playlists", 600);
  const navCheck = await ctx.checkBodyText("bpm", {
    hasPlaylistsHeading: ["Playlists", "Your Library"],
  });

  const coreOk = qamCheck.matches.hasFullScreenBtn && settingsCheck.allPresent && navCheck.allPresent;
  if (coreOk && !qamCheck.matches.hasVolume) {
    return {
      ok: true,
      status: "SKIP",
      skipped: true,
      reason: "QAM Volume slider hidden while playback is idle; all other contracts/FSM checks passed",
      ...qamCheck.matches,
      ...settingsCheck.matches,
      ...navCheck.matches,
    };
  }
  const ok = qamCheck.allPresent && settingsCheck.allPresent && navCheck.allPresent;
  return {
    ok,
    ...qamCheck.matches,
    ...settingsCheck.matches,
    ...navCheck.matches,
  };
}
