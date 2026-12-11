# FCG 2.0 技术架构（维护版）

- 来源：`docs/spec/02-Architecture-and-Roadmap.md`（原文逐字保存）。本文件记录 M0 核验后的真实技术基线、候选设计边界与风险。
- 状态：第 3 节以后的实体均为**候选设计**，只有在对应里程碑设计审查并获批准后才落地迁移。

## 1. 真实技术基线（M0 于 2026-12-12 在本机核验）

| 项目        | 实际版本/约定                                                                                                                      |
| ----------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| 应用版本    | `family-car-garage@0.1.0`                                                                                                          |
| Node / pnpm | Node `>=24 <25`（`.nvmrc`=24，本机 v24.23.0）；pnpm 11.5.2（`packageManager`）                                                     |
| 框架        | Next.js 16.2.12 App Router（含 `src/proxy.ts`）、React 19.2.8、TypeScript 5.9.3 strict                                             |
| 样式        | Tailwind CSS 4.3.3、shadcn 4.16.0                                                                                                  |
| 数据        | Prisma 7.9.1（`prisma-client` 生成器，输出 `src/generated/prisma`，不入库）、`@prisma/adapter-mariadb` 7.9.1、mariadb 3.x、MySQL 8 |
| 校验/测试   | Zod 4.4.3、Vitest 4.1.10（62 个测试文件、623 个用例，均为单元/静态测试，不连接数据库）                                             |
| 业务时区    | `Asia/Shanghai`（`src/lib/business-time.ts`），时间戳 UTC 存储                                                                     |
| 迁移        | 7 个：auth_core → user_management_audit → vehicle_2a → 2b_energy → 2b1_fuel_optional → 2c_service → 2d_service_items               |

### 目录约定

- `src/app`：页面与 Route Handler（`/api/auth/*`、`/api/admin/*` 超管接口、`/api/vehicles/*` 授权用户接口、`/api/health`）。
- `src/server/<领域>`：server-only 服务，按 `*-validation` / `*-policy` / `*-management`（事务写入）/ `*-queries`（只读 DTO）/ `*-http` / `*-errors` 分层。新领域沿用该分层。
- `src/components/<领域>`：客户端组件；`src/lib`：共享纯函数与类型；`src/test`：Vitest（`server-only` 被别名为 stub）。

### 现有安全机制（须保持，M0 已在隔离库实测）

- 数据库 Session（只存 Token SHA-256）；Cookie `fcg_session`：`httpOnly`、`sameSite=lax`，生产 `secure`。
- 生产 mutation 同源检查只信任 `APP_URL` canonical origin（跨源 403）。
- 首次改密门禁；改密撤销旧 Session 并轮换；禁用账户即撤销 Session。
- 车辆 ACL：`canViewAllVehicles` 仅 `SUPER_ADMIN`；未授权车辆返回 404（不暴露存在性）。
- 正式记录表与 AuditLog 均有 `BEFORE UPDATE/DELETE` Trigger（共 14 个），应用层 Prisma 扩展同时阻止 AuditLog 更新/删除。
- 更正只追加版本（`versionNumber` 唯一约束 + 行锁）。

## 2. 架构原则

保留模块化单体与现有技术栈；不引入微服务、Redis、独立向量库或切换 ORM。Server-only 服务负责鉴权、校验、事务、审计；API、页面与未来 AI 工具复用同一服务层，不另建绕过门禁的通道。依赖升级需单独说明并验收。

## 3. 候选数据设计（命名非强制，详见 spec 第 2 节）

车辆技术档案与里程观测（M2）、文档/版本/切片/来源（M4）、养护规则版本/计划/完成/提醒（M5–M6）、零件目录/适配/采购/批次/流水/安装（M7）、工单联动（M8）、改装/质保（M9）、独立费用与口径（M10）、AI 配置/路由/用量/草稿（M3、M11）、用户偏好与车辆封面（M1 起评估）。

统一原则：稳定业务 ID 与版本快照分离；`occurredAt` 与 `recordedAt` 区分；旧版本不重复统计；更正用补偿流水或新版本，禁止删除旧流水；缺失与 0 区分；金额与数量一律 Decimal。

## 4. 关键算法边界

- 时间/里程：业务日期按 Asia/Shanghai；月末、闰年须有测试；里程按有效观测解析并保留来源，不以最大值代替最新合法观测。
- 保养规则：确定性引擎；日期与里程阈值独立计算，任一到期取最早；无基线显示待确认；规则/工单更正可重放重算。
- 库存：Decimal 数量与单位换算；FIFO 或用户指定批次；行锁 + 幂等键防负库存与重复提交。
- 费用：现金口径（付款/退款日）与消耗口径（领用/发生日）分开；采购与领用不重复计入同一口径。
- 定时任务：独立 CLI worker 或审查过的单实例 worker，DB 状态 + 唯一去重键 + 租约；外部通道经 outbox，尽力去重。

## 5. 外部接入与 AI 边界

- VIN/手册/车辆状态 Provider 必须声明 capability/market/年款限制；未证实的 BMW 中国老款或五菱接口不得写成已支持；不绕过登录、反爬或付费限制。
- 私有文件：私有目录、随机文件名、hash/大小/MIME、路径穿越防护、授权下载与审计；DB 与文件用临时区 + 状态 + 补偿清理保证一致。
- AI Gateway：OpenAI-compatible 优先；密钥服务端主密钥加密且不回显；出站 SSRF 防护（含 DNS/重定向/metadata 拦截，本地模型需 allowlist）；工具白名单 + 车辆 ACL；模型只生成草稿，正式写入经用户确认和原服务层鉴权；不执行 SQL/Shell/任意 HTTP。测试用 mock provider。

## 6. 部署与运行风险（M0 发现，两次独立复现）

| #   | 风险                                                                                                                                                                                                                              | 影响                            | 建议（未实施，需批准）                                                                                                        |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| R1  | 首个迁移创建 Trigger。MySQL 8 默认开启 binlog，非 SUPER 账号执行报错 1419，需要 `log_bin_trust_function_creators=1` 或由有权限账号执行迁移。旧 CI（未合并的 `validation/*` 分支）已这样处理，但 `deployment-baseline.md` 未记录。 | 新环境或恢复演练时迁移失败      | 在部署基线中补充迁移账号与该前提；M13 前演练                                                                                  |
| R2  | MySQL 8 默认认证插件 `caching_sha2_password`。应用用 mariadb 驱动明文 TCP 连接，服务器认证缓存为空（如 MySQL 重启后）时无法完成完整认证，请求挂起约 10 秒后返回 503；任一 TLS 客户端用该账号登录一次后恢复。                      | 生产 MySQL 重启后应用可能不可用 | 核实生产账号插件；可选：启用 TLS 连接、允许公钥获取，或改用其他认证方式（MySQL 8.4 默认禁用 `mysql_native_password`，需评估） |
| R3  | `main` 无 CI；MySQL 8 迁移验证 workflow 只存在于未合并的 `validation/*` 分支。                                                                                                                                                    | 回归只能靠本地                  | 待用户决定是否引入 CI                                                                                                         |
| R4  | 单元测试不连接数据库；Trigger、行锁、事务的真实行为只在 M0 的隔离测试库中验证过。                                                                                                                                                 | 数据库行为回归无自动防护        | 后续里程碑评估隔离 DB 集成测试                                                                                                |
