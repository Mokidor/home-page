# Beacon MVP — multi-stage Docker image (DESIGN.md §10.2 / T3 slim runtime)
#
# Final runtime layout (/app):
#   package.json, src/          — @beacon/server (TS entry: src/node.ts)
#   node_modules/               — production graph only (pnpm deploy --prod)
#     @beacon/db/               — src + migrations (migrate path is package-relative)
#     @beacon/shared/           — src (TS exports)
#     tsx, hono, @libsql/…      — runtime deps (tsx required to run TS workspace pkgs)
#   web/dist/                   — Vite SPA static assets (resolveWebRoot candidate)
#
# NOT in runtime: apps/web sources, vitest/wrangler/typescript, full monorepo tree,
# root/workspace devDependencies, CF workerd tooling.
#
# Both stages alpine/musl so @libsql/client native bindings stay consistent.

# -----------------------------------------------------------------------------
# Stage 1: install + build + prod deploy
# -----------------------------------------------------------------------------
FROM node:22-alpine AS build

WORKDIR /app

RUN corepack enable && corepack prepare pnpm@11.12.0 --activate

# Manifests first for layer cache
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY apps/server/package.json apps/server/package.json
COPY apps/web/package.json apps/web/package.json
COPY packages/db/package.json packages/db/package.json
COPY packages/shared/package.json packages/shared/package.json

RUN pnpm install --frozen-lockfile

COPY . .

# web → apps/web/dist; packages/server typecheck (noEmit). Workspace stays TS source.
RUN pnpm build

# Portable prod tree: server + workspace deps + prod node_modules (no devDeps).
# --legacy: workspace is not inject-workspace-packages (pnpm v10+ default deploy).
RUN pnpm --filter @beacon/server deploy --prod --legacy /out \
  && mkdir -p /out/web \
  && cp -R apps/web/dist /out/web/dist \
  && rm -rf /out/scripts /out/src/test \
  && find /out -type f \( -name '*.test.ts' -o -name 'vitest*.ts' -o -name 'wrangler*.jsonc' -o -name 'tsconfig.json' \) -delete

# -----------------------------------------------------------------------------
# Stage 2: runtime (prod deploy only)
# -----------------------------------------------------------------------------
FROM node:22-alpine AS runtime

WORKDIR /app

COPY --from=build /out /app

RUN mkdir -p /data \
  && chown -R node:node /data /app

ENV NODE_ENV=production \
    DATABASE_URL=file:/data/beacon.db \
    PORT=8080
# AUTH_PEPPER is required at process start — inject via compose / -e / secrets.

USER node

VOLUME /data
EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=5s --start-period=25s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||8080)+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

# Node entry: programmatic migrate + seed, then listen (src/node.ts).
# tsx runs TypeScript workspace packages without emitting JS (matches local dev).
CMD ["node", "--import", "tsx", "src/node.ts"]
