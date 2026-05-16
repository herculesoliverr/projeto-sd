FROM node:22-alpine AS base
WORKDIR /app
RUN corepack enable

FROM base AS deps
COPY package.json pnpm-workspace.yaml turbo.json ./
COPY apps/api/package.json apps/api/package.json
COPY apps/web/package.json apps/web/package.json
COPY packages packages
RUN pnpm install --no-frozen-lockfile

FROM deps AS build
COPY apps apps
RUN pnpm --filter @ridefleet/api build

FROM base AS runner
ENV NODE_ENV=production
COPY --from=deps /app/node_modules ./node_modules
COPY --from=deps /app/packages ./packages
COPY --from=build /app/apps/api ./apps/api
COPY package.json pnpm-workspace.yaml turbo.json ./
CMD ["pnpm", "--filter", "@ridefleet/api", "start"]
