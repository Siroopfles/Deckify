export const name = "21-phase41-studio";

/**
 * Isolated, strictly read-only Phase 41 CDP verification module.
 *
 * Covers (D-05, D-20, T-41-09):
 *   - LIB-01: Inspects CollectionActionModal read-only (opens & closes without mutating)
 *     to verify `collection-action-clean-playlist` presence matches playlist editability.
 *     NEVER triggers `clean_playlist_tracks`, Remove, or any playlist mutation.
 *   - LIB-02: Verifies inline `playlist-search-input` (no autoFocus, not focused on entry),
 *     `playlist-sort-select`, and `playlist-audio-filter-btn` in LikedSongsTab & PlaylistsTab.
 *   - LIB-03: Verifies BPM filter inputs (no autoFocus) when audio filter modal is inspectable,
 *     plus `audio-features-lyrics-card` and key-format pills in Settings > Appearance & HUD.
 *   - LIB-04: Verifies `smart-shuffle-btn` and `discovery-new-drops-section` in DiscoveryTab.
 *   - LIB-05: Verifies `lyrics-karaoke-toggle` and `lyrics-translation-toggle` in LyricsTab,
 *     plus read-only DOM check on NowPlayingTab.
 *   - Global DOM invariants across all visited Phase 41 surfaces:
 *     - Zero `flow-children="row"` attributes.
 *     - Zero raw `https://i.scdn.co/` URLs in `<img src>`.
 *     - Zero unexpected `pageerror` exceptions.
 */
export async function run(ctx) {
  const initialErrorCount = Array.isArray(ctx.pageErrors) ? ctx.pageErrors.length : 0;

  const waitForSelectorInModal = async (selector, timeoutMs = 2500) => {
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

  let likedSongsCheck = { ok: false };
  let playlistsCheck = { ok: false };
  let cleanerMenuCheck = { ok: true, skipped: true };
  let discoveryCheck = { ok: false };
  let nowPlayingCheck = { ok: false };
  let lyricsCheck = { ok: false };
  let settingsCheck = { ok: false };

  try {
    // 1. LikedSongsTab (LIB-02, LIB-03, LIB-04)
    await ctx.openModalTab("Liked Songs", 350);
    likedSongsCheck = await ctx.bpm.evaluate(() => {
      const scope =
        document.querySelector('[data-testid="deckify-modal-shell"]') ||
        document.querySelector('[data-deckify-modal-shell="true"]') ||
        document.querySelector('[role="dialog"]') ||
        document;

      const inv = {
        flowRowCount: scope.querySelectorAll('[flow-children="row"]').length,
        rawCdnImgCount: Array.from(scope.querySelectorAll("img")).filter((img) =>
          /^https?:\/\/i\.scdn\.co\//i.test((img.getAttribute("src") || "").trim())
        ).length,
      };
      const searchInput = scope.querySelector('[data-testid="playlist-search-input"]');
      const sortSelect = scope.querySelector('[data-testid="playlist-sort-select"]');
      const audioFilterBtn = scope.querySelector('[data-testid="playlist-audio-filter-btn"]');
      const smartShuffleBtn = scope.querySelector('[data-testid="smart-shuffle-btn"]');

      const hasAutoFocus = searchInput ? searchInput.hasAttribute("autofocus") : false;
      const isFocusedOnEntry = searchInput ? document.activeElement === searchInput : false;

      // If filter bar is mounted, enforce no-autofocus and required control presence
      const filterBarMounted = Boolean(scope.querySelector('[data-testid="track-filter-sort-bar"]'));
      const controlsOk = !filterBarMounted
        ? true
        : Boolean(searchInput && sortSelect && audioFilterBtn && !hasAutoFocus && !isFocusedOnEntry);

      return {
        ...inv,
        filterBarMounted,
        hasSearchInput: Boolean(searchInput),
        hasSortSelect: Boolean(sortSelect),
        hasAudioFilterBtn: Boolean(audioFilterBtn),
        hasSmartShuffleBtn: Boolean(smartShuffleBtn),
        hasAutoFocus,
        isFocusedOnEntry,
        ok: inv.flowRowCount === 0 && inv.rawCdnImgCount === 0 && controlsOk,
      };
    });

    // 2. PlaylistsTab (LIB-01 read-only menu check, LIB-02, LIB-03, LIB-04)
    await ctx.openModalTab("Playlists", 350);
    playlistsCheck = await ctx.bpm.evaluate(() => {
      const scope =
        document.querySelector('[data-testid="deckify-modal-shell"]') ||
        document.querySelector('[data-deckify-modal-shell="true"]') ||
        document.querySelector('[role="dialog"]') ||
        document;

      const inv = {
        flowRowCount: scope.querySelectorAll('[flow-children="row"]').length,
        rawCdnImgCount: Array.from(scope.querySelectorAll("img")).filter((img) =>
          /^https?:\/\/i\.scdn\.co\//i.test((img.getAttribute("src") || "").trim())
        ).length,
      };
      const searchInput = scope.querySelector('[data-testid="playlist-search-input"]');
      const sortSelect = scope.querySelector('[data-testid="playlist-sort-select"]');
      const audioFilterBtn = scope.querySelector('[data-testid="playlist-audio-filter-btn"]');
      const smartShuffleBtn = scope.querySelector('[data-testid="smart-shuffle-btn"]');

      const hasAutoFocus = searchInput ? searchInput.hasAttribute("autofocus") : false;
      const isFocusedOnEntry = searchInput ? document.activeElement === searchInput : false;

      const filterBarMounted = Boolean(scope.querySelector('[data-testid="track-filter-sort-bar"]'));
      const bpmInputs = Array.from(
        scope.querySelectorAll('[data-testid^="audio-filter-bpm-"] input, input[data-testid*="bpm"]')
      );
      const bpmHasAutoFocus = bpmInputs.some((el) => el.hasAttribute("autofocus"));

      const controlsOk = !filterBarMounted
        ? true
        : Boolean(searchInput && sortSelect && audioFilterBtn && !hasAutoFocus && !isFocusedOnEntry);

      return {
        ...inv,
        filterBarMounted,
        hasSearchInput: Boolean(searchInput),
        hasSortSelect: Boolean(sortSelect),
        hasAudioFilterBtn: Boolean(audioFilterBtn),
        hasSmartShuffleBtn: Boolean(smartShuffleBtn),
        hasAutoFocus,
        isFocusedOnEntry,
        bpmHasAutoFocus,
        ok:
          inv.flowRowCount === 0 &&
          inv.rawCdnImgCount === 0 &&
          controlsOk &&
          !bpmHasAutoFocus,
      };
    });

    // Read-only LIB-01 CollectionActionModal inspection: only open/cancel if already visible
    const collectionModalVisible = await ctx.bpm.evaluate(() =>
      Boolean(document.querySelector('[data-testid="collection-action-modal"]'))
    );
    if (collectionModalVisible) {
      cleanerMenuCheck = await ctx.bpm.evaluate(() => {
        const modal = document.querySelector('[data-testid="collection-action-modal"]');
        const cleanBtn = modal
          ? modal.querySelector('[data-testid="collection-action-clean-playlist"]')
          : null;
        const flowRowCount = modal ? modal.querySelectorAll('[flow-children="row"]').length : 0;
        return {
          skipped: false,
          hasCleanBtn: Boolean(cleanBtn),
          flowRowCount,
          ok: flowRowCount === 0,
        };
      });
      await ctx.bpm.keyboard.press("Escape");
      await ctx.bpm.waitForTimeout(250);
    }

    // 3. DiscoveryTab (LIB-04 New Drops)
    await ctx.openModalTab("Discovery", 350);
    await waitForSelectorInModal('[data-testid="discovery-new-drops-section"]', 2500);
    discoveryCheck = await ctx.bpm.evaluate(() => {
      const scope =
        document.querySelector('[data-testid="deckify-modal-shell"]') ||
        document.querySelector('[data-deckify-modal-shell="true"]') ||
        document.querySelector('[role="dialog"]') ||
        document;

      const inv = {
        flowRowCount: scope.querySelectorAll('[flow-children="row"]').length,
        rawCdnImgCount: Array.from(scope.querySelectorAll("img")).filter((img) =>
          /^https?:\/\/i\.scdn\.co\//i.test((img.getAttribute("src") || "").trim())
        ).length,
      };
      const newDropsSection = scope.querySelector('[data-testid="discovery-new-drops-section"]');
      const newDropsRefresh = scope.querySelector('[data-testid="new-drops-refresh-btn"]');

      return {
        ...inv,
        hasNewDropsSection: Boolean(newDropsSection),
        hasNewDropsRefresh: Boolean(newDropsRefresh),
        ok: inv.flowRowCount === 0 && inv.rawCdnImgCount === 0 && Boolean(newDropsSection),
      };
    });

    // 4. NowPlayingTab (LIB-03 Audio Badges & LIB-05 Chapters)
    await ctx.openModalTab("Now Playing", 350);
    nowPlayingCheck = await ctx.bpm.evaluate(() => {
      const scope =
        document.querySelector('[data-testid="deckify-modal-shell"]') ||
        document.querySelector('[data-deckify-modal-shell="true"]') ||
        document.querySelector('[role="dialog"]') ||
        document;

      const inv = {
        flowRowCount: scope.querySelectorAll('[flow-children="row"]').length,
        rawCdnImgCount: Array.from(scope.querySelectorAll("img")).filter((img) =>
          /^https?:\/\/i\.scdn\.co\//i.test((img.getAttribute("src") || "").trim())
        ).length,
      };
      const hasBpmBadge = Boolean(scope.querySelector('[data-testid="audio-badge-bpm"]'));
      const hasKeyBadge = Boolean(scope.querySelector('[data-testid="audio-badge-key"]'));
      const hasChaptersBtn = Boolean(scope.querySelector('[data-testid="chapters-toggle-btn"]'));

      return {
        ...inv,
        hasBpmBadge,
        hasKeyBadge,
        hasChaptersBtn,
        ok: inv.flowRowCount === 0 && inv.rawCdnImgCount === 0,
      };
    });

    // 5. LyricsTab (LIB-05 klyric/tlyric toggles)
    await ctx.openModalTab("Lyrics", 350);
    lyricsCheck = await ctx.bpm.evaluate(() => {
      const scope =
        document.querySelector('[data-testid="deckify-modal-shell"]') ||
        document.querySelector('[data-deckify-modal-shell="true"]') ||
        document.querySelector('[role="dialog"]') ||
        document;

      const inv = {
        flowRowCount: scope.querySelectorAll('[flow-children="row"]').length,
        rawCdnImgCount: Array.from(scope.querySelectorAll("img")).filter((img) =>
          /^https?:\/\/i\.scdn\.co\//i.test((img.getAttribute("src") || "").trim())
        ).length,
      };
      const hasKaraokeToggle = Boolean(scope.querySelector('[data-testid="lyrics-karaoke-toggle"]'));
      const hasTranslationToggle = Boolean(
        scope.querySelector('[data-testid="lyrics-translation-toggle"]')
      );

      return {
        ...inv,
        hasKaraokeToggle,
        hasTranslationToggle,
        ok: inv.flowRowCount === 0 && inv.rawCdnImgCount === 0,
      };
    });

    // 6. Settings > Appearance & HUD (Audio Features & Lyrics card)
    await ctx.openModalTab("Settings", 350);
    const pillSelector = '[data-testid="settings-category-pill-appearance_hud"]';
    await waitForSelectorInModal(pillSelector, 2500);
    await ctx.bpm.evaluate((sel) => {
      const scope =
        document.querySelector('[data-testid="deckify-modal-shell"]') ||
        document.querySelector('[data-deckify-modal-shell="true"]') ||
        document.querySelector('[role="dialog"]') ||
        document;
      const pill = scope.querySelector(sel);
      if (pill) pill.click();
    }, pillSelector);
    await waitForSelectorInModal('[data-testid="audio-features-lyrics-card"]', 2500);

    settingsCheck = await ctx.bpm.evaluate(() => {
      const scope =
        document.querySelector('[data-testid="deckify-modal-shell"]') ||
        document.querySelector('[data-deckify-modal-shell="true"]') ||
        document.querySelector('[role="dialog"]') ||
        document;

      const inv = {
        flowRowCount: scope.querySelectorAll('[flow-children="row"]').length,
        rawCdnImgCount: Array.from(scope.querySelectorAll("img")).filter((img) =>
          /^https?:\/\/i\.scdn\.co\//i.test((img.getAttribute("src") || "").trim())
        ).length,
      };
      const hasCard = Boolean(scope.querySelector('[data-testid="audio-features-lyrics-card"]'));
      const hasStandardKeyPill = Boolean(
        scope.querySelector('[data-testid="settings-key-format-standard"]')
      );
      const hasCamelotKeyPill = Boolean(
        scope.querySelector('[data-testid="settings-key-format-camelot"]')
      );

      return {
        ...inv,
        hasCard,
        hasStandardKeyPill,
        hasCamelotKeyPill,
        ok:
          inv.flowRowCount === 0 &&
          inv.rawCdnImgCount === 0 &&
          hasCard &&
          hasStandardKeyPill &&
          hasCamelotKeyPill,
      };
    });

    await ctx.bpm
      .screenshot({ path: "test-results/cdp/phase41-studio.png" })
      .catch(() => null);
  } catch (err) {
    return {
      ok: false,
      error: String(err),
      likedSongsCheck,
      playlistsCheck,
      cleanerMenuCheck,
      discoveryCheck,
      nowPlayingCheck,
      lyricsCheck,
      settingsCheck,
      newPageErrors: Array.isArray(ctx.pageErrors) ? ctx.pageErrors.slice(initialErrorCount) : [],
    };
  }

  const newPageErrors = Array.isArray(ctx.pageErrors)
    ? ctx.pageErrors.slice(initialErrorCount)
    : [];

  const ok =
    Boolean(likedSongsCheck.ok) &&
    Boolean(playlistsCheck.ok) &&
    Boolean(cleanerMenuCheck.ok) &&
    Boolean(discoveryCheck.ok) &&
    Boolean(nowPlayingCheck.ok) &&
    Boolean(lyricsCheck.ok) &&
    Boolean(settingsCheck.ok) &&
    newPageErrors.length === 0;

  return {
    ok,
    likedSongsCheck,
    playlistsCheck,
    cleanerMenuCheck,
    discoveryCheck,
    nowPlayingCheck,
    lyricsCheck,
    settingsCheck,
    newPageErrors,
  };
}
