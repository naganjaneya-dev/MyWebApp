# Stable public development link

The School Management frontend runs on **5173**. Its `/api` requests are proxied
to the local API on port 8000, so only port 5173 must be made public.

The previous forwarded address ended in `-5137`, while no application service
was listening on that port. That mismatch causes the HTTP 502 page.

## One-time setup

Install the Microsoft Dev Tunnels CLI and authenticate:

```powershell
winget install Microsoft.devtunnel
devtunnel user login
```

## Start the public link

From the project folder, run:

```powershell
.\start-public-dev-tunnel.ps1
```

The script starts the local API and frontend, creates the named
`school-management-frontend` tunnel the first time, exposes its HTTP port 5173,
and then hosts it. Copy the `https://<tunnel-id>-5173.<region>.devtunnels.ms` address printed by
the command.

Keep that PowerShell window open while the link is required. On later runs use
the same command; the named tunnel keeps the same hostname.

## VS Code Ports view

If using the VS Code Ports view instead, remove the stale **5137** entry and
forward **5173** with protocol **HTTP**, then choose **Port Visibility > Public**.
The workspace setting restores forwarded ports and labels 5173 as the frontend,
but a named tunnel is the preferred choice when the public hostname must stay
the same across restarts.
