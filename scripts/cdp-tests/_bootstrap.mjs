/**
 * Shared Steam Machine CDP Startup, Interaction & Teardown Helpers.
 * Guarantees consistent QAM/Modal opening, React-props clicking, error tracking, and clean teardown.
 */
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export const withTimeout = (promise, ms, label = "operation") => {
  let timer = null;
  const timeoutPromise = new Promise((_, reject) => {
    timer = setTimeout(() => {
      reject(new Error(`TIMEOUT after ${ms}ms during ${label}`));
    }, ms);
  });
  return Promise.race([promise, timeoutPromise]).finally(() => {
    if (timer) clearTimeout(timer);
  });
};

export async function connectAndBootstrap(page) {
  const browserType = page.context().browser().browserType();
  const steam = await withTimeout(
    browserType.connectOverCDP("http://127.0.0.1:18080"),
    10000,
    "connectOverCDP(18080)"
  );
  const pageErrors = [];
  const consoleErrors = [];
  const consoleWarnings = [];
  const rpcWarnings = [];
  const pageSnapshots = [];
  let currentSuite = "bootstrap";

  let qam = null;
  let bpm = null;
  let shared = null;
  let seenTargets = [];
  const targetDeadline = Date.now() + 5000;
  while (Date.now() < targetDeadline) {
    const pages = steam.contexts().flatMap((c) => c.pages());
    qam = null;
    bpm = null;
    shared = null;
    seenTargets = [];
    for (const p of pages) {
      const t = await p.title().catch(() => "");
      const u = typeof p.url === "function" ? p.url() : "";
      seenTargets.push(t || u || "(untitled)");
      if (t === "QuickAccess_uid2") qam = p;
      if (t === "Steam Big Picture Mode") bpm = p;
      if (t === "SharedJSContext") shared = p;
    }
    if (qam && bpm) break;
    await sleep(500);
  }
  if (!qam || !bpm) {
    await steam.close();
    throw new Error(
      `Missing QuickAccess_uid2 or Steam Big Picture Mode CDP target (seen: ${seenTargets.join(", ") || "none"})`
    );
  }

  const recordPageError = (target, err) => {
    pageErrors.push({
      suite: currentSuite,
      target,
      ts: new Date().toISOString(),
      msg: String(err).slice(0, 400),
    });
  };
  const recordConsole = (target, msg) => {
    try {
      const type = typeof msg.type === "function" ? msg.type() : "";
      if (type !== "error" && type !== "warning") return;
      const text = (typeof msg.text === "function" ? msg.text() : String(msg)).slice(0, 400);
      const entry = { suite: currentSuite, target, type, ts: new Date().toISOString(), text };
      if (
        type === "warning" &&
        (text.includes("[Deckify RPC] Validation failed") || text.includes("RpcError"))
      ) {
        rpcWarnings.push(entry);
        consoleWarnings.push(entry);
      } else if (type === "warning") {
        consoleWarnings.push(entry);
      } else if (type === "error") {
        consoleErrors.push(entry);
      }
    } catch {
      // Ignore CDP console serialization errors.
    }
  };

  const onBpmErr = (err) => recordPageError("bpm", err);
  const onQamErr = (err) => recordPageError("qam", err);
  const onSharedErr = (err) => recordPageError("shared", err);
  const onBpmConsole = (msg) => recordConsole("bpm", msg);
  const onQamConsole = (msg) => recordConsole("qam", msg);
  const onSharedConsole = (msg) => recordConsole("shared", msg);

  bpm.on("pageerror", onBpmErr);
  qam.on("pageerror", onQamErr);
  bpm.on("console", onBpmConsole);
  qam.on("console", onQamConsole);
  if (shared) {
    shared.on("pageerror", onSharedErr);
    shared.on("console", onSharedConsole);
  }

  const setCurrentSuite = (suiteId) => {
    currentSuite = String(suiteId || "unknown");
  };

  const getSuiteLogOffsets = () => ({
    pageErrors: pageErrors.length,
    consoleErrors: consoleErrors.length,
    consoleWarnings: consoleWarnings.length,
    rpcWarnings: rpcWarnings.length,
    pageSnapshots: pageSnapshots.length,
  });

  const getSuiteLogSlice = (offsets) => ({
    pageErrors: pageErrors.slice(offsets?.pageErrors || 0),
    consoleErrors: consoleErrors.slice(offsets?.consoleErrors || 0),
    consoleWarnings: consoleWarnings.slice(offsets?.consoleWarnings || 0),
    rpcWarnings: rpcWarnings.slice(offsets?.rpcWarnings || 0),
    pageSnapshots: pageSnapshots.slice(offsets?.pageSnapshots || 0),
  });

  const checkAssertion = (name, ok, details = null, status = null) => ({
    name,
    ok: Boolean(ok),
    status: status || (ok ? "PASS" : "FAIL"),
    ...(details !== null && details !== undefined ? { details } : {}),
  });

  const pingTarget = async (targetName = "bpm", timeoutMs = 3000) => {
    const target = targetName === "qam" ? qam : targetName === "shared" ? shared : bpm;
    if (!target) return { ok: false, target: targetName, reason: "missing" };
    try {
      const ok = await withTimeout(
        target.evaluate(() => true),
        timeoutMs,
        `ping(${targetName})`
      );
      return { ok: Boolean(ok), target: targetName };
    } catch (err) {
      return { ok: false, target: targetName, reason: err instanceof Error ? err.message : String(err) };
    }
  };

  const getPageSnapshot = async (targetName = "bpm", label = null, timeoutMs = 6000) => {
    const target = targetName === "qam" ? qam : targetName === "shared" ? shared : bpm;
    if (!target) {
      return { suite: currentSuite, label: label || targetName, target: targetName, missing: true };
    }
    const snap = await withTimeout(target.evaluate(() => {
      const scope =
        document.querySelector('[data-testid="deckify-modal-shell"]') ||
        document.querySelector('[data-deckify-modal-shell="true"]') ||
        document.querySelector('[data-testid="deckify-qam-root"]') ||
        document.querySelector('[data-deckify-qam="true"]') ||
        document.querySelector('[role="dialog"]') ||
        document.body ||
        document;
      const rootEl = scope === document ? document.body : scope;
      const text = (rootEl?.innerText || rootEl?.textContent || "").trim();
      const headings = Array.from(scope.querySelectorAll("h1, h2, h3, [role='heading']"))
        .map((el) => (el.textContent || "").trim())
        .filter(Boolean)
        .slice(0, 12);
      const buttons = Array.from(scope.querySelectorAll("button, [role='button']"))
        .filter((el) => {
          const r = el.getBoundingClientRect();
          return r.width > 0 && r.height > 0;
        })
        .map((el) => ((el.innerText || el.getAttribute("aria-label") || "").trim().replace(/\s+/g, " ")))
        .filter(Boolean);
      const inputs = Array.from(scope.querySelectorAll("input, textarea"))
        .filter((el) => el.getBoundingClientRect().width > 0)
        .map((el) => ({
          type: el.getAttribute("type") || el.tagName.toLowerCase(),
          placeholder: el.getAttribute("placeholder") || "",
          valueLen: (el.value || "").length,
        }))
        .slice(0, 8);
      const testIds = Array.from(scope.querySelectorAll("[data-testid]"))
        .map((el) => el.getAttribute("data-testid"))
        .filter(Boolean);
      const imgs = Array.from(scope.querySelectorAll("img")).filter(
        (img) => img.getBoundingClientRect().width > 0
      );
      const brokenImgEls = imgs.filter((img) => img.complete && img.naturalWidth === 0);
      const loadedImgCount = imgs.filter((img) => img.complete && img.naturalWidth > 0).length;
      const rawI18nKeys = Array.from(
        new Set(
          text.match(
            /\b(settings|playback|library|common|collectionAction|localMusic|lyrics|discovery|nowPlaying|accounts|voiceSearch|qam|overlay|soundtracks|stats|audioDsp|devices|queue|search|playlists|albums|artists|podcasts|legends|steamMenu)\.[a-zA-Z0-9_.]+\b/g
          ) || []
        )
      ).slice(0, 20);
      const leakTokens = Array.from(
        new Set(text.match(/\b(NaN|undefined|\[object Object\])\b/g) || [])
      ).slice(0, 10);
      const timeStamps = Array.from(new Set(text.match(/\b\d{1,2}:\d{2}\b/g) || [])).slice(0, 8);
      const flowRowCount = scope.querySelectorAll('[flow-children="row"]').length;
      const docEl = document.documentElement;
      const isDeckifyScope = scope !== document.body && scope !== document;
      return {
        title: document.title || "",
        viewport: { width: window.innerWidth, height: window.innerHeight },
        scrollOverflowX: Boolean(docEl && docEl.scrollWidth > window.innerWidth + 2),
        isDeckifyScope,
        textLength: text.length,
        isLoadingOnly: text.length > 0 && /^loading\b[\s.]*$/i.test(text),
        headings,
        buttonCount: buttons.length,
        sampleButtons: Array.from(new Set(buttons)).slice(0, 15),
        inputCount: inputs.length,
        inputs,
        testIdCount: testIds.length,
        sampleTestIds: Array.from(new Set(testIds)).slice(0, 20),
        images: {
          total: imgs.length,
          loaded: loadedImgCount,
          broken: brokenImgEls.length,
          brokenSrcs: brokenImgEls
            .map((img) => (img.getAttribute("src") || "").slice(0, 120))
            .slice(0, 5),
        },
        flowRowCount,
        rawI18nKeys,
        leakTokens,
        timeStamps,
        textPreview: text.replace(/\s+/g, " ").slice(0, 220),
      };
    }), timeoutMs, `getPageSnapshot(${label || targetName})`);
    const fullSnap = {
      suite: currentSuite,
      label: label || `${currentSuite}:${targetName}`,
      target: targetName,
      ts: new Date().toISOString(),
      ...snap,
    };
    pageSnapshots.push(fullSnap);
    return fullSnap;
  };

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
      await withTimeout(bpm.keyboard.press("Escape"), 1500, "cleanup:escape1").catch(() => {});
      await sleep(250);
      await withTimeout(bpm.keyboard.press("Escape"), 1500, "cleanup:escape2").catch(() => {});
      await sleep(250);
      bpm.off("pageerror", onBpmErr);
      qam.off("pageerror", onQamErr);
      bpm.off("console", onBpmConsole);
      qam.off("console", onQamConsole);
      if (shared) {
        shared.off("pageerror", onSharedErr);
        shared.off("console", onSharedConsole);
      }
    } finally {
      await withTimeout(steam.close(), 3000, "cleanup:steam.close").catch(() => {});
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

  const ensurePlaybackStarted = async (budgetMs = 12000) => {
    const startMs = Date.now();
    const attemptedTabs = [];

    const inner = async () => {
      await ensureModalOpen();

      const readTime = () =>
        withTimeout(
          bpm.evaluate(() => {
            const m = document.body.innerText.match(/\b\d+:\d{2}\b/);
            return m ? m[0] : "";
          }),
          2500,
          "ensurePlaybackStarted:readTime"
        ).catch(() => "");

      const isTimeAdvancing = async () => {
        const t1 = await readTime();
        if (!t1) return { advancing: false, t1: "", t2: "" };
        await sleep(900);
        const t2 = await readTime();
        return { advancing: t2 !== "" && t1 !== t2, t1, t2 };
      };

      await clickSidebarTab("Now Playing", 400);
      const initial = await isTimeAdvancing();
      if (initial.advancing) {
        await withTimeout(bpm.keyboard.press("Escape"), 1500, "ensurePlaybackStarted:esc").catch(() => {});
        await sleep(300);
        return {
          started: true,
          alreadyPlaying: true,
          attemptedTabs,
          initialTime: initial.t1,
          afterTime: initial.t2,
          reason: "Playback already advancing",
        };
      }

      const tryPlayFromTab = async (tabName) => {
        if (Date.now() - startMs >= budgetMs - 1500) {
          return { advancing: false, clicked: null, t1: "", t2: "", skippedBudget: true };
        }
        attemptedTabs.push(tabName);
        await clickSidebarTab(tabName, 550);
        const clicked = await withTimeout(clickFirstContentItem(), 2500, `clickFirst(${tabName})`).catch(() => null);
        if (!clicked) return { advancing: false, clicked: null, t1: "", t2: "" };
        await sleep(1400);
        await clickSidebarTab("Now Playing", 400);
        const check = await isTimeAdvancing();
        return { ...check, clicked };
      };

      let attempt = await tryPlayFromTab("Recent");
      if (!attempt.advancing && !attempt.skippedBudget) {
        attempt = await tryPlayFromTab("Liked Songs");
      }

      let deviceFound = null;
      if (!attempt.advancing && Date.now() - startMs < budgetMs - 2500) {
        attemptedTabs.push("Devices");
        await clickSidebarTab("Devices", 600);
        const pickedDevice = await withTimeout(clickFirstContentItem(), 2500, "clickFirst(Devices)").catch(() => null);
        deviceFound = pickedDevice || null;
        if (pickedDevice && Date.now() - startMs < budgetMs - 2000) {
          await sleep(800);
          attempt = await tryPlayFromTab("Recent");
        }
      }

      await withTimeout(bpm.keyboard.press("Escape"), 1500, "ensurePlaybackStarted:esc2").catch(() => {});
      await sleep(300);
      return {
        started: attempt.advancing,
        alreadyPlaying: false,
        attemptedTabs,
        deviceFound,
        initialTime: attempt.t1,
        afterTime: attempt.t2,
        reason: attempt.advancing
          ? `Started playback (${attempt.t1} -> ${attempt.t2})`
          : deviceFound
            ? "Device selected but playback timer did not advance"
            : "No active playback device or playable track found",
      };
    };

    try {
      return await withTimeout(inner(), budgetMs, "ensurePlaybackStarted");
    } catch (err) {
      return {
        started: false,
        alreadyPlaying: false,
        attemptedTabs,
        deviceFound: null,
        initialTime: "",
        afterTime: "",
        timedOut: true,
        reason: `Playback check timed out after ${budgetMs}ms (${err instanceof Error ? err.message : String(err)}) — treating target as idle`,
      };
    }
  };

  return {
    steam,
    qam,
    bpm,
    shared,
    pageErrors,
    consoleErrors,
    consoleWarnings,
    rpcWarnings,
    pageSnapshots,
    setCurrentSuite,
    getSuiteLogOffsets,
    getSuiteLogSlice,
    checkAssertion,
    pingTarget,
    getPageSnapshot,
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
