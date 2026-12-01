<#
.SYNOPSIS
Manages a clean, self-cleaning SSH tunnel to the Steam Machine CEF CDP port (18080 -> 8080)
and optionally executes a command while the tunnel is active, always tearing down the tunnel in finally.

.EXAMPLE
powershell -ExecutionPolicy Bypass -File scripts/steam-cdp-test.ps1 -Command "node -e '...'"
#>
param(
    [string]$Target = "deck@192.168.178.208",
    [int]$LocalPort = 18080,
    [int]$RemotePort = 8080,
    [string]$Command = "",
    [switch]$VerifyHealth
)

$ErrorActionPreference = "Stop"
$sshArgs = @(
    "-N",
    "-o", "BatchMode=yes",
    "-o", "ConnectTimeout=5",
    "-o", "ExitOnForwardFailure=yes",
    "-L", "${LocalPort}:127.0.0.1:${RemotePort}",
    $Target
)

$proc = Start-Process -FilePath "ssh" -ArgumentList $sshArgs -PassThru -WindowStyle Hidden
try {
    $deadline = (Get-Date).AddSeconds(8)
    $ready = $false
    while ((Get-Date) -lt $deadline) {
        if ($proc.HasExited) {
            throw "SSH tunnel exited prematurely with code $($proc.ExitCode)"
        }
        try {
            $client = New-Object System.Net.Sockets.TcpClient("127.0.0.1", $LocalPort)
            $client.Close()
            $ready = $true
            break
        } catch {
            Start-Sleep -Milliseconds 200
        }
    }
    if (-not $ready) {
        throw "Timed out waiting for SSH tunnel on 127.0.0.1:$LocalPort"
    }

    Write-Output "[PASS] SSH CDP tunnel active on 127.0.0.1:$LocalPort -> ${Target}:127.0.0.1:$RemotePort (PID $($proc.Id))"
    if ($Command) {
        Invoke-Expression $Command
        if ($LASTEXITCODE -ne 0) {
            exit $LASTEXITCODE
        }
    } else {
        $resp = Invoke-WebRequest -Uri "http://127.0.0.1:$LocalPort/json/list" -UseBasicParsing -TimeoutSec 5
        $targets = ($resp.Content | ConvertFrom-Json) | ForEach-Object { $_.title } | Where-Object { $_ }
        Write-Output "[PASS] CDP targets reachable: $($targets -join ', ')"
    }
} finally {
    if ($proc -and -not $proc.HasExited) {
        Stop-Process -Id $proc.Id -Force -ErrorAction SilentlyContinue
        Write-Output "[CLEANUP] Closed SSH CDP tunnel (PID $($proc.Id))"
    }
    if ($VerifyHealth) {
        $healthOut = ssh -o BatchMode=yes -o ConnectTimeout=5 $Target 'echo "plugin_loader=$(systemctl is-active plugin_loader)"; pgrep -af "[p]arec" || echo NO_PAREC'
        Write-Output "[HEALTH] $($healthOut -join ' | ')"
    }
}
