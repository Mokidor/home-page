# Beacon 体验与产品设计方案 v2

| 字段 | 值 |
|------|-----|
| **文档 ID** | `beacon-experience-v2` |
| **版本** | 2.2（residual review 修订） |
| **日期** | 2026-07-27 |
| **状态** | Ready for implementation |
| **权威上游** | `DESIGN.md` v1.1 · `docs/beacon-web-mvp/*`（MVP 已交付基线） |
| **仓库路径** | `docs/design/2026-07-27-beacon-experience-v2.md` |
| **范围** | 体验/产品下一阶段：视觉 2.0 · 中文界面 · 壁纸 · JSON 导入导出；**不**重写后端核心 |

---

## Overview

Beacon MVP（Web + Hono 双运行时 + Aperture token 引擎）已可日用功能闭环，但体验债集中在四处，且均被用户点名：

1. **主题「存在但不可见」** — `theme/engine.ts` + `aperture.css` 已接线，卡片玻璃/背景漂移完成度低，组件语言不统一，观感像未主题化骨架。
2. **界面英中混杂** — 时钟问候已是中文（`早上好`…），但 Edit/Done/Settings/Sort links 等核心操作全英文，与「中文用户为主」冲突。
3. **壁纸键已预留、UI 未做** — `settings.wallpaper` 在 `SETTINGS_KEYS` / `settingsPutSchema` 中存在（`packages/shared/src/schemas/settings.schema.ts`），设置面板与 `.hp-backdrop` 均未消费。
4. **页面树无法 JSON 导入导出** — `DESIGN.md` §3.1/§8 规划了 `/api/export`·`/api/import`，MVP `docs/beacon-web-mvp` 明确推迟；CF↔Docker 迁移与备份通道缺失。

本方案在**保持** `createApp` 单源、`GET /api/bootstrap` 首屏、乐观更新、Origin 校验、`db.batch` 写路径的前提下，交付可感知的 Aperture 2.0 视觉、默认 zh-CN 文案层、壁纸 MVP、页面树 JSON 导入导出。

**契约演进说明（v2.2）**：顶层 bootstrap 键集合稳定（`pages/groups/links/engines/settings/authenticated/initialized`）；`settings` 内 guest 白名单 **7→8**（+`wallpaper`），且 `wallpaper` 值由 `string|null` 演进为 **配置对象|null**。调用方必须按值形状演进处理，见 §E.1 / `normalizeWallpaper`。

---

## Background & Motivation

### 现状锚点（代码事实）

| 区域 | 路径 | 现状 |
|------|------|------|
| 主题引擎 | `apps/web/src/theme/engine.ts` | 三层节点 `#hp-tokens` / `#hp-preset` / `#hp-user`；diff 更新 |
| 契约 | `apps/web/src/theme/contract.ts` | 12 个 `.hp-*` 类 + 10 个 `--hp-*` 变量 |
| Aperture | `apps/web/src/theme/presets/aperture.css` | dark/light token；`.hp-card` blur；`.hp-backdrop` 径向渐变 ≤0.15、60s drift |
| 布局 | `apps/web/src/styles/layout.css` | 单屏 grid、搜索景深、卡片 grid；按钮/表单语言零散 |
| 动效 | `apps/web/src/styles/motion.css` | 150/300/600ms 阶梯、focus-ring、reduced-motion |
| 设置 | `apps/web/src/features/settings/SettingsPanel.tsx` | 预设/配色/访客/引擎；**无壁纸、无导入导出**；文案全英文 |
| 编辑 | `apps/web/src/features/edit/*` | `Edit`/`Done`/`New page`/`Sort links`… 英文 |
| URL 校验 | `packages/shared/src/schemas/common.ts` | `httpUrlSchema` / `isHttpOrHttpsAbsoluteUrl`（Property 9） |
| 壁纸键 | `packages/shared/.../settings.schema.ts` | `wallpaper: z.string().nullable()`；**未进 guest 白名单**；`SETTINGS_KEYS = [...GUEST, "wallpaper"]` |
| 路由挂载 | `apps/server/src/app.ts` | 无 `/api/export` · `/api/import` |
| 批量写 | `packages/db/src/helpers/chunk.ts` | `MAX_BOUND_PARAMS = 100`；`chunkByParamLimit` |
| Body 限 | `apps/server/src/middleware/body-limit.ts` | **1MB** → 413 `PAYLOAD_TOO_LARGE`（全局；import 无单独放宽） |
| 唯一约束 | `packages/db/src/schema.ts` | `pages.slug` UNIQUE；`engines.bang` UNIQUE |
| 最小数量 | pages/engines DELETE handlers | API 级 `MIN_COUNT_VIOLATION`（非 DB 约束） |

### 用户反馈 → 设计映射

| # | 用户原话 | 本方案章节 | 成功标准（可验收） |
|---|----------|------------|-------------------|
| 1 | 前端太丑 / 不像有主题 | §A Visual 2.0 | Aperture dark 下 5 秒内可辨「玻璃 + accent 光感」；卡片/按钮/表单同一组件语言 |
| 2 | 按钮大量英文 | §B 界面语言 | 管理端可见 chrome 零英文按钮标签（专有名 Aperture 等除外） |
| 3 | 没有自定义背景/壁纸 | §C 壁纸系统 | 设置内 4 模式可选；切换后 backdrop 即时合成；持久化 settings |
| 4 | 无法 JSON 导入导出标签页 | §D 导入导出 | Admin 一键导出 pages 树；导入 replace/merge；E2E 往返一致 |

### 为何现在做

- MVP 推迟清单中壁纸与导入导出本属 `DESIGN.md` P0/P1；体验债会直接阻断「日用起始页」定位。
- 数据模型与 API 骨架已就绪：扩展成本远低于从零做主题/备份。
- 中文文案无需完整 i18n 框架即可交付；字典层为二期 en 留口。

---

## Goals & Non-Goals

### Goals

1. **Aperture 可日用审美**：强化 dark-cinematic + glass-luminous；backdrop / 卡片玻璃 / 按钮·表单·焦点环 / 中文排版肉眼可见。
2. **默认 zh-CN**：所有用户可见字符串中文化；结构支持日后 `locale` 切换。
3. **壁纸 MVP**：`none | solid | gradient | image-url` 四模式，与 `.hp-backdrop` 合成；**https-only** image-url。
4. **页面树 JSON 导入导出**：至少 pages → groups → links；可选 engines/settings；admin-only；schema 带版本；**replace 不中途空树**。
5. **最小 diff 对齐架构**：settings 值形状扩展、2 个新路由、前端字典与设置分区；**bootstrap 顶层键稳定**，settings 值与 guest 子集可演进（见 §E.1）。

### Non-Goals（本轮明确不做）

| 项 | 理由 |
|----|------|
| Signal / Ledger 完整视觉 | 可继续占位元数据；仅保证切换不崩、有 fallback 文案 |
| 完整 i18n（en 包、切换 UI） | 二期；本轮硬编码 zh-CN 字典 + 保留 `settings.locale` |
| CodeMirror CSS 编辑器 / `?safecss` / CSS 回滚 UI | 仍属原 M3 延期 |
| 壁纸文件上传 / Bing 每日 / 本地 blob / data: URI | MVP 仅 image-url 外链 + 程序化 solid/gradient |
| 服务端壁纸代理 / CSP 全面加固 | 消除 SSRF 靠「不 fetch」；CSP `img-src` 列为未来 Non-Goal 可选项 |
| 书签 HTML 导入、命令面板、PWA、icon/suggest 代理 | 不在本体验 v2 |
| 多租户、破坏性 DDL | 仅 settings 值语义 + 新 API |
| Tailwind / 新图标库 | 继续原生 CSS + Lucide only、禁 emoji |
| 交互式 DB 事务 | 硬约束 `db.batch` only；replace 用分阶段算法兜底 |

---

## Proposed Design

### 高层架构

```mermaid
flowchart TB
  subgraph Web["apps/web"]
    Copy["copy/zh-CN.ts"]
    Theme["theme/engine + aperture 2.0"]
    ApplyWp["wallpaper/apply.ts\n+ useWallpaperFromBootstrap"]
    SettingsUI["SettingsPanel\n+ Wallpaper + Data"]
    EditUI["EditChrome / Forms\ncopy map"]
    BootstrapQ["useBootstrapQuery"]
  end

  subgraph Server["apps/server"]
    SettingsAPI["PUT/GET /api/settings"]
    ExportAPI["GET /api/export"]
    ImportAPI["POST /api/import"]
    CreateApp["createApp 挂载"]
  end

  subgraph Shared["packages/shared"]
    WallpaperSchema["wallpaperConfigSchema\n+ normalizeWallpaper"]
    ExportSchema["exportBundleSchema"]
    SettingsKeys["GUEST/SETTINGS keys"]
    CssColor["cssColorSubsetSchema"]
  end

  BootstrapQ --> Theme
  BootstrapQ --> ApplyWp
  SettingsUI --> SettingsAPI
  SettingsUI --> ExportAPI
  SettingsUI --> ImportAPI
  SettingsAPI --> SettingsKeys
  SettingsAPI --> WallpaperSchema
  ExportAPI --> ExportSchema
  ImportAPI --> ExportSchema
  ApplyWp --> WallpaperSchema
```

### A. 视觉系统 2.0

#### A.1 情绪板（继承并强化）

| Token 情绪 | 说明 | 落地层 |
|------------|------|--------|
| **dark-cinematic** | 近黑底 `#07080a`，低饱和表面，accent `#3ee0c0` 作唯一高彩 | `--hp-bg` / `--hp-text` / `--hp-accent` |
| **glass-luminous** | 卡片半透明 + 顶边内高光 + 仅卡片层 `backdrop-filter` | `.hp-card` / `.hp-search` |
| **kinetic-calm** | 唯一持续动效：backdrop 60s 漂移；交互 150/300ms | `.hp-backdrop` / `motion.css` |

**验收句**：在 1080p dark 模式下截图，非设计师应能说出「有玻璃质感的深色起始页」，而非「灰底白字列表」。

#### A.2 必须肉眼可见的四件事

1. **Backdrop 动效增强（仍 ≤ 性能预算）**
   - 保留径向 accent 光斑；增加 vignette（边缘压暗 4–8%），**不**提高 blur 层数。
   - 光斑 `color-mix` 峰值 opacity ≤ 0.15（R25.5）；漂移 45–60s。
   - 壁纸层见合成栈。

2. **卡片玻璃语言**
   - 统一 surface + inset 高光 + 1px border-subtle + `backdrop-filter: blur(var(--hp-blur))`。
   - Hover：上浮 2px；`prefers-reduced-motion` 仅改颜色/边框。
   - Light：solid + 1px border、blur=0。

3. **按钮 / 表单 primitives**（`styles/controls.css` 或 `layout.css`）
   - `.hp-btn` / `.hp-btn-primary` / `.hp-btn-ghost` / `.hp-btn-danger`
   - `.hp-input` / `.hp-field` / `.hp-field-error` / `.hp-form-actions`
   - min-height 36px；圆角 `calc(var(--hp-radius) - 4px)`
   - Settings（`.bs-settings*`）**不**用 `.hp-*`，色板对齐 Aperture dark 硬编码（现策略）。

4. **焦点环 + 中文排版**
   - `:focus-visible` → `--hp-accent`（`motion.css`）。
   - 正文 line-height 1.55–1.65；CJK 标题避免 Latin 负 tracking；中文标签不用 `text-transform: uppercase`。

#### A.3 合成栈

```mermaid
flowchart BT
  L0["html/body --hp-bg"]
  L1[".hp-backdrop__fill\n(wall fill: solid/gradient/image-url)"]
  L2[".hp-backdrop__ambient\n(theme drift + vignette)"]
  L3[".hp-shell content"]
  L4["dialogs / settings"]
  L0 --> L1 --> L2 --> L3 --> L4
```

**DOM（mode 字符串与 schema 完全一致）**：

```html
<div class="hp-backdrop" aria-hidden="true"
     data-wallpaper-mode="none|solid|gradient|image-url"
     data-ambient="true|false">
  <div class="hp-backdrop__fill"></div>
  <div class="hp-backdrop__ambient"></div>
</div>
```

- `none`：`__fill` 透明，仅 ambient（≈ 今日行为）。
- `solid` / `gradient` / `image-url`：见 §C.3 CSS 变量格式。
- PR3 只落稳定 BEM 子节点；PR4 只写 apply 逻辑与 `data-*` / CSS 变量，降低冲突。

#### A.4 辅助 CSS 变量（非 10 键契约）

```css
:root[data-hp-scheme="dark"] {
  --hp-border-subtle: color-mix(in srgb, var(--hp-text) 8%, transparent);
  --hp-shadow-card: 0 8px 32px rgba(0, 0, 0, 0.35);
}
```

#### A.5 Signal / Ledger

占位 + **硬 fallback** 到 Aperture CSS（避免空白主题）。本轮不做完整视觉。

#### A.6 关键文件

| 文件 | 变更 |
|------|------|
| `apps/web/src/theme/presets/aperture.css` | 卡片/阴影/vignette/backdrop 子层 |
| `apps/web/src/theme/presets/apertureCss.ts` | 与 css 同源同步 |
| `apps/web/src/styles/layout.css` | 控件、hover、backdrop 子结构 |
| `apps/web/src/styles/controls.css` | 可选拆分 |
| `apps/web/src/App.tsx` | backdrop 子节点（BEM 稳定） |
| `apps/web/src/wallpaper/apply.ts` | 壁纸 apply（PR4） |
| `apps/web/src/hooks/useWallpaperFromBootstrap.ts` | 薄 hook（PR4） |

---

### B. 界面语言（默认 zh-CN）

#### B.1 策略：copy map

```
apps/web/src/copy/
  zh-CN.ts
  types.ts
  index.ts          # t()；locale 缺省 zh-CN
```

- 禁止新增英文用户文案；存量替换为 `t('…')` 或中文字面量。
- 测试优先 `data-testid` / `data-action` / role；字符串断言同步改中文。
- 导出常量（如 `EMPTY_MESSAGE_*`）一并改为中文，作为测试 API 表面。

#### B.2 覆盖范围（摘要；完整见附录 A）

Edit chrome、全部 forms、ConfirmDialog、Settings 全部分区、EmptyState 常量、PageTabs/GroupSection/LinkCard/MoveButtons aria、SearchField/EngineSwitcher、Setup/Login 残留。

**保留英文**：Aperture/Signal/Ledger；引擎品牌名；技术键名 `schema_version` 旁可加中文标签。

#### B.3 测试策略

| 策略 | 说明 |
|------|------|
| 同步改断言 | 凡 `toContain("Edit")` 等 → 中文或 data-attr |
| 导出常量 | `EMPTY_MESSAGE_*` 中文化后更新 `cards.test.tsx` 等引用 |
| 优先稳定选择器 | `data-edit-mode`、`data-drag-target`、`data-testid` |
| PR2 门禁 | 附录 A 所列 **全部** `*.test.tsx` 必须绿 |

#### B.4 服务端

API `error` 多数已中文；ErrorCode 枚举不改。Zod 用户可见 message 逐步中文化。

---

### C. 壁纸 / 背景系统（MVP）

#### C.1 模式（端到端同一字符串）

| `mode`（schema + `data-wallpaper-mode`） | 含义 | 渲染 |
|------------------------------------------|------|------|
| `none` | 仅主题 ambient | 今日行为 |
| `solid` | 纯色 | `__fill` background-color |
| `gradient` | 程序化双色线性渐变 | `linear-gradient(angle, c1, c2)` |
| `image-url` | 外链图 | `background-image: url("…")` + dim 叠层 |

**禁止**在 DOM/CSS 中使用缩写 `image`；一律 `image-url`。

#### C.2 Schema（shared，严格）

```ts
// packages/shared — 与 links 同源绝对 URL 工具，再收紧为 https-only（生产）

import { z } from "zod";

/** Wallpaper image: absolute https only (production). Rejects data:/javascript:/http:/protocol-relative. */
export function isHttpsAbsoluteUrl(value: string): boolean {
  try {
    const u = new URL(value);
    return u.protocol === "https:";
  } catch {
    return false;
  }
}

export const wallpaperImageUrlSchema = z
  .string()
  .max(2048)
  .refine(isHttpsAbsoluteUrl, {
    message: "wallpaper imageUrl must be an absolute https URL",
  });

/**
 * CSS color subset aligned with apps/web theme/contrast.parseCssColor:
 * #rgb | #rrggbb | rgb() | rgba() only. No hsl(), no url(), no semicolons.
 */
export const cssColorSubsetSchema = z
  .string()
  .min(1)
  .max(64)
  .refine(
    (s) => {
      const t = s.trim().toLowerCase();
      if (/^#([0-9a-f]{3}|[0-9a-f]{6})$/.test(t)) return true;
      if (/^rgba?\(\s*[\d.]+\s*,\s*[\d.]+\s*,\s*[\d.]+(\s*,\s*[\d.]+\s*)?\)$/.test(t))
        return true;
      return false;
    },
    { message: "color must be #rgb/#rrggbb/rgb()/rgba()" },
  );

export const wallpaperModeSchema = z.enum([
  "none",
  "solid",
  "gradient",
  "image-url",
]);

export const wallpaperConfigSchema = z
  .object({
    mode: wallpaperModeSchema,
    color: cssColorSubsetSchema.optional(),
    color2: cssColorSubsetSchema.optional(),
    /** degrees 0–360; apply layer appends "deg" when writing CSS var */
    angle: z.number().min(0).max(360).optional(),
    imageUrl: wallpaperImageUrlSchema.optional(),
    dim: z.number().min(0).max(1).optional(),
    ambient: z.boolean().optional(),
  })
  .strict()
  .superRefine((val, ctx) => {
    if (val.mode === "solid" && !val.color) {
      ctx.addIssue({ code: "custom", message: "solid 需要 color", path: ["color"] });
    }
    if (val.mode === "gradient" && (!val.color || !val.color2)) {
      ctx.addIssue({
        code: "custom",
        message: "gradient 需要 color 与 color2",
        path: ["color"],
      });
    }
    if (val.mode === "image-url" && !val.imageUrl) {
      ctx.addIssue({
        code: "custom",
        message: "image-url 需要 imageUrl",
        path: ["imageUrl"],
      });
    }
  });

export type WallpaperConfig = z.infer<typeof wallpaperConfigSchema>;

/** Single normalize entry: used by server GET/bootstrap optional path + web apply. */
export function normalizeWallpaper(raw: unknown): WallpaperConfig {
  if (raw == null) return { mode: "none" };
  if (typeof raw === "string") {
    // legacy: plain URL string → image-url if https, else none
    if (isHttpsAbsoluteUrl(raw)) {
      return { mode: "image-url", imageUrl: raw, dim: 0.35, ambient: true };
    }
    return { mode: "none" };
  }
  const parsed = wallpaperConfigSchema.safeParse(raw);
  return parsed.success ? parsed.data : { mode: "none" };
}
```

**Property tests（对齐 Property 9 风格）**：

- 合法 `https://…` 通过；`http://`、`javascript:`、`data:`、`//cdn…`、相对路径失败。
- 合法 `#0a0c10` / `rgb(1,2,3)` 通过；`hsl(…)`、`url(…)`、含 `;` 失败。

**settings 值**：

```ts
wallpaper: z.union([wallpaperConfigSchema, z.null()]),
```

PUT 只接受对象或 null；**不接受**裸 string（写路径强制新形状）。读路径一律 `normalizeWallpaper`。

#### C.2.1 Guest 白名单完整清单（7→8）

| 表面 | 变更 |
|------|------|
| `GUEST_SETTINGS_KEYS` | 追加 `"wallpaper"`（第 8 键） |
| `SETTINGS_KEYS` | 现为 `[...GUEST, "wallpaper"]` → **改为等于 `GUEST_SETTINGS_KEYS`**（避免重复；当前无其它 admin-only 客户端设置键） |
| `SETTINGS_WRITABLE_KEYS` | 保持含 `wallpaper`（已有） |
| `guestSettingsResponseSchema` | 增加 `wallpaper: settingsValueSchemas.wallpaper.optional()` |
| `GUEST_SETTINGS_KEY_SET` | 自动随数组 |
| 注释 “exactly 7” | → “guest presentation whitelist（含 wallpaper，当前 8）” |
| `settings.ts` / `bootstrap.ts` 注释 “7-key” | 同步 |
| **Property 16**（访客设置键子集） | 期望集含 `wallpaper`；guest **可**见 wallpaper |
| `settings.test.ts` / bootstrap guest 断言 | 从「无 wallpaper」**反转**为「有则包含」 |
| `legalPutArb` 等 fc arb | wallpaper 生成 **对象**，非 string |
| `docs/beacon-web-mvp/design.md` §4.5 / requirements 中「七个键」 | follow-up 文档修订（PR1 或 docs PR） |

#### C.3 前端 apply 路径

**文件约定（对齐架构图与 E.4）**：

- `apps/web/src/wallpaper/apply.ts` — `applyWallpaper(doc, config: WallpaperConfig)` 纯函数
- `apps/web/src/hooks/useWallpaperFromBootstrap.ts` — 读 bootstrap → `normalizeWallpaper` → `applyWallpaper`

```
bootstrap.settings.wallpaper
  → normalizeWallpaper(raw)     // shared
  → applyWallpaper(document, config)
```

**`applyWallpaper` 必须先清后写（避免模式切换残留）** — KD-24：

```ts
// apps/web/src/wallpaper/apply.ts（逻辑契约）
const WALLPAPER_VARS = [
  "--hp-wallpaper-color",
  "--hp-wallpaper-color2",
  "--hp-wallpaper-angle",
  "--hp-wallpaper-image",
  "--hp-wallpaper-dim",
] as const;

function clearWallpaperVars(fill: HTMLElement) {
  for (const v of WALLPAPER_VARS) fill.style.removeProperty(v);
}

export function applyWallpaper(doc: Document, config: WallpaperConfig) {
  const root = doc.querySelector(".hp-backdrop");
  const fill = doc.querySelector(".hp-backdrop__fill");
  if (!(root instanceof HTMLElement) || !(fill instanceof HTMLElement)) return;

  root.dataset.wallpaperMode = config.mode; // none|solid|gradient|image-url
  root.dataset.ambient = String(config.ambient ?? true);

  clearWallpaperVars(fill); // ALWAYS remove inactive vars first

  switch (config.mode) {
    case "none":
      break; // all vars cleared; ambient only
    case "solid":
      fill.style.setProperty("--hp-wallpaper-color", config.color!);
      break;
    case "gradient":
      fill.style.setProperty("--hp-wallpaper-color", config.color!);
      fill.style.setProperty("--hp-wallpaper-color2", config.color2!);
      fill.style.setProperty(
        "--hp-wallpaper-angle",
        `${config.angle ?? 135}deg`, // unit required
      );
      break;
    case "image-url":
      fill.style.setProperty(
        "--hp-wallpaper-image",
        `url("${cssEscapeForUrl(config.imageUrl!)}")`,
      );
      fill.style.setProperty(
        "--hp-wallpaper-dim",
        String(config.dim ?? 0.35),
      );
      break;
  }
}
```

**`cssEscapeForUrl`**：对 `"`、`\`、换行、`)` 做 CSS 字符串转义；输入已是 https 绝对 URL。  
**禁止**将未校验字符串写入 stylesheet 文本或 `custom_css`。  
**禁止**在模式切换后保留上一模式的变量（例如 `image-url` → `solid` 时不得留下 `--hp-wallpaper-image`）。

**CSS（mode 与 schema 一致）**：

```css
.hp-backdrop { position: fixed; inset: 0; z-index: -1; pointer-events: none; overflow: hidden; }
.hp-backdrop__fill {
  position: absolute; inset: 0;
  background-color: var(--hp-wallpaper-color, transparent);
  background-image: var(--hp-wallpaper-image, none);
  background-size: cover;
  background-position: center;
}
.hp-backdrop[data-wallpaper-mode="gradient"] .hp-backdrop__fill {
  background-image: linear-gradient(
    var(--hp-wallpaper-angle, 135deg),
    var(--hp-wallpaper-color),
    var(--hp-wallpaper-color2)
  );
}
.hp-backdrop[data-wallpaper-mode="image-url"] .hp-backdrop__fill::after {
  content: "";
  position: absolute; inset: 0;
  background: rgba(0, 0, 0, var(--hp-wallpaper-dim, 0.35));
}
.hp-backdrop[data-ambient="false"] .hp-backdrop__ambient { opacity: 0; }
```

**读路径 normalize 位置**：

| 路径 | 是否 normalize |
|------|----------------|
| Web apply / bootstrap 消费 | **必须** `normalizeWallpaper`（shared） |
| 服务端 GET settings / bootstrap 序列化 | **推荐**在 map 输出时 normalize，使 API 响应稳定为对象/null，消除遗留 string |
| PUT | schema 拒绝 string，只收对象/null |

兼容窗口：若库中仍有历史 string，normalize 在读侧吞掉；新写入只有对象。

#### C.4 设置 UI

- 模式四选一 chips（标签中文；`data-mode` 值为 schema 枚举）。
- solid / gradient：`<input type="color">` 产出 `#rrggbb`（天然符合 `cssColorSubsetSchema`）。
- image-url：URL 输入 + 隐私提示文案（copy key `wallpaper.privacyNotice`）。
- 保存：`PUT { wallpaper: config }` → 现有 `useUpdateSettingsMutation`。

#### C.5 安全与隐私

| 风险 | 缓解 |
|------|------|
| SSRF | 服务端**永不** fetch `imageUrl`；仅存字符串 |
| 危险 scheme | `wallpaperImageUrlSchema`：**仅 https**；拒 data/javascript/http/相对 |
| CSS 注入 | shared 颜色子集 + setProperty + URL 转义；不进 `#hp-user` |
| 访客隐私 | UI 提示图床可见访客 IP；guest bootstrap **包含** wallpaper（需加载） |
| 混合内容 | https-only 避免 |
| 恶意图片内容 | 浏览器渲染风险；Non-Goal：CSP；可列未来 `img-src` |

**验收（PR1/PR4）**：

1. Unit：scheme 拒绝矩阵（含 Property 9 风格）。
2. Server：PUT wallpaper **不**触发任何 fetch mock。
3. Guest bootstrap 在站长设置后返回 wallpaper 对象。
4. UI 存在隐私提示节点（`data-testid="wallpaper-privacy-notice"`）。

---

### D. JSON 导入导出

#### D.1 范围

| 实体 | MVP | 说明 |
|------|-----|------|
| pages | ✅ | slug/name/icon/position/isPrivate |
| groups | ✅ | page 归属；id 重映射 |
| links | ✅ | group 归属；id 重映射 |
| engines | ✅ 可选 | 默认 full 导出；import 由 `include` 控制 |
| settings | ✅ 可选 | 剥离 secrets；writable + value schema 再校验 |
| sessions / login_attempts / css_revisions | ❌ | 永不导入导出 |

最小树：`include: ["tree"]` → pages+groups+links。

**硬校验**：当 `include` 含 `tree` 时，`bundle.data.pages.length >= 1`，否则 400（禁止空树导入 / 空 replace）。

#### D.2 Bundle Schema

```ts
export const EXPORT_FORMAT = "beacon.export" as const;
export const EXPORT_SCHEMA_VERSION = 1 as const;

// 字段与 API 实体一致（boolean，非 DB 0/1）—— export 路由必须用与 bootstrap 相同的 row 映射器
export const exportPageSchema = z.object({
  id: idSchema,
  slug: slugSchema,
  name: z.string().min(1),
  icon: lucideIconNameSchema.nullable(),
  position: positionSchema,
  isPrivate: z.boolean(),
});
// groups / links / engines 同理 pick API 形状

export const exportBundleSchema = z.object({
  format: z.literal(EXPORT_FORMAT),
  version: z.literal(EXPORT_SCHEMA_VERSION),
  exportedAt: z.number().int().nonnegative(),
  meta: z
    .object({
      appVersion: z.string().optional(),
      sourceSchemaVersion: z.number().int().optional(),
    })
    .optional(),
  data: z.object({
    pages: z.array(exportPageSchema),
    groups: z.array(exportGroupSchema),
    links: z.array(exportLinkSchema),
    engines: z.array(exportEngineSchema).optional(),
    /** loose on wire; import re-validates per key via settingsValueSchemas */
    settings: z.record(z.string(), z.unknown()).optional(),
  }),
});
```

文件内 `id` 仅作引用图；导入**从不**把客户端 id 写入 PK。

#### D.3 API

```
GET  /api/export?scope=tree|full
POST /api/import
```

| 方法 | 鉴权 | Origin |
|------|------|--------|
| GET export | requireAdmin | 与其它 GET 一致 |
| POST import | requireAdmin | 写操作 Origin 校验 |

```ts
export const importRequestSchema = z
  .object({
    bundle: exportBundleSchema,
    strategy: z.enum(["replace", "merge"]).default("merge"),
    include: z
      .array(z.enum(["tree", "engines", "settings"]))
      .min(1)
      .default(["tree"]),
    /**
     * Required whenever strategy === "replace", for ANY include slice
     * (tree / engines / settings / combinations). API seatbelt — not UI-only.
     */
    confirmReplace: z.literal(true).optional(),
  })
  .superRefine((v, ctx) => {
    if (v.strategy === "replace" && v.confirmReplace !== true) {
      ctx.addIssue({
        code: "custom",
        message: "replace 需要 confirmReplace: true",
        path: ["confirmReplace"],
      });
    }
    if (v.include.includes("tree") && v.bundle.data.pages.length < 1) {
      ctx.addIssue({
        code: "custom",
        message: "tree 导入至少需要 1 个 page",
        path: ["bundle", "data", "pages"],
      });
    }
  });
```

**响应**：

```ts
{
  ok: true,
  strategy: "replace" | "merge",
  counts: { pages: n, groups: n, links: n, engines?: n, settings?: n },
  /** 便于排障；无服务端审计表 */
  note?: string
}
```

恢复手段：操作前导出的 JSON 文件（无服务端自动备份表）。

#### D.4 导入策略

```mermaid
flowchart TD
  P[D.4.0 Preflight 只读\n全部校验通过才继续] --> S{strategy}
  S -->|replace| R[按 include 切片执行\n见 D.4.1 矩阵]
  S -->|merge| M[按 include 切片合并]
  R --> C[counts + 200]
  M --> C
  P -->|任一失败| E[400 零写入]
```

##### D.4.0 Preflight（**任何 mutation 之前**，含 rename）— KD-21

**规则**：preflight 失败 → **立即 400**，数据库零变更（不 rename、不 insert、不 upsert settings）。

有序步骤（全部 read-only）：

| 步 | 检查 | 失败 |
|----|------|------|
| 0 | `importRequestSchema`（含 `confirmReplace`、空树规则） | 400 |
| 1 | Soft caps（`IMPORT_SOFT_LIMITS`，仅对 `include` 触及的实体计数） | 400 |
| 2 | 若 `include` ∋ `settings`：对 bundle 中每个 key ∈ `SETTINGS_WRITABLE_KEYS` 跑 `settingsValueSchemas[key].safeParse`；任一失败 → 400；忽略 unknown / secret / `schema_version` | 400；**不在 mutate 后再校验** |
| 3 | 若 `include` ∋ `tree`：构建文件内 id 图；每个 `group.pageId` 必须 ∈ pages.id 集合；每个 `link.groupId` 必须 ∈ groups.id 集合；orphan → 400；bundle 内 `pages.slug` 必须互异 | 400 |
| 4 | 若 `include` ∋ `engines`：`engines.length >= 1`；运行 `normalizeEngineDefaults`（见下）后仍 ≥1 | 400 |
| 5 | 可选：export entity schemas 再 parse 一遍（link urls 等） | 400 |

**PR5 验收钉死**：`include: ["tree","settings"]` 且 settings 非法、tree 合法 → **DB 完全不变**（含无 slug rename）。

##### D.4.0.1 `strategy × include` 组合矩阵 — KD-22

`strategy` 与 `include` **正交**。`replace` **从不**隐含「整库擦除」——只替换 `include` 点名的切片。

| `include` 切片 | `strategy: "replace"` | `strategy: "merge"` |
|----------------|----------------------|---------------------|
| `tree` only | **仅** D.4.1 树 staged replace；**不**碰 engines/settings | 按 slug/name/url 合并树 |
| `engines` only | **仅** KD-13 engine staged replace；**不** rename/delete pages | 引擎按 bang/name 跳过冲突 |
| `settings` only | 覆盖 writable settings 键（upsert）；**不** page/engine 删除 | 同左（settings 无 merge 语义差异：皆 upsert 合法键） |
| `tree` + `engines` | 先 tree stages，再 engine stages（均 preflight 通过后） | 先 tree merge，再 engine merge |
| `tree` + `settings` | 先 tree stages，再 settings upsert | 先 tree merge，再 settings |
| `engines` + `settings` | 先 engines，再 settings | 同序 merge |
| 三者皆有 | tree → engines → settings | tree → engines → settings |

**不变式**：

- **`tree` 不在 `include` 时：禁止任何 page slug rename / page insert / page delete。**
- `confirmReplace: true` 在 **`strategy === "replace"` 时一律必需**，无论 include 是否仅 settings（API 安全带；UI 对 settings-only 可弱化文案但仍发 true）。
- 切片之间：preflight 已保证 settings/tree/engines 全合法；mutate 顺序如上。若 mutate 中途基础设施失败，已完成切片可能已提交（batch 边界）——preflight 将「逻辑校验失败」窗口压到零写入。

##### D.4.1 Tree replace（**仅** `include` ∋ `tree`）

**不变量**：任意 `db.batch` 轮次失败后，库中仍 ≥1 page（及 engines 若本请求触及则 ≥1 engine）。

**采用：rename → insert → explicit delete（insert-before-delete）**

**保留 slug 前缀（必须通过 `slugSchema`）** — KD-23：

```ts
// slugSchema: /^[a-z0-9]+(?:-[a-z0-9]+)*$/
// 禁止 underscore；token/id 仅 [a-z0-9]
const IMPORT_TMP_SLUG_PREFIX = "tmp-import-"; // reserved, non-routable

function tempImportSlug(pageId: number, nonce: string): string {
  // nonce: Date.now().toString(36) + random alnum, lowercase only
  return `${IMPORT_TMP_SLUG_PREFIX}${nonce}-${pageId}`;
  // e.g. tmp-import-m1abc2x-3  — valid slugSchema
}
```

- 路由层：`/p/:slug` 若匹配 `^tmp-import-` → 视为无效/404（与用户 slug 隔离）。
- Export：若存在残留 `tmp-import-*` 页，**排除**出 export bundle（或仅 admin 诊断接口可见）；正常用户导出不带残留。
- Cleanup：下次成功 tree-replace 的 Phase 3 按 **id 列表** 删除；可选非本轮 admin「清理残留 tmp-import」。

```
# 伪代码 — tree replace（preflight 已通过）
assert include.contains("tree")
assert confirmReplace === true   # already in preflight

oldPages = SELECT id, slug FROM pages   # capture id list ONCE
oldPageIds = oldPages.map(p => p.id)
oldGroupIds = SELECT id FROM groups WHERE page_id IN oldPageIds
nonce = lowercaseAlnum(Date.now().toString(36) + random(4))

# --- Phase 1: 释放 slug UNIQUE，保留旧行 ---
# UPDATE pages SET slug = tempImportSlug(id, nonce) WHERE id IN oldPageIds
# （分块 batch；slug 始终 slugSchema-valid）

# --- Phase 2: 插入新树（bundle 真实 slug）---
pageMap = Map<fileId, newDbId>
insert pages (chunked, .returning()) → pageMap
groupMap = Map<fileId, newDbId>
insert groups (remap pageId) → groupMap
insert links (remap groupId)

# --- Phase 3: 显式删除旧树（对齐 pages.ts DELETE，不单靠 CASCADE）---
# 使用 Phase 1 保存的 oldPageIds / oldGroupIds，禁止 slug LIKE：
#   1) DELETE links WHERE group_id IN oldGroupIds   (chunked inArray)
#   2) DELETE groups WHERE id IN oldGroupIds OR page_id IN oldPageIds
#   3) DELETE pages WHERE id IN oldPageIds
# CASCADE 仅作 belt-and-suspenders；Worker 路径不保证 PRAGMA foreign_keys。

# 失败模式：
# Phase 2 中途失败：旧行仍在（slug=tmp-import-…）+ 可能部分新行 → 非空；
#   导出排除 tmp-import-*；可再 import replace 清残留。
# Phase 3 中途失败：新旧并存 → 非空；oldPageIds 已知可用后续清理。
```

**Engines replace（仅 `include` ∋ `engines`）** — **KD-13**：

1. Preflight：`engines.length >= 1`；调用 `normalizeEngineDefaults(engines)`：
   - 若多个 `isDefault: true` → 保留**数组中第一个** default，其余强制 `false`。
   - 若**零个** default → 将 **position 最小**者（并列取数组更前者）设为 `isDefault: true`（KD-13b）。
2. Phase E1：现有 engines 的 `bang` 置 `null`（可空 + UNIQUE 友好），**不要**用 underscore bang。
3. Phase E2：插入 normalize 后的 bundle engines（保证恰好 1 个 default）。
4. Phase E3：`DELETE` 旧 engine 行（按 Phase E1 保存的 oldEngineIds）。
5. `include` 不含 `engines` → **零** engine 语句。

```ts
function normalizeEngineDefaults<T extends { isDefault?: boolean; position: number }>(
  engines: T[],
): T[] {
  const copy = engines.map((e) => ({ ...e, isDefault: e.isDefault === true }));
  const defaults = copy.filter((e) => e.isDefault);
  if (defaults.length === 0) {
    const winner = [...copy].sort(
      (a, b) => a.position - b.position || 0,
    )[0]!;
    winner.isDefault = true;
  } else if (defaults.length > 1) {
    let seen = false;
    for (const e of copy) {
      if (!e.isDefault) continue;
      if (!seen) {
        seen = true;
        continue;
      }
      e.isDefault = false;
    }
  }
  return copy;
}
```

**Merge（默认；仅处理 `include` 切片）**

| 实体 | 匹配键 | 行为（钉死） |
|------|--------|----------------|
| page | `slug` | 存在：更新 name/icon/isPrivate/position；不存在：CREATE |
| group | 目标 page 下 `name` 全等 | 存在：复用 id；不存在：CREATE |
| link | 目标 group 下 **`url` 全等** | **跳过**（不更新 title/icon）；无则 CREATE |
| engine | `bang` 非空则按 bang；否则 `name+urlTemplate` | 冲突 **跳过** |
| settings | key ∈ `SETTINGS_WRITABLE_KEYS` | 每值已在 preflight parse；mutate 仅 upsert 预解析结果 |

**Settings mutate（preflight 已通过）**：

```
// parsedSettings: Array<[key, value]> 来自 preflight，仅 writable + 校验通过
for [key, value] of parsedSettings:
  upsert settings  // db.batch chunk
```

wallpaper 走完整 `wallpaperConfigSchema`（preflight）。

**私有页**：admin export **包含** `isPrivate: true` 页；import 写回后 guest bootstrap **仍**按现有逻辑过滤私有页（无回归）。

**Export 映射**：export 路由 **必须**复用 bootstrap/REST 的 `rowToPage` / `rowToGroup` / `rowToLink` / `rowToEngine`（boolean 而非 0/1），避免往返类型漂移。Export **排除** `slug` 匹配 `^tmp-import-` 的残留页（及其 groups/links）。

##### D.4.2 分块与 id 映射（params / statements）

| 操作 | 每行绑定参数约数（示意） | 说明 |
|------|--------------------------|------|
| INSERT page | 8（slug,name,icon,position,isPrivate,createdAt,updatedAt + 隐式） | 以实际 drizzle 占位为准；`chunkByParamLimit(items, paramsPerItem, 100)` |
| INSERT group | 7 | pageId 已 remap |
| INSERT link | 11 | groupId 已 remap |
| UPDATE slug rename | 2 | id + newSlug |
| DELETE by ids | 1 per id 或 `IN` 分块 | IN 列表也计 bind |

**规则**：

1. **param 上限**：`MAX_BOUND_PARAMS = 100`（已有 helper）—— 按「每 statement 参数」切块。
2. **statement 密度**：每 statement 一行 insert（与现有 routes 一致）；单次 `db.batch([...])` 建议 ≤ 50–100 statements（实现常量 `MAX_STATEMENTS_PER_BATCH = 50`），避免单批过大。
3. **id 映射顺序**：pages 全部分块完成并填满 `pageMap` → 再 groups → 再 links。跨 chunk 的 map 为进程内 `Map`，持久化到下一 batch。
4. **returning()**：pages/groups insert 使用 `.returning({ id: pages.id })`（与 `engines.ts` 一致）；若某 runtime 异常，fallback `SELECT` by unique slug（pages）/ (pageId,name)（groups）。

```ts
// 示意
const PARAMS_PAGE = 8;
const PARAMS_GROUP = 7;
const PARAMS_LINK = 11;

async function insertPagesChunked(rows: NewPage[], pageMap: Map<number, number>) {
  for (const chunk of chunkByParamLimit(rows, PARAMS_PAGE)) {
    // 再按 MAX_STATEMENTS_PER_BATCH 切
    const stmts = chunk.map((r) =>
      db.insert(pages).values(toInsert(r)).returning({ id: pages.id, fileId: /* not in DB */ }),
    );
    // file id 在内存与 chunk 下标对齐：
    const results = await db.batch(asBatch(stmts));
    chunk.forEach((r, i) => pageMap.set(r.fileId, results[i][0].id));
  }
}
```

（实现时可 `values` + `returning` 后用 zip(fileIds, returnedIds)。）

#### D.5 限制：软帽与 1MB 双门闸

**硬限**：全局 `BODY_LIMIT_BYTES = 1_048_576`。Import body 为 `{ bundle, strategy, include, confirmReplace? }`，比裸 export 大约 +2–5% 信封。Export **响应**不受 body-limit 中间件约束；用户再上传受 1MB 约束。

**本轮不**为 `/api/import` 单独提高 limit（避免特殊通道；超大站未来再做 chunked import）。

**软帽（400 `VALIDATION_FAILED`，可预期 UX）** — 按「最坏合理字段」估算，目标占用 ≤ **~800KB**（约 20% 余量到 1MB）：

| 实体 | 软帽 | 最坏粗算 |
|------|------|----------|
| pages | **≤ 40** | ~200 B × 40 ≈ 8 KB |
| groups | **≤ 120** | ~150 B × 120 ≈ 18 KB |
| links | **≤ 600** | ~800 B × 600 ≈ 480 KB（长 URL+description） |
| engines | **≤ 32** | ~300 B × 32 ≈ 10 KB |
| settings | 键有限 | ≪ 50 KB（custom_css 计入 settings 时注意；full 导出 custom_css 可能很大 → **soft：custom_css 导出截断提示或 full 包若 >800KB 仍依赖 413**） |

常量：

```ts
export const IMPORT_SOFT_LIMITS = {
  pages: 40,
  groups: 120,
  links: 600,
  engines: 32,
} as const;
```

**双门闸语义**：

1. Soft：实体计数超限 → **400** + 中文「页面/链接数量超出导入上限」。
2. Hard：JSON 体 >1MB → **413**（中间件），即使用实体未超软帽（例如超长 description/CSS）。

实现者 **不得** 再把 soft 调回 2000 links 而不重算体积。

#### D.6 前端 UX

1. 导出 → 下载 `beacon-export-YYYYMMDD.json`；文案建议「导入前请先导出备份」。
2. 导入 → 预检 schema + soft 计数 → strategy 默认合并 → replace 时 ConfirmDialog **且** body 带 `confirmReplace: true`。
3. 成功 → `invalidateQueries(bootstrap)`，无乐观树更新。

#### D.7 错误码

MVP：`VALIDATION_FAILED` / `PAYLOAD_TOO_LARGE` / `UNAUTHORIZED` / `ORIGIN_MISMATCH`。  
version 不匹配用 `VALIDATION_FAILED` + issues。不强制新 ErrorCode。

---

### E. 与现有架构对齐

#### E.1 契约稳定性（修订表述）

| 契约 | 保持 / 演进 |
|------|-------------|
| `createApp(deps)` | 仅新增 export/import route |
| Bootstrap **顶层键** | 稳定 |
| Bootstrap **settings 子集** | guest **+wallpaper**；值形状演进 |
| 乐观更新 | settings PUT 仍 `applySettingsPut`（对象 wallpaper）；import **invalidate only** |
| Origin / batch / Lucide | 不变 |
| 主题三层节点 | 壁纸不写 `#hp-tokens` |

#### E.2 Settings 最小 diff（完整）

1. `wallpaperConfigSchema` + `cssColorSubsetSchema` + `wallpaperImageUrlSchema` + `normalizeWallpaper`。
2. `settingsValueSchemas.wallpaper` → `z.union([wallpaperConfigSchema, z.null()])`。
3. Guest 白名单 8 键；`SETTINGS_KEYS` 去重合并；`guestSettingsResponseSchema` 加字段。
4. 全库「7 键」测试与文档反转（Property 16）。
5. Server `loadSettingsMap` 可选 normalize wallpaper 输出。

#### E.3 新路由

```
apps/server/src/routes/export.ts
apps/server/src/routes/import.ts
apps/server/src/app.ts
packages/shared/src/schemas/export.schema.ts
packages/shared/src/schemas/wallpaper.schema.ts  # 或并入 settings
```

#### E.4 前端文件

```
apps/web/src/copy/zh-CN.ts
apps/web/src/wallpaper/apply.ts
apps/web/src/hooks/useWallpaperFromBootstrap.ts
apps/web/src/features/settings/WallpaperSection.tsx
apps/web/src/features/settings/DataSection.tsx
apps/web/src/App.tsx                    # backdrop BEM
# 附录 A 全量文案文件
```

#### E.5 ETag

`computeBootstrapEtag` 已哈希完整 payload（含 settings）→ wallpaper 变更自动失效。Import 后客户端 invalidate。

---

## API / Interface Changes

### Settings

```http
PUT /api/settings
{ "wallpaper": { "mode": "image-url", "imageUrl": "https://cdn.example.com/w.webp", "dim": 0.4, "ambient": true } }
```

### Export / Import

```http
GET /api/export?scope=tree|full

POST /api/import
{
  "bundle": { ... },
  "strategy": "replace",
  "include": ["tree"],
  "confirmReplace": true
}
```

---

## Data Model Changes

- 无 DDL / 无 migration 文件。
- 导出 `version: 1` 与 DB `schema_version` 解耦。
- 遗留 wallpaper string 仅读路径 normalize。

---

## Alternatives Considered

| 方案 | 结论 |
|------|------|
| `z.string().url()` 做 imageUrl | **拒绝**：弱于现网 `httpUrlSchema`，放过危险 scheme |
| 先 DELETE 全树再 INSERT | **拒绝**：多 batch 非原子，空树窗口不可接受 |
| 交互事务 | **禁止**：`db.batch` only |
| import 单独 2MB limit | **本轮不做**；软帽压进 800KB |
| 服务端代理图 | 延期（SSRF 面） |
| 完整 i18n | 延期 |
| hsl() 颜色 | 延期至 parseCssColor 扩展后再双端一致 |

---

## Security & Privacy Considerations

1. export/import **admin-only**。
2. export 剥离 password hash/salt。
3. settings import：writable keys + **per-key value schema**。
4. image-url https-only；服务器不 fetch。
5. Origin 写保护。
6. replace：**UI 确认 + API `confirmReplace: true`**。
7. 恢复 = 用户事先导出的文件。
8. 1MB 硬限 + 软实体帽。

---

## Observability

| 信号 | 方式 |
|------|------|
| import 结果 | JSON counts + strategy；无审计表 |
| 破坏性操作 | `confirmReplace` 强制 |
| 前端 | `data-testid`: `wallpaper-section`, `wallpaper-privacy-notice`, `export-btn`, `import-input` |
| 测试 | schema property；import 空树拒绝；guest wallpaper 出现；PUT 无 fetch |

---

## Rollout Plan

1. PR1 shared + 测试反转（编译绿）。
2. PR2 zh-CN ∥ PR3 visual（无硬依赖）。
3. PR4 wallpaper ∥ PR5 import API。
4. PR6 Data UI 粘合。
5. 文档：MVP design「7 键」修订 follow-up。

**风险**：

| 风险 | 缓解 |
|------|------|
| replace 中断 | rename→insert→explicit delete；永不先清空 |
| settings-only replace 擦树 | include 矩阵：无 `tree` 则零 page 语句 |
| 非法包半写入 | D.4.0 preflight 全通过才 mutation |
| 1MB | 软帽 600 links 级 |
| 测试英文锁 | 附录 A 全量 |
| 遗留 string wallpaper | normalizeWallpaper |
| tmp-import 残留 | export 排除；合法 slugSchema；按 id 删除 |

---

## Open Questions

| # | 问题 | 状态 |
|---|------|------|
| 1 | Guest 是否见 imageUrl 明文？ | **已决：是**（渲染需要；代理非本轮） |
| 2 | engines replace 行为？ | **已决 KD-13**：include 含 engines 时 staged replace，≥1 engine；默认 include 不含 engines |
| 3 | 导出含私有页？ | **已决：admin 含；guest 无 export** |
| 4 | locale ≠ zh-CN？ | **已决：仍中文至 en 包** |
| 5 | APP_VERSION？ | **已决：本能力发布标 0.2.0** |

（无未关闭产品 blocker。）

---

## References

- `DESIGN.md` v1.1 §3/§5/§8/§9
- `docs/beacon-web-mvp/design.md` Property 16、§4.5 guest keys
- `packages/shared/src/schemas/common.ts` — `httpUrlSchema` / Property 9
- `packages/db/src/helpers/chunk.ts` — `MAX_BOUND_PARAMS`
- `apps/server/src/middleware/body-limit.ts` — 1MB
- `apps/server/src/routes/engines.ts` — `.returning()` 先例
- `apps/web/src/theme/contrast.ts` — `parseCssColor` 子集对齐

---

## Key Decisions

| ID | 决策 | 理由 |
|----|------|------|
| **KD-1** | Aperture 2.0 强化 glass + backdrop 分层 | 最低成本可感知主题 |
| **KD-2** | zh-CN copy map，非完整 i18n | 主用户语言；二期 en |
| **KD-3** | wallpaper = JSON 对象\|null | 四模式无法单字符串表达 |
| **KD-4** | wallpaper 进 guest 白名单（8 键）；SETTINGS_KEYS 去重 | 访客必须能渲染背景 |
| **KD-5** | 浏览器直连图；**https-only** schema | 无 SSRF；对齐并严于 `httpUrlSchema` |
| **KD-6** | GET `/api/export` + POST `/api/import` admin-only | DESIGN 对齐；batch 友好 |
| **KD-7** | 默认 merge；replace 需 UI + **`confirmReplace: true`** | 防误擦 |
| **KD-8** | `beacon.export` v1 与 DB schema_version 解耦 | 格式独立演进 |
| **KD-9** | import 后 invalidate bootstrap | id remap 下乐观缓存危险 |
| **KD-10** | Signal/Ledger 占位 + Aperture fallback | 聚火 Aperture |
| **KD-11** | 原生 CSS primitives，无 Tailwind | 仓库约束 |
| **KD-12** | 无 DDL | 零迁移部署 |
| **KD-13** | Engine replace 仅 include 时 staged；保证 ≥1 | 关闭 Q2；避免 MIN_COUNT 空洞 |
| **KD-13b** | Engine normalize：**零 default → 最低 position 设为 default**；多 default → 保留第一个 | 搜索始终有默认引擎 |
| **KD-14** | Tree replace = **rename slugs → insert → explicit delete old** | 多 batch 下永不空树；避开 UNIQUE slug 冲突 |
| **KD-15** | 软帽 pages40/groups120/links600 等，目标 ≤800KB；硬 1MB | 双门闸；信封开销可预期 |
| **KD-16** | 颜色仅 `#rgb/#rrggbb/rgb/rgba`；apply 仅 setProperty | 与 parseCssColor 对齐，堵 CSS 注入 |
| **KD-17** | `normalizeWallpaper` 在 shared，双端读路径 | 遗留 string + 稳定 API |
| **KD-18** | DOM/CSS mode 一律 `image-url`；angle CSS 变量带 `deg` | 消除实现漂移 |
| **KD-19** | Link merge：同 group 同 url → **跳过** | 行为可测、无静默覆盖 |
| **KD-20** | Export 使用与 bootstrap 相同 row 映射器；排除 `tmp-import-*` 残留 | boolean/字段一致 |
| **KD-21** | **Preflight 全部通过后才 mutation**（含 settings/图完整性） | 非法包零写入 |
| **KD-22** | `replace`×`include` 正交切片；无 tree 则不 rename pages | 防 settings-only 灾难 |
| **KD-23** | 临时 slug = `tmp-import-{nonce}-{id}`（`slugSchema` 合法）；Phase 3 按 **old id 列表** 删除 | 对齐 slugSchema；不用 underscore |
| **KD-24** | `applyWallpaper` 先 `removeProperty` 全部壁纸变量再按 mode 写入 | 防模式切换 CSS 残留 |

---

## PR Plan

```mermaid
flowchart LR
  PR1[PR1 shared schema]
  PR2[PR2 copy zh-CN]
  PR3[PR3 visual 2.0]
  PR4[PR4 wallpaper]
  PR5[PR5 export/import API]
  PR6[PR6 settings data UI]
  PR1 --> PR4
  PR1 --> PR5
  PR2 --> PR6
  PR3 --> PR4
  PR5 --> PR6
```

**无**硬依赖 `PR2 → PR3`（文案与 CSS 独立；可并行，仅注意减少同文件冲突）。

### PR1 — Shared only（+ 使 CI 绿的测试/类型修补）

- **路径**：`packages/shared/**`；**必要**的 `apps/server` / `apps/web` 测试与类型修补（`legalPutArb`、Property 16、guest 断言反转），**无** feature UI。
- **内容**：wallpaper 全套 schema、`normalizeWallpaper`、export schema、guest 8 键、`SETTINGS_KEYS` 去重、`guestSettingsResponseSchema`。
- **验收**：shared + settings/bootstrap 相关测试绿；scheme/color property tests。

### PR2 — zh-CN

- 附录 A 全量文件 + **全部**列出的 `*.test.tsx`。
- 优先 data-testid；导出常量中文化。
- 可与 PR1/PR3 并行。

### PR3 — Visual 2.0

- Aperture CSS、controls、**稳定** backdrop BEM 子节点（空 apply）。
- 不与 PR4 抢 apply 逻辑。

### PR4 — Wallpaper E2E

- `wallpaper/apply.ts` + hook + Settings WallpaperSection + CSS 变量格式。
- **验收**：四模式；https 拒绝矩阵；PUT 无 fetch；guest bootstrap 含 wallpaper；隐私 notice 可见；**模式切换后无残留 `--hp-wallpaper-image` 等**（KD-24）。

### PR5 — Export/Import API

- preflight → staged replace；include 矩阵；soft caps；`confirmReplace`；chunk+id map；export mappers；`tmp-import-` slugs；explicit Phase 3 deletes；`normalizeEngineDefaults`。
- **验收**：
  - 空树 400；无 confirmReplace 的 replace 400；guest 401；>1MB 413
  - 往返一致
  - **非法 settings + 合法 tree → DB 不变**（含无 rename）
  - **`replace` + `include: ["settings"]` 不改 pages**
  - 临时 slug 匹配 `slugSchema`；export 不含 `tmp-import-*`
  - engine 零 default 包导入后恰好 1 default
  - Phase2 失败后仍 ≥1 page；Phase 3 按 id 显式删 links→groups→pages

### PR6 — Data UI

- 依赖 PR2 + PR5；导出/导入/确认文案。

### 合并顺序

`PR1 → (PR2 ∥ PR3) → (PR4 ∥ PR5) → PR6`

### 门禁

- vitest 绿；Lucide only；`db.batch` only；无 web→db 依赖。

---

## 附录 A · 中文替换与测试清单（完整）

### A.1 组件与用户可见字符串

| 文件 | 英文示例（非穷尽） | 目标 |
|------|-------------------|------|
| `features/edit/EditModeToggle.tsx` | Edit, Done | 编辑 / 完成 |
| `features/edit/EditChrome.tsx` | New page, Edit page, New group, Sort links/groups/pages, Loading reorder…, Edit form | 中文工具栏 + aria |
| `features/edit/PageForm.tsx` | Name, Slug (optional), auto from name, Private page, Cancel, Save page, Add page, Delete | 中文 |
| `features/edit/GroupForm.tsx` | 同类 form 标签 / Save group / Add group | 中文 |
| `features/edit/LinkForm.tsx` | Title, URL, Description, Save link / Add link… | 中文 |
| `features/edit/ConfirmDialog.tsx` | Confirm delete, Delete, Cancel；`deleteConfirmMessage` | 中文 |
| `features/edit/MoveButtons.tsx` | Move up X, Move down X | 上移/下移 |
| `features/edit/form-utils.ts` | 确认文案 helper | 中文 |
| `features/settings/SettingsPanel.tsx` | Settings, Theme preset, Color scheme, Auto/Dark/Light, Visitor mode, Allow guest…, Search engines, Set default, Delete, Add engine, Cancel, Name, URL template, Bang, no bang, (default), Settings failed… | 中文 |
| `features/settings/SettingsEntry.tsx` | Open settings | 打开设置 |
| `features/cards/EmptyState.tsx` | `EMPTY_MESSAGE_*` 三常量 + 默认 UI | 中文常量 |
| `features/cards/LinkCard.tsx` | aria Edit {title} | 编辑 {title} |
| `features/tabs/PageTabs.tsx` | aria Pages, Add page, Edit page {name} | 中文 |
| `features/groups/GroupSection.tsx` | aria Edit group, Add link to… | 中文 |
| `features/search/SearchField.tsx` | placeholder/aria Search（若有） | 搜索 |
| `features/search/EngineSwitcher.tsx` | Search engines 等 | 中文 |
| `features/auth/LoginForm.tsx` / `SetupWizard.tsx` / `LoginEntry.tsx` | 残留英文按钮 | 核对并中文化 |
| `routes/SetupRoute.tsx` / loading UI | Loading 文案 | 中文 |

### A.2 必须同步的测试文件

| 测试文件 | 锁住的英文断言（示例） |
|----------|------------------------|
| `features/edit/edit.test.tsx` | Edit, Delete, Move up/down, Cancel… |
| `features/edit/edit-chrome.test.tsx` | Sort links/groups/pages, New page |
| `features/tabs/page-tabs.test.tsx` | aria-label Add page / Edit page |
| `features/cards/cards.test.tsx` | Edit group, Add link, EMPTY messages, Edit {title} |
| `features/settings/settings.test.ts` / panel tests | Settings 文案（若有） |
| `features/auth/*.test.tsx` | 登录/向导文案 |
| 其它含 `toContain("…")` 用户文案的 web 测试 | PR2 全量扫 |

### A.3 推荐稳定选择器（减少字符串脆测）

- `data-edit-mode`, `data-drag-target`, `data-edit-controls`
- `data-testid="settings-panel"`, `export-btn`, `import-input`, `wallpaper-section`
- `role="switch"` + 中文 label

---

## 附录 B · 导出 JSON 示例（tree）

```json
{
  "format": "beacon.export",
  "version": 1,
  "exportedAt": 1750000000000,
  "meta": {
    "appVersion": "0.2.0",
    "sourceSchemaVersion": 1
  },
  "data": {
    "pages": [
      {
        "id": 1,
        "slug": "home",
        "name": "主页",
        "icon": null,
        "position": 1024,
        "isPrivate": false
      }
    ],
    "groups": [
      {
        "id": 1,
        "pageId": 1,
        "name": "常用",
        "icon": null,
        "position": 1024,
        "collapsed": false
      }
    ],
    "links": [
      {
        "id": 1,
        "groupId": 1,
        "title": "示例",
        "url": "https://example.com",
        "description": null,
        "iconType": "favicon",
        "iconValue": null,
        "accent": null,
        "size": "1x",
        "position": 1024
      }
    ]
  }
}
```

**Import replace 请求示例**：

```json
{
  "bundle": { "...": "同上 export 文件全文" },
  "strategy": "replace",
  "include": ["tree"],
  "confirmReplace": true
}
```

---

## 附录 C · 壁纸配置示例

```json
{ "mode": "none" }
```

```json
{ "mode": "solid", "color": "#0a0c10", "ambient": true }
```

```json
{
  "mode": "gradient",
  "color": "#07080a",
  "color2": "#0b3d36",
  "angle": 145,
  "ambient": true
}
```

```json
{
  "mode": "image-url",
  "imageUrl": "https://cdn.example.com/beacon-wall.webp",
  "dim": 0.4,
  "ambient": true
}
```

**非法（必须拒绝）**：

```json
{ "mode": "image-url", "imageUrl": "http://insecure.example/x.png" }
```

```json
{ "mode": "image-url", "imageUrl": "javascript:alert(1)" }
```

```json
{ "mode": "solid", "color": "url(https://evil)" }
```
