# KifyaGuard — Non-Custodial Merchant Payment Verification & Anti-Collusion Copilot

Real-time Ethiopian payment verification and anti-collusion ledger for cafes, retail shops, pharmacies, and delivery kitchens. Stops edited CBE/Telebirr screenshots, old-receipt replays, wrong-recipient transfers, and cashier reference reuse without storing bank passwords or touching funds.

## Architecture
- `packages/shared`: Shared Zod schemas, TypeScript types, and verification enums (`@kifyaguard/shared`).
- `apps/api`: Fastify + TypeScript + Prisma (PostgreSQL) + Redis (`ioredis` atomic `SET NX EX`) + BullMQ delayed retry queue + SSE real-time stream.
- `apps/web`: React 18 + Vite + Tailwind CSS + `vite-plugin-pwa` + `html5-qrcode` camera scanner + Web Audio feedback.

## Local Setup & Commands
1. Copy environment variables:
   ```bash
   cp .env.example .env
   ```
2. Start PostgreSQL 16 and Redis 7 via Docker:
   ```bash
   docker compose up -d
   ```
3. Install dependencies, generate Prisma client, migrate, and seed demo data:
   ```bash
   npm install
   npm run db:generate
   npm run db:migrate
   npm run db:seed
   ```
4. Launch API & Web PWA concurrently:
   ```bash
   npm run dev
   ```
   - Cashier Counter Terminal: `http://localhost:5173/counter` (Demo PINs: `1234` for Bole Branch, `5678` for Piassa Branch)
   - Owner Dashboard: `http://localhost:5173/owner` (`owner@tomoca.et` / `Password123!`)

## Verification Commands
```bash
npm run typecheck
npm run build
npm test
```
