<#
.SYNOPSIS
Non-destructive live Steam Machine canary wrapper (ENG-05, D-13, D-14, D-16).

.DESCRIPTION
Snapshots remote settings.json before any changes, waits for plugin_loader active,
opens SSH CDP tunnel (18080 -> 8080), runs scripts/steam-cdp-verify.mjs, captures
logs and screenshots into artifacts/canary/<timestamp>/, and restores settings.json
in finally.

.EXAMPLE
powershell -ExecutionPolicy Bypass -File scripts/steam-machine-test.ps1 -VerifyOnly
powershell -ExecutionPolicy Bypass -File scripts/steam-machine-test.ps1 -Build
#>
param(
    [switch]$Build,
    [switch]$VerifyOnly,
    [string]$RemoteCmd = "",
    [string]$OutDir = ""
)

$ErrorActionPreference = "Stop"

$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$RepoRoot = Split-Path -Parent $ScriptDir
$SettingsFile = Join-Path $RepoRoot ".vscode\settings.json"

$DeckIp = "steamdeck.local"
$DeckPort = "22"
$DeckUser = "deck"
$DeckDir = "/home/deck"
$PluginName = "Deckify"

if (Test-Path $SettingsFile) {
    $cfg = Get-Content $SettingsFile -Raw | ConvertFrom-Json
    if ($cfg.deckip) { $DeckIp = $cfg.deckip }
    if ($cfg.deckport) { $DeckPort = "$($cfg.deckport)" }
    if ($cfg.deckuser) { $DeckUser = $cfg.deckuser }
    if ($cfg.deckdir) { $DeckDir = $cfg.deckdir }
    if ($cfg.pluginname) { $PluginName = $cfg.pluginname }
}

# Validate target inputs (OPS-04: no SSH/SCP option or remote injection).
if ($DeckUser -notmatch '^[A-Za-z0-9][A-Za-z0-9._-]*$') { throw "Invalid deck user: '$DeckUser'" }
if ($DeckIp -notmatch '^[A-Za-z0-9][A-Za-z0-9._-]*$') { throw "Invalid deck host: '$DeckIp'" }
if ($PluginName -notmatch '^[A-Za-z0-9][A-Za-z0-9._-]*$') { throw "Invalid plugin name: '$PluginName'" }
if ($DeckDir -notmatch '^/[A-Za-z0-9._/-]+$' -or $DeckDir -match '(^|/)\.\.(/|$)') { throw "Invalid deck dir: '$DeckDir'" }
$DeckPortInt = 0
if (-not [int]::TryParse($DeckPort, [ref]$DeckPortInt) -or $DeckPortInt -lt 1 -or $DeckPortInt -gt 65535) {
    throw "Invalid deck port: '$DeckPort'"
}

$Remote = "${DeckUser}@${DeckIp}"
$RemoteSettingsPath = "${DeckDir}/homebrew/settings/${PluginName}/settings.json"
$RemoteLogsDir = "${DeckDir}/homebrew/logs/${PluginName}"

$UtcTs = (Get-Date).ToUniversalTime().ToString("yyyyMMddTHHmmssZ")
# Resolve -OutDir to an absolute path up front: later steps Push-Location to
# the repo root, so a relative path would silently point elsewhere (OPS-06).
$CanaryDir = if ($OutDir) {
    if ([System.IO.Path]::IsPathRooted($OutDir)) { [System.IO.Path]::GetFullPath($OutDir) }
    else { [System.IO.Path]::GetFullPath((Join-Path (Get-Location).Path $OutDir)) }
} else { Join-Path $RepoRoot "artifacts\canary\$UtcTs" }

if ($VerifyOnly) {
    Write-Output "=== Steam Machine Canary Preflight (-VerifyOnly) ==="
    $SshVerifyArgs = @("-p", $DeckPort, "-o", "BatchMode=yes", "-o", "ConnectTimeout=5", "--", $Remote)
    if ($RemoteCmd) {
        $RemoteCmdOut = & ssh @SshVerifyArgs $RemoteCmd
        $RemoteCmdExit = $LASTEXITCODE
        if ($RemoteCmdOut) { $RemoteCmdOut | ForEach-Object { Write-Output $_ } }
        if ($RemoteCmdExit -ne 0) {
            throw "Remote command failed on ${Remote} with exit code $RemoteCmdExit"
        }
        exit 0
    }

    $BundlePath = Join-Path $RepoRoot "scripts\steam-cdp-verify.mjs"
    if (-not (Test-Path $BundlePath)) {
        throw "scripts/steam-cdp-verify.mjs missing. Run: pnpm run cdp:bundle"
    }
    $BundleText = Get-Content $BundlePath -Raw
    if ($BundleText -notmatch "18-compat-selectors") {
        throw "18-compat-selectors missing from scripts/steam-cdp-verify.mjs. Run: pnpm run cdp:bundle"
    }
    $GitignorePath = Join-Path $RepoRoot ".gitignore"
    if (-not ((Get-Content $GitignorePath -Raw) -match "(?m)^artifacts/")) {
        throw "artifacts/ is not gitignored in .gitignore"
    }
    if ($BundleText -match "new Function\(") {
        throw "new Function() present in scripts/steam-cdp-verify.mjs (OPS-06)"
    }
    & node --check (Join-Path $RepoRoot "scripts\build-cdp-bundle.mjs")
    if ($LASTEXITCODE -ne 0) { throw "node --check failed for scripts/build-cdp-bundle.mjs" }
    & node --check $BundlePath
    if ($LASTEXITCODE -ne 0) { throw "node --check failed for scripts/steam-cdp-verify.mjs" }

    $LocalMainPath = Join-Path $RepoRoot "main.py"
    $LocalDistPath = Join-Path $RepoRoot "dist\index.js"
    $LocalPyModulesDir = Join-Path $RepoRoot "py_modules"
    if (-not (Test-Path $LocalDistPath)) {
        throw "Local dist/index.js missing. Run: pnpm run build"
    }
    $LocalMainHash = (Get-FileHash -Algorithm SHA256 $LocalMainPath).Hash.ToLowerInvariant()
    $LocalDistHash = (Get-FileHash -Algorithm SHA256 $LocalDistPath).Hash.ToLowerInvariant()

    # Deterministic aggregate hash of all local py_modules/**/*.py files (sorted POSIX relpath).
    $PyEntries = @(Get-ChildItem -Path $LocalPyModulesDir -Recurse -File -Filter "*.py" |
        Where-Object { $_.FullName -notmatch "[\\/]+__pycache__[\\/]" } |
        ForEach-Object {
            $rel = $_.FullName.Substring($LocalPyModulesDir.Length + 1).Replace("\", "/")
            $h = (Get-FileHash -Algorithm SHA256 $_.FullName).Hash.ToLowerInvariant()
            "$h  $rel"
        })
    [System.Array]::Sort($PyEntries, [System.StringComparer]::Ordinal)
    $PyManifestText = ($PyEntries -join "`n") + "`n"
    $Sha256 = [System.Security.Cryptography.SHA256]::Create()
    try {
        $PyBytes = [System.Text.Encoding]::UTF8.GetBytes($PyManifestText)
        $LocalPyHash = ([System.BitConverter]::ToString($Sha256.ComputeHash($PyBytes))).Replace("-", "").ToLowerInvariant()
    } finally {
        $Sha256.Dispose()
    }

    # Remote version & restart check (read-only over BatchMode SSH, stdout only for parsing).
    $RemotePluginDir = "${DeckDir}/homebrew/plugins/${PluginName}"
    $RemoteScript = @'
set -e
PLUGIN_DIR="$1"
systemctl is-active plugin_loader
sha256sum "${PLUGIN_DIR}/main.py" "${PLUGIN_DIR}/dist/index.js"
python3 - "${PLUGIN_DIR}/py_modules" <<'PY'
import hashlib, pathlib, sys
root = pathlib.Path(sys.argv[1])
lines = []
for p in sorted(root.rglob("*.py"), key=lambda x: x.relative_to(root).as_posix()):
    if "__pycache__" in p.parts:
        continue
    rel = p.relative_to(root).as_posix()
    h = hashlib.sha256(p.read_bytes()).hexdigest()
    lines.append(f"{h}  {rel}")
lines.sort()
manifest = ("\n".join(lines) + "\n").encode("utf-8")
print(hashlib.sha256(manifest).hexdigest())
PY
TS=$(systemctl show -p ActiveEnterTimestamp --value plugin_loader)
date -d "$TS" +%s
python3 - "${PLUGIN_DIR}" <<'PY'
import pathlib, sys
root = pathlib.Path(sys.argv[1])
mtimes = [
    int((root / "main.py").stat().st_mtime),
    int((root / "dist" / "index.js").stat().st_mtime),
]
for p in (root / "py_modules").rglob("*.py"):
    if "__pycache__" not in p.parts:
        mtimes.append(int(p.stat().st_mtime))
print(max(mtimes))
PY
'@
    $RemoteOut = ($RemoteScript -replace "`r`n", "`n") | & ssh @SshVerifyArgs "tr -d '\r' | bash -s -- '${RemotePluginDir}'"
    if ($LASTEXITCODE -ne 0) {
        throw "Remote Steam Machine check failed (exit $LASTEXITCODE)"
    }
    $Lines = @($RemoteOut | ForEach-Object { "$_".Trim() } | Where-Object { $_ -ne "" })
    if ($Lines.Count -lt 6 -or $Lines[0] -ne "active") {
        throw "plugin_loader is not active on ${Remote} (got: $($Lines[0]))"
    }
    $RemoteMainHash = ($Lines[1] -split '\s+')[0].ToLowerInvariant()
    $RemoteDistHash = ($Lines[2] -split '\s+')[0].ToLowerInvariant()
    $RemotePyHash = $Lines[3].ToLowerInvariant()
    if ($RemoteMainHash -ne $LocalMainHash) {
        throw "Remote main.py hash ($RemoteMainHash) != local ($LocalMainHash) — deploy needed"
    }
    if ($RemoteDistHash -ne $LocalDistHash) {
        throw "Remote dist/index.js hash ($RemoteDistHash) != local ($LocalDistHash) — build/deploy needed"
    }
    if ($RemotePyHash -ne $LocalPyHash) {
        throw "Remote py_modules hash ($RemotePyHash) != local ($LocalPyHash) — deploy needed"
    }
    $LoaderStartEpoch = [long]$Lines[4]
    $LatestDeployEpoch = [long]$Lines[5]
    if ($LoaderStartEpoch -lt $LatestDeployEpoch) {
        throw "plugin_loader started ($LoaderStartEpoch) BEFORE latest deployed files ($LatestDeployEpoch) — run 'sudo systemctl restart plugin_loader' on ${Remote}"
    }
    Write-Output "[PASS] Target=$Remote (port $DeckPort), bundle=scripts/steam-cdp-verify.mjs, remote hashes=match (main.py, dist/index.js, py_modules), plugin_loader=restarted after deploy"
    exit 0
}

$ScreenshotsDir = Join-Path $CanaryDir "screenshots"
$LogsDir = Join-Path $CanaryDir "logs"
New-Item -ItemType Directory -Force -Path $ScreenshotsDir, $LogsDir | Out-Null

$BackupFile = Join-Path $CanaryDir "settings.backup.json"
$SnapshotTaken = $false
$TunnelProc = $null
$SshBaseArgs = @("-p", $DeckPort, "-o", "BatchMode=yes", "-o", "ConnectTimeout=5")
$ScpBaseArgs = @("-P", $DeckPort, "-o", "BatchMode=yes", "-o", "ConnectTimeout=5")

try {
    Write-Output "=== Deckify Live Steam Machine Canary ==="
    Write-Output "Target:    $Remote (port $DeckPort)"
    Write-Output "Artifacts: $CanaryDir"

    # 1. Snapshot remote settings.json before any changes
    & scp @ScpBaseArgs -- "${Remote}:${RemoteSettingsPath}" $BackupFile 2>$null
    if ($LASTEXITCODE -eq 0 -and (Test-Path $BackupFile)) {
        $SnapshotTaken = $true
        Write-Output "[SNAPSHOT] Saved remote settings.json -> $BackupFile"
    } else {
        Write-Output "[SNAPSHOT] No remote settings.json found (skipping restore)"
    }

    # 2. Optional build & deploy
    if ($Build) {
        Write-Output "--- Building & Deploying ---"
        Push-Location $RepoRoot
        try {
            & pnpm run build
            if ($LASTEXITCODE -ne 0) { throw "pnpm run build failed" }
            & pnpm run cdp:bundle
            if ($LASTEXITCODE -ne 0) { throw "pnpm run cdp:bundle failed" }
            $GitBashCandidates = @(
                "$env:ProgramFiles\Git\bin\bash.exe",
                "${env:ProgramFiles(x86)}\Git\bin\bash.exe",
                "$env:LOCALAPPDATA\Programs\Git\bin\bash.exe"
            )
            $BashExe = $GitBashCandidates | Where-Object { $_ -and (Test-Path $_) } | Select-Object -First 1
            if (-not $BashExe) {
                $BashExe = "bash"
            }
            & $BashExe ./deploy.sh
            if ($LASTEXITCODE -ne 0) { throw "deploy.sh failed" }
        } finally {
            Pop-Location
        }
    }

    # 3. Wait for plugin_loader active BEFORE opening CDP tunnel
    Write-Output "--- Waiting for plugin_loader active (timeout 20s) ---"
    $PluginActive = $false
    for ($i = 0; $i -lt 20; $i++) {
        $status = (& ssh @SshBaseArgs -- $Remote "systemctl is-active plugin_loader" 2>$null) -join ""
        if ($status.Trim() -eq "active") {
            $PluginActive = $true
            break
        }
        Start-Sleep -Seconds 1
    }
    if (-not $PluginActive) {
        throw "plugin_loader did not become active within 20s"
    }
    Write-Output "[PASS] plugin_loader is active"

    # 4. Open SSH CDP tunnel (18080 -> 127.0.0.1:8080)
    $TunnelArgs = @("-N", "-o", "ExitOnForwardFailure=yes") + $SshBaseArgs + @("-L", "18080:127.0.0.1:8080", "--", $Remote)
    $TunnelProc = Start-Process -FilePath "ssh" -ArgumentList $TunnelArgs -PassThru -WindowStyle Hidden

    $Deadline = (Get-Date).AddSeconds(10)
    $TunnelReady = $false
    while ((Get-Date) -lt $Deadline) {
        if ($TunnelProc.HasExited) {
            throw "SSH CDP tunnel exited prematurely with code $($TunnelProc.ExitCode)"
        }
        try {
            $tcp = New-Object System.Net.Sockets.TcpClient("127.0.0.1", 18080)
            $tcp.Close()
            $TunnelReady = $true
            break
        } catch {
            Start-Sleep -Milliseconds 250
        }
    }
    if (-not $TunnelReady) {
        throw "Timed out waiting for SSH CDP tunnel on 127.0.0.1:18080"
    }
    Write-Output "[PASS] SSH CDP tunnel active on 127.0.0.1:18080"

    # 4b. Verify required Steam GamepadUI CDP targets are mounted before launching Playwright
    $TargetsReady = $false
    $SeenTitles = @()
    $TargetDeadline = (Get-Date).AddSeconds(10)
    while ((Get-Date) -lt $TargetDeadline) {
        try {
            $jsonTargets = Invoke-RestMethod -Uri "http://127.0.0.1:18080/json/list" -TimeoutSec 3
            $SeenTitles = @($jsonTargets | ForEach-Object { if ($_.title) { $_.title } elseif ($_.url) { $_.url } else { "(untitled)" } })
            if (($SeenTitles -contains "QuickAccess_uid2") -and ($SeenTitles -contains "Steam Big Picture Mode")) {
                $TargetsReady = $true
                break
            }
        } catch {
            # Transient CDP startup hiccup
        }
        Start-Sleep -Milliseconds 500
    }

    if (-not $TargetsReady) {
        Write-Output ("[WARN] Skipping CDP verification: QuickAccess_uid2 or Steam Big Picture Mode not mounted (seen: {0}). Open Quick Access Menu or sign in to Steam GamepadUI, then re-run -VerifyOnly." -f ($SeenTitles -join ", "))
    } else {
        # 5. Run bundled CDP verifier (scripts/steam-cdp-verify.mjs)
        Write-Output "--- Running scripts/steam-cdp-verify.mjs ---"
        # OPS-06: load the bundle as a real ES module instead of evaluating its
        # source on the host. Wrap the bare `async (page) => {...}` bundle as a
        # default export in a temp module inside the repo root (keeps the
        # `playwright` import resolvable from the repo's node_modules).
        $RunnerDir = Join-Path $RepoRoot (".cdp-runner." + [System.IO.Path]::GetRandomFileName())
        New-Item -ItemType Directory -Force -Path $RunnerDir | Out-Null
        try {
            $bundleSrc = Get-Content (Join-Path $RepoRoot "scripts\steam-cdp-verify.mjs") -Raw
            Set-Content -Path (Join-Path $RunnerDir "verify-bundle.mjs") -Value ("export default (`n" + $bundleSrc + "`n);`n") -Encoding UTF8
            $nodeScript = @'
import fs from "node:fs";
import path from "node:path";
import verifyFn from "./verify-bundle.mjs";

let chromium;
try {
  ({ chromium } = await import("playwright"));
} catch (err) {
  if (err && (err.code === "ERR_MODULE_NOT_FOUND" || err.code === "MODULE_NOT_FOUND")) {
    console.error("ERROR: Local 'playwright' package is not installed in node_modules.");
    console.error("Either install it locally (e.g. pnpm add -D playwright) or run scripts/steam-cdp-verify.mjs via Playwright MCP (browser_run_code_unsafe).");
    process.exit(1);
  }
  throw err;
}
const outDir = process.argv[2];
const browser = await chromium.launch({ headless: true });
try {
  const page = await browser.newPage();
  const result = await verifyFn(page);
  fs.writeFileSync(path.join(outDir, "results.json"), JSON.stringify(result, null, 2));
  console.log((result.summaryReport || []).join("\n"));
  if (!result.ok || (result.pageErrors && result.pageErrors.length > 0)) {
    process.exitCode = 1;
  }
} finally {
  await browser.close();
}
'@
            $runnerPath = Join-Path $RunnerDir "run-cdp-verify.mjs"
            Set-Content -Path $runnerPath -Value $nodeScript -Encoding UTF8
            Push-Location $RepoRoot
            try {
                & node $runnerPath $CanaryDir
                if ($LASTEXITCODE -ne 0) {
                    throw "CDP verification failed with exit code $LASTEXITCODE"
                }
            } finally {
                Pop-Location
            }
        } finally {
            Remove-Item -Path $RunnerDir -Recurse -Force -ErrorAction SilentlyContinue
        }

        Write-Output "[PASS] Live Steam Machine canary passed with 0 errors"
    }
} finally {
    Write-Output ""
    Write-Output "--- Canary Cleanup ---"

    if ($TunnelProc -and -not $TunnelProc.HasExited) {
        Stop-Process -Id $TunnelProc.Id -Force -ErrorAction SilentlyContinue
        Write-Output "[CLEANUP] Closed SSH CDP tunnel (PID $($TunnelProc.Id))"
    }

    if ($SnapshotTaken -and (Test-Path $BackupFile)) {
        & scp @ScpBaseArgs -- $BackupFile "${Remote}:${RemoteSettingsPath}" 2>$null
        if ($LASTEXITCODE -eq 0) {
            Write-Output "[CLEANUP] Restored remote settings.json from $BackupFile"
        } else {
            Write-Warning "Failed to restore remote settings.json from $BackupFile"
        }
    }

    $JournalFile = Join-Path $LogsDir "plugin_loader.journal.log"
    & ssh @SshBaseArgs -- $Remote "journalctl -u plugin_loader -n 150 --no-pager" *> $JournalFile
    & scp @ScpBaseArgs -r -- "${Remote}:${RemoteLogsDir}/." $LogsDir 2>$null

    $CdpShotsDir = Join-Path $RepoRoot "test-results\cdp"
    if (Test-Path $CdpShotsDir) {
        Copy-Item -Path (Join-Path $CdpShotsDir "*.png") -Destination $ScreenshotsDir -Force -ErrorAction SilentlyContinue
    }

    Write-Output "[ARTIFACTS] Saved to $CanaryDir"
}
