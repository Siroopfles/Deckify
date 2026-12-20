import { sleep } from "./_bootstrap.mjs";

export const name = "07-phase19-22-uat";

export async function run(ctx) {
  // 1. SoundtracksTab (Phase 22 layout, compact buttons, D-pad focus, Game EQ visibility)
  await ctx.openModalTab("Soundtracks", 600);
  const stMetrics = await ctx.getContentPaneMetrics();
  const stCheck = await ctx.bpm.evaluate(() => {
    const pane =
      document.querySelector('[data-testid="content-pane-focusable"]') ||
      Array.from(document.querySelectorAll("div")).find((el) => {
        const r = el.getBoundingClientRect();
        return r.left > 240 && r.width > 300 && el.scrollHeight > 100;
      });
    const noHorizOverflow =
      document.documentElement.scrollWidth <= window.innerWidth + 2 &&
      (!pane || pane.scrollWidth <= pane.clientWidth + 2);

    const paneWidth = pane ? pane.getBoundingClientRect().width : window.innerWidth - 260;
    const autoButtons = Array.from(document.querySelectorAll("button")).filter((b) => {
      const r = b.getBoundingClientRect();
      return r.left > 260 && r.width > 0 && b.style.width === "auto";
    });
    const compactButtonsNotStretched = autoButtons.every(
      (b) => b.getBoundingClientRect().width < paneWidth * 0.9
    );

    const hasEditGameEq = Array.from(document.querySelectorAll("button, span")).some(
      (el) => (el.textContent || "").trim() === "Edit Game EQ"
    );

    const target = Array.from(document.querySelectorAll('button, [tabindex="0"]')).find((el) => {
      const r = el.getBoundingClientRect();
      return r.left > 260 && r.width > 20 && r.height > 20;
    });
    if (target) target.focus();

    return {
      noHorizOverflow,
      autoButtonCount: autoButtons.length,
      compactButtonsNotStretched,
      hasEditGameEq,
    };
  });

  await ctx.bpm.keyboard.press("ArrowDown");
  await sleep(120);
  const stActiveTag = await ctx.bpm.evaluate(() => document.activeElement?.tagName || null);
  const stFocusRetained = stActiveTag !== null && stActiveTag !== "BODY";

  const soundtracks = {
    noHorizontalOverflow: stCheck.noHorizOverflow && stMetrics.noHorizOverflow,
    compactButtonsNotStretched: stCheck.compactButtonsNotStretched,
    autoButtonCount: stCheck.autoButtonCount,
    hasEditGameEq: stCheck.hasEditGameEq,
    focusRetained: stFocusRetained,
    activeTag: stActiveTag,
  };

  // 2. DevicesTab (Phase 19/22 ellipsis truncation, Fixed Volume / Active badges, hardware label, D-pad focus)
  await ctx.openModalTab("Devices", 750);
  const devMetrics = await ctx.getContentPaneMetrics();
  const devCheck = await ctx.bpm.evaluate(() => {
    const pane =
      document.querySelector('[data-testid="content-pane-focusable"]') ||
      Array.from(document.querySelectorAll("div")).find((el) => {
        const r = el.getBoundingClientRect();
        return r.left > 240 && r.width > 300 && el.scrollHeight > 100;
      });
    const noHorizOverflow =
      document.documentElement.scrollWidth <= window.innerWidth + 2 &&
      (!pane || pane.scrollWidth <= pane.clientWidth + 2);

    const rightEls = Array.from(document.querySelectorAll("div, span")).filter((el) => {
      const r = el.getBoundingClientRect();
      return r.left > 260 && r.width > 0;
    });

    const hasEllipsisTruncation = rightEls.some((el) => {
      const cs = window.getComputedStyle(el);
      return cs.textOverflow === "ellipsis" || el.style.textOverflow === "ellipsis";
    });
    const hasMinWidthZero = rightEls.some((el) => el.style.minWidth === "0px" || el.style.minWidth === "0");

    const badgeEls = rightEls.filter((el) => {
      if (el.tagName !== "SPAN") return false;
      const txt = (el.innerText || "").trim();
      return txt === "Active" || txt === "Fixed Volume";
    });
    const badgesNowrap =
      badgeEls.length === 0 ||
      badgeEls.every((el) => {
        const cs = window.getComputedStyle(el);
        return cs.whiteSpace === "nowrap" || el.style.whiteSpace === "nowrap";
      });

    const bodyText = document.body.innerText || "";
    const hardwareLabels = ["Steam Machine", "Steam Deck", "Local Device"];
    const detectedHardwareLabel = hardwareLabels.find((lbl) => bodyText.includes(lbl)) || null;
    const localCardMatches = rightEls.filter((el) => {
      if (el.children.length > 0) return false;
      const txt = (el.innerText || "").trim();
      return hardwareLabels.some((lbl) => txt === lbl || txt.startsWith(`${lbl} (`));
    });

    const target = Array.from(document.querySelectorAll('button, [tabindex="0"]')).find((el) => {
      const r = el.getBoundingClientRect();
      return r.left > 260 && r.width > 20 && r.height > 20;
    });
    if (target) target.focus();

    return {
      noHorizOverflow,
      hasEllipsisTruncation,
      hasMinWidthZero,
      badgeCount: badgeEls.length,
      badgesNowrap,
      detectedHardwareLabel,
      localCardCount: localCardMatches.length,
    };
  });

  await ctx.bpm.keyboard.press("ArrowDown");
  await sleep(120);
  const devActiveTag = await ctx.bpm.evaluate(() => document.activeElement?.tagName || null);
  const devFocusRetained = devActiveTag !== null && devActiveTag !== "BODY";

  const devices = {
    noHorizontalOverflow: devCheck.noHorizOverflow && devMetrics.noHorizOverflow,
    hasEllipsisTruncation: devCheck.hasEllipsisTruncation,
    hasMinWidthZero: devCheck.hasMinWidthZero,
    badgeCount: devCheck.badgeCount,
    badgesNowrap: devCheck.badgesNowrap,
    detectedHardwareLabel: devCheck.detectedHardwareLabel,
    atMostOneLocalCard: devCheck.localCardCount <= 1,
    localCardCount: devCheck.localCardCount,
    focusRetained: devFocusRetained,
    activeTag: devActiveTag,
  };

  // 3. SettingsTab (Phase 19 EQ & Crossfade controls across Phase 39 categories without horizontal overflow)
  await ctx.openModalTab("Settings", 600);
  await ctx.bpm.evaluate(() => {
    document.querySelector('[data-testid="settings-category-pill-audio_dsp"]')?.click();
  });
  await sleep(350);
  const setMetrics = await ctx.getContentPaneMetrics();
  const eqCheck = await ctx.checkBodyText("bpm", {
    hasEqualizer: ["Equalizer", "EQ"],
  });
  await ctx.bpm.evaluate(() => {
    document.querySelector('[data-testid="settings-category-pill-playback_engine"]')?.click();
  });
  await sleep(350);
  const cfCheck = await ctx.checkBodyText("bpm", {
    hasCrossfade: "Crossfade",
  });
  const settingsLabelsPresent = eqCheck.allPresent && cfCheck.allPresent;
  const settingsMatches = { ...eqCheck.matches, ...cfCheck.matches };

  const settings = {
    noHorizontalOverflow: setMetrics.noHorizOverflow,
    ...settingsMatches,
  };

  const ok =
    soundtracks.noHorizontalOverflow &&
    soundtracks.compactButtonsNotStretched &&
    soundtracks.focusRetained &&
    devices.noHorizontalOverflow &&
    devices.badgesNowrap &&
    devices.atMostOneLocalCard &&
    devices.focusRetained &&
    settings.noHorizontalOverflow &&
    settingsLabelsPresent;

  return {
    ok,
    soundtracks,
    devices,
    settings,
  };
}
