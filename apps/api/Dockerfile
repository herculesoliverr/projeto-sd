FROM node:22-alpine AS base
WORKDIR /app
RUN corepack enable

FROM base AS deps
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml turbo.json ./
COPY apps/api/package.json apps/api/package.json
COPY apps/web/package.json apps/web/package.json
COPY packages packages
RUN pnpm install --frozen-lockfile

FROM deps AS build
# Copia só o pacote da API; node_modules do estágio deps permanece intacto.
COPY apps/api apps/api
RUN pnpm turbo run build --filter=@ridefleet/api

FROM base AS runner
ENV NODE_ENV=production
COPY package.json pnpm-workspace.yaml ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/packages ./packages
COPY --from=build /app/apps/api ./apps/api
CMD ["pnpm", "--filter", "@ridefleet/api", "start"]
