# 部署基线

## 运行环境

- 操作系统：Ubuntu 24.04
- Web 入口：Nginx
- 进程管理：PM2
- 数据库：MySQL 8
- 应用监听：`127.0.0.1:4000`
- 对外域名：`car.zhec.org`
- Nginx 未来负责反向代理到本地应用端口。

## 目录规划

| 用途       | 路径                                 |
| ---------- | ------------------------------------ |
| 应用代码   | `/opt/family-car-garage`             |
| 持久化数据 | `/var/lib/family-car-garage`         |
| 私有附件   | `/var/lib/family-car-garage/private` |
| 临时文件   | `/var/lib/family-car-garage/temp`    |
| 日志       | `/var/lib/family-car-garage/logs`    |
| 备份       | `/var/lib/family-car-garage/backups` |

这些目录不会由当前本地工程自动创建。私有附件不得放在应用的 `public/` 目录，也不得通过 Nginx 静态目录直接暴露。

## 数据库

- 生产数据库名：`family_car_garage`
- 生产数据库用户：`family_car_garage_app`
- 数据库和用户已经通过 aaPanel 手动创建。
- 文档和仓库不得记录真实数据库密码。
- 认证核心数据表由已生成的 Prisma migration 创建；当前阶段不执行 `migrate deploy` 或连接生产数据库。
- Prisma 7 使用 `@prisma/adapter-mariadb` 和 `mariadb` 连接 MySQL，连接池上限默认是 `5`。
- 应用 Prisma Client 和底层 MariaDB 连接池在单个 Node.js 进程内延迟创建并复用，不得按请求创建。

## 认证运行参数

- Session Cookie 名固定为 `fcg_session`。
- Session 默认有效期为 `168` 小时。
- 生产环境 Cookie 必须启用 `secure`，并保持 `httpOnly`、`sameSite=lax` 和根路径作用域。
- `DATABASE_URL`、`DB_CONNECTION_LIMIT`、`SESSION_COOKIE_NAME` 和 `SESSION_TTL_HOURS` 由服务端环境校验模块读取。
- 生产环境变量不得使用 `.env.example` 中的数据库占位凭据。
- 生产环境必须显式设置 `APP_URL=https://car.zhec.org`；该值必须使用 HTTPS，且不能包含本地 hostname、凭据、query 或 fragment。
- 生产环境 mutation 同源检查只信任经过 Zod 校验的 `APP_URL` canonical origin，不使用 `Host`、`X-Forwarded-Host` 或 `X-Forwarded-Proto` 决定可信来源。
- 修改密码会在同一事务内撤销全部旧 Session 并创建新 Session，事务提交后再覆盖浏览器 Cookie。
- 首次登录且 `mustChangePassword=true` 的用户只能修改密码、退出登录或读取必要的当前账户信息。

## 安全记录与初始化

- 固定 `global` 系统状态行通过事务内行锁保证超级管理员 Bootstrap 只能成功一次。
- AuditLog 是追加式安全记录。应用层和数据库 Trigger 同时阻止普通更新和删除。拥有数据库 DDL 权限的服务器管理员仍可移除 Trigger，因此服务器 root 与数据库管理员权限属于最终信任边界。
- 环境配置、日志、文档和审计 metadata 不得记录任何真实密钥、密码、Session Token 或数据库连接凭据。

## 进程

`ecosystem.config.cjs` 固定使用以下参数：

- 应用名：`family-car-garage`
- 模式：fork
- 实例：1
- 最大内存重启阈值：`768M`
- 监听地址与端口：`127.0.0.1:4000`

## 隔离边界

部署和维护 Family Car Garage 时，不得修改或访问服务器上已有的 `b2c-store` 和 `b2c-coldshrink` 项目。
