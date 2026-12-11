# 开发进度

> 新会话恢复：先读 `CLAUDE.md` 与本文件，再执行 `git status` 与 `git log -1` 核对，不重复开发。

## 当前状态（2026-12-12 06:00 Asia/Shanghai 更新）

| 项目        | 值                                                           |
| ----------- | ------------------------------------------------------------ |
| 执行环境    | 用户本机 Mac（Apple M4，arm64）                              |
| 工程路径    | `/Users/t/Documents/claude-code/car/family-car-garage`       |
| 远程        | `origin` → `https://github.com/wwintj/family-car-garage.git` |
| 分支 / 基线 | `main` @ `b8e6b13`（与 `origin/main` 一致）                  |
| 当前里程碑  | **M0 已完成，等待用户批准 M1**                               |
| 未提交变更  | M0 新增文档与 `.prettierignore` 一行，尚未 commit、未 push   |

## 里程碑进度

| 阶段   | 状态                 | 说明                                     |
| ------ | -------------------- | ---------------------------------------- |
| M0     | 已完成（待用户确认） | 报告：`docs/m0-baseline-report.md`       |
| M1     | 未开始，待批准       | 建议范围见 `docs/development-roadmap.md` |
| M2–M14 | 未开始               | 不可越级                                 |

## M0 已完成

- 应用户要求删除首轮本地副本后，重新克隆并从头完成全部核验。
- 核验 Git 状态、原设计文档、schema、迁移、源码与测试。
- 依赖按锁文件恢复；prisma:validate / generate、lint、typecheck、test（623/623）、format:check、build 全部通过。
- 隔离 MySQL 8.4 测试库：7 个迁移无漂移、14 个 Trigger 生效、Bootstrap 一次性、端到端冒烟 41/41、生产模式抽查通过。
- 建立 `CLAUDE.md`、PRD、架构、路线、状态、M0 报告；用户规范原文存于 `docs/spec/`。

## 测试基线

| 命令                | 结果                           |
| ------------------- | ------------------------------ |
| `pnpm lint`         | 通过                           |
| `pnpm typecheck`    | 通过                           |
| `pnpm test`         | 62 文件 / 623 用例通过，0 跳过 |
| `pnpm format:check` | 通过                           |
| `pnpm build`        | 通过                           |
| 隔离 DB 端到端冒烟  | 41/41（手工脚本，未入库）      |

## 未完成 / 待处理问题

| #     | 内容                                                           | 计划                             |
| ----- | -------------------------------------------------------------- | -------------------------------- |
| R1    | 迁移 Trigger 需 `log_bin_trust_function_creators` 或高权限账号 | M13 前写入部署基线并演练         |
| R2    | MySQL 重启后 `caching_sha2_password` 认证导致 503              | M13 前核实生产账号并处理         |
| D1    | 维修/零件查询把原始 Decimal 关系数据传给客户端组件             | 建议 M1 顺带修复                 |
| R3    | `main` 无 CI                                                   | 待用户决定                       |
| R4    | 无数据库集成测试                                               | 后续里程碑评估                   |
| C1–C5 | PRD 与既有基线的待决策冲突                                     | 见 `docs/fcg-2.0-prd.md` 第 5 节 |

## 阻塞

- 无技术阻塞。M1 需要用户明确批准；M0 文档是否提交需要用户确认。

## 下一步

1. 用户审阅 M0 报告，确认是否在本地提交 M0 文档（建议提交信息：`docs: add FCG 2.0 specs and M0 baseline report`）。
2. 用户批准后开始 M1（UI 设计系统），先更新设计文档再改代码。
