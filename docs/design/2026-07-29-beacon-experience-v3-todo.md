# Beacon v3 · TODO List

> 配套 `docs/design/2026-07-29-beacon-experience-v3.md`。
> 优先级：**P0** 立即价值 · **P1** 本轮目标 · **P2** 打磨/后续。规模：S/M/L。
> 勾选规则：一项完成且**测试绿**才打勾。

---

## A · 扑克牌液态玻璃标签页

**A.2 核心接线（P0 · S）— 让流动特效真正生效，先做**
- [x] `PageTabs.tsx` 给 `.hp-tab` 按钮挂 `onPointerMove={handleTabPointerMove}`（高光跟手流动）
- [x] `renderTabCluster` 渲染 `<span className="hp-tab-index" aria-hidden>{tabRankChar(page.name)}</span>` + `<span className="hp-tab-label">{page.name}</span>`
- [x] 更新 `page-tabs.test.tsx`：新增角标/label 节点断言，确认 `Home/Work/hp-tab/underline` 断言无回归
- [ ] 验收：悬停高光可见地朝光标流动带拖尾；每张牌有角标字母 *(需浏览器 QA)*

**A.3 / A.4 质感增强（P1 · M）**
- [ ] 双角标（左上正向 + 右下 180°），纯 CSS 伪元素，`aria-hidden`
- [ ] 花色 pip：**CSS 单色几何或 Lucide**（禁 emoji），随 accent 上色 — *可选，不做则强化角标*
- [ ] active tab「打出的牌」：加轻微 `rotate` / 更高抬升，reduced-motion 取消
- [ ] 发牌 stagger 入场（封顶 12，复用 motion.css 时长阶）
- [ ] `@media (pointer: coarse)` 触摸设备关指针追踪，退化静态高光
- [ ] 验收：reduced-motion 全降级；触摸端不卡

---

## B · EN/CN 完整 i18n（零后端改动）

**B1 基建（P1 · M）**
- [x] `copy/en.ts`：先建骨架（同 key 集，`Record<CopyKey,string>` 编译期强制对齐）
- [x] `copy/index.ts`：`dictionaries = {"zh-CN", "en"}`；`translate` 纯查表 + `t(key, params?, locale?)`（读 store locale）；新增 `useT()` hook（订阅 locale）
- [x] `useUiStore` 加 `locale` + `setLocale`
- [x] `hooks/useLocaleFromBootstrap.ts`（仿 `useThemeFromBootstrap`，读 `settings.locale`，缺省 zh-CN），在 `App.tsx` 挂载
- [ ] （可选）localStorage 镜像，防首屏语言闪烁

**B2 全量接线 + 字典补齐（P1 · L）**
- [x] 补 ~70 新键（壁纸/数据/Setup/登录/问候/主题切换/命令面板），zh + en 同步 → 总 ~160
- [x] 修 `GroupSection.tsx`：死 import + 硬编码英文（`Expand group`/`Drop links here`/`Drag …`）→ 用 `group.*`/`drag.*`（B2-1）
- [x] 修 `EditChrome.tsx`：模块级 `t()`(:65-69/`DragChunkFallback`) 移进渲染；处理 :247 `t` 遮蔽（B2-1）
- [x] 接线其余文件（PageForm/LinkForm/GroupForm/MoveButtons/ConfirmDialog/EmptyState/PageTabs/LinkCard/SearchField/EngineSwitcher/SettingsEntry/form-utils/setup-defaults/login-errors/format-time+Clock/SetupWizard/SetupRoute/LoginForm/LoginEntry/PageRoute/DataSection/WallpaperSection/ThemeToggle；B2-3~5）
- [x] `SettingsPanel` 加「语言/Language」切换行 → `setLocale` + `putSetting({locale})`（并接线面板自身标签，B2-2）
- [x] 测试：新增 copy.test（key 对齐/translate/useT 接线）；组件级「切 en」断言受 SSR 初始快照限制 → 归入浏览器验收
- [ ] 验收：切 English 全站英文、切回全中文、刷新保持 *(需浏览器 QA；代码层字典/接线已全量，仅存刻意例外：端名、导出常量、内部错误)*
- [ ] （P2）服务端错误串 i18n（`settings.ts`/`auth.ts`）

---

## C · 壁纸 v2：Bing 每日 + 自定义 API

**C1 Schema + 服务端（P1 · M）**
- [x] `wallpaper.schema.ts`：`mode` 加 `bing-daily`/`api-url`；放开 `.strict()` 加 `apiUrl`/`refreshEveryHours`/`bingIndex`；`superRefine` 规则；`normalizeWallpaper` 处理 `{mode:"bing-daily"}` 默认
- [x] `apps/server/src/routes/wallpaper.ts`：`GET /api/wallpaper/resolve?source=bing|api`；Bing 拼 UHD URL（客户端 TTL 缓存承担节流）
- [x] SSRF 护栏：仅 https、拒内网/保留 IP（`lib/ssrf-guard.ts`，含 IPv6/映射地址/元数据主机）、3s 超时、`redirect:error`、size 限、Content-Type 白名单
- [x] `app.ts` 注册 `app.route("/api/wallpaper", …)`
- [x] CSP：共享 `app.ts` 中间件加 `Content-Security-Policy: img-src 'self' https: data:`（两运行时同享；Node 静态 SPA 同被覆盖）
- [x] `auth.ts` setup 壁纸默认从 `null` → `{mode:"bing-daily"}`（默认 Bing；auth.test 断言锁定）

**C2 前端 resolve + UI（P1 · M）**
- [x] `apps/web/src/wallpaper/resolve.ts`：async 把 bing/api 模式解析为 `imageUrl`
- [x] `useWallpaperFromBootstrap`：bing/api 先 ambient 后 resolve 再合成 `{mode:image-url}` 喂 `applyWallpaper`（`apply.ts` 保持纯同步）
- [x] 客户端缓存（localStorage + TTL=refreshEveryHours 默认 24h）；resolve 失败回退 ambient
- [x] `WallpaperSection.tsx`：加两个 mode chip + apiUrl 输入 + 刷新频率 + Bing 往期 + 隐私提示
- [ ] 验收：新装默认 Bing 当日图；自定义 API 生效；断网回退渐变 *(需浏览器 QA;服务端拒内网 URL 与 CSP 头已有测试锁定)*

---

## D · 主题切换打磨

- [x] （P1 · S）顶栏/工具区一键**明暗 toggle**（不开设置面板），乐观即时 + 持久化
- [x] （P1 · S）快捷键 `T` 切明暗（对齐键盘优先）
- [ ] （P2）`SettingsPanel` 硬编码 `PRESETS`(:45) → `registry.list()` 单源
- [ ] （P2）Setup 向导暴露 preset 选择（后端 `auth.ts:118` 已支持）
- [ ] （P2）删死代码 `signal.placeholder.ts` / `ledger.placeholder.ts`
- [ ] （P2）`theme_tokens` 被 preset 覆盖：提升 `#hp-tokens` 特异性或文档指向 `custom_css`
- [ ] （P2）guest client-only 主题覆盖（localStorage + 直接 `applyThemeState`）
- [ ] （P2 · 独立 PR）`custom_css`/`theme_tokens` 的 CodeMirror 编辑器
- [ ] 验收：顶栏一键切明暗即时+持久；`T` 同效；Signal/Ledger 真实变样 *(单元+SSR 已过;明暗即时/持久/T 待浏览器 QA;Signal/Ledger 属 P2 预设)*

---

## E · 导入导出打磨

- [x] （P1 · S/M）`GET /api/export` 加 `?pageSlug=`（单页子树过滤，404 on unknown）；import 单页 bundle 走既有 merge 管线
- [x] （P1 · S）`DataSection` 加「仅当前标签页 / 全部」scope 开关（解开写死的 `scope=full`；单页导出文件名带 slug）
- [x] （P1 · S）统一 `APP_VERSION`（单源 `@beacon/shared`，SettingsPanel 再导出）；填 `meta.sourceSchemaVersion`（读 settings KV）
- [x] （P1）标签走 §B 字典（随 B2-5 DataSection 全量接线）
- [ ] （P2）`DataSection` 组件测试（导出/导入/确认框）
- [ ] （P2）记录 `version` 迁移策略（未来 `version:2` 加 version-dispatch）
- [ ] 验收：可只导出当前标签页；UI 有 scope 开关；版本号自洽 *(需浏览器 QA；服务端过滤有实现，组件测试列 P2)*

---

## F · 扩展想法（分期）

- [x] （P1 · 强推）**命令面板 `Ctrl+K`**：聚合 切页/切主题/切明暗/切引擎/切语言/换壁纸(必应每日|无) + 模糊搜链接（`lib/fuzzy` + `features/palette`，lazy chunk；写设置的命令 admin-gated）
- [ ] （P1）壁纸历史/收藏（Bing 往期 + 本地收藏；随 accent 调色）
- [x] （P1）favicon 代理 `/api/icon`（固定上游 S2、bytes ≤256KB、image/* 白名单、Cache-Control 86400；客户端 sources 代理优先，直连仅作降级；ASSETS.md 隐私注记已更新）
- [ ] （P1）浏览器书签导入（Netscape HTML → 分组，复用 §E import 管线）*(批量模式刻意延后：需浏览器验证)*
- [ ] （P1）PWA 离线（SW 缓存 bootstrap，秒开）*(批量模式刻意延后：需浏览器验证)*
- [x] （P1）键盘层完善（`/` 聚焦、`Tab` 切引擎、`1–9` 切页、`Esc`、`T` 明暗、`L` 语言、`Ctrl/Cmd+K` 面板）
- [ ] （P2）搜索建议代理 `/api/suggest`（同代理骨架）
- [ ] （P2）扑克牌「牌堆」：溢出标签折叠成牌堆，点击发牌展开
- [ ] （P2）主题分享（token JSON + CSS 导出/导入，与 §E 同源）

---

## 建议执行顺序

1. **PR-A** 标签页接线（P0，最快见效，独立）
2. **PR-B1 ∥ PR-C1 ∥ PR-D** 三条基建并行（i18n 基建 / 壁纸 schema+服务端 / 主题快切）
3. **PR-B2 ∥ PR-C2 ∥ PR-E** 接线与打磨并行
4. **PR-F** 命令面板收口，再挂代理/书签/PWA

**全程门禁**：vitest 绿 · Lucide only · 零 emoji · `db.batch` only · 无 web→db 依赖 · `--hp-*`/`.hp-*` 契约稳定 · 服务端 fetch 仅在带 SSRF 护栏的代理路由。
