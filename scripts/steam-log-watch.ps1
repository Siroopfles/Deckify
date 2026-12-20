<#
.SYNOPSIS
  Read-only Steam Machine log marker & diff collector for Deckify CDP runs.
  Reads the active timestamped Decky log in /home/deck/homebrew/logs/Deckify/*.log
  AND all new non-debug lines from journalctl -u plugin_loader (no -n truncation).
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

$logDir = "/home/deck/homebrew/logs/Deckify"
$sshArgs = @("-o", "BatchMode=yes", "-o", "ConnectTimeout=5", "-p", "$Port", $Target)

if ($Action -eq "start") {
  $remoteStart = @"
date -u +%Y-%m-%dT%H:%M:%SZ
LATEST=`$(ls -1t '$logDir'/*.log 2>/dev/null | while IFS= read -r f; do [ -s "`$f" ] && printf '%s\n' "`$f" && break; done)
if [ -n "`$LATEST" ]; then
  printf '%s\n' "`$LATEST"
  wc -l < "`$LATEST" 2>/dev/null || echo 0
else
  echo ""
  echo 0
fi
"@
  $out = ($remoteStart -replace "`r`n", "`n") | & ssh @sshArgs "tr -d '\r' | bash -s"
  if ($LASTEXITCODE -ne 0) {
    throw "SSH log marker failed (exit $LASTEXITCODE)"
  }
  $lines = @($out | ForEach-Object { $_.Trim() })
  $marker = @{
    target = $Target
    startedAt = $lines[0]
    activeLogFile = if ($lines.Count -ge 2) { $lines[1] } else { "" }
    deckifyLogLines = if ($lines.Count -ge 3) { [int]$lines[2] } else { 0 }
    logDir = $logDir
  }
  $marker | ConvertTo-Json | Set-Content -Path $StateFile -Encoding UTF8
  Write-Host "[LOG-WATCH] Marker saved: startedAt=$($marker.startedAt), file=$($marker.activeLogFile), lines=$($marker.deckifyLogLines) -> $StateFile"
  exit 0
}

if (-not (Test-Path $StateFile)) {
  throw "No log marker found at $StateFile. Run with -Action start first."
}
$marker = Get-Content -Path $StateFile -Raw | ConvertFrom-Json
$sinceTs = $marker.startedAt -replace "T", " " -replace "Z", " UTC"
$prevFile = if ($marker.activeLogFile) { $marker.activeLogFile } else { "" }
$prevLines = if ($marker.deckifyLogLines) { [int]$marker.deckifyLogLines } else { 0 }
$startLine = $prevLines + 1

$remoteStop = @"
LATEST=`$(ls -1t '$logDir'/*.log 2>/dev/null | while IFS= read -r f; do [ -s "`$f" ] && printf '%s\n' "`$f" && break; done)
echo "=== ACTIVE DECKY LOG: `$LATEST ==="
if [ -n "`$LATEST" ]; then
  if [ "`$LATEST" = '$prevFile' ]; then
    sed -n '${startLine},`$p' "`$LATEST"
  else
    echo "(new log file rotated during run; showing full file)"
    cat "`$LATEST"
  fi
else
  echo "(no non-empty Decky log found in $logDir)"
fi
echo ""
echo "=== PLUGIN_LOADER JOURNAL (SINCE $sinceTs, FULL WINDOW) ==="
journalctl -u plugin_loader --since '$sinceTs' --no-pager 2>/dev/null || echo "(journalctl unavailable)"
"@

$captured = ($remoteStop -replace "`r`n", "`n") | & ssh @sshArgs "tr -d '\r' | bash -s"
if ($LASTEXITCODE -ne 0) {
  throw "SSH log collection failed (exit $LASTEXITCODE)"
}
$text = ($captured -join "`n")

$noisePattern = "\[wsrouter\]\[DEBUG\]|\[loader\]\[DEBUG\]: PLUGIN EMITTED EVENT:|Firing frontend event loader/plugin_event|Deckify loaded, settings:|Killing stale librespot"

$categories = [ordered]@{
  "RATE_LIMIT"      = "(?i)rate\s*limit|SpotifyRateLimitError|circuit breaker|\b429\b|retry-after"
  "AUTH"            = "(?i)unauthorized|\b401\b|\b403\b|token expired|invalid_grant|oauth.*fail|forbidden"
  "TIMEOUT"         = "(?i)timeout|timed out|deadline exceeded"
  "NETWORK"         = "(?i)ConnectionError|ConnectionRefused|ECONNREFUSED|ECONNRESET|broken pipe|Bad Gateway|\b50[234]\b|ssl.*error|URLError"
  "SPOTIFY_CONNECT" = "(?i)device not found|no active device|transfer.*fail|player.*command.*fail|playback.*restricted|premium required"
  "AUDIO_PIPEWIRE"  = "(?i)(pactl|pipewire|pulseaudio|sink-input|no such sink|stream restore|underrun|\bxrun\b|parec).*(fail|error|warn|not found|denied|timeout|missing|underrun|xrun)|no such sink|stream restore"
  "ENGINE"          = "(?i)(librespot|spotifyd).*(exit|fail|error|crash|kill|segfault|panic|refused|in use)|failed to start engine|segfault|port.*in use"
  "IMAGE_CSP"       = "(?i)Content Security Policy|\bCSP\b|image proxy.*fail|failed to fetch image|naturalWidth"
  "STORAGE_DB"      = "(?i)sqlite.*(error|lock|corrupt)|database is locked|disk full|no space left|permission denied|JSONDecodeError|corrupt.*settings|migration.*fail"
  "LYRICS_CANVAS"   = "(?i)(lrclib|lyrics|canvas|romanize).*(fail|error|timeout|exception)"
  "VOICE_MODEL"     = "(?i)(whisper|onnx|voice.*model).*(fail|error|checksum|sha256|corrupt|missing)"
  "SUBPROCESS"      = "(?i)CalledProcessError|FileNotFoundError|LD_LIBRARY_PATH|broken symlink|non-zero exit"
  "PYTHON_EXC"      = "(?i)Traceback|KeyError|TypeError|AttributeError|ValueError|RuntimeError|OSError|ImportError|NameError|ZeroDivisionError|Exception"
  "RPC_FAIL"        = "(?i)validation_error|RpcError|fallback failed|failed to |CRITICAL|FATAL|CRASH|\bERROR\b"
}

$classified = [ordered]@{}
$allErrorLines = New-Object System.Collections.Generic.List[string]
$seenLines = @{}
foreach ($cat in $categories.Keys) {
  $pattern = $categories[$cat]
  $hits = @($captured | Where-Object { $_ -notmatch $noisePattern -and $_ -match $pattern })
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

# Detect SLOW_RPC (>=2s) from wsrouter Started/Removing timestamps across FULL journal window
$rpcStarts = @{}
$slowRpcs = New-Object System.Collections.Generic.List[string]
foreach ($line in $captured) {
  if ($line -match "^([A-Z][a-z]{2}\s+\d+\s+\d{2}:\d{2}:\d{2}).*Started PY call .* ID (\d+)") {
    $rpcStarts[$Matches[2]] = $Matches[1]
  } elseif ($line -match "^([A-Z][a-z]{2}\s+\d+\s+\d{2}:\d{2}:\d{2}).*Removing pending response with ID (\d+)") {
    $id = $Matches[2]
    if ($rpcStarts.ContainsKey($id)) {
      try {
        $t0 = [datetime]::ParseExact($rpcStarts[$id], "MMM d HH:mm:ss", [System.Globalization.CultureInfo]::InvariantCulture)
        $t1 = [datetime]::ParseExact($Matches[1], "MMM d HH:mm:ss", [System.Globalization.CultureInfo]::InvariantCulture)
        $sec = ($t1 - $t0).TotalSeconds
        if ($sec -ge 2) {
          $slowRpcs.Add("[SLOW_RPC] ID=$id took $([math]::Round($sec, 1))s ($($rpcStarts[$id]) -> $($Matches[1]))")
        }
      } catch {}
      $rpcStarts.Remove($id)
    }
  }
}
if ($slowRpcs.Count -gt 0) {
  $classified["SLOW_RPC"] = @($slowRpcs)
}

$warnMatches = @($captured | Where-Object {
  $_ -notmatch $noisePattern -and
  $_ -match "(?i)\bWARN\b|WARNING|deprecated|retry" -and
  -not $seenLines.ContainsKey($_)
})

$summaryParts = @()
foreach ($cat in $classified.Keys) {
  $summaryParts += "$cat=$($classified[$cat].Count)"
}
$catSummary = if ($summaryParts.Count -gt 0) { $summaryParts -join ", " } else { "none" }

# Detect if journalctl rotated away early lines (compare earliest wsrouter timestamp with marker)
$journalNotice = ""
$firstJournalLine = $captured | Where-Object { $_ -match "^[A-Z][a-z]{2}\s+\d+\s+\d{2}:\d{2}:\d{2}.*PluginLoader" } | Select-Object -First 1
if ($firstJournalLine -and $firstJournalLine -match "^([A-Z][a-z]{2}\s+\d+\s+\d{2}:\d{2}:\d{2})") {
  $firstTs = $Matches[1]
  $journalNotice = "Journal earliest entry: $firstTs (marker: $sinceTs — rely on active Decky log for full window if rotated)"
}

$header = @(
  "=== STEAM MACHINE LOG DIFF ===",
  "Target:     $Target",
  "Window:     $($marker.startedAt) -> $(Get-Date -Format 'o')",
  "Highlights: $($allErrorLines.Count) error/issue line(s), $($slowRpcs.Count) slow RPC(s), $($warnMatches.Count) warning line(s)",
  "Categories: $catSummary"
)
if ($journalNotice) {
  $header += $journalNotice
}
$header += ""
if ($allErrorLines.Count -gt 0) {
  $header += "--- CATEGORIZED ERROR / ISSUE HIGHLIGHTS ---"
  $header += ($allErrorLines | Select-Object -First 40)
  $header += ""
}
if ($slowRpcs.Count -gt 0) {
  $header += "--- SLOW RPC CALLS (>=2s) ---"
  $header += ($slowRpcs | Select-Object -First 20)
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
