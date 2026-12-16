# Requirements Document

## Introduction

本需求文档定义 Beacon 个人导航站(见 `DESIGN.md` v1.1)第一轮开发的范围:确立 pnpm monorepo 代码库结构、建立 Hono 双运行时后端与 Drizzle SQLite 数据层、交付可日用的 Web 前端(单屏构图、多引擎搜索、多页面/分组/链接 CRUD 与拖拽排序、Aperture 主题、编辑模式、设置面板、认证与访客只读模式),并输出里程碑开发计划文档。

技术栈固定为 TypeScript:前端 React 19.2 + Vite 8 + 原生 CSS(CSS 变量,不使用 Tailwind),后端 Hono 4.12.x,数据层 Drizzle ORM 0.45.x + drizzle-kit 0.31.x(SQLite 方言,Cloudflare D1 与 libsql 双驱动)。工作区当前无任何代码,本轮从零建立结构。

本轮**不包含**:CodeMirror 6 自定义 CSS 编辑器与实时预览、CSS 版本回滚界面、`?safecss` 逃生门、Ledger 主题样式、`/api/icon` 与 `/api/suggest` 代理、命令面板、书签导入、PWA、i18n、生产部署打磨与 CI 发布验证。上述项目留待下一轮,本轮仅在数据模型与预设接口层面预留位置。

本轮范围在实施过程中依据 `docs/design/2026-07-27-beacon-experience-v2.md` 扩展了三项,均已落地实现:JSON 导入导出(`apps/server/src/routes/export.ts`、`import.ts`,验收标准见 Requirement 34)、壁纸系统(`packages/shared/src/schemas/wallpaper.schema.ts`、`apps/web/src/wallpaper/apply.ts`,验收标准见 Requirement 35)、Signal 预设实际样式(`apps/web/src/theme/presets/signalCss.ts`,dark 与 light 双变体)。Ledger 仍为占位元数据。

## Glossary

- **Beacon_System**: 本项目交付的完整系统,包含前端应用、后端服务、数据层与共享包。
- **Repo_Structure**: pnpm monorepo 的目录与工作区配置,含 `apps/web`、`apps/server`、`packages/shared`、`packages/db`。
- **Web_App**: `apps/web` 中的 React 19 单页前端应用。
- **API_Server**: `apps/server` 中的 Hono 后端应用,由运行时无关工厂 `createApp(deps)` 构造。
- **Worker_Entry**: `apps/server/src/worker.ts`,Cloudflare Workers 入口,注入 `drizzle-orm/d1` 实例。
- **Node_Entry**: `apps/server/src/node.ts`,Node 入口,使用 `@hono/node-server` 与 `drizzle-orm/libsql` 实例。
- **DB_Layer**: `packages/db` 中的 Drizzle schema、查询辅助函数与 drizzle-kit 生成的 SQL 迁移文件。
- **Migration_Runner**: 执行数据库迁移的机制;Cloudflare 端为 `wrangler d1 migrations apply`,Node 端为程序化 `migrate()`。
- **Shared_Contract**: `packages/shared` 中前后端共享的 zod schema 与 API 类型定义。
- **Auth_Service**: API_Server 中负责 Setup、登录、登出、会话校验与登录限速的模块。
- **Session_Store**: `sessions` 数据表及其读写逻辑,存储 SHA-256(token) 与过期时间。
- **Bootstrap_Endpoint**: `GET /api/bootstrap`,单请求返回首屏所需 pages、groups、links、engines、settings 的接口。
- **Reorder_Service**: `PATCH /api/reorder` 及其稀疏 position 计算逻辑。
- **Visitor_Mode**: 访客只读模式;开启时未认证访问者可读取公开数据,写操作与私有页面对其不可用。
- **Search_Field**: Web_App 的巨型搜索场组件,含引擎胶囊切换器与查询输入。
- **Engine_Switcher**: Search_Field 内的搜索引擎切换控件。
- **Edit_Mode**: Web_App 的编辑模式,提供 pages、groups、links 的增删改与拖拽排序。
- **Drag_Sorter**: 基于 `@dnd-kit/core@6` 与 `@dnd-kit/sortable@10` 的拖拽排序能力,含键盘替代与移动端按钮兜底。
- **Settings_Panel**: Web_App 的设置面板,编辑主题预设、明暗变体、访客模式与搜索引擎。
- **Theme_Engine**: Web_App 的主题三层注入机制,管理 `#hp-tokens`、`#hp-preset`、`#hp-user` 三个样式节点。
- **Theme_Contract**: 公开承诺稳定的 `--hp-*` CSS 变量表与 `.hp-*` 语义类名集合,含 `data-page` 与 `data-group` 属性。
- **Aperture_Theme**: 默认预设主题「暗色玻璃天文台」,含 dark 与 light 两个变体。
- **Font_Assets**: 自托管于 `apps/web/public/fonts` 的拉丁可变字体 woff2 文件(Space Grotesk、Inter)。
- **Assets_Registry**: 仓库根目录 `ASSETS.md`,登记每项外部素材的来源 URL、许可、作者与用途。
- **Plan_Document**: 仓库根目录 `PLAN.md`,记录里程碑拆解与本轮范围边界。
- **Position_Field**: pages、groups、links、engines 表中的稀疏排序整数字段,步长 1024。
- **Batch_Write**: 通过 `db.batch([...])` 提交的原子批量写操作。
- **Guest_Visitor**: 未持有有效会话的请求方。
- **Admin**: 持有有效会话的单一管理员。
- **Export_Endpoint**: `GET /api/export`,输出 `beacon.export` v1 备份包的接口。
- **Import_Service**: `POST /api/import` 及其只读预检与 replace/merge 落库逻辑。
- **Wallpaper_Config**: `settings.wallpaper` 键存储的结构化壁纸配置,`mode` 取 `none`、`solid`、`gradient`、`image-url` 之一。
- **Backdrop_Layer**: `.hp-backdrop` 与 `.hp-backdrop__fill` 构成的固定定位背景层,承载环境光与壁纸 CSS 变量。

## Requirements

### Requirement 1: Monorepo 结构与工程基线

**User Story:** As a 开发者, I want 一套确定的 monorepo 目录结构与工作区配置, so that 前端、后端、数据层与共享契约各归其位,双部署目标共用一份代码。

#### Acceptance Criteria

1. THE Repo_Structure SHALL 提供 `apps/web`、`apps/server`、`packages/shared`、`packages/db` 四个 pnpm 工作区包。
2. THE Repo_Structure SHALL 在仓库根目录提供 `pnpm-workspace.yaml`,并在其中声明 `apps/*` 与 `packages/*` 两个匹配模式。
3. THE Repo_Structure SHALL 为每个工作区包提供 `package.json` 与 `tsconfig.json`,且各包 TypeScript 配置继承根目录共享配置。
4. THE Repo_Structure SHALL 使工作区包之间通过 `workspace:*` 协议相互引用。
5. WHEN 开发者在仓库根目录执行 `pnpm typecheck`, THE Repo_Structure SHALL 对全部四个工作区包运行 TypeScript 类型检查并以退出码 0 表示通过。
6. WHEN 开发者在仓库根目录执行 `pnpm build`, THE Repo_Structure SHALL 依次产出 `packages/shared`、`packages/db`、`apps/server` 的编译输出与 `apps/web/dist` 静态资源。
7. THE Repo_Structure SHALL 为 TypeScript 编译启用 `strict` 模式。
8. THE Repo_Structure SHALL 不因构建产物已存在于先前运行而使 `pnpm build` 命令失败。
9. IF 某一工作区包的构建失败, THEN THE Repo_Structure SHALL 使其余工作区包的构建独立继续执行,并保留已成功产出的产物。

### Requirement 2: 运行时适配层与双入口

**User Story:** As a 开发者, I want 业务逻辑与运行时解耦, so that 同一份路由与业务代码既能部署到 Cloudflare Workers 也能运行在 Node。

#### Acceptance Criteria

1. THE API_Server SHALL 通过 `createApp(deps)` 工厂函数构造 Hono 应用实例,其中 `deps` 至少包含 `db` 依赖项。
2. THE API_Server SHALL 在 `apps/server/src/app.ts` 中仅使用 WHATWG Request、Response、Headers 与 WebCrypto 等 Web 标准 API。
3. THE Worker_Entry SHALL 使用 `drizzle-orm/d1` 基于 `env.DB` 绑定构造数据库实例并将其注入 `createApp`。
4. THE Node_Entry SHALL 使用 `drizzle-orm/libsql` 基于 `DATABASE_URL` 环境变量构造数据库实例并将其注入 `createApp`。
5. THE Node_Entry SHALL 通过 `@hono/node-server`(版本 2.x)在 `PORT` 环境变量指定的端口监听 HTTP 请求,且默认端口为 8080。
6. WHERE 代码使用 `executionCtx.waitUntil`、Node `fs` 或其他运行时专属 API, THE Beacon_System SHALL 将该代码限定在 Worker_Entry 或 Node_Entry 两个文件内。
7. WHEN 客户端请求 `GET /api/health`, THE API_Server SHALL 返回 HTTP 200 与同时包含 `status`、`schemaVersion` 两个字段的 JSON 响应体,缺少任一字段即不构成合法的健康检查响应。
8. THE Node_Entry SHALL 在开始监听端口之前完成 Migration_Runner 的程序化迁移调用。

### Requirement 3: 数据模型与迁移链路

**User Story:** As a 开发者, I want 一份 SQLite 方言的 Drizzle schema 与增量迁移文件, so that Cloudflare D1 与本地 SQLite 使用同一批迁移。

#### Acceptance Criteria

1. THE DB_Layer SHALL 定义 `pages`、`groups`、`links`、`engines`、`settings`、`css_revisions`、`sessions`、`login_attempts` 八张表,字段与 `DESIGN.md` 第 7 节的 SQL 定义一致。
2. THE DB_Layer SHALL 为 `groups.page_id` 与 `links.group_id` 声明 `ON DELETE CASCADE` 外键约束。
3. THE DB_Layer SHALL 为 `pages.slug` 与 `engines.bang` 声明唯一约束。
4. THE DB_Layer SHALL 将 drizzle-kit 生成的 SQL 迁移文件输出到 `packages/db/migrations` 目录。
5. THE DB_Layer SHALL 在 `settings` 表中以键 `schema_version` 存储数据结构版本号。
6. WHERE 部署目标为 Cloudflare, THE Migration_Runner SHALL 仅通过 `wrangler d1 migrations apply` 应用迁移,并由 `wrangler.jsonc` 的 `migrations_dir` 指向 `packages/db/migrations`。
7. WHERE 部署目标为 Node 或 Docker, THE Migration_Runner SHALL 仅通过 drizzle 程序化 `migrate()` 应用迁移。
8. THE DB_Layer SHALL 在数据库为空时写入一组初始记录:4 个内置搜索引擎(Google、Bing、百度、DuckDuckGo)、1 个默认页面(slug `home`)、该页面下 2 个默认分组(`Cloud`、`Daily`)以及分属这两个分组的 8 条默认书签链接(每组 4 条,`iconType` 为 `lucide`、`iconValue` 为随包打包的 Lucide 图标名),使全新安装的首屏不派生任何第三方图标地址;用户自行新建链接时 `iconType` 仍默认为 `favicon`。
9. THE DB_Layer SHALL 使 `created_at` 与 `updated_at` 字段存储 Unix 毫秒时间戳整数。
10. THE Migration_Runner SHALL 确保每个物理部署目标恰好由一种迁移机制执行。
11. IF 部署流程中针对同一物理部署目标既未调用 `wrangler d1 migrations apply` 也未调用程序化 `migrate()`, THEN THE Migration_Runner SHALL 使该次部署视为失败。
12. IF Cloudflare 部署时 `wrangler d1 migrations apply` 命令不可用或执行失败, THEN THE Migration_Runner SHALL 使部署流程以非 0 退出码终止,不回退到程序化 `migrate()`。

### Requirement 4: 批量写铁律

**User Story:** As a 开发者, I want 所有跨行写操作走统一的批量接口, so that 同一份代码在 D1 与 libsql 上都能原子执行。

#### Acceptance Criteria

1. THE API_Server SHALL 使用 `db.batch([...])` 提交所有涉及两条及以上写语句的操作。
2. THE API_Server SHALL 按「读取 → 校验 → 单次 Batch_Write」的顺序组织每个写请求处理器。
3. WHERE 代码库(包含注释与文档文件)中出现 `db.transaction(` 文本, THE Repo_Structure SHALL 使 `pnpm lint:rules` 检查以非 0 退出码失败并输出违规文件路径。
4. THE API_Server SHALL 使单个数据库查询的绑定参数数量保持在 100 个以内。
5. WHERE 一次批量写涉及的绑定参数超过 100 个, THE API_Server SHALL 将写操作切分为多个 Batch_Write 调用,每个调用的绑定参数数量在 100 个以内。

### Requirement 5: 共享校验契约

**User Story:** As a 开发者, I want 前后端共享同一份 zod schema, so that 请求体校验与前端表单校验规则一致。

#### Acceptance Criteria

1. THE Shared_Contract SHALL 为 pages、groups、links、engines、settings、auth、reorder 的请求体与响应体导出 zod schema。
2. THE Shared_Contract SHALL 从 zod schema 推导并导出对应的 TypeScript 类型。
3. THE API_Server SHALL 使用 Shared_Contract 中的 zod schema 校验每个写请求的请求体。
4. IF 请求体校验未通过, THEN THE API_Server SHALL 返回 HTTP 400 与包含 `error` 与字段级 `issues` 数组的 JSON 响应体。
5. THE Shared_Contract SHALL 将 link 的 `url` 字段限定为 `http` 或 `https` 协议的合法 URL。
6. THE Shared_Contract SHALL 将 engine 的 `urlTemplate` 字段限定为包含 `{q}` 占位符的 `http` 或 `https` URL。
7. THE Shared_Contract SHALL 将 link 的 `size` 字段限定为 `1x` 或 `2x`,`iconType` 字段限定为 `favicon`、`lucide` 或 `custom`。

### Requirement 6: 首屏单请求接口

**User Story:** As a 用户, I want 打开页面只发一个数据请求, so that 起始页秒开。

#### Acceptance Criteria

1. WHEN 客户端请求 `GET /api/bootstrap`, THE Bootstrap_Endpoint SHALL 在单个响应中返回 pages、groups、links、engines、settings 五部分数据。
2. THE Bootstrap_Endpoint SHALL 在无有效会话时也返回 HTTP 200 响应。
3. WHILE 请求方为 Guest_Visitor 且 Visitor_Mode 处于开启状态, THE Bootstrap_Endpoint SHALL 从响应中排除 `is_private` 为 1 的页面及其下属分组与链接。
4. WHILE 请求方为 Guest_Visitor, THE Bootstrap_Endpoint SHALL 将响应中的 settings 限定为 `schema_version`、`preset`、`color_scheme`、`theme_tokens`、`custom_css`、`visitor_mode`、`locale`、`wallpaper` 八个键(壁纸属于展示配置,随 Requirement 35 进入访客白名单)。
5. THE Bootstrap_Endpoint SHALL 在响应头中返回基于响应内容计算的 `ETag`。
6. WHEN 请求头 `If-None-Match` 与当前 `ETag` 相同, THE Bootstrap_Endpoint SHALL 返回 HTTP 304 且响应体为空。
7. THE Bootstrap_Endpoint SHALL 在响应中返回 `authenticated` 布尔字段与 `initialized` 布尔字段。
8. THE Bootstrap_Endpoint SHALL 按 Position_Field 升序返回 pages、groups、links、engines 各集合。
9. WHEN 请求头 `If-None-Match` 与当前 `ETag` 相同, THE Bootstrap_Endpoint SHALL 无论请求方是否持有有效会话均返回 HTTP 304,该规则优先于"无有效会话时返回 HTTP 200"的默认行为。

### Requirement 7: 首次启动 Setup

**User Story:** As a 站长, I want 首次访问时通过向导设置管理员密码, so that 系统在初始化前不暴露写权限。

#### Acceptance Criteria

1. WHILE `settings` 表中不存在管理员密码哈希, THE Auth_Service SHALL 将系统状态报告为未初始化。
2. WHILE 系统状态为未初始化, THE Web_App SHALL 将访问者重定向至 Setup 向导视图。
3. WHEN Admin 在 Setup 向导提交长度为 10 至 128 个字符的密码, THE Auth_Service SHALL 保存密码哈希、写入初始 settings 并返回 HTTP 200 与登录会话 Cookie。
4. IF 提交的 Setup 密码长度少于 10 个字符, THEN THE Auth_Service SHALL 返回 HTTP 400 与说明最小长度的错误消息。
5. IF 系统状态为已初始化且客户端请求 `POST /api/auth/setup`, THEN THE Auth_Service SHALL 返回 HTTP 409 与说明系统已初始化的错误消息。
6. THE Setup 向导 SHALL 提供预设主题选择控件,选项为 Aperture、Signal、Ledger,默认选中 Aperture。
7. THE Setup 向导 SHALL 提供 Visitor_Mode 开关控件,默认值为开启。
8. IF 提交的 Setup 密码长度超过 128 个字符, THEN THE Auth_Service SHALL 返回 HTTP 400 与说明最大长度的错误消息。

### Requirement 8: 密码哈希与会话

**User Story:** As a 站长, I want 服务端会话认证, so that 换设备不丢数据且写操作受保护。

#### Acceptance Criteria

1. THE Auth_Service SHALL 使用 PBKDF2-SHA256、100000 次迭代与 16 字节随机盐计算密码哈希。
2. THE Auth_Service SHALL 在计算 PBKDF2 之前使用 `AUTH_PEPPER` 环境变量作为密钥对密码执行 HMAC-SHA256。
3. WHEN Admin 提交的登录密码通过校验, THE Auth_Service SHALL 使用 `crypto.getRandomValues` 生成 32 字节随机 token,并在 Session_Store 中仅存储该 token 的 SHA-256 摘要与过期时间。
4. THE Auth_Service SHALL 通过 `Set-Cookie` 下发会话 token,并附带 `HttpOnly`、`Secure`、`SameSite=Lax`、`Path=/` 与 `Max-Age=2592000` 属性。
5. WHEN 携带会话 Cookie 的请求到达且该会话剩余有效期少于 15 天, THE Auth_Service SHALL 将该会话过期时间续期至当前时间之后 30 天并重新下发 Cookie。
6. WHEN 客户端请求 `POST /api/auth/logout`, THE Auth_Service SHALL 尝试删除 Session_Store 中对应记录并下发 `Max-Age=0` 的会话 Cookie;即使记录删除失败,只要 Cookie 已下发, THE Auth_Service SHALL 仍返回 HTTP 200。
7. WHEN 客户端请求 `GET /api/auth/session`, THE Auth_Service SHALL 返回 HTTP 200 与包含 `authenticated`、`initialized`、`expiresAt` 字段的 JSON 响应体。
8. IF 请求携带的会话 token 在 Session_Store 中不存在或已过期, THEN THE Auth_Service SHALL 将该请求视为 Guest_Visitor 发起的请求。
9. THE Auth_Service SHALL 使用常量时间比较函数比对密码哈希与会话 token 摘要。

### Requirement 9: 登录限速

**User Story:** As a 站长, I want 登录失败受限速保护, so that 弱化在线暴力破解。

#### Acceptance Criteria

1. WHEN 一次登录请求的密码校验失败, THE Auth_Service SHALL 将 `login_attempts` 表中该来源 IP 的 `fail_count` 增加 1 并返回 HTTP 401。
2. WHEN 某来源 IP 的 `fail_count` 达到 5, THE Auth_Service SHALL 将该 IP 的 `locked_until` 设置为当前时间之后 60 秒。
3. WHERE 某来源 IP 的 `fail_count` 大于 5, THE Auth_Service SHALL 按 `60 × 2^(fail_count − 5)` 秒计算锁定时长,上限为 3600 秒。
4. IF 请求来源 IP 的 `locked_until` 晚于当前时间, THEN THE Auth_Service SHALL 返回 HTTP 429 与响应头 `Retry-After`,其值为剩余锁定秒数。
5. WHEN 一次登录请求的密码校验成功, THE Auth_Service SHALL 尝试删除 `login_attempts` 表中该来源 IP 的记录;即使删除失败,登录成功响应 SHALL 不受影响。
6. THE Auth_Service SHALL 从 `CF-Connecting-IP` 或 `X-Forwarded-For` 请求头解析来源 IP,并在两者缺失时使用固定字符串 `unknown` 作为限速键。

### Requirement 10: 访客只读模式与写操作授权

**User Story:** As a 站长, I want 决定是否让未登录访客浏览导航页, so that 既能公开分享也能完全私有。

#### Acceptance Criteria

1. THE Settings_Panel SHALL 提供 Visitor_Mode 开关,其取值持久化到 `settings` 表的 `visitor_mode` 键。
2. WHILE Visitor_Mode 处于关闭状态且请求方为 Guest_Visitor, THE Bootstrap_Endpoint SHALL 返回 HTTP 401 与包含 `error` 字段的 JSON 响应体。
3. IF 请求方为 Guest_Visitor 且请求方法为 POST、PATCH、PUT 或 DELETE, THEN THE API_Server SHALL 返回 HTTP 401 并保持数据库内容不变。
4. WHILE 请求方为 Guest_Visitor, THE Web_App SHALL 从 DOM 中完全移除(而非置灰或禁用展示)Edit_Mode 入口与 Settings_Panel 中的写操作控件。
5. WHILE 请求方为 Guest_Visitor, THE Web_App SHALL 在界面右上角显示登录入口。

### Requirement 11: 页面 CRUD

**User Story:** As a 站长, I want 增删改页面标签, so that 按场景分隔不同的导航集合。

#### Acceptance Criteria

1. WHEN Admin 请求 `POST /api/pages` 并提供合法请求体, THE API_Server SHALL 创建页面记录,将其 Position_Field 设为当前最大值加 1024,并返回 HTTP 201 与新建记录。
2. WHEN Admin 提交的页面请求体缺少 `slug`, THE API_Server SHALL 依据 `name` 生成由小写字母、数字与连字符组成的 slug。
3. IF 提交的 `slug` 与既有页面记录重复, THEN THE API_Server SHALL 返回 HTTP 409 与说明 slug 冲突的错误消息。
4. WHEN Admin 请求 `PATCH /api/pages/:id`, THE API_Server SHALL 更新请求体中出现的字段、刷新 `updated_at` 并返回 HTTP 200 与更新后的记录。
5. WHEN Admin 请求 `DELETE /api/pages/:id`, THE API_Server SHALL 在单次 Batch_Write 中删除该页面及其下属分组与链接,并返回 HTTP 204。
6. IF 请求的页面 `id` 不存在, THEN THE API_Server SHALL 返回 HTTP 404 与包含 `error` 字段的 JSON 响应体。
7. THE API_Server SHALL 支持通过 `isPrivate` 字段将页面标记为私有。
8. IF 删除操作将导致页面总数为 0, THEN THE API_Server SHALL 返回 HTTP 409 与说明至少保留一个页面的错误消息。

### Requirement 12: 分组 CRUD

**User Story:** As a 站长, I want 在页面内组织分组, so that 链接按主题成块。

#### Acceptance Criteria

1. WHEN Admin 请求 `POST /api/groups` 并提供合法的 `pageId`, THE API_Server SHALL 创建分组记录,将其 Position_Field 设为该页面内当前最大值加 1024,并返回 HTTP 201 与新建记录。
2. IF 提交的 `pageId` 在 `pages` 表中不存在, THEN THE API_Server SHALL 返回 HTTP 400 与说明父页面不存在的错误消息。
3. WHEN Admin 请求 `PATCH /api/groups/:id`, THE API_Server SHALL 更新 `name`、`icon`、`collapsed`、`pageId` 中请求体出现的字段并返回 HTTP 200 与更新后的记录。
4. WHEN Admin 请求 `DELETE /api/groups/:id`, THE API_Server SHALL 在单次 Batch_Write 中删除该分组及其下属链接,并返回 HTTP 204。
5. THE API_Server SHALL 将 `collapsed` 字段持久化,使折叠状态在页面重新加载后保持不变。
6. THE Shared_Contract SHALL 将分组 `icon` 字段限定为 Lucide 图标名称字符串。

### Requirement 13: 链接 CRUD

**User Story:** As a 站长, I want 增删改链接卡片, so that 维护日常跳转入口。

#### Acceptance Criteria

1. WHEN Admin 请求 `POST /api/links` 并提供合法的 `groupId`、`title` 与 `url`, THE API_Server SHALL 创建链接记录,将其 Position_Field 设为该分组内当前最大值加 1024,并返回 HTTP 201 与新建记录。
2. IF 提交的 `groupId` 在 `groups` 表中不存在, THEN THE API_Server SHALL 在校验其余字段之前立即返回 HTTP 400 与说明父分组不存在的错误消息。
3. WHEN Admin 请求 `PATCH /api/links/:id`, THE API_Server SHALL 更新 `title`、`url`、`description`、`iconType`、`iconValue`、`accent`、`size`、`groupId` 中请求体出现的字段并返回 HTTP 200 与更新后的记录。
4. WHEN Admin 请求 `DELETE /api/links/:id`, THE API_Server SHALL 删除该链接记录并返回 HTTP 204。
5. WHERE 链接的 `iconType` 为 `favicon`, THE Web_App SHALL 依据链接 URL 的主机名构造图标地址并以 `loading="lazy"` 加载。
6. IF 链接图标加载失败, THEN THE Web_App SHALL 渲染由链接标题首字符构成的文字占位图形。
7. WHERE 链接的 `accent` 字段有值, THE Web_App SHALL 将该值应用为卡片的 `--hp-card-accent` 局部变量。

### Requirement 14: 搜索引擎管理

**User Story:** As a 站长, I want 管理搜索引擎列表, so that 用自己常用的引擎与 bang 符检索。

#### Acceptance Criteria

1. WHEN Admin 请求 `POST /api/engines` 并提供合法的 `name` 与 `urlTemplate`, THE API_Server SHALL 创建引擎记录并返回 HTTP 201 与新建记录。
2. IF 提交的 `bang` 与既有引擎记录重复, THEN THE API_Server SHALL 返回 HTTP 409 与说明 bang 冲突的错误消息。
3. WHEN Admin 请求 `PATCH /api/engines/:id` 并将 `isDefault` 设为真值, THE API_Server SHALL 在单次 Batch_Write 中将其余引擎的 `isDefault` 置为 0 并将该引擎置为 1。
4. WHEN Admin 请求 `DELETE /api/engines/:id`, THE API_Server SHALL 删除该引擎记录并返回 HTTP 204。
5. IF 删除操作将导致引擎总数为 0, THEN THE API_Server SHALL 返回 HTTP 409 与说明至少保留一个引擎的错误消息。
6. WHEN Admin 删除的引擎 `isDefault` 为 1 且仍存在其他引擎, THE API_Server SHALL 在同一次 Batch_Write 中将 Position_Field 最小的剩余引擎的 `isDefault` 置为 1。

### Requirement 15: 稀疏排序与批量重排

**User Story:** As a 站长, I want 拖拽后只写少量行, so that 排序操作在 D1 上保持低成本。

#### Acceptance Criteria

1. THE Reorder_Service SHALL 以 1024 为步长分配新建记录的 Position_Field。
2. WHEN Admin 将元素拖放到同一父容器内两个相邻元素之间, THE Reorder_Service SHALL 将该元素的 Position_Field 设为两个相邻 Position_Field 的算术中值,保持其父级字段不变,并仅写入该一行。
3. IF 两个相邻元素的 Position_Field 差值小于 2, THEN THE Reorder_Service SHALL 以 1024 为步长重排该父容器下全部同级元素的 Position_Field。
4. WHEN 客户端请求 `PATCH /api/reorder` 并提供 `{kind, items:[{id, position, parentId}]}` 请求体, THE Reorder_Service SHALL 在单次 Batch_Write 中更新全部条目并返回 HTTP 200。
5. THE Reorder_Service SHALL 支持 `kind` 取值为 `pages`、`groups`、`links`、`engines`。
6. WHERE 一次重排请求的条目数量使绑定参数超过 100 个, THE Reorder_Service SHALL 将更新切分为多次 Batch_Write 调用。
7. WHEN 重排请求携带的 `parentId` 与记录当前父级不同, THE Reorder_Service SHALL 同时更新该记录的父级外键字段。

### Requirement 16: 设置读写接口

**User Story:** As a 站长, I want 读写全局设置, so that 主题与偏好持久化在服务端。

#### Acceptance Criteria

1. WHEN 客户端请求 `GET /api/settings`, THE API_Server SHALL 返回 HTTP 200 与键值对形式的设置集合。
2. WHILE 请求方为 Guest_Visitor, THE API_Server SHALL 将 `GET /api/settings` 的响应限定为与 Requirement 6 AC4 相同的八键访客白名单(`schema_version`、`preset`、`color_scheme`、`theme_tokens`、`custom_css`、`visitor_mode`、`locale`、`wallpaper`),并始终排除服务端专属的密码哈希与盐。
3. WHEN Admin 请求 `PUT /api/settings` 并提供键值对请求体, THE API_Server SHALL 在单次 Batch_Write 中写入全部键并返回 HTTP 200 与写入后的设置集合。
4. IF 请求体包含未在 Shared_Contract 设置 schema 中声明的键, THEN THE API_Server SHALL 整体拒绝该请求(不处理其中任何合法键)并返回 HTTP 400,响应体同时包含列出未知键名的错误消息与当前 settings 数据。
5. THE API_Server SHALL 将设置值以 JSON 文本形式存储在 `settings.value` 列。

### Requirement 17: 单屏构图与页面导航

**User Story:** As a 用户, I want 一个信息密度合适的单屏起始页, so that 打开即可扫读并跳转。

#### Acceptance Criteria

1. THE Web_App SHALL 在视口顶部区域渲染巨型时钟与问候语,时钟每秒更新一次显示值。
2. THE Web_App SHALL 依据本地时间在 05:00–11:59、12:00–17:59、18:00–22:59、23:00–04:59 四个时段分别显示对应的问候文案。
3. THE Web_App SHALL 将页面 Tab 渲染为一行文字标签,并以细线下划线标识当前活动 Tab。
4. WHEN 用户切换页面 Tab, THE Web_App SHALL 以 300ms 时长与 `--hp-ease` 缓动将下划线从原位置移动到目标 Tab 位置。
5. WHEN 用户切换页面 Tab, THE Web_App SHALL 更新浏览器地址为 `/p/:slug` 且不触发整页重新加载。
6. WHEN 用户直接访问 `/p/:slug` 且该 slug 存在, THE Web_App SHALL 将对应页面渲染为活动页面。
7. IF 访问的 `/p/:slug` 在数据中不存在, THEN THE Web_App SHALL 渲染活动页面为 Position_Field 最小的页面并显示一条说明该 slug 不存在的提示。
8. WHEN 页面 Tab 切换完成, THE Web_App SHALL 以每张卡片 20ms 的步进延迟播放入场动效,并将参与 stagger 的卡片数量上限设为 12 张。
9. WHILE 视口宽度小于 768px, THE Web_App SHALL 使页面 Tab 横向滚动、Search_Field 吸附在视口顶部、卡片网格呈现 2 列。

### Requirement 18: 多引擎搜索场

**User Story:** As a 用户, I want 搜索场支持多引擎与 bang 直达, so that 一个输入框覆盖全部检索入口。

#### Acceptance Criteria

1. THE Search_Field SHALL 在垂直方向上位于视口黄金分割位置,并作为首屏视觉主体渲染。
2. THE Engine_Switcher SHALL 将可用引擎渲染为胶囊控件,并高亮当前选中引擎。
3. WHEN 用户在 Search_Field 聚焦状态下按下 `Tab` 键, THE Engine_Switcher SHALL 切换到列表中的下一个引擎并在末尾回到首个引擎。
4. WHEN 用户在 Search_Field 中按下 `Enter` 键且查询文本非空, THE Web_App SHALL 以查询文本经 URL 编码后替换当前引擎 `urlTemplate` 中的 `{q}` 并在当前标签页导航到该地址。
5. WHEN 用户在 Search_Field 中按下 `Ctrl+Enter` 或 `Meta+Enter` 键且查询文本非空, THE Web_App SHALL 在新标签页打开检索结果地址。
6. WHEN 查询文本以 `!` 加某引擎 bang 符与一个空格开头, THE Web_App SHALL 使用该 bang 对应的引擎并将空格之后的文本作为查询词。
7. IF 查询文本以 `!` 开头但其 bang 符未匹配任何引擎, THEN THE Web_App SHALL 使用当前选中引擎并将完整查询文本作为查询词。
8. WHEN 用户完成一次检索, THE Web_App SHALL 将所用引擎标识写入 `localStorage`,并在下次加载时选中该引擎。
9. IF `localStorage` 中记录的引擎标识在当前引擎列表中不存在, THEN THE Web_App SHALL 选中 `isDefault` 为 1 的引擎。
10. WHILE Search_Field 处于聚焦状态, THE Web_App SHALL 将页面其余内容的饱和度降低并施加不超过 2% 的缩放后退,以形成景深层次。

### Requirement 19: 分组与不对称卡片网格

**User Story:** As a 用户, I want 分组标题与卡片网格有编辑设计感, so that 界面不像默认后台模板。

#### Acceptance Criteria

1. THE Web_App SHALL 将分组标题渲染为大写字母、字号不超过 12px、字距不小于 0.08em 的文本,并在文本右侧延伸一条细线至容器边缘。
2. THE Web_App SHALL 将链接卡片渲染为 CSS Grid 布局,`size` 为 `1x` 的卡片占 1 个列跨度,`size` 为 `2x` 的卡片占 2 个列跨度。
3. WHEN 用户将指针悬停在链接卡片上, THE Web_App SHALL 以 150ms 时长将卡片沿 Y 轴上移 2px 并提升表面高光。
4. WHEN 用户点击链接卡片, THE Web_App SHALL 在当前标签页导航至该链接 URL。
5. WHEN 用户按住 `Ctrl` 或 `Meta` 键点击链接卡片, THE Web_App SHALL 在新标签页打开该链接 URL。
6. WHEN 用户点击分组标题的折叠控件, THE Web_App SHALL 切换该分组的展开状态并将新状态通过 `PATCH /api/groups/:id` 持久化。
7. THE Web_App SHALL 为每个分组容器设置 `data-group` 属性,为页面根容器设置 `data-page` 属性,属性值为对应记录的 slug 或标识。

### Requirement 20: 编辑模式

**User Story:** As a 站长, I want 在界面上直接增删改内容, so that 无需编辑配置文件。

#### Acceptance Criteria

1. WHILE 请求方为 Admin, THE Web_App SHALL 在界面右上角显示 Edit_Mode 切换控件。
2. WHILE Edit_Mode 处于开启状态, THE Web_App SHALL 为每张卡片显示 1px 描边与拖拽手柄,并显示分组与页面的新增、编辑、删除控件。
3. WHEN Admin 在 Edit_Mode 下提交链接表单, THE Web_App SHALL 先在界面上乐观呈现结果,再发起对应的写请求。
4. IF 写请求返回非 2xx 状态码, THEN THE Web_App SHALL 回滚乐观更新的界面状态并显示包含服务端错误消息的提示。
5. WHEN Admin 触发删除操作, THE Web_App SHALL 显示包含目标名称的确认对话框,并在确认后发起删除请求。
6. THE Web_App SHALL 使 Edit_Mode 下的所有表单字段在提交前完成 Shared_Contract zod schema 校验并在字段旁显示校验消息。
7. WHEN 用户按下 `Esc` 键且 Edit_Mode 处于开启状态且无对话框打开, THE Web_App SHALL 关闭 Edit_Mode。

### Requirement 21: 拖拽排序与无障碍替代

**User Story:** As a 站长, I want 拖拽调整顺序且键盘与触屏同样可用, so that 排序不依赖鼠标。

#### Acceptance Criteria

1. WHILE Edit_Mode 处于开启状态, THE Drag_Sorter SHALL 支持通过指针拖拽重排页面 Tab、分组与链接卡片。
2. THE Drag_Sorter SHALL 支持将链接卡片拖入同一页面内的其他分组。
3. WHEN 一次拖放结束, THE Drag_Sorter SHALL 依据 Requirement 15 计算目标 Position_Field 并发起一次 `PATCH /api/reorder` 请求。
4. WHEN 用户将焦点置于拖拽手柄并按下 `Space` 或 `Enter` 键, THE Drag_Sorter SHALL 进入键盘拖拽状态,并使方向键移动元素、`Enter` 确认落位、`Esc` 取消。
5. WHILE 键盘拖拽状态处于激活状态, THE Drag_Sorter SHALL 通过 `aria-live` 区域播报当前元素的目标位置序号与同级总数。
6. WHILE 视口宽度小于 768px 且 Edit_Mode 处于开启状态, THE Web_App SHALL 为每个可排序元素显示「上移」与「下移」按钮,每个按钮带有 `aria-label`。
7. WHEN 用户点击「上移」或「下移」按钮, THE Drag_Sorter SHALL 将该元素与相邻同级元素交换顺序并发起一次 `PATCH /api/reorder` 请求。
8. WHILE 拖拽进行中, THE Web_App SHALL 以 300ms 时长与 `--hp-ease` 缓动呈现落位过渡。

### Requirement 22: 空状态

**User Story:** As a 新站长, I want 数据为空时界面依然完整, so that 第一次使用就知道下一步做什么。

#### Acceptance Criteria

1. WHILE 活动页面下不存在任何链接, THE Web_App SHALL 渲染由细线网格与径向渐变构成的程序化几何构图与一条引导文案。
2. THE Web_App SHALL 使空状态构图仅使用 CSS 渐变、SVG 与 Lucide 图标实现,不请求任何外部图片资源。
3. WHILE 请求方为 Admin 且活动页面下不存在任何分组, THE Web_App SHALL 在空状态中显示「新建分组」操作控件。
4. THE Web_App SHALL 使空状态文案与图形不包含 emoji 字符及易被误认为 emoji 的装饰性 Unicode 符号(如箭头、几何图形符号),仅使用基本文字字符、CSS/SVG 图形与 Lucide 图标。

### Requirement 23: 设置面板

**User Story:** As a 站长, I want 一个集中的设置面板, so that 主题、访客模式与引擎在一处管理。

#### Acceptance Criteria

1. WHEN Admin 点击设置入口, THE Settings_Panel SHALL 以覆盖层形式打开并将初始焦点置于面板内第一个可交互元素。
2. THE Settings_Panel SHALL 提供预设主题选择、明暗变体选择、Visitor_Mode 开关与搜索引擎列表管理四个分区;IF 某一分区数据加载失败, THEN THE Settings_Panel SHALL 仍以其余可用分区打开,并在失败分区位置显示错误提示。
3. WHEN Admin 修改任一设置项, THE Settings_Panel SHALL 通过 `PUT /api/settings` 持久化变更并在界面上即时反映新值。
4. WHILE Settings_Panel 处于打开状态, THE Settings_Panel SHALL 将键盘焦点限制在面板内部,并在按下 `Esc` 键时关闭面板并将焦点还给设置入口。
5. THE Settings_Panel SHALL 使用独立的 CSS 作用域,使其样式独立于 `#hp-user` 样式节点的内容。
6. THE Settings_Panel SHALL 显示当前 `schema_version` 与后端版本信息。

### Requirement 24: 主题三层注入与契约

**User Story:** As a 站长, I want 稳定的主题契约, so that 未来自定义 CSS 能精准定位每个元素。

#### Acceptance Criteria

1. THE Theme_Engine SHALL 在文档 `head` 中按 `#hp-tokens`、`#hp-preset`、`#hp-user` 的顺序创建三个 `style` 节点。
2. THE Theme_Engine SHALL 将 `settings.theme_tokens` 中的键值对渲染为 `#hp-tokens` 节点内的 `--hp-*` 变量声明。
3. THE Theme_Engine SHALL 将当前预设主题的样式文本写入 `#hp-preset` 节点。
4. THE Theme_Engine SHALL 将 `settings.custom_css` 的内容写入 `#hp-user` 节点,使其在层叠顺序中位于前两个节点之后。
5. WHEN `settings.theme_tokens` 或 `settings.custom_css` 的值发生变更, THE Theme_Engine SHALL 仅更新内容发生变化的那一个 `style` 节点(`#hp-tokens` 或 `#hp-user`),不重新加载页面且不更新未变化的节点。
6. THE Theme_Contract SHALL 为时钟、页面 Tab 容器、单个 Tab、搜索场、引擎胶囊、分组容器、分组标题、卡片、卡片图标、卡片标题、卡片描述、空状态提供 `.hp-` 前缀的语义类名。
7. THE Theme_Contract SHALL 至少定义 `--hp-bg`、`--hp-surface`、`--hp-surface-hi`、`--hp-elevated`、`--hp-text`、`--hp-muted`、`--hp-accent`、`--hp-radius`、`--hp-blur`、`--hp-ease` 十个变量。
8. THE Theme_Engine SHALL 提供预设主题注册接口,并为 Signal 与 Ledger 预留标识符与元数据条目。

### Requirement 25: Aperture 主题实现

**User Story:** As a 用户, I want 默认主题即达到成品水准, so that 无需调整就能日常使用。

#### Acceptance Criteria

1. THE Aperture_Theme SHALL 提供 dark 与 light 两个变体,并以 dark 为默认变体。
2. THE Aperture_Theme SHALL 在 dark 变体中使用 `--hp-bg: #0a0a0f`、`--hp-surface: rgba(255,255,255,0.06)`、`--hp-text: #f5f5f7`、`--hp-muted: #989da8`、`--hp-accent: #40e8c8`。
3. THE Aperture_Theme SHALL 在 light 变体中使用背景 `#f2f2f7`、卡片表面白色加 1px `#e4e8ee` 边框替代模糊、强调色 `#0b9e86`。
4. THE Aperture_Theme SHALL 将 `backdrop-filter: blur(24px)` 的应用范围限定在卡片层,不在嵌套元素上重复应用。
5. THE Aperture_Theme SHALL 使用不透明度不超过 0.15 的径向渐变作为背景层,并以 60 秒周期循环漂移。
6. WHEN `settings.color_scheme` 的值为 `auto`, THE Theme_Engine SHALL 始终依据 `prefers-color-scheme` 媒体查询结果选择变体,忽略默认 dark 变体设置;初始化或切换过程中允许出现短暂的变体不一致。
7. THE Aperture_Theme SHALL 使正文文本在卡片表面上的对比度不低于 7:1,muted 文本对比度不低于 4.6:1。

**说明**:AC2 的 dark 取值、AC3 的 light 取值与 AC4 的 blur 数值为 Liquid Glass 视觉改版的既定决策,已按 `apps/web/src/theme/tokens.ts` 与 `presets/apertureCss.ts` 的实现取值定稿;AC7 的对比度下限由 `apps/web/src/theme/contrast.test.ts` 的属性测试(Property 61)对 dark 与 light 两个变体持续守住。light 变体仍以 1px `#e4e8ee` 边框替代模糊,其 `--hp-blur` 为 `0px`。

### Requirement 26: 字体与素材

**User Story:** As a 用户, I want 拉丁字体有品牌感而中文零额外下载, so that 每天几十次打开都不感知字体加载。

#### Acceptance Criteria

1. THE Web_App SHALL 从 `apps/web/public/fonts` 自托管 Space Grotesk 与 Inter 的可变字重 woff2 文件。
2. THE Web_App SHALL 为每个自托管字体的 `@font-face` 规则声明 `font-display: swap`。
3. THE Web_App SHALL 使中文字符走系统字体栈,该栈依次包含 `-apple-system`、`PingFang SC`、`HarmonyOS Sans SC`、`MiSans`、`Microsoft YaHei UI`、`Microsoft YaHei`、`Noto Sans CJK SC`、`sans-serif`。
4. THE Web_App SHALL 使自托管字体文件的总体积保持在 200KB 以内。
5. IF 自托管字体文件缺失, THEN THE Web_App SHALL 回落到系统字体栈渲染并在控制台输出一条说明缺失文件路径的警告。
6. THE Assets_Registry SHALL 为每个字体文件登记文件路径、来源 URL、许可名称与用途。
7. THE Assets_Registry SHALL 为程序化生成的噪点与渐变素材记录其为程序化实现且无需外部许可。

### Requirement 27: 键盘交互

**User Story:** As a 用户, I want 键盘完成主要操作, so that 手不离键盘完成检索与切换。

#### Acceptance Criteria

1. WHEN 用户按下 `/` 键且当前焦点不在文本输入控件内, THE Web_App SHALL 将焦点移动到 Search_Field 输入框并阻止该字符输入。
2. WHEN 用户按下 `1` 至 `9` 中的数字键且当前焦点不在文本输入控件内, THE Web_App SHALL 切换到对应序号的页面 Tab。
3. IF 按下的数字键序号大于页面总数, THEN THE Web_App SHALL 保持当前活动页面不变。
4. WHEN 用户按下 `Esc` 键且 Search_Field 处于聚焦状态, THE Web_App SHALL 清空查询文本并移除 Search_Field 的焦点;此二者为独立动作,其中一个动作执行失败不影响另一个动作的执行。
5. THE Web_App SHALL 为全部交互元素提供可见焦点环,其颜色取自 `--hp-accent` 变量。
6. THE Web_App SHALL 使 `Tab` 键的焦点顺序与元素在界面上的视觉顺序一致。
7. THE Web_App SHALL 为每个仅含图标的按钮提供 `aria-label` 属性。

### Requirement 28: 动效与降级

**User Story:** As a 用户, I want 动效克制统一并可关闭, so that 界面有质感又不干扰任务。

#### Acceptance Criteria

1. THE Web_App SHALL 将全部过渡与动画时长限定在 150ms、300ms、600ms 三个取值。
2. THE Web_App SHALL 将全部过渡与动画的缓动函数设为 `cubic-bezier(0.16, 1, 0.3, 1)`。
3. THE Web_App SHALL 使背景渐变漂移成为界面上唯一的持续性动效。
4. WHILE `prefers-reduced-motion` 为 `reduce`, THE Web_App SHALL 将全部动画与过渡时长压缩至 0.01ms 并停止背景渐变漂移。
5. THE Web_App SHALL 使用 `transform` 与 `opacity` 属性实现卡片悬停、入场与落位动效。

### Requirement 29: 安全与请求防护

**User Story:** As a 站长, I want 写接口有基本防护, so that 跨站请求无法改动数据。

#### Acceptance Criteria

1. WHEN 请求方法为 POST、PATCH、PUT 或 DELETE, THE API_Server SHALL 校验 `Origin` 请求头与当前服务主机一致。
2. IF 写请求的 `Origin` 请求头缺失或与当前服务主机不一致, THEN THE API_Server SHALL 返回 HTTP 403 与说明来源校验失败的错误消息。
3. THE API_Server SHALL 使请求体大小限制为 1MB,并在超限时返回 HTTP 413。
4. THE API_Server SHALL 在错误响应中返回结构统一的 `{error, code}` JSON 对象,且不包含数据库语句文本与堆栈信息。
5. THE API_Server SHALL 从环境变量读取 `AUTH_PEPPER`,并在该变量缺失时于启动阶段以非 0 退出码终止 Node_Entry 进程。
6. IF 一次请求同时违反 Origin 校验与请求体大小限制, THEN THE API_Server SHALL 返回请求处理流程中最先检测到的校验对应的错误状态码(403 或 413 之一),不同时返回两者。

### Requirement 30: 性能预算

**User Story:** As a 用户, I want 新标签页秒开, so that 高频使用不被等待打断。

#### Acceptance Criteria

1. THE Web_App SHALL 使生产构建的核心 JavaScript 产物 gzip 后总体积保持在 150KB 以内。
2. WHEN 开发者执行 `pnpm build`, THE Repo_Structure SHALL 输出各产物的 gzip 体积报告。
3. THE Web_App SHALL 在首屏加载阶段仅发起一次数据请求,即对 Bootstrap_Endpoint 的请求。
4. THE Web_App SHALL 使默认背景视觉由 CSS 与 SVG 程序化生成,不发起图片网络请求。
5. THE Web_App SHALL 对链接图标使用 `loading="lazy"` 属性延迟加载。
6. WHERE 构建产物包含仅在特定视图使用的模块, THE Web_App SHALL 通过动态导入将其拆分为独立 chunk。

### Requirement 31: 图标与文案硬约束

**User Story:** As a 设计负责人, I want 图标与文案遵守既定规范, so that 视觉语言统一。

#### Acceptance Criteria

1. THE Web_App SHALL 将 `lucide-react` 作为唯一图标来源。
2. THE Web_App SHALL 将全部 Lucide 图标的 `strokeWidth` 设为 1.5。
3. THE Web_App SHALL 将全部图标尺寸限定在 16px、20px、24px 三个取值。
4. THE Beacon_System SHALL 使界面文案、提示消息与占位文本由文字、几何图形与 Lucide 图标构成。
5. WHERE 源码中存在 emoji 字符, THE Repo_Structure SHALL 使 `pnpm lint:rules` 检查以非 0 退出码失败并输出违规文件路径与行号。

### Requirement 32: 依赖版本锁定

**User Story:** As a 开发者, I want 关键依赖版本锁定, so that pre-1.0 依赖的破坏性变更不会随机进入构建。

#### Acceptance Criteria

1. THE Repo_Structure SHALL 将 `drizzle-orm` 与 `drizzle-kit` 声明为精确版本,分别位于 0.45.x 与 0.31.x。
2. THE Repo_Structure SHALL 将 `hono` 声明在 4.12.x 范围内,`@hono/node-server` 声明在 2.x 范围内。
3. THE Repo_Structure SHALL 将 `react` 与 `react-dom` 声明在 19.2.x 范围内,`vite` 声明在 8.x 范围内。
4. THE Repo_Structure SHALL 将 `@dnd-kit/core` 声明在 6.x 范围内,`@dnd-kit/sortable` 声明在 10.x 范围内。
5. THE Repo_Structure SHALL 在 `package.json` 的 `engines` 字段声明 Node 版本不低于 20。
6. THE Repo_Structure SHALL 提交 `pnpm-lock.yaml` 到版本库。

### Requirement 33: 开发计划文档

**User Story:** As a 项目负责人, I want 里程碑与范围边界写在仓库里, so that 后续轮次接续开发有依据。

#### Acceptance Criteria

1. THE Plan_Document SHALL 记录 M0 至 M4 五个里程碑的目标、产出与依赖关系。
2. THE Plan_Document SHALL 明确标注本轮已交付的范围条目与推迟到下一轮的范围条目。
3. THE Plan_Document SHALL 记录两条铁律:批量写统一使用 `db.batch([...])`,以及每个物理库仅由单一 Migration_Runner 执行迁移。
4. THE Plan_Document SHALL 记录本地开发的启动命令,包含依赖安装、迁移执行、后端启动与前端启动四个步骤。
5. THE Plan_Document SHALL 记录 `AUTH_PEPPER`、`DATABASE_URL`、`PORT` 三个环境变量的用途与默认值。
6. THE Plan_Document SHALL 记录 Cloudflare 部署前必须以 `wrangler d1 create` 产出的真实 `database_id` 替换 `wrangler.jsonc` 中的占位值这一前置条件。

### Requirement 34: JSON 导出与导入

**User Story:** As a 站长, I want 把全部导航数据导出为单个 JSON 文件并能再导入回来, so that 换部署目标或误操作之后可以自助恢复。

#### Acceptance Criteria

1. WHEN Admin 请求 `GET /api/export`, THE Export_Endpoint SHALL 返回 HTTP 200 与 `format` 为 `beacon.export`、`version` 为 1、含 `exportedAt` 毫秒时间戳与 `data` 负载的 JSON 备份包。
2. WHERE 查询参数 `scope` 为 `full` 或缺省, THE Export_Endpoint SHALL 在 `data` 中返回 pages、groups、links、engines、settings 五部分;WHERE `scope` 为 `tree`, THE Export_Endpoint SHALL 仅返回 pages、groups、links 三部分。
3. THE Export_Endpoint SHALL 从导出的 settings 中排除 `admin_password_hash` 与 `admin_password_salt`,并且 SHALL 不导出 `sessions`、`login_attempts`、`css_revisions` 三张表的任何行。
4. THE Export_Endpoint SHALL 排除 slug 以 `tmp-import-` 开头的页面及其下属分组与链接。
5. THE Export_Endpoint SHALL 按 Position_Field 升序返回 pages、groups、links、engines 各集合,并将 `isPrivate`、`collapsed`、`isDefault` 以 JSON 布尔值而非 0/1 整数输出。
6. THE Import_Service SHALL 在任何写操作之前完成全部只读预检:实体数量软帽、settings 键与值校验、分组与链接的引用完整性、包内 slug 唯一性、`engines` 切片至少一条记录。
7. IF 任一预检未通过, THEN THE Import_Service SHALL 返回 HTTP 400 与 `VALIDATION_FAILED`,并保持数据库内容与请求前完全一致。
8. WHEN Admin 请求 `POST /api/import` 且 `strategy` 为 `merge`, THE Import_Service SHALL 按 slug 匹配页面、按(页面, 名称)匹配分组、按(分组, URL)匹配链接,命中者复用既有记录、未命中者新建,并返回 HTTP 200 与各实体写入计数。
9. WHEN Admin 请求 `POST /api/import` 且 `strategy` 为 `replace`, THE Import_Service SHALL 构建一份有序语句计划,其顺序为删除既有 links、删除既有 groups、删除既有 pages、插入包内 pages、插入包内 groups、插入包内 links;WHERE 该计划不超过 50 条语句, THE Import_Service SHALL 以单个 `db.batch` 提交整份计划,使删除与插入同批生效并全部成功或全部不生效;WHERE 该计划超过 50 条语句, THE Import_Service SHALL 按每块不超过 50 条语句的有序分块依次提交,并使全部删除语句排在任何插入语句之前;THE Import_Service SHALL 不为释放页面 slug 唯一约束而把既有 slug 改写为 `tmp-import-{nonce}-{id}` 暂存值,因为删除先于插入使该约束不会瞬时冲突。
10. IF `strategy` 为 `replace` 而请求体缺少 `confirmReplace: true`, THEN THE Import_Service SHALL 返回 HTTP 400 与 `VALIDATION_FAILED`,并保持数据库内容不变。
11. THE Import_Service SHALL 仅把包内实体 `id` 当作包内引用图使用,落库时重新映射为数据库自增主键,不将包内 id 写入主键列。
12. THE Import_Service SHALL 将单次导入的实体数量上限设为 pages 40、groups 120、links 600、engines 32,任一实体超限即返回 HTTP 400 与 `VALIDATION_FAILED`。
13. WHERE 导入请求体超过 1MB, THE API_Server SHALL 依据 Requirement 29 AC3 返回 HTTP 413;该硬门闸与 AC12 的软帽相互独立,任一命中即拒绝。
14. THE Import_Service SHALL 仅接受 `settings` 中属于可写键集合且通过对应值 schema 的条目,并且 SHALL 忽略未知键与服务端专属密码键。
15. IF 请求方为 Guest_Visitor, THEN THE Export_Endpoint 与 Import_Service SHALL 均返回 HTTP 401 并保持数据库内容不变。
16. IF 导入在写阶段中途失败, THEN THE Import_Service SHALL 使数据库最多停留在「包内新树的部分写入」状态(极端情形下为空树),不产生旧树与新树并存的双份数据,也不留下任何 `tmp-import-*` 暂存记录,并使重试同一次 `replace` 导入足以把数据库修复为包内完整新树;WHERE 该失败发生在以单个 `db.batch` 提交的计划上, THE Import_Service SHALL 使数据库内容与请求前完全一致;WHERE 数据库中仍存在历史遗留的 `tmp-import-*` 页面(由旧版本暂存式 replace 被中断或由手工创建 slug 产生), THE Beacon_System SHALL 在渲染站点的全部读路径(含 Bootstrap_Endpoint 与 Export_Endpoint)过滤该页面及其下属分组与链接,并在下一次成功的 `replace` 导入中随旧树一并删除。
17. THE Import_Service SHALL 通过 `db.batch([...])` 提交全部写入,单批语句数不超过 50 条,并且 SHALL 不使用交互式事务。
18. WHEN 一次导入返回 HTTP 200, THE Web_App SHALL 使 Bootstrap_Endpoint 查询失效并重新拉取,不对导航树做乐观更新。
19. WHEN Admin 在设置面板触发导出, THE Web_App SHALL 以 `beacon-export-YYYYMMDD.json` 为文件名下载该备份包。

**说明**:AC9 与 AC16 描述的单批原子计划取代了 `docs/design/2026-07-27-beacon-experience-v2.md` §D.4.1 的 KD-14 暂存式 replace(改写 slug 后再插入再删除),理由与取代关系见 design.md §4.2.1;实现见 `apps/server/src/routes/import.ts` 顶部的原子边界注释与 `runDestructivePlan`,遗留 `tmp-import-*` 的读路径过滤见 `apps/server/src/lib/tmp-import.ts`。

### Requirement 35: 壁纸与背景层

**User Story:** As a 站长, I want 用纯色、渐变或图片自定义背景, so that 起始页的观感能贴合自己的偏好而不牺牲可读性。

#### Acceptance Criteria

1. THE Shared_Contract SHALL 将 Wallpaper_Config 限定为 `mode` 取 `none`、`solid`、`gradient`、`image-url` 之一的严格对象,或 `null`,并拒绝对象中出现未声明字段。
2. WHERE `mode` 为 `solid`, THE Shared_Contract SHALL 要求 `color` 存在;WHERE `mode` 为 `gradient`, THE Shared_Contract SHALL 要求 `color` 与 `color2` 同时存在;WHERE `mode` 为 `image-url`, THE Shared_Contract SHALL 要求 `imageUrl` 存在。
3. IF 必填字段缺失, THEN THE API_Server SHALL 返回 HTTP 400 与字段级 `issues`,并且 SHALL 不写入该设置键。
4. THE Shared_Contract SHALL 将壁纸颜色限定为 `#rgb`、`#rrggbb`、`rgb()`、`rgba()` 四种写法且长度不超过 64 字符,不接受 `hsl()`、`url()` 与分号。
5. THE Shared_Contract SHALL 将 `imageUrl` 限定为长度不超过 2048 的绝对 `https` URL,并拒绝 `data:`、`javascript:`、`http:` 与协议相对地址。
6. WHERE 读取到的 `settings.wallpaper` 为旧版裸字符串, THE Shared_Contract SHALL 把合法 https 字符串归一化为 `image-url` 配置(`dim` 取 0.35、`ambient` 取真),其余情形归一化为 `{ mode: "none" }`。
7. WHEN Wallpaper_Config 发生变更, THE Web_App SHALL 先移除 Backdrop_Layer 上全部壁纸 CSS 变量,再仅写入当前模式所需的变量,使模式切换不残留上一模式的取值。
8. THE Web_App SHALL 将当前模式与环境光开关写为 Backdrop_Layer 根节点的 `data-wallpaper-mode` 与 `data-ambient` 属性。
9. THE Web_App SHALL 在把 `imageUrl` 写入 CSS 时对反斜杠、双引号、换行与右括号转义,使壁纸取值无法逃出 `url("...")` 声明。
10. WHILE 请求方为 Guest_Visitor, THE Bootstrap_Endpoint SHALL 依据 Requirement 6 AC4 向访客返回 `wallpaper` 键。
11. THE Settings_Panel SHALL 提供壁纸分区,可切换四种模式、编辑对应参数与环境光开关,并通过 `PUT /api/settings` 持久化。
12. WHILE Wallpaper_Config 为默认值 `{ mode: "none" }`, THE Web_App SHALL 不因壁纸系统发起任何图片网络请求。
