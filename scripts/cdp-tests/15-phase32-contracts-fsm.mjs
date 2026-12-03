export const name = "15-phase32-contracts-fsm";

export async function run(ctx) {
  await ctx.ensureQamDeckifyOpen();
  const qamCheck = await ctx.checkBodyText("qam", {
    hasFullScreenBtn: "Open Deckify (Full Screen)",
    hasVolume: "Volume",
  });

  await ctx.openModalTab("Settings", 600);
  const settingsCheck = await ctx.checkBodyText("bpm", {
    hasSettingsHeading: "Settings & Engine Features",
    hasEcoTimeout: "Inactivity Sleep Timeout",
    hasMinFreeSpace: "Minimum Free Space Guardrail (GB)",
    hasAudioQuality: "Audio Quality",
    hasCrossfade: "Crossfade",
  });

  // Verify PlaybackStatusPill (if visible) never blocks tab navigation
  await ctx.openModalTab("Playlists", 600);
  const navCheck = await ctx.checkBodyText("bpm", {
    hasPlaylistsHeading: ["Playlists", "Your Library"],
  });

  const ok = qamCheck.allPresent && settingsCheck.allPresent && navCheck.allPresent;
  return {
    ok,
    ...qamCheck.matches,
    ...settingsCheck.matches,
    ...navCheck.matches,
  };
}
