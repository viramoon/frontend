# 前端模块地图

从[总仓总览](https://github.com/viramoon/fertile/blob/main/docs/agent-map.md)查运行进程、数据目录、安装与回滚，从[页面清单](architecture.md)查路由。这里是 Web 托管的 SPA。浏览器没有数据库、常驻工作进程或云盘客户端。历史阅读、研究任务、回测、Paper 与交易各自鉴权。初始化 issue #1 的文档范围只适用于当时的初始化工作。后续交付必须遵守 [AGENTS.md](../AGENTS.md) 的功能依赖、生成和测试规则。

从 [Web 契约生成](build.md#更新生成客户端)追踪代码格式和底层别名。[实际系列](../src/domain/market/reference.ts)用于[缺口链接](../src/app/routes/coverageLinks.ts)、[点时响应核验](../src/api/seriesOverlay.ts)和[原始波动率点](../src/components/SeriesSurface.tsx)。[账户单位](../src/features/portfolio/HoldingUnits.tsx)区分报价金额和权益市值。验收见[离线核对](../RUNBOOK.md#核对合约身份和金额)。

## 从页面定位代码

表中「可用」指已接到正式界面。「需配置」还要在 Web 或 Finance 配置对应授权和输入。「实验」仅走带 Fixture 标记的本地回放。最右列的文件名均位于 [src/testing](../src/testing)，在仓库根执行 `pnpm exec vitest run src/testing/文件名`。测试使用[合成输入](data-guard.md)。受管站点的浏览器只通过同源 Web 访问应用、接口和管理页。下表的匿名健康概览和独立回放仅适用于未启用游客看板的开发环境。行情时间按面板标注的时区显示，协议时间点按 UTC，价格、收益及数量的精确值保留十进制字符串。空值按各接口定义保留未知。

| 状态与路由 | 调用者、实现、读写和权限 | 合成检查与恢复 |
| --- | --- | --- |
| 可用 · 受管入口 | [Audience](../src/app/routes/Audience.tsx) 按会话切换工作台和[游客看板](../src/app/routes/GuestBoard.tsx)（支持日收益与策略曲线键盘逐点检视、90 日热力图纯 `BigInt` 四档双极色深与单焦点方向键漫游、`CLS = 0` 常驻检视读数槽、紧凑热力切换与 UTC 等宽时间戳，严禁出现行情/选股/自选/回放词条）。游客只读公开内容，持有者可在 `/settings/publication` 管理发布范围，通过 `/settings/integrations` 进入同站生产机配置 | `guest-board.test.tsx`、`ux-research-visuals.test.tsx`、[浏览器检查](../scripts/visual-guest.test.mjs)。核对[失效与退出](architecture.md#受管生产机的公开入口) |
| 可用 · 工作台外壳 | [AppRoutes](../src/app/routes/AppRoutes.tsx) 按 [registry](../src/app/routes/registry.ts) 组合功能，并在 1728px（MBP 16" XDR）、2440px（4K 150%）与 3200px（4K 100%）三档大屏对全部非 `/blog*` 工作台路由同步对齐顶栏、状态条与工作区宽度（`/workspace` 自动升至 3–4 列，原生 4K 1x 平滑放大基准字号）；[TerminalNavigation](../src/app/routes/TerminalNavigation.tsx) 渲染四域二级浮层（支持方向键跨一级域切换与直入二级链接巡航）与 `< 1080px` 抽屉四域胶囊速筛及即时搜页，[InstrumentSearch](../src/app/routes/InstrumentSearch.tsx) 集成四域工作台页面速达（无匹配标的时支持 `↑/↓` 键盘选择与 `Enter` 直达），[ContextSubBar](../src/app/routes/ContextSubBar.tsx) 在 `/strategies/:id` 等子路由保持页内子工作台（`< 640px` 单行渐隐横滑），[SessionCapsule](../src/app/routes/SessionCapsule.tsx) 在所有页面显示会话状态、60 分钟对齐倒计时、无刷新公开范围入口及安全退出，[SystemStatusStrip](../src/features/dashboard/Dashboard.tsx) 在非 `/blog*` 页面渲染可交互健康呼吸灯带与四路熔断语义胶囊。主题令牌见 [tokens.css](../src/app/tokens.css)。[AdminSession](../src/app/routes/AdminSession.tsx) 按 `me/capabilities`、会话代际与产品卸载私有视图，经 [useAdminSessionRenewal](../src/hooks/useAdminSessionRenewal.ts) 在显式交互与路由切换时节流续期并严格隔离带 `X-Fertile-Background-Poll: 1` 的后台轮询，并订阅 `/api/v1/events` 的 `job`/`alert`/`backup`/`reset` 事件失效对应查询缓存。[adminWeb](../src/api/adminWeb.ts) 用会话 cookie、Origin 和 CSRF，请求不存令牌 | `admin-session.test.tsx`、`admin-session-renewal.test.tsx`、`first-screen-health-deck.test.tsx`、`routes.test.tsx`、`ux-research-visuals.test.tsx`、`stage2-visuals-decimal.test.tsx`、`visual-market.test.mjs`。遇到离线先恢复连接，退出未确认时重试退出 |
| 需配置 · `/dashboard`、`/trading`、`/workspace` | `/dashboard` 置顶 [FirstScreenHealthDeck](../src/app/routes/FirstScreenHealthDeck.tsx)（仅非受管开发环境允许匿名查看健康概览与四路 Finance 熔断拆解，管理员按已获准产品懒加载 [FirstScreenAdminCards](../src/app/routes/FirstScreenAdminCards.tsx) 置顶优先处置提醒条与四联态势卡，`< 768px` 与 `?market=replay` 默认折叠），下方衔接 [仪表盘](../src/features/dashboard/Dashboard.tsx)、[BenchmarkStrip](../src/features/market/BenchmarkStrip.tsx)（支持点击联动主图焦点）、[交易页](../src/features/trading/Trading.tsx)与 [MarketTerminal](../src/features/market/MarketTerminal.tsx)（`/trading` 提供「纯盘口逐笔 / K 线+盘口+逐笔」切换、`?backtest_job=` 自动叠加及按需展开的只读 [DecisionSignalsDrawer](../src/components/DecisionSignalsDrawer.tsx)）。`createWebMarketAdapter` 读报价、分钟、小时和日线历史（支持复权与向左续读，`1W` 仅在显式合成回放中可选）、盘口、覆盖/投影探针和实时流，保存自选和焦点，生产采集范围由生产机配置决定，要求 `restricted_market_data` | `first-screen-health-deck.test.tsx`、`market-web.test.tsx`、`market-workspace.test.tsx`、`wave3-lineage-flows.test.tsx`、`wave4b-data-entrypoints.test.tsx`。`?market=replay` 为实验。盘口断序须清空并重建快照 |
| 需配置 · `/market/radar`、`/market/coverage`、`/calendar` | 同一行情权限下用[雷达](../src/features/radar/README.md)、[覆盖](../src/features/minute-coverage/README.md)（区分 `EQUS.MINI`、`ThetaData` 与 `IBKR` 来源标识，并在缺口表上方展示四类原因 UTC 色带）和 [readRulesCalendar](../src/api/calendarWeb.ts) 读交易日、分钟缺口、`pending_backfill_window`、源水位（`market/radar/watermarks`）、当日 `PartitionReceiptDrilldown` 及外部候选；置顶 [CausalLineageBar](../src/components/CausalLineageBar.tsx)「数据采集供给链」并接入 [SymbolBadge](../src/components/SymbolBadge.tsx) 10 项跨模块菜单 | `market-radar.test.tsx`、`minute-coverage.test.tsx`、`decision-calendar.test.tsx`、`wave3-lineage-flows.test.tsx`。缺源先检查采集和发布，不能填补为零 |
| 需配置 · `/options/*` | [期权](../src/features/options/README.md)经 [watchOptionFlow](../src/api/optionsFlowWeb.ts)、[OptionsExtraPanels](../src/features/options/web/OptionsExtraPanels.tsx) 和行情适配器读逐笔、单端点汇总流水（`options/flow`）、历史分钟批次（`options/history`）、场所深度（支持自定义标的查询）、OI、热力图（含已计价/未计价覆盖徽章与逐笔/日终量分列）和敞口；支持 `?instrument=` 常用标的快捷关联与点击期权链合约行免手填 `ConId` 联动 | `options-web.test.tsx`、`options-flow-live.test.tsx`、`wave3-lineage-flows.test.tsx`、`wave4b-data-entrypoints.test.tsx`。断流先核对游标，重置后重新读快照 |
| 需配置 · `/portfolio`、`/portfolio/risk` | `portfolio` 产品下由 [readPortfolio、readAccounts](../src/api/portfolioWeb.ts) 与 [subaccountsWeb](../src/api/subaccountsWeb.ts) 读写组合（账户余额与盈亏附 `≈` 千分位伴随读数与现金/保证金比例条，持仓置顶多空与集中度态势摘要带并配权重/未实现盈亏微条，资产与行业敞口配多段堆叠配置条，净权益曲线附出入金锚点与 TWR 切换，含渐进展开单仓位 `rho` Greeks 与净 `Rho`；风险页提供极性顶边与期权覆盖微条、带 25% 始源金阈值刻度的集中度横条、纯 `BigInt` 滚动峰值水下回撤面积 SVG 曲线与深度条）、管理员实体账户卡独立展示 IBKR 券商只读估值与流动性分项、初始资金核验原因、内部资金树/券商双对账状态（只读估值严格独立于 `verified_capital` 与执行预检）及三栏交易授权/实际执行/阻断原因（Paper 与 Live 独立持久交易授权无固定到期，旧短期许可保留到期提示且不静默升级）、虚拟子账户分配（含父子资金树三段分区条与分配草稿预检对比条）、Paper（冰青）与 Live（始源金+琥珀风控）双通道策略绑定（[单一账户审批目录](../src/hooks/useAccountStrategies.ts)核对策略标识、版本和完整摘要，换绑三步状态机步进器、执行模式当前→目标对照胶囊与开启另核对修订）、父子双层事前风控（含父级本金三段分区条）、按需展开的 [SubaccountAuditLedgerPanel](../src/features/portfolio/SubaccountAuditLedgerPanel.tsx)（`accounts/subaccounts/audit`）与逐日五桶已实现堆叠图（假设信号独立隔离）；置顶「资金风控与五桶归因链」及 [StrategyRefCapsule](../src/components/EntityPopover.tsx) | `accounts.test.tsx`、`portfolio-risk.test.tsx`、`subaccounts-execution.test.tsx`、`broker-valuation-subaccounts.test.tsx`、`persistent-trade-auth.test.tsx`、`account-strategies.test.tsx`、`stage2-visuals-decimal.test.tsx`、`wave3-lineage-flows.test.tsx`、`wave4b-data-entrypoints.test.tsx`。实验用 `?portfolio=replay` |
| 需配置 · `/research-library`、`/strategies?library=studies` | `strategy_research`。`readLibrary` 与 `researchLibrarySummary` 只读资料 v1/v2 及结构化目录摘要（展示有效期/陈旧原因、原件文档与原表速览、研究卡就绪度进度条、研究卡筛选、卡片血缘与跳至研究任务，单序列走势支持指针悬停与较首期纯 `BigInt` 百分点差值），`studiesWeb` 只读 Google Drive 任务（置顶四段任务态势条、7 阶只读流水线步进器、纳入/排除比例条、GPU 档位胶囊与四源分段就绪矩阵）、单源或多来源补数及 Colab 状态，核对历史日线 v2（超额收益对照条）、事件 v3（策略 vs 基线对照微条与两段式有效样本留存漏斗条）与矩阵/GPU `research.v4`（实测耗时甘特条、流光分片条、GPU 租约呼吸徽章、四态审核漏斗与试验门槛直方图），[ResearchCapacityPanel](../src/features/research/ResearchCapacityPanel.tsx) 读取 `research/capacity` 并以算力插槽卡（含剩余租约分钟进度条）展示会话、节点与活跃计划 | `study-evidence.test.tsx`、`study-plans.test.tsx`、`w5a-watermarks-v4-lineage.test.tsx`、`wave3-lineage-flows.test.tsx`、`ux-research-visuals.test.tsx`、`stage2-visuals-decimal.test.tsx`。全程零 Web Storage 写入 |
| 需配置 · `/strategies`、`/factors`、`/backtests` | [webResearch](../src/api/researchWeb.ts) 与 [decisionSignalsWeb](../src/api/decisionSignalsWeb.ts) 在研究权限内读写策略版本（含 `conflict_rules`、4 栏 `depends_on` 内部组件依赖及预热流水线 DAG、Sleeve 预算权重微条与候选池态势摘要条）、按需查看决策信号流水、提交仿真、查询队列租约态势（`backtests/worker-status` 三段式比例条）与两步取消作业（`backtests/{id}/cancel`），展示配置回测 4 卡核心指标与多作业对照表极性 `Δ` 差值胶囊，读因子定义（含 5 阶治理晋级步进轨、3 秒样本外/主窗口四卡摘要带、锁定参数、许可边界与对标因子快跳）、联动十字光标的滚动 IC 与分组净值、上三角发散色阶共线性热力矩阵、跨阶段 Rank IC 衰减叠加图、带始源金基准刻度的零轴双极分位收益与费蚀条、历史多轮评价与 `factors/screener`（含全截面分布直方图、截面极性/时效摘要条、精确十进制列排序与适用边界/费蚀展示）。共享 [ResearchLineageView](../src/components/ResearchLineageView.tsx)（含三段式脉络条、按组合权重映射边宽的有向证据流拓扑图、琉璃指标胶囊、主题与可见分区服务端筛选、游标续页及许可到期展示） | `research-web.test.tsx`、`factor-screener.test.tsx`、`backtests.test.tsx`、`w5a-watermarks-v4-lineage.test.tsx`、`wave3-lineage-flows.test.tsx`、`ux-research-visuals.test.tsx`、`stage2-visuals-decimal.test.tsx`。作业状态不明先查原键 |
| 需配置 · `/strategies?library=lab` | [策略实验室](../src/features/research/README.md#策略实验室)在研究权限下经 [strategyLabWeb](../src/api/strategyLabWeb.ts) 关联文档、因子和策略并提供跨工作台直达桥接，提交开发样本回测（展示纯 `BigInt` 样本外泛化差摘要带，`RunComparison` 提供纯 `BigInt` 精确 `变化 (Δ)` 第四列，回撤极性自动反转），单独按回测编号确认启停本机信号。持有账户权限时可将已审核编号预填到子账户工作台。`view=research` 经 [labStudiesWeb](../src/api/labStudiesWeb.ts) 分页核对研究轮次（含多轮假设演进与验证夏普轨迹、4 阶漏斗留存进度条、同轮验证期零轴双极对照条、Huber 验证损失相对上限量尺、特征归因双向发散条、45° 校准曲线 SVG、最低验证损失早停锚点与前瞻分组微柱）、框架与数据反馈（`view=feedback` 置顶五态反馈健康分布条与补采 4 阶交付步进轨）、模型及试验 `变化 (Δ)` 对照结果。`view=execution` 保留历史单窗回执与显式停用，账户开关归子账户工作台 | [合成检查](../src/testing/strategy-lab.test.tsx)、`ux-research-visuals.test.tsx`、`stage2-visuals-decimal.test.tsx`。状态不明时刷新目录，核对启用的版本与回测编号 |
| 需配置 · `/strategies?library=paper`、`/review-journal` | [Paper](../src/api/paperStrategiesWeb.ts) 在研究权限下登记只读版本（子策略列表内联票数占比微条）并提供「去子账户核对已批准方案 ↗」。仅按策略标识和版本筛选已批准的分钟运行方案，由持有者核对摘要、标的和参考输入后选择。含指数的模板仅支持历史回放。[复盘日志](../src/features/review/README.md) 支持 URL 参数内存预填（保存前零 Web Storage 写入）、6 类关联分布条、带计数徽章的分类胶囊、`1728px+` 左右分栏与已保存行情 `SymbolBadge` | `paper-strategies.test.tsx`、`review-journal.test.tsx`、`wave3-lineage-flows.test.tsx`。云盘状态未知时核对该版摘要 |
| 需配置 · `/alerts`、`/settings/*`、`/system` | [OperationsRoutes](../src/app/routes/OperationsRoutes.tsx) 置顶「数据采集供给链」，`/alerts` 置顶可见事件 3 秒严重度/待确认态势摘要带，提供「卡片视图 / 紧凑表格」切换、服务端未确认拉取（`?unacknowledged=true`）、重复归并计数、DND/汇总投递明细、行内渐进静默与按需静默审计；`/settings/notifications` 支持 `reminder_seconds` 编辑与跨午夜 24 小时静默时段可视化时间轴；`/settings/integrations` 提供连接器四步晋级步进轨、过期安全的生产机服务态势条与水位卡四段分区覆盖条；`/system` 接入 [systemProbesWeb](../src/api/systemProbesWeb.ts) 按需展开 `/healthz/ready`、`/api/v1/market/status`、`/api/v1/market/subscriptions` + `/api/v1/market/subscriptions/budget` 订阅槽位与券商线路预算量表、外部依赖 `0–500ms` 延迟微条、Drive 1 小时 RPO 年龄量尺与四节点备份链步进轨、四阶 WAL 水位流水线及 `/api/v1/quality/finance-gaps` 实时缺口检索 | `operations-web.test.tsx`、`integrations-web.test.tsx`、`ux-research-visuals.test.tsx`、`stage2-visuals-decimal.test.tsx`、`visual-production.test.mjs` |
| 可用 · `/blog`、`/blog/:slug` | [博客](../src/features/blog)仅显示 Web 公开发布的文章和分页，私有资料库不接入博客 | `blog.test.tsx`。找不到文章时核对发布时间与 slug |

[domain](../src/domain/README.md) 维护无 UI 依赖的精确运算、纯 `BigInt` 金融展示量纲分级格式化（[decimal.ts](../src/domain/decimal.ts)）、研究和行情规则，[共享组件](../src/components/README.md) 负责展示和图表，[hooks](../src/hooks/README.md) 管理生命周期。[API 入口](../src/api/index.ts) 配置唯一 Web client。`openapi/web.commit` 和 `openapi/web.openapi.json` 由[生成脚本](../scripts/gen-web-client.sh)根据已合入 Web 的完整提交更新。生成目录、锁文件依赖和第三方声明按[构建说明](build.md)维护。部署只交付完整 `dist/`，不单独启动服务。

## 从阅读区追踪证据

```mermaid
sequenceDiagram
    participant A as 上游研究方
    participant D as Google Drive
    participant F as Finance 协调进程
    participant W as 同源 Web
    participant R as 资料与研究任务页面
    A->>D: 向唯一入口投递任务包
    F->>D: 核对任务与云端数据
    F->>F: 按任务版本与许可安排补数
    F->>D: 同步并读回核验所需分区
    F->>F: 云端齐备后调度 Colab 并核对回执
    R->>W: 核对管理员会话后读取研究索引
    W->>F: 只读任务与历史报告摘要
    F-->>W: 有界状态、证据与进度
    W-->>R: 经校验的只读记录
```

1. [readLibrary](../src/api/libraryWeb.ts) 核对来源、原件链接和矩形。文档按节、换行定位段落。`B5:I22@4` 对应第 4 行表头及第 5 至 22 行的 8 列。空行占坐标。排序、筛选和分页沿用原行号。正文和公式只当文字。阅读页使用 Web 计算的卡摘要，来源与摘要的原始字节核验由[Web 发布器](https://github.com/viramoon/web/blob/main/docs/library.md)负责。
2. [studyCards](../src/api/studyCards.ts) 按研究代号、版本、卡摘要、模板、精确费用、截止纳秒与核准口径对应。旧字段 `study_ready` 不开放任何写能力。计划摘要、实验输入、开发和留出分区保持独立。页面内的回链经 [useStudyLink](../src/hooks/useStudyLink.ts) 保存短期引用，历史条目只带随机键。换会话或整页重载后重新定位。
3. [历史声明](../src/domain/research/studyEvents.ts) 保留原模板口径。`prediction-audit-v1` 区分原帖、重建与自报。`drawdown-audit-v1` 核对峰值与概率。`expiry-pricing-v1` 核对报价、费用和可成交性。`intraday-direction-v1` 限定半小时。`event-surprise-v1` 比对宏观或财报首报与事前快照。`decision-window-v1` 比对政策决定和前值。`news-window-v1` 核对消息身份与撤回。详细数据字典见 [Finance 研究证据](https://github.com/viramoon/finance/blob/main/docs/study-evidence.md)及[数学索引](https://github.com/viramoon/finance/blob/main/docs/math-index.md)。
4. [StudyPlans](../src/features/research/StudyPlans.tsx) 只通过列表核对历史计划、修订和控制流水。只有当前修订的完成记录可用报告引用。[EventReport](../src/features/research/EventReport.tsx) 显示配对结果和排除原因。详细实验、选择和原始回执只在有权的评价环境按计划、快照与报告摘要核对。`study:<报告摘要>` 从因子审核历史回到未被否定的真实日线研究。单标的事件没有截面 IC，不能据此升级因子或授权交易。
5. [Drive 任务校验](../src/api/driveTasks.ts) 识别 `colab-task.v1`，按清单摘要区分同名任务，核对已验分区、实际需要分区和排除标的数。[任务详情](../src/features/research/DriveTaskDetails.tsx) 分开显示补数、云端进度与 Colab 回执。Google Drive 是唯一任务入口。研究页只通过 Web 读取状态，前端不提交计划或启动实例。见 [ADR-0004](adr/ADR-0004-drive-research.md)。

## 最小验证

按[运行手册](../RUNBOOK.md#研究与战绩)检查阅读。无需账户、真实行情或云盘。先用固定位移的[合成阅读区](../src/testing/studyFixture.ts)在 jsdom 核对边界，再用[浏览器测试](../scripts/visual-studies.test.mjs)驱动同一份静态产物。浏览器请求由进程内拦截器提供，禁止录制或上传资料。

```sh
pnpm exec vitest run src/testing/research-library.test.tsx src/testing/study-plans.test.tsx src/testing/study-evidence.test.tsx src/testing/w5a-watermarks-v4-lineage.test.tsx src/testing/admin-session.test.tsx
pnpm build
CHROME_BIN=/usr/bin/chromium node --test --test-isolation=none scripts/visual-studies.test.mjs
```

需要真实服务时按[总仓研究流程](https://github.com/viramoon/fertile/blob/main/docs/research-workflow.md)在隔离目录启动同版交付树。核对管理员登录前没有私有请求，登录后只读当前获准版本。用 375 和 1280 像素视口复核长任务标识、受阻原因与回执的换行、键盘操作和撤权后清理。研究进程、安装和回滚由总仓管理。

## 全站精简业务文案边界

界面默认只展示业务状态、操作后果与下一步，不向普通视图透传原始异常栈、HTTP 状态实现、内部路径/端口、后端字段名或原始枚举；全站统一通过 [userFacingErrors](../src/domain/userFacingErrors.ts) 将接口错误与状态枚举映射为中文业务提示，仅在服务端提供安全追踪标识时附带「追踪编号」。回归核对见 [simplified-copy-audit.test.tsx](../src/testing/simplified-copy-audit.test.tsx)。

| 页面 / 模块 | 精简文案与核对范围 |
| --- | --- |
| 访客看板（`GuestBoard`） | 逐页核查：维持公开收益与策略匿名边界，不渲染行情/自选/内部研究词条，无底层术语泄露 |
| 工作台与首屏健康卡（`FirstScreenHealthDeck`、`FirstScreenAdminCards`、`Dashboard`） | 去除产品能力内部键与英文通道后缀，熔断状态统一中文映射，接口错误走统一业务提示 |
| 生产机与接口设置（`ProductionPanel`、`WebIntegrations`） | 分列「服务状态」「最新行情」「历史缺口」，无证据或过期统一显示「待核实」（不推断正常或 0），移除进程存活/三级水位/双副本回执等底层运维术语，保留产品映射与只读/换月/二次验证风险提示 |
| 账户与委托管控（`SubaccountControlCenter`、`ExecutionModeControl`、`BindingActions`、`StrategyHandoff`、`PortfolioStopBar`、`AccountStrategyReceipts`、`SubaccountAttributionPanel`、`StopOrderNotices`） | 阻断原因逐项以业务中文列出且不直出后端枚举（如 `missing_parent_risk_profile` → 「尚未设置账户风控」并附「设置风控」直达入口）；保留「停止新增委托不会自动撤单或平仓」与未知金额不按 0 显示边界 |
| 交易控制与停单记录（`SubaccountAuditLedgerPanel`） | 标题改为「交易控制与停单记录」，筛选区标注「筛选只影响显示」，默认隐藏幂等键与规范载荷摘要，追踪编号收纳至「查看追踪编号」次级折叠 |
| 事前风控与交易执行（`TwoTierPreOrderRisk`、`PortfolioRisk`、`TradingExecutionPanel`） | 阻断原因与风控拦截来源/决策中文映射，移除 `external_unassigned` / `allow_close_only` 等原始字段，保留停单不撤单不平仓提示 |
| 行情、期权、回测、研究与复盘（`MarketDepth`、`SymbolBadge`、`options/web/ReadComponents`、`Backtests`、`ResearchResult`、`ResearchStates`、`StrategyWorkbench`、`RunWorkbench`、`FactorScreener`、`ResearchLineageView`、`ReviewJournal`） | 隐藏 `finance_contract_pending`、内部 API 路径、原始 HTTP 状态码与协议字段后缀，错误统一走 `formatUserFacingError` |
| 系统运行与备份恢复（`SystemDetails`、`WebRecovery`） | 移除 `/healthz/ready`、`no_verified_point` 与字段括号后缀，状态标签统一映射中文 |
