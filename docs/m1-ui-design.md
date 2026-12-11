# M1 UI 设计系统 — 设计与风险

- 状态：用户已于 2026-12-12 批准开始 M1；实现与验收已完成，待用户确认。分支 `m1-ui`（本地，未推送）。实现与设计的差异见第 5 节，验收结果见 `docs/m1-report.md`。
- 范围：设计令牌、深/浅/跟随系统主题、应用外壳（桌面侧栏、手机底栏、快捷记一笔）、现有页面的加载/错误/未找到状态、修复 M0 缺陷 D1。
- 不包含：新数据库表、VIN、AI、库存、保养引擎、新业务 API。

## 1. 现状（M0 核验）

- 样式已全部走语义令牌（`globals.css` 中的 CSS 变量映射到 Tailwind `@theme`），组件中几乎没有硬编码颜色。只有按钮、概览分段控件和登录页左侧品牌区写死了 `text-white`。
- 只有浅色主题，`viewport.colorScheme` 固定为 `light`。
- 桌面：固定左侧栏；手机：顶部栏 + 汉堡抽屉，无底部导航，无快捷录入。
- 列表已有空状态；没有路由级 `loading.tsx` / `error.tsx`。
- UI 测试多为“读取源码断言字符串”的设计约束测试（如 `auth-ui-theme.test.ts`、`dashboard-shell.test.ts`）。

## 2. 设计决策

### 2.1 令牌与主题

- 保留全部现有令牌名和浅色取值（已批准的浅色“车库”配色不变），新增深色取值。
- 新增令牌：`--primary-foreground`、`--danger-foreground`（实心按钮上的文字色）、`--hero` / `--hero-end`（登录页品牌区背景）、`--success-foreground` 不需要。
  - 原因：`primary` 同时用作按钮底色（白字）和文字/图标色。深色背景下同一个值无法同时满足两种对比度，所以按钮文字改用独立令牌。浅色下 `--primary-foreground` 仍是白色，视觉不变。
- 深色配色：近黑蓝灰底（`#0b1015`）、略亮的卡片面（`#121a22`）、低饱和青色强调（`#5ec4cc`，按钮上用深色文字），状态色降低饱和度。
- 主题选择：`light` / `dark` / `system`，默认 `system`。
  - 存储：非敏感 Cookie `fcg_theme`（`SameSite=Lax`，一年，`Path=/`），根布局在服务端读取并写到 `<html data-theme>`，避免首屏闪烁；不写数据库（`UserPreference` 表留待后续设计审查）。
  - `system` 通过 `@media (prefers-color-scheme: dark)` 生效，不需要脚本。
  - `viewport.colorScheme` 改为 `light dark`，`themeColor` 按媒体查询分别给浅/深色值。
- 数字：金额、里程等使用 `tabular-nums`。
- 动效：尊重 `prefers-reduced-motion`；毛玻璃只用于顶部栏和底栏（`backdrop-blur` + 半透明面），不影响可读性。

### 2.2 应用外壳与导航

- 桌面（≥1024px）：保留左侧栏（概览、车辆管理、超管的用户管理），底部账户区增加“外观”主题切换。
- 手机（<1024px）：
  - 顶部栏保留（品牌 + 菜单按钮，菜单抽屉保留现有无障碍行为和账户操作，并增加主题切换）。
  - 新增固定底部导航：概览、车辆、**记一笔**（突出的圆形主按钮，四栏中的第 3 栏）、菜单。用户管理仍只在菜单里，只对超管显示。避免把所有业务中心堆进底栏。
  - 页面底部留出底栏高度和 iOS 安全区（`env(safe-area-inset-bottom)`）。
- 快捷记一笔：
  - 打开一个底部弹层，先选车辆（只列出当前用户有权限且状态为启用的车辆；数据来自现有 `listVehiclesForUser`，ACL 不变），再选记录类型。
  - 记录类型按动力类型过滤，规则复用 `isEnergyTypeCompatibleWithPowertrain`：燃油/混动只有加油，纯电只有充电，插混/增程两者都有；维修保养对所有车辆可用。
  - 选择后跳转到现有页面并自动打开现有创建对话框：`/dashboard/vehicles/{id}/energy?new=FUEL|CHARGING`、`/dashboard/vehicles/{id}/service?new=MAINTENANCE|REPAIR`。页面在服务端校验参数，非法值忽略；客户端再按车辆状态和动力类型校验，打开后用 `router.replace` 去掉参数，防止刷新后重复弹出。
  - 不新增任何 API，写入仍走原有接口、鉴权、校验与审计。
  - 只有一辆可用车辆时跳过选车步骤；没有可用车辆时显示空状态并链接到车辆页。

### 2.3 页面状态

- ~~`src/app/dashboard/loading.tsx`~~：**已放弃**，原因见第 5 节。
- `src/app/dashboard/error.tsx`：客户端错误边界，显示通用错误信息与“重试”按钮，不显示错误详情（避免泄露服务端信息），开发环境下在控制台保留原错误。
- `src/app/dashboard/not-found.tsx`：车辆或记录不存在/无权限时的统一页面，文案不区分“不存在”和“无权限”，与现有 404 ACL 策略一致。

### 2.4 修复 D1

`getVehicleServicePageForUser`、`getServiceRecordForUser`、`getServiceItemForUser` 改为显式构造车辆 DTO（只取页面需要的字段），不再把带 Prisma 关系和 `Decimal` 的原始对象传给客户端组件。补充单元测试防回归。

## 3. 测试变更原则

- 不删除、不跳过任何测试。
- 少数测试断言的是旧的设计约束（例如“只允许浅色 `colorScheme`”“主按钮文字为 `text-white`”）。M1 有意改变了这些约束，相关断言改为同等严格的新断言（例如“支持 `light dark`”“主按钮文字使用 `text-primary-foreground` 令牌，浅色值为白色”），并在 M1 报告中逐条列出。
- 新增测试覆盖：主题 Cookie 解析与白名单、快捷记一笔的类型过滤、`?new=` 参数校验、D1 的 DTO 不含原始关系字段、外壳的底栏与无障碍属性。

## 4. 风险

| #   | 风险                                       | 缓解                                                       |
| --- | ------------------------------------------ | ---------------------------------------------------------- |
| U1  | 根布局读取 Cookie 会让登录页等变为动态渲染 | 这些页面本身已依赖会话，影响可忽略；构建输出中核对路由类型 |
| U2  | 深色下个别组件仍有对比度不足               | 两种主题桌面/手机截图逐页检查；按钮文字改用前景令牌        |
| U3  | 底部导航遮挡页面底部内容或对话框           | 主内容底部留白 + 安全区；对话框层级高于底栏                |
| U4  | 快捷入口被误认为绕过权限                   | 车辆列表来自现有 ACL 查询，写入仍走原接口；只是导航捷径    |
| U5  | 源码断言类测试与新结构冲突                 | 按第 3 节处理并逐条报告                                    |

## 5. 实现中的调整（与上文设计的差异）

1. **不加 dashboard 级 `loading.tsx`。** 加上后 Next 会先流式返回 200 再渲染 `notFound()`，无权限/不存在车辆的 HTTP 状态从 404 变成 200（页面内容仍是未找到页，没有数据泄露）。为保持 M0 的 404 ACL 语义，删除该文件，并加测试禁止它重新出现。以后若需要加载态，只能放在不会调用 `notFound()` 的子路由内，或用 `Suspense` 包裹局部组件。
2. **主题切换按钮用短文案。** 可见文字为“系统 / 浅色 / 深色”，`aria-label` 保留完整名称“跟随系统 / 浅色 / 深色”，避免侧栏内换行。
3. **修复既有字体重置。** `globals.css` 里未分层的 `button, input { font: inherit }` 优先级高于 Tailwind 的 `text-*` 工具类，导致按钮上的字号类全部失效（M0 前已存在）。改为放进 `@layer base`。这会让少数按钮的字号与以前略有不同（按代码本意显示）。
4. **新增令牌。** 除第 2.1 节外，还新增 `--overlay`（对话框/抽屉遮罩）、`--surface-glass`、`--body-glow`、`--selection`、`--selection-foreground`。
5. **深色配色写两份。** Tailwind 4 不支持 `@mixin`，所以 `[data-theme="dark"]` 和 `@media (prefers-color-scheme: dark) { [data-theme="system"] }` 各写一份相同取值；有测试保证两份和浅色声明的变量集合一致。
