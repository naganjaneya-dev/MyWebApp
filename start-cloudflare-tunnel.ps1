[CmdletBinding()]
param(
    [ValidateRange(1, 65535)]
    [int]$ApiPort = 8000,

    [ValidateRange(1, 65535)]
    [int]$FrontendPort = 5173,

    [switch]$QuickTunnel,

    [string]$TunnelToken = $env:CLOUDFLARE_TUNNEL_TOKEN
)

$ErrorActionPreference = 'Stop'

$projectRoot = Split-Path -Parent $PSCommandPath
$localLauncher = Join-Path $projectRoot 'start-local.ps1'
$cloudflared = (Get-Command cloudflared.exe -ErrorAction Stop).Source
$origin = "http://127.0.0.1:$FrontendPort"
$tokenFile = Join-Path $projectRoot 'cloudflare.env'

if (-not $QuickTunnel -and -not $TunnelToken -and (Test-Path -LiteralPath $tokenFile)) {
    $tokenLine = Get-Content -LiteralPath $tokenFile |
        Where-Object { $_ -match '^\s*CLOUDFLARE_TUNNEL_TOKEN\s*=' } |
        Select-Object -First 1
    if ($tokenLine) {
        $TunnelToken = ($tokenLine -split '=', 2)[1].Trim().Trim('"', "'")
    }
}

if (-not $QuickTunnel -and $TunnelToken) {
    $TunnelToken = $TunnelToken.Trim().Trim('"', "'")
    if ($TunnelToken -match '\s' -or -not $TunnelToken.StartsWith('eyJ')) {
        throw "CLOUDFLARE_TUNNEL_TOKEN is not a Cloudflare Tunnel connector token. In Cloudflare Zero Trust, open Networking > Tunnels, select the named tunnel, choose Add a replica, and copy only the eyJ... token from the cloudflared command. Do not use a tunnel ID, name, API token, or a value containing spaces."
    }
}

# Replace stale listeners so cloudflared always reaches the Vite process that
# serves this checkout. The local launcher also verifies both API and frontend
# readiness before this script opens the public tunnel.
& $localLauncher -ApiPort $ApiPort -FrontendPort $FrontendPort

try {
    $response = Invoke-WebRequest -UseBasicParsing -Uri "$origin/login" -TimeoutSec 3
    if ($response.StatusCode -ne 200) {
        throw "The frontend returned HTTP $($response.StatusCode)."
    }
} catch {
    throw "The frontend is not reachable at $origin. Run .\start-local.ps1 and inspect logs/frontend-error.log. $($_.Exception.Message)"
}

if (-not $QuickTunnel -and $TunnelToken) {
    Write-Host "Starting the configured Cloudflare named tunnel for $origin."
    Write-Host "Configure its public hostname in Cloudflare Zero Trust to point to this origin."
    & $cloudflared tunnel run --token $TunnelToken
    exit $LASTEXITCODE
}

if ($QuickTunnel) {
    Write-Host "Starting a temporary Cloudflare Quick Tunnel for $origin."
    & $cloudflared tunnel --url $origin
    exit $LASTEXITCODE
}

throw "A permanent URL needs a Cloudflare named-tunnel token. Set CLOUDFLARE_TUNNEL_TOKEN, then run .\start-cloudflare-tunnel.ps1. For a temporary URL only, run .\start-cloudflare-tunnel.ps1 -QuickTunnel."
