FROM node:22-alpine AS builder
WORKDIR /app

ARG VITE_API_URL=""
ARG VITE_SANDBOX_MODE="true"
ENV VITE_API_URL=$VITE_API_URL
ENV VITE_SANDBOX_MODE=$VITE_SANDBOX_MODE

COPY package.json package-lock.json tsconfig.base.json ./
COPY packages/shared/package.json packages/shared/tsconfig.json ./packages/shared/
COPY apps/web/package.json apps/web/tsconfig.json apps/web/tsconfig.node.json ./apps/web/

RUN npm ci --workspace=@kifyaguard/shared --workspace=@kifyaguard/web --include-workspace-root

COPY packages/shared/src ./packages/shared/src
COPY apps/web ./apps/web

RUN npm run build --workspace=@kifyaguard/shared
RUN npm run build --workspace=@kifyaguard/web

FROM nginx:1.27-alpine AS runner
COPY apps/web/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=builder /app/apps/web/dist /usr/share/nginx/html

EXPOSE 80
CMD ["nginx", "-g", "daemon off;"]
