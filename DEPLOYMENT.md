# KifyaGuard Multi-Device & Cloud Deployment Guide

## Option 1: Vercel + Neon Postgres (Recommended — Single-Click Cloud & Phone HTTPS)

KifyaGuard includes [`vercel.json`](./vercel.json) and [`api/index.mjs`](./api/index.mjs) so both the **React PWA** and **Fastify API** deploy together on **Vercel** with HTTPS (enabling phone camera QR scanning on any device).

### Steps:
1. Push this repository to GitHub:
   ```bash
   gh auth login
   gh repo create kifyaguard --public --source=. --remote=origin --push
   ```
2. Go to [vercel.com](https://vercel.com) → **Add New → Project** → import your `kifyaguard` GitHub repository.
3. Add a PostgreSQL database from Vercel Storage / Marketplace (**Neon Postgres** or **Supabase**), which sets `DATABASE_URL` automatically.
   - *(Optional)* Add **Upstash Redis** from Vercel Marketplace (`REDIS_URL`) for distributed duplicate-reference locks across serverless instances.
4. Set these Environment Variables in Vercel Project Settings:
   - `JWT_SECRET` = any strong random 32+ character string
   - `SANDBOX_MODE` = `true` (or `false` for live receipt scraping)
   - `VITE_SANDBOX_MODE` = `true`
   - `VITE_API_URL` = `""` (leave empty so frontend calls `/api/...` on the same Vercel HTTPS domain)
5. Click **Deploy** — Vercel automatically builds `@kifyaguard/shared`, generates Prisma Client, builds the API & React PWA, and runs `prisma migrate deploy` against your Neon Postgres database.
6. Open `https://<your-app>.vercel.app/owner` → click **Register My Company** to set up your live business, cashier PIN, and receiving accounts.

---

## Option 2: Try Immediately on Your Phone (Local Cloudflare HTTPS Tunnel)

Mobile browsers require **HTTPS** for live camera QR scanning.
1. Restart Vite so it listens on all interfaces:
   ```bash
   npm run dev --workspace=@kifyaguard/web
   ```
2. Run a free Cloudflare Quick Tunnel:
   ```bash
   npx cloudflared tunnel --url http://localhost:5173
   ```
   Open the printed `https://....trycloudflare.com/counter` URL on your phone.

---

## Option 3: Persistent Worker Stack (Render Blueprint or Full-Stack Docker)
- **Render Blueprint:** [`render.yaml`](./render.yaml) provisions PostgreSQL + Redis + Fastify (with persistent BullMQ background retries & SSE) + React PWA.
- **Self-Hosted Docker:** `docker compose -f docker-compose.prod.yml up -d --build`.
