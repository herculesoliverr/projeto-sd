FROM node:22-alpine AS base
WORKDIR /app
RUN corepack enable

FROM base AS deps
COPY package.json pnpm-workspace.yaml turbo.json ./
COPY apps/web/package.json apps/web/package.json
COPY packages packages
RUN pnpm install --no-frozen-lockfile

FROM deps AS build
# Token público do Mapbox (build-time): o SPA é estático servido por Nginx, então
# o VITE_* precisa estar presente no `vite build` (F8 / §7.4). Sem o build-arg o
# build PASSA, mas o mapa renderiza a mensagem de degradação em runtime (§7.3).
ARG VITE_MAPBOX_TOKEN
ENV VITE_MAPBOX_TOKEN=$VITE_MAPBOX_TOKEN
COPY apps apps
RUN pnpm --filter @ridefleet/web build

FROM nginx:1.27-alpine AS runner
COPY --from=build /app/apps/web/dist /usr/share/nginx/html
EXPOSE 80
