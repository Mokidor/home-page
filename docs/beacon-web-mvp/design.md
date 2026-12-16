# Design Document · Beacon Web MVP

> 依据 `requirements.md`(33 项需求)与 `DESIGN.md` v1.1(权威架构决策来源)。本文档为本轮实现的技术设计,不重复罗列产品动机,仅落地到目录结构、接口签名、算法与契约。字体/图标硬约束见 `SKILL.md`,已在第 6 节落地。

## 0. 范围与依赖关系

本轮交付:monorepo 脚手架、Hono 双运行时后端、Drizzle SQLite 数据层(D1 + libsql)、React 19 前端(单屏构图、多引擎搜索、页/组/链接 CRUD、拖拽排序、Aperture 主题、编辑模式、设置面板、认证与访客只读)、`PLAN.md` 开发计划。

本轮不做(仅预留接口/占位):CodeMirror CSS 编辑器与实时预览、CSS 版本回滚 UI、`?safecss` 逃生门、Ledger 样式实现、`/api/icon` `/api/suggest` 代理、命令面板、书签导入、PWA、i18n、CI 发布流水线打磨。

实施过程中依据 `docs/design/2026-07-27-beacon-experience-v2.md` 追加交付三项(requirements.md Requirement 34、35 与引言已同步):JSON 导入导出(`routes/export.ts`、`routes/import.ts`,详见 v2 文档 §D)、壁纸系统(`packages/shared/src/schemas/wallpaper.schema.ts` + `apps/web/src/wallpaper/apply.ts`,详见 v2 文档 §C)、Signal 预设实际样式(`theme/presets/signalCss.ts`,dark 与 light 双变体)。

依赖方向(禁止反向导入):

```
packages/shared  ← packages/db  ← apps/server
packages/shared  ← apps/web
```

`apps/web` 不依赖 `packages/db`(数据库细节不下发前端);`apps/server` 不依赖 `apps/web`。

---

## 1. 架构总览

### 1.1 单代码库双运行时

```
                 ┌────────────────────────────┐
                 │   apps/server/src/app.ts    │  createApp(deps) 工厂
                 │   仅 Web 标准 API,运行时无关   │  routes/ + middleware/ + lib/
                 └───────────┬────────────────┘
                 注入 deps.db │
        ┌────────────────────┼────────────────────┐
        │                                          │
┌───────▼────────┐                        ┌────────▼────────┐
│ worker.ts        │                        │ node.ts           │
│ drizzle-orm/d1    │                        │ drizzle-orm/libsql │
│ env.DB 绑定       │                        │ DATABASE_URL 环境变量│
│ Workers Static    │                        │ @hono/node-server  │
│ Assets 托管前端    │                        │ serve-static 托管前端│
└───────────────────┘                        └────────────────────┘
```

**根基决策**:两个入口文件是运行时专属代码(`executionCtx.waitUntil`、`fs`、`process.env`)唯一允许出现的位置;`app.ts` 及其下的 `routes/`、`middleware/`、`lib/` 只使用 `Request`/`Response`/`Headers`/`crypto.subtle`/`crypto.getRandomValues` 等 Web 标准 API,从而保证同一份业务代码零分叉运行在两端。

### 1.2 请求生命周期(决定 R29 AC6 的优先级)

```
Request
  │
  ▼
[1] body-limit 中间件   → 若 Content-Length/实际体量 > 1MB → 413,终止
  │
  ▼
[2] error 边界中间件     → 包裹后续全部处理,捕获异常 → 统一 {error, code}
  │
  ▼
[3] origin 校验中间件    → 仅对写方法(POST/PATCH/PUT/DELETE)校验 Origin → 不符 → 403,终止
  │
  ▼
[4] session 解析中间件   → 读 Cookie → 查 Session_Store → 挂载 ctx.var.session(或 null)
  │
  ▼
[5] 路由处理器           → zod 校验 → 业务逻辑 → db.batch
  │
  ▼
[6] 授权检查(处理器内联) → 访客 + 写方法 → 401;视需要执行
```

**顺序即优先级**:body-limit 排在 origin 校验之前,因此当一次请求同时超过体量限制又缺失 Origin 时,最先被中间件流水线检测到的是体量超限,响应为 413,不会执行到 [3] 的 403 判断。这直接落地 R29 AC6「取最先检测到的」语义,设计上不需要额外的优先级仲裁逻辑,中间件注册顺序本身就是仲裁规则。

### 1.3 前端数据流总览

```
main.tsx
  └─ QueryClientProvider
       └─ App.tsx
            ├─ useBootstrapQuery()  ── 唯一顶层 query,key = ['bootstrap']
            │     GET /api/bootstrap → { pages, groups, links, engines, settings, authenticated, initialized }
            ├─ useUiStore()          ── zustand 极薄 store:editMode / activePageSlug / selectedEngineId
            └─ mutations(pages/groups/links/engines/settings/reorder)
                  onMutate  → 乐观写入 queryClient 缓存(直接改 ['bootstrap'] 快照)
                  onError   → 用 onMutate 返回的 context 快照回滚
                  onSettled → invalidate(['bootstrap']) 或用响应体精确 patch 缓存(避免整表重拉)
```

只有一个服务端数据源(bootstrap),所有写操作围绕它做乐观更新与回滚,不引入第二套本地状态源。

---

## 2. 代码库结构

```
beacon/
├─ pnpm-workspace.yaml
├─ package.json                      # scripts: dev/build/typecheck/lint:rules/db:generate/db:migrate
├─ tsconfig.base.json                 # strict:true,各包 tsconfig.json extends 本文件
├─ wrangler.jsonc
├─ Dockerfile
├─ docker-compose.yml
├─ ASSETS.md                          # 字体/纹理来源、许可、用途登记(R26)
├─ PLAN.md                            # 里程碑与范围边界(R33)
├─ .env.example                       # AUTH_PEPPER / DATABASE_URL / PORT
├─ .gitignore
├─ .github/
│  └─ workflows/
│     ├─ ci.yml                       # typecheck + lint:rules + unit + workerd 冒烟
│     └─ (deploy-cf.yml / docker.yml 占位,本轮不打磨)
│
├─ packages/
│  ├─ shared/
│  │  ├─ package.json
│  │  ├─ tsconfig.json
│  │  └─ src/
│  │     ├─ index.ts                  # 汇总导出
│  │     ├─ errors.ts                 # 错误码常量枚举(见 §8.1)
│  │     ├─ schemas/
│  │     │  ├─ page.schema.ts
│  │     │  ├─ group.schema.ts
│  │     │  ├─ link.schema.ts
│  │     │  ├─ engine.schema.ts
│  │     │  ├─ settings.schema.ts
│  │     │  ├─ auth.schema.ts
│  │     │  └─ reorder.schema.ts
│  │     └─ types/
│  │        └─ index.ts               # 从各 schema z.infer 推导并重导出类型
│  │
│  └─ db/
│     ├─ package.json
│     ├─ tsconfig.json
│     ├─ drizzle.config.ts
│     ├─ migrations/                  # drizzle-kit generate 输出,CF 与 Node 共用
│     │  └─ 0000_init.sql …
│     └─ src/
│        ├─ index.ts
│        ├─ schema.ts                 # 八张表定义(唯一事实来源)
│        ├─ seed.ts                   # 初始引擎/默认页/默认分组 Cloud+Daily/8 条默认书签(iconType lucide,零外部请求)
│        ├─ migrate.ts                # Node/Docker 端程序化 migrate() 入口
│        └─ helpers/
│           ├─ chunk.ts               # 100 参数切分工具
│           └─ position.ts            # 稀疏 position 计算(纯函数,供 server 复用)
│
├─ apps/
│  ├─ server/
│  │  ├─ package.json
│  │  ├─ tsconfig.json
│  │  └─ src/
│  │     ├─ app.ts                    # createApp(deps) 工厂,仅 Web 标准 API
│  │     ├─ worker.ts                 # CF Workers 入口
│  │     ├─ node.ts                   # Node 入口(@hono/node-server)
│  │     ├─ routes/
│  │     │  ├─ health.ts
│  │     │  ├─ bootstrap.ts
│  │     │  ├─ auth.ts
│  │     │  ├─ pages.ts
│  │     │  ├─ groups.ts
│  │     │  ├─ links.ts
│  │     │  ├─ engines.ts
│  │     │  ├─ reorder.ts
│  │     │  ├─ settings.ts
│  │     │  ├─ export.ts              # GET /api/export(追加交付,v2 §D.3)
│  │     │  └─ import.ts              # POST /api/import(追加交付,v2 §D.4)
│  │     ├─ middleware/
│  │     │  ├─ body-limit.ts
│  │     │  ├─ error.ts
│  │     │  ├─ origin.ts
│  │     │  └─ auth.ts                # session 解析 + requireAdmin 守卫
│  │     └─ lib/
│  │        ├─ crypto.ts              # PBKDF2 + HMAC pepper + 常时比较
│  │        ├─ session.ts             # token 生成/校验/滑动续期
│  │        ├─ rate-limit.ts          # 登录限速公式
│  │        ├─ position.ts            # re-export packages/db/helpers/position
│  │        └─ etag.ts                # bootstrap ETag 计算
│  │
│  └─ web/
│     ├─ package.json
│     ├─ tsconfig.json
│     ├─ vite.config.ts
│     ├─ index.html
│     ├─ public/
│     │  └─ fonts/
│     │     ├─ SpaceGrotesk-Variable.woff2
│     │     └─ Inter-Variable.woff2
│     └─ src/
│        ├─ main.tsx
│        ├─ App.tsx
│        ├─ routes/
│        │  ├─ SetupRoute.tsx
│        │  ├─ PageRoute.tsx           # /p/:slug
│        │  └─ NotFoundRedirect.tsx
│        ├─ features/
│        │  ├─ clock/
│        │  │  └─ Clock.tsx
│        │  ├─ tabs/
│        │  │  └─ PageTabs.tsx
│        │  ├─ search/
│        │  │  ├─ SearchField.tsx
│        │  │  ├─ EngineSwitcher.tsx
│        │  │  └─ bang.ts             # bang 解析纯函数
│        │  ├─ groups/
│        │  │  └─ GroupSection.tsx
│        │  ├─ cards/
│        │  │  ├─ LinkCard.tsx
│        │  │  └─ EmptyState.tsx
│        │  ├─ edit/
│        │  │  ├─ EditModeToggle.tsx
│        │  │  ├─ LinkForm.tsx
│        │  │  ├─ GroupForm.tsx
│        │  │  ├─ PageForm.tsx
│        │  │  └─ DragSorter.tsx      # dnd-kit 封装(见 §4.8)
│        │  ├─ settings/
│        │  │  ├─ SettingsPanel.tsx
│        │  │  ├─ WallpaperSection.tsx    # 追加交付:四模式壁纸编辑
│        │  │  └─ DataSection.tsx         # 追加交付:导出下载 + 导入策略
│        │  └─ auth/
│        │     ├─ LoginForm.tsx
│        │     └─ SetupWizard.tsx
│        ├─ theme/
│        │  ├─ engine.ts              # Theme_Engine API(见 §4.7)
│        │  ├─ contract.ts            # .hp-* 类名常量 + --hp-* 变量名常量
│        │  ├─ tokens.ts              # ThemeTokens 类型 + 默认值
│        │  └─ presets/
│        │     ├─ registry.ts         # 预设注册接口
│        │     ├─ aperture.css
│        │     ├─ apertureCss.ts      # Aperture 样式文本(注入 #hp-preset)
│        │     ├─ signal.css
│        │     ├─ signalCss.ts        # 追加交付:Signal 实际样式(dark + light)
│        │     ├─ signal.placeholder.ts   # 保留的占位元数据,registry 已改用 signalCss
│        │     └─ ledger.placeholder.ts   # 仍为占位,本轮无样式
│        ├─ api/
│        │  ├─ client.ts              # fetch 封装(带 credentials、错误解析)
│        │  ├─ queries.ts             # useBootstrapQuery
│        │  └─ mutations.ts           # usePageMutations / useGroupMutations …
│        ├─ hooks/
│        │  ├─ useUiStore.ts          # zustand:editMode/activePageSlug/selectedEngineId
│        │  ├─ useKeyboardShortcuts.ts
│        │  ├─ useMediaQuery.ts
│        │  ├─ useThemeFromBootstrap.ts
│        │  └─ useWallpaperFromBootstrap.ts   # 追加交付:读 bootstrap 壁纸后调用 applyWallpaper
│        ├─ styles/
│        │  ├─ base.css               # reset + @font-face + CJK 栈
│        │  ├─ layout.css             # 单屏构图 Grid
│        │  └─ contract.css           # .hp-* 结构样式(不含主题色,色来自变量)
│        ├─ wallpaper/
│        │  └─ apply.ts               # 追加交付:applyWallpaper 先清后写(v2 KD-24)
│        └─ lib/
│           ├─ format-time.ts         # 时钟/问候纯函数
│           └─ favicon.ts             # favicon 地址派生纯函数(现走 Google S2,登记见 ASSETS.md)
│
└─ (根 README.md 可选,不在本轮强制)
```

---

## 3. 组件与接口设计

### 3.1 `createApp(deps)` 工厂

```ts
// apps/server/src/app.ts
import type { DrizzleDB } from "@beacon/db";

export interface AppDeps {
  db: DrizzleDB;                 // drizzle-orm/d1 或 drizzle-orm/libsql 实例,二者类型经 packages/db 统一导出
  authPepper: string;            // AUTH_PEPPER,由入口文件从环境读取后注入
  now?: () => number;            // 可注入时钟,默认 Date.now,供测试使用固定时间
}

export function createApp(deps: AppDeps): Hono {
  const app = new Hono();
  app.use("*", bodyLimitMiddleware);
  app.use("*", errorBoundary);
  app.use("*", originCheck);       // 内部只对写方法生效
  app.use("*", sessionResolver(deps));

  app.route("/api/health", healthRoutes(deps));
  app.route("/api/bootstrap", bootstrapRoutes(deps));
  app.route("/api/auth", authRoutes(deps));
  app.route("/api/pages", pagesRoutes(deps));
  app.route("/api/groups", groupsRoutes(deps));
  app.route("/api/links", linksRoutes(deps));
  app.route("/api/engines", enginesRoutes(deps));
  app.route("/api/reorder", reorderRoutes(deps));
  app.route("/api/settings", settingsRoutes(deps));
  return app;
}
```

业务代码只见 `deps`,不直接 `import` 任何 `@cloudflare/workers-types` 或 `node:*` 模块。

### 3.2 运行时入口

```ts
// apps/server/src/worker.ts
export interface Env { DB: D1Database; AUTH_PEPPER: string; }

export default {
  async fetch(req: Request, env: Env, ctx: ExecutionContext) {
    const db = drizzleD1(env.DB);
    const app = createApp({ db, authPepper: env.AUTH_PEPPER });
    return app.fetch(req, env, ctx);   // Static Assets 由 wrangler assets 配置托管,不经过此 fetch
  },
};
```

```ts
// apps/server/src/node.ts
import { serve } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import { migrate } from "@beacon/db/migrate";

const authPepper = process.env.AUTH_PEPPER;
if (!authPepper) {
  console.error("AUTH_PEPPER is required");
  process.exit(1);                      // R29 AC5
}

const db = drizzleLibsql(process.env.DATABASE_URL ?? "file:./data/beacon.db");
await migrate(db);                      // R2 AC8:监听前完成迁移

const app = createApp({ db, authPepper });
app.use("*", serveStatic({ root: "./web" }));  // SPA fallback 由 web 层 index.html 处理

serve({ fetch: app.fetch, port: Number(process.env.PORT ?? 8080) });
```

### 3.3 中间件签名

```ts
// middleware/origin.ts
export const originCheck: MiddlewareHandler = async (c, next) => {
  const method = c.req.method;
  if (["POST", "PATCH", "PUT", "DELETE"].includes(method)) {
    const origin = c.req.header("origin");
    const host = c.req.header("host");
    if (!origin || !isSameOrigin(origin, host, c.req.url)) {
      return c.json({ error: "Origin 校验失败", code: "ORIGIN_MISMATCH" }, 403);
    }
  }
  await next();
};

// middleware/body-limit.ts —— 必须在 origin 之前注册
export const bodyLimitMiddleware = bodyLimit({
  maxSize: 1024 * 1024, // 1MB
  onError: (c) => c.json({ error: "请求体过大", code: "PAYLOAD_TOO_LARGE" }, 413),
});
```

### 3.4 前端 API 层

```ts
// apps/web/src/api/queries.ts
export const BOOTSTRAP_KEY = ["bootstrap"] as const;

export function useBootstrapQuery() {
  return useQuery({
    queryKey: BOOTSTRAP_KEY,
    queryFn: () => apiClient.get<BootstrapResponse>("/api/bootstrap"),
    staleTime: 30_000,
  });
}
```

```ts
// apps/web/src/api/mutations.ts —— 乐观更新模式(链接创建示例,组/页/引擎同构)
export function useCreateLinkMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateLinkInput) => apiClient.post<Link>("/api/links", input),
    onMutate: async (input) => {
      const previous = qc.getQueryData<BootstrapResponse>(BOOTSTRAP_KEY);
      qc.setQueryData<BootstrapResponse>(BOOTSTRAP_KEY, (old) =>
        old ? { ...old, links: [...old.links, toOptimisticLink(input)] } : old
      );
      return { previous };
    },
    onError: (_err, _input, ctx) => {
      if (ctx?.previous) qc.setQueryData(BOOTSTRAP_KEY, ctx.previous);
    },
    onSuccess: (created) => {
      qc.setQueryData<BootstrapResponse>(BOOTSTRAP_KEY, (old) =>
        old ? { ...old, links: old.links.map((l) => (l.id === created.tempId ? created : l)) } : old
      );
    },
  });
}
```

### 3.5 极薄 UI Store

```ts
// apps/web/src/hooks/useUiStore.ts
interface UiState {
  editMode: boolean;
  activePageSlug: string | null;
  selectedEngineId: number | null;
  setEditMode(v: boolean): void;
  setActivePageSlug(slug: string): void;
  setSelectedEngineId(id: number): void;
}
// zustand create<UiState>() —— 不持有服务端数据的副本,服务端数据全部经 TanStack Query 缓存
```

---

## 4. 关键机制设计

### 4.1 稀疏 Position 与重排算法

```ts
// packages/db/src/helpers/position.ts
export const POSITION_STEP = 1024;
export const REBALANCE_THRESHOLD = 2;   // 差值 < 2 触发重排

/** 新建记录:同一父容器内追加到末尾 */
export function nextPosition(existingPositions: number[]): number {
  if (existingPositions.length === 0) return POSITION_STEP;
  return Math.max(...existingPositions) + POSITION_STEP;
}

/**
 * 同父容器内拖放到 [before, after] 之间。
 * 仅适用于「同一父级」的移动;跨父级移动走 crossParentMove()。
 */
export function computeDropPosition(
  before: number | null,   // null 表示落在最前
  after: number | null      // null 表示落在最后
): { position: number; needsRebalance: boolean } {
  if (before === null && after === null) return { position: POSITION_STEP, needsRebalance: false };
  if (before === null) return { position: after! - POSITION_STEP, needsRebalance: after! - POSITION_STEP < 1 };
  if (after === null) return { position: before + POSITION_STEP, needsRebalance: false };

  const gap = after - before;
  if (gap < REBALANCE_THRESHOLD) {
    return { position: before + gap / 2, needsRebalance: true }; // 调用方需整段重排后重新落位
  }
  return { position: Math.floor((before + after) / 2), needsRebalance: false };
}

/** 重排:保持相对顺序,重新分配 1024 步长 */
export function rebalance(orderedIds: number[]): Array<{ id: number; position: number }> {
  return orderedIds.map((id, i) => ({ id, position: (i + 1) * POSITION_STEP }));
}

/**
 * 跨父级移动:独立路径,不复用同父级中值规则——
 * 目标父级下的位置计算与 computeDropPosition 相同,但同时必须更新外键字段(group_id / page_id)。
 */
export function crossParentMove(
  targetSiblingPositions: number[],
  dropIndex: number
): { position: number; needsRebalance: boolean } {
  const before = dropIndex > 0 ? targetSiblingPositions[dropIndex - 1] : null;
  const after = dropIndex < targetSiblingPositions.length ? targetSiblingPositions[dropIndex] : null;
  return computeDropPosition(before, after);
}
```

`Reorder_Service`(`routes/reorder.ts`)伪码:

```ts
async function handleReorder({ kind, items }: ReorderRequest, db: DrizzleDB) {
  // items: [{ id, position, parentId? }]
  const chunks = chunkByParamLimit(items, /* fieldsPerItem */ 3, /* limit */ 100);
  for (const chunk of chunks) {
    await db.batch(chunk.map((item) => buildUpdateStatement(kind, item)));
  }
  return { updated: items.length };
}
```

### 4.2 `db.batch` 组织模式与 chunk 工具

```ts
// packages/db/src/helpers/chunk.ts
const MAX_BOUND_PARAMS = 100;

/**
 * 将条目切分为多组,使每组的绑定参数总数 <= MAX_BOUND_PARAMS。
 * paramsPerItem:单条记录写操作占用的绑定参数个数(如 UPDATE links SET position=?,group_id=? WHERE id=? → 3)。
 */
export function chunkByParamLimit<T>(items: T[], paramsPerItem: number, limit = MAX_BOUND_PARAMS): T[][] {
  const perChunk = Math.max(1, Math.floor(limit / paramsPerItem));
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += perChunk) {
    chunks.push(items.slice(i, i + perChunk));
  }
  return chunks;
}
```

所有写处理器统一遵循「读 → zod 校验 → 单次(或多次分块)`db.batch`」三段式,处理器内部禁止出现 `db.transaction(`;`pnpm lint:rules` 对源码(含注释)全文匹配该文本并以非 0 退出码失败,输出违规文件路径。

### 4.2.1 决策记录:替换式导入的原子边界取代 KD-14 暂存方案

原设计(`docs/design/2026-07-27-beacon-experience-v2.md` §D.4.1 的 KD-14,以及旧版 requirements R34 AC9/AC16)把 tree replace 拆成三段:先把既有页面 slug 改写为 `tmp-import-{nonce}-{id}` 释放唯一约束,再写入包内新树,最后按已保存的旧 id 列表显式删除旧树。暂存 slug 的唯一作用,是让这三段能跨多个 batch 存活。

实现取了更强的方案(`apps/server/src/routes/import.ts` 顶部的原子边界注释块与 `runDestructivePlan`):

- **单批即隐式事务**。replace 构建一份有序语句计划,顺序固定为删除旧 links、删除旧 groups、删除旧 pages、插入新 pages、插入新 groups、插入新 links。计划不超过单批 50 条语句上限(R34 AC17)时整份计划以一次 `db.batch` 提交;单批在 D1 与 libsql 上都是隐式事务,全成或全败,得到严格原子性。
- **超出上限时按有序分块提交**。分块不是原子的,但所有删除都排在任何插入之前,因此中途失败只会留下「部分写入的新树」,不会出现旧树与新树并存,也不会留下任何暂存记录;重试同一次导入即可修复(R34 AC16)。
- **不再需要暂存 slug**。删除先于插入,页面 slug 唯一约束不可能瞬时冲突,KD-14 的改写步骤失去存在理由。
- **主键显式分配**。单批读不到自身早前语句的 `.returning()`,因此新主键按「现有 max id + 偏移」在计划构建阶段一次算出;主键列本身仍是自增列,replace 只是显式给出取值,包内 id 从不写入主键列、仅用作包内引用图(R34 AC11)。若并发写抢先占用了该 id,批次失败并回滚,不会覆盖既有行。
- **遗留数据只在读路径过滤**。旧版本暂存式 replace 被中断留下的 `tmp-import-*` 记录(或手工创建的同前缀 slug),由 `apps/server/src/lib/tmp-import.ts` 在渲染站点的全部读路径(bootstrap 与 export 共用)过滤掉,对用户不可见,并随下一次成功的 replace 一并删除。

取代理由:单批本身就是隐式事务,因此不必用暂存记录去换取跨批存活能力,反而拿到更强的保证(小计划严格全成或全败,大计划的最坏态是单份部分新树而非双份数据),同时消掉了一个用户可见的中间态。同一套「删除先于插入的单份计划」也用于引擎 replace:在软帽 32 个引擎下计划恒在 50 条语句以内,因此永远严格原子,失败不会清空既有 `bang`。

### 4.3 认证:哈希、会话、常时比较

```ts
// apps/server/src/lib/crypto.ts
export async function hashPassword(password: string, pepper: string): Promise<{ hash: string; salt: string }> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const hmacKey = await crypto.subtle.importKey("raw", enc(pepper), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const peppered = await crypto.subtle.sign("HMAC", hmacKey, enc(password));   // §6.4:HMAC pepper 前置
  const derived = await pbkdf2(peppered, salt, 100_000);                       // PBKDF2-SHA256,100k 次
  return { hash: toHex(derived), salt: toHex(salt) };
}

export async function verifyPassword(password: string, pepper: string, hash: string, salt: string): Promise<boolean> {
  const candidate = await hashPassword(password, pepper /* 复用同一 salt 重算 */);
  return constantTimeEqual(candidate.hash, hash);   // 常时比较,R8 AC9
}

export function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
```

```ts
// apps/server/src/lib/session.ts
export async function createSession(db: DrizzleDB, now: number): Promise<{ token: string; expiresAt: number }> {
  const tokenBytes = crypto.getRandomValues(new Uint8Array(32));
  const token = toBase64Url(tokenBytes);
  const tokenHash = toHex(await sha256(token));
  const expiresAt = now + THIRTY_DAYS_MS;
  await db.batch([insertSession({ tokenHash, createdAt: now, expiresAt })]);
  return { token, expiresAt };
}

const RENEW_THRESHOLD_MS = 15 * 24 * 60 * 60 * 1000; // 剩余 <15d
const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;

export async function resolveSession(db: DrizzleDB, token: string | undefined, now: number) {
  if (!token) return { authenticated: false as const };
  const tokenHash = toHex(await sha256(token));
  const row = await db.select().from(sessions).where(eq(sessions.tokenHash, tokenHash)).get();
  if (!row || row.expiresAt <= now) return { authenticated: false as const }; // R8 AC8:视为访客
  let renewed: { expiresAt: number } | undefined;
  if (row.expiresAt - now < RENEW_THRESHOLD_MS) {
    const expiresAt = now + THIRTY_DAYS_MS;
    await db.batch([updateSessionExpiry(tokenHash, expiresAt)]);
    renewed = { expiresAt };
  }
  return { authenticated: true as const, expiresAt: renewed?.expiresAt ?? row.expiresAt, renewed: !!renewed };
}

export async function destroySession(db: DrizzleDB, token: string) {
  try {
    const tokenHash = toHex(await sha256(token));
    await db.batch([deleteSession(tokenHash)]);
  } catch {
    /* 删除失败不影响登出响应,R8 AC6 */
  }
}
```

Cookie 下发统一走一个辅助函数,固定属性:`HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=2592000`(登出时 `Max-Age=0`)。

### 4.4 登录限速

```ts
// apps/server/src/lib/rate-limit.ts
export function lockoutSeconds(failCount: number): number {
  if (failCount < 5) return 0;
  return Math.min(60 * 2 ** (failCount - 5), 3600);   // n=5 时为 60s,上限 3600s
}

export function resolveClientIp(headers: Headers): string {
  return headers.get("cf-connecting-ip") ?? headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
}

export async function recordLoginFailure(db: DrizzleDB, ip: string, now: number) {
  const row = await db.select().from(loginAttempts).where(eq(loginAttempts.ip, ip)).get();
  const failCount = (row?.failCount ?? 0) + 1;
  const lockedUntil = failCount >= 5 ? now + lockoutSeconds(failCount) * 1000 : row?.lockedUntil ?? null;
  await db.batch([upsertLoginAttempt({ ip, failCount, lockedUntil })]);
}

export async function clearLoginFailure(db: DrizzleDB, ip: string) {
  try {
    await db.batch([deleteLoginAttempt(ip)]);
  } catch {
    /* 删除失败不影响登录成功响应,R9 AC5 */
  }
}
```

登录处理器伪码:先查 `locked_until`,若晚于当前时间 → 429 + `Retry-After: <剩余秒数>`;否则校验密码 → 失败走 `recordLoginFailure` + 401,成功走 `clearLoginFailure` + `createSession`。

### 4.5 Bootstrap ETag 与访客过滤

```ts
// apps/server/src/lib/etag.ts
export async function computeBootstrapEtag(payload: BootstrapPayload): Promise<string> {
  // payload 已按访客/管理员过滤后的最终 JSON,保证「内容相同 ⇒ ETag 相同,内容不同 ⇒ ETag 不同」
  const bytes = enc(JSON.stringify(payload, Object.keys(payload).sort()));
  const digest = await sha256(bytes);
  return `"${toHex(digest)}"`;
}
```

```ts
// routes/bootstrap.ts 伪码
async function handleBootstrap(c: Context, deps: AppDeps) {
  const session = c.var.session;                    // 中间件已解析
  const raw = await loadAllData(deps.db);            // pages/groups/links/engines/settings 全量
  const filtered = session.authenticated
    ? raw
    : filterForGuest(raw);                           // 私有页面树剔除 + settings 键白名单
  const sorted = sortAllByPosition(filtered);         // R6 AC8
  const body = {
    ...sorted,
    authenticated: session.authenticated,
    initialized: await isInitialized(deps.db),
  };
  const etag = await computeBootstrapEtag(body);

  // 304 优先级高于「访客默认 200」——无论 session 状态如何,ETag 匹配即短路返回
  if (c.req.header("if-none-match") === etag) {
    return new Response(null, { status: 304, headers: { ETag: etag } });
  }
  if (!session.authenticated && !(await isVisitorModeOn(deps.db))) {
    return c.json({ error: "访客模式已关闭", code: "VISITOR_MODE_OFF" }, 401);
  }
  return c.json(body, 200, { ETag: etag });
}

function filterForGuest(raw: RawBootstrap): RawBootstrap {
  const publicPages = raw.pages.filter((p) => !p.isPrivate);
  const publicPageIds = new Set(publicPages.map((p) => p.id));
  const publicGroups = raw.groups.filter((g) => publicPageIds.has(g.pageId));
  const publicGroupIds = new Set(publicGroups.map((g) => g.id));
  return {
    pages: publicPages,
    groups: publicGroups,
    links: raw.links.filter((l) => publicGroupIds.has(l.groupId)),
    engines: raw.engines,
    settings: pick(raw.settings, GUEST_SETTINGS_KEYS),   // 8 个白名单键
  };
}

// 实际常量位于 packages/shared/src/schemas/settings.schema.ts,
// `wallpaper` 随 Requirement 35 进入访客白名单(由 7 键扩为 8 键;v2 文档 §C.2.1)。
// SETTINGS_KEYS 现等于 GUEST_SETTINGS_KEYS(当前没有 admin-only 的客户端设置键)。
const GUEST_SETTINGS_KEYS = [
  "schema_version", "preset", "color_scheme", "theme_tokens",
  "custom_css", "visitor_mode", "locale", "wallpaper",
] as const;
```

注意:304 短路判断被放在「访客模式关闭 → 401」判断**之前**,这就是 R6 AC9 要求的优先级——ETag 命中时无条件 304,不看认证/访客模式状态。

### 4.6 迁移执行器设计(互斥保证)

`packages/db/src/migrate.ts` 只导出一个函数 `migrate(db): Promise<void>`,仅供 `node.ts` 调用;`worker.ts` 中**不存在任何对该函数的引用**——CF 端的迁移完全由 `wrangler d1 migrations apply --remote`(部署脚本/CI 步骤)驱动,与应用代码运行时无关。这种「代码层面物理隔离」是互斥保证的落地方式,而不是运行时判断部署目标再决定调用哪个函数:

```
Cloudflare 部署流程(CI/CD 或手动):
  pnpm build → wrangler d1 migrations apply beacon --remote → wrangler deploy
  ── 若 migrations apply 命令失败(非 0 退出码),流程在此终止,不继续执行 wrangler deploy,
     不存在任何“回退到程序化 migrate()”的分支(worker.ts 中不导入 migrate.ts)。

Docker/Node 部署流程:
  node server/node.js
  ── node.ts 顶部 await migrate(db) 后才 serve(...),没有等价的 wrangler 调用路径。
```

两条路径在代码层面互不可达对方的迁移机制,`d1_migrations` 表(wrangler 维护)与 `__drizzle_migrations` 表(drizzle 程序化 migrate 维护)永不在同一物理库内同时被写入。

### 4.7 主题三层注入引擎

```ts
// apps/web/src/theme/engine.ts
export interface ThemePreset {
  id: "aperture" | "signal" | "ledger";
  label: string;
  variants: ("dark" | "light")[];
  css: string;          // 预设样式文本;Aperture 与 Signal 均为实际样式,Ledger 仍为占位空字符串 + 元数据
}

export interface ThemeEngineState {
  tokens: Record<string, string>;   // 键不含 --hp- 前缀,如 { accent: "#3ee0c0" }
  presetId: ThemePreset["id"];
  customCss: string;
}

const NODE_IDS = { tokens: "hp-tokens", preset: "hp-preset", user: "hp-user" } as const;

export function ensureStyleNodes(doc: Document): void {
  // 按固定顺序创建(若不存在),保证层叠优先级 tokens < preset < user
  for (const id of [NODE_IDS.tokens, NODE_IDS.preset, NODE_IDS.user]) {
    if (!doc.getElementById(id)) {
      const el = doc.createElement("style");
      el.id = id;
      doc.head.appendChild(el);
    }
  }
}

function tokensToCss(tokens: Record<string, string>): string {
  const decls = Object.entries(tokens).map(([k, v]) => `  --hp-${k}: ${v};`).join("\n");
  return `:root {\n${decls}\n}`;
}

/**
 * 仅更新变化的节点:调用方传入上一次渲染的 state 快照,diff 后只 setText 变化的节点。
 */
export function applyThemeState(doc: Document, prev: ThemeEngineState | null, next: ThemeEngineState): void {
  const tokensText = tokensToCss(next.tokens);
  if (!prev || tokensToCss(prev.tokens) !== tokensText) {
    setNodeText(doc, NODE_IDS.tokens, tokensText);
  }
  if (!prev || prev.presetId !== next.presetId) {
    setNodeText(doc, NODE_IDS.preset, registry.get(next.presetId).css);
  }
  if (!prev || prev.customCss !== next.customCss) {
    setNodeText(doc, NODE_IDS.user, next.customCss);
  }
}

function setNodeText(doc: Document, id: string, text: string) {
  const node = doc.getElementById(id);
  if (node && node.textContent !== text) node.textContent = text;
}
```

```ts
// apps/web/src/theme/presets/registry.ts
class PresetRegistry {
  private presets = new Map<string, ThemePreset>();
  register(preset: ThemePreset) { this.presets.set(preset.id, preset); }
  get(id: string): ThemePreset {
    const p = this.presets.get(id);
    if (!p) throw new Error(`未注册的预设: ${id}`);
    return p;
  }
  list(): ThemePreset[] { return [...this.presets.values()]; }
}
export const registry = new PresetRegistry();
registry.register({ id: "aperture", label: "Aperture", variants: ["dark", "light"], css: apertureCss });
registry.register({ id: "signal", label: "Signal", variants: ["dark", "light"], css: signalCss }); // 追加交付:实际样式
registry.register(ledgerPlaceholder);                                                              // 占位,本轮无样式
```

Signal 已从「占位空字符串」升级为实际样式(`theme/presets/signalCss.ts`,Warm Amber Liquid Glass,dark 与 light 两个变体,token 见 `theme/tokens.ts` 的 `SIGNAL_*_TOKENS`);`signal.placeholder.ts` 文件保留但 registry 不再引用它。Ledger 仍由 `ledger.placeholder.ts` 提供占位元数据。

`.hp-*` 类名常量表与 `--hp-*` 变量名常量表统一在 `apps/web/src/theme/contract.ts` 导出,供组件与 CSS 文件双向引用,避免拼写漂移:

```ts
// apps/web/src/theme/contract.ts
export const HP_CLASS = {
  clock: "hp-clock",
  tabs: "hp-tabs", tab: "hp-tab",
  search: "hp-search", engine: "hp-engine",
  group: "hp-group", groupTitle: "hp-group-title",
  card: "hp-card", cardIcon: "hp-card-icon", cardTitle: "hp-card-title", cardDescription: "hp-card-description",
  emptyState: "hp-empty-state",
} as const;

export const HP_VAR = {
  bg: "--hp-bg", surface: "--hp-surface", surfaceHi: "--hp-surface-hi", elevated: "--hp-elevated",
  text: "--hp-text", muted: "--hp-muted", accent: "--hp-accent",
  radius: "--hp-radius", blur: "--hp-blur", ease: "--hp-ease",
} as const;
```

### 4.8 dnd-kit 拖拽设计

```ts
// apps/web/src/features/edit/DragSorter.tsx(要点,非完整实现)
const sensors = useSensors(
  useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
  useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
);

function handleDragEnd(event: DragEndEvent) {
  const { active, over } = event;
  if (!over || active.id === over.id) return;

  const sameParent = getParentId(active) === getParentId(over);
  const { position, needsRebalance } = sameParent
    ? computeDropPosition(getBeforePosition(over), getAfterPosition(over))
    : crossParentMove(getSiblingPositions(over.parentId), getDropIndex(over));

  if (needsRebalance) {
    const plan = rebalance(getOrderedSiblingIds(sameParent ? getParentId(active) : over.parentId));
    reorderMutation.mutate({ kind, items: plan });
  } else {
    reorderMutation.mutate({
      kind,
      items: [{ id: active.id, position, parentId: sameParent ? undefined : over.parentId }],
    });
  }
}
```

- **跨分组拖拽**:`DndContext` 的 `id` 命名空间覆盖同一页面内全部分组的可排序区域,`over.data.current` 携带目标 `groupId`,据此判定 `sameParent`。
- **键盘替代**:聚焦拖拽手柄后 `Space`/`Enter` 进入拖拽态,方向键调用 dnd-kit 内置的 `KeyboardSensor` 坐标计算,`Enter` 确认触发 `handleDragEnd`,`Esc` 取消(dnd-kit `onDragCancel`)。激活期间用一个 `aria-live="polite"` 区域播报 `"{index} / {total}"`。
- **移动端兜底**:`useMediaQuery("(max-width: 768px)")` 为真且 `editMode` 为真时,渲染「上移」「下移」按钮组(替代拖拽手柄可视区域,不与其互斥),点击直接与相邻元素交换 `position` 后调用同一个 `PATCH /api/reorder`。

---

## 5. 数据模型

八张表定义与 `DESIGN.md` §7 SQL 一致,Drizzle schema 摘要:

```ts
// packages/db/src/schema.ts(节选,字段命名遵循 camelCase → snake_case 自动映射)
export const pages = sqliteTable("pages", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  slug: text("slug").notNull().unique(),
  name: text("name").notNull(),
  icon: text("icon"),
  position: integer("position").notNull().default(0),
  isPrivate: integer("is_private").notNull().default(0),
  createdAt: integer("created_at").notNull(),
  updatedAt: integer("updated_at").notNull(),
});

export const groups = sqliteTable("groups", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  pageId: integer("page_id").notNull().references(() => pages.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  icon: text("icon"),
  position: integer("position").notNull().default(0),
  collapsed: integer("collapsed").notNull().default(0),
  createdAt: integer("created_at").notNull(),
  updatedAt: integer("updated_at").notNull(),
});

export const links = sqliteTable("links", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  groupId: integer("group_id").notNull().references(() => groups.id, { onDelete: "cascade" }),
  title: text("title").notNull(),
  url: text("url").notNull(),
  description: text("description"),
  iconType: text("icon_type").notNull().default("favicon"),
  iconValue: text("icon_value"),
  accent: text("accent"),
  size: text("size").notNull().default("1x"),
  position: integer("position").notNull().default(0),
  createdAt: integer("created_at").notNull(),
  updatedAt: integer("updated_at").notNull(),
});

export const engines = sqliteTable("engines", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  urlTemplate: text("url_template").notNull(),
  bang: text("bang").unique(),
  suggestKind: text("suggest_kind"),
  icon: text("icon"),
  position: integer("position").notNull().default(0),
  isDefault: integer("is_default").notNull().default(0),
});

export const settings = sqliteTable("settings", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),        // JSON 文本
});

export const cssRevisions = sqliteTable("css_revisions", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  css: text("css").notNull(),
  createdAt: integer("created_at").notNull(),
});

export const sessions = sqliteTable("sessions", {
  tokenHash: text("token_hash").primaryKey(),
  createdAt: integer("created_at").notNull(),
  expiresAt: integer("expires_at").notNull(),
});

export const loginAttempts = sqliteTable("login_attempts", {
  ip: text("ip").primaryKey(),
  failCount: integer("fail_count").notNull(),
  lockedUntil: integer("locked_until"),
});
```

外键级联:`groups.page_id` 与 `links.group_id` 均声明 `onDelete: "cascade"`,配合 `PRAGMA foreign_keys=ON`(两端启动时均需设置,libsql 默认关闭)。删除 page/group 的处理器仍显式在同一 `db.batch` 中列出子表删除语句,不完全依赖数据库级联(D1 对级联行为的批量事务语义需要显式验证,详见测试策略),两者互为保险。

`css_revisions` 表本轮虽建表(满足 R3 AC1 完整性),但对应的写入/回滚接口本轮不实现,仅为下一轮 CodeMirror 编辑器预留。

---

## 6. 视觉与交互设计落地

### 6.1 情绪板与版式策略

情绪板:`dark-cinematic` · `glass-luminous` · `kinetic-calm`(Aperture,本轮唯一实现的主题)。版式策略:表演层(缓慢漂移的径向渐变背景)与工具层(朴素可扫读的卡片网格)物理分离——背景层是独立的固定定位 `<div class="hp-backdrop">`,z-index 低于所有交互元素,不参与任何布局计算,保证「工具层」的排版永远稳定,不受背景动效影响。

### 6.2 动效系统

- 时长阶:`150ms`(悬停反馈)· `300ms`(Tab 下划线、落位过渡)· `600ms`(面板级过渡,如设置面板打开)。
- 统一缓动:`--hp-ease: cubic-bezier(0.16, 1, 0.3, 1)`,一个 CSS 变量全站复用,禁止在组件内硬编码第二套 easing 字符串。
- 唯一持续性动效:背景渐变漂移,`opacity ≤ 0.15`,60s 周期,用 CSS `@keyframes` 驱动 `background-position` 或渐变角度,不使用 JS `requestAnimationFrame`(省 CPU)。
- `prefers-reduced-motion: reduce` 时,全局规则将全部 `animation-duration`/`transition-duration` 压至 `0.01ms` 并 `animation-play-state: paused` 背景层。

```css
/* styles/base.css */
@media (prefers-reduced-motion: reduce) {
  *, *::before, *::after {
    animation-duration: 0.01ms !important;
    transition-duration: 0.01ms !important;
  }
  .hp-backdrop { animation-play-state: paused; }
}
```

### 6.3 Aperture Token 表

| 变量 | dark | light |
|---|---|---|
| `--hp-bg` | `#0a0a0f` | `#f2f2f7` |
| `--hp-surface` | `rgba(255,255,255,0.06)` | `#ffffff`(+`1px solid #e4e8ee`,替代 blur) |
| `--hp-surface-hi` | `rgba(255,255,255,0.12)` | `rgba(0,0,0,0.04)` |
| `--hp-elevated` | `rgba(30,32,40,0.85)` | `#eef1f4` |
| `--hp-text` | `#f5f5f7` | `#1c1c1e` |
| `--hp-muted` | `#989da8` | `#636366` |
| `--hp-accent` | `#40e8c8` | `#0b9e86` |
| `--hp-radius` | `20px` | `20px` |
| `--hp-blur` | `24px` | `0px`(light 变体不用 blur) |
| `--hp-ease` | `cubic-bezier(0.16,1,0.3,1)` | 同 dark |

对比度校验结论(WCAG 相对亮度公式,`contrastRatio(fg, bg) = (L1+0.05)/(L2+0.05)`;数值按上表取值重算,上表即 `apps/web/src/theme/tokens.ts` 的实现取值,结论来源为 `apps/web/src/theme/contrast.test.ts` 的属性测试 Property 61,该测试对 Aperture 与 Signal 的四个变体逐一断言正文 ≥7:1、muted ≥4.6:1):

- dark:`--hp-text` (#f5f5f7) 对 `--hp-surface` 实际渲染色(`--hp-bg` #0a0a0f 与 0.06 透明白混合后为 `#19191d`)= **16.1:1**,远超 7:1 要求。
- dark:`--hp-muted` (#989da8) 对同一混合背景 = **6.4:1**,满足 ≥4.6:1。
- light:卡面为不透明 `#ffffff`,正文墨色 (#1c1c1e) = **17.0:1**,muted (#636366) = **6.0:1**,分别满足 ≥7:1 与 ≥4.6:1。
- `--hp-accent` 仅用于焦点环/图标/细节强调,不作大面积文字色,故不纳入正文对比度校验范围,但按钮态文字若使用 accent 底色需另行校验(本轮 accent 使用场景不含大段文字)。

**说明**:本表 dark 与 light 两列以及 `--hp-radius`、`--hp-blur` 的取值均为 Liquid Glass 视觉改版的既定决策,已按 `apps/web/src/theme/tokens.ts` 与 `presets/apertureCss.ts` 的实现取值定稿(对应 requirements R25.2、R25.3、R25.4),对比度下限由上述属性测试守住。light 变体不使用 blur:白色卡面以 1px `#e4e8ee` 边框替代模糊(`--hp-blur: 0px`),该约束继续保留并与 R25.3 一致。

`color_scheme: auto` 时,`Theme_Engine` 监听 `window.matchMedia("(prefers-color-scheme: dark)")` 的 `change` 事件,始终以其结果覆盖用户配置的默认变体;非 auto 时读取 `settings.color_scheme` 固定值。

### 6.4 布局方案

**单屏构图 CSS Grid**:

```css
/* styles/layout.css */
.hp-shell {
  display: grid;
  grid-template-rows: auto auto 1fr;
  grid-template-columns: 1fr;
  min-height: 100dvh;
  padding: clamp(24px, 5vw, 64px);
}
/* 行1: 时钟+设置入口  行2: 页面 Tab  行3: 搜索场 + 分组网格 */
```

**搜索场聚焦景深**:聚焦时给 `.hp-shell` 追加 `data-search-focused="true"`,CSS 选择器 `.hp-shell[data-search-focused="true"] .hp-content-below-search { filter: saturate(0.85); transform: scale(0.98); }`,过渡 300ms `--hp-ease`。

**不对称卡片网格**:

```css
.hp-card-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(160px, 1fr));
  gap: 12px;
}
.hp-card[data-size="2x"] { grid-column: span 2; }
```

### 6.5 背景渐变与噪点(零图片请求)

```css
.hp-backdrop {
  position: fixed; inset: 0; z-index: -1; pointer-events: none;
  background:
    radial-gradient(circle at 20% 30%, color-mix(in srgb, var(--hp-accent) 15%, transparent), transparent 60%),
    radial-gradient(circle at 80% 70%, color-mix(in srgb, var(--hp-accent) 10%, transparent), transparent 55%);
  animation: hp-drift 60s linear infinite;
}
@keyframes hp-drift {
  0%   { background-position: 0% 0%, 100% 100%; }
  50%  { background-position: 10% 5%, 90% 95%; }
  100% { background-position: 0% 0%, 100% 100%; }
}
```

噪点纹理用 SVG `feTurbulence` 生成的 data-URI 直接内联为 `background-image`,零网络请求,例如空状态构图:

```tsx
const NOISE_SVG = `data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.8'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)' opacity='0.04'/%3E%3C/svg%3E`;
```

### 6.6 素材表

| 素材 | 来源 URL | 许可 | 用途 |
|---|---|---|---|
| Space Grotesk Variable woff2 | github.com/floriankarsten/space-grotesk | SIL OFL 1.1 | 显示字体(Tab/时钟/标题) |
| Inter Variable woff2 | github.com/rsms/inter | SIL OFL 1.1 | 正文字体 |
| 中文字符 | 系统栈(不下载) | 各系统自带,无需许可 | `-apple-system, PingFang SC, HarmonyOS Sans SC, MiSans, Microsoft YaHei UI, Microsoft YaHei, Noto Sans CJK SC, sans-serif` |
| Lucide 图标 | lucide.dev / `lucide-react` | ISC | 全站唯一图标库,`strokeWidth 1.5`,16/20/24 三档 |
| 背景渐变/噪点 | 程序化 CSS + SVG `feTurbulence` | 无需许可(自生成) | 空状态与背景层纹理 |

上表原文落到仓库根 `ASSETS.md`,并登记文件路径与实际字节大小(要求自托管字体总体积 ≤200KB)。

---

## 7. API 设计

| 方法 | 路径 | 认证 | 说明 |
|---|---|---|---|
| GET | `/api/health` | 公开 | `{status, schemaVersion}` |
| GET | `/api/bootstrap` | 公开(受访客模式约束) | 首屏单请求,ETag/304 |
| POST | `/api/auth/setup` | 仅未初始化 | 设管理员密码 |
| POST | `/api/auth/login` | 公开 | 限速保护 |
| POST | `/api/auth/logout` | 需会话(容错) | 删除会话+清 Cookie |
| GET | `/api/auth/session` | 公开 | 会话状态 |
| POST/PATCH/DELETE | `/api/pages`、`/api/pages/:id` | Admin | 页面 CRUD |
| POST/PATCH/DELETE | `/api/groups`、`/api/groups/:id` | Admin | 分组 CRUD |
| POST/PATCH/DELETE | `/api/links`、`/api/links/:id` | Admin | 链接 CRUD |
| POST/PATCH/DELETE | `/api/engines`、`/api/engines/:id` | Admin | 引擎 CRUD |
| PATCH | `/api/reorder` | Admin | 批量重排 |
| GET/PUT | `/api/settings`、`/api/settings/:key`(可选单键) | 读公开子集/写 Admin | 设置读写 |
| GET | `/api/export?scope=tree\|full` | Admin | 追加交付:`beacon.export` v1 备份包(v2 §D.3) |
| POST | `/api/import` | Admin | 追加交付:replace/merge 导入,先只读预检(v2 §D.4) |

---

## 8. 错误处理

### 8.1 统一错误体与错误码

```ts
// packages/shared/src/errors.ts
export const ErrorCode = {
  VALIDATION_FAILED: "VALIDATION_FAILED",
  ORIGIN_MISMATCH: "ORIGIN_MISMATCH",
  PAYLOAD_TOO_LARGE: "PAYLOAD_TOO_LARGE",
  UNAUTHORIZED: "UNAUTHORIZED",
  VISITOR_MODE_OFF: "VISITOR_MODE_OFF",
  NOT_FOUND: "NOT_FOUND",
  SLUG_CONFLICT: "SLUG_CONFLICT",
  BANG_CONFLICT: "BANG_CONFLICT",
  PARENT_NOT_FOUND: "PARENT_NOT_FOUND",
  MIN_COUNT_VIOLATION: "MIN_COUNT_VIOLATION",
  SETUP_ALREADY_DONE: "SETUP_ALREADY_DONE",
  RATE_LIMITED: "RATE_LIMITED",
  UNKNOWN_SETTINGS_KEY: "UNKNOWN_SETTINGS_KEY",
  INTERNAL_ERROR: "INTERNAL_ERROR",
} as const;
export type ErrorCode = (typeof ErrorCode)[keyof typeof ErrorCode];

export interface ApiError { error: string; code: ErrorCode; issues?: Array<{ path: string; message: string }>; }
```

### 8.2 HTTP 状态码映射表

| 状态码 | 触发场景 | 错误码 |
|---|---|---|
| 400 | zod 校验失败;未知 settings 键;Setup 密码长度越界 | `VALIDATION_FAILED` / `UNKNOWN_SETTINGS_KEY` |
| 401 | 访客写操作;访客模式关闭下访客访问 bootstrap;登录密码错误;无效会话下访问需权限接口 | `UNAUTHORIZED` / `VISITOR_MODE_OFF` |
| 403 | 写请求 Origin 校验失败 | `ORIGIN_MISMATCH` |
| 404 | 资源 id 不存在 | `NOT_FOUND` |
| 409 | slug/bang 冲突;已初始化再次 setup;删除导致页面/引擎数为 0 | `SLUG_CONFLICT` / `BANG_CONFLICT` / `SETUP_ALREADY_DONE` / `MIN_COUNT_VIOLATION` |
| 413 | 请求体 > 1MB | `PAYLOAD_TOO_LARGE` |
| 429 | 登录限速锁定中 | `RATE_LIMITED`(附 `Retry-After`) |
| 500 | 未捕获异常(error 边界兜底) | `INTERNAL_ERROR`,响应体不含堆栈/SQL |

`error` 边界中间件统一 `catch` 路由处理器抛出的异常,映射为上表结构,生产环境下 `console.error` 记录详情但响应体永不包含数据库语句文本或堆栈。

---

## 9. 测试策略

### 9.1 单元测试(Vitest,`--run` 非 watch 模式)

- `packages/db/src/helpers/position.test.ts`:中值计算、重排、跨父级移动。
- `packages/db/src/helpers/chunk.test.ts`:任意条目数切分正确性。
- `apps/server/src/lib/crypto.test.ts`:哈希/校验往返、常时比较。
- `apps/server/src/lib/rate-limit.test.ts`:锁定公式、IP 解析优先级。
- `apps/web/src/features/search/bang.test.ts`:bang 解析纯函数。
- `apps/web/src/lib/format-time.test.ts`:问候语分段、时钟格式化。
- `apps/web/src/theme/engine.test.ts`:diff 更新策略、token → CSS 生成。

### 9.2 API 集成测试(Node + libsql 内存库 `file::memory:`)

针对每个路由文件对应的处理器,用真实 `createApp` + 内存 SQLite 跑请求/响应断言(CRUD、bootstrap 过滤、settings round-trip、auth 流程、reorder 批量写)。

### 9.3 workerd 冒烟测试

CI 中用 `@cloudflare/vitest-pool-workers`(或 `wrangler dev` + 脚本请求)跑一组最小请求集,专门捕获「只在 Workers 环境炸」的问题——重点是任何误用 `db.transaction()` 的代码路径、`env.DB` 绑定缺失等。此层测试数量少(冒烟性质),不追求覆盖率。

### 9.4 Property-based 测试配置

使用 `fast-check`(TS 生态标准 PBT 库),每个属性最少 100 次迭代,测试文件内以注释标注:

```ts
// Feature: beacon-web-mvp, Property 2: 稀疏排序中值计算
```

PBT 覆盖范围见第 11 节列出的全部 Property;不对 IaC(`wrangler.jsonc`)、CI 编排、纯文档文件(`PLAN.md`/`ASSETS.md`)使用 PBT。

---

## 10. 性能预算落地

### 10.1 chunk 划分策略

- 核心 chunk(必须随首屏加载):React、TanStack Query、Theme_Engine、Search/Tabs/Cards 组件、zod(仅 bootstrap 响应校验用到的子集)。
- 动态导入(`React.lazy` + `import()`)拆分为独立 chunk,仅在进入对应视图/模式时加载:
  - `@dnd-kit/core` + `@dnd-kit/sortable`:仅在 `editMode === true` 时导入 `DragSorter`。
  - `SettingsPanel`:点击设置入口时才 `import()`。
  - `SetupWizard`:仅未初始化路由命中时加载。
- Vite `build.rollupOptions.output.manualChunks` 按上述边界显式分组,避免默认分包把编辑相关代码并入首屏 chunk。

### 10.2 LCP < 1.5s 路径

首屏渲染路径:HTML 内联关键 CSS(`base.css` + `layout.css` 首屏部分)→ 立即渲染骨架(时钟/Tab 占位)→ 单个 `GET /api/bootstrap` 请求(唯一网络请求,无图片、无字体外链)→ 数据到达后填充卡片网格。字体 `font-display: swap` 保证文字不因字体加载被阻塞;背景渐变与噪点均为纯 CSS/SVG,不占用图片请求配额。

---

## 11. Correctness Properties

*属性是应在系统所有合法执行中成立的特征或行为——形式化的正确性陈述,是人类可读需求与机器可验证保证之间的桥梁。以下属性已完成去冗余合并(如新建记录 position 分配跨 4 类实体统一为 1 条属性;级联删除跨 pages/groups 统一为 1 条;settings 往返合并读写与持久化检查等)。*

### Property 1: 新建记录位置步长分配

对任意父容器(页面下的分组、分组下的链接)或全局集合(页面、引擎)现有的位置集合(可为空集),新建记录的 `position` 等于该集合最大值加 1024(集合为空时为 1024)。

**Validates: Requirements 11.1, 12.1, 13.1, 14.1, 15.1**

### Property 2: 稀疏排序中值计算

对任意同一父容器内两个相邻的 `position` 值 `p1 < p2` 且 `p2 - p1 >= 2`,将元素拖放到二者之间时,计算出的新 `position` 严格满足 `p1 < position < p2`,且该操作只写入被移动元素这一行,父级外键字段保持不变。

**Validates: Requirements 15.2**

### Property 3: 排序耗尽触发重排

对任意同一父容器下的 `position` 序列,若任意相邻差值小于 2,则触发的重排操作对该父容器下全部同级元素重新分配为 1024 的整数倍步长,且重排后各元素的相对顺序与重排前完全一致。

**Validates: Requirements 15.3**

### Property 4: 重排请求批量原子性

对任意不超过绑定参数上限的重排条目列表,`PATCH /api/reorder` 在单次 `db.batch` 调用中更新全部条目的目标位置,响应状态码为 200 且反映全部变更。

**Validates: Requirements 15.4**

### Property 5: 跨父级移动同步外键

对任意重排条目,当其 `parentId` 与记录当前父级不同时,操作完成后该记录的父级外键字段(`group_id` 或 `page_id`)精确等于新的 `parentId`。

**Validates: Requirements 15.7, 21.2**

### Property 6: 绑定参数分块切分

对任意数量为 N 的写入条目列表与每条记录占用的绑定参数数,切分函数产生的每个分块参数总数不超过 100,且全部分块按原始顺序拼接后恰好覆盖原始 N 条条目,不重不漏。

**Validates: Requirements 4.5, 15.6**

### Property 7: `db.transaction(` 文本检测

对任意包含文本 `db.transaction(` 的源码文件(含任意行号、任意周围上下文),`pnpm lint:rules` 检查报告出该文件的路径,且退出码非 0。

**Validates: Requirements 4.3**

### Property 8: 写请求体 Schema 校验总相关性

对任意写请求体,当且仅当其满足对应 Shared_Contract zod schema 时被处理器接受;不满足时响应状态码为 400,响应体包含 `error` 字段与非空的字段级 `issues` 数组,数组中每一项对应一个违规字段。

**Validates: Requirements 5.3, 5.4, 12.6, 20.6**

### Property 9: link.url 协议限定

对任意字符串,link 的 `url` schema 接受它,当且仅当它是协议为 `http` 或 `https` 的语法合法绝对 URL。

**Validates: Requirements 5.5**

### Property 10: engine.urlTemplate 占位符校验

对任意字符串,engine 的 `urlTemplate` schema 接受它,当且仅当它同时满足:包含字面量 `{q}` 且是协议为 `http`/`https` 的合法 URL。

**Validates: Requirements 5.6**

### Property 11: 枚举字段取值限定

对任意值,link 的 `size` schema 接受它当且仅当其属于 `{1x, 2x}`;link 的 `iconType` schema 接受它当且仅当其属于 `{favicon, lucide, custom}`。

**Validates: Requirements 5.7**

### Property 12: 级联删除完整性

对任意包含任意数量下属分组与链接的页面(或包含任意数量下属链接的分组),删除该页面(或分组)后,其全部下属分组与链接记录均不再可查询到,且该删除在单次 `db.batch` 调用内完成。

**Validates: Requirements 3.2, 11.5, 12.4**

### Property 13: 唯一约束一致性

对任意已存在 `slug` 的页面记录或已存在 `bang` 的引擎记录,提交另一条使用相同 `slug`(页面)或相同 `bang`(引擎)的创建/更新请求,均被拒绝并返回 409。

**Validates: Requirements 3.3, 11.3, 14.2**

### Property 14: 时间戳字段不变量

对任意新建或更新的记录,其 `created_at`/`updated_at` 字段均为整数,单位为 Unix 毫秒,且其数值落在操作执行时间的合理邻域内(不早于操作发起、不迟于响应返回)。

**Validates: Requirements 3.9**

### Property 15: 访客私有内容过滤

对任意包含私有页面与公开页面混合的数据集,访客(且访客模式开启)请求 bootstrap 时,响应中不包含任何 `is_private` 为真的页面,也不包含此类页面下属的任何分组与链接。

**Validates: Requirements 6.3**

### Property 16: 访客设置键子集

对任意规模的 settings 全集,访客请求 `GET /api/settings` 或 bootstrap 中的 settings 部分时,返回的键集合始终是且仅是 8 个白名单键(`schema_version`、`preset`、`color_scheme`、`theme_tokens`、`custom_css`、`visitor_mode`、`locale`、`wallpaper`)与全集的交集,不包含白名单外的任何键。

**Validates: Requirements 6.4, 16.2**

### Property 17: ETag 内容确定性

对任意两次生成的 bootstrap 响应内容,若内容(经过访客过滤与排序后的最终 JSON)完全相同,则计算出的 `ETag` 相同;若内容存在任意差异,则 `ETag` 不同。

**Validates: Requirements 6.5**

### Property 18: 304 优先级规则

对任意请求,只要其 `If-None-Match` 头与当前 `ETag` 相同,响应始终为 304 且响应体为空,该结论不受请求方是否持有有效会话、访客模式开关状态的影响。

**Validates: Requirements 6.6, 6.9**

### Property 19: 集合排序不变量

对任意乱序输入的 pages、groups、links、engines 记录集合,bootstrap 响应中对应集合按 `position` 字段升序排列。

**Validates: Requirements 6.8**

### Property 20: Setup 密码长度校验

对任意字符串作为 Setup 密码提交,当且仅当其长度落在 [10, 128] 闭区间内时被接受(返回 200);区间外的任意长度均被拒绝并返回 400。

**Validates: Requirements 7.3, 7.4, 7.8**

### Property 21: 密码哈希校验往返

对任意密码字符串 p,使用同一 pepper 计算 `hash(p)` 后,`verify(p, hash(p))` 恒为真;对任意与 p 不同的密码字符串 p',`verify(p', hash(p))` 恒为假。

**Validates: Requirements 8.1, 8.2**

### Property 22: 会话 token 摘要存储

对任意成功创建的会话,`Session_Store` 中存储的值恒等于该次生成的原始 token 的 SHA-256 摘要,且恒不等于原始 token 本身。

**Validates: Requirements 8.3**

### Property 23: 会话滑动续期阈值

对任意会话剩余有效期 r,当 r < 15 天时,一次请求后该会话过期时间被续期为当前时间之后 30 天且重新下发 Cookie;当 r >= 15 天时,过期时间保持不变且不重新下发续期 Cookie。

**Validates: Requirements 8.5**

### Property 24: 容错删除不影响成功响应

对任意会话删除结果(成功或失败),登出请求只要 Cookie 已下发,响应恒为 200;对任意 `login_attempts` 记录删除结果(成功或失败),登录成功的响应不受影响。

**Validates: Requirements 8.6, 9.5**

### Property 25: 失效会话视为访客

对任意在 `Session_Store` 中不存在或已过期的会话 token,携带该 token 的请求被系统处理为与完全不携带会话的请求等价(即视为 Guest_Visitor)。

**Validates: Requirements 8.8**

### Property 26: 常时比较正确性

对任意两个等长字节串,常时比较函数返回真当且仅当二者逐字节相等;对任意不等长字节串,返回假。

**Validates: Requirements 8.9**

### Property 27: 登录失败计数累加

对任意一段连续的登录失败请求序列(数量 n),处理完成后该来源 IP 的 `fail_count` 精确等于 n(以序列开始前的计数为基准累加)。

**Validates: Requirements 9.1**

### Property 28: 限速锁定时长公式

对任意 `fail_count >= 5` 的取值 n,计算出的锁定时长精确等于 `min(60 × 2^(n-5), 3600)` 秒。

**Validates: Requirements 9.2, 9.3**

### Property 29: 锁定期间请求拒绝

对任意 `locked_until` 晚于当前时间的 IP,来自该 IP 的登录请求返回 429,且响应头 `Retry-After` 的值精确等于 `locked_until` 与当前时间之差(秒,向上取整)。

**Validates: Requirements 9.4**

### Property 30: 来源 IP 解析优先级

对任意 `CF-Connecting-IP`、`X-Forwarded-For` 请求头的存在/缺失组合,IP 解析函数按固定优先级(`CF-Connecting-IP` 优先,其次 `X-Forwarded-For` 首个值)返回对应结果;当两者均缺失时,恒返回字符串 `unknown`。

**Validates: Requirements 9.6**

### Property 31: 访客模式关闭时的拒绝

对任意数据集,当 `visitor_mode` 为关闭且请求方为访客时,`GET /api/bootstrap` 恒返回 401 且响应体包含 `error` 字段。

**Validates: Requirements 10.2**

### Property 32: 访客写操作拒绝与数据不变

对任意写方法(POST/PATCH/PUT/DELETE)请求与任意当前数据库状态,当请求方为访客时,响应恒为 401,且数据库在请求前后的内容完全一致(无任何行被插入、更新或删除)。

**Validates: Requirements 10.3**

### Property 33: slug 生成格式

对任意 `name` 字符串,当请求体未提供 `slug` 时,生成的 slug 仅由小写字母、数字与连字符组成,不含其他字符。

**Validates: Requirements 11.2**

### Property 34: 部分更新最小改动与持久化

对任意 PATCH 请求体中出现的允许字段子集(pages/groups/links 均适用,如 `isPrivate`、`collapsed` 等),操作后仅这些字段的值发生变化,其余未出现的字段保持原值不变,`updated_at` 严格增大;且该变更在后续读取(包括页面重新加载后的 bootstrap 请求)中保持一致可见。

**Validates: Requirements 11.4, 11.7, 12.3, 12.5, 13.3**

### Property 35: 404 一致性

对任意资源类型(page/group/link/engine)与任意不存在的 id,对其发起的 GET/PATCH/DELETE 请求统一返回 404,响应体包含 `error` 字段。

**Validates: Requirements 11.6**

### Property 36: 父级外键前置校验顺序

对任意链接创建请求,当提供的 `groupId` 在 `groups` 表中不存在时,无论请求体中其余字段(`title`、`url` 等)是否合法,响应恒为 400 且错误消息说明父分组不存在,该校验先于对其余字段的 schema 校验执行。

**Validates: Requirements 13.2**

### Property 37: 默认引擎唯一性维护

对任意引擎集合,执行「PATCH 将某引擎 `isDefault` 设为真」或「删除当前默认引擎(且仍有其他引擎存在)」操作后,集合中恰好存在一个 `isDefault` 为真的引擎:前者场景下为被操作的目标引擎,后者场景下为剩余引擎中 `position` 最小者。

**Validates: Requirements 14.3, 14.6**

### Property 38: favicon 地址派生

对任意合法的 `http(s)` URL,favicon 地址派生函数从其主机名确定性地构造出图标请求地址,相同主机名恒产生相同的派生地址。

**Validates: Requirements 13.5**

### Property 39: accent 变量映射

对任意提供的 `accent` 字符串值,渲染时该链接卡片的 `--hp-card-accent` 局部变量值恒等于该字符串。

**Validates: Requirements 13.7**

### Property 40: settings 读写往返

对任意合法的键值对集合,通过 `PUT /api/settings` 写入后,再次 `GET /api/settings`(或 bootstrap 中的 settings 部分)读取到的对应键值与写入值完全一致(经 JSON 序列化/反序列化后语义等价)。

**Validates: Requirements 10.1, 16.3, 16.5**

### Property 41: settings 未知键整体拒绝

对任意包含至少一个未在 Shared_Contract settings schema 中声明的键的 PUT 请求体,无论其余键是否合法,整个请求被拒绝,响应状态码为 400,且请求体中的任何键(包括合法键)均未被写入 `settings` 表。

**Validates: Requirements 16.4**

### Property 42: 问候语分段映射

对任意时间点(以本地小时:分钟表示),其恰好落入 05:00–11:59、12:00–17:59、18:00–22:59、23:00–04:59 四个区间之一,且映射到该区间对应的唯一问候文案。

**Validates: Requirements 17.2**

### Property 43: 时钟格式化

对任意给定的时间值,时钟格式化函数产生的显示字符串精确对应该时间的时:分数值。

**Validates: Requirements 17.1**

### Property 44: slug 路由映射

对任意存在于当前页面集合中的 slug,访问 `/p/:slug` 渲染出的活动页面记录的 slug 与之精确匹配。

**Validates: Requirements 17.6**

### Property 45: Stagger 入场数量封顶

对任意活动页面下的卡片数量 N,参与 stagger 入场动效的卡片数量恒等于 `min(N, 12)`。

**Validates: Requirements 17.8**

### Property 46: 引擎切换循环

对任意长度为 L 的引擎列表与任意当前索引 i(0 ≤ i < L),按下 `Tab` 键后新索引恒等于 `(i + 1) mod L`。

**Validates: Requirements 18.3**

### Property 47: 搜索 URL 构造

对任意查询字符串与任意包含 `{q}` 占位符的 `urlTemplate`,构造出的地址恰好是将 `{q}` 替换为该查询字符串的 URL 编码结果,模板中其余部分保持逐字符不变。

**Validates: Requirements 18.4**

### Property 48: bang 解析

对任意输入字符串:若其匹配形如 `!<bang> <剩余文本>` 且 `<bang>` 与某个引擎的 `bang` 字段匹配,解析结果为该引擎与去除前缀后的剩余文本;否则(包括 `!` 开头但未匹配任何引擎的情况),解析结果为当前选中引擎与完整原始输入文本。

**Validates: Requirements 18.6, 18.7**

### Property 49: 引擎选择持久化往返

对任意写入 `localStorage` 的引擎标识,若该标识存在于当前引擎列表中,下次加载时选中该引擎;若该标识不存在于列表中(或未曾写入),下次加载时选中 `isDefault` 为真的引擎。

**Validates: Requirements 18.8, 18.9**

### Property 50: 卡片尺寸列跨度映射

对任意链接的 `size` 值,渲染出的网格列跨度当 `size` 为 `1x` 时恒等于 1,当为 `2x` 时恒等于 2。

**Validates: Requirements 19.2**

### Property 51: data 属性映射

对任意渲染的页面根容器或分组容器,其 `data-page` 或 `data-group` 属性值精确等于对应记录的 slug 或标识,不经过任何转换或截断。

**Validates: Requirements 19.7**

### Property 52: 乐观更新与失败回滚

对任意提交的合法表单数据,界面在发起网络请求之前立即呈现乐观结果;对任意后续返回非 2xx 状态码的响应,界面状态恢复到提交前的快照,并显示包含服务端错误消息的提示。

**Validates: Requirements 20.3, 20.4**

### Property 53: aria-live 位置播报映射

对任意元素在 N 个同级元素中的当前位置索引 i(键盘拖拽状态激活期间),`aria-live` 区域播报的文本中的序号与总数精确对应实际的 `i` 与 `N`。

**Validates: Requirements 21.5**

### Property 54: 上移下移边界交换

对任意长度为 N 的列表与任意非边界索引 i(0 < i < N-1)的元素,点击「上移」使其与索引 `i-1` 交换、点击「下移」使其与索引 `i+1` 交换;对索引为 0 的元素点击「上移」或索引为 `N-1` 的元素点击「下移」,列表顺序保持不变(不越界、不报错)。

**Validates: Requirements 21.7**

### Property 55: 空状态零外部图片请求

对任意空状态渲染实例(任意页面/分组组合下链接数量为 0 的情形),渲染过程中不产生任何针对图片资源(`png`/`jpg`/`jpeg`/`webp`/`gif`/`avif`)的网络请求。

**Validates: Requirements 22.2, 30.4**

### Property 56: 禁用 emoji 与装饰性 Unicode 检测

对任意源码文件或任意渲染后的界面字符串,扫描 emoji 码位区间与指定的装饰性 Unicode 符号(箭头、几何图形符号等)时,匹配结果数量恒为 0;若检测工具发现任意匹配,`pnpm lint:rules` 报告该文件的路径与行号且退出码非 0。

**Validates: Requirements 22.4, 31.5**

### Property 57: Token 变量 CSS 生成

对任意 `theme_tokens` 键值对映射,`#hp-tokens` 节点生成的 CSS 文本对映射中的每一项都恰好包含一条 `--hp-<key>: <value>;` 声明,且不包含映射之外的任何 `--hp-*` 声明。

**Validates: Requirements 24.2**

### Property 58: 仅更新变化节点的 diff 策略

对任意状态转换,若仅 `theme_tokens` 发生变化(`custom_css` 不变),则只有 `#hp-tokens` 节点的内容被替换,`#hp-user` 节点内容字节级不变;若仅 `custom_css` 发生变化,则只有 `#hp-user` 节点内容被替换,`#hp-tokens` 节点内容字节级不变。

**Validates: Requirements 24.5**

### Property 59: 语义类名覆盖完整性

对任意受 Theme_Contract 覆盖的 12 类元素(时钟、Tab 容器、单个 Tab、搜索场、引擎胶囊、分组容器、分组标题、卡片、卡片图标、卡片标题、卡片描述、空状态)的任意渲染实例,其 DOM 节点上都存在对应的 `.hp-*` 语义类名。

**Validates: Requirements 24.6**

### Property 60: auto 配色始终跟随系统偏好

对任意 `settings.color_scheme = "auto"` 配置与任意系统级 `prefers-color-scheme` 取值(dark 或 light)以及任意配置的默认变体,渲染出的实际变体恒等于系统偏好值,而非配置的默认变体。

**Validates: Requirements 25.6**

### Property 61: 对比度计算正确性

对任意一对前景色与背景色(sRGB),对比度计算函数返回的比值精确等于 WCAG 相对亮度公式 `(L1+0.05)/(L2+0.05)`(L1 ≥ L2)的计算结果;应用于 Aperture 已定义的正文/表面色对时,dark 与 light 两变体的结果均不低于 7:1(正文)与 4.6:1(muted)。

**Validates: Requirements 25.7**

### Property 62: 缺失字体回退警告路径

对任意缺失的字体文件路径,系统回退到系统字体栈渲染,且控制台警告消息中包含该缺失路径的精确字符串。

**Validates: Requirements 26.5**

### Property 63: 数字键切页边界映射

对任意按下的数字键 n(1–9)与任意当前页面总数 T:当 n ≤ T 时,活动页面切换为第 n 个页面(按 position 升序的第 n 位);当 n > T 时,活动页面保持不变。

**Validates: Requirements 27.2, 27.3**

### Property 64: Esc 双动作独立性

对任意 Search_Field 聚焦且查询文本非空的状态,按下 `Esc` 键恒同时触发「清空查询文本」与「移除焦点」两个动作,且两者的实现相互独立——其中一个动作因异常未能执行,不影响另一个动作按预期完成。

**Validates: Requirements 27.4**

### Property 65: 图标按钮 aria-label 覆盖

对任意仅包含图标(不含可见文字)的按钮组件实例,其渲染出的 DOM 节点存在非空的 `aria-label` 属性。

**Validates: Requirements 27.7**

### Property 66: 动效 token 取值域合规

对任意在代码中触发的过渡或动画,其使用的 `duration` 取值恒属于集合 `{150ms, 300ms, 600ms}`,其使用的缓动函数恒等于 `cubic-bezier(0.16, 1, 0.3, 1)`。

**Validates: Requirements 28.1, 28.2**

### Property 67: reduced-motion 降级覆盖

对任意原始配置的动效 duration 值,当 `prefers-reduced-motion: reduce` 生效时,实际应用的 duration 恒被覆盖为 `0.01ms`,且背景渐变漂移动效处于停止状态。

**Validates: Requirements 28.4**

### Property 68: Origin 校验正确性

对任意写方法请求与任意 `Origin` 请求头取值,校验函数判定通过当且仅当该值存在且与当前服务主机一致;判定不通过的情形下响应恒为 403,响应体包含说明校验失败的 `error` 字段。

**Validates: Requirements 29.1, 29.2**

### Property 69: 请求体大小限制

对任意请求体字节大小 s,请求被接受当且仅当 `s ≤ 1MB`;`s > 1MB` 的任意取值均导致响应 413。

**Validates: Requirements 29.3**

### Property 70: 统一错误响应结构

对任意由服务端主动产生的错误响应,其响应体恰好包含 `error` 与 `code` 两个顶层字段(校验类错误可额外包含 `issues`),且响应体字符串中不包含任何 SQL 语句关键字模式或堆栈跟踪特征子串。

**Validates: Requirements 29.4**

### Property 71: 中间件顺序决定的优先级确定性

对任意同时违反 Origin 校验与请求体大小限制(> 1MB 且 Origin 缺失或不匹配)的请求,响应状态码恒为 413,不会是 403,因为 body-limit 中间件在固定的中间件注册顺序中位于 origin 校验之前。

**Validates: Requirements 29.6**

### Property 72: 图标规范合规

对任意 Lucide 图标组件的渲染实例,其 `strokeWidth` 属性值恒等于 1.5,其尺寸(`size`/`width`/`height`)取值恒属于集合 `{16, 20, 24}`。

**Validates: Requirements 31.2, 31.3**

---

## 12. 不可协商约束核对表

| 约束 | 落地位置 |
|---|---|
| 禁用 `db.transaction()`,统一 `db.batch([...])` | §4.2 组织模式;Property 7 静态检测;§9.3 workerd 冒烟 |
| CF 端仅 wrangler 迁移 / Node 端仅程序化 migrate,单库单执行者互斥 | §4.6:代码层面物理隔离(`worker.ts` 不导入 `migrate.ts`) |
| 版本精确锁定(drizzle-orm 0.45.x / drizzle-kit 0.31.x / hono 4.12.x / @hono/node-server 2.x / react 19.2.x / vite 8.x / @dnd-kit/core 6.x / sortable 10.x;Node ≥20) | 各 `package.json` 依赖声明(R32) |
| 仅 Lucide 图标(strokeWidth 1.5,尺寸 16/20/24)、零 emoji | §6.6;Property 72、56;`pnpm lint:rules` |
| 原生 CSS + CSS 变量,不引入 Tailwind | `styles/`、`theme/` 目录全部为原生 CSS,`package.json` 不含 tailwind 依赖 |
| 本轮不实现的模块仅预留位置 | `css_revisions` 表已建但无接口;`presets/ledger.placeholder.ts` 仍为占位;`routes/` 不含 icon/suggest(export/import 已追加交付,见 §0 与 §7);UI 无命令面板/PWA/i18n 相关代码 |
