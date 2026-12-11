# M1 验收报告 — UI 设计系统

- 日期：2026-12-12（Asia/Shanghai）
- 分支：`m1-ui`，基于 `main` @ `72e8833`；**未提交、未推送**
- 设计与风险：`docs/m1-ui-design.md`（第 5 节为实现中的调整）
- 结论：M1 范围内功能全部完成，门禁全部通过，隔离数据库端到端冒烟 41/41。等待用户确认。

## 1. 交付内容

| 项目       | 内容                                                                                                                                       |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| 设计令牌   | 浅色取值不变；新增深色配色及前景、遮罩、品牌区、毛玻璃等令牌；数字用 `tabular-nums`；尊重 `prefers-reduced-motion`                         |
| 主题       | 跟随系统 / 浅色 / 深色，默认跟随系统；Cookie `fcg_theme`（白名单解析，非法值回退），服务端写 `<html data-theme>`，首屏无闪烁；登录页也生效 |
| 主题切换   | 桌面侧栏与手机抽屉各一个；单选组语义、方向键切换                                                                                           |
| 手机外壳   | 固定底部导航（概览、车辆、记一笔、菜单），适配 iOS 安全区；顶部栏与底栏毛玻璃                                                              |
| 快捷记一笔 | 选车（仅当前用户有权限且启用的车辆）→ 按动力类型过滤的记录类型 → 跳到现有页面并自动打开现有创建对话框；不新增 API                          |
| 页面状态   | dashboard 级 `error.tsx`（不显示错误详情）与 `not-found.tsx`（不区分不存在与无权限）                                                       |
| D1 修复    | 维修记录与零件查询改为显式构造车辆 DTO，不再把含 `Decimal` 的原始 Prisma 对象传给客户端组件                                                |

### 新增文件

`src/lib/theme.ts`、`src/lib/quick-add.ts`、`src/components/theme-switcher.tsx`、`src/components/dashboard/mobile-bottom-nav.tsx`、`src/components/dashboard/quick-add-dialog.tsx`、`src/app/dashboard/error.tsx`、`src/app/dashboard/not-found.tsx`、`src/test/m1-ui.test.ts`、`docs/m1-ui-design.md`、本文件。

### 修改文件

`src/app/globals.css`、`src/app/layout.tsx`、`src/app/login/page.tsx`、`src/app/dashboard/layout.tsx`、能源与维修两个页面路由、`energy-record-page.tsx`、`service-record-page.tsx`、`dashboard-shell.tsx`、`dashboard-overview.tsx`、`ui/button.tsx`、`ui/dialog.tsx`、`service-record-queries.ts`、`service-item-queries.ts`、两个既有测试文件。

未改动：数据库 schema 与迁移、认证、权限、审计、任何 API、依赖版本。

## 2. 既有测试断言的修改（逐条）

没有删除或跳过任何测试。以下断言针对的是 M1 有意改变的旧设计约束，已改为同等严格的新断言，代码中均有 `M1:` 注释。

| 文件                    | 原断言                          | 新断言                                                                                                                                        |
| ----------------------- | ------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| `auth-ui-theme.test.ts` | `colorScheme: "light"`          | `colorScheme: "light dark"`，`themeColor` 含浅/深两个媒体查询项，`theme.ts` 中浅色值为 `#1F6F78`，根布局输出 `data-theme={theme}`             |
| `auth-ui-theme.test.ts` | 主按钮 `bg-primary text-white`  | 主按钮 `bg-primary text-primary-foreground`，按钮源码不含 `text-white`，且 `globals.css` 声明 `--primary-foreground: #ffffff`（浅色视觉不变） |
| `feedback-ui.test.ts`   | 危险按钮 `bg-danger text-white` | 危险按钮 `bg-danger text-danger-foreground`，按钮源码不含 `text-white`，且声明 `--danger-foreground: #ffffff`                                 |

## 3. 新增测试（`src/test/m1-ui.test.ts`，17 个）

- 主题 Cookie 解析白名单与默认值、Cookie 属性（`Path=/`、一年、`SameSite=Lax`、按需 `Secure`）。
- 深色与“跟随系统·深色”两份配色声明的变量集合与浅色完全一致。
- 主题切换的单选组无障碍属性。
- 快捷记一笔：各动力类型可用的记录类型；`?new=` 参数对非法值、不兼容类型、非启用车辆返回空。
- dashboard 布局使用 ACL 查询，只向客户端传最少字段。
- 手机外壳的底栏标记、安全区、两个主题切换实例。
- 错误页不输出 `error.message` / `error.stack`；未找到页文案。
- `src/app/dashboard/loading.tsx` 不存在（保护 404 语义）。
- D1 行为测试：模拟 Prisma 返回带 `Prisma.Decimal` 的原始对象，断言返回的车辆 DTO 只含纯字段。已确认在修复前的代码上 3/3 失败，修复后通过。

## 4. 检查结果

| 命令                   | 结果                           |
| ---------------------- | ------------------------------ |
| `pnpm prisma:validate` | 通过                           |
| `pnpm prisma:generate` | 通过                           |
| `pnpm lint`            | 通过                           |
| `pnpm typecheck`       | 通过                           |
| `pnpm test`            | 63 文件 / 640 用例通过，0 跳过 |
| `pnpm format:check`    | 通过                           |
| `pnpm build`           | 通过                           |

以上为所有改动完成后的最终一轮结果。

### 隔离数据库验证（临时 MySQL 8.4，端口 3317，已删除）

- 全新库执行迁移 + Bootstrap 后，M0 端到端冒烟脚本 41/41 通过；开发日志中“Only plain objects”错误为 0（D1 已消除）。
- HTTP 检查：默认 `data-theme="system"`；Cookie 为 dark 时输出 `dark`；非法 Cookie 回退 `system`；未登录的登录页也按 Cookie 生效；`color-scheme` 为 `light dark`；`?new=` 合法值页面 200，非法/不兼容值被忽略；超管访问不存在车辆返回 404 并显示新的未找到页。
- 浏览器目视检查（内置浏览器）：桌面浅色与之前一致；桌面深色概览、维修详情正常，主题跨页保持；手机深色与浅色底栏正常；抽屉内主题切换可用且写入 Cookie；记一笔对纯电车只显示充电/保养/维修，选择充电后进入能源页并自动打开“新增充电记录”对话框，URL 中的 `?new` 已去除。

## 5. 发现的问题与处理

| #    | 问题                                                                       | 处理                                |
| ---- | -------------------------------------------------------------------------- | ----------------------------------- |
| M1-1 | dashboard 级 `loading.tsx` 让未授权车辆返回 200 而不是 404                 | 删除该文件，加测试防回归            |
| M1-2 | 未分层的 `button, input { font: inherit }` 使按钮字号类失效（M0 前已存在） | 移入 `@layer base`                  |
| M1-3 | 侧栏中“跟随系统”换行                                                       | 可见文字改短，`aria-label` 保留全称 |
| D1   | 原始 Decimal 对象传给客户端组件                                            | 已修复并加行为测试                  |

R1–R4 未变化，见 `docs/development-status.md`。

## 6. 未验证 / 限制

- 未在真机 iOS/Android 上测试，仅用 375×812 视口模拟；安全区留白依赖真机验证。
- 没有自动化视觉回归测试；目视检查覆盖主要页面，未逐页覆盖所有对话框的深色效果。
- 端到端冒烟仍是手工脚本，未入库（R4）。
