# PLAN.md · Beacon Web MVP milestones

Development plan for the first shipping cycle of Beacon personal homepage navigation.
Aligned with `DESIGN.md` §12, `docs/beacon-web-mvp/design.md` §0, and Requirement 33.

## Milestones

### M0 — Scaffold (hello + static shell)

| | |
|--|--|
| **Goal** | Monorepo, dual-runtime Hono, Drizzle + dual migration path, Aperture tokens, CI skeleton |
| **Outputs** | `pnpm` workspace; `packages/shared` + `packages/db`; `apps/server` worker/node entries; `apps/web` Vite shell; `wrangler.jsonc`; `.github/workflows/ci.yml`; typecheck / lint:rules / unit tests green |
| **Depends on** | None (bootstrap) |
| **Exit criteria** | Node and Workers entries serve health; static frontend builds; CI runs typecheck + lint:rules + unit tests |

### M1 — Core CRUD MVP (daily-usable)

| | |
|--|--|
| **Goal** | Pages / groups / links CRUD, multi-engine search, bootstrap API, auth + Setup, edit mode, Aperture UI |
| **Outputs** | Full REST surface under `/api/*`; guest read-only + session write; optimistic React UI; drag reorder; self-hosted fonts + ASSETS registry |
| **Depends on** | M0 |
| **Exit criteria** | Operator can set password, log in, manage structure, search with bangs; guest can browse read-only |

### M2 — Theme differentiation

| | |
|--|--|
| **Goal** | Token panel, three presets, CSS editor / preview / rollback / safecss, icon system polish |
| **Outputs** | Signal + Ledger real styles (beyond placeholders); CodeMirror user CSS; revision history UI; `?safecss` escape hatch |
| **Depends on** | M1 |
| **Exit criteria** | Users can switch presets, tweak tokens, and recover from bad custom CSS |

### M3 — Dual deploy + v1.0 docs

| | |
|--|--|
| **Goal** | Production Cloudflare (D1 + Static Assets) and Docker/compose Node paths; operator docs (import/export landed early, in the current round) |
| **Outputs** | Hardened wrangler + Dockerfile/compose; backup import/export; release notes / runbooks |
| **Depends on** | M1 (M2 optional but preferred for v1.0 theme story) |
| **Exit criteria** | Reproducible deploy on both runtimes; documented migrate + backup flow |

### M4 — P1 product extras (v1.1)

| | |
|--|--|
| **Goal** | Command palette, bookmark import, wallpaper, PWA, i18n, icon/suggest proxies |
| **Outputs** | `/api/icon`, `/api/suggest`; offline shell; multi-locale strings; wallpaper pipeline |
| **Depends on** | M3 |
| **Exit criteria** | Feature flags or shipped modules for each P1 item without regressing M1 UX |

**Dependency chain:** M0 -> M1 -> M2 -> M3 -> M4 (M2 may partially overlap late M1; M3 can start after M1 if theme work is deferred).

---

## This round — scope in

Delivered or targeted in the current MVP implementation wave:

- pnpm monorepo (`packages/shared`, `packages/db`, `apps/server`, `apps/web`)
- Hono dual runtime (`worker.ts` + `node.ts`) with shared `app.ts`
- Drizzle schema, SQL migrations, seed, `db.batch` write path
- Auth (setup, login, logout, sessions, peppered PBKDF2), guest read-only
- Bootstrap + pages / groups / links / engines / settings / reorder APIs
- React 19 UI: clock, tabs, search + bangs, cards, groups, edit mode, forms
- Aperture theme (dark/light tokens, backdrop, contract CSS classes)
- Self-hosted Space Grotesk + Inter variable woff2; `ASSETS.md`
- `pnpm lint:rules` (no `db.transaction(`, no emoji/decorative unicode)
- CI: typecheck + lint:rules + unit tests + web build + gzip budget + scripts tests (build precedes the scripts suite so its dist assertions execute)
- JSON export / import: `GET /api/export`, `POST /api/import` (replace + merge, read-only preflight, soft caps, settings Data section) — requirements R34
- Wallpaper system: structured `settings.wallpaper` (none / solid / gradient / image-url), backdrop apply layer, settings Wallpaper section — requirements R35
- Signal preset real styles (dark + light variants); Ledger still placeholder metadata

## This round — scope out (next rounds)

Deferred per design §0 / DESIGN.md §12:

- CodeMirror CSS editor and live preview
- CSS revision rollback UI
- `?safecss` escape hatch
- Ledger full visual styles (placeholder metadata only)
- `/api/icon` and `/api/suggest` proxies — favicons currently hit Google S2 directly from the browser; see the privacy note in `ASSETS.md`
- Command palette
- Bookmark import
- PWA
- i18n
- CI deploy pipelines polish (`deploy-cf.yml` / `docker.yml`)
- Chunked import for oversized backups (current round keeps the shared 1MB body limit)

---

## Iron rules

1. **Batch writes only** — every multi-statement write goes through `db.batch([...])`.
   Never call `db.transaction(` (including in comments); `pnpm lint:rules` fails the build on matches.
   Rationale: D1 has no interactive transactions; batch is the portable primitive.

2. **One migration runner per physical database** — each DB file / D1 binding is owned by exactly one migration executor (Node migrate CLI *or* Workers/wrangler migrations), never both against the same physical store.
   Rationale: avoids split-brain between `__drizzle_migrations` and `d1_migrations`.

---

## Local development

Four-step start (from repo root):

```bash
# 1) Install dependencies
pnpm install

# 2) Apply SQLite migrations (uses DATABASE_URL)
pnpm db:migrate

# 3) Start API (Node entry; requires AUTH_PEPPER)
pnpm --filter @beacon/server dev

# 4) Start frontend (Vite)
pnpm --filter @beacon/web dev
```

Or run API + web together after migrate:

```bash
pnpm install
pnpm db:migrate
pnpm dev
```

Useful checks:

```bash
pnpm typecheck
pnpm lint:rules
pnpm test
pnpm build
```

### Environment variables

| Variable | Purpose | Default / notes |
|----------|---------|-----------------|
| `AUTH_PEPPER` | HMAC pepper mixed into password hashing (required secret) | **Required** for Node entry; process exits non-zero if missing. No safe default — set a long random string (see `.env.example`). |
| `DATABASE_URL` | libsql/SQLite connection string for Node/Docker | `file:./data/beacon.db` |
| `PORT` | Node HTTP listen port | `8080` |

Copy `.env.example` to `.env` (or export vars in the shell) before starting the server.
Workers/D1 use `wrangler.jsonc` bindings (`DB`, `AUTH_PEPPER`) instead of `DATABASE_URL`.

### Cloudflare deploy prerequisites

`wrangler.jsonc` ships with an all-zero placeholder `database_id`. Deploying against it fails or, worse, binds nothing usable, so the first step of any Cloudflare deploy is creating the real database and pasting its id:

```bash
# 1) Create the D1 database once per environment; copy the printed database_id
wrangler d1 create beacon

# 2) Replace the placeholder database_id in wrangler.jsonc with that value
#    (00000000-0000-0000-0000-000000000000 is a placeholder, never a real id)

# 3) Store the auth pepper as a Worker secret
wrangler secret put AUTH_PEPPER

# 4) Build, migrate, deploy
pnpm build
wrangler d1 migrations apply beacon --remote
wrangler deploy
```

`wrangler d1 migrations apply` is the only migration path on Cloudflare. If it exits non-zero, stop the deploy — there is no programmatic `migrate()` fallback on the Workers side (design §4.6).

### Stack versions (design matrix)

| Package | Target (tasks 1.2) | Repo pin / range | Status |
|---------|--------------------|------------------|--------|
| `drizzle-orm` | `0.45.x` exact | `0.45.1` | keep |
| `drizzle-kit` | `0.31.x` exact | `0.31.4` | keep |
| `hono` | `4.12.x` | `^4.12.0` | keep |
| `@hono/node-server` | `2.x` | `^2.0.12` | upgraded from 1.x (API compatible) |
| `react` / `react-dom` | `19.2.x` | `^19.2.0` | keep |
| `vite` | `8.x` | `^8.1.5` | upgraded; npm `latest` is stable 8.x |
| `@vitejs/plugin-react` | (peer for vite 8) | `^5.2.0` | upgraded with vite |
| `vitest` | — | `^3.2.4` | not bumped; pool-workers peer is 2–3.2.x |

**Rationale:** Vite 8.x is published and stable (no need to pin to 6/7). Node entry uses `@hono/node-server` v2 (`serve` + `serveStatic` unchanged for our usage). Drizzle stays exact-pinned pre-1.0. Vitest stays 3.2.x so `@cloudflare/vitest-pool-workers` remains valid; web builds use Vite 8 while vitest may resolve a separate Vite 6 for the test runner.
