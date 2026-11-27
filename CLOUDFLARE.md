# Cloudflare deployment

The connection-refused error occurred because cloudflared was targeting `localhost:5137`, while the frontend was running on a different port. The local launch scripts now use `http://127.0.0.1:5173` for both Vite and the tunnel origin. This avoids Windows resolving `localhost` to IPv6 (`::1`) when Vite is listening on IPv4.

## Temporary test link

Run this from the project root:

```powershell
.\start-cloudflare-tunnel.ps1 -QuickTunnel
```

The command starts and verifies the API and frontend before opening cloudflared. It prints a `trycloudflare.com` URL. Quick Tunnel URLs change whenever the tunnel stops.

## Permanent public URL

1. In Cloudflare Zero Trust, create a **Named Tunnel** and add a public hostname for the school's domain.
2. Set the hostname service to `http://127.0.0.1:5173` for the local launcher, or `http://frontend:80` when using Docker Compose.
3. Select the tunnel, choose **Add a replica**, and copy only the `eyJ...` connector token from the displayed `cloudflared` command. A tunnel ID, tunnel name, Cloudflare API token, or a value with spaces cannot be used with `cloudflared tunnel run --token`.
4. Store that connector token outside source control in a local `cloudflare.env` file created from `cloudflare.env.example`:

   ```text
   CLOUDFLARE_TUNNEL_TOKEN=eyJ...
   ```

5. Start the named tunnel locally. The launcher reads `cloudflare.env` automatically:

   ```powershell
   .\start-cloudflare-tunnel.ps1
   ```

   Or run it as a Docker service that reconnects automatically:

   ```powershell
   docker compose --profile cloudflare --env-file .env --env-file cloudflare.env up -d --build
   ```

The Docker `cloudflared` service uses `restart: unless-stopped`, so the named tunnel reconnects after Docker or the host restarts.
