[CmdletBinding()]
param(
    # This ID is retained by Microsoft Dev Tunnels, so its public hostname can
    # be reused after the local application is restarted.
    [ValidatePattern('^[a-z0-9][a-z0-9-]{2,59}$')]
    [string]$TunnelId = 'school-management-frontend',

    [ValidateRange(1, 65535)]
    [int]$FrontendPort = 5173
)

$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $PSCommandPath
$localLauncher = Join-Path $projectRoot 'start-local.ps1'

function Invoke-DevTunnel {
    param([string[]]$Arguments)

    & $script:devTunnelPath @Arguments
    return $LASTEXITCODE -eq 0
}

if (-not (Test-Path $localLauncher)) {
    throw "Local application launcher was not found: $localLauncher"
}

$devTunnelCommand = Get-Command devtunnel -ErrorAction SilentlyContinue
if (-not $devTunnelCommand) {
    throw @"
Microsoft Dev Tunnels CLI is required for a persistent public address.
Install it once with:
  winget install Microsoft.devtunnel
Then open a new PowerShell window and run this script again.
"@
}

$script:devTunnelPath = $devTunnelCommand.Source

# Start the API and Vite on the same port that this tunnel will expose. The
# frontend proxies /api to the local API, so only this HTTP port is public.
& $localLauncher -FrontendPort $FrontendPort

Write-Host "Signing in to Microsoft Dev Tunnels when needed..."
if (-not (Invoke-DevTunnel @('user', 'login'))) {
    throw 'Microsoft Dev Tunnels sign-in did not complete.'
}

# A named tunnel survives host restarts. It is intentionally anonymous because
# this script is for the requested Public visibility. Application login still
# protects school data.
if (-not (Invoke-DevTunnel @('show', $TunnelId))) {
    Write-Host "Creating persistent public tunnel '$TunnelId'..."
    if (-not (Invoke-DevTunnel @('create', $TunnelId, '--allow-anonymous'))) {
        throw "Could not create Dev Tunnel '$TunnelId'."
    }
}

# Vite serves plain HTTP. Declaring that protocol avoids the Dev Tunnels 502
# generated when a tunnel port is configured as HTTPS for an HTTP origin.
if (-not (Invoke-DevTunnel @('port', 'show', $TunnelId, '-p', $FrontendPort))) {
    Write-Host "Adding HTTP port $FrontendPort to '$TunnelId'..."
    if (-not (Invoke-DevTunnel @('port', 'create', $TunnelId, '-p', $FrontendPort, '--protocol', 'http'))) {
        throw "Could not add port $FrontendPort to Dev Tunnel '$TunnelId'."
    }
}

Write-Host "Hosting the public School Management Dev Tunnel on port $FrontendPort."
Write-Host 'Keep this PowerShell window open while the public URL is in use.'
& $script:devTunnelPath host $TunnelId
if ($LASTEXITCODE -ne 0) {
    throw "Dev Tunnel host exited with code $LASTEXITCODE."
}
