# CLAUDE.md — Family Car Garage（FCG 2.0）

家庭内部私有车辆全生命周期管理系统。本仓库是**已有工程的增量开发**，禁止重建项目。

## 恢复流程（每次新会话先做）

1. 读本文件和 `docs/development-status.md`（当前里程碑、未完成项、阻塞）。
2. `git status`、`git log -1 --oneline`、`git branch --show-current`，与 status 记录核对；不一致先报告，不重复开发。
3. 需求以 `docs/fcg-2.0-prd.md`、`docs/fcg-2.0-architecture.md`、`docs/development-roadmap.md` 为准；用户原始规范在 `docs/spec/`（只读，不修改，已排除在 Prettier 之外）。
4. 原 `docs/product-baseline.md`、`docs/deployment-baseline.md` 保留；与新规范冲突时记录到 PRD 第 5 节并等待用户决策。

## 当前里程碑

- **M14（可选扩展：只读 OBD 记录导入、iOS 快捷指令预填）用户已验收，已本地提交（未推送）。** 分支 `m14-optional-integrations`（基于 main @ `6039f96`）。M13 已推送（`ac6ebea..6039f96`）。以后推送仍需用户每次同意，不强推；部署需用户另行批准。邮件渠道和 ICS 订阅链接用户决定以后再说。
- M14：OBD 解析是浏览器内纯函数 `src/lib/obd-import.ts`；导入接口 `/api/vehicles/<id>/observations/import` 复用读数的加锁和权限（`lockForCreate`）、手工录入的校验和倒退规则，倒退行只跳过不自动确认，来源 `OBD_IMPORT`（时间线里仍按 MANUAL 参与里程计算，标签“OBD 导入”）。快捷指令只预填表单（`resolveObservationPrefill`），不新增令牌或登录通道。品牌 API 没有合法可用的个人接口，不写联网代码，不用非官方逆向库。
- M13：运维命令 `pnpm backup:create / backup:verify / backup:restore`、`pnpm deploy:preflight`，逻辑在 `src/server/ops/`；部署步骤见 `docs/deployment-runbook.md`。普通 `mysqldump` 备份无法恢复（Trigger 正文结尾分号），必须用 `backup:create`。安全头在 `src/lib/security-headers.ts`，页面 CSP 不加到 `/api/`（会覆盖附件下载的沙箱 CSP）；页面不得加载外部脚本 / 样式 / 连接（CSP 只允许同源）。新增 API 路由必须用鉴权外壳或 `require…ActorSnapshot`（有逐路由结构测试）。
- M12：通知渠道在 `src/server/notify/`（外壳 `withNotifyRoute`，接口 `/api/notification-channels`、`/api/admin/notification-jobs`）。渠道目标用 `NOTIFY_MASTER_KEY`（不是 AI 的主密钥）加密，DTO、审计、投递表都不含目标和消息文字；外发默认通用文字。发送前必须重查账号、渠道、车辆权限。出站只走 M3 的 `secure-http`（二进制正文用 `binaryBody`）。到期提醒在 `src/server/reminders/expiry-reminders.ts`，在 M6 每车事务里调用；`reminder-job.ts` 仍不得出现 vin / licensePlate / notes 字样。`public/sw.js` 只能缓存 `/_next/static/` 和 `/offline.html`（有测试）。内置浏览器面板不支持 Service Worker，需用本机 Chrome 无头模式实测。
- M11：Copilot 与 AI 草稿在 `src/server/copilot/`（接口 `/api/copilot`、`/api/ai-drafts`，外壳 `withCopilotRoute`）。`src/server/ai/` 是纯网关层，不得依赖业务领域；`/api/ai/` 下只放 `withAiRoute` 路由，`/api/vehicles/` 不得依赖 AI 层（M3–M5 有测试）。Copilot 只有白名单只读工具，车辆以代号 V1… 交给模型；草稿确认必须复用手工录入的 schema 和服务函数，不另写写入逻辑。图片只走 `VISION_OCR` 且需用户勾选同意。
- M10：费用汇总在 `src/server/costs/`（读取时现算，现金 / 消耗两种口径，纯函数 `src/lib/cost-report.ts`，按分精确平摊）；电价、其他费用写入在 `src/server/tariffs/`、`src/server/expenses/`，共用 `src/server/finance/`（`withFinanceRoute`、`lockFinanceActor`）。家充估算由服务器重算，在 `versionCreateData` 之后用 `estimateData` 覆盖金额并存快照；新 DTO 字段可选以兼容旧调用。能耗是纯函数 `src/lib/energy-efficiency.ts`。估算和未知金额永远单列，不当实际、不当 0。Prisma 7 漂移检查：`pnpm prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --script`（`--from-url` 已移除）。
- 工单提交是一次事务：要在同一事务里复用既有写入，用已加锁的内部函数（`issueLocked`、`reverseLocked`、`createEventLocked`、`writeServiceItemLocked`、`versionCreateData`、M9 的 `addCoveragesLocked`、`writeVehicleSpecLocked`），不要复制逻辑。
- 质保 / 套餐状态由 `src/lib/warranty-types.ts` 的 `termStatus` 读取时计算，不存储（到期通知由 M12 的到期提醒按结束日期另行发送）；套餐次数 = 总次数 − 未作废抵扣之和，扣减前按 ID 锁套餐行。改装更新当前配置时原厂值不覆盖。MySQL JSON 列会重排对象键，比较 JSON 内容前先规范化（如 `readCandidates`）。MySQL 不允许 CHECK 引用带外键动作的列（3823），这类规则写在 Trigger 里。每追加一个迁移，M6、M7 测试里的迁移目录计数都要加 1，M9、M10、M11、M12 测试里的迁移计数和“倒数第 N 个迁移”也要改（报告为改动的既有测试）；M6 服务测试的假数据库需要覆盖提醒任务读取的每张表。Vehicle 等模型新增反向关联时要避开既有测试按原文比对的相邻行。
- 库存只能通过 `InventoryOperation` + `InventoryMovement` 改变（只追加，批次 `onHand` 有 CHECK）；数量 / 金额只用 `src/lib/inventory-math.ts` 的 BigInt 精确计算，不用浮点；`tsconfig` 目标低于 ES2020，不能写 `0n` 字面量，用 `BigInt(0)`。写操作带提交编号幂等，锁顺序 会话 → 用户 → 车辆 → 零件 → 批次。
- 提醒只从 M5 计划推导（`src/lib/maintenance-reminders.ts`），后台任务靠数据库租约 + 唯一索引防重复；服务器组件不要从 `"use client"` 文件导入常量（只会拿到引用，有测试）。
- 保养计划由纯函数 `src/lib/maintenance-plan.ts` 每次读取时计算，不存储；没有依据不生成日期；只有超管能建规则，且只能用已确认草稿或手工建，系统不自动设定厂家周期。schema 既有行不能被 `prisma format` 重新对齐（有测试按原文比对），新增反向关联用短字段名。
- AI 相关：默认关闭；单元测试和端到端只用 mock / 本地假模型服务，不使用真实付费 Key；真实厂商实测需用户授权和独立测试配置。
- 附件只存私有目录，下载必须走车辆 ACL；不自动抓取外部资料；AI 只产生待审核草稿。`pdfjs-dist` 只在 Worker 中运行时加载，不要静态 import（有测试）。
- 每个里程碑：先写设计与风险 → 再改代码和测试 → 更新 `docs/development-status.md`（commit、变更、测试、阻塞、下一步）。

## 安全红线（不可违反）

- 不连接、不读取、不修改生产数据库或生产服务器（`car.zhec.org`、`/opt/family-car-garage`、`/var/lib/family-car-garage`）；不运行生产 `prisma migrate deploy`；不碰同服务器上的 `b2c-store`、`b2c-coldshrink`。
- 不读取、打印或提交任何真实凭据（`.env*` 已被 gitignore，不覆盖已有 `.env`）。
- 仓库中不得出现真实 VIN、车牌、家庭成员信息或硬编码车辆；测试只用匿名合成数据。
- 不 push、不部署、不 force push、不 `reset --hard`、不 `clean -fd`；提交前先确认只含本次文件并征得用户同意。
- 不擅自升级依赖；不引入微服务、Redis、独立向量库或切换 ORM。
- 不跳过、不弱化测试，不关闭门禁；无法运行的检查标记“未验证”，不把 mock/skip 当真实数据库验收。
- 本机 3306（MariaDB）与 3307（MySQL）属于其他项目，不要连接或修改。

## 必须保留的既有机制

用户名密码 + MySQL 数据库 Session（只存 Token 哈希）、无公开注册、超管创建账户、首次改密门禁、车辆 ACL（仅 `SUPER_ADMIN` 看全部，未授权返回 404）、正式记录只追加版本更正（仅超管）、追加式 AuditLog（应用层 + DB Trigger）、`APP_URL` 同源检查、事务与行锁。新功能（API、AI 工具、附件、通知、搜索、导出）必须复用 `src/server` 服务层的鉴权，不另开通道。

## 工程约定

- 依赖安全：`pnpm audit` 必须为 0 漏洞（用户要求“不能有漏洞”）；间接依赖修复写在 `pnpm-workspace.yaml` 的 `overrides`（同一大版本内）；改了 overrides 后用 `pnpm install --config.optimistic-repeat-install=false`，否则 pnpm 可能直接报“Already up to date”。
- 栈：Next.js 16 App Router、React 19、TypeScript strict、Tailwind 4 + shadcn、Prisma 7（`@prisma/adapter-mariadb`）、MySQL 8、Zod 4、Vitest 4；Node 24、pnpm 11（`pnpm install --frozen-lockfile`）。
- 领域服务放 `src/server/<领域>/`，分层为 `*-validation`、`*-policy`、`*-management`（事务写）、`*-queries`（只读，返回纯 DTO：Decimal/Date 转字符串，**不要把 Prisma 原始对象传给客户端组件**）、`*-http`、`*-errors`。
- 金额与数量用 Decimal；业务时区 `Asia/Shanghai`（`src/lib/business-time.ts`），时间戳 UTC。
- 迁移只增量追加到 `prisma/migrations`，不修改已存在的迁移；新表需在对应里程碑设计审查后才创建。
- 主题：Cookie `fcg_theme`（`src/lib/theme.ts`）；颜色只用语义令牌，新增令牌要同时给浅色、`[data-theme="dark"]` 和 `system` 深色媒体查询三处赋值（有测试校验）。
- **不要在 `src/app/dashboard/` 加 `loading.tsx`**：会让调用 `notFound()` 的页面返回 200 而非 404，破坏 ACL 语义（有测试禁止）。
- `next dev` 会自动改写 `next-env.d.ts`，提交前还原（`git restore next-env.d.ts`）。
- Next 16.5 会在工程根目录自动生成 `AGENTS.md`（Next 自带的代理说明），不提交，提交前删除。

## 测试要求

每次改动后运行，全部通过才算完成：

```bash
pnpm prisma:generate
pnpm lint
pnpm typecheck
pnpm test
pnpm format:check
pnpm build
```

全新克隆必须先 `pnpm prisma:generate`，否则 18 个测试文件因缺少生成的 Prisma Client 失败。单元测试不连接数据库。

## 隔离数据库验证（仅本地临时实例）

M0 使用的方法：

1. 用 Homebrew `mysql@8.4` 在临时目录 `--initialize-insecure` 初始化，以 `--port=3317 --bind-address=127.0.0.1 --log-bin-trust-function-creators=1` 启动。
2. 建测试库和随机密码的专用测试账号；在 shell 中导出与 `.env.example` 同名的变量（`DATABASE_URL` 指向 3317，`UPLOAD_BASE_DIR` 等指向临时目录，`APP_URL=http://localhost:<端口>`），不写入仓库。
3. `pnpm prisma migrate deploy` → `pnpm admin:bootstrap`（交互式，可用 `expect` 驱动）→ `pnpm exec next dev --port <端口>`。
4. MySQL 重启后应用请求会因认证缓存为空而 503（风险 R2）：设置 `DB_RSA_PUBLIC_KEY_PATH=<数据目录>/public_key.pem`（M13），或先用 `mysql` 客户端以测试账号登录一次。
5. 结束后停止临时实例并删除数据目录。

## 已知问题

见 `docs/m0-baseline-report.md` 第 5 节与 `docs/development-status.md`（R1、R3、R4 等；R2 和依赖漏洞已在 M13 处理）。
