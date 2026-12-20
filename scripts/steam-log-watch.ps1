<#
.SYNOPSIS
  Read-only Steam Machine log marker & diff collector for Deckify CDP runs.
.EXAMPLE
  powershell -ExecutionPolicy Bypass -File scripts/steam-log-watch.ps1 -Action start
  # ... run scripts/steam-cdp-verify.mjs ...
  powershell -ExecutionPolicy Bypass -File scripts/steam-log-watch.ps1 -Action stop
#>
param(
  [ValidateSet("start", "stop")]
  [string]$Action = "start",
  [string]$Target = "deck@192.168.178.208",
  [int]$Port = 22,
  [string]$StateFile = "test-results/cdp/log-marker.json",
  [string]$OutFile = "test-results/cdp/latest-steam-logs.txt"
)

$ErrorActionPreference = "Stop"
$dir = Split-Path -Parent $StateFile
if ($dir -and -not (Test-Path $dir)) {
  New-Item -ItemType Directory -Force -Path $dir | Out-Null
}

$logPath = "/home/deck/homebrew/logs/Deckify/deckify.log"
$sshArgs = @("-o", "BatchMode=yes", "-o", "ConnectTimeout=5", "-p", "$Port", $Target)

if ($Action -eq "start") {
  $remoteCmd = "date -u +%Y-%m-%dT%H:%M:%SZ; wc -l < '$logPath' 2>/dev/null || echo 0"
  $out = & ssh @sshArgs $remoteCmd
  if ($LASTEXITCODE -ne 0) {
    throw "SSH log marker failed (exit $LASTEXITCODE)"
  }
  $lines = @($out | ForEach-Object { $_.Trim() } | Where-Object { $_ -ne "" })
  $marker = @{
    target = $Target
    startedAt = $lines[0]
    deckifyLogLines = [int]$lines[1]
    logPath = $logPath
  }
  $marker | ConvertTo-Json | Set-Content -Path $StateFile -Encoding UTF8
  Write-Host "[LOG-WATCH] Marker saved: startedAt=$($marker.startedAt), deckifyLogLines=$($marker.deckifyLogLines) -> $StateFile"
  exit 0
}

if (-not (Test-Path $StateFile)) {
  throw "No log marker found at $StateFile. Run with -Action start first."
}
$marker = Get-Content -Path $StateFile -Raw | ConvertFrom-Json
$startLine = [int]$marker.deckifyLogLines + 1
$sinceTs = $marker.startedAt -replace "T", " " -replace "Z", " UTC"

$remoteStop = @"
echo '=== DECKIFY.LOG (NEW LINES SINCE LINE $startLine) ==='
if [ -f '$logPath' ]; then
  sed -n '${startLine},`$p' '$logPath' | tail -n 200
else
  echo '(deckify.log not found)'
fi
echo ''
echo '=== PLUGIN_LOADER JOURNAL (SINCE $sinceTs) ==='
journalctl -u plugin_loader --since '$sinceTs' --no-pager -n 120 2>/dev/null || echo '(journalctl unavailable)'
"@

$captured = & ssh @sshArgs $remoteStop
if ($LASTEXITCODE -ne 0) {
  throw "SSH log collection failed (exit $LASTEXITCODE)"
}
$text = ($captured -join "`n")
$errorMatches = @($captured | Where-Object { $_ -match "ERROR|Traceback|CRITICAL|Exception|validation_error" })
$warnMatches = @($captured | Where-Object { $_ -match "\bWARN\b|WARNING" })

$header = @(
  "=== STEAM MACHINE LOG DIFF ===",
  "Target:    $Target",
  "Window:    $($marker.startedAt) -> $(Get-Date -Format 'o')",
  "Highlights: $($errorMatches.Count) error/traceback line(s), $($warnMatches.Count) warning line(s)",
  ""
)
if ($errorMatches.Count -gt 0) {
  $header += "--- ERROR / TRACEBACK HIGHLIGHTS ---"
  $header += ($errorMatches | Select-Object -First 30)
  $header += ""
}
$full = ($header -join "`n") + "`n" + $text
Set-Content -Path $OutFile -Value $full -Encoding UTF8
Write-Host $full
Write-Host "`n[LOG-WATCH] Saved full log diff -> $OutFile"
