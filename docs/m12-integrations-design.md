# M12 设计与风险：电商导入 / 地图 / PWA / 通知渠道

- 日期：2026-12-13（Asia/Shanghai）
- 分支：`m12-integrations`，基于 `main` @ `a9cd4c9`（M11 已本地合并入 main）
- 路线图通过条件：失败可降级；推送与缓存隐私验收；PWA 不缓存敏感 API / 附件
- PRD：4.3（站内提醒优先；可选邮件、PWA、Bark、微信合规渠道、Webhook、ICS；记录发送状态、重试、去重；后台任务不依赖网页）、4.5（商品链接自动读取仅限合法接口，失败回退截图 OCR / 手动）、4.7（PWA、地图可选；默认不追踪位置、不缓存敏感数据；不依赖地图 Key）
- 架构：网络发送走 outbox，外部通道可能重试，去重尽力而非 exactly-once；用户撤销授权 / 关闭通知后不再发送相关资料；PWA 禁止缓存敏感 API / 附件，退出清除本地缓存
- 遗留约定：V5“质保 / 套餐到期推送放 M12”（用户已同意）

## 1. 原则

1. **核心功能不依赖任何外部服务**：渠道、推送、地图、电商识别全部可关、可失败；失败只影响该通道，不影响站内提醒和记账。
2. **站内通知是唯一事实来源**：外部渠道只“转发”已经生成的站内通知，不另算提醒；发送时再次检查收件人状态和车辆权限。
3. **默认最少信息**：外部消息默认只说“有新提醒，请打开应用查看”，不含车辆名称；用户逐个渠道开启“显示详情”后才带标题和正文。任何时候都不发送 VIN、车牌、备注、金额、附件。
4. **不抓取电商页面**：没有可用的合法个人接口（淘宝、京东等开放平台面向商家，需要企业资质和授权），所以只在本地解析用户粘贴的分享文字，不发起任何网络请求；识别不了就手动填写或用 M11 图片草稿。
5. **不追踪位置**：不调用浏览器定位，不存坐标，不加载地图 SDK；只把已有的地点文字做成“在高德地图中搜索”链接，用户点击时才离开本站。

## 2. 范围

| 模块     | 内容                                                                                                                                                                                                                                                     |
| -------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 通知渠道 | 每个用户自己的渠道：Bark、企业微信群机器人、通用 Webhook（HMAC 签名）、浏览器推送（Web Push，PWA）。地址 / 密钥服务端加密，页面只显示尾号。可测试、可停用（停用即撤销，待发送的全部取消）。                                                              |
| 发送队列 | `NotificationDelivery`（outbox）：每条站内通知 × 每个有效渠道一行，唯一键去重；后台命令 `pnpm notifications:deliver` 用数据库租约单实例运行；失败按 1 分钟、5 分钟、30 分钟、2 小时、6 小时重试，第 6 次失败标记失败；连续失败多次的渠道自动暂停并提示。 |
| 到期提醒 | 质保（按结束日期）和服务套餐（按有效期）在 30 / 7 / 0 天各生成一次站内通知（V5）；跟随 M6 提醒任务每车一个事务运行；更正后未来未发送的取消，已发送保留。只按日期，里程到期仍只在页面显示。                                                               |
| ICS 导出 | `/api/calendar/ics`：当前用户可见车辆的保养到期日（M5 计划）与质保 / 套餐到期日，全天事件，下载文件。不提供订阅地址（订阅需要长期有效的免登录链接，泄露风险大，另行决定）。                                                                              |
| PWA      | `manifest`、图标、Service Worker：只缓存 `/_next/static/` 构建文件和离线页；页面、`/api/`、附件、导出一律不缓存。退出时清除缓存、退订本设备推送并停用对应渠道；退出接口返回 `Clear-Site-Data: "cache"`。                                                 |
| 电商导入 | 新建采购时可粘贴分享文字或链接：本地识别平台（淘宝、天猫、京东、闲鱼、拼多多、1688）、商品链接（去掉跟踪参数）、口令、商品标题，填入表单，由用户核对。不联网。识别失败提示改用手动或“AI 草稿”识别截图。                                                  |
| 地图     | 能源记录的站点 / 地点、维修记录的服务商 / 地点旁显示“高德地图”链接（`https://uri.amap.com/search?keyword=…`，不需要 Key）。`MAP_PROVIDER=none` 可全部关闭。                                                                                              |

**不在 M12**：邮件渠道（需要 SMTP 依赖，未经同意不新增依赖，见第 7 节）、微信公众号模板消息（需要企业认证）、短信、ICS 订阅链接、坐标存储和地图嵌入、电商订单 API 或页面抓取、离线编辑。

## 3. 数据模型（迁移 `20261220090000_notify_channels`）

- `NotificationChannel`：`userId`、`kind`（`BARK` / `WECOM_BOT` / `WEBHOOK` / `WEB_PUSH`）、`label`、加密目标（`ciphertext`、`iv`、`authTag`、`keyId`，内容是 JSON：地址、设备密钥、签名密钥或推送订阅）、`hint`（只给页面看的提示，如域名和尾号）、`endpointHash`（Web Push 订阅地址的 SHA-256，用于退出时按设备停用，唯一）、`showDetails`（默认否）、`status`（`ACTIVE` / `PAUSED` / `DISABLED`）、`failureCount`、`disabledAt`、`disabledReason`。`DISABLED` 后不可恢复（Trigger），用户重新添加即可。
- `NotificationDelivery`：`notificationId` + `channelId` 唯一；`status`（`PENDING` / `SENDING` / `SENT` / `FAILED` / `CANCELLED`）、`attempts`、`nextAttemptAt`、`lastError`（只有错误代码，不存响应内容）、`sentAt`、`cancelReason`。不存消息内容（发送时由站内通知生成）。只追加，状态单向（Trigger），禁止删除。
- `ExpiryReminder`：`vehicleId`、`sourceKind`（`WARRANTY` / `PACKAGE`）、`sourceId`、`dueDate`、`offsetDays`、`dedupeKey`（唯一）、`status`（复用 `ReminderStatus`）、`sentAt`、`cancelledAt`、`cancelReason`。身份列不可改，禁止删除（Trigger）。
- `Notification`：`reminderId` 改为可空，新增可空 `expiryId`；插入时必须且只能有一个来源（Trigger）；重建 `Notification_guard_update`，把 `expiryId` 也列为不可改；新增唯一键 `(expiryId, userId)`。
- `JobLease` / `JobRun` 复用：新任务名 `notification-delivery`。
- 审计追加：`NOTIFY_CHANNEL_CREATED`、`NOTIFY_CHANNEL_UPDATED`、`NOTIFY_CHANNEL_DISABLED`、`NOTIFY_CHANNEL_TESTED`、`CALENDAR_EXPORTED`。审计只记渠道类型、ID、结果代码，不记地址和密钥。

## 4. 发送流程

1. **入队**（每次运行先做）：对每个 `ACTIVE` 渠道，找出该用户在渠道创建之后、最近 7 天内、尚未入队的站内通知，`createMany(skipDuplicates)` 建 `PENDING`。渠道创建前的旧通知不补发。
2. **领取**：`updateMany where status=PENDING and nextAttemptAt<=now` 逐条改为 `SENDING`（原子领取）；超过 10 分钟仍是 `SENDING` 的视为中断，放回 `PENDING`（可能重复发送一次，见风险 N3）。
3. **发送前检查**：用户仍为 `ACTIVE`；渠道仍为 `ACTIVE`；用户当前仍能看到通知对应车辆（超管或有授权）；否则 `CANCELLED`（`USER_INACTIVE` / `CHANNEL_DISABLED` / `ACCESS_REVOKED`）。
4. **组装消息**：默认标题“家庭车库提醒”、正文“你有一条新的提醒，请打开应用查看”；`showDetails` 时用站内通知的标题和正文（只含车辆名称和项目，长度截断）。附带打开应用的链接 `APP_URL/dashboard/notifications`。
5. **出站**：复用 M3 的安全出站（`validateEndpointUrl` + `secureHttpRequest`）：只允许 https 和公网地址，逐个解析结果检查（防 DNS 重绑定），不跟随重定向，超时 10 秒，响应最多读 64 KB。自建 Bark 等本地地址须写在服务器 `NOTIFY_LOCAL_ENDPOINT_ALLOWLIST`。企业微信只允许 `qyapi.weixin.qq.com/cgi-bin/webhook/send?key=…`；Web Push 只允许已知推送服务域名（Google FCM、Mozilla、Apple、Microsoft）。
6. **结果**：2xx 为 `SENT`；404 / 410（推送订阅失效）直接 `FAILED` 并停用该渠道；其余按退避重试；连续 10 次失败的渠道改为 `PAUSED`，页面提示用户检查后恢复。

**Web Push**：按 RFC 8291（aes128gcm 内容加密）和 RFC 8292（VAPID，ES256 JWT）用 `node:crypto` 实现，不新增依赖。服务器密钥由 `WEB_PUSH_VAPID_PUBLIC_KEY`、`WEB_PUSH_VAPID_PRIVATE_KEY`、`WEB_PUSH_SUBJECT` 提供，`pnpm notifications:vapid` 生成一对密钥（只打印到终端）；没有配置时浏览器推送不可用并说明原因，其他渠道不受影响。渠道密钥加密使用 `NOTIFY_MASTER_KEY`（与 AI 主密钥分开，可单独轮换）；没有配置时不能添加渠道。

## 5. 权限与隐私

- 渠道只属于创建者本人：只有本人能查看、测试、修改、停用（超管也不能看别人的渠道地址，只能在用户被禁用时由系统自动取消发送）。
- 外部消息的收件范围 = 站内通知收件人；访问权限撤销、用户禁用、渠道停用后，未发送的全部取消，已发送的无法撤回（页面说明）。
- 退出登录：浏览器先退订本设备推送并停用对应渠道，再清除 Service Worker 缓存；退出接口加 `Clear-Site-Data: "cache"`。
- ICS 导出和 CSV 导出一样只用当前登录状态、只含可见车辆，记审计；文件只含车辆名称、项目和日期。
- 地图链接只在用户点击时把地点文字交给高德；页面说明这一点。

## 6. 代码

- `src/server/notify/`：`notify-crypto.ts`（AES-256-GCM，独立 AAD）、`notify-channels.ts`（校验、加密、提示）、`notify-transports.ts`（Bark、企业微信、Webhook、Web Push）、`web-push.ts`（RFC 8291 / 8292）、`notify-delivery.ts`（入队、领取、发送、重试、租约）、`notify-management.ts`（渠道增改停测）、`notify-queries.ts`、`notify-http.ts`。纯函数（退避、消息组装、ICS、分享文字识别）放 `src/lib/`。
- `src/server/reminders/expiry-reminders.ts`：到期提醒同步，`runReminderJob` 每车事务里在保养提醒之后调用。
- 接口：`/api/notification-channels`（GET 列表 / POST 新建）、`/api/notification-channels/[id]`（PATCH 显示详情、恢复）、`/api/notification-channels/[id]/disable`、`/api/notification-channels/[id]/test`、`/api/notification-channels/push/revoke`（退出时按设备停用）、`/api/calendar/ics`、`/api/admin/notification-jobs`（超管手动运行一次发送）。
- 页面：`/dashboard/notifications/channels`（渠道管理与发送记录）；日历页加“导出 ICS”；采购新建表单加“粘贴分享文字”；能源 / 维修详情加地图链接。
- PWA：`src/app/manifest.ts`、`src/app/icon.tsx`、`src/app/apple-icon.tsx`、`public/sw.js`、`public/offline.html`、注册组件（仅登录后的页面）。
- 命令：`pnpm notifications:deliver [--loop]`、`pnpm notifications:vapid`。

## 7. 待用户决定

1. **邮件渠道**：需要引入 SMTP 依赖（如 nodemailer），按规则未经同意不新增依赖，本阶段不做。
2. **ICS 订阅链接**：日历软件自动同步需要免登录的长期链接，本阶段只提供下载。
3. 默认值（可改）：外部消息默认不含详情；到期提醒 30 / 7 / 0 天；重试 5 次；连续 10 次失败暂停渠道；只补发渠道创建后 7 天内的通知。

## 8. 风险

| #   | 风险                                             | 处理                                                                                      |
| --- | ------------------------------------------------ | ----------------------------------------------------------------------------------------- |
| N1  | 外部渠道泄露车辆信息（锁屏、群聊）               | 默认不含详情；逐渠道开启；从不发送 VIN、车牌、金额、备注                                  |
| N2  | 渠道地址被用来打内网（SSRF）                     | 复用 M3 安全出站；本地地址需服务器允许列表；企业微信、推送服务域名白名单                  |
| N3  | 发送后、标记前中断导致重复                       | 去重尽力而为（架构已说明）；10 分钟后重发，最多重复一次                                   |
| N4  | 撤销权限后仍发送                                 | 发送前重新检查用户状态、渠道状态和车辆权限                                                |
| N5  | Web Push 实现错误                                | 单元测试用接收方私钥解密验证加密结果、验证 JWT 签名；真实浏览器推送需实测（可能“未验证”） |
| N6  | Service Worker 缓存敏感页面                      | 只缓存构建文件和离线页；源码测试 + 浏览器检查 Cache Storage；退出清缓存                   |
| N7  | 分享文字识别错误                                 | 只填表单，由用户核对；不联网；识别不了就手动                                              |
| N8  | 迁移改 `Notification`（可空列、重建 Trigger）    | 升级路径测试：旧通知不变、只读时间仍只能设一次、旧数据无漂移                              |
| N9  | 真实第三方服务（Bark、企业微信、推送服务）未实测 | 端到端用本地假接收服务；真实服务需用户提供自己的设备 / 群机器人后另行验证                 |
