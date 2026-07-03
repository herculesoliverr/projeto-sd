FROM node:22-alpine AS base
WORKDIR /app
RUN corepack enable

FROM base AS deps
COPY package.json pnpm-workspace.yaml turbo.json ./
COPY apps/web/package.json apps/web/package.json
COPY packages packages
RUN pnpm install --no-frozen-lockfile

FROM deps AS build
# Build-time VITE_* (o SPA é estático servido por Nginx, então as vars precisam
# estar presentes no `vite build` — FRONTEND_SPEC F1/§11/§15.5). Sem o build-arg
# do Mapbox o build PASSA, mas o mapa renderiza a mensagem de degradação em runtime.
ARG VITE_API_BASE_URL
ENV VITE_API_BASE_URL=$VITE_API_BASE_URL
# Host do WebSocket (tempo real). No compose aponta para o LB (:8081); ausente,
# o cliente cai no default `http://localhost:3000` (dev). Ver apps/web/src/lib/socket.ts.
ARG VITE_WS_URL
ENV VITE_WS_URL=$VITE_WS_URL
ARG VITE_MAPBOX_TOKEN
ENV VITE_MAPBOX_TOKEN=$VITE_MAPBOX_TOKEN
COPY apps apps
RUN pnpm --filter @ridefleet/web build

FROM nginx:1.27-alpine AS runner
COPY --from=build /app/apps/web/dist /usr/share/nginx/html
# SPA fallback (try_files → /index.html): sem isto o Nginx stock devolve 404 ao
# recarregar/acessar direto qualquer rota client-side (/solicitar, /historico, ...).
COPY infra/docker/nginx/web.conf /etc/nginx/conf.d/default.conf
EXPOSE 80
