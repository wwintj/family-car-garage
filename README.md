# Family Car Garage

家庭内部私密车辆管理系统，规划用于统一管理家庭车辆的维修保养、能源补给、零件耗材、费用、提醒、附件与审计记录。

## 当前阶段

项目目前已建立用户名密码认证核心闭环、后台用户管理、车辆主档与车辆授权，以及加油和充电记录。正式能源记录不可直接修改或删除，更正通过追加不可变完整版本完成。仓库不包含示例车辆或真实家庭数据。

系统不开放用户注册。账户由超级管理员统一管理，家庭成员只访问获得授权的车辆；获得车辆权限的活跃用户可以录入兼容的能源记录，只有超级管理员可以追加更正版本。

## 技术栈

- Next.js App Router、React、严格模式 TypeScript
- Tailwind CSS、shadcn/ui
- Prisma 7、MariaDB 驱动适配器、MySQL 8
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

| 变量                  | 用途                                     |
| --------------------- | ---------------------------------------- |
| `NODE_ENV`            | 运行环境                                 |
| `APP_NAME`            | 应用名称                                 |
| `APP_URL`             | 应用公开访问地址                         |
| `DATABASE_URL`        | 独立 MySQL 8 数据库连接                  |
| `DB_CONNECTION_LIMIT` | 数据库连接池上限，默认 `5`               |
| `SESSION_COOKIE_NAME` | Session Cookie 名，固定为 `fcg_session`  |
| `SESSION_TTL_HOURS`   | Session 有效期小时数，默认 `168`（7 天） |
| `UPLOAD_BASE_DIR`     | 持久化文件根目录                         |
| `PRIVATE_UPLOAD_DIR`  | 私有附件目录                             |
| `TEMP_UPLOAD_DIR`     | 临时文件目录                             |
| `LOG_DIR`             | 日志目录                                 |
| `MAP_PROVIDER`        | 地图服务商，当前规划为 `amap`            |
| `AMAP_WEB_KEY`        | 高德 Web Key                             |
| `AMAP_SECURITY_CODE`  | 高德安全密钥                             |

地图功能尚未实现，地图 Key 当前允许为空。服务端敏感变量只通过 `src/lib/env.ts` 读取，不得暴露给客户端。

真实数据库密码、地图 Key、Basic Auth 密码、服务器信息和任何家庭或车辆隐私数据都不得提交到 Git。

认证采用项目内部的用户名密码与 MySQL 数据库 Session，不使用邮箱、JWT、OAuth 或公开注册。数据库只保存 Session Token 的 SHA-256 哈希，浏览器 Cookie 使用 `httpOnly`、`sameSite=lax`，生产环境启用 `secure`。

生产环境必须显式配置公开 HTTPS 地址，不能省略或使用 localhost：

```env
APP_URL=https://car.zhec.org
```

认证安全基线：

- 生产环境 mutation 请求的同源检查只以经过校验的 `APP_URL` origin 为准，不信任客户端传入的 Host 或 Forwarded Header。
- 首次登录且尚未修改密码的用户只能访问修改密码、退出登录和必要的当前账户信息；正常页面及未来业务 API 统一通过服务端门禁拒绝访问。
- 修改密码会撤销全部旧 Session，并在事务内为当前浏览器创建新的随机 Token；事务提交后才覆盖 Cookie。
- 应用 Prisma Client 与 MariaDB 连接池在单个 Node.js 进程内延迟创建并全环境复用。
- AuditLog 是追加式安全记录，应用层和数据库 Trigger 同时阻止普通更新与删除。

## 初始化超级管理员

数据库完成初始 migration 后，在交互式终端运行：

```bash
pnpm admin:bootstrap
```

命令会交互式读取用户名和显示名称，并隐藏密码与确认密码输入。命令不接受明文密码参数；固定的系统状态行通过数据库行锁保证 Bootstrap 只能成功一次。该限制只保护首次初始化，不限制未来通过单独且经过审计的管理流程增加超级管理员。首次登录后必须修改密码。

仓库、文档、日志和 Audit metadata 都不得记录任何真实密钥、密码、Session Token 或数据库连接凭据。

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
pnpm admin:bootstrap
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
