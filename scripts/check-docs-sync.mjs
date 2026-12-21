import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEFAULT_ROOT = path.resolve(__dirname, "..");

/**
 * Explicit allowlist for CSP exceptions (empty by default).
 * Every entry MUST have a non-empty `reason` motivating why the exception is unavoidable:
 *   { directive: "style-src", value: "'unsafe-inline'", reason: "..." }
 */
export const CSP_ALLOWLIST = [];

const DOC_TARGETS = [
  {
    file: "README.md",
    sections: [
      { label: "features", pattern: /^##\s+Features\b/m },
      { label: "installation", pattern: /^##\s+Install\b/m },
      { label: "controls/usage", pattern: /^##\s+(Device Name|Spotify Account Setup)\b/m },
      { label: "license", pattern: /^##\s+License\b/m },
    ],
  },
  {
    file: "README_JP.md",
    sections: [
      { label: "features", pattern: /^##\s+機能/m },
      { label: "installation", pattern: /^##\s+インストール/m },
      { label: "controls/usage", pattern: /^##\s+(デバイス名|Spotify アカウント設定)/m },
      { label: "license", pattern: /^##\s+ライセンス/m },
    ],
  },
  {
    file: "README_ZH.md",
    sections: [
      { label: "features", pattern: /^##\s+功能/m },
      { label: "installation", pattern: /^##\s+安装/m },
      { label: "controls/usage", pattern: /^##\s+(设备名称|Spotify 账户设置)/m },
      { label: "license", pattern: /^##\s+许可证/m },
    ],
  },
  {
    file: "site/index.html",
    sections: [
      { label: "features", pattern: /data-i18n="features"/ },
      { label: "installation", pattern: /data-i18n="install"/ },
      { label: "controls/usage", pattern: /data-i18n="setup_title"/ },
      { label: "license", pattern: /GPL-3\.0/ },
      { label: "dashboard", pattern: /\bid="dashboard"/i },
    ],
  },
  {
    file: "SECURITY.md",
    sections: [
      { label: "supported versions", pattern: /^##\s+Supported Versions\b/m },
      { label: "root privilege disclosure", pattern: /_root/ },
      { label: "sha-256 install verification", pattern: /SHA256SUMS\.txt/ },
    ],
    forbid: [
      { label: "stale v0.2-beta version", pattern: /v0\.2-beta/ },
    ],
  },
  {
    file: "CHANGELOG.md",
    sections: [
      { label: "changelog header", pattern: /^#\s+Changelog\b/m },
    ],
  },
  {
    file: "CONTRIBUTING.md",
    requireVersion: false,
    sections: [
      { label: "pytest standard", pattern: /python3 -m pytest/ },
      { label: "node 22 prerequisite", pattern: /Node\.js.*22/i },
      { label: "8 hard platform invariants", pattern: /8 Hard Platform Invariants/ },
    ],
    forbid: [
      { label: "broken unittest discover command", pattern: /unittest discover/ },
    ],
  },
];

const NO_STALE_REFS_FILES = [
  "README.md",
  "SECURITY.md",
  "CHANGELOG.md",
  "CONTRIBUTING.md",
  "docs/COMPATIBILITY.md",
  "docs/adr/README.md",
  "docs/adr/0002-ld-library-path-stripping.md",
];

function isRelativeTarget(target) {
  if (!target) return false;
  const trimmed = target.trim();
  if (!trimmed) return false;
  if (
    trimmed.startsWith("http://") ||
    trimmed.startsWith("https://") ||
    trimmed.startsWith("mailto:") ||
    trimmed.startsWith("data:") ||
    trimmed.startsWith("#") ||
    trimmed.startsWith("//")
  ) {
    return false;
  }
  return true;
}

function stripFragmentAndQuery(target) {
  return target.split("#")[0].split("?")[0].trim();
}

function extractRelativeRefs(content, isMarkdown) {
  const refs = [];

  if (isMarkdown) {
    // Strip fenced code blocks before matching Markdown links
    const withoutCode = content.replace(/```[\s\S]*?```/g, "");
    const mdLinkRe = /!?\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g;
    let match;
    while ((match = mdLinkRe.exec(withoutCode)) !== null) {
      if (isRelativeTarget(match[1])) {
        refs.push(stripFragmentAndQuery(match[1]));
      }
    }
  }

  // Match HTML src="..." and href="..." (skip <script> bodies in HTML)
  const htmlSearchArea = isMarkdown ? content : content.replace(/<script[\s\S]*?<\/script>/gi, "");
  const htmlAttrRe = /\b(?:src|href)=["']([^"']+)["']/gi;
  let attrMatch;
  while ((attrMatch = htmlAttrRe.exec(htmlSearchArea)) !== null) {
    if (isRelativeTarget(attrMatch[1])) {
      refs.push(stripFragmentAndQuery(attrMatch[1]));
    }
  }

  return [...new Set(refs.filter(Boolean))];
}

function resolveSiteAssetExists(rootDir, relRef) {
  const normalized = relRef.replace(/\\/g, "/").replace(/^\.\//, "");
  // GitHub Pages deploy copies site/* -> _site/ and assets/ -> _site/assets/.
  if (normalized.startsWith("assets/")) {
    return fs.existsSync(path.resolve(rootDir, normalized));
  }
  return fs.existsSync(path.resolve(rootDir, "site", normalized));
}

export function checkTargetBlankRel(content, fileLabel) {
  const foundErrors = [];
  const anchorRe = /<a\b[^>]*>/gi;
  let match;
  while ((match = anchorRe.exec(content)) !== null) {
    const tag = match[0];
    if (!/\btarget=["']_blank["']/i.test(tag)) continue;
    const relMatch = tag.match(/\brel=["']([^"']*)["']/i);
    const tokens = relMatch ? relMatch[1].toLowerCase().split(/\s+/).filter(Boolean) : [];
    if (!tokens.includes("noopener") || !tokens.includes("noreferrer")) {
      foundErrors.push(`${fileLabel}: target="_blank" link missing rel="noopener noreferrer": ${tag}`);
    }
  }
  return foundErrors;
}

function parseCspDirectives(cspContent) {
  const directives = new Map();
  for (const part of cspContent.split(";")) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const tokens = trimmed.split(/\s+/);
    const name = tokens[0].toLowerCase();
    const values = tokens.slice(1);
    directives.set(name, values);
  }
  return directives;
}

function isCspAllowlisted(allowlist, directive, value) {
  if (!Array.isArray(allowlist)) return false;
  return allowlist.some(
    (entry) =>
      entry &&
      typeof entry.directive === "string" &&
      entry.directive.toLowerCase() === directive.toLowerCase() &&
      entry.value === value &&
      typeof entry.reason === "string" &&
      entry.reason.trim().length > 0,
  );
}

export function checkSite(rootDir = DEFAULT_ROOT, options = {}) {
  const allowlist = options.cspAllowlist ?? CSP_ALLOWLIST;
  const siteErrors = [];
  const siteDir = path.join(rootDir, "site");
  const indexPath = path.join(siteDir, "index.html");

  if (!fs.existsSync(indexPath)) {
    siteErrors.push("site/index.html: missing file");
    return siteErrors;
  }

  const html = fs.readFileSync(indexPath, "utf8");

  // 1. No inline event handlers (onclick=, onerror=, onload=, etc.)
  const htmlWithoutComments = html.replace(/<!--[\s\S]*?-->/g, "");
  const inlineHandlerRe = /<[^>]*\s(on[a-z]+)\s*=/gi;
  let handlerMatch;
  while ((handlerMatch = inlineHandlerRe.exec(htmlWithoutComments)) !== null) {
    siteErrors.push(`site/index.html: forbidden inline event handler "${handlerMatch[1]}="`);
  }

  // 2. No inline <script> blocks (every <script> must have src= and empty body)
  const scriptRe = /<script\b([^>]*)>([\s\S]*?)<\/script>/gi;
  let scriptMatch;
  while ((scriptMatch = scriptRe.exec(htmlWithoutComments)) !== null) {
    const attrs = scriptMatch[1] || "";
    const body = (scriptMatch[2] || "").trim();
    if (!/\bsrc=["'][^"']+["']/i.test(attrs)) {
      siteErrors.push("site/index.html: forbidden inline <script> without src attribute");
    } else if (body.length > 0) {
      siteErrors.push("site/index.html: forbidden non-empty body in external <script> tag");
    }
  }

  // 3. CSP meta tag validation
  const cspMetaRe = /<meta\b[^>]*http-equiv=["']Content-Security-Policy["'][^>]*>/gi;
  const cspMetaMatch = cspMetaRe.exec(htmlWithoutComments);
  if (!cspMetaMatch) {
    siteErrors.push("site/index.html: missing Content-Security-Policy <meta> tag");
  } else {
    const contentMatch = cspMetaMatch[0].match(/\bcontent=(?:"([^"]*)"|'([^']*)')/i);
    const cspContent = contentMatch ? (contentMatch[1] ?? contentMatch[2] ?? "").trim() : "";
    if (!cspContent) {
      siteErrors.push("site/index.html: Content-Security-Policy meta tag has empty content");
    } else {
      const directives = parseCspDirectives(cspContent);
      const defaultSrc = directives.get("default-src") || [];
      if (!defaultSrc.includes("'self'")) {
        siteErrors.push("site/index.html: CSP default-src must include 'self'");
      }
      const scriptSrc = directives.get("script-src") || defaultSrc;
      if (!scriptSrc.includes("'self'")) {
        siteErrors.push("site/index.html: CSP script-src must include 'self'");
      }

      for (const dirName of ["script-src", "style-src"]) {
        const values = directives.get(dirName) || [];
        if (values.includes("'unsafe-inline'") && !isCspAllowlisted(allowlist, dirName, "'unsafe-inline'")) {
          siteErrors.push(
            `site/index.html: CSP ${dirName} forbids 'unsafe-inline' without allowlist entry and motivation`,
          );
        }
      }

      const imgSrc = directives.get("img-src") || [];
      for (const val of imgSrc) {
        if (val === "'self'" || val === "'none'") continue;
        if (!isCspAllowlisted(allowlist, "img-src", val)) {
          siteErrors.push(
            `site/index.html: CSP img-src forbids external/non-self source "${val}" without allowlist entry and motivation`,
          );
        }
      }
    }
  }

  // 4. rel="noopener noreferrer" on target="_blank"
  siteErrors.push(...checkTargetBlankRel(html, "site/index.html"));

  // 5. No adv-inn upstream references in site/index.html
  if (html.includes("adv-inn")) {
    siteErrors.push('site/index.html: must not reference upstream "adv-inn"');
  }

  // 6. External JS (site/app.js) exists and has no dangerous DOM HTML sinks
  const appJsPath = path.join(siteDir, "app.js");
  if (!fs.existsSync(appJsPath) || fs.statSync(appJsPath).size === 0) {
    siteErrors.push("site/app.js: missing or empty external script");
  } else {
    const jsFiles = fs.readdirSync(siteDir).filter((f) => f.endsWith(".js"));
    const sinkRe = /\b(innerHTML|outerHTML|insertAdjacentHTML|document\.write)\b/;
    for (const jsFile of jsFiles) {
      const jsContent = fs.readFileSync(path.join(siteDir, jsFile), "utf8");
      const sinkMatch = jsContent.match(sinkRe);
      if (sinkMatch) {
        siteErrors.push(`site/${jsFile}: forbidden DOM sink "${sinkMatch[1]}"`);
      }
    }
  }

  // 7. External CSS (site/styles.css) exists
  const stylesPath = path.join(siteDir, "styles.css");
  if (!fs.existsSync(stylesPath) || fs.statSync(stylesPath).size === 0) {
    siteErrors.push("site/styles.css: missing or empty stylesheet");
  }

  // 8. Build-time dashboard-data.json exists and has required keys
  const dataPath = path.join(siteDir, "dashboard-data.json");
  if (!fs.existsSync(dataPath) || fs.statSync(dataPath).size === 0) {
    siteErrors.push("site/dashboard-data.json: missing or empty build-time dashboard data");
  } else {
    try {
      const dashData = JSON.parse(fs.readFileSync(dataPath, "utf8"));
      for (const key of ["version", "repo", "releases", "changelog", "docs", "badges"]) {
        if (!(key in dashData)) {
          siteErrors.push(`site/dashboard-data.json: missing required key "${key}"`);
        }
      }
      if (typeof dashData.repo === "string" && dashData.repo.includes("adv-inn")) {
        siteErrors.push('site/dashboard-data.json: repo must not reference upstream "adv-inn"');
      }
    } catch (err) {
      siteErrors.push(`site/dashboard-data.json: invalid JSON (${err.message})`);
    }
  }

  // 9. deploy-pages.yml copies dashboard-data.json, app.js, and styles.css into _site/
  const deployWfPath = path.join(rootDir, ".github/workflows/deploy-pages.yml");
  if (!fs.existsSync(deployWfPath)) {
    siteErrors.push(".github/workflows/deploy-pages.yml: missing workflow file");
  } else {
    const wf = fs.readFileSync(deployWfPath, "utf8");
    for (const asset of ["dashboard-data.json", "app.js", "styles.css"]) {
      const copyRe = new RegExp(`cp\\s+site/${asset.replace(".", "\\.")}\\s+_site/`);
      if (!copyRe.test(wf)) {
        siteErrors.push(`.github/workflows/deploy-pages.yml: missing explicit deploy copy for site/${asset} to _site/`);
      }
    }
    if (wf.includes("adv-inn")) {
      siteErrors.push('.github/workflows/deploy-pages.yml: must not reference upstream "adv-inn"');
    }
  }

  return siteErrors;
}

export function checkPluginJson(rootDir = DEFAULT_ROOT, canonicalVersion = null) {
  const errs = [];
  const pluginJsonPath = path.join(rootDir, "plugin.json");
  if (!fs.existsSync(pluginJsonPath)) {
    errs.push("plugin.json is missing.");
    return errs;
  }
  const pluginJson = JSON.parse(fs.readFileSync(pluginJsonPath, "utf8"));
  if (!pluginJson.name || typeof pluginJson.name !== "string") {
    errs.push("plugin.json is missing a valid name string.");
  }
  if (!pluginJson.author || typeof pluginJson.author !== "string") {
    errs.push("plugin.json is missing a valid author string.");
  }
  if (pluginJson.api_version !== 1) {
    errs.push(`plugin.json api_version (${pluginJson.api_version}) must be 1.`);
  }
  if (pluginJson.publish?.image && pluginJson.publish.image.includes("adv-inn")) {
    errs.push("plugin.json publish.image must not reference upstream adv-inn.");
  }
  if (
    canonicalVersion &&
    pluginJson.version !== undefined &&
    pluginJson.version !== canonicalVersion
  ) {
    errs.push(
      `plugin.json version (${pluginJson.version}) does not match package.json (${canonicalVersion}).`,
    );
  }
  return errs;
}

function runCli() {
  const rootDir = DEFAULT_ROOT;
  const packageJson = JSON.parse(fs.readFileSync(path.join(rootDir, "package.json"), "utf8"));
  const canonicalVersion = packageJson.version;

  if (!canonicalVersion || typeof canonicalVersion !== "string") {
    console.error("ERROR: package.json is missing a valid version string.");
    process.exit(1);
  }

  const pluginErrors = checkPluginJson(rootDir, canonicalVersion);
  if (pluginErrors.length > 0) {
    for (const err of pluginErrors) {
      console.error(`ERROR: ${err}`);
    }
    process.exit(1);
  }

  const errors = [];

  for (const doc of DOC_TARGETS) {
    const docPath = path.join(rootDir, doc.file);
    if (!fs.existsSync(docPath)) {
      errors.push(`Missing documentation file: ${doc.file}`);
      continue;
    }

    const content = fs.readFileSync(docPath, "utf8");

    if (doc.requireVersion !== false && !content.includes(canonicalVersion)) {
      errors.push(`${doc.file}: missing canonical version "${canonicalVersion}"`);
    }

    for (const section of doc.sections) {
      if (!section.pattern.test(content)) {
        errors.push(`${doc.file}: missing required core section "${section.label}"`);
      }
    }

    for (const rule of doc.forbid || []) {
      if (rule.pattern.test(content)) {
        errors.push(`${doc.file}: contains forbidden content "${rule.label}"`);
      }
    }

    const isMarkdown = doc.file.endsWith(".md");
    const refs = extractRelativeRefs(content, isMarkdown);
    const docDir = path.dirname(docPath);

    for (const relRef of refs) {
      const fromDocDir = path.resolve(docDir, relRef);
      const exists =
        doc.file === "site/index.html"
          ? resolveSiteAssetExists(rootDir, relRef)
          : fs.existsSync(fromDocDir);
      if (!exists) {
        errors.push(`${doc.file}: broken relative link/image "${relRef}"`);
      }
    }
  }

  for (const relPath of NO_STALE_REFS_FILES) {
    const fullPath = path.join(rootDir, relPath);
    if (!fs.existsSync(fullPath)) continue;
    const content = fs.readFileSync(fullPath, "utf8");
    if (/\bspotifyd\b/i.test(content)) {
      errors.push(`${relPath}: contains phantom "spotifyd" reference`);
    }
    if (/node(?:\.js)?\s+20\b/i.test(content)) {
      errors.push(`${relPath}: contains stale Node 20 reference (expected Node 22)`);
    }
  }

  errors.push(...checkSite(rootDir));

  if (errors.length > 0) {
    console.error("Docs sync check FAILED:");
    for (const err of errors) {
      console.error(`  - ${err}`);
    }
    process.exit(1);
  }

  console.log(
    `Docs sync check PASSED: version ${canonicalVersion}, ${DOC_TARGETS.length} files verified, site CSP/dashboard checks passed, all core sections and relative links valid.`,
  );
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  runCli();
}
