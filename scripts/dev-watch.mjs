#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { spawn, execFile } from "node:child_process";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";

const execFileAsync = promisify(execFile);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..");

const DEBOUNCE_MS = 400;

function loadDeployConfig() {
  const settingsPath = path.join(REPO_ROOT, ".vscode", "settings.json");
  let parsed = {};
  if (fs.existsSync(settingsPath)) {
    try {
      const raw = fs.readFileSync(settingsPath, "utf8");
      parsed = JSON.parse(raw);
    } catch {
      parsed = {};
    }
  }

  const deckip = process.env.DECK_IP || parsed.deckip || "steamdeck.local";
  const deckport = String(process.env.DECK_PORT || parsed.deckport || "22");
  const deckuser = process.env.DECK_USER || parsed.deckuser || "deck";
  const deckdir = process.env.DECK_DIR || parsed.deckdir || "/home/deck";
  const pluginname = process.env.PLUGIN_NAME || parsed.pluginname || "Deckify";

  return {
    deckip,
    deckport,
    deckuser,
    deckdir,
    pluginname,
    remote: `${deckuser}@${deckip}`,
    remotePluginDir: `${deckdir.replace(/\/+$/, "")}/homebrew/plugins/${pluginname}`,
  };
}

/**
 * Strict allowlist (T-37-02): only sync built JS bundle (`dist/index.js`),
 * Python backend (`main.py`, `py_modules/**\/*.py`). Never sync `.env` or `tokens.json`.
 */
export function isAllowedSyncPath(relPath) {
  const normalized = relPath.replace(/\\/g, "/").replace(/^\.\//, "");
  if (normalized.includes("..") || normalized.startsWith("/")) return false;
  const base = path.posix.basename(normalized);
  if (base === ".env" || base === "tokens.json" || base.startsWith(".env.")) return false;
  if (normalized === "dist/index.js") return true;
  if (normalized === "main.py") return true;
  if (normalized.startsWith("py_modules/") && normalized.endsWith(".py") && !normalized.includes("__pycache__/")) {
    return true;
  }
  return false;
}

async function syncFilesAndRestart(files, config, dryRun) {
  const allowed = [...files].filter(isAllowedSyncPath);
  if (allowed.length === 0) return;

  const sshOpts = [
    "-o", "BatchMode=yes",
    "-o", "ConnectTimeout=5",
    "-o", "StrictHostKeyChecking=accept-new",
  ];

  for (const rel of allowed) {
    const localFile = path.join(REPO_ROOT, rel);
    if (!fs.existsSync(localFile)) continue;
    const remoteTarget = `${config.remote}:${config.remotePluginDir}/${rel}`;
    if (dryRun) {
      console.log(`[dev:sync --dry-run] scp -P ${config.deckport} ${rel} -> ${remoteTarget}`);
    } else {
      await execFileAsync("scp", ["-P", config.deckport, ...sshOpts, localFile, remoteTarget]);
      console.log(`[dev:sync] synced ${rel}`);
    }
  }

  const restartCmd = "sudo systemctl restart plugin_loader || systemctl restart plugin_loader";
  if (dryRun) {
    console.log(`[dev:sync --dry-run] ssh -p ${config.deckport} ${config.remote} "${restartCmd}"`);
  } else {
    await execFileAsync("ssh", ["-p", config.deckport, ...sshOpts, config.remote, restartCmd]);
    console.log("[dev:sync] restarted plugin_loader");
  }
}

function startWatchLoop(config, dryRun) {
  const pendingFiles = new Set();
  let timer = null;
  let syncing = false;

  const scheduleSync = (relPath) => {
    if (!isAllowedSyncPath(relPath)) return;
    pendingFiles.add(relPath.replace(/\\/g, "/"));
    if (timer) clearTimeout(timer);
    timer = setTimeout(async () => {
      if (syncing) return;
      syncing = true;
      const batch = new Set(pendingFiles);
      pendingFiles.clear();
      try {
        await syncFilesAndRestart(batch, config, dryRun);
      } catch (err) {
        console.error(`[dev:sync] sync/restart failed: ${err.message}`);
      } finally {
        syncing = false;
      }
    }, DEBOUNCE_MS);
  };

  console.log(`[dev:sync] target=${config.remote}:${config.remotePluginDir} (port ${config.deckport})`);

  const rollupCmd = process.platform === "win32" ? "npx.cmd" : "npx";
  const rollupProc = spawn(rollupCmd, ["rollup", "-c", "-w"], {
    cwd: REPO_ROOT,
    stdio: "inherit",
  });

  const watchers = [];
  const distDir = path.join(REPO_ROOT, "dist");
  if (fs.existsSync(distDir)) {
    watchers.push(
      fs.watch(distDir, (_event, filename) => {
        if (filename === "index.js") scheduleSync("dist/index.js");
      }),
    );
  }

  const mainPy = path.join(REPO_ROOT, "main.py");
  if (fs.existsSync(mainPy)) {
    watchers.push(
      fs.watch(mainPy, () => {
        scheduleSync("main.py");
      }),
    );
  }

  const pyModulesDir = path.join(REPO_ROOT, "py_modules");
  if (fs.existsSync(pyModulesDir)) {
    watchers.push(
      fs.watch(pyModulesDir, { recursive: true }, (_event, filename) => {
        if (filename) scheduleSync(path.posix.join("py_modules", filename.replace(/\\/g, "/")));
      }),
    );
  }

  const cleanup = () => {
    if (timer) clearTimeout(timer);
    for (const w of watchers) w.close();
    rollupProc.kill("SIGTERM");
  };

  process.on("SIGINT", cleanup);
  process.on("SIGTERM", cleanup);
  rollupProc.on("exit", (code) => {
    for (const w of watchers) w.close();
    process.exit(code ?? 0);
  });
}

function main() {
  const args = new Set(process.argv.slice(2));
  const config = loadDeployConfig();

  if (args.has("--check")) {
    const valid =
      isAllowedSyncPath("dist/index.js") &&
      isAllowedSyncPath("main.py") &&
      isAllowedSyncPath("py_modules/core/resilience.py") &&
      !isAllowedSyncPath(".env") &&
      !isAllowedSyncPath("tokens.json") &&
      !isAllowedSyncPath("../secret.txt");
    if (!valid) {
      console.error("[dev:sync --check] allowlist self-check failed");
      process.exit(1);
    }
    console.log(
      `[dev:sync --check] OK target=${config.remote}:${config.remotePluginDir} port=${config.deckport}`,
    );
    process.exit(0);
  }

  startWatchLoop(config, args.has("--dry-run"));
}

main();
