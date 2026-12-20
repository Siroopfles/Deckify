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

$categories = [ordered]@{
  "RATE_LIMIT"  = "(?i)rate\s*limit|SpotifyRateLimitError|circuit breaker|\b429\b|retry-after"
  "AUTH"        = "(?i)unauthorized|\b401\b|\b403\b|token expired|invalid_grant|oauth.*fail|forbidden"
  "TIMEOUT"     = "(?i)timeout|timed out|deadline exceeded"
  "NETWORK"     = "(?i)ConnectionError|ConnectionRefused|ECONNREFUSED|ECONNRESET|broken pipe|Bad Gateway|\b50[234]\b|ssl.*error|URLError"
  "PYTHON_EXC"  = "(?i)Traceback|KeyError|TypeError|AttributeError|ValueError|RuntimeError|OSError|ImportError|NameError|ZeroDivisionError|Exception"
  "RPC_FAIL"    = "(?i)validation_error|RpcError|fallback failed|failed to |CRITICAL|FATAL|CRASH|\bERROR\b"
}

$classified = [ordered]@{}
$allErrorLines = New-Object System.Collections.Generic.List[string]
$seenLines = @{}
foreach ($cat in $categories.Keys) {
  $pattern = $categories[$cat]
  $hits = @($captured | Where-Object { $_ -notmatch "\[wsrouter\]\[DEBUG\]" -and $_ -match $pattern })
  if ($hits.Count -gt 0) {
    $classified[$cat] = $hits
    foreach ($h in $hits) {
      if (-not $seenLines.ContainsKey($h)) {
        $seenLines[$h] = $true
        $allErrorLines.Add("[$cat] $h")
      }
    }
  }
}

$warnMatches = @($captured | Where-Object {
  $_ -notmatch "\[wsrouter\]\[DEBUG\]" -and
  $_ -match "(?i)\bWARN\b|WARNING|deprecated|retry" -and
  -not $seenLines.ContainsKey($_)
})

$summaryParts = @()
foreach ($cat in $classified.Keys) {
  $summaryParts += "$cat=$($classified[$cat].Count)"
}
$catSummary = if ($summaryParts.Count -gt 0) { $summaryParts -join ", " } else { "none" }

$header = @(
  "=== STEAM MACHINE LOG DIFF ===",
  "Target:     $Target",
  "Window:     $($marker.startedAt) -> $(Get-Date -Format 'o')",
  "Highlights: $($allErrorLines.Count) error/issue line(s), $($warnMatches.Count) warning line(s)",
  "Categories: $catSummary",
  ""
)
if ($allErrorLines.Count -gt 0) {
  $header += "--- CATEGORIZED ERROR / ISSUE HIGHLIGHTS ---"
  $header += ($allErrorLines | Select-Object -First 40)
  $header += ""
}
if ($warnMatches.Count -gt 0) {
  $header += "--- WARNING HIGHLIGHTS ---"
  $header += ($warnMatches | Select-Object -First 20)
  $header += ""
}
$full = ($header -join "`n") + "`n" + $text
Set-Content -Path $OutFile -Value $full -Encoding UTF8
Write-Host ($header -join "`n")
Write-Host "[LOG-WATCH] Saved full log diff ($($captured.Count) raw lines) -> $OutFile"
