# Family Car Garage

家庭内部私密车辆管理系统，规划用于统一管理家庭车辆的维修保养、能源补给、零件耗材、费用、提醒、附件与审计记录。

## 当前阶段

项目目前处于工程基线阶段，只包含应用框架、占位页面、登录界面骨架、健康检查、环境变量校验、数据库工具链和测试配置。尚未实现账户、认证或任何车辆业务功能，也不包含示例车辆或真实家庭数据。

系统不开放用户注册。未来的账户由超级管理员统一管理，家庭成员只访问获得授权的车辆。

## 技术栈

- Next.js App Router、React、严格模式 TypeScript
- Tailwind CSS、shadcn/ui
- Prisma、MySQL 8
- Zod
- Vitest
- ESLint、Prettier
- pnpm

实际安装版本以 `package.json` 和 `pnpm-lock.yaml` 为准。

## 本地安装

项目开发与生产环境统一使用 Node.js 24 以及 pnpm。

```bash
nvm install 24
nvm use
pnpm install
cp .env.example .env
pnpm prisma:generate
pnpm dev
```

本地开发服务默认访问 `http://localhost:3000`。`.env.example` 中只包含安全占位值；启动涉及环境配置的服务端功能前，请在本机的 `.env` 或 `.env.local` 中替换所需值。Prisma CLI 默认从 `.env` 读取数据库连接占位值。

## 环境变量

| 变量                 | 用途                          |
| -------------------- | ----------------------------- |
| `NODE_ENV`           | 运行环境                      |
| `APP_NAME`           | 应用名称                      |
| `APP_URL`            | 应用公开访问地址              |
| `DATABASE_URL`       | 独立 MySQL 8 数据库连接       |
| `AUTH_SECRET`        | 未来认证方案预留的服务端密钥  |
| `UPLOAD_BASE_DIR`    | 持久化文件根目录              |
| `PRIVATE_UPLOAD_DIR` | 私有附件目录                  |
| `TEMP_UPLOAD_DIR`    | 临时文件目录                  |
| `LOG_DIR`            | 日志目录                      |
| `MAP_PROVIDER`       | 地图服务商，当前规划为 `amap` |
| `AMAP_WEB_KEY`       | 高德 Web Key                  |
| `AMAP_SECURITY_CODE` | 高德安全密钥                  |

地图 Key 在当前开发阶段允许为空；生产环境校验会要求配置。服务端敏感变量只通过 `src/lib/env.ts` 读取，不得暴露给客户端。

真实数据库密码、地图 Key、Auth Secret、Basic Auth 密码、服务器信息和任何家庭或车辆隐私数据都不得提交到 Git。

认证技术方案将在下一阶段单独确定，当前不提前锁定 Auth.js 或自建 Session 实现。

## 常用命令

```bash
pnpm dev
pnpm build
pnpm start
pnpm lint
pnpm typecheck
pnpm test
pnpm format:check
pnpm prisma:validate
pnpm prisma:generate
```

## 生产基线

- 对外域名：`car.zhec.org`
- 应用目录：`/opt/family-car-garage`
- 监听地址：`127.0.0.1:4000`
- 持久化数据：`/var/lib/family-car-garage`
- 私有附件：`/var/lib/family-car-garage/private`
- 临时文件：`/var/lib/family-car-garage/temp`
- 日志：`/var/lib/family-car-garage/logs`
- 备份：`/var/lib/family-car-garage/backups`

生产服务由 PM2 以单实例 fork 模式运行，未来由 Nginx 反向代理。私有附件必须经过应用鉴权访问，不能放入 `public/` 或通过静态目录直接暴露。

完整决策见 [产品基线](docs/product-baseline.md) 和 [部署基线](docs/deployment-baseline.md)。
