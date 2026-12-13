# 部署手册（M13）

本手册写给第一次上线和以后每次升级时照着做的人。它只是步骤说明：**M13 没有部署，也没有连接生产服务器或生产数据库**。每一次真正的部署都要先得到用户明确同意。

环境基线见 `docs/deployment-baseline.md`（Ubuntu 24.04、Nginx、PM2、MySQL 8、应用监听 `127.0.0.1:4000`、目录 `/opt/family-car-garage` 与 `/var/lib/family-car-garage/*`）。同一台服务器上的 `b2c-store`、`b2c-coldshrink` 不得改动，Nginx 只新增本站自己的 server 块。

## 0. 原则

- 先备份，再迁移；迁移只向前，不回滚 SQL。出问题时“修复后再发版”，数据坏了才用备份恢复。
- 所有命令以运行应用的系统用户执行（下称 `fcg`），不用 root 跑应用。
- 秘密只放在 `/opt/family-car-garage/.env`（权限 600，属主 `fcg`）。不要把它贴到工单、聊天或日志里。
- 下面每个检查命令都只输出 PASS / WARN / FAIL，不会打印秘密。

## 1. 首次部署前要准备的东西

| 项目               | 说明                                                                                                                                                                                           |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Node 24、pnpm 11   | `corepack enable`；版本要与 `package.json` 的 `engines`、`packageManager` 一致                                                                                                                 |
| MySQL 客户端工具   | `mysql`、`mysqldump`（8.x，与服务器同大版本），备份和恢复要用                                                                                                                                  |
| 目录               | `/var/lib/family-car-garage/{private,temp,logs,backups}`，属主 `fcg`，权限 `700`                                                                                                               |
| 数据库             | `family_car_garage`（utf8mb4 / utf8mb4_unicode_ci），账号 `family_car_garage_app` 只授权本库                                                                                                   |
| 主密钥             | `AI_MASTER_KEY`、`NOTIFY_MASTER_KEY`（各 32 字节 base64，可用 `openssl rand -base64 32` 生成）。**主密钥不在数据库备份里，必须另外离线保存一份**，否则恢复后已保存的 AI Key 和通知渠道无法解密 |
| 浏览器推送（可选） | `pnpm notifications:vapid` 生成 VAPID 密钥对                                                                                                                                                   |
| HTTPS 证书         | 由 Nginx 提供；`APP_URL=https://car.zhec.org`                                                                                                                                                  |

### 数据库账号权限

应用账号需要：`SELECT, INSERT, UPDATE, DELETE, CREATE, ALTER, INDEX, DROP, REFERENCES, TRIGGER, CREATE TEMPORARY TABLES, LOCK TABLES` 于 `family_car_garage.*`。不要给全局权限。

### R1：二进制日志与 Trigger

第一个迁移起就创建 Trigger（审计日志、正式记录只追加等都靠它）。MySQL 8 默认开启二进制日志，此时没有 SUPER 权限的账号创建 Trigger 会报错 1419，恢复备份也会在第一个 Trigger 处失败（M13 演练已复现）。二选一：

1. **推荐**：在 MySQL 配置里设 `log_bin_trust_function_creators = 1`（`[mysqld]` 段，重启生效；或由 DBA 执行 `SET PERSIST log_bin_trust_function_creators = 1;`）。
2. 每次迁移和恢复改用数据库管理员账号执行（应用平时仍用低权限账号）。

`pnpm deploy:preflight` 会检查这一项：有待执行迁移且无法创建 Trigger 时报 FAIL。

### R2：MySQL 重启后登录 503

MySQL 8 默认 `caching_sha2_password`。连接不走 TLS 时，MySQL 重启后的第一次认证需要服务器 RSA 公钥；拿不到时应用每个请求卡 10 秒后返回 503（M13 已在本地复现并验证修复）。设置其中一项：

- **推荐**：把服务器的公钥复制到应用能读的位置，并设置绝对路径：
  ```bash
  sudo cp /var/lib/mysql/public_key.pem /opt/family-car-garage/mysql-public-key.pem
  sudo chown fcg:fcg /opt/family-car-garage/mysql-public-key.pem
  # .env
  DB_RSA_PUBLIC_KEY_PATH=/opt/family-car-garage/mysql-public-key.pem
  ```
  公钥不是秘密，但它在 MySQL 重新生成密钥后要重新复制。
- 数据库和应用在同一台机器、通过 127.0.0.1 连接时，也可以 `DB_ALLOW_PUBLIC_KEY_RETRIEVAL="true"`（非本机地址会被应用拒绝启动）。
- 或者改用 TLS 连接 / `mysql_native_password`（需 DBA 决定）。

## 2. `.env` 清单（生产）

以 `.env.example` 为模板，至少填写：

```
NODE_ENV=production
APP_URL=https://car.zhec.org
DATABASE_URL=mysql://family_car_garage_app:<密码>@127.0.0.1:3306/family_car_garage
DB_CONNECTION_LIMIT=5
DB_RSA_PUBLIC_KEY_PATH=/opt/family-car-garage/mysql-public-key.pem
UPLOAD_BASE_DIR=/var/lib/family-car-garage
PRIVATE_UPLOAD_DIR=/var/lib/family-car-garage/private
TEMP_UPLOAD_DIR=/var/lib/family-car-garage/temp
LOG_DIR=/var/lib/family-car-garage/logs
BACKUP_DIR=/var/lib/family-car-garage/backups
AI_MASTER_KEY=<base64 32 字节>
NOTIFY_MASTER_KEY=<base64 32 字节>
```

AI 和通知相关的其他变量按需要填写；不需要的功能留空即关闭。

## 3. 首次部署步骤

```bash
cd /opt/family-car-garage
git fetch origin && git checkout <经用户确认的提交>
pnpm install --frozen-lockfile        # 需要开发依赖：脚本用 tsx 运行
pnpm prisma:generate
pnpm deploy:preflight                 # 必须 0 FAIL；WARN 逐条确认
pnpm prisma migrate deploy            # R1 见上；只在用户同意后执行
pnpm admin:bootstrap                  # 只能成功一次，交互输入超管账号
env -u NODE_ENV pnpm build
pm2 start ecosystem.config.cjs && pm2 save
curl -fsS http://127.0.0.1:4000/api/health
pnpm backup:create                    # 上线后第一份备份
```

## 4. 每次升级步骤

```bash
cd /opt/family-car-garage
pnpm backup:create                    # 先备份，确认输出 PASS CREATED
git fetch origin && git checkout <经用户确认的提交>
pnpm install --frozen-lockfile
pnpm prisma:generate
pnpm deploy:preflight                 # 看 MIGRATIONS 一行：有几个待执行
pnpm prisma migrate deploy
env -u NODE_ENV pnpm build
pm2 reload family-car-garage
curl -fsS http://127.0.0.1:4000/api/health
```

### 出问题怎么办

- **构建失败或新版本有缺陷，但没有执行新迁移**：`git checkout <上一个提交>`、重新 build、`pm2 reload`。
- **已执行新迁移**：迁移只向前，不要手动删表或回退 `_prisma_migrations`。优先修复代码后再发版；旧代码通常可以在新表结构上继续运行（新增的表和可空列不影响旧代码），但要逐次确认。
- **数据被破坏，需要回到备份**：见第 7 节，先恢复到新的空库，核对无误后再切换 `DATABASE_URL`。

## 5. Nginx 示例

```nginx
server {
    listen 443 ssl http2;
    server_name car.zhec.org;
    # ssl_certificate ... 由现有证书流程提供

    # 家庭内部系统：外加一层 Basic Auth（与应用账号独立）
    auth_basic "Family Car Garage";
    auth_basic_user_file /etc/nginx/fcg.htpasswd;

    client_max_body_size 55m;          # 附件上限默认 50 MB（ATTACHMENT_MAX_BYTES），略大一些

    location / {
        proxy_pass http://127.0.0.1:4000;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        # 必须用 $remote_addr 覆盖，不能追加：登录限流和审计按这个 IP 计
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $remote_addr;
        proxy_set_header X-Forwarded-Proto https;
        proxy_read_timeout 120s;       # AI 解析可能较慢
    }

    # Service Worker 不能被缓存
    location = /sw.js {
        proxy_pass http://127.0.0.1:4000;
        add_header Cache-Control "no-cache" always;
    }
}

server {
    listen 80;
    server_name car.zhec.org;
    return 301 https://$host$request_uri;
}
```

- 安全响应头（CSP、`X-Frame-Options`、HSTS 等）由应用自己发送，Nginx 不要再重复加同名头。
- 私有附件目录不得作为 Nginx 静态目录；所有下载都经过应用的车辆权限检查。
- 如果服务器用 aaPanel 管理 Nginx，在面板里新增本站的站点配置，不改其他站点。

## 6. 定时任务（cron，`fcg` 用户的 crontab）

```cron
SHELL=/bin/bash
PATH=/usr/local/bin:/usr/bin:/bin
# 保养 / 到期提醒，每 15 分钟
*/15 * * * * cd /opt/family-car-garage && pnpm -s reminders:run >> /var/lib/family-car-garage/logs/reminders.log 2>&1
# 通知发送队列，每分钟
* * * * * cd /opt/family-car-garage && pnpm -s notifications:deliver >> /var/lib/family-car-garage/logs/notify.log 2>&1
# 每天 03:30 备份，保留最近 14 份
30 3 * * * cd /opt/family-car-garage && pnpm -s backup:create --keep 14 >> /var/lib/family-car-garage/logs/backup.log 2>&1
# 每周日 04:30 附件核对（只报告，不删除）
30 4 * * 0 cd /opt/family-car-garage && pnpm -s attachments:reconcile --verify-hashes >> /var/lib/family-car-garage/logs/reconcile.log 2>&1
```

两个后台任务都用数据库租约防止重复运行，cron 重叠时第二个直接退出（退出码 3）。

备份只存在本机不够：请定期把 `/var/lib/family-car-garage/backups` 复制到另一台机器或离线介质（例如 `rsync` 到家里的 NAS）。复制目标同样要限制访问，因为备份里有账户、密码哈希和全部车辆资料。

## 7. 备份与恢复

### 备份做了什么

`pnpm backup:create [--out <目录>] [--no-files] [--keep <n>]`

- `mysqldump --single-transaction --triggers --hex-blob --set-gtid-purged=OFF --no-tablespaces`，在线备份不锁表。
- 去掉 `DEFINER`（恢复不需要 SUPER）；修正 MySQL 自带导出里 84 个 Trigger 的结尾分号（不修正时普通 `mysqldump` 备份**无法**用 `mysql` 恢复，M13 演练发现）。
- 打包私有附件目录；写 `manifest.json`（迁移列表、各表行数、Trigger 数、每个文件的 SHA-256）。
- 目录权限 700、文件 600。密码只通过临时的 600 权限配置文件交给 MySQL 工具，不出现在命令行。

### 校验

`pnpm backup:verify <备份目录>`：核对 SHA-256、导出里的表和 Trigger 数、没有遗留 DEFINER、Trigger 语法可加载、附件数量。

### 恢复（演练或真实恢复）

```bash
# 1. 新建一个空库（不要直接覆盖正在用的库）
mysql -u <管理员> -p -e "CREATE DATABASE family_car_garage_restore CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci; GRANT ALL ON family_car_garage_restore.* TO 'family_car_garage_app'@'127.0.0.1';"
# 2. 恢复（目标必须为空；不会默认使用 DATABASE_URL）
pnpm backup:restore /var/lib/family-car-garage/backups/fcg-backup-<时间> \
  --target-url 'mysql://<账号>:<密码>@127.0.0.1:3306/family_car_garage_restore' \
  --confirm-empty-target --files-dir /var/lib/family-car-garage/private-restore
# 3. 用恢复库和恢复目录核对
DATABASE_URL=...restore PRIVATE_UPLOAD_DIR=/var/lib/family-car-garage/private-restore pnpm attachments:reconcile --verify-hashes
# 4. 确认无误后，停应用 → 切换 .env 的 DATABASE_URL / PRIVATE_UPLOAD_DIR → 启动
```

注意：`--target-url` 会出现在 shell 历史里，执行后清理历史，或用只对本次恢复有效的临时账号。

## 8. 上线检查清单

- [ ] `pnpm deploy:preflight` 0 FAIL；R1、R2 两行为 PASS
- [ ] `.env` 权限 600；主密钥已离线另存一份
- [ ] 四个数据目录权限 700，不在 `public/` 下
- [ ] Nginx：HTTPS、Basic Auth、`X-Real-IP $remote_addr`、`client_max_body_size`、`/sw.js` 不缓存
- [ ] `curl -I https://car.zhec.org/login` 能看到 `Content-Security-Policy`、`Strict-Transport-Security`
- [ ] 超管登录、强制改密、创建家庭成员账号
- [ ] cron 四项已安装；第一次备份 `backup:verify` 全 PASS
- [ ] 在另一台机器做一次恢复演练（第 7 节）
- [ ] 依赖安全更新已按用户决定处理（见 `docs/m13-report.md`）
