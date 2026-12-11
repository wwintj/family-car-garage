# FCG 2.0 — 技术架构与里程碑

状态：候选设计，M0 对真实工程核验后调整；不直接执行迁移。

## 1. 架构原则

保留模块化单体：Next.js App Router / React / TypeScript / Tailwind / shadcn / Prisma / MySQL。现有 src/app、src/components、src/lib、src/server、prisma/migrations 约定优先；新功能按领域划分。Server-only 服务负责鉴权、校验、事务、审计；API/Server Actions 与 AI 工具复用同一服务，不另建绕过门禁的通道。保持原部署、Node/pnpm lockfile 和版本兼容；升级依赖需单独说明并验收。不要求 Redis、独立向量数据库、微服务或新框架。

## 2. 数据设计候选（命名非强制）

| 领域 | 候选实体与关系 |
|---|---|
| 车辆 | Vehicle（现有）、VehicleTechnicalProfile、VehicleSpecification、VehicleStatusObservation、OdometerObservation；技术资料区分原厂与当前配置 |
| 知识库 | Document、DocumentVersion、DocumentChunk、SourceReference、RuleDraft；私有 Attachment 与车辆授权关联 |
| 养护 | MaintenanceItem、MaintenanceRuleVersion、VehicleMaintenancePlan、MaintenanceCompletion、ReminderOccurrence、NotificationDelivery；规则版本可追溯 |
| 零件 | PartCatalog、PartCompatibility、PartPurchase/Line、InventoryBatch、InventoryMovement、PartInstallation；关联原有 ServiceRecord/ServiceItem |
| 改装/质保 | ModificationProject、ConfigurationChange、WarrantyPolicy、WarrantyClaim、ServicePackage |
| 财务/能源 | 复用 EnergyRecord/Version、ServiceRecord/Version；新增独立 Expense、采购/退款/领用来源关系；现金与消耗成本分别聚合 |
| AI | AiProviderConfig、AiTaskRoute、AiUsage、AiDraft、AiConversation（如需要）；不存密钥明文或敏感原始请求日志 |
| 个性化 | UserPreference、VehicleCover；车辆授权必须继承 |

遵循既有不可变记录及版本约定，避免每个领域重复存储同一事实。稳定业务 ID 与版本快照分离；来源业务 ID/版本 ID、occurredAt 与 recordedAt 明确区分；旧版本不重复统计。工单、领用、安装、规则完成等通过明确关系联动。对历史工单更正采用补偿流水/版本化关联，禁止直接删旧库存流水。所有候选实体必须在对应里程碑设计审查后才落实迁移。

## 3. 关键算法与一致性

- **时间和里程**：业务日期沿用已有 business-time 约定（核验时区，面向中国家庭建议 Asia/Shanghai）；UTC 存储时间戳，日历周期使用业务日期，月末与闰年有测试。里程按有效观测时间解析，手工/业务记录/外部来源有 provenance、外部幂等键和冲突状态。缺失与零分开。允许历史补录，不以最大里程简单代替最新合法观测。
- **保养规则**：确定性引擎输入当前有效规则、最近有效完成事件、里程/日期与动态厂家提示；分别计算各阈值，任一到期规则显示最早触发条件。日期与里程提醒独立；无基线显示待确认；检查/补充与更换分别定义重置行为。规则更正、补录、工单更正触发可重放重算，已发送通知保留、未来旧通知取消。状态型检查不虚构日期。
- **库存**：数量 Decimal 与单位换算明确（瓶/升等）；批次成本与出库分配固定规则（建议 FIFO 或用户明确批次），不直接修改历史；事务及数据库行锁、幂等提交、防负库存。更正产生补偿流水，失败整体回滚；测试并发、重复提交与部分退货。
- **费用**：Decimal，不以浮点计算金额；现金口径按付款/退款日期，车辆消耗口径按领用/发生时间；库存购入与领用不重复计入同口径。未知值不冒充0，估算与实际分开。历史数据旧口径需要记录迁移/解释，禁止猜测补齐。
- **定时任务**：独立 CLI worker/cron 或经过审查的单实例 worker；使用 DB 状态、唯一去重键、租约或事务锁，失败重试与记录。站内提醒先行；网络发送通过 outbox，外部通道接受可能的重试，去重尽力实现而非承诺 exactly-once。用户撤销授权/关闭通知后不再向其发送相关资料。

## 4. VIN、资料与私有附件

Provider 接口分为 VIN 解析、官方文档发现、车辆状态读取；具备 capability/market/model-year 限制、明确未实现/不可用状态。BMW/Fleet 或五菱未证实的接口不得硬编码成已支持；禁止凭空推断完整 VIN 内容，不能绕过访问限制；使用授权官方入口、手动链接、上传作为替代。外部 VIN 查询需显式授权。

文件保存到私有持久目录（沿用部署基线），随机存储名，元数据、hash、大小与 MIME；上传限制、路径穿越和文件执行防护、访问授权及审计。数据库与文件不能靠单个 SQL 事务实现原子性，采用临时区、提交状态/补偿清理及恢复检测。文档解析隔离，限制大小/页数/时间；保存页码、章节、文本定位、文档版本。先 MySQL 全文/结构化检索，后续需要再评估 embeddings；检索前后均校验授权。官方资料遵守授权和版权，不将受限手册公开打包进 repo。

## 5. AI Gateway

统一接口例如 `AiProvider`、`AiGateway`、`TaskRouter`、`ToolRegistry`（具体名称由现有约定决定）。OpenAI-compatible 先实现可配置 Base URL、模型、密钥、连接测试、文本/视觉/JSON/工具能力；其他协议逐步适配；本地模型是可选授权的受控 endpoint。Provider 密钥用服务器主密钥加密，主密钥不与密文同存、不提交 Git；配置返回只显示遮蔽值。仅超管配置，记录变更审计（无密钥）。

出站策略：自定义 URL 防 SSRF（协议、解析、重定向、DNS/IP 校验，阻止 metadata、非授权内网；本地 Ollama 等需显式 allowlist，独立策略），限制网络超时与响应大小；供应商回退须符合用户选择和数据授权。请求最小化，敏感标识默认脱敏，上传附件单独确认。预算使用 token usage 与用户配置价格计算并标明估算；原子额度预留、并发限制、失败释放/结算，未知价格不能假称精确预算。AI 不可用不影响核心业务。

工具：严格 schema 与白名单、按当前用户授权查询指定车辆；模型只提出草稿，正式写入通过用户确认、服务层二次鉴权、幂等及审计。文件/网页/模型输出为不可信数据，不能覆盖安全规则，不得直接运行 SQL、Shell、任意 HTTP 或读取凭据。输出引用实际检索到的文档版本/页码、业务记录 ID；证据不足明确提示。单元测试用 mock provider，不需要真实付费 key；实测需用户授权及独立测试配置。

## 6. 部署与安全

尊重原 Nginx Basic Auth + 应用 Session、首次改密门禁、secure/httpOnly/sameSite、APP_URL 同源检查、车辆 ACL、审计 Trigger、角色规则。新 API、附件、AI、导出、通知和搜索均不得绕过这些规则。开发环境隔离；生产凭据不得读出、打印或提交，严禁在 M0 使用生产 DB 或执行 migrate deploy。生产切换另行审批，备份数据库与私有文件并验证恢复；迁移前检查兼容性，优先增量迁移与前向修复。不可随意回滚迁移或清空数据。PWA 禁止缓存敏感 API/附件；退出清除适用的本地缓存。

## 7. 里程碑和独立验收门槛

| 阶段 | 交付与通过条件 |
|---|---|
| M0 接管 | 本地仓库、版本/分支/HEAD、工作区、原设计文档和实际代码核验；隔离环境 lint/typecheck/test/build/Prisma 检查报告；文档与进度文件建立，不开发新业务 |
| M1 UI | 桌面/手机设计系统、主题、导航、现有流程不回归；真实页面空/错/加载状态，匿名视觉验收 |
| M2 车辆 | VIN Provider 框架与手动降级、技术档案、统一状态/里程、匿名三车型场景；数据来源及异常处理 |
| M3 AI 基础 | BYOK、多模型路由、安全出站、权限、限额、mock 测试；AI 关闭不影响核心功能 |
| M4 附件与知识库 | 私有文件 ACL、官方手册导入、RAG 检索、来源定位和规则草稿；合法官方自动获取只在实测可用时启用 |
| M5 规则引擎 | 时间/里程/首次/CBS/检查/自定义，历史补录、规则版本；确定性测试 |
| M6 提醒与履历 | 零件履历、日历、站内提醒、去重、重算、后台运行；刹车油端到端匿名验收 |
| M7 库存 | 采购、批次、适配、流水、成本及采购渠道/链接；并发及退货测试 |
| M8 工单联动 | 多项目维修工单、库存领用、完成周期、费用及履历；事务回滚、更正补偿测试 |
| M9 改装与质保 | 计划、原厂/当前配置、套餐、质保提醒；保留历史与合规待核实信息 |
| M10 能源财务 | 油电差异、家充、两口径成本、费用对比与导出；缺失/估算/更正边界测试 |
| M11 Copilot 业务 | RAG、问答、商品/工单 OCR、自然语言草稿、确认写入；越权/注入测试 |
| M12 外部便利能力 | 电商导入、可选地图、PWA、通知渠道、ICS；失败可降级，推送/缓存隐私验收 |
| M13 正式发布 | 隔离验收、备份恢复演练、安全审查、迁移计划；需用户明确批准才部署 |
| M14 可选扩展 | BMW/五菱/其他品牌合法接口与只读 OBD、快捷指令；按实际兼容性，不阻塞发布 |

每阶段只做批准范围，先记录设计及风险，再改代码与测试；工作区干净且有证据才标记完成。测试失败保留报告，不跳过/弱化测试来制造通过；不能运行则标明未验证。每阶段更新 docs/development-status.md，记录 commit、变更、测试、阻塞、下一步。Git 不强制覆盖、不 reset/clean 用户文件、不未经批准 push 或部署。M0 可建立本地文档提交，但不擅自推远程；后续按用户批准的分支策略提交。
