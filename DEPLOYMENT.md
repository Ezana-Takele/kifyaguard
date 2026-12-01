# KifyaGuard Multi-Device & Cloud Deployment Guide

## Option 1: Try Immediately on Your Phone / Other Devices (Same Wi-Fi or HTTPS Tunnel)

### Important Note About Phone Cameras
Mobile browsers (Chrome/Safari) block `getUserMedia()` camera QR scanning on plain `http://192.168.x.x` addresses and **only allow camera access over `https://` or `http://localhost`**.
- **Best way to test from your phone right now (with HTTPS camera support):**
  Run a free Cloudflare Quick Tunnel against your local Vite server (port `5173`):
  ```bash
  npx cloudflared tunnel --url http://localhost:5173
  ```
  It prints a public `https://....trycloudflare.com` URL. Open `<url>/counter` or `<url>/owner` on your phone—your phone's rear camera QR scanner and live SSE feed will both work immediately!

- **Same Wi-Fi (without HTTPS camera, or using "Scan QR Image" / Paste):**
  Vite now binds to `0.0.0.0:5173` (`host: true`) and automatically proxies `/api` to your PC's backend (`localhost:3001`). Open `http://<YOUR_PC_LAN_IP>:5173/counter` from any device on the same Wi-Fi.

---

## Option 2: Managed Cloud Database + Deployment (Render Blueprint)

KifyaGuard includes a ready-to-deploy [`render.yaml`](./render.yaml) Blueprint provisioning:
- **Managed PostgreSQL** (`kifyaguard-db`)
- **Managed Redis** (`kifyaguard-redis`, required for atomic locks & BullMQ retries)
- **Fastify API Service** (`kifyaguard-api`, auto-runs `prisma migrate deploy`)
- **React PWA Frontend** (`kifyaguard-web`, proxies `/api/*` to the API with HTTPS)

### Steps to Deploy on Render (or Supabase/Neon + Render):
1. Push this repository to GitHub.
2. In Render Dashboard -> **New +** -> **Blueprint**, connect your GitHub repo (`render.yaml` is auto-detected).
3. Wait for `kifyaguard-db`, `kifyaguard-redis`, `kifyaguard-api`, and `kifyaguard-web` to build.
4. Once `kifyaguard-api` is live, open its Shell (or run locally against the external `DATABASE_URL`) if you want demo seed data:
   ```bash
   npm run db:seed
   ```
   Or open `https://<your-web-url>/owner` and click **Register My Company** to create your live business account.
5. Note: In `render.yaml`, update `destination: https://kifyaguard-api.onrender.com/api/*` if Render assigns a custom suffix to your API service name.

### Using Supabase or Neon as Your PostgreSQL Database
If you prefer **Supabase** or **Neon** (plus **Upstash** for Redis), copy `.env.example` and set:
- `DATABASE_URL="postgresql://postgres.<project>:<password>@aws-0-<region>.pooler.supabase.com:5432/postgres?sslmode=require"`
- `REDIS_URL="rediss://default:<token>@<endpoint>.upstash.io:6379"`
Then run:
```bash
npm run db:migrate
```

---

## Option 3: Self-Hosted Full-Stack Docker Production Stack

To run PostgreSQL, Redis, API, and Nginx-served PWA together on any VPS (DigitalOcean, AWS EC2, Hetzner, or local server):

```bash
docker compose -f docker-compose.prod.yml up -d --build
```
The full app will be live on port `8080` (`http://<server-ip>:8080/counter` and `/owner`), behind Nginx with SSE streaming enabled.
