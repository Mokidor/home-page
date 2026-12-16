# Beacon · 个人导航站 设计方案

> 代号 **Beacon(灯塔)**,可随时改名。一句话定位:**一个可完全自定义外观、支持多搜索引擎与多页面分组、单代码库同时部署到 Cloudflare Workers 与 Docker 的自托管导航起始页。**
>
> 版本:v1.1 · 2026-07-27 · 状态:待评审
> 本方案的竞品数据、Cloudflare 限额、技术栈版本、字体许可均经联网核实(来源见附录)。

---

## 1. 概览

### 1.1 目标

- **日用工具**:作为浏览器起始页/新标签页,每天高频打开 —— 搜索、跳转必须零阻力、秒开。
- **彻底可定制**:自定义 CSS 是一等公民,不是「加个色板」;暴露稳定的主题契约(CSS 变量 + 语义类名),主题可导出分享。
- **一份代码,两种部署**:同一代码库 `wrangler deploy` 上 Cloudflare(免费 Workers + D1,零服务器零成本),或 `docker run` 跑在 NAS/VPS(数据 SQLite 落盘)。
- **有真后端**:数据存服务端而非 localStorage,换设备不丢;服务端会话认证 + 可选访客只读模式。

### 1.2 非目标

- 不做多租户 SaaS(单管理员);不做浏览器书签双向同步(只做单向导入);不内置第三方跟踪统计;**不做服务监控 widget 军备竞赛**(竞品的资源膨胀正来源于此,边缘运行时也跑不动)。
- **完全开源,无闭源 PRO 版**(Sun-Panel 部分闭源引发的社区不满,是可直接利用的定位空间)。

### 1.3 目标用户

自托管爱好者、开发者、需要公共导航页的团队/家庭。中文用户为主,界面 zh/en 双语。

---

## 2. 竞品扫描与差异化(联网调研结论)

### 2.1 竞品矩阵 · 按本项目七大支柱评估

| 项目 | 技术栈 | 自定义CSS | 多引擎搜索 | 多页面 | 后端认证 | CF部署 | Docker | 致命伤 |
|------|--------|:---:|:---:|:---:|:---:|:---:|:---:|--------|
| [Flare](https://github.com/soulteary/docker-flare) | Go + YAML | ✗(TODO) | ✗ | ✗ | 弱 | ✗ | ✓(<10MB) | 主题定制缺失,开发放缓 |
| [van-nav](https://github.com/Mereithhh/van-nav) | Go + React + SQLite | ✗ | 弱 | ✗ | ✓ 单管理 | ✗ | ✓ | 无主题系统、单页 |
| [WebStack](https://github.com/WebStackPage/WebStackPage.github.io) | 静态 HTML | ✗ | ✗ | ✗ | ✗ | 仅静态 | fork 混乱 | 是模板不是产品,改链接=改源码 |
| [Sun-Panel](https://github.com/hslr-s/sun-panel) | Go + Vue3 + SQLite | ✓(+JS) | ✗ | 弱(PRO) | ✓ 多用户 | ✗ | ✓ | 新功能部分闭源,社区信任受损 |
| [gethomepage](https://github.com/gethomepage/homepage) | Next.js + YAML | ✓ | ✓ | 弱(YAML tabs) | 新增可选 | ✗ | ✓ | **YAML-only 无 UI 编辑器是头号抱怨** |
| [Heimdall](https://github.com/linuxserver/Heimdall) | PHP Laravel | ✗ | ✓(providers.yaml) | tag 冒充 | 基础 | ✗ | ✓ | 2019 年起停滞,jQuery 时代 UI |
| [Homarr](https://github.com/homarr-labs/homarr) | Next + tRPC + Redis | 弱 | 次要 | ✓ boards | ✓✓ OIDC/LDAP | ✗ | ✓ | **闲置 ~600MB RAM**,v1 破坏性迁移 |
| [Dashy](https://github.com/Lissy93/dashy) | Vue2 + Node | ✓✓ 标杆 | ✓✓ bangs | 弱(多配置文件) | **仅前端,自认不安全** | ✗ | ✓ | 构建要 2GB RAM,内存泄漏史 |
| CF 玩具脚本(CF-Worker-Dir 等) | Vanilla JS + KV | ✗ | 弱 | ✗ | 弱/无 | ✓ | ✗ | 业余脚本,无后台无主题 |

### 2.2 市场空位(调研确认)

1. **「Cloudflare 可部署 + 真后端」是空位**:八个主流项目全部无法跑在 Workers(Go 二进制 / PHP / Node+Redis);CF 原生的只有无后台的业余脚本。而中文社区(V2EX/CSDN 教程众多)对「白嫖 CF 部署导航站」需求旺盛。**同一代码库 Workers + Docker 双部署 = 独占生态位。**
2. **轻量包体里的服务端认证**:Dashy 认证是纯前端(文档自认不安全),gethomepage 历史上甩给反向代理,做对认证的只有 Homarr 但要 600MB 内存 + Redis。
3. **可视化编辑 + 轻运行时不可兼得的假两难**:市场领导者 gethomepage 的头号抱怨是 YAML-only;反 YAML 的 Homarr 又最重。**Web 编辑器 + 边缘数据库可以同时要。**
4. **真正的多页面数据模型**:只有 Homarr 做对了(boards),其余是 tag 冒充/YAML tabs/多配置文件。
5. **搜索引擎切换作为核心**:西方仪表盘当它是边角 widget,中文导航站当它是中心但没有主题/认证。两个传统从未合流。
6. **有护栏的主题化**:要么没有(Flare/van-nav),要么裸放 CSS 无护栏(Dashy/Sun-Panel)。**预设主题 + 契约化 CSS + 逃生门 + 可分享格式**无人做全。

### 2.3 从竞品吸取的具体设计决策

- 抄 Heimdall 的 `searchproviders` 思路 + Dashy 的自定义 bangs → 我们的引擎模型(§3.1)。
- 抄 Homarr 的拖拽可视化编辑、拒绝其重量 → dnd-kit + 边缘数据库。
- 抄 van-nav 的 favicon 自动抓取与键盘优先、Flare 的离线图标 → 图标代理 + Lucide 本地打包。
- 学 gethomepage 的教训 → 数据存后端但**提供 JSON 导出/导入**满足权力用户。
- 学 Homarr v1 破坏性重写的教训 → 数据 schema 从第一天起带版本号,迁移只做增量。

---

## 3. 功能规格

### 3.1 P0 · MVP

| 模块 | 功能 |
|------|------|
| **搜索** | 多引擎:内置 Google / Bing / 百度 / DuckDuckGo;自定义引擎(`https://…?q={q}` 模板 + 名称 + 图标 + bang 符);胶囊式切换器 + `Tab` 键循环;`!g 关键词` bang 直达任意引擎;记住上次引擎;`Enter` 当前页 / `Ctrl+Enter` 新标签 |
| **页面(Tab)** | 多个顶级标签页(常用/工作/学习/娱乐…),各自独立分组;增删改、拖拽排序;路由 `/p/:slug`;每页可设「私有」(访客不可见) |
| **分组** | 页面内多分组:名称 + Lucide 图标 + 排序;可折叠且状态持久化;拖拽排序 |
| **链接卡片** | 标题、URL、描述、图标(favicon 自动抓取 / Lucide 选择器 / 自定义上传)、强调色、1x/2x 宽;拖拽排序、跨分组移动;右键/长按快捷编辑 |
| **自定义 CSS** | CodeMirror 6 编辑器(高亮 + lint + `--hp-*`/`.hp-*` 自动补全);**实时预览**;保存落库;版本回滚(近 10 版);逃生门 `/?safecss` |
| **主题 token** | 可视化编辑核心变量;内置 3 套预设主题(即 §5 三个视觉方向);主题导出/导入(token JSON + CSS) |
| **认证** | 首次启动 Setup 向导设管理员密码;服务端会话(HttpOnly Cookie);**访客只读模式**开关 |
| **数据** | 一键导出/导入全量 JSON 备份(兼作 CF ↔ Docker 两个部署间的迁移通道) |
| **部署** | Cloudflare Workers(Static Assets + D1)与 Docker(Node + SQLite)双目标,文档与 CI 齐备 |

### 3.2 P1 · 第二梯队

- **命令面板** `Ctrl+K`:模糊搜索全部链接(含拼音首字母)、回车跳转;`>` 前缀执行动作(新增链接、切主题、切页面)。
- **浏览器书签导入**:解析 Netscape Bookmark HTML,文件夹映射为分组。
- **壁纸系统**:程序化渐变 mesh(默认,零请求)/ 纯色 / 自定义上传 / Bing 每日。
- **图标缓存代理** `/api/icon`:服务端抓 favicon 并缓存(隐私 + CORS)。
- **搜索建议代理** `/api/suggest`:服务端转发引擎 suggest 接口。
- **PWA**:可安装、离线打开(读缓存数据)。
- **i18n**:zh-CN / en。

### 3.3 P2 · Roadmap

**浏览器扩展**(接管新标签页 + 一键收藏当前页 —— van-nav 证明这比第 101 个 widget 价值高得多)· 死链定期检测 · 本地点击热度排序(不出站)· WebDAV/S3 定时备份 · 小组件槽(时钟样式/倒数日)· 多用户。

---

## 4. 信息架构与核心交互

### 4.1 数据层级

```
Page(标签页) 1 ─── n Group(分组) 1 ─── n Link(链接)
Engine(搜索引擎)与 Settings(主题/CSS/偏好)为全局。
```

两层结构(页 > 组 > 链接)刻意不做无限嵌套:导航站的检索效率来自扁平,深层需求交给命令面板的全局模糊搜索。多页面是**原生数据模型**(学 Homarr boards),不是配置文件戏法。

### 4.2 单屏构图(打破「顶栏+侧栏+卡片墙」)

```
┌─────────────────────────────────────────────┐
│  时钟 / 问候(超大字,构图主体之一)      ⚙  │  ← 设置/编辑入口低调右上
│  ── 常用 ── 工作 ── 学习 ── 娱乐 ──          │  ← 页面 Tab:细线下划线滑动
│                                             │
│        ┌───────────────────────────┐        │
│   [引擎胶囊] 搜索……            ↵   │        │  ← 巨型搜索场:聚焦时背景景深
│        └───────────────────────────┘        │     模糊,引擎胶囊展开为列表
│                                             │
│  DEV TOOLS ────────────────                 │  ← 组标题:超小号大写 + 细线延伸
│  ▢ ▢ ▢ ▢ ▢ ▢                                │
│  DESIGN ──────────                          │
│  ▢ ▢ ▢ ▢                                    │  ← 不对称网格:卡片 1x / 2x 宽
└─────────────────────────────────────────────┘
```

- **搜索即主角**:垂直黄金分割位;聚焦时其余内容降饱和 + 轻微缩放后退(景深感)。
- **编辑模式**:右上开关进入;卡片浮现描边与拖拽手柄(拒绝 iOS 式抖动);拖拽惯性落位。
- **键盘优先**:`/` 聚焦搜索 · `Tab` 切引擎 · `1–9` 切页面 · `Ctrl+K` 面板 · `Esc` 退出。
- **空状态**:程序化几何构图(细线网格 + 渐变球)+ 引导文案,零 emoji。
- **移动端**:Tab 横向滚动、搜索场吸顶、网格 2 列、编辑改长按;dnd-kit 触摸传感器 + 上移/下移按钮兜底。

---

## 5. 视觉设计(定稿)

三个方向做成**三套内置预设主题**;默认 **Aperture**。字体许可均已逐一核实(附录 B)。

### 5.1 默认主题 · Aperture「暗色玻璃天文台」

- **情绪板**:`dark-cinematic` · `glass-luminous` · `kinetic-calm`
- **版式策略**:美感放在背景层(缓慢漂移的径向渐变 + 玻璃卡片),可用性放在前景层(朴素可扫读的网格)——「表演层」与「工具层」分离。
- **动效强度:中**。时长阶 150/300/600ms,easing `cubic-bezier(0.16,1,0.3,1)`;卡片 hover 上浮 2px;搜索聚焦 accent 光环展开;Tab 切换卡片 20ms 步进 stagger 入场(封顶 12 张);唯一持续动效是背景渐变 60s 漂移(opacity ≤0.15),`prefers-reduced-motion` 下全灭。目标获取过程中无任何东西在动。

```css
:root {                              /* Aperture · dark(默认) */
  --hp-bg: #07080a;
  --hp-surface: rgba(255,255,255,0.045);   /* 玻璃卡片,backdrop-blur 16px,仅卡片层 */
  --hp-surface-hi: rgba(255,255,255,0.08); /* 1px 内顶高光 */
  --hp-elevated: #16181d;
  --hp-text: #f2f4f8;
  --hp-muted: #8a919e;
  --hp-accent: #3ee0c0;              /* 薄荷青:焦点环/活动Tab辉光/搜索光标,不做大面积填充 */
  --hp-radius: 14px;
  --hp-blur: 16px;
  --hp-ease: cubic-bezier(0.16, 1, 0.3, 1);
}
/* light 变体:bg #f4f6f8 / surface #fff+1px #e4e8ee 边框(替代 blur)/ accent 加深至 #0b9e86 保 AA */
```

- **字体**:显示 **Space Grotesk**(OFL 1.1)· 正文 **Inter**(OFL 1.1)· 中文走系统栈(见 5.4)。
- 护栏:blur 只用于卡片层不嵌套;玻璃上正文对比 ≥7:1;muted ≥4.6:1。

### 5.2 预设主题 · Signal「新几何控制台」(次选推荐)

`neo-geo` · `kinetic` · `tactile-utility`。平面零模糊(渲染最便宜):bg `#0e0f13`、surface `#171922` + 1.5px `#262a38` 边框、accent 信号青柠 `#d7ff3e`(其上永远压 `#0e0f13` 文字,对比 15:1);浅色模式 accent 换群青 `#3240e8`(青柠在白底过不了 AA,降级为 hover 装饰)。动效最脆:按压 scale(0.98) 120ms,Tab 滑动药丸带一次克制回弹 `cubic-bezier(0.34,1.4,0.64,1)` 350ms。字体:**Clash Display + Satoshi**(Fontshare,ITF FFL 免费商用、允许自托管 woff2;不在 Google/Bunny CDN,需自托管)。

### 5.3 预设主题 · Ledger「墨与纸编辑部」

`editorial` · `swiss-grid` · `paper-ink`。暖墨色 bg `#141311`、纸白文字 `#ede8df`、朱砂 accent `#e4572e`(中文用户读作印泥红);细线分隔替代阴影,`01/02/03` 章节数字,最静的方向(仅 120/240ms 下划线绘制,无环境动效)。字体:**Fraunces + Archivo**(均 OFL 1.1)。衬线拉丁与无衬线系统中文并置是刻意反差;标题层可选加 `Noto Serif SC`。

### 5.4 CJK 策略(重要,已核实)

**全部中文走系统字体栈,不发 CJK webfont。** 依据:泛 CJK 字体单字重 15–40MB;即便 Google Fonts unicode-range 切片,每次加载仍需 5–15 个子集(250KB–1MB)+ 约 161KB 的 @font-face CSS;有案例靠去掉 CJK webfont 把 FCP 从 17.2s 降到 ~2s。新标签页每天打开几十次,任何 CJK 下载/FOUT 都会被每次感知。

```css
font-family: "Inter", -apple-system, "PingFang SC", "HarmonyOS Sans SC",
             "MiSans", "Microsoft YaHei UI", "Microsoft YaHei",
             "Noto Sans CJK SC", sans-serif;
/* 拉丁显示字体在前:英文/数字吃品牌脸,中文落回原生渲染;
   所列 CJK 均为几何人文无衬线,与 Space Grotesk/Inter metrics 和谐 */
```

拉丁显示字体自托管单个 variable woff2(30–90KB),`font-display: swap`。可选增强:`@fontsource/noto-sans-sc` 仅 500/700 两字重、`font-display: optional`、只作用于 h1/Tab 标签,永不用于正文。

### 5.5 图标与硬约束确认

- **全站仅 Lucide**(`lucide-react`,ISC 许可),`stroke-width 1.5`,尺寸阶 16/20/24,随构建本地打包(离线可用,学 Flare)。
- **零 emoji**:界面、空状态、toast、占位一律不用;装饰用几何/细线/噪点/渐变。

---

## 6. 技术架构

### 6.1 总览:单代码库、双运行时

```
beacon/
├─ apps/
│  ├─ web/            # Vite + React 19 + TS 前端 SPA
│  └─ server/         # Hono 后端
│     └─ src/
│        ├─ app.ts        # 全部路由与业务(运行时无关,只用 Web 标准 API)
│        ├─ worker.ts     # CF Workers 入口:注入 drizzle(env.DB)
│        └─ node.ts       # Node 入口:@hono/node-server + drizzle(libsql)
├─ packages/
│  ├─ shared/         # zod schema + API 类型(前后端共享)
│  └─ db/             # Drizzle schema + drizzle-kit 生成的 SQL migrations
├─ wrangler.jsonc
├─ Dockerfile / docker-compose.yml
└─ .github/workflows/
```

**根基决策:两个部署目标共用 SQLite 方言。** D1 与本地 SQLite 同方言,Drizzle 一份 schema、`drizzle-kit generate` 产出的同一批 `.sql` 迁移文件同时服务两端(生成的 SQL 不含 BEGIN/COMMIT,天然 D1 安全)。

### 6.2 运行时适配层与两条铁律

```ts
// server/src/app.ts —— createApp(deps) 工厂,业务代码只见注入的依赖
export function createApp(deps: { db: DrizzleDB; iconCache: CacheStore }) { … }
```

- `worker.ts`:`drizzle-orm/d1`,静态资源由 Workers Static Assets 托管;`node.ts`:`drizzle-orm/libsql`(`file:/data/beacon.db`),静态资源 `@hono/node-server/serve-static`。运行时专属 API(`executionCtx.waitUntil`、fs)只允许出现在这两个入口文件。
- **铁律 1 · 禁用 `db.transaction()`**:D1 不支持交互式事务(drizzle 在 D1 上直接抛错,drizzle-orm #2463)。跨端公约数是 **`db.batch([...])`**(D1 上原子 all-or-nothing,libsql/better-sqlite3 同样支持)。所有处理器按「读 → 校验 → 一次 batch 写」组织;CI 在 workerd 环境跑冒烟测试,防止只在生产炸。
- **铁律 2 · 单一迁移执行者**:wrangler 记录在 `d1_migrations` 表,drizzle 程序化 migrate 记录在 `__drizzle_migrations` 表。**CF 端只用 `wrangler d1 migrations apply`(`migrations_dir` 指向 drizzle 输出目录),Docker 端只在启动时跑程序化 `migrate()`** ——每个物理库只碰一种机制,永不混用。

### 6.3 技术选型(版本已于 2026-07 核实)

| 层 | 选型 | 理由 |
|----|------|------|
| 后端框架 | **hono@4**(4.12.x) | 基于 WHATWG Request/Response,同一 app `export default` 上 Workers、`serve({fetch})` 上 Node;零依赖几十 KB,免 `nodejs_compat` |
| Node 适配 | **@hono/node-server@2**(需 Node ≥20) | v2 body 解析快 2.3 倍,API 与 1.x 兼容 |
| ORM | **drizzle-orm@0.45.x + drizzle-kit@0.31.x**(pre-1.0,**锁死精确版本**) | 原生 D1 + libsql 双驱动,一份 schema |
| Node SQLite 驱动 | **@libsql/client@0.17.x** | 有 musl 预编译包(`@libsql/linux-x64-musl`),alpine 免装 python3/make/g++;better-sqlite3 无 musl 预编译,列为备选 |
| 前端 | **react@19.2 + vite@8 + TS** | 两个硬交互需求决定:dnd-kit 仅 React 且键盘可访问性最好;CodeMirror 6 有成熟 React 封装 |
| 拖拽 | **@dnd-kit/core@6 + sortable@10** | 跨容器排序 + 键盘替代;若停更,迁移路径为 @atlaskit/pragmatic-drag-and-drop@2 |
| CSS 编辑器 | **codemirror@6 + @codemirror/lang-css + @uiw/react-codemirror@4** | 按需 chunk,进编辑器才加载 |
| 状态/请求 | TanStack Query(+ 极薄 UI store) | bootstrap 单请求 + 乐观更新 |
| 校验 | **zod**(shared 包) | 前后端同一份 schema |
| 样式 | 原生 CSS + CSS 变量(不用 Tailwind) | 主题契约即产品功能,类名需稳定语义化供用户 CSS 定位 |
| 图标 | **lucide-react** | P0 硬约束 |
| 部署工具 | wrangler@4 | Workers Sites 已废弃,统一 Static Assets |

### 6.4 认证与会话(按 Workers 真实限制设计)

- **密码哈希:PBKDF2-SHA256 · 100,000 次迭代 + HMAC pepper。** Workers 的 WebCrypto 硬性上限 10 万次迭代(workerd #1346,低于 OWASP 60 万建议),bcrypt/argon2 原生模块在 Workers 不可用,纯 JS scrypt 超免费版 10ms CPU 预算。补偿:哈希前先用服务端密钥(`AUTH_PEPPER`,Worker secret / Docker env)做 HMAC —— 单独拖库不可破;再加登录限速。单管理员场景下此组合安全充分;**此设计不适用于未来多用户,届时需升级。**
- **会话**:登录成功生成 32 字节随机 token(`crypto.getRandomValues`),库里只存 **SHA-256(token)** + 过期时间;Cookie `HttpOnly; Secure; SameSite=Lax; Max-Age=30d` 滑动续期;比对用常时函数;登出删行。(即 Lucia v3 教学范式,两端 WebCrypto API 完全一致,Node ≥20 全局可用。)
- 首次启动无密码 → Setup 向导(设密码、选预设主题、可选导入书签)。
- 登录限速:同 IP 连续失败 5 次指数退避(计数落表,两端一致)。

---

## 7. 数据模型

```sql
CREATE TABLE pages (
  id         INTEGER PRIMARY KEY,
  slug       TEXT NOT NULL UNIQUE,
  name       TEXT NOT NULL,
  icon       TEXT,                          -- lucide 图标名
  position   INTEGER NOT NULL DEFAULT 0,
  is_private INTEGER NOT NULL DEFAULT 0,    -- 访客模式下隐藏
  created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
);

CREATE TABLE groups (
  id         INTEGER PRIMARY KEY,
  page_id    INTEGER NOT NULL REFERENCES pages(id) ON DELETE CASCADE,
  name       TEXT NOT NULL,
  icon       TEXT,
  position   INTEGER NOT NULL DEFAULT 0,
  collapsed  INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
);

CREATE TABLE links (
  id          INTEGER PRIMARY KEY,
  group_id    INTEGER NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  title       TEXT NOT NULL,
  url         TEXT NOT NULL,
  description TEXT,
  icon_type   TEXT NOT NULL DEFAULT 'favicon',  -- favicon | lucide | custom
  icon_value  TEXT,                             -- lucide 名 / 上传文件 key
  accent      TEXT,                             -- 可选强调色
  size        TEXT NOT NULL DEFAULT '1x',       -- 1x | 2x(不对称网格)
  position    INTEGER NOT NULL DEFAULT 0,
  created_at  INTEGER NOT NULL, updated_at INTEGER NOT NULL
);

CREATE TABLE engines (
  id           INTEGER PRIMARY KEY,
  name         TEXT NOT NULL,
  url_template TEXT NOT NULL,               -- 含 {q} 占位
  bang         TEXT UNIQUE,                 -- 如 g / bd / dd,支持 "!g 关键词" 直达
  suggest_kind TEXT,                        -- google | bing | baidu | none
  icon         TEXT,
  position     INTEGER NOT NULL DEFAULT 0,
  is_default   INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE settings (          -- 全局 KV:schema_version / theme_tokens /
  key   TEXT PRIMARY KEY,        -- preset / custom_css / wallpaper /
  value TEXT NOT NULL            -- visitor_mode / locale …(JSON)
);

CREATE TABLE css_revisions (     -- 自定义 CSS 版本回滚(保留 10 版)
  id INTEGER PRIMARY KEY, css TEXT NOT NULL, created_at INTEGER NOT NULL
);

CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,   -- SHA-256(token),不存明文
  created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL
);

CREATE TABLE login_attempts (
  ip TEXT PRIMARY KEY, fail_count INTEGER NOT NULL, locked_until INTEGER
);
```

- 排序用稀疏 `position`(步长 1024,拖拽取中值,耗尽重排),避免每次拖拽全表更新。
- `settings.schema_version` 从第一天存在,迁移只做增量(Homarr v1 教训)。
- **D1 限制内建于设计**:单查询 ≤100 绑定参数 → 批量导入按 chunk 切;批量写一律 `db.batch()`。

---

## 8. API 设计

REST + JSON,前缀 `/api`,zod 双端校验,写操作需会话。

```
POST   /api/auth/setup            首次设置密码(仅当未初始化)
POST   /api/auth/login            → Set-Cookie
POST   /api/auth/logout
GET    /api/auth/session          当前会话状态

GET    /api/bootstrap             ★ 首屏单请求:pages+groups+links+engines+settings
                                  公开;访客模式过滤私有页与敏感设置;ETag/304

POST/PATCH/DELETE /api/pages/:id?
POST/PATCH/DELETE /api/groups/:id?
POST/PATCH/DELETE /api/links/:id?
POST/PATCH/DELETE /api/engines/:id?
PATCH  /api/reorder               批量排序 {kind, items:[{id, position, parentId?}]} → db.batch

GET    /api/settings              PUT /api/settings/:key
GET    /api/css                   PUT /api/css(自动存版本) GET /api/css/revisions

GET    /api/icon?domain=&size=    favicon 抓取 + 缓存代理(P1)
GET    /api/suggest?q=&engine=    搜索建议代理(P1)
POST   /api/import                json | bookmarks-html(分 chunk 写,≤100 参数/查询)
GET    /api/export                全量 JSON(兼作 CF↔Docker 迁移通道)
GET    /api/health                健康检查
```

**首屏策略**:加载只打 `GET /api/bootstrap` 一枪(百级链接约几十 KB);SW 缓存上次结果实现「秒开 + 后台刷新」。

---

## 9. 主题系统与自定义 CSS 契约(核心差异化)

### 9.1 三层注入,顺序即优先级

```html
<style id="hp-tokens">   /* ① token:设置面板可视化编辑的变量 */</style>
<style id="hp-preset">   /* ② 预设主题:Aperture / Signal / Ledger */</style>
<style id="hp-user">     /* ③ 用户自定义 CSS —— 最后注入,天然最高优先级 */</style>
```

### 9.2 稳定主题契约

- 所有可见元素挂**语义类名**:`.hp-clock` `.hp-tabs` `.hp-tab` `.hp-search` `.hp-engine` `.hp-group` `.hp-group-title` `.hp-card` `.hp-card-icon` `.hp-card-title` …,并挂 `data-page="{slug}"` `data-group` 供精准定位。
- **类名与 `--hp-*` 变量进入公开文档,承诺稳定**;改名走 major 版本 + 迁移说明。
- 用户改一个变量即换肤;主题 = token JSON + CSS 文本,导出单文件、一键导入、社区可分享。

### 9.3 编辑体验与安全网

- CodeMirror 6:高亮、lint、`--hp-*` 与 `.hp-*` 自动补全。
- **实时预览**:编辑即注入 `#hp-user`,「保存」才落库(并写 `css_revisions`)。
- **逃生门**:`/?safecss` 本次加载跳过 ③;设置面板独立 scope,永不受用户 CSS 影响 —— 写崩了也能进设置回滚。
- 公开(访客)模式文档提示:自定义 CSS 中的 `url()` 会被访客加载,站长需知情。

---

## 10. 部署方案

### 10.1 Cloudflare(官方现行推荐路径,已核实)

**用 Workers + Static Assets,不用 Pages。** Cloudflare 官方明示:「新项目请用 Workers」,Pages 事实维护模式(不再投入新功能,官方提供迁移指南);Workers Sites 已随 Wrangler v4 移除。

```jsonc
// wrangler.jsonc
{
  "name": "beacon",
  "main": "apps/server/src/worker.ts",
  "compatibility_date": "2026-07-01",
  "assets": {
    "directory": "apps/web/dist",
    "binding": "ASSETS",
    "not_found_handling": "single-page-application",
    "run_worker_first": ["/api/*"]        // API 恒走 Worker,其余全走免费静态资源
  },
  "d1_databases": [{
    "binding": "DB",
    "database_name": "beacon",
    "database_id": "<wrangler d1 create 产出的 uuid>",
    "migrations_dir": "packages/db/migrations"   // 直接指向 drizzle-kit 输出
  }]
}
```

```bash
pnpm build
wrangler d1 migrations apply beacon --remote
wrangler deploy
```

**免费额度 vs 实际用量**(官方限额,2026-07 核实):

| 资源 | 免费额度 | 本应用日常用量 |
|------|----------|----------------|
| D1 读 | 500 万行/天 | 数千行(<1%) |
| D1 写 | 10 万行/天 | 数百行(<1%) |
| D1 容量 | 500MB/库 | MB 级 |
| 静态资源请求 | **不计费不限量** | 主要流量都在这 |
| Worker CPU | 10ms/请求 | JSON CRUD 远低于此(I/O 等待不计入) |
| Worker 包体 | 3MB 压缩 | Hono API 几十 KB |

KV 不采用:最终一致(跨节点可见延迟可达 60s)、无原子读改写,不适合书签 CRUD;D1 强一致 + SQL 全面胜出。

### 10.2 Docker(NAS / VPS)

```dockerfile
# 两阶段同为 alpine(musl)——铁律:不得在 glibc 编译原生模块再拷进 alpine
FROM node:22-alpine AS build
WORKDIR /app
COPY . .
RUN corepack enable && pnpm i --frozen-lockfile && pnpm build \
 && pnpm prune --prod          # @libsql/client 有 musl 预编译包,无需 python3/make/g++

FROM node:22-alpine
WORKDIR /app
COPY --from=build /app/apps/server/dist ./server
COPY --from=build /app/apps/web/dist ./web
COPY --from=build /app/packages/db/migrations ./migrations
COPY --from=build /app/node_modules ./node_modules
USER node
VOLUME /data
ENV DATABASE_URL=file:/data/beacon.db PORT=8080
EXPOSE 8080
HEALTHCHECK CMD wget -qO- http://localhost:8080/api/health || exit 1
CMD ["node", "server/node.js"]   # 入口先跑 drizzle 程序化 migrate() 再监听;启动即开 WAL
```

```yaml
# docker-compose.yml
services:
  beacon:
    image: ghcr.io/<user>/beacon:latest
    ports: ["8080:8080"]
    volumes: ["beacon-data:/data"]
    restart: unless-stopped
volumes:
  beacon-data:
```

镜像预期:未压缩 ~180–220MB、拉取 ~60–80MB;多架构 amd64/arm64(树莓派与 ARM NAS)。SQLite 单写者对单管理员应用完全够用。

### 10.3 CI/CD(GitHub Actions)

- `deploy-cf.yml`:push main → build → `wrangler d1 migrations apply --remote` → `wrangler-action` 部署(`CLOUDFLARE_API_TOKEN` secret)。
- `docker.yml`:打 tag → buildx 多架构 → 推 GHCR。
- CI 冒烟:workerd 环境跑 API 测试(抓 `db.transaction()` 这类只在 Workers 炸的代码)。
- README:「Deploy to Cloudflare」按钮 + Docker 一行命令,两条路径都是 5 分钟内上线。

---

## 11. 安全 · 性能 · 可访问性

**安全**
- PBKDF2-100k + HMAC pepper + 登录指数退避(§6.4);会话表存哈希非明文。
- CSRF:`SameSite=Lax` + 写接口校验 `Origin`。
- Icon/suggest 代理 SSRF 防护:仅 http(s)、解析后拒绝内网/保留 IP 段、3s 超时、响应 ≤512KB、Content-Type 白名单。
- 导入限大小;所有入参 zod 校验;API keys(若未来有)永不下发前端(学 gethomepage 代理模型)。

**性能**
- 首屏:bootstrap 单请求 + SW stale-while-revalidate;默认壁纸程序化生成(零网络请求);favicon 懒加载 + 服务端缓存。
- 预算:核心 JS ≤150KB gz(CodeMirror/编辑器按需 chunk);LCP <1.5s(4G);新标签页秒开是产品生命线。
- 字体:拉丁 variable woff2 单文件 30–90KB 自托管 `font-display: swap`;中文系统栈零下载(§5.4)。

**可访问性**
- 全键盘可达 + 可见焦点环;拖拽有键盘替代(dnd-kit 内置);对比度 ≥AA(各主题 token 已按此校准);`prefers-reduced-motion` 全量降级;语义化 HTML;图标按钮带 `aria-label`。

---

## 12. 里程碑

| 阶段 | 内容 | 产出 |
|------|------|------|
| **M0** | 脚手架:monorepo、Hono 双入口、Drizzle + 双端迁移链路、Aperture token、CI 骨架 | 双端跑通 hello + 静态页 |
| **M1** | 核心 CRUD:页面/分组/链接 + 多引擎搜索 + bootstrap + 认证/Setup | 可日用的 MVP |
| **M2** | 主题系统:token 面板、三套预设、CSS 编辑器/预览/回滚/逃生门、图标系统 | 差异化完成 |
| **M3** | 双部署打磨:wrangler + D1 迁移、Dockerfile/compose、导入导出、文档 | 可发布 v1.0 |
| **M4** | P1:命令面板、书签导入、壁纸、PWA、i18n、建议/图标代理 | v1.1 |

---

## 13. 素材与许可(已核实)

| 素材 | 来源 | 许可(已核实) | 用途 |
|------|------|------|------|
| Space Grotesk | github.com/floriankarsten/space-grotesk(Google Fonts 同步) | SIL OFL 1.1 | Aperture 显示字体 |
| Inter | github.com/rsms/inter | SIL OFL 1.1 | Aperture 正文 |
| Clash Display / Satoshi | fontshare.com | ITF FFL(免费商用、允许自托管 woff2;不可转售字体文件) | Signal 主题 |
| Fraunces / Archivo | github.com/undercasetype/Fraunces · Omnibus-Type/Archivo | SIL OFL 1.1 | Ledger 主题 |
| Noto Sans/Serif SC(可选增强) | @fontsource/noto-sans-sc | SIL OFL 1.1 | 仅标题层可选 |
| 噪点/胶片颗粒 | 程序化 SVG `feTurbulence` data-URI | 无需许可,零下载 | 表面纹理 |
| 纸纹(Ledger 可选) | polyhaven.com/textures | CC0(官方许可页核实:任何用途含商用,无需署名) | 叠加层,≤50KB webp |
| UI 图标 | lucide.dev | ISC | 全站唯一图标库 |

Fontshare 字体不在 Google/Bunny CDN,需下载 woff2 自托管并在 `ASSETS.md` 记录来源;所有素材落库时同步登记。

---

## 14. 风险与备选(含调研新发现)

| 风险 | 缓解 |
|------|------|
| **D1 无交互式事务**,`db.transaction()` 只在生产(Workers)抛错 | 全库禁用 transaction、统一 `db.batch()`;workerd CI 冒烟测试兜底 |
| **Workers PBKDF2 上限 10 万次迭代**(低于 OWASP 60 万) | HMAC pepper + 强密码 + 限速;单管理员场景充分;多用户前必须升级方案 |
| 迁移状态脑裂(`d1_migrations` vs `__drizzle_migrations`) | 每个物理库固定单一执行者(§6.2 铁律 2),写入文档 |
| drizzle-orm/kit 均 pre-1.0,小版本有 API 变动 | 锁精确版本,升级走专项 PR |
| better-sqlite3 无 musl 预编译 | 首选 @libsql/client;备选 node:sqlite(Node 22.5+ 内置)或 node:22-slim 基底 |
| dnd-kit 发版放缓 | 迁移路径:@atlaskit/pragmatic-drag-and-drop@2(框架无关,活跃) |
| CF 与 Docker 两套部署数据不互通 | `/api/export` / `/api/import` 即迁移通道,文档写明 |
| 用户 CSS 写崩界面 | `?safecss` 逃生门 + 版本回滚 + 设置面板隔离 scope |
| D1 免费额度未来收紧 | 用量 <1% 余量巨大;数据层 Drizzle 抽象可迁 Turso/libsql 远端 |
| React 体积超预算 | 编辑器按需 chunk;极端情况 Preact compat 备选(dnd-kit 兼容性属非官方,故仅作备选) |

---

## 附录 A · 调研纪要(2026-07-27)

- **竞品**:9 个项目逐一核查(§2.1 矩阵);关键结论 —— CF 可部署 + 真后端为市场空位;YAML-only 是市场领导者的头号抱怨;认证要么缺失要么过重;Sun-Panel 闭源化提供开源定位空间。
- **Cloudflare**:官方确认新项目用 Workers 而非 Pages;D1 免费 500 万读/10 万写每天、500MB/库;静态资源请求免费不限量;Worker 免费 CPU 10ms/包体 3MB;Hono 为官方文档一等公民,免 `nodejs_compat`。
- **技术栈**:Hono 4.12 双运行时零分叉已确认;@hono/node-server v2 需 Node ≥20;D1 无事务 → `db.batch()`;PBKDF2 100k 上限(workerd #1346);@libsql/client 有 musl 预编译;镜像 60–80MB 压缩。
- **视觉**:三方向字体许可逐一打开许可页核实(OFL 1.1 / ITF FFL / CC0);CJK webfont 有 FCP 17.2s→2s 的反面案例,定案系统栈。

主要来源:developers.cloudflare.com(limits/pricing/static-assets/migrations/hono 指南)· blog.cloudflare.com(Pages/Workers 融合公告)· orm.drizzle.team · github.com/drizzle-team/drizzle-orm#2463 · github.com/cloudflare/workerd#1346 · hono.dev · 各竞品 GitHub 仓库与 issue 区 · fontshare.com/licenses/itf-ffl · polyhaven.com/license · 各字体官方仓库 LICENSE。
