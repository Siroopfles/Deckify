import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");

function readJson(relPath) {
  const fullPath = path.join(ROOT, relPath);
  return JSON.parse(fs.readFileSync(fullPath, "utf8"));
}

const packageJson = readJson("package.json");
const canonicalVersion = packageJson.version;

if (!canonicalVersion || typeof canonicalVersion !== "string") {
  console.error("ERROR: package.json is missing a valid version string.");
  process.exit(1);
}

const pluginJsonPath = path.join(ROOT, "plugin.json");
if (!fs.existsSync(pluginJsonPath)) {
  console.error("ERROR: plugin.json is missing.");
  process.exit(1);
}
const pluginJson = JSON.parse(fs.readFileSync(pluginJsonPath, "utf8"));
if (!pluginJson.name || typeof pluginJson.name !== "string") {
  console.error("ERROR: plugin.json is missing a valid name string.");
  process.exit(1);
}
if (!pluginJson.author || typeof pluginJson.author !== "string") {
  console.error("ERROR: plugin.json is missing a valid author string.");
  process.exit(1);
}
if (pluginJson.api_version !== 1) {
  console.error(`ERROR: plugin.json api_version (${pluginJson.api_version}) must be 1.`);
  process.exit(1);
}
if (pluginJson.publish?.image && pluginJson.publish.image.includes("adv-inn")) {
  console.error("ERROR: plugin.json publish.image must not reference upstream adv-inn.");
  process.exit(1);
}
if (pluginJson.version !== undefined && pluginJson.version !== canonicalVersion) {
  console.error(
    `ERROR: plugin.json version (${pluginJson.version}) does not match package.json (${canonicalVersion}).`,
  );
  process.exit(1);
}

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

function resolveSiteAssetExists(relRef) {
  const normalized = relRef.replace(/\\/g, "/").replace(/^\.\//, "");
  // GitHub Pages deploy copies site/* -> _site/ and assets/ -> _site/assets/.
  if (normalized.startsWith("assets/")) {
    return fs.existsSync(path.resolve(ROOT, normalized));
  }
  return fs.existsSync(path.resolve(ROOT, "site", normalized));
}

function checkTargetBlankRel(content, fileLabel) {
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

const errors = [];

for (const doc of DOC_TARGETS) {
  const docPath = path.join(ROOT, doc.file);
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
        ? resolveSiteAssetExists(relRef)
        : fs.existsSync(fromDocDir);
    if (!exists) {
      errors.push(`${doc.file}: broken relative link/image "${relRef}"`);
    }
  }

  if (doc.file === "site/index.html") {
    errors.push(...checkTargetBlankRel(content, doc.file));
  }
}

for (const relPath of NO_STALE_REFS_FILES) {
  const fullPath = path.join(ROOT, relPath);
  if (!fs.existsSync(fullPath)) continue;
  const content = fs.readFileSync(fullPath, "utf8");
  if (/\bspotifyd\b/i.test(content)) {
    errors.push(`${relPath}: contains phantom "spotifyd" reference`);
  }
  if (/node(?:\.js)?\s+20\b/i.test(content)) {
    errors.push(`${relPath}: contains stale Node 20 reference (expected Node 22)`);
  }
}

if (errors.length > 0) {
  console.error("Docs sync check FAILED:");
  for (const err of errors) {
    console.error(`  - ${err}`);
  }
  process.exit(1);
}

console.log(
  `Docs sync check PASSED: version ${canonicalVersion}, ${DOC_TARGETS.length} files verified, all core sections and relative links valid.`,
);
