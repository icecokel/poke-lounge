# syntax=docker/dockerfile:1@sha256:572cebbc2b15e6f84c077742952674889cb63cd5e9b80abdffcbe587b6f19183

FROM node:22-bookworm-slim@sha256:c88745c2d38bc82ba20d2bdfdb18423b1d2b8968dbcfc6dbae140044ed14b31e

WORKDIR /app

# Keep the pnpm that corepack prepares outside /root so the non-root runtime user can run it.
ENV COREPACK_HOME=/usr/local/share/corepack
RUN corepack enable && corepack prepare pnpm@9.12.0 --activate

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/db/package.json apps/db/package.json
COPY apps/web/package.json apps/web/package.json
COPY apps/battle-worker/package.json apps/battle-worker/package.json
COPY apps/league-judge/package.json apps/league-judge/package.json
COPY packages/poke-lounge-battle/package.json packages/poke-lounge-battle/package.json

RUN pnpm install --frozen-lockfile

COPY . .

ARG NEXT_PUBLIC_API_URL=http://localhost:3001
ARG NEXT_PUBLIC_RELEASE_SHA=
ENV NEXT_PUBLIC_API_URL=$NEXT_PUBLIC_API_URL
ENV NEXT_PUBLIC_RELEASE_SHA=$NEXT_PUBLIC_RELEASE_SHA

RUN pnpm --filter @poke-lounge/db rom-data:check
RUN pnpm check:poke-lounge-competitive-catalog

RUN pnpm build:poke-lounge-battle
RUN pnpm --filter @poke-lounge/battle-worker build
RUN pnpm --filter @poke-lounge/league-judge build
# Set runtime cache/page ownership in the build layer to avoid duplicating .next in another layer.
RUN pnpm --filter @poke-lounge/web build \
    && chown -R 10001:10001 /app/apps/web/.next
RUN pnpm --filter @poke-lounge/db build

ENV NODE_ENV=production

# Ship no package manager in the runtime image: services start with node directly
# (see compose.yaml). npm, corepack and the cached pnpm bundle their own old
# dependencies (tar, minimatch, ...), which scanners flag even though nothing runs them.
RUN rm -rf /usr/local/share/corepack /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack \
    /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack /usr/local/bin/pnpm /usr/local/bin/pnpx \
    /root/.cache /root/.npm

RUN groupadd --system --gid 10001 app \
    && useradd --system --uid 10001 --gid 10001 --create-home --home-dir /home/app app
USER 10001:10001

EXPOSE 3000 3001 3021

WORKDIR /app/apps/web
CMD ["node", "node_modules/next/dist/bin/next", "start"]
