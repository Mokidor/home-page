# Beacon 体验与产品设计方案 v3

| 字段 | 值 |
|------|-----|
| **文档 ID** | `beacon-experience-v3` |
| **版本** | 3.0（草案） |
| **日期** | 2026-07-29 |
| **状态** | Draft · 待评审 |
| **权威上游** | `DESIGN.md` v1.1 · `docs/design/2026-07-27-beacon-experience-v2.md` v2.2（已交付基线） |
| **仓库路径** | `docs/design/2026-07-29-beacon-experience-v3.md` |
| **范围** | 扑克牌液态玻璃标签页 · 完整 EN/CN i18n · Bing 每日 / 自定义 API 壁纸 · 主题切换打磨 · 导入导出收口 · 扩展想法。**不**重写后端核心，不引新框架。 |

---

## Overview

v2.2 已交付「视觉 2.0 + zh-CN 文案层 + 四模式壁纸 + JSON 导入导出」的基线。本方案**承接 v2.2 明确列为二期 Non-Goal 的延期项**（完整 en i18n、Bing 每日壁纸、自定义壁纸 API），**并新增**用户点名的扑克牌液态玻璃标签页视觉。

一句话定性：**本轮 80% 是「接线 + 扩展」，不是从零造。** 仓库地基远比预期完整——探查已逐一核实（见 §0）。

### 用户反馈 → 设计映射

| # | 用户原话 | 章节 | 成功标准（可验收） |
|---|----------|------|-------------------|
| 1 | 标签页扑克牌样式 + 液态玻璃 + 鼠标移上去有液态玻璃流动特效 | §A | 悬停时高光**跟随光标流动**（非静止），卡片有角标/花色识别度，reduced-motion 全降级 |
| 2 | 支持 EN/CN 语言切换 | §B | 设置内一键切 zh-CN/English，全站 chrome 无残留硬编码文案，刷新后保持 |
| 3 | 默认 Bing 每日壁纸 + 自定义壁纸 API | §C | 新装默认走 Bing 当日图；可填自定义 API URL；SSRF 面受控 |
| 4 | 支持切换主题 | §D | 主题/明暗一键可切且**不进设置面板即可切**；有键盘/命令面板入口 |
| 5 | 导入导出标签页 JSON | §E | 已可用；补「按单标签页」维度、UI scope 开关、版本号统一 |
| 6 | 继续扩展想法 | §F | 命令面板、favicon 代理、书签导入、PWA、快捷键层、壁纸历史等，分期挂接 |

---

## 0. 现状审计（代码事实，来自子系统探查）

**结论先行**：5 项需求里，导入导出**已完成**、主题切换**已基本完成**、壁纸/i18n**地基完成但缺关键最后一段**、扑克牌标签页**样式完成但没接线**。

| 领域 | 已落地（代码事实） | 缺口 → 本轮动作 |
|------|-------------------|-----------------|
| **扑克牌标签页** | `styles/tabs.css` 全套扑克牌液态玻璃已写完并经 `main.tsx:11` 接入：`@property --hp-tab-mx/my` 光标插值、`::before` 液态高光、`::after` 高光、`.hp-tab-index` 角标、hover `translateY(-4px)`、`prefers-reduced-motion` 降级。基础层 `.hp-tab` 在 `layout.css:256`（药丸）被 tabs.css 升级为 14px 卡片。 | ⚠️ **`PageTabs.tsx` 未接线**：`handleTabPointerMove`(:154) 与 `tabRankChar`(:58) 均已定义/导出但**渲染里没用**——`renderTabCluster` 直接渲染 `{page.name}`。**结果：流动特效不生效（高光停在正中心不跟手）、角标不显示。** → §A 接线 + 增强 |
| **EN/CN i18n** | `copy/index.ts` 的 `t()` + `copy/zh-CN.ts` 76 键字典，注释明写「换字典即可切 locale」。**`locale` 设置项服务端/schema 全通**：在 guest 白名单 + 可写键、setup 时 seed 成 `"zh-CN"`(`auth.ts:144`)、已随 bootstrap 下发。 | ⚠️ 客户端**从不读 `locale`**；`t()` 是编译期静态、**~90% 未接线**（~10 处真在用 vs ~130 处中文写死在 24 个文件里）；无 en 字典、无 locale store、无切换 UI。 → §B（**零后端改动**） |
| **壁纸** | 四模式 `none/solid/gradient/image-url` 完整：`wallpaper.schema.ts`、`wallpaper/apply.ts`、`useWallpaperFromBootstrap`、`WallpaperSection.tsx` 编辑 UI、`.hp-backdrop` 三层合成、guest 可见。 | ⚠️ **无任何服务端取图代码、无 CSP**（刻意的「绝不 fetch 远程图」SSRF 策略）。**Bing 不开 CORS 且返回相对路径 → 纯前端做不成**，必须新增服务端解析路由。 → §C |
| **主题切换** | 三预设引擎 `aperture/signal/ledger`（**三者均有真实 token CSS**，`signalCss.ts`/`ledgerCss.ts`；`*.placeholder.ts` 是死代码）× `auto/dark/light` 变体；三 `<style>` 节点 `#hp-tokens < #hp-preset < #hp-user` + `data-hp-scheme`；`SettingsPanel` 内**已有可用切换器**；持久化/恢复/乐观即时全通。 | 缺口：切换器**只在设置弹窗内**（无顶栏/快捷键/命令面板一键切）；guest 不能写 settings；`theme_tokens`/`custom_css` 有 schema+引擎但无编辑器 UI；`theme_tokens` 被 preset 覆盖的 cascade 问题；Setup 未暴露 preset；死代码待清。 → §D |
| **导入导出** | **全链路已做**：`export.ts`(scope tree/full) + `import.ts`(只读 preflight、replace/merge、原子 batch、admin 鉴权) + `export.schema.ts` + `DataSection.tsx` 导出下载/导入上传 UI + 大量 property 测试。 | 缺口：无「按单标签页」选择性导出导入；`scope=tree` 未接 UI（写死 full）；无版本迁移（`version` 硬 literal(1)）；标签中文写死；版本号不一致（`export.ts:168` 0.2.0 vs `SettingsPanel:43` 0.1.0）；`DataSection` 无组件测试。 → §E |

---

## A. 扑克牌液态玻璃标签页

### A.1 现状与差距

`tabs.css` 的设计意图已完整（自带注释说明「playing cards」+ cursor-following liquid highlight）。**唯一缺的是 `PageTabs.tsx` 的三处接线**。当前 `renderTabCluster`(:208) 的按钮：

```tsx
<button type="button" role="tab" id={`hp-tab-${page.slug}`} className="hp-tab"
        aria-selected={selected} data-active={selected ? "true" : undefined}
        tabIndex={selected ? 0 : -1} ref={...} onClick={() => onSelect(page.slug)}>
  {page.name}
</button>
```

- **无 `onPointerMove`** → `--hp-tab-mx/my` 永远是初始 `50%` → `::before` 液态高光**不跟手**（悬停只是淡入一个居中光斑，不是「流动」）。
- **无 `.hp-tab-index` / `.hp-tab-label`** → 扑克牌角标（CSS 注释称之为「the single strongest playing-card signifier」）**不渲染**。

### A.2 P0 核心接线（让「流动特效」真正生效）

目标 JSX（详见附录 A）：

```tsx
<button ... onClick={() => onSelect(page.slug)}
        onPointerMove={handleTabPointerMove}>
  <span className="hp-tab-index" aria-hidden="true">{tabRankChar(page.name)}</span>
  <span className="hp-tab-label">{page.name}</span>
</button>
```

- `handleTabPointerMove` 已存在，直接挂上即可：它把光标位置写成 `--hp-tab-mx/my`，配合 tabs.css 里 `transition: --hp-tab-mx 300ms` + `@property` 插值，高光**平滑流向光标** = 用户要的「液态玻璃流动特效」。
- `tabRankChar(page.name)` 取首字素（"Home"→"H"，"工作"→"工"）作角标。
- **零新增 CSS**、零新依赖。这是全方案 ROI 最高的一步，可独立成 PR 先落。

### A.3 扑克牌质感增强（P1，做足「牌」感）

| 增强 | 做法 | 约束 |
|------|------|------|
| 双角标 | 左上正向 + 右下旋转 180°（真实扑克牌特征） | 纯 CSS 伪元素/第二 span，`aria-hidden` |
| 花色 pip | **禁 emoji（项目硬约束）**：用 CSS 几何绘制或 Lucide 图标做单色花色符，随 accent 上色；或干脆不做花色、只强化角标字母 | 遵守 §DESIGN 5.5「零 emoji + Lucide only」 |
| 「打出的牌」 | active tab 在现有 `translateY` 基础上加极轻 `rotate(-1deg)` 或更高抬升 | reduced-motion 下取消 |
| 发牌入场 | 首次挂载/切页时卡片 20ms 步进 stagger（对齐 DESIGN §5.1，封顶 12 张） | 复用 motion.css 时长阶 |

> **建议**：A.3 中花色 pip 与项目「零 emoji」约束有张力。推荐**以角标字母为主**（已设计好、语义清晰、双语友好），花色仅作可选的 CSS 单色装饰，避免引入彩色符号。

### A.4 液态玻璃流动细化（P1）

- 现有单层 `::before` radial 已够「流动」。若要更「液态」：叠加第二层反向位移的折射高光（`::before` 跟手 + 一条 specular streak 随 `--hp-tab-mx` 反向移动）。
- **性能护栏**：`will-change: transform` 已在；限定仅 hover 态计算；`@media (pointer: coarse)`（触摸设备）关闭指针追踪，退化为静态高光。
- **首屏/SSR**：`onPointerMove` 是 client-only，`renderToStaticMarkup` 的 SSR 输出不含指针态，无回归。

### A.5 可访问性与测试

- 角标 `aria-hidden="true"`；`role="tab"`、`aria-selected`、`tabIndex` 逻辑不变；焦点环沿用 `:focus-visible`。
- `prefers-reduced-motion`：tabs.css 已停高光追踪与抬升，仅保留颜色/边框变化——保持。
- **测试影响**：`page-tabs.test.tsx` 现断言 `toContain("Home"/"Work")`、`hp-tab`、`hp-tabs-underline` 仍成立（名字仍在 DOM）；但会新增 `hp-tab-index`/`hp-tab-label` 节点与角标字母。→ 新增断言覆盖角标存在，确认无快照回归。

**验收**：悬停任意标签，高光可见地朝光标移动并带拖尾；每张牌左上有角标字母；active 牌明显「抬起」；开启 reduced-motion 后无位移、无追踪；触摸设备不卡顿。

---

## B. EN/CN 完整 i18n

### B.1 现状与策略

`t()` 已是「换字典即可切 locale」的设计，但硬编码闭包 `zhCN`、无 locale 参数、组件里 ~90% 没走它。`locale` 服务端已全通（**本节零后端/零 schema 改动**）。

策略沿用 v2 KD-2「轻量字典，不引 i18next」：把 `t()` 升级为**运行时按 locale 取词 + 一个订阅 locale 的 hook**，让切换即时重渲染。

### B.2 目标架构

```
copy/
  zh-CN.ts        # 现有 76 键 + 补 ~60 新键
  en.ts           # 新增：同 key 集的英文
  index.ts        # dictionaries 表 + t(key, params, locale) + useT() hook
```

1. **字典表**：`const dictionaries = { "zh-CN": zhCN, "en": en } as const;`
2. **`t()` 保留**（供非渲染场景：`form-utils.ts`/`login-errors.ts`/`format-time.ts`/`setup-defaults.ts`），签名扩展为 `t(key, params?, locale = currentLocale)`。
3. **新增 `useT()`/`useCopy()` hook**：`const t = useT()`，内部订阅 `useUiStore(s => s.locale)`，locale 变则组件重渲染。
4. **locale store**：`useUiStore` 加 `locale` + `setLocale`（`hooks/useUiStore.ts`，与 `editMode` 等并列）。
5. **`useLocaleFromBootstrap`**：仿 `useThemeFromBootstrap`，从 `data.settings.locale` 水合 store，缺省 `zh-CN`。
6. **localStorage 镜像**（可选）：首屏 bootstrap 未回前用本地值预置，避免语言闪烁（复用 `engine-storage.ts` 的本地持久化范式）。

### B.3 字典补齐（~135 键）

现有 76 键可直接配英文。**新增 ~60 键**（这些字符串目前完全没 key）：

| 分组 | 覆盖文件 | 约数 |
|------|----------|------|
| 壁纸 | `WallpaperSection.tsx`（背景壁纸/颜色/角度/保存/模式标签…） | ~17 |
| 数据管理 | `DataSection.tsx`（数据管理/导出 JSON/导入 JSON/合并/替换/确认…） | ~18 |
| 初始化向导 | `SetupWizard.tsx` / `SetupRoute.tsx`（初始化/管理员密码/确认…/加载…） | ~12 |
| 登录 | `LoginForm.tsx` / `LoginEntry.tsx` / `login-errors.ts` | ~11 |
| 问候 | `lib/format-time.ts`（早上好/下午好/晚上好/夜深了） | 4 |

zh-CN 侧同步补这 ~60 键（把散落中文字面量收进字典）。

### B.4 接线 ~24 文件

把硬编码文案改走 `useT()`/`t()`。重点：

- **`GroupSection.tsx`**：修死 import（`import t` 但从不调用）+ 硬编码**英文**残留（`Expand group`/`Drop links here`/`Drag ...`，:98/:157/:189）→ 用已有 `group.*`/`drag.*` 键。
- **`EditChrome.tsx`**：模块级 `t()`（`DRAG_TARGETS` :65-69、`DragChunkFallback`）在 import 时求值一次，**不随 locale 重渲染** → 移进渲染作用域；注意 :247 `DRAG_TARGETS.map((t) => …)` 用 `t` 遮蔽了导入的 `t`，改 hook 后需改名避坑。
- 其余 `SettingsPanel/PageForm/LinkForm/GroupForm/MoveButtons/ConfirmDialog/EmptyState/PageTabs/LinkCard/SearchField/EngineSwitcher/SettingsEntry/form-utils/setup-defaults` 等：多数键**已存在**（`settings.*`/`form.*`/`confirm.*`/`move.*`/`tabs.*`/`empty.*`/`card.*`），接上即可。

### B.5 切换 UI

`SettingsPanel` 加「语言 / Language」一行（与主题预设/配色同款按钮组）：`zh-CN` / `English`。点击 → `setLocale(x)`（即时）+ `putSetting({ locale: x })`（持久化，PUT 已支持）。新增 copy key `settings.language` 一对。

### B.6 测试与服务端（可选）

- 测试：把 `toContain("编辑")` 一类字面量断言改为**稳定选择器**（`data-action`/`data-testid`/`role`）或按 locale 参数化；新增「切 en 后关键节点出现英文」用例。
- 服务端错误串（`settings.ts`/`auth.ts` 的 `校验失败`/`系统已初始化` 等）中文写死——**列为二期可选**，多数经 `mutationErrorMessage` 透出，非本轮阻塞。

**验收**：设置里切 English，编辑/表单/设置/确认框/壁纸/数据/登录全部英文；切回中文全部中文；刷新后保持；reduced-motion 无关。

---

## C. 壁纸 v2：Bing 每日 + 自定义 API

### C.1 架构关键决策（CORS 逼出的服务端）

现有系统**绝不 fetch 远程图**，Bing 端点（`bing.com/HPImageArchive.aspx`）**不开 CORS 且返回相对路径** → 纯前端拿不到当日图 URL。必须引入服务端。两条路线：

| 方案 | 服务端做什么 | 隐私 | SSRF 面 | 成本 | 结论 |
|------|-------------|------|---------|------|------|
| **① 只解析 URL（推荐）** | fetch Bing/自定义 API 的 **JSON/元数据**，解析出绝对 https 图片 URL 回给前端；**浏览器仍直连图床加载图片字节** | 图床见访客 IP（同现有 image-url，UI 已有提示） | 小：只 fetch 白名单 JSON 端点，不回传任意字节 | 低：一次小 JSON，可日缓存 | **采纳（KD-34）** |
| ② 代理图片字节 | 服务端下载图片并回传 | 隐藏访客 IP | 大：任意 URL 取任意字节 | 高：带宽 + CF 子请求/CPU 预算 | 延期（列未来选项） |

### C.2 Schema 扩展（`packages/shared/src/schemas/wallpaper.schema.ts`）

- `wallpaperModeSchema` 增 `"bing-daily"` | `"api-url"`（注意端到端字符串一致，勿缩写）。
- `wallpaperConfigSchema`（当前 `.strict()`，**必须放开新字段否则被拒**）新增可选：
  - `apiUrl`: 复用 https-only 校验（自定义 API 端点）
  - `refreshEveryHours`: number，默认 24（缓存节流）
  - `bingIndex`: 0–7，Bing 往期第几天（默认 0=今日）
- `.superRefine`：`api-url` 需 `apiUrl`；`bing-daily` 无必填。
- `normalizeWallpaper`：**`{ mode: "bing-daily" }` 作为「默认 Bing」**——新装 setup 可 seed 此值（`auth.ts` 壁纸默认从 `null` 改为 `{mode:"bing-daily"}`，满足「默认 Bing 每日壁纸」）。

### C.3 服务端解析路由（新）

```
apps/server/src/routes/wallpaper.ts   →  GET /api/wallpaper/resolve?source=bing|api&url=<自定义API>
apps/server/src/app.ts                →  app.route("/api/wallpaper", wallpaperRoutes(deps))
```

- `source=bing`：fetch `https://www.bing.com/HPImageArchive.aspx?format=js&idx=<i>&n=1&mkt=<locale>`，拼出 `https://www.bing.com<urlbase>_UHD.jpg`；**当天结果缓存**（内存/D1，key 含 idx+mkt）。
- `source=api`：**SSRF 护栏**——仅 https、解析后**拒内网/保留 IP 段**、3s 超时、响应 ≤ 允许上限、`Content-Type` 白名单（`application/json` 或 `image/*`）。返回 `{ imageUrl }`。
- 复用/对齐 DESIGN §11 icon/suggest 代理的 SSRF 规则（同一套护栏，见 §F.3 可共用工具）。
- **首次打破「不 fetch」红线**——文档与代码注释写明边界。

### C.4 前端 resolve（新）

```
apps/web/src/wallpaper/resolve.ts            # async: {mode:bing-daily|api-url} → 具体 imageUrl
apps/web/src/hooks/useWallpaperFromBootstrap.ts  # bing/api 模式先 resolve，再合成 {mode:image-url} 喂 applyWallpaper
```

- `applyWallpaper` 保持**纯同步**不变；渲染路径（`--hp-wallpaper-image` + dim 叠层，`layout.css:125/138`）**原样复用**。
- 客户端缓存（localStorage + TTL=`refreshEveryHours`）避免每次进站打服务端。
- 失败兜底：resolve 失败 → 退回 `ambient`（渐变 mesh），不留白屏。

### C.5 CSP（首次引入）

- 若采纳方案①（浏览器直连图）：在 `node.ts:67-69` / `worker.ts` 静态服务出口加 `Content-Security-Policy`，`img-src 'self' https: data:`（放行 https 图床 + 程序化 data-URI 噪点）。
- `origin.ts`（只管写方法）无需改。
- CSP 收紧节奏：先 `img-src` 起步，其余指令列后续（避免一次性打断 `#hp-user` 自定义 CSS 的 `url()`）。

### C.6 设置 UI（`WallpaperSection.tsx`）

`MODES` 增两项 chip：「Bing 每日」「自定义 API」。api-url 模式显示 URL 输入 + 刷新频率 + 隐私提示（图床见 IP）。Bing 模式显示往期天数选择（可选）。保存走现有 `useUpdateSettingsMutation`。

**验收**：新装默认显示 Bing 当日图；切「自定义 API」填入返回图 URL 的端点后生效；断网/超时回退渐变；服务端拒内网 URL（SSRF 用例）；CSP 头存在。

---

## D. 主题切换（打磨 + 可达性提升）

### D.1 现状

三预设 × 明暗全通，`SettingsPanel` 内切换器可用且乐观即时。基础需求「支持切换主题」**已满足**。本节是把它从「藏在设置弹窗」提升为「随手可切」。

### D.2 缺口 → 动作

| 缺口 | 动作 | 优先级 |
|------|------|--------|
| 只能进设置弹窗切 | 顶栏/工具区加一键 **明暗 toggle**（不开面板）；preset 切换进命令面板（§F.1） | P1 |
| 无键盘入口 | 对齐 DESIGN 键盘优先：`T` 切明暗、命令面板切 preset/壁纸/语言 | P1 |
| `SettingsPanel` 硬编码 `PRESETS`(:45) | 改用 `registry.list()` / `listPresetIds()`，单一数据源 | P2 |
| guest 不能写 settings | 可选：guest 走 client-only（localStorage + 直接 `applyThemeState`）本地覆盖，不持久化到服务端 | P2 |
| `theme_tokens`/`custom_css` 无编辑器 | 原 M2 延期项；本轮**只标注**，CodeMirror 编辑器另立 PR | P2 |
| `theme_tokens` 被 preset 的 `:root` 覆盖 | cascade `#hp-tokens < #hp-preset`：提升 `#hp-tokens` 特异性，或文档说明「深度自定义走 `custom_css`」 | P2 |
| Setup 未暴露 preset（后端已支持 `auth.ts:118`） | 向导加预设选择，onboarding 即定调 | P2 |
| 死代码 | 删 `signal.placeholder.ts` / `ledger.placeholder.ts`（registry 用 `*Css.ts`） | P2 |

**验收**：顶栏一键切明暗即时生效并持久化；`T` 键同效；Signal/Ledger 切换真实变样（非回退 Aperture）；registry 单源；死代码清除。

---

## E. 导入导出打磨

### E.1 现状

端到端已完成（含 replace/merge、preflight 零写入、admin 鉴权、property 测试）。需求「导入导出标签页 JSON」**已满足**。

### E.2 缺口 → 动作

| 缺口 | 动作 | 优先级 |
|------|------|--------|
| 无「按单标签页」维度 | `GET /api/export` 加 `?pageSlug=`（或前端过滤 bundle）；import 支持 `include:["tree"]` 单页合并 | P1 |
| `scope=tree` 未接 UI（`DataSection:38` 写死 full） | 加「仅标签页 / 全部」开关 | P1 |
| 版本号不一致 | 统一 `APP_VERSION`（`SettingsPanel:43` 0.1.0 vs `export.ts:168` 0.2.0）；填 `meta.sourceSchemaVersion` | P1 |
| 标签中文写死 | 走 §B 字典 | P1（随 B） |
| `version` 硬 literal(1) 无迁移 | 未来 `version:2` 时加 version-dispatch/迁移；本轮仅记录 | P2 |
| `DataSection` 无组件测试 | 补导出/导入/确认框组件测试 | P2 |

**验收**：可只导出当前标签页；UI 有 scope 开关；导出文件版本号自洽；标签随语言切换。

---

## F. 扩展想法（继续扩展）

对齐 `DESIGN.md` §3.2/§3.3 (P1/P2) roadmap，挑与本轮强协同的：

| # | 想法 | 与本轮的协同 | 层级 |
|---|------|-------------|------|
| F.1 | **命令面板 `Ctrl+K`** | **本轮切换器的天然聚合入口**：模糊搜链接 + 切页/切主题/切明暗/切引擎/**切语言**/**换壁纸** 一处收口，省去到处加按钮 | P1 · 强推 |
| F.2 | **壁纸历史/收藏** | Bing 往期浏览 + 本地收藏；壁纸随主题 accent 自适应调色 | P1 |
| F.3 | **favicon 代理 `/api/icon`** | 与 §C 壁纸解析**共用一套 SSRF 护栏工具**（拒内网/超时/size/CT 白名单）；隐私 + CORS | P1 |
| F.4 | **浏览器书签导入** | 解析 Netscape HTML → 分组，**复用 §E 的 import 管线**（`include:["tree"]` merge） | P1 |
| F.5 | **PWA 离线** | SW 缓存 bootstrap，起始页秒开（DESIGN 生命线） | P1 |
| F.6 | **键盘层完善** | `/` 聚焦搜索、`Tab` 切引擎、`1–9` 切页、`Esc`、`T` 切明暗、`L` 切语言——与 §B/§D 一致 | P1 |
| F.7 | **搜索建议代理 `/api/suggest`** | 与 F.3 同代理骨架 | P2 |
| F.8 | **扑克牌「牌堆」隐喻延展** | 溢出的次要标签折叠成「牌堆」，点击展开发牌；呼应 §A 视觉 | P2 |
| F.9 | **主题分享** | token JSON + CSS 导出/导入（DESIGN §9.2），**与 §E 导入导出同源** | P2 |

> **建议起点**：F.1 命令面板 优先——它把 §B 语言、§C 壁纸、§D 主题三个切换动作统一收口，是 v3 交互的「中枢」，也避免顶栏堆按钮。

---

## G. Key Decisions（接 v2 KD-1..24，本轮 KD-30 起）

| ID | 决策 | 理由 |
|----|------|------|
| **KD-30** | 扑克牌流动特效 = **纯 CSS + 指针写 CSS 变量**，零 JS 动画帧 | 复用已写好的 `@property` 插值；性能与 reduced-motion 天然可控 |
| **KD-31** | 角标字母为主要「牌」识别符；花色 pip 仅可选 CSS 单色装饰 | 遵守「零 emoji + Lucide only」硬约束 |
| **KD-32** | i18n 用**轻量字典 hook**，不引 i18next | 承接 v2 KD-2；包体与复杂度可控 |
| **KD-33** | locale 持久化**复用已有 `settings.locale`**，零后端/零 schema 改动 | 服务端已全通 |
| **KD-34** | Bing/自定义壁纸走「**服务端只解析 URL、浏览器直连图**」 | SSRF 面最小；隐私与现有 image-url 一致 |
| **KD-35** | 首次引入 **CSP `img-src`**，先起步再收紧 | 放行远程壁纸的同时不打断用户 `custom_css` 的 `url()` |
| **KD-36** | 主题/预设枚举改 `registry.list()` 单源 | 去掉 `SettingsPanel` 硬编码重复 |
| **KD-37** | 导入导出新增 `pageSlug` 维度，兼容现有全量 | 满足「按标签页」而不破坏 bundle 契约 |
| **KD-38** | 命令面板作为语言/主题/壁纸切换的聚合中枢 | 避免顶栏按钮膨胀；键盘优先 |

---

## H. Rollout / PR 切分

```mermaid
flowchart LR
  PRA[PR-A 标签页接线]
  PRB1[PR-B1 i18n 基建]
  PRB2[PR-B2 i18n 接线+切换UI]
  PRC1[PR-C1 壁纸 schema+服务端 resolve+CSP]
  PRC2[PR-C2 壁纸前端 resolve+UI]
  PRD[PR-D 主题快切+快捷键+清理]
  PRE[PR-E 导入导出打磨]
  PRF[PR-F 扩展分期]
  PRB1 --> PRB2
  PRC1 --> PRC2
  PRB2 --> PRF
  PRD --> PRF
```

| PR | 内容 | 依赖 | 规模 |
|----|------|------|------|
| **PR-A** | 标签页接线（§A.2）+ 可选增强（§A.3/4）+ 测试 | 无（**先做，立竿见影**） | S |
| **PR-B1** | i18n 基建：字典表 + `useT()` + locale store + `useLocaleFromBootstrap` + en 骨架 | 无 | M |
| **PR-B2** | 全量接线 24 文件 + 补 ~60 键 + 切换 UI + 测试改稳定选择器 | PR-B1 | L |
| **PR-C1** | wallpaper schema 扩展 + 服务端 resolve 路由 + SSRF 护栏 + CSP | 无 | M |
| **PR-C2** | 前端 resolve + 缓存 + WallpaperSection UI + 默认 Bing seed | PR-C1 | M |
| **PR-D** | 顶栏明暗 toggle + 快捷键 + registry 单源 + 死代码清理 | 无（命令面板部分依赖 PR-F） | S/M |
| **PR-E** | pageSlug 导出 + scope UI 开关 + 版本号统一 | 标签随 PR-B2 | S/M |
| **PR-F** | 命令面板（聚合 B/C/D 切换）→ 再挂 favicon 代理/书签导入/PWA | PR-B2 · PR-D | 分期 |

**合并顺序**：`PR-A → (PR-B1 ∥ PR-C1 ∥ PR-D) → (PR-B2 ∥ PR-C2 ∥ PR-E) → PR-F`

### 门禁

- vitest 全绿；Lucide only、**零 emoji**；`db.batch` only；无 web→db 依赖；主题契约类名/`--hp-*` 稳定。
- 新增服务端 fetch **仅**出现在 `wallpaper.ts`（及未来 icon/suggest 代理），且过 SSRF 护栏。

---

## 附录 A · 标签页接线目标代码

`apps/web/src/features/tabs/PageTabs.tsx` 的 `renderTabCluster`：

```tsx
<button
  type="button"
  role="tab"
  id={`hp-tab-${page.slug}`}
  className="hp-tab"
  aria-selected={selected}
  data-active={selected ? "true" : undefined}
  tabIndex={selected ? 0 : -1}
  ref={(node) => {
    if (node) tabRefs.current.set(page.slug, node);
    else tabRefs.current.delete(page.slug);
  }}
  onClick={() => onSelect(page.slug)}
  onPointerMove={handleTabPointerMove}      // ← 接上：高光跟手流动
>
  <span className="hp-tab-index" aria-hidden="true">
    {tabRankChar(page.name)}                 {/* ← 接上：扑克牌角标 */}
  </span>
  <span className="hp-tab-label">{page.name}</span>
</button>
```

> `handleTabPointerMove`(:154) 与 `tabRankChar`(:58) 已在文件内定义/导出，**无需新增函数**。可选：加 `onPointerLeave` 复位 `--hp-tab-mx/my` 到 50%（非必需，因 `::before` 在非 hover 时透明）。

---

## 附录 B · i18n 新增 key 分组（示例）

```ts
// 新增（en.ts 与 zh-CN.ts 同步）
"settings.language": "语言" / "Language",
"wallpaper.title": "背景壁纸" / "Wallpaper",
"wallpaper.mode.bingDaily": "Bing 每日" / "Bing daily",
"wallpaper.mode.apiUrl": "自定义 API" / "Custom API",
"wallpaper.apiUrlLabel": "壁纸 API 地址" / "Wallpaper API URL",
"wallpaper.refreshHours": "刷新频率(小时)" / "Refresh (hours)",
"data.title": "数据管理" / "Data",
"data.exportJson": "导出 JSON" / "Export JSON",
"data.importJson": "导入 JSON" / "Import JSON",
"data.scopeTree": "仅标签页" / "Tabs only",
"data.scopeFull": "全部" / "Everything",
"greeting.morning": "早上好" / "Good morning",
// … Setup / Login / SetupRoute 等约 60 键
```

---

## 附录 C · 壁纸 v2 配置与 resolve 示例

```json
// 默认（新装 seed）
{ "mode": "bing-daily" }

// Bing 往期
{ "mode": "bing-daily", "bingIndex": 2, "dim": 0.4, "ambient": true }

// 自定义 API
{ "mode": "api-url", "apiUrl": "https://example.com/wallpaper/today", "refreshEveryHours": 12 }
```

```jsonc
// GET /api/wallpaper/resolve?source=bing&idx=0  →
{ "imageUrl": "https://www.bing.com/th?id=OHR.xxx_UHD.jpg" }
```

**必须拒绝（SSRF/协议）**：`http://`、`javascript:`、`data:`、`//cdn…`、解析后指向内网/保留 IP 的自定义 API。

---

## References

- `DESIGN.md` v1.1 §3.2/§5/§9/§11 · `docs/design/2026-07-27-beacon-experience-v2.md` v2.2（KD-1..24）
- 标签页：`apps/web/src/styles/tabs.css` · `features/tabs/PageTabs.tsx`
- i18n：`apps/web/src/copy/*` · `hooks/useUiStore.ts` · `hooks/useThemeFromBootstrap.ts`（范式）· `packages/shared/.../settings.schema.ts`（`locale` 已通）
- 壁纸：`packages/shared/.../wallpaper.schema.ts` · `apps/web/src/wallpaper/apply.ts` · `hooks/useWallpaperFromBootstrap.ts` · `App.tsx`（backdrop）
- 主题：`apps/web/src/theme/{engine,contract,tokens,presets/registry}.ts` · `features/settings/SettingsPanel.tsx`
- 导入导出：`apps/server/src/routes/{export,import}.ts` · `packages/shared/.../export.schema.ts` · `features/settings/DataSection.tsx`
