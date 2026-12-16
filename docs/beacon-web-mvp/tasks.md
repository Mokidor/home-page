# 实施计划 · Beacon Web MVP

## 概述

实现语言为 TypeScript(design.md 全部代码示例均为 TypeScript,无需再选语言)。任务顺序遵循依赖方向 `packages/shared` 至 `packages/db` 至 `apps/server`,前端 `apps/web` 依赖 `packages/shared`。测试任务紧跟其实现任务,属性测试统一使用 `fast-check`,每个属性最少 100 次迭代,测试文件内以注释 `// Feature: beacon-web-mvp, Property N: <属性标题>` 标注对应设计属性。单元测试与集成测试统一使用 Vitest 的 `--run` 单次执行模式。

纯文档任务(`PLAN.md`、`ASSETS.md`)与配置任务(`wrangler.jsonc`、CI 配置)不使用属性测试。

## 任务

- [x] 1. Monorepo 脚手架与工程基线
  - [x] 1.1 建立仓库根配置
    - 创建 `pnpm-workspace.yaml`,声明 `apps/*` 与 `packages/*` 两个匹配模式
    - 创建 `tsconfig.base.json`,启用 `strict: true`、`moduleResolution: bundler`、`target: ES2022`
    - 创建根 `package.json`:`scripts` 含 `dev`、`build`、`typecheck`、`lint:rules`、`test`、`db:generate`、`db:migrate`;`engines.node >= 20`;`packageManager` 固定 pnpm 版本
    - 创建 `.env.example`(`AUTH_PEPPER`、`DATABASE_URL`、`PORT`)与 `.gitignore`(保留 `pnpm-lock.yaml` 入库)
    - 设计参考:§2 代码库结构
    - _Requirements: 1.2, 1.5, 1.6, 1.7, 1.8, 32.5, 32.6_

  - [x] 1.2 建立四个工作区包骨架与依赖版本锁定
    - 为 `packages/shared`、`packages/db`、`apps/server`、`apps/web` 各创建 `package.json` 与 `tsconfig.json`(均 `extends` 根 `tsconfig.base.json`)
    - 包间引用使用 `workspace:*` 协议;`apps/web` 不声明对 `packages/db` 的依赖
    - 精确锁定 `drizzle-orm@0.45.x`、`drizzle-kit@0.31.x`;范围锁定 `hono@4.12.x`、`@hono/node-server@2.x`、`react@19.2.x`、`react-dom@19.2.x`、`vite@8.x`、`@dnd-kit/core@6.x`、`@dnd-kit/sortable@10.x`
    - 各包 `scripts` 提供 `typecheck` 与 `build`,使单包构建失败不阻断其余包产物
    - 设计参考:§0 依赖方向、§2 代码库结构
    - _Requirements: 1.1, 1.3, 1.4, 1.9, 32.1, 32.2, 32.3, 32.4_

  - [x] 1.3 实现 `pnpm lint:rules` 静态检查脚本
    - 创建 `scripts/lint-rules.ts`:全文匹配 `db.transaction(` 文本(含注释与文档文件),命中则输出违规文件路径并以非 0 退出码结束
    - 同一脚本扫描 emoji 码位区间与装饰性 Unicode 符号(箭头、几何图形符号),命中则输出文件路径与行号并以非 0 退出码结束
    - 在根 `package.json` 注册 `lint:rules` 脚本
    - 设计参考:§4.2 批量写铁律、§12 约束核对表
    - _Requirements: 4.3, 22.4, 31.5_

  - [x]* 1.4 为静态检查脚本编写属性测试
    - **Property 7: `db.transaction(` 文本检测**
    - **Property 56: 禁用 emoji 与装饰性 Unicode 检测**
    - 使用 fast-check 生成任意行号与任意上下文包裹的违规片段,断言路径/行号输出与非 0 退出码
    - **Validates: Requirements 4.3, 22.4, 31.5**

- [x] 2. packages/shared 共享校验契约
  - [x] 2.1 实现错误码与统一错误体类型
    - 创建 `packages/shared/src/errors.ts`:`ErrorCode` 常量对象(15 个错误码)与 `ApiError` 接口(`error`、`code`、可选 `issues`)
    - 设计参考:§8.1 统一错误体与错误码
    - _Requirements: 29.4_

  - [x] 2.2 实现按实体分文件的 zod schema 与类型导出
    - 创建 `schemas/page.schema.ts`、`group.schema.ts`、`link.schema.ts`、`engine.schema.ts`、`settings.schema.ts`、`auth.schema.ts`、`reorder.schema.ts`,各文件导出创建/更新请求体与响应体 schema
    - `link.url` 限定为 `http`/`https` 合法绝对 URL;`engine.urlTemplate` 限定为含 `{q}` 的 `http`/`https` URL;`link.size` 限定 `1x`/`2x`;`link.iconType` 限定 `favicon`/`lucide`/`custom`;`group.icon` 限定 Lucide 图标名字符串
    - `settings.schema.ts` 声明全部合法设置键(访客白名单现为 8 键,含 `wallpaper`)
    - 创建 `types/index.ts` 以 `z.infer` 推导并重导出类型,`src/index.ts` 汇总导出 schema、类型与 errors
    - 设计参考:§2 代码库结构、§3.4 前端 API 层
    - _Requirements: 5.1, 5.2, 5.5, 5.6, 5.7, 12.6_

  - [x]* 2.3 为共享 schema 编写属性测试
    - **Property 9: link.url 协议限定**
    - **Property 10: engine.urlTemplate 占位符校验**
    - **Property 11: 枚举字段取值限定**
    - fast-check 生成任意字符串与任意 URL 变体,断言接受集与拒绝集的当且仅当关系
    - **Validates: Requirements 5.5, 5.6, 5.7**

- [x] 3. packages/db 数据层
  - [x] 3.1 定义八张表的 Drizzle schema
    - 创建 `packages/db/src/schema.ts`:`pages`、`groups`、`links`、`engines`、`settings`、`css_revisions`、`sessions`、`login_attempts`
    - `groups.page_id` 与 `links.group_id` 声明 `onDelete: "cascade"`;`pages.slug` 与 `engines.bang` 声明唯一约束;`created_at`/`updated_at` 为 Unix 毫秒整数
    - 创建 `drizzle.config.ts`(SQLite 方言,`out: "./migrations"`)与 `src/index.ts`(导出 schema、helpers、`DrizzleDB` 统一类型)
    - 设计参考:§5 数据模型
    - _Requirements: 3.1, 3.2, 3.3, 3.9_

  - [x] 3.2 生成初始 SQL 迁移文件
    - 执行 `pnpm db:generate`(drizzle-kit)输出 `packages/db/migrations/0000_init.sql`
    - 校验生成的 SQL 含级联外键与唯一索引定义,提交迁移文件入库
    - 设计参考:§4.6 迁移执行器设计
    - _Requirements: 3.4_

  - [x] 3.3 实现稀疏 position 计算纯函数
    - 创建 `packages/db/src/helpers/position.ts`:`POSITION_STEP`、`REBALANCE_THRESHOLD`、`nextPosition`、`computeDropPosition`、`rebalance`、`crossParentMove`
    - 设计参考:§4.1 稀疏 Position 与重排算法
    - _Requirements: 15.1, 15.2, 15.3, 15.7_

  - [x]* 3.4 为 position 辅助函数编写属性测试
    - **Property 1: 新建记录位置步长分配**
    - **Property 2: 稀疏排序中值计算**
    - **Property 3: 排序耗尽触发重排**
    - fast-check 生成任意 position 集合(含空集、相邻差值 0/1/大间隙),断言中值严格落在区间内、重排后相对顺序不变且步长为 1024 整数倍
    - **Validates: Requirements 15.1, 15.2, 15.3**

  - [x] 3.5 实现绑定参数分块工具
    - 创建 `packages/db/src/helpers/chunk.ts`:`MAX_BOUND_PARAMS = 100`、`chunkByParamLimit(items, paramsPerItem, limit)`
    - 设计参考:§4.2 chunk 工具
    - _Requirements: 4.4, 4.5, 15.6_

  - [x]* 3.6 为分块工具编写属性测试
    - **Property 6: 绑定参数分块切分**
    - fast-check 生成任意条目数 N 与任意每条参数数,断言每块参数总数不超过 100 且拼接后不重不漏、顺序一致
    - **Validates: Requirements 4.5, 15.6**

  - [x] 3.7 实现程序化迁移入口与初始数据播种
    - 创建 `packages/db/src/migrate.ts`,仅导出 `migrate(db): Promise<void>`,内部读取 `packages/db/migrations`
    - 创建 `packages/db/src/seed.ts`:库为空时写入 4 个内置引擎(Google、Bing、百度、DuckDuckGo)、1 个默认页面、2 个默认分组(`Cloud`、`Daily`)与各 4 条默认书签链接、`schema_version` 设置键,写入统一走 `db.batch([...])`,链接多行 insert 按 `chunkByParamLimit` 切分
    - 启动时设置 `PRAGMA foreign_keys=ON`
    - 设计参考:§4.6 迁移互斥、§5 数据模型
    - _Requirements: 3.5, 3.7, 3.8, 3.10, 3.11_

  - [x]* 3.8 为迁移与播种编写单元测试
    - 使用 libsql 内存库(`file::memory:`)执行 `migrate()` 后断言八张表存在、唯一索引生效、外键级联生效
    - 断言 `seed()` 幂等:重复执行不产生重复引擎/页面/分组/链接;断言默认链接数量与归属分组、每批语句数 ≤ 50、单语句绑定参数 ≤ 100
    - 断言 `packages/db/src/migrate.ts` 不被 `worker.ts` 引用(源码引用扫描)
    - _Requirements: 3.5, 3.8, 3.10, 3.11_

- [x] 4. 检查点 - 数据层与共享契约
  - 确保所有测试通过,如有疑问询问用户。

- [x] 5. 服务端 lib 与中间件
  - [x] 5.1 实现密码哈希与常时比较
    - 创建 `apps/server/src/lib/crypto.ts`:`hashPassword`(HMAC-SHA256 pepper 前置 + PBKDF2-SHA256 100000 次 + 16 字节随机盐)、`verifyPassword`、`constantTimeEqual`、`sha256`、`toHex`
    - 仅使用 WebCrypto,不引入 `node:crypto`
    - 设计参考:§4.3 认证:哈希、会话、常时比较
    - _Requirements: 8.1, 8.2, 8.9, 2.2_

  - [x]* 5.2 为 crypto 模块编写属性测试
    - **Property 21: 密码哈希校验往返**
    - **Property 26: 常时比较正确性**
    - fast-check 生成任意密码字符串对与任意等长/不等长字节串,断言往返为真、异密码为假、逐字节相等判定正确
    - **Validates: Requirements 8.1, 8.2, 8.9**

  - [x] 5.3 实现会话创建、解析与滑动续期
    - 创建 `apps/server/src/lib/session.ts`:`createSession`(32 字节随机 token,仅存 SHA-256 摘要与过期时间)、`resolveSession`(剩余不足 15 天则续期至 30 天)、`destroySession`(删除失败静默容错)
    - 实现 Cookie 下发辅助函数,固定属性 `HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=2592000`,登出使用 `Max-Age=0`
    - 所有写操作走 `db.batch([...])`
    - 设计参考:§4.3 会话
    - _Requirements: 8.3, 8.4, 8.5, 8.6, 8.8_

  - [x]* 5.4 为会话模块编写属性测试
    - **Property 22: 会话 token 摘要存储**
    - **Property 23: 会话滑动续期阈值**
    - **Property 25: 失效会话视为访客**
    - fast-check 生成任意剩余有效期与任意不存在/已过期 token,使用 libsql 内存库与可注入时钟断言续期边界与访客等价性
    - **Validates: Requirements 8.3, 8.5, 8.8**

  - [x] 5.5 实现登录限速与来源 IP 解析
    - 创建 `apps/server/src/lib/rate-limit.ts`:`lockoutSeconds(failCount)`(小于 5 返回 0,否则 `min(60 × 2^(n-5), 3600)`)、`resolveClientIp(headers)`(`CF-Connecting-IP` 优先,其次 `X-Forwarded-For` 首值,均缺失返回 `unknown`)、`recordLoginFailure`、`clearLoginFailure`(删除失败静默容错)
    - 设计参考:§4.4 登录限速
    - _Requirements: 9.1, 9.2, 9.3, 9.5, 9.6_

  - [x]* 5.6 为限速模块编写属性测试
    - **Property 27: 登录失败计数累加**
    - **Property 28: 限速锁定时长公式**
    - **Property 30: 来源 IP 解析优先级**
    - fast-check 生成任意长度失败序列、任意 `failCount` 取值与两个请求头的存在/缺失组合
    - **Validates: Requirements 9.1, 9.2, 9.3, 9.6**

  - [x] 5.7 实现 ETag 计算与 position 复用出口
    - 创建 `apps/server/src/lib/etag.ts`:`computeBootstrapEtag(payload)`,对键排序后的 JSON 取 SHA-256 并包裹双引号
    - 创建 `apps/server/src/lib/position.ts`,重导出 `packages/db` 的 position 辅助函数
    - 设计参考:§4.5 Bootstrap ETag
    - _Requirements: 6.5_

  - [x]* 5.8 为 ETag 计算编写属性测试
    - **Property 17: ETag 内容确定性**
    - fast-check 生成任意 bootstrap 负载与其变异版本,断言内容相同则 ETag 相同、任意差异则 ETag 不同
    - **Validates: Requirements 6.5**

  - [x] 5.9 实现四个中间件
    - 创建 `middleware/body-limit.ts`(1MB 上限,超限返回 413 与 `PAYLOAD_TOO_LARGE`)
    - 创建 `middleware/error.ts`(统一 `{error, code}`,响应体不含 SQL 文本与堆栈,`console.error` 记录详情)
    - 创建 `middleware/origin.ts`(仅对 POST/PATCH/PUT/DELETE 校验 `Origin` 与服务主机一致,不符返回 403)
    - 创建 `middleware/auth.ts`(session 解析挂载 `c.var.session` + `requireAdmin` 守卫,访客写请求返回 401)
    - 设计参考:§1.2 请求生命周期、§3.3 中间件签名
    - _Requirements: 29.1, 29.2, 29.3, 29.4, 29.6, 10.3, 8.8_

  - [x]* 5.10 为中间件流水线编写属性测试
    - **Property 68: Origin 校验正确性**
    - **Property 69: 请求体大小限制**
    - **Property 70: 统一错误响应结构**
    - **Property 71: 中间件顺序决定的优先级确定性**
    - fast-check 生成任意 Origin 取值、任意请求体大小(含跨越 1MB 边界)与同时违反两项约束的组合,断言 413 优先于 403、错误体字段集合与无 SQL/堆栈特征
    - **Validates: Requirements 29.1, 29.2, 29.3, 29.4, 29.6**

- [x] 6. 服务端应用工厂与路由
  - [x] 6.1 实现 `createApp(deps)` 工厂、路由模块骨架与测试夹具
    - 创建 `apps/server/src/app.ts`:`AppDeps`(`db`、`authPepper`、可注入 `now`),按 body-limit、error、origin、session 顺序注册中间件,再注册九个路由模块
    - 创建 `routes/` 下九个模块文件骨架(`health`、`bootstrap`、`auth`、`pages`、`groups`、`links`、`engines`、`reorder`、`settings`),各导出 `xxxRoutes(deps)` 工厂
    - 实现 `routes/health.ts`:返回 `{status, schemaVersion}`
    - 创建测试夹具:libsql 内存库 + `migrate` + `seed` + `createApp`,供后续集成测试复用
    - `app.ts` 及其子目录仅使用 Web 标准 API
    - 设计参考:§3.1 createApp 工厂、§9.2 API 集成测试
    - _Requirements: 2.1, 2.2, 2.7_

  - [x]* 6.2 为工厂与健康检查编写集成测试
    - 断言 `GET /api/health` 返回 200 且响应体同时含 `status` 与 `schemaVersion`,缺任一字段视为不合法
    - 断言中间件注册顺序与 `app.ts` 未引入运行时专属模块
    - _Requirements: 2.1, 2.2, 2.7_

  - [x] 6.3 实现认证路由
    - `POST /api/auth/setup`:未初始化时接受 10 至 128 字符密码,写入密码哈希与初始 settings(含预设主题与访客模式默认开启),返回 200 与会话 Cookie;长度越界返回 400;已初始化返回 409
    - `POST /api/auth/login`:先查锁定状态(锁定中返回 429 与 `Retry-After` 剩余秒数),校验密码,失败累加计数返回 401,成功清理计数并创建会话
    - `POST /api/auth/logout`:删除会话记录(容错)并下发 `Max-Age=0` Cookie,恒返回 200
    - `GET /api/auth/session`:返回 `{authenticated, initialized, expiresAt}`
    - 设计参考:§4.3、§4.4、§7 API 设计
    - _Requirements: 7.1, 7.3, 7.4, 7.5, 7.8, 8.4, 8.6, 8.7, 9.1, 9.4, 9.5_

  - [x]* 6.4 为认证路由编写属性测试
    - **Property 20: Setup 密码长度校验**
    - **Property 24: 容错删除不影响成功响应**
    - **Property 29: 锁定期间请求拒绝**
    - fast-check 生成任意长度密码字符串、任意删除失败注入与任意 `locked_until` 取值,断言 [10,128] 当且仅当接受、登出恒 200、`Retry-After` 精确等于剩余秒数向上取整
    - **Validates: Requirements 7.3, 7.4, 7.8, 8.6, 9.4, 9.5**

  - [x] 6.5 实现 bootstrap 路由
    - 单请求返回 pages、groups、links、engines、settings 五部分,附加 `authenticated` 与 `initialized`
    - 各集合按 position 升序;访客过滤私有页面树;访客 settings 限定 8 个白名单键(含 `wallpaper`)
    - 计算 ETag 并在 `If-None-Match` 命中时无条件返回 304(短路判断置于访客模式检查之前);访客模式关闭且请求方为访客时返回 401
    - 设计参考:§4.5 Bootstrap ETag 与访客过滤
    - _Requirements: 6.1, 6.2, 6.3, 6.4, 6.5, 6.6, 6.7, 6.8, 6.9, 10.2_

  - [x]* 6.6 为 bootstrap 路由编写属性测试
    - **Property 15: 访客私有内容过滤**
    - **Property 16: 访客设置键子集**
    - **Property 18: 304 优先级规则**
    - **Property 19: 集合排序不变量**
    - **Property 31: 访客模式关闭时的拒绝**
    - fast-check 生成任意公开/私有页面混合数据集、任意 settings 全集、任意会话与访客模式开关组合
    - **Validates: Requirements 6.3, 6.4, 6.6, 6.8, 6.9, 10.2, 16.2**

  - [x] 6.7 实现页面路由
    - `POST /api/pages`:position 取当前最大值加 1024;缺 `slug` 时依据 `name` 生成小写字母数字连字符 slug;slug 冲突返回 409;支持 `isPrivate`
    - `PATCH /api/pages/:id`:仅更新请求体出现的字段并刷新 `updated_at`
    - `DELETE /api/pages/:id`:单次 `db.batch` 内删除页面及其下属分组与链接,返回 204;删除后页面数为 0 时返回 409
    - id 不存在统一返回 404
    - 设计参考:§4.2 三段式写处理器、§7 API 设计
    - _Requirements: 11.1, 11.2, 11.3, 11.4, 11.5, 11.6, 11.7, 11.8, 4.1, 4.2_

  - [x]* 6.8 为页面路由编写属性测试
    - **Property 13: 唯一约束一致性(slug 部分)**
    - **Property 33: slug 生成格式**
    - **Property 35: 404 一致性**
    - fast-check 生成任意 `name` 字符串(含 CJK、符号、空白)与任意不存在的 id,断言 slug 字符集、409 与 404 行为
    - **Validates: Requirements 11.2, 11.3, 11.6**

  - [x] 6.9 实现分组路由
    - `POST /api/groups`:校验 `pageId` 存在(不存在返回 400 与 `PARENT_NOT_FOUND`),position 取该页面内最大值加 1024
    - `PATCH /api/groups/:id`:支持 `name`、`icon`、`collapsed`、`pageId` 的部分更新并持久化折叠状态
    - `DELETE /api/groups/:id`:单次 `db.batch` 内删除分组及其下属链接,返回 204
    - 设计参考:§4.2、§7 API 设计
    - _Requirements: 12.1, 12.2, 12.3, 12.4, 12.5, 4.1, 4.2_

  - [x]* 6.10 为分组路由编写属性测试
    - **Property 34: 部分更新最小改动与持久化**
    - fast-check 生成任意允许字段子集组合,断言仅出现字段变化、其余字段原值不变、`updated_at` 严格增大且后续读取一致可见
    - **Validates: Requirements 11.4, 11.7, 12.3, 12.5, 13.3**

  - [x]* 6.11 为级联删除编写属性测试
    - **Property 12: 级联删除完整性**
    - fast-check 生成任意规模的页面/分组/链接树,断言删除父级后全部子级不可查询,且删除在单次 `db.batch` 调用内完成
    - **Validates: Requirements 3.2, 11.5, 12.4**

  - [x] 6.12 实现链接路由
    - `POST /api/links`:`groupId` 存在性校验前置于其余字段 schema 校验,不存在立即返回 400;position 取该分组内最大值加 1024
    - `PATCH /api/links/:id`:支持 `title`、`url`、`description`、`iconType`、`iconValue`、`accent`、`size`、`groupId` 的部分更新
    - `DELETE /api/links/:id`:返回 204
    - 请求体统一使用 Shared_Contract schema 校验,失败返回 400 与字段级 `issues`
    - 设计参考:§4.2、§8.2 状态码映射
    - _Requirements: 13.1, 13.2, 13.3, 13.4, 5.3, 5.4, 3.9_

  - [x]* 6.13 为链接路由编写属性测试
    - **Property 8: 写请求体 Schema 校验总相关性**
    - **Property 14: 时间戳字段不变量**
    - **Property 36: 父级外键前置校验顺序**
    - fast-check 生成任意合法/非法请求体与任意不存在的 `groupId` 搭配非法其余字段,断言 400 与 `issues` 结构、时间戳落在操作时间邻域、父级校验优先
    - **Validates: Requirements 5.3, 5.4, 13.2, 3.9**

  - [x] 6.14 实现搜索引擎路由
    - `POST /api/engines`:创建并返回 201;`bang` 冲突返回 409
    - `PATCH /api/engines/:id`:`isDefault` 置真时在单次 `db.batch` 内将其余引擎置 0
    - `DELETE /api/engines/:id`:返回 204;删除后引擎数为 0 时返回 409;删除的是默认引擎且仍有其他引擎时,在同一 `db.batch` 内将 position 最小者置为默认
    - 设计参考:§4.2、§7 API 设计
    - _Requirements: 14.1, 14.2, 14.3, 14.4, 14.5, 14.6, 4.1_

  - [x]* 6.15 为引擎路由编写属性测试
    - **Property 13: 唯一约束一致性(bang 部分)**
    - **Property 37: 默认引擎唯一性维护**
    - fast-check 生成任意引擎集合与任意默认位设置/删除操作序列,断言操作后恰好一个默认引擎且归属符合规则
    - **Validates: Requirements 14.2, 14.3, 14.6**

  - [x] 6.16 实现批量重排路由
    - `PATCH /api/reorder`:接受 `{kind, items:[{id, position, parentId}]}`,`kind` 支持 `pages`/`groups`/`links`/`engines`
    - 使用 `chunkByParamLimit` 按 100 参数上限切分,每块一次 `db.batch`;`parentId` 与当前父级不同时同步更新外键字段
    - 返回 200 与更新条目数
    - 设计参考:§4.1 Reorder_Service 伪码、§4.2
    - _Requirements: 15.4, 15.5, 15.6, 15.7, 4.1, 4.5_

  - [x]* 6.17 为重排路由编写属性测试
    - **Property 4: 重排请求批量原子性**
    - **Property 5: 跨父级移动同步外键**
    - fast-check 生成任意条目列表(含超过 100 参数需切分的规模)与任意跨父级组合,断言全部条目落位与外键精确更新
    - **Validates: Requirements 15.4, 15.6, 15.7, 21.2**

  - [x] 6.18 实现设置路由
    - `GET /api/settings`:管理员返回全集,访客限定 8 个白名单键(含 `wallpaper`)
    - `PUT /api/settings`:单次 `db.batch` 写入全部键并返回写入后集合;含未声明键时整体拒绝返回 400,响应体含未知键名与当前 settings 数据
    - 设置值以 JSON 文本存储在 `settings.value`
    - 设计参考:§4.5 白名单、§8.2 状态码映射
    - _Requirements: 16.1, 16.2, 16.3, 16.4, 16.5, 10.1_

  - [x]* 6.19 为设置路由编写属性测试
    - **Property 40: settings 读写往返**
    - **Property 41: settings 未知键整体拒绝**
    - fast-check 生成任意合法键值对集合与掺入任意未知键的请求体,断言往返语义等价、未知键场景下无任何键被写入
    - **Validates: Requirements 10.1, 16.3, 16.4, 16.5**

  - [x]* 6.20 为访客写操作授权编写属性测试
    - **Property 32: 访客写操作拒绝与数据不变**
    - fast-check 生成任意写方法与任意资源路径组合,断言恒返回 401 且请求前后数据库内容完全一致
    - **Validates: Requirements 10.3**

- [x] 7. 检查点 - 后端 API 完整
  - 确保所有测试通过,如有疑问询问用户。

- [x] 8. 双运行时入口
  - [x] 8.1 实现 Cloudflare Workers 入口与 wrangler 配置
    - 创建 `apps/server/src/worker.ts`:`drizzle-orm/d1` 基于 `env.DB` 构造实例并注入 `createApp`,不导入 `migrate.ts`
    - 创建 `wrangler.jsonc`:`migrations_dir` 指向 `packages/db/migrations`,配置 Static Assets 托管 `apps/web/dist`,声明 D1 绑定与 `AUTH_PEPPER`
    - 迁移仅由 `wrangler d1 migrations apply` 驱动,失败即以非 0 退出码终止部署流程,无程序化回退分支(配置任务,不使用属性测试)
    - 设计参考:§3.2 运行时入口、§4.6 迁移互斥
    - _Requirements: 2.3, 2.6, 3.6, 3.12_

  - [x] 8.2 实现 Node 入口
    - 创建 `apps/server/src/node.ts`:缺失 `AUTH_PEPPER` 时以非 0 退出码终止进程;`drizzle-orm/libsql` 基于 `DATABASE_URL` 构造实例
    - 监听端口之前 `await migrate(db)` 并执行 seed;通过 `@hono/node-server` 在 `PORT`(默认 8080)监听;`serveStatic` 托管前端产物
    - 运行时专属 API 仅出现在本文件
    - 设计参考:§3.2 运行时入口
    - _Requirements: 2.4, 2.5, 2.6, 2.8, 3.7, 29.5_

  - [x]* 8.3 为 Node 入口编写冒烟集成测试
    - 以临时文件库启动进程级测试:断言迁移在监听前完成、`GET /api/health` 可达、缺失 `AUTH_PEPPER` 时进程以非 0 退出码退出
    - _Requirements: 2.5, 2.8, 29.5_

- [x] 9. 前端基础设施
  - [x] 9.1 建立 Vite 应用骨架与路由
    - 创建 `apps/web/vite.config.ts`、`index.html`、`src/main.tsx`(`QueryClientProvider`)、`src/App.tsx`(`.hp-shell` 单屏 Grid 外壳与背景层容器)
    - 创建 `routes/PageRoute.tsx`(`/p/:slug`)、`routes/SetupRoute.tsx`、`routes/NotFoundRedirect.tsx` 并接入前端路由
    - 设计参考:§1.3 前端数据流、§6.4 布局方案
    - _Requirements: 1.6, 17.5, 30.3_

  - [x] 9.2 实现 API 客户端与 bootstrap query
    - 创建 `api/client.ts`:fetch 封装,携带 `credentials`,解析 `{error, code, issues}` 错误体
    - 创建 `api/queries.ts`:`BOOTSTRAP_KEY` 与 `useBootstrapQuery`(`staleTime` 30 秒),首屏仅此一个数据请求
    - 设计参考:§3.4 前端 API 层
    - _Requirements: 6.1, 30.3_

  - [x] 9.3 实现极薄 UI store 与媒体查询 hook
    - 创建 `hooks/useUiStore.ts`(zustand:`editMode`、`activePageSlug`、`selectedEngineId`,不持有服务端数据副本)
    - 创建 `hooks/useMediaQuery.ts`
    - 设计参考:§3.5 极薄 UI Store
    - _Requirements: 17.9, 21.6_

  - [x]* 9.4 为 API 客户端与 store 编写单元测试
    - 断言错误体解析、凭证携带、query key 稳定性与 store 状态迁移
    - _Requirements: 6.1, 30.3_

- [x] 10. 主题系统
  - [x] 10.1 定义主题契约常量与 token 类型
    - 创建 `theme/contract.ts`:12 类元素的 `.hp-*` 语义类名常量表与 10 个 `--hp-*` 变量名常量表
    - 创建 `theme/tokens.ts`:`ThemeTokens` 类型与默认值
    - 设计参考:§4.7 主题契约常量
    - _Requirements: 24.6, 24.7_

  - [x] 10.2 实现主题三层注入引擎
    - 创建 `theme/engine.ts`:`ensureStyleNodes` 按 `#hp-tokens`、`#hp-preset`、`#hp-user` 顺序创建节点;`tokensToCss`;`applyThemeState` 仅替换内容变化的节点
    - `color_scheme` 为 `auto` 时监听 `prefers-color-scheme` 的 `change` 事件并始终以系统偏好覆盖默认变体
    - 设计参考:§4.7 主题三层注入引擎、§6.3
    - _Requirements: 24.1, 24.2, 24.3, 24.4, 24.5, 25.6_

  - [x]* 10.3 为主题引擎编写属性测试
    - **Property 57: Token 变量 CSS 生成**
    - **Property 58: 仅更新变化节点的 diff 策略**
    - **Property 60: auto 配色始终跟随系统偏好**
    - fast-check 生成任意 token 映射与任意状态转换对,断言声明一一对应、未变化节点字节级不变、auto 恒跟随系统偏好
    - **Validates: Requirements 24.2, 24.5, 25.6**

  - [x] 10.4 实现预设注册与 Aperture 主题
    - 创建 `theme/presets/registry.ts`:`PresetRegistry` 与 `register`/`get`/`list`,注册 Aperture 并为 Signal、Ledger 登记占位元数据
    - 创建 `theme/presets/aperture.css`:dark 与 dark 为默认变体、light 变体 token 值按 §6.3 表落地;`backdrop-filter: blur(16px)` 仅作用于卡片层;`.hp-backdrop` 径向渐变不透明度不超过 0.15 且 60 秒周期漂移
    - 创建 `signal.placeholder.ts`、`ledger.placeholder.ts`(空样式 + 元数据)
    - 设计参考:§4.7 registry、§6.3 Token 表、§6.5 背景渐变
    - _Requirements: 24.8, 25.1, 25.2, 25.3, 25.4, 25.5_

  - [x]* 10.5 为对比度计算编写属性测试
    - **Property 61: 对比度计算正确性**
    - fast-check 生成任意 sRGB 前景/背景色对断言公式一致性,并对 Aperture dark 与 light 已定义色对断言正文不低于 7:1、muted 不低于 4.6:1
    - **Validates: Requirements 25.7**

  - [x] 10.6 自托管字体与基础样式
    - 将 Space Grotesk 与 Inter 可变字重 woff2 放入 `apps/web/public/fonts`,总体积控制在 200KB 以内
    - 创建 `styles/base.css`:reset、`@font-face`(`font-display: swap`)、中文系统字体栈(`-apple-system`、`PingFang SC`、`HarmonyOS Sans SC`、`MiSans`、`Microsoft YaHei UI`、`Microsoft YaHei`、`Noto Sans CJK SC`、`sans-serif`)
    - 实现字体文件缺失检测:回落系统字体栈并在控制台输出含缺失文件路径的警告
    - 设计参考:§6.6 素材表
    - _Requirements: 26.1, 26.2, 26.3, 26.4, 26.5_

  - [x]* 10.7 为字体回退警告编写属性测试
    - **Property 62: 缺失字体回退警告路径**
    - fast-check 生成任意缺失路径字符串,断言警告消息包含该精确路径且渲染回落到系统字体栈
    - 覆盖位置:`apps/web/src/lib/fonts.test.ts`(7 用例,其中 3 条 `fc.assert` 属性:HEAD 非 OK、fetch reject、缺失文件仍回落系统字体栈),对应生产辅助函数 `apps/web/src/lib/fonts.ts`
    - **Validates: Requirements 26.5**

  - [x] 10.8 编写 ASSETS.md 素材登记
    - 登记每个字体文件的路径、来源 URL、许可名称、作者与用途及实际字节大小
    - 登记程序化噪点与渐变为自生成、无需外部许可
    - 纯文档任务,不使用属性测试
    - 设计参考:§6.6 素材表
    - _Requirements: 26.6, 26.7_

- [x] 11. 检查点 - 前端骨架与主题
  - 确保所有测试通过,如有疑问询问用户。

- [x] 12. 核心 UI
  - [x] 12.1 实现时钟与问候
    - 创建 `lib/format-time.ts`:时钟格式化与四时段问候映射(05:00-11:59、12:00-17:59、18:00-22:59、23:00-04:59)纯函数
    - 创建 `features/clock/Clock.tsx`:每秒更新显示值,套用 `.hp-clock` 类名
    - 设计参考:§6.4 布局方案
    - _Requirements: 17.1, 17.2_

  - [x]* 12.2 为时间格式化编写属性测试
    - **Property 42: 问候语分段映射**
    - **Property 43: 时钟格式化**
    - fast-check 生成任意时间点(覆盖跨午夜区间与边界分钟),断言区间唯一归属与时分显示精确对应
    - **Validates: Requirements 17.1, 17.2**

  - [x] 12.3 实现页面 Tab 与滑动下划线
    - 创建 `features/tabs/PageTabs.tsx`:一行文字标签、细线下划线标识活动 Tab,切换时 300ms 与 `--hp-ease` 位移
    - 切换更新地址为 `/p/:slug` 且不整页刷新;直接访问已存在 slug 渲染对应页面;slug 不存在时渲染 position 最小页面并显示提示
    - 切换完成后卡片入场 stagger 步进 20ms,参与数量上限 12 张
    - 创建 `styles/layout.css`:单屏 Grid 构图与小于 768px 时的 Tab 横向滚动、搜索场吸顶、2 列网格
    - 设计参考:§6.4 布局方案、§6.2 动效系统
    - _Requirements: 17.3, 17.4, 17.5, 17.6, 17.7, 17.8, 17.9_

  - [x]* 12.4 为页面 Tab 编写属性测试
    - **Property 44: slug 路由映射**
    - **Property 45: Stagger 入场数量封顶**
    - fast-check 生成任意页面集合与任意卡片数量 N,断言 slug 精确匹配与参与 stagger 数量恒为 `min(N, 12)`
    - 覆盖位置:Property 44 由 `apps/web/src/routes/page-route.test.tsx` 覆盖(2 条 `fc.assert`:精确 slug 命中、未知 slug 回落 position 最小页并告警);Property 45 由 `apps/web/src/lib/stagger.test.ts` 覆盖(2 条 `fc.assert`:纯函数封顶与真实渲染 DOM 计数);`page-tabs.test.tsx` 保留为示例式单元测试
    - **Validates: Requirements 17.6, 17.8**

  - [x] 12.5 实现搜索场与引擎切换
    - 创建 `features/search/bang.ts`:bang 解析纯函数(匹配 `!<bang> <文本>` 时返回对应引擎与剩余文本,否则返回当前引擎与完整输入)
    - 创建 `features/search/SearchField.tsx`:位于视口黄金分割位置;`Enter` 当前标签页跳转、`Ctrl+Enter`/`Meta+Enter` 新标签页打开;查询经 URL 编码替换 `{q}`
    - 创建 `features/search/EngineSwitcher.tsx`:胶囊控件高亮当前引擎,聚焦态 `Tab` 键循环切换
    - 检索后将引擎标识写入 `localStorage`,加载时校验存在性,不存在则选中默认引擎
    - 聚焦时对其余内容降低饱和度并施加不超过 2% 的缩放后退
    - 设计参考:§6.4 搜索场聚焦景深
    - _Requirements: 18.1, 18.2, 18.3, 18.4, 18.5, 18.6, 18.7, 18.8, 18.9, 18.10_

  - [x]* 12.6 为搜索场编写属性测试
    - **Property 46: 引擎切换循环**
    - **Property 47: 搜索 URL 构造**
    - **Property 48: bang 解析**
    - **Property 49: 引擎选择持久化往返**
    - fast-check 生成任意引擎列表与索引、任意查询字符串与模板、任意 `!` 前缀输入、任意 `localStorage` 标识
    - 覆盖位置:Property 47/48 由 `features/search/bang.test.ts` 覆盖;Property 46 由 `features/search/engine-storage.test.ts`(`(i+1) mod L` 与 L 次按键遍历一轮)加 `features/search/search-field-tab.test.tsx`(真实 `Tab` 键交互)覆盖;Property 49 由 `engine-storage.test.ts` 的 4 条 `fc.assert` 覆盖(存在即选中、不存在回落默认、未写入/不可解析回落、无默认引擎取首项)
    - **Validates: Requirements 18.3, 18.4, 18.6, 18.7, 18.8, 18.9**

  - [x] 12.7 实现分组标题与不对称卡片网格
    - 创建 `lib/favicon.ts`:依据链接 URL 主机名确定性派生图标地址
    - 创建 `features/groups/GroupSection.tsx`:大写、字号不超过 12px、字距不小于 0.08em 的标题与右侧延伸细线,折叠控件切换并通过 `PATCH /api/groups/:id` 持久化,容器设置 `data-group`
    - 创建 `features/cards/LinkCard.tsx`:`1x` 占 1 列跨度、`2x` 占 2 列跨度;悬停 150ms 上移 2px 并提升高光;点击当前标签页跳转、`Ctrl`/`Meta` 点击新标签页;`accent` 映射为 `--hp-card-accent`;favicon 以 `loading="lazy"` 加载,失败回落标题首字符文字占位
    - 创建 `styles/contract.css`:`.hp-*` 结构样式(颜色一律取自变量),页面根容器设置 `data-page`
    - 设计参考:§4.7 契约、§6.4 不对称卡片网格
    - _Requirements: 19.1, 19.2, 19.3, 19.4, 19.5, 19.6, 19.7, 13.5, 13.6, 13.7, 30.5_

  - [x]* 12.8 为卡片与网格编写属性测试
    - **Property 38: favicon 地址派生**
    - **Property 39: accent 变量映射**
    - **Property 50: 卡片尺寸列跨度映射**
    - **Property 51: data 属性映射**
    - fast-check 生成任意合法 URL、任意 accent 字符串、任意 size 取值与任意 slug/标识
    - **Validates: Requirements 13.5, 13.7, 19.2, 19.7**

  - [x] 12.9 实现空状态程序化构图
    - 创建 `features/cards/EmptyState.tsx`:细线网格与径向渐变构成的几何构图 + 引导文案,仅用 CSS 渐变、内联 SVG(`feTurbulence` data-URI)与 Lucide 图标,零外部图片请求
    - 管理员且活动页面无分组时显示「新建分组」控件
    - 文案与图形不含 emoji 及装饰性 Unicode 符号
    - 设计参考:§6.5 背景渐变与噪点
    - _Requirements: 22.1, 22.2, 22.3, 22.4, 30.4_

  - [x]* 12.10 为空状态编写属性测试
    - **Property 55: 空状态零外部图片请求**
    - fast-check 生成任意页面/分组组合下链接数为 0 的情形,拦截网络层断言无 png/jpg/jpeg/webp/gif/avif 请求
    - **Validates: Requirements 22.2, 30.4**

  - [x]* 12.11 为语义类名覆盖编写属性测试
    - **Property 59: 语义类名覆盖完整性**
    - fast-check 生成任意数据集渲染实例,断言 12 类元素 DOM 节点均带有对应 `.hp-*` 类名
    - **Validates: Requirements 24.6**

- [x] 13. 编辑模式与拖拽排序
  - [x] 13.1 实现乐观更新 mutations
    - 创建 `api/mutations.ts`:pages/groups/links/engines/settings/reorder 各自的 mutation,`onMutate` 直接改写 `['bootstrap']` 缓存快照,`onError` 用快照回滚并显示服务端错误消息,`onSuccess` 精确 patch 缓存
    - 设计参考:§3.4 乐观更新模式
    - _Requirements: 20.3, 20.4_

  - [x]* 13.2 为乐观更新与回滚编写属性测试
    - **Property 52: 乐观更新与失败回滚**
    - fast-check 生成任意合法表单数据与任意非 2xx 响应,断言请求发起前界面已呈现乐观结果、失败后状态回到提交前快照并显示服务端消息
    - **Validates: Requirements 20.3, 20.4**

  - [x] 13.3 实现编辑模式开关与三类表单
    - 创建 `features/edit/EditModeToggle.tsx`:管理员时显示于界面右上角;访客时相关控件从 DOM 完全移除
    - 创建 `features/edit/PageForm.tsx`、`GroupForm.tsx`、`LinkForm.tsx`:提交前用 Shared_Contract zod schema 校验并在字段旁显示消息
    - 编辑模式下卡片显示 1px 描边与拖拽手柄,分组与页面显示新增/编辑/删除控件
    - 删除操作显示含目标名称的确认对话框;无对话框打开时按 `Esc` 关闭编辑模式
    - 设计参考:§3.4、§8.1 错误体
    - _Requirements: 20.1, 20.2, 20.5, 20.6, 20.7, 10.4_

  - [x]* 13.4 为编辑表单编写单元测试
    - 覆盖字段级校验消息渲染、删除确认对话框含目标名称、`Esc` 关闭编辑模式、访客态控件不存在于 DOM
    - _Requirements: 20.2, 20.5, 20.6, 20.7, 10.4_

  - [x] 13.5 实现 dnd-kit 拖拽排序
    - 创建 `features/edit/DragSorter.tsx`:`PointerSensor`(4px 激活距离)与 `KeyboardSensor`;支持页面 Tab、分组、链接卡片重排与链接跨分组拖入
    - `onDragEnd` 调用 `computeDropPosition`/`crossParentMove`,需要重排时改用 `rebalance` 计划,统一发起一次 `PATCH /api/reorder`
    - 手柄聚焦后 `Space`/`Enter` 进入键盘拖拽,方向键移动、`Enter` 确认、`Esc` 取消;激活期间通过 `aria-live="polite"` 播报目标序号与同级总数
    - 落位过渡 300ms 与 `--hp-ease`;仅在 `editMode` 为真时通过动态导入加载本模块
    - 设计参考:§4.8 dnd-kit 拖拽设计、§10.1 chunk 划分
    - _Requirements: 21.1, 21.2, 21.3, 21.4, 21.8_

  - [x]* 13.6 为键盘拖拽播报编写属性测试
    - **Property 53: aria-live 位置播报映射**
    - fast-check 生成任意同级总数 N 与任意当前索引 i,断言播报文本中的序号与总数精确对应
    - **Validates: Requirements 21.5**

  - [x] 13.7 实现移动端上移下移兜底
    - 视口小于 768px 且编辑模式开启时,为每个可排序元素渲染带 `aria-label` 的「上移」「下移」按钮
    - 点击与相邻同级元素交换顺序并发起一次 `PATCH /api/reorder`;边界元素点击时顺序保持不变且不报错
    - 设计参考:§4.8 移动端兜底
    - _Requirements: 21.6, 21.7_

  - [x]* 13.8 为上移下移编写属性测试
    - **Property 54: 上移下移边界交换**
    - fast-check 生成任意列表长度 N 与任意索引 i(含 0 与 N-1 边界),断言交换结果与边界不变性
    - **Validates: Requirements 21.7**

- [x] 14. 检查点 - 编辑与排序可用
  - 确保所有测试通过,如有疑问询问用户。

- [x] 15. 认证与设置界面
  - [x] 15.1 实现 Setup 向导
    - 创建 `features/auth/SetupWizard.tsx` 并接入 `routes/SetupRoute.tsx`:未初始化时将访问者重定向至向导
    - 提供密码输入(10 至 128 字符前端校验)、预设主题选择(Aperture、Signal、Ledger,默认 Aperture)、访客模式开关(默认开启)
    - 仅在未初始化路由命中时动态导入本模块
    - 设计参考:§10.1 chunk 划分
    - _Requirements: 7.2, 7.6, 7.7_

  - [x] 15.2 实现登录表单与访客入口
    - 创建 `features/auth/LoginForm.tsx`:提交登录、展示 401 与 429(含剩余锁定秒数)错误消息
    - 访客态在界面右上角显示登录入口,写操作控件从 DOM 完全移除
    - _Requirements: 10.4, 10.5_

  - [x] 15.3 实现设置面板
    - 创建 `features/settings/SettingsPanel.tsx`:覆盖层打开,初始焦点置于面板内第一个可交互元素;焦点限制在面板内部;`Esc` 关闭并将焦点还给设置入口
    - 四个分区:预设主题选择、明暗变体选择、访客模式开关、搜索引擎列表管理;单个分区数据加载失败时其余分区仍可用并在失败位置显示错误提示
    - 修改任一项通过 `PUT /api/settings` 持久化并即时反映;显示当前 `schema_version` 与后端版本信息
    - 使用独立 CSS 作用域,使其样式不受 `#hp-user` 节点内容影响;点击设置入口时动态导入本模块
    - 设计参考:§4.7 三层注入、§10.1 chunk 划分
    - _Requirements: 23.1, 23.2, 23.3, 23.4, 23.5, 23.6, 10.1_

  - [x]* 15.4 为认证与设置界面编写单元测试
    - 覆盖未初始化重定向、Setup 默认值、焦点陷阱与 `Esc` 焦点归还、分区失败降级、设置项即时反映
    - _Requirements: 7.2, 7.6, 7.7, 23.1, 23.2, 23.4_

- [x] 16. 键盘交互、动效与可访问性
  - [x] 16.1 实现全局键盘快捷键
    - 创建 `hooks/useKeyboardShortcuts.ts`:焦点不在文本输入控件时 `/` 聚焦搜索框并阻止字符输入;数字键 1 至 9 切换对应序号页面,序号大于页面总数时保持当前页;搜索场聚焦时 `Esc` 同时清空查询文本与移除焦点(两个动作实现相互独立)
    - _Requirements: 27.1, 27.2, 27.3, 27.4_

  - [x]* 16.2 为键盘快捷键编写属性测试
    - **Property 63: 数字键切页边界映射**
    - **Property 64: Esc 双动作独立性**
    - fast-check 生成任意数字键与任意页面总数组合,以及任意一个动作抛错的注入场景,断言另一动作仍按预期完成
    - **Validates: Requirements 27.2, 27.3, 27.4**

  - [x] 16.3 收敛动效系统与 reduced-motion 降级
    - 全站过渡与动画时长限定为 150ms、300ms、600ms 三档,缓动统一取 `--hp-ease: cubic-bezier(0.16, 1, 0.3, 1)`,禁止组件内硬编码第二套 easing
    - 仅背景渐变漂移为持续性动效;卡片悬停、入场、落位均使用 `transform` 与 `opacity`
    - `prefers-reduced-motion: reduce` 时全局将动画与过渡时长压至 `0.01ms` 并暂停背景漂移
    - 设计参考:§6.2 动效系统
    - _Requirements: 28.1, 28.2, 28.3, 28.4, 28.5_

  - [x]* 16.4 为动效 token 编写属性测试
    - **Property 66: 动效 token 取值域合规**
    - **Property 67: reduced-motion 降级覆盖**
    - fast-check 扫描样式与组件中任意声明的 duration/easing 取值,并在模拟 reduce 偏好下断言实际时长恒为 `0.01ms`、背景漂移停止
    - **Validates: Requirements 28.1, 28.2, 28.4**

  - [x] 16.5 收敛焦点环、Tab 顺序与图标规范
    - 全部交互元素提供取自 `--hp-accent` 的可见焦点环;`Tab` 焦点顺序与视觉顺序一致
    - 全部仅含图标的按钮补齐 `aria-label`;`lucide-react` 为唯一图标来源,`strokeWidth` 统一 1.5,尺寸限定 16/20/24 三档
    - 界面文案、提示与占位文本仅由文字、几何图形与 Lucide 图标构成
    - 设计参考:§6.6 素材表、§12 约束核对表
    - _Requirements: 27.5, 27.6, 27.7, 31.1, 31.2, 31.3, 31.4_

  - [x]* 16.6 为可访问性与图标规范编写属性测试
    - **Property 65: 图标按钮 aria-label 覆盖**
    - **Property 72: 图标规范合规**
    - fast-check 生成任意图标按钮实例与任意 Lucide 图标渲染实例,断言 `aria-label` 非空、`strokeWidth` 恒为 1.5、尺寸属于 {16, 20, 24}
    - **Validates: Requirements 27.7, 31.2, 31.3**

- [x] 17. 性能预算落地
  - [x] 17.1 配置 chunk 划分与动态导入边界
    - 在 `vite.config.ts` 显式配置 `build.rollupOptions.output.manualChunks`:核心 chunk 含 React、TanStack Query、Theme_Engine、Search/Tabs/Cards
    - `@dnd-kit/*` + `DragSorter`、`SettingsPanel`、`SetupWizard` 各拆为独立 chunk,分别在编辑模式开启、点击设置入口、未初始化路由命中时动态导入
    - 设计参考:§10.1 chunk 划分策略
    - _Requirements: 30.1, 30.6_

  - [x] 17.2 输出 gzip 体积报告
    - 在构建流程中输出各产物 gzip 体积报告,并断言核心 JavaScript 产物 gzip 总体积在 150KB 以内
    - _Requirements: 30.1, 30.2_

  - [x]* 17.3 为体积预算编写断言测试
    - 读取构建产物报告,对核心 chunk gzip 体积上限与字体总体积上限做示例式断言
    - _Requirements: 30.1, 26.4_

- [x] 18. workerd 冒烟测试
  - [x] 18.1 配置 workerd 测试环境
    - 接入 `@cloudflare/vitest-pool-workers`,配置 D1 绑定与最小测试夹具(配置任务,不使用属性测试)
    - 设计参考:§9.3 workerd 冒烟测试
    - _Requirements: 2.3_

  - [x]* 18.2 编写 workerd 冒烟用例
    - 最小请求集:`GET /api/health`、`GET /api/bootstrap`、一次写操作与一次 `PATCH /api/reorder`,专门捕获仅在 Workers 环境暴露的问题(误用 `db.transaction()`、`env.DB` 绑定缺失)
    - 已实现于 `apps/server/src/worker.smoke.workerd.test.ts`:`env.DB`/`env.AUTH_PEPPER` 绑定断言、`worker.fetch` 的 `GET /api/health`、`SELF` 的 `GET /api/bootstrap`、setup+login(workerd WebCrypto PBKDF2 路径)、page/group/link 写入与一次 `PATCH /api/reorder`
    - 执行限制:Windows 宿主由 `apps/server/scripts/run-workerd-smoke.mjs` 主动跳过(`@cloudflare/vitest-pool-workers` 在 win32 启动 workerd 时报 `No such module "cloudflare:test-internal"`),真实执行依赖 CI 的 Ubuntu `workerd` job;本地覆盖方式为 `FORCE_WORKERD=1`,源码级隔离另由 `worker.isolation.test.ts` 在默认 vitest 下守住
    - _Requirements: 2.3, 4.1_

- [x] 19. 开发计划文档
  - [x] 19.1 编写 PLAN.md
    - 记录 M0 至 M4 五个里程碑的目标、产出与依赖关系
    - 标注本轮已交付范围条目与推迟到下一轮的条目(CodeMirror CSS 编辑器、CSS 回滚 UI、`?safecss`、Ledger 样式、icon/suggest 代理、命令面板、书签导入、PWA、i18n、CI 发布打磨);导入导出、壁纸与 Signal 样式已在本轮追加交付,须列入已交付一侧
    - 记录两条铁律:批量写统一 `db.batch([...])`;每个物理库仅由单一迁移执行者执行
    - 记录本地开发四步启动命令(安装依赖、执行迁移、启动后端、启动前端)与 `AUTH_PEPPER`、`DATABASE_URL`、`PORT` 三个环境变量的用途与默认值
    - 纯文档任务,不使用属性测试
    - 设计参考:§0 范围、§4.2、§4.6
    - _Requirements: 33.1, 33.2, 33.3, 33.4, 33.5_

- [x] 20. 全量验证收尾
  - 全量门禁已在 Windows 宿主一次性跑通:`typecheck`、`lint:rules`、`test`、`--filter @beacon/web build`、`budget:gzip`、`test:scripts`、`build`(全量)八条命令全部退出码 0
  - 唯一未在本机真实执行的是 workerd 冒烟池:`pnpm --filter @beacon/server test:workerd` 在 win32 由 `apps/server/scripts/run-workerd-smoke.mjs` 主动跳过(`@cloudflare/vitest-pool-workers` 启动 workerd 报 `No such module "cloudflare:test-internal"`),真实执行依赖 CI 的 Ubuntu `workerd` job;源码级隔离由默认 vitest 下的 `worker.isolation.test.ts` 守住
  - [x] 20.1 修复全量校验问题
    - 执行 `pnpm typecheck`、`pnpm build`、`pnpm lint:rules` 并修复全部报错,确认构建可重复执行(产物已存在时不失败)
    - 实测:`typecheck` 四包全绿;`lint:rules` 输出 `lint:rules: ok`;`pnpm build` 在 `apps/web/dist` 已存在的情况下重复执行仍成功(1770 模块,约 150ms 打包)
    - 确认 `apps/web` 不依赖 `packages/db`、`app.ts` 无运行时专属 API、代码库无 `db.transaction(` 与 emoji
    - 静态复核:`apps/web/**` 零 `@beacon/db` 引用;`app.ts` 与 `routes/`、`middleware/`、`lib/` 共 22 个生产文件零 `node:*`/`process.*`/`waitUntil`/`fs` 使用(仅注释提及);`worker.ts` 不引用 `migrate`;生产源码零 `db.transaction(`(仅设计/评审文档与 `scripts/lint-rules.ts` 的拼接检测串)
    - _Requirements: 1.5, 1.6, 1.8, 4.3, 31.5, 2.2, 2.6_

  - [x]* 20.2 跑通全量测试套件
    - 以 `--run` 模式执行全部单元测试、属性测试(每属性最少 100 次迭代)、API 集成测试与 workerd 冒烟测试
    - 实测:`pnpm test` 58 个测试文件、382 个用例全部通过、0 跳过(shared 3/55、db 4/12、server 21/105、web 30/210),整体墙钟约 9s;`pnpm test:scripts` 2 文件 19 用例通过,其中 `report-gzip.test.ts` 三条真实 dist 断言在 build + `budget:gzip` 之后真正执行(未 skip)
    - 迭代数:除 `apps/web/src/features/settings/settings.test.ts`(`numRuns: 20`)与 `packages/shared/src/schemas/wallpaper.schema.test.ts`(`numRuns: 50`)两条非编号辅助属性外,其余属性均使用 fast-check 默认 100 次迭代,仓库内无 `configureGlobal` 下调
    - workerd 冒烟在 win32 主动跳过(见任务 20 说明),真实执行依赖 Ubuntu CI
    - _Requirements: 1.5_

## 备注

- 标记 `*` 的子任务为可选项,可在追求最小可用版本时跳过;顶层任务不带 `*`
- 每个任务标注对应需求编号与 design.md 章节,便于追溯
- 属性测试统一使用 fast-check,每个属性最少 100 次迭代,文件内注释标注 `// Feature: beacon-web-mvp, Property N: <标题>`
- 检查点任务用于阶段性验证,避免问题累积到收尾阶段
- 纯文档任务(`PLAN.md`、`ASSETS.md`)与配置任务(`wrangler.jsonc`、workerd 测试环境)不使用属性测试
- design.md 全部 72 条 Correctness Property 已在上述属性测试子任务中逐条覆盖
- 追加交付的三项(JSON 导入导出 = requirements R34、壁纸系统 = R35、Signal 实际样式)不在本任务清单编号体系内,其任务拆解与门禁见 `docs/design/2026-07-27-beacon-experience-v2.md` 的 PR Plan 一节

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1"] },
    { "id": 1, "tasks": ["1.2", "1.3"] },
    { "id": 2, "tasks": ["1.4", "2.1", "2.2"] },
    { "id": 3, "tasks": ["2.3", "3.1", "3.3", "3.5"] },
    { "id": 4, "tasks": ["3.2", "3.4", "3.6"] },
    { "id": 5, "tasks": ["3.7", "5.1", "5.5", "5.7"] },
    { "id": 6, "tasks": ["3.8", "5.2", "5.3", "5.6", "5.8"] },
    { "id": 7, "tasks": ["5.4", "5.9"] },
    { "id": 8, "tasks": ["6.1"] },
    { "id": 9, "tasks": ["5.10", "6.2", "6.3", "6.5", "6.7", "6.9", "6.12", "6.14", "6.16", "6.18"] },
    { "id": 10, "tasks": ["6.4", "6.6", "6.8", "6.10", "6.11", "6.13", "6.15", "6.17", "6.19", "6.20"] },
    { "id": 11, "tasks": ["8.1", "8.2"] },
    { "id": 12, "tasks": ["8.3", "9.1"] },
    { "id": 13, "tasks": ["9.2", "9.3", "10.1", "10.6"] },
    { "id": 14, "tasks": ["9.4", "10.2", "10.7", "10.8"] },
    { "id": 15, "tasks": ["10.3", "10.4", "12.1"] },
    { "id": 16, "tasks": ["10.5", "12.2", "12.3"] },
    { "id": 17, "tasks": ["12.4", "12.5"] },
    { "id": 18, "tasks": ["12.6", "12.7"] },
    { "id": 19, "tasks": ["12.8", "12.9"] },
    { "id": 20, "tasks": ["12.10", "12.11", "13.1"] },
    { "id": 21, "tasks": ["13.2", "13.3"] },
    { "id": 22, "tasks": ["13.4", "13.5"] },
    { "id": 23, "tasks": ["13.6", "13.7"] },
    { "id": 24, "tasks": ["13.8", "15.1"] },
    { "id": 25, "tasks": ["15.2"] },
    { "id": 26, "tasks": ["15.3"] },
    { "id": 27, "tasks": ["15.4", "16.1"] },
    { "id": 28, "tasks": ["16.2", "16.3"] },
    { "id": 29, "tasks": ["16.4", "16.5"] },
    { "id": 30, "tasks": ["16.6", "17.1"] },
    { "id": 31, "tasks": ["17.2", "18.1"] },
    { "id": 32, "tasks": ["17.3", "18.2", "19.1"] },
    { "id": 33, "tasks": ["20.1"] },
    { "id": 34, "tasks": ["20.2"] }
  ]
}
```
