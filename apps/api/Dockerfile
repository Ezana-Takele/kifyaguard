FROM node:22-alpine AS builder
WORKDIR /app

# Install root & workspace manifests first for layer caching
COPY package.json package-lock.json tsconfig.base.json ./
COPY packages/shared/package.json packages/shared/tsconfig.json ./packages/shared/
COPY apps/api/package.json apps/api/tsconfig.json ./apps/api/

RUN npm ci --workspace=@kifyaguard/shared --workspace=@kifyaguard/api --include-workspace-root

COPY packages/shared/src ./packages/shared/src
COPY apps/api/prisma ./apps/api/prisma
COPY apps/api/src ./apps/api/src

RUN npm run build --workspace=@kifyaguard/shared
RUN npm run db:generate --workspace=@kifyaguard/api
RUN npm run build --workspace=@kifyaguard/api

FROM node:22-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production

COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/package.json ./package.json
COPY --from=builder /app/packages/shared/package.json ./packages/shared/package.json
COPY --from=builder /app/packages/shared/dist ./packages/shared/dist
COPY --from=builder /app/apps/api/package.json ./apps/api/package.json
COPY --from=builder /app/apps/api/dist ./apps/api/dist
COPY --from=builder /app/apps/api/prisma ./apps/api/prisma

EXPOSE 3001
CMD ["sh", "-c", "npx prisma migrate deploy --schema=apps/api/prisma/schema.prisma && node apps/api/dist/server.js"]
