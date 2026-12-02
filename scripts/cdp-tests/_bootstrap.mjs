/**
 * Shared Steam Machine CDP Startup, Interaction & Teardown Helpers.
 * Guarantees consistent QAM/Modal opening, React-props clicking, error tracking, and clean teardown.
 */
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function connectAndBootstrap(page) {
  const browserType = page.context().browser().browserType();
  const steam = await browserType.connectOverCDP("http://127.0.0.1:18080");
  const pageErrors = [];

  const pages = steam.contexts().flatMap((c) => c.pages());
  let qam = null;
  let bpm = null;
  let shared = null;
  for (const p of pages) {
    const t = await p.title().catch(() => "");
    if (t === "QuickAccess_uid2") qam = p;
    if (t === "Steam Big Picture Mode") bpm = p;
    if (t === "SharedJSContext") shared = p;
  }
  if (!qam || !bpm) {
    await steam.close();
    throw new Error("Missing QuickAccess_uid2 or Steam Big Picture Mode CDP target");
  }

  const onBpmErr = (err) => pageErrors.push({ target: "bpm", msg: String(err) });
  const onQamErr = (err) => pageErrors.push({ target: "qam", msg: String(err) });
  const onSharedErr = (err) => pageErrors.push({ target: "shared", msg: String(err) });
  bpm.on("pageerror", onBpmErr);
  qam.on("pageerror", onQamErr);
  if (shared) shared.on("pageerror", onSharedErr);

  const clickQamButtonByText = async (text) => {
    return qam.evaluate((targetText) => {
      const btn = Array.from(document.querySelectorAll("button")).find((b) =>
        (b.innerText || "").includes(targetText)
      );
      if (!btn) return false;
      const pk = Object.keys(btn).find((k) => k.startsWith("__reactProps"));
      if (pk && btn[pk]?.onClick) {
        btn[pk].onClick({ preventDefault: () => {}, stopPropagation: () => {} });
      } else {
        btn.click();
      }
      return true;
    }, text);
  };

  const dismissQamOverlay = async () => {
    const qamOverlayOpen = await qam.evaluate(
      () =>
        document.body.getBoundingClientRect().width > 0 &&
        document.body.innerText.includes("Open Deckify (Full Screen)")
    );
    if (qamOverlayOpen) {
      await bpm.keyboard.press("Control+2");
      await sleep(400);
      return true;
    }
    return false;
  };

  const ensureQamDeckifyOpen = async () => {
    const qamOpen = await qam.evaluate(() =>
      document.body.innerText.includes("Open Deckify (Full Screen)")
    );
    if (qamOpen) return;

    const hasDeckifyRoot = await qam.evaluate(() => document.body.innerText.includes("DECKIFY"));
    if (!hasDeckifyRoot) {
      await bpm.keyboard.press("Control+2");
      await sleep(900);
      await qam.evaluate(() => {
        const tabs = Array.from(document.querySelectorAll('[class*="Tab_"], [role="tab"], button')).filter((el) => {
          const r = el.getBoundingClientRect();
          return r.width > 20 && r.width < 80 && r.height > 20 && r.height < 80 && r.left < 80;
        });
        if (tabs.length > 0) tabs[tabs.length - 1].click();
      });
      await sleep(700);
      const inPluginList = await qam.evaluate(
        () => document.body.innerText.includes("Deckify") && !document.body.innerText.includes("DECKIFY")
      );
      if (inPluginList) {
        await qam.getByText("Deckify", { exact: true }).last().click({ timeout: 3000 });
        await sleep(900);
      }
    }

    const hasOpenBtn = await qam.evaluate(() =>
      document.body.innerText.includes("Open Deckify (Full Screen)")
    );
    if (!hasOpenBtn) {
      await clickQamButtonByText("Controls & Settings");
      await sleep(600);
    }
  };

  const ensureModalOpen = async () => {
    await ensureQamDeckifyOpen();
    const modalAlreadyOpen = await bpm.evaluate(
      () =>
        document.body.innerText.includes("Back to Steam (B)") ||
        !!document.querySelector('[data-testid="tv-split-view"]')
    );
    if (!modalAlreadyOpen) {
      await clickQamButtonByText("Open Deckify (Full Screen)");
      await sleep(1200);
    }
    if (await bpm.evaluate(() => !!document.querySelector('[data-testid="tv-split-view"]'))) {
      await bpm.evaluate(() => document.querySelector('[data-testid="tv-exit-btn"]')?.click());
      await sleep(600);
    }
    await dismissQamOverlay();
  };

  const clickSidebarTab = async (name, waitMs = 450) => {
    const ok = await bpm.evaluate((tabName) => {
      const els = Array.from(document.querySelectorAll("div, button")).filter(
        (e) => e.textContent?.trim() === tabName
      );
      const el = els[els.length - 1];
      if (!el) return false;
      const pk = Object.keys(el).find((k) => k.startsWith("__reactProps"));
      if (pk && el[pk]?.onClick) {
        el[pk].onClick({ preventDefault: () => {}, stopPropagation: () => {} });
      } else {
        el.click();
      }
      return true;
    }, name);
    if (waitMs > 0) await sleep(waitMs);
    return ok;
  };

  const openModalTab = async (tabName, waitMs = 450) => {
    await ensureModalOpen();
    return clickSidebarTab(tabName, waitMs);
  };

  const clickButtonByText = async (text, options = {}) => {
    const {
      selector = "button, div[tabindex]",
      matchMode = "exact",
      leafSelector = null,
      waitMs = 350,
    } = options;
    const targets = Array.isArray(text) ? text : [text];
    const ok = await bpm.evaluate(
      ({ targets: tList, selector: sel, matchMode: mode, leafSelector: leafSel }) => {
        const reactClick = (el) => {
          const pk = Object.keys(el).find((k) => k.startsWith("__reactProps"));
          if (pk && el[pk]?.onClick) {
            el[pk].onClick({ preventDefault: () => {}, stopPropagation: () => {} });
          } else {
            el.click();
          }
        };
        const matchesText = (raw) => {
          const val = (raw || "").trim();
          return tList.some((target) => (mode === "includes" ? val.includes(target) : val === target));
        };
        let targetEl = null;
        if (leafSel) {
          const leaf = Array.from(document.querySelectorAll(leafSel)).find(
            (b) => b.children.length === 0 && matchesText(b.textContent)
          );
          if (leaf) targetEl = leaf.closest("button, [tabindex]") || leaf;
        } else {
          targetEl = Array.from(document.querySelectorAll(sel)).find((b) =>
            matchesText(b.innerText)
          );
        }
        if (!targetEl) return false;
        reactClick(targetEl);
        return true;
      },
      { targets, selector, matchMode, leafSelector }
    );
    if (ok && waitMs > 0) await sleep(waitMs);
    return ok;
  };

  const clickAllByText = async (labels, waitMs = 350) => {
    const results = [];
    for (const label of labels) {
      const clicked = await clickButtonByText(label, { waitMs });
      results.push({ label, clicked });
    }
    return results;
  };

  const hasButtonByText = async (text, selector = "button, div[tabindex]") => {
    return bpm.evaluate(
      ({ targetText, sel }) =>
        Array.from(document.querySelectorAll(sel)).some(
          (b) => (b.innerText || "").trim() === targetText
        ),
      { targetText: text, sel: selector }
    );
  };

  const clickBySelector = async (selector, waitMs = 0) => {
    const ok = await bpm.evaluate((sel) => {
      const el = document.querySelector(sel);
      if (!el) return false;
      const pk = Object.keys(el).find((k) => k.startsWith("__reactProps"));
      if (pk && el[pk]?.onClick) {
        el[pk].onClick({ preventDefault: () => {}, stopPropagation: () => {} });
      } else {
        el.click();
      }
      return true;
    }, selector);
    if (ok && waitMs > 0) await sleep(waitMs);
    return ok;
  };

  const clickByBounds = async (rootSelector, minWidth, maxWidth, waitMs = 0) => {
    const ok = await bpm.evaluate(
      ({ rootSel, minW, maxW }) => {
        const root = rootSel ? document.querySelector(rootSel) : document;
        if (!root) return false;
        const el = Array.from(root.querySelectorAll("div[tabindex], button")).find((node) => {
          const r = node.getBoundingClientRect();
          return r.width >= minW && r.width <= maxW;
        });
        if (!el) return false;
        const pk = Object.keys(el).find((k) => k.startsWith("__reactProps"));
        if (pk && el[pk]?.onClick) {
          el[pk].onClick({ preventDefault: () => {}, stopPropagation: () => {} });
        } else {
          el.click();
        }
        return true;
      },
      { rootSel: rootSelector, minW: minWidth, maxW: maxWidth }
    );
    if (ok && waitMs > 0) await sleep(waitMs);
    return ok;
  };

  const clickFirstContentItem = async (options = {}) => {
    const { excludeTexts = [], preferRegexSource = null } = options;
    return bpm.evaluate(
      ({ excludes, regexSrc }) => {
        const items = Array.from(
          document.querySelectorAll("div[tabindex], [data-deckify-list-item], button")
        ).filter((el) => {
          const r = el.getBoundingClientRect();
          const t = el.innerText?.trim() || "";
          return (
            r.left > 260 &&
            r.top > 40 &&
            r.width > 80 &&
            r.height >= 32 &&
            t.length > 0 &&
            t.length < 300 &&
            !t.includes("Back to Steam") &&
            !t.includes("View more in your Library") &&
            !excludes.some((ex) => t.includes(ex))
          );
        });
        if (items.length === 0) return null;
        const preferRe = regexSrc ? new RegExp(regexSrc, "i") : null;
        const preferred =
          (preferRe && items.find((el) => el.querySelector("img") && preferRe.test(el.innerText))) ||
          items.find((el) => el.querySelector("img")) ||
          items[0];
        const pk = Object.keys(preferred).find((k) => k.startsWith("__reactProps"));
        if (pk && preferred[pk]?.onClick) {
          preferred[pk].onClick({ preventDefault: () => {}, stopPropagation: () => {} });
        } else {
          preferred.click();
        }
        return preferred.innerText.trim().split("\n")[0].slice(0, 40);
      },
      { excludes: excludeTexts, regexSrc: preferRegexSource }
    );
  };

  const fillSearchInput = async (query, waitMs = 1800) => {
    const ok = await bpm.evaluate((q) => {
      const inputs = Array.from(document.querySelectorAll("input")).filter((i) => {
        const r = i.getBoundingClientRect();
        return r.width > 100 && r.height > 15;
      });
      if (inputs.length === 0) return false;
      const inp = inputs[inputs.length - 1];
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set;
      if (inp.value === q) {
        setter.call(inp, "");
        inp.dispatchEvent(new Event("input", { bubbles: true }));
      }
      setter.call(inp, q);
      inp.dispatchEvent(new Event("input", { bubbles: true }));
      return true;
    }, query);
    if (ok && waitMs > 0) await sleep(waitMs);
    return ok;
  };

  const checkBodyText = async (targetName = "bpm", snippets = []) => {
    const target = targetName === "qam" ? qam : bpm;
    return target.evaluate((spec) => {
      const txt = document.body.innerText || "";
      const hasSnippet = (entry) =>
        Array.isArray(entry) ? entry.some((s) => txt.includes(s)) : txt.includes(entry);
      if (Array.isArray(spec)) {
        const matches = spec.map(hasSnippet);
        return {
          allPresent: matches.every(Boolean),
          anyPresent: matches.some(Boolean),
          matches,
        };
      }
      const matches = {};
      const vals = [];
      for (const [k, v] of Object.entries(spec || {})) {
        const hit = hasSnippet(v);
        matches[k] = hit;
        vals.push(hit);
      }
      return {
        allPresent: vals.every(Boolean),
        anyPresent: vals.some(Boolean),
        matches,
      };
    }, snippets);
  };

  const countBrokenImages = async (targetName = "qam") => {
    const target = targetName === "qam" ? qam : bpm;
    return target.evaluate(
      () =>
        Array.from(document.querySelectorAll("img")).filter(
          (img) => img.getBoundingClientRect().width > 0 && img.complete && img.naturalWidth === 0
        ).length
    );
  };

  const enterTvSplitView = async (waitMs = 950) => {
    await openModalTab("Now Playing", 350);
    return clickBySelector('[data-testid="now-playing-tv-mode-btn"]', waitMs);
  };

  const auditTestIdFocus = async (testIds, options = {}) => {
    const { waitMs = 120, requireScale = false } = options;
    const results = [];
    for (const id of testIds) {
      await bpm.locator(`[data-testid="${id}"]`).focus({ timeout: 3000 });
      if (waitMs > 0) await sleep(waitMs);
      const check = await bpm.evaluate(
        ({ pillId, needScale }) => {
          const el = document.querySelector(`[data-testid="${pillId}"]`);
          if (!el) return { id: pillId, found: false };
          const cs = window.getComputedStyle(el);
          const hasFocusHalo = cs.boxShadow.includes("2px") && cs.transform.includes("1.02");
          const hasVisualFocus = needScale
            ? cs.boxShadow !== "none" && cs.transform.includes("1.02")
            : el.classList.contains("gpfocus") || cs.boxShadow !== "none" || cs.outlineStyle !== "none";
          return { id: pillId, found: true, hasFocusHalo, hasVisualFocus };
        },
        { pillId: id, needScale: requireScale }
      );
      results.push(check);
    }
    return results;
  };

  const cleanup = async () => {
    try {
      await bpm.keyboard.press("Escape");
      await sleep(350);
      await bpm.keyboard.press("Escape");
      await sleep(350);
      bpm.off("pageerror", onBpmErr);
      qam.off("pageerror", onQamErr);
      if (shared) shared.off("pageerror", onSharedErr);
    } finally {
      await steam.close();
    }
  };

  const getContentPaneMetrics = async () => {
    return bpm.evaluate(() => {
      const contentItems = Array.from(document.querySelectorAll("div[tabindex], [data-deckify-list-item], button")).filter((el) => {
        const r = el.getBoundingClientRect();
        const t = el.innerText?.trim() || "";
        return (
          r.left > 260 &&
          r.top > 40 &&
          r.width > 80 &&
          r.height >= 32 &&
          t.length > 0 &&
          !t.includes("Back to Steam") &&
          !t.includes("View more in your Library")
        );
      });
      const trackRows = contentItems.filter((el) => /\d+:\d{2}/.test(el.innerText || ""));
      const contentImgs = Array.from(document.querySelectorAll("img")).filter((img) => {
        const r = img.getBoundingClientRect();
        return r.left > 240 && r.width > 0;
      });
      const brokenImgs = contentImgs.filter((img) => img.complete && img.naturalWidth === 0).length;
      const loadedImgs = contentImgs.filter((img) => img.complete && img.naturalWidth > 0).length;
      const rightText = Array.from(document.querySelectorAll("div, p, h1, h2, h3, span"))
        .filter((el) => {
          const r = el.getBoundingClientRect();
          return el.children.length === 0 && r.left > 260 && r.top > 40 && el.innerText?.trim().length > 0;
        })
        .map((el) => el.innerText.trim());
      const joined = rightText.join(" ");
      return {
        itemCount: contentItems.length,
        trackCount: trackRows.length,
        loadedImgs,
        brokenImgs,
        contentTextLen: joined.length,
        isLoadingOnly: rightText.length > 0 && rightText.every((t) => /^loading/i.test(t)),
        noHorizOverflow: document.documentElement.scrollWidth <= window.innerWidth + 2,
      };
    });
  };

  const ensurePlaybackStarted = async () => {
    await ensureModalOpen();

    const isTimeAdvancing = async () => {
      const readTime = () =>
        bpm.evaluate(() => {
          const m = document.body.innerText.match(/\b\d+:\d{2}\b/);
          return m ? m[0] : "";
        });
      const t1 = await readTime();
      if (!t1) return false;
      await sleep(1200);
      const t2 = await readTime();
      return t2 !== "" && t1 !== t2;
    };

    await clickSidebarTab("Now Playing", 600);
    if (await isTimeAdvancing()) {
      await bpm.keyboard.press("Escape");
      await sleep(500);
      return { started: true, alreadyPlaying: true };
    }

    const tryPlayFromTab = async (tabName) => {
      await clickSidebarTab(tabName, 900);
      const clicked = await clickFirstContentItem();
      if (!clicked) return false;
      await sleep(2500);
      await clickSidebarTab("Now Playing", 600);
      return isTimeAdvancing();
    };

    let playing = (await tryPlayFromTab("Recently Played")) || (await tryPlayFromTab("Liked Songs"));

    if (!playing) {
      await clickSidebarTab("Devices", 1000);
      const pickedDevice = await clickFirstContentItem();
      if (pickedDevice) {
        await sleep(1200);
        playing = (await tryPlayFromTab("Recently Played")) || (await tryPlayFromTab("Liked Songs"));
      }
    }

    await bpm.keyboard.press("Escape");
    await sleep(500);
    return { started: playing, alreadyPlaying: false };
  };

  return {
    steam,
    qam,
    bpm,
    shared,
    pageErrors,
    ensureQamDeckifyOpen,
    ensureModalOpen,
    ensurePlaybackStarted,
    dismissQamOverlay,
    clickSidebarTab,
    openModalTab,
    clickButtonByText,
    clickAllByText,
    hasButtonByText,
    clickBySelector,
    clickByBounds,
    clickFirstContentItem,
    fillSearchInput,
    checkBodyText,
    countBrokenImages,
    enterTvSplitView,
    auditTestIdFocus,
    getContentPaneMetrics,
    cleanup,
  };
}
