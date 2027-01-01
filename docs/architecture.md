# frontend 架构

采用 React + TypeScript + Vite 单页应用。frontend 是 fertile submodule，通过同源 web 读取系统、行情、账户、研究与运维状态并提交受权请求。Vite 生产构建产物 `dist/` 交由 web（axum，`WEB_STATIC_ROOT`）同源托管静态资源与 API，使用 `127.0.0.1:8090`；本仓库不启动独立前端进程，也不增加 `service.yaml`，离线研究节点不运行前端。Ruler 管理公网入口 `https://fertile.viramoon.com`，现有站点使用 `8080`。

从[模块地图](agent-map.md)查各路由的具体权限、适配器和合成测试。研究区跨页定位由应用层的 [ResearchLinks](../src/hooks/useStudyLink.ts) 按会话代际管理。阅读区和工作台分别读取当前授权的版本，跨功能不互相导入。

## 受管生产机的公开入口

Web 配置 `WEB_GUEST_BOARD_DIR`、`WEB_PRODUCTION_DIR` 或 `WEB_HOST_SETUP_DIR` 中任一项时会在首页和深链的 HTML 中写入 `fertile-guest-board=v1` 元数据。[入口](../src/app/routes/Audience.tsx)先调用能力接口核对会话，再决定是否加载工作台。未登录、核验失败、失效或直接打开行情回放、研究和详情链接时，游客只见[公开看板](../src/app/routes/GuestBoard.tsx)、博客和管理登录。退出、离开页面和身份变化时清空查询缓存。前台每十秒及重新聚焦时复核持有者。Web 还会独立拒绝未授权的接口、流和下载。

[管理登录](../src/app/routes/useAdminLogin.ts)在游客看板、顶栏、产品页和仪表盘共用一次会话确认。会话创建成功后，同源回读必须确认本次管理员身份和授权。受管入口核对成功才转到 `/dashboard`，原页面不会预载私有工作台。产品页继续按所需能力解锁。页面切换、退出或后续登录会使旧确认失效。[登录提示与处理](../RUNBOOK.md#管理登录后仍看不到研究记录)

- `GET /public/board` 不带凭据，每 30 秒刷新。按账户原币种分列含持仓的估值（保留原始十进制文本，5 位以上大额净值附纯字符串千分位辅助标签，估值与事件时间按 UTC 等宽展示）、UTC 日收益率曲线（月华渐变填充，支持指针悬停与聚焦后 `←/→/Escape` 逐点检视）、90 日热力图（纯 `BigInt` 四档双极色深、缺失日虚线区分、统计摘要胶囊及单焦点游标漫游 `←/→/↑/↓/Home/End/Escape`）和近七日扣除出入金的盈亏（配纯 `BigInt` 幅度微条与大额千分位辅助签），常驻等高检视读数槽保持零布局抖动（`CLS = 0`）。缺失与零值分别显示。匿名策略按平仓日期展示已完全配对的整组交易、盈利笔数摘要与纯 `BigInt` 收益率幅度微条，仅列开仓日、平仓日和收益率。
- 登录后从会话菜单进入 `/settings/publication`，按账户选择并单独勾选可公开战绩的运行中策略（实时显示已选账户/策略预算与最长行字数配额条），另可填写已获准发布的 KOL 纯文本，最多 16 项，每项最多 240 个字符。通过 `GET /manage/publication` 读候选和当前范围，`PUT` 带 CSRF 和原始编辑版本的 `If-Match` 完整替换。保存后使用服务器返回的新 `ETag`，后台刷新不会替换草稿版本。若其他页面已更新范围，重新核对后再改。取消后再次访问游客页核实。只展示独立公共事件，禁止导入私人资料和行情。
- [合成验收](../src/testing/guest-board.test.tsx)覆盖深链、回放、缺日、零值、四档热力色深、方向键漫游、平仓、撤销、缓存和失效。使用 `pnpm test:visual` 对[生产构建](../scripts/visual-guest.test.mjs)检查窄屏、常规桌面、宽屏、零布局抖动、直达页面和请求列表。下表的旧匿名概览和独立回放适用于未启用看板的开发环境。禁止将旧部署直接开放到公网。

## 页面与功能

| 路由 | 当前功能 | 同源 web 接口与运行边界 |
| --- | --- | --- |
| `/`、`/dashboard` | 受管站点的游客进入公开看板。工作台顶部为可折叠的「全局健康与态势总览舱」。非受管开发环境未登录时展示四联健康卡（含 Finance 四路熔断状态 `research`/`market`/`accounts`/`radar` 渐进拆解）与渐进解锁卡（含一键合成回放预览），管理员登录态严格按已获准 capability 点亮委托与三级停单、数据链路水位与分钟缺口、未确认告警与依赖备份、近期高冲击日历与研究算力 4 张浓缩态势卡；下方衔接快捷入口（含分钟空洞图）、基准条带、W2a 行情终端（正式行情提供分钟、小时和日线，显式合成回放另有 `1W` 周线，支持复权口径切换、按覆盖范围向左加载更早历史、指标完整元数据与覆盖对账/投影探针）及底部示例回测参考。 | 匿名与回放严守首屏请求白名单及分包隔离；`< 768px` 与 `?market=replay` 默认折叠态势舱保护首屏主图；未获授权的管理员 product 零请求 |
| `/workspace` | 管理员可在同一页排列行情图表、订单簿、期权流水和做市商 GEX。宽屏支持双列、3 列（`1728px+`）、4 列（`2440px+`）和通栏，多列子面板通过 `@container workspace-panel` 收敛画布高度以保持舒展比例，窄屏按同一顺序堆叠。 | 复用行情和期权页的现有同源读接口，仅在本机浏览器保存布局偏好 |
| `/trading` | W2a 只读报价、场所盘口（含纯 `BigInt` 买卖深度占比微条、L1 价差基点辅助胶囊与四段式券商线路/订阅配额进度条）、逐笔（含上下跳极性与成交量比例微条）、永续摘要和自选（列表支持 `ArrowUp/ArrowDown/Home/End` 巡航），支持「纯盘口逐笔」与「K 线+盘口+逐笔」同屏布局切换（`?chart=1` 或 `?backtest_job=` 自动叠加回测成交）以及按需展开的只读「决策信号流水」抽屉（`GET /api/v1/decisions/signals`，含多空/平仓极性统计与目标股数幅度条）；同时持有 `portfolio` 管理员权限时顶部展示只读账户执行状态（Paper 冰青 / Live 始源金语义胶囊）、随时可见的三级一键「停止新增委托」、`SymbolBadge` 跨模块小菜单、父子风控拦截审计直达及独立查看对象五桶归因（完备性状态徽章与核验盈亏比例微条）与追溯栏。 | 与仪表盘共用订阅额度及深度焦点，看盘标的与观察对象选择均独立于后台执行；三级停单仅阻断新发委托，不自动撤单或平仓 |
| `/portfolio` | 管理员账户、组合与虚拟子账户管控工作台：置顶三段式「资金风控与五桶归因链」脉络条，净权益曲线支持「原币净值（附千分位清爽辅助签与出入金锚点）↔ TWR 收益率」等高零抖动切换，持仓表支持渐进展开单仓位 `Delta`/`Gamma`/`Theta`/`Vega`/`Rho` 希腊值且标的统一接入 `SymbolBadge`；在 `?portfolio=subaccounts`（及工作台页签）并排展示 Paper 与 Live 实体账户、虚拟子账户定额/比例分配、账户已审核版本下拉选单（策略标识、版本与完整摘要只读）、四步渐进安全确认流（预检摘要 → 父子支配核验 → 幂等确认 → 504 回读重试）、三步安全策略切换向导、Paper+Live 委托对账、`external_unassigned` 单列隔离、三级一键停发新单、按需展开的五态语义结果胶囊只读「控制与停单审计台账」（`GET /api/v1/accounts/subaccounts/audit`）及支持同 UTC 日多子账户图表聚合、跨日断档标记与点击锁定检视的逐日五桶归因。 | 经 [`subaccountsWeb`](../src/api/subaccountsWeb.ts) 与 [`portfolioWeb`](../src/api/portfolioWeb.ts) 访问同源 Web；策略预填（`?bind_strategy=`）绝不自动开启委托；仅 `portfolio` 会话可读账户审批目录，不读研究或 Paper 登记目录；`?portfolio=replay` 提供离线合成回放 |
| `/portfolio/risk` | 管理员组合风险与父子双层送单前风控页面：置顶三段式「资金风控与五桶归因链」脉络条与随时可见的三级一键停发新单栏，展示含净 `Rho` 在内的五项净希腊值、集中度与最大回撤；`?view=preorder` 按 Paper 冰青与 Live 始源金通道边界展示父子双层版本化事前风控规则、纯 `BigInt` 三档色阶（`< 80%` / `>= 80%` / `>= 100%`）剩余预算占用条、支配核验、事前拦截审计表及与 `/portfolio?portfolio=subaccounts` 绑定风控表单的双向互跳。 | 读取同源 `/api/v1/portfolio` 与 `/api/v1/accounts/subaccounts*`，与 `portfolio`/`trading` 零跨功能导入，共享 [`subaccountAttribution`](../src/domain/subaccountAttribution.ts) 定点计算 |
| `/market/radar` | [市场雷达](../src/features/radar/README.md) 置顶「数据采集供给链」脉络条，候选、信号与复盘标的接入 `SymbolBadge` 渐进小菜单，展示盘前候选（含 `0–100` RSI 量尺与 20 日高低区间/均线位置轨）、IBKR 扫描排名、3 分钟异动微条、实时线路、0DTE、期权异动（含主动买卖摘要胶囊与权利金幅度底纹）、信号、复盘和两日 OI。 | `restricted_market_data` 管理员私有读取，依赖 finance 显式启用；独立合成回放无需账户 |
| `/market/coverage` | [分钟覆盖与空洞图](../src/features/minute-coverage/README.md) 置顶「数据采集供给链」脉络条与当前标的 `SymbolBadge` 快捷菜单，展示源水位健康胶囊、四段式分钟覆盖汇总条、交易日行 `ArrowUp/ArrowDown` 键盘巡航、底层账本标识（`IBKR` / `EQUS.MINI` / `ThetaData`）、按标的或完整期权合约查看交易日分钟覆盖、明确零成交、连续缺口段（含常驻零抖动检视槽与溢出提示）、`pending_backfill_window` 待回补窗口与分区状态计数。 | 要求 `restricted_market_data` 管理员权限，缺源按实情展示不填零；`?market=replay` 使用合成数据 |
| `/options/heatmap` | [期权热力图](../src/features/options/README.md#期权热力图) 按实际期权根与纽约交易日展示计价覆盖比例微条、视图标签 `ArrowLeft/ArrowRight/Home/End` 巡航、常驻等高悬停/聚焦矩阵检视条（`CLS = 0`）、行权价与到期矩阵、同档双边幅度对照条、62 日 OI 柱条键盘步进、0DTE、异常逐笔和采集对账。 | 禁缓存管理员同源读取，401/403 撤下私有视图；`?market=replay` 按需加载合成模块 |
| `/options/interest` | 管理员按标的和到期日比较两个美东观察日的持仓量，内联展示 Call/Put 持仓比例微条，查看 0DTE 和合约分布。[口径](../src/features/options/README.md#持仓量与-0dte) | 数据仅驻留在获授权采集进程，观察日缺报保留空值 |
| `/options/flow` | 管理员读取 W8 合约链与 W9 观察、核验及报价年龄/更正证据，支持由 `?instrument=` 自动关联常用标的、点击期权链合约行免手填数字 `ConId` 直接驱动流水（选中行展示始源金竖条与「当前联动」标记，手工 `IBKR ConId` 收纳为高级区），流表置顶买方/卖方极性平衡条并为权利金单元格绘制纯 `BigInt` 幅度底纹，按需展开单端点期权流汇总视图（`GET /api/v1/options/flow`）与历史分钟批次查询（`GET /api/v1/options/history`），并可订阅 W16 实时观察及续传。显式回放提供合成流水。 | 覆盖依赖授权数据源、所选合约及历史区间 |
| `/options/exposure` | 管理员读取 W8 期权链、场所深度（解除固定 8 标的限制，支持关联标的快捷读取、自定义代号查询及纯 `BigInt` 买卖深度占比平衡条）及 OI、GEX（含纯 `BigInt` 正负敞口占比平衡条、合约计价覆盖微条与始源金 `Gamma flip` 锚点）、Gamma 倾斜/排除计数、0DTE 和情景；点击期权链合约行可一键跳转对应合约期权流水。 | 实际覆盖依赖授权行情所有者 |
| `/strategies?library=studies` | [只读研究任务](../src/features/research/README.md#研究任务与历史证据) 置顶四段只读任务态势条（Drive 补数 · 矩阵/GPU · 日线 · 事件），展示 Google Drive 任务 7 阶只读流水线步进器、纳入/排除范围比例条、GPU 档位语义胶囊、单源或多来源补数、云端核验和 Colab 进度，保留日线（超额收益对照条）、事件（策略 vs 基线双柱对照微条与两段式样本留存漏斗条）和矩阵 `research.v4`（5 阶生命周期步进器、带常驻零抖动阶段占比读数的实测耗时甘特条、支持柱条直点的试验分布直方图、分片/显存视觉量表）证据及 `@container` 自适应的 24h 研究节点 GPU 插槽卡片矩阵（含剩余租约分钟进度条）；支持 `study_plan` 深链精确核对历史计划，置顶「投研证据链」并按需展开有向证据流拓扑图与期权叠加。 | 管理员通过 [Web 适配层](../src/api/studiesWeb.ts) 只读任务列表；全程零 Web Storage 写入，浏览器不提交、预览或控制研究任务，不接触云盘凭据 |
| `/strategies?library=paper` | [Paper 分钟策略库](../src/features/research/README.md#paper-分钟策略库) 置顶三联态势摘要条（当前加载规格、本地登记版本、云盘核验回执），校验与登记只读 v1/v2 版本（子策略列表内联纯 `BigInt` 票数占比微条），支持深链自动聚焦、核对风控摘要与云盘回执、下载绑定草稿及「去子账户准备绑定 ↗」（仅预填不开启委托）。 | 经 [paperStrategiesWeb](../src/api/paperStrategiesWeb.ts) 访问同源 Web；登记版本不自动授予执行或委托权限 |
| `/strategies`、`/strategies/:id` | W2b 管理员研究目录、不可变版本、三步校验/登记进度提示、编译预览 4 栏内部组件依赖与预热流水线（`depends_on` 全链路传递闭包上下游联动高亮、点击节点锁定与 `Escape` 解锁、`@container` 容器自适应列数、组合配方 Sleeve 预算权重微条）、候选池入选/续持态势摘要条与得分/目标权重底纹微条、`ObjectRefCapsule` 胶囊、执行模型与冲突裁决规则明细、按需展开的只读「决策信号流水」抽屉及「去子账户准备绑定 ↗」；携带 `ObjectRef` 深链时自动选中对应策略版本，`/strategies/:id` 详情保持 L3 子工作台导航可见。 | 编译资源由 finance 生产，`?research=replay` 按需加载合成工作流 |
| `/factors` | W2b 因子定义（含 5 阶月夜治理晋级步进轨与晋级证据链、3 秒样本外/主窗口四卡核心指标摘要带、锁定参数、适用资产/量纲/缺失策略、许可衍生边界、`ObjectRefCapsule`、兼容 `.`/`/` 的 `ObjectRef` 深链自动选中与历史窗口 Sharpe 双柱对比检验）、跨阶段 Rank IC 衰减叠加图、双图十字准星联动的滚动 IC 与分组净值、连续双极发散色阶与点击锁定/键盘检视的上三角相关性矩阵、带始源金基准刻度的零轴双极分位收益与费蚀对比条、对标因子快跳及按需展开的历史多轮评估对比；`?view=screener` 提供双层「4 位统计清爽主读数 + 凹陷次行无损原值（支持内存态折叠）」综合评价排行、带零轴标记与点击锁定的全截面直方图、截面信号极性与行情时效摘要条及原始十进制标的排行。 | 评价报告依赖已发布的研究快照；正式实时排行在上游未发布时提示不可用，`?research=replay` 提供合成排行 |
| `/backtests` | 历史工作台通过 `?job=` 查看均线作业（含子窗口 CAGR、波动率、Sharpe、最大回撤与换手）；配置工作台使用 `?view=strategy` 查看作业（结果区展示期末权益千分位辅助签、纯 `BigInt` 基准超额胶囊、4 卡核心绩效带与多作业对照表较首列极性 `Δ` 差值胶囊）、策略版本 `StrategyRefCapsule` 及按键找回，两套工作台均支持按需查看队列与租约态势（`GET /api/v1/backtests/worker-status`，配三段式租约/孤儿失租/排队比例条）与排队/运行中作业的两步确认取消（`POST /api/v1/backtests/{id}/cancel`），并提供一键「在行情终端 K 线叠加成交 ↗」与「带参预填写入复盘日志 ↗」。 | 配置作业依赖 W2b 与 finance 固定的回放输入，提交、取消与原键确认遵循幂等与 504 回读规则 |
| `/review-journal` | 通过研究管理员权限访问浏览器内的复盘日志，支持从 URL 查询参数（`?run=`、`?instrument=`、`?fill=`、`?title=`）在内存中预填草稿，提供已保存记录的 6 类关联分布进度条、带条数徽章的引用类型胶囊筛选、纯内存关键字检索（全程零额外 Web Storage 写入）、`1728px+` 宽屏表单与列表左右分栏及 `76ch` 黄金阅读行宽，已保存行情引用接入 `SymbolBadge`。 | 记录按浏览器和站点保存，回测关联打开现有配置回测详情 |
| `/research-library` | 研究与战绩按策略研究和 KOL 战绩分组，统一月夜冰青/始源金交互色阶与 `74ch` 黄金阅读行宽，结构化目录摘要展示发布有效期与刷新提示、已登记原件文档与原表速览、研究卡就绪度进度条、研究卡筛选及「查看卡片血缘」「跳至研究计划 ↗」，支持带锚点柔和到达微光的分节阅读、原表定位、逐行核验、支持指针悬停与较首期纯 `BigInt` 百分点差值（`CLS = 0` 等高读数槽）的单序列走势和同版研究卡回链。 | 管理员通过同源 Web 读取私有快照，全程零 Web Storage 写入 |
| `/settings/integrations` | 置顶「数据采集供给链」脉络条与 `/system` 双向互跳；通过 W4 目录和版本接口管理草稿、凭据、候选测试（含本地 Drive/研究/策略预览与行情样本证据明细）、启用和回滚；另经 [`integrationsWeb`](../src/api/integrationsWeb.ts) 展示受管生产机的采集、缓存/磁盘/Colab 极细占用微条、覆盖与归档进度，缺口样本标的接入 `SymbolBadge`。 | 生产机摘要读取 `GET /api/v1/system/production`；凭据掩码不落前端缓存或 DOM；HTTPS 下通过同站 `/manage/production/` 管理账户、许可、存储和恢复 |
| `/alerts` | 置顶「数据采集供给链」脉络条与 `/settings/notifications` 双向互跳；区分业务与运维告警，支持「卡片视图 / 紧凑表格（行内保留投递/DND 延后/故障汇总微胶囊）」切换、服务端未确认拉取（`?unacknowledged=true`）、重复归并计数（`duplicate_count`）、DND 静默延后/故障汇总摘要投递明细、行内渐进静默与按需静默审计（`reason`/`started_by`/`started_at`）及直达调查链接（`alertInvestigationLinks`）。 | Drive 持续告警由 W4 恢复水位核验 |
| `/calendar` | 私有行情权限内按 UTC 日期分组展示规则日历与外部候选事件时间表（`1728px+` 双列、`2440px+` 三列网格与加载微光骨架）、总项数与高冲击统计胶囊及高冲击琥珀警示边。Next Up 在仪表盘按现有自选和可读持仓筛出高冲击事件。 | 规则日历和外部事件由 web 独立提供，账户未接通时仅使用自选；`?calendar=replay` 支持合成回放 |
| `/settings/notifications` | 置顶「数据采集供给链」脉络条与 `/alerts` 双向互跳；通过 W3 读取和更新规则（含 `reminder_seconds` 重复提醒间隔与直达监控面板链接）并测试邮件，通过 W5 设置、解除通知规则静默或按需核验静默审计。 | 收件地址与 SMTP 配置由 web 部署管理 |
| `/system` | 置顶「数据采集供给链」脉络条与 `/settings/integrations` 双向互跳；展示四路 Finance 熔断状态与雷达独立性、通知连续失败起点（`failure_since`）、外部依赖连通耗时，提供按需展开的 `/healthz/ready` 就绪探针拆解、`/api/v1/market/status` 逐标的时效表与 `/api/v1/market/subscriptions` + `/api/v1/market/subscriptions/budget` 订阅槽位、四段分区券商线路预算条（股票 · 热点期权 · 轮动 · 预留）及期权合约确认比例微条；管理员可通过 W4 查看 Drive 恢复点（含 `last_recoverable_point`、覆盖链与灾备摘要）、采集水位、缺口快照与 `/api/v1/quality/finance-gaps` 实时采集缺口检索（缺口标的接入 `SymbolBadge`）。 | 备份、依赖探测与 F3 质量数据均经同源 Web 只读获取 |
| `/blog`、`/blog/:slug` | 公开阅读已发布文章，列表在 `1728px+` 展开双列月夜卡片并显示字数与预计阅读时长，详情置顶阅读滚动进度微条并锁在 `74ch` 黄金行宽，支持列表分页、详情直达、空态及读取失败重试。 | 可见性由 web 的发布时间与发布状态决定，与私有研究资料库隔离 |
| `*` | 未知路径回落展示「页面不存在」与返回仪表盘入口。 | 生产环境由 web 提供 SPA 首页回退，保留当前显式回放查询参数 |

浏览器只访问同源 `web` 的 `/api/v1` 和 `/healthz`。全局仅在 [`src/api/index.ts`](../src/api/index.ts) 配置唯一 API client，frontend 只调用 web。[`src/api/generated`](../src/api/generated/README.md) 只能根据 [`openapi/web.commit`](../openapi/web.commit) 锁定的 [`openapi/web.openapi.json`](../openapi/web.openapi.json) 通过 Hey API（加 TanStack Query 插件）生成与核对（`pnpm generate:client` / `pnpm check:client`），禁止手改。

业务类别展示 web 返回的回测结果、行情变化、期权权利金信号与 Gamma 关键价位事件。权利金信号的来源可能是累计放量估算或已有的逐笔核验。告警页展示信号类别，两类告警共用既有的确认、主动静默和投递审计。事件是否产生取决于规则配置、上游数据与许可证。[业务告警来源和配置](https://github.com/viramoon/web/blob/main/docs/business-alerts.md)

页面在 app 层组合各 feature。路由注册表定义路径、导航分组、回放参数传递和系统状态条的显示范围。应用层为各注册项绑定页面和权限边界。[路由结构](../src/app/routes/README.md)

页面通过生成客户端配合 TanStack Query 访问 web。系统状态和示例回测各有加载提示。系统状态的请求失败（含 404）显示错误提示。示例回测的 404 显示「暂无示例回测」，其余请求失败显示错误提示。盈亏、价格与数量直接保留并处理接口返回的十进制精确文本。[请求入口](../src/api/README.md)

## 层间依赖

领域层（`src/domain`）统一保存行情、研究和运维契约及纯十进制/定点计算，禁止依赖 React、`@tanstack/react-query` 或导入 `src/domain` 以外的本地模块。API 适配器（`src/api`）依赖生成客户端和领域模型，禁止导入 `src/components`、`src/features` 或 `src/app`。共享组件（`src/components`）使用领域模型展示读数及状态，禁止导入 `src/api` 或 `src/features`。各功能模块（`src/features/*`）通过自身适配器或公共 API 读写数据，功能之间严禁互相引用，统一由 `src/app` 组合。ESLint 规则 `architecture/module-boundaries` 检查层间与功能间的导入方向，[`scripts/verify-boundaries.mjs`](../scripts/verify-boundaries.mjs) 在 `pnpm lint` 中对 `@/` 别名、相对路径、类型导入、重导出、`require` 和无插值动态导入执行正反向回归校验。生成文件同样参与依赖检查，格式以生成器输出为准。[领域目录](../src/domain/README.md) · [依赖规则](../scripts/module-boundaries.mjs)

实际期权根和底层在[名称解析](../src/domain/market/reference.ts)中分离。查询、跳转与缓存保留系列身份，未知调整合约不尝试按去尾数后的股票关联。三源生产配置只在同站受管入口操作，页面不持有 Drive 或券商凭据。数据源回执、历史缺口、账户授权各自核实。切换采集月份不会改变历史链接或持仓。

主导航按四个一级业务域组织：态势与看盘、期权与组合风控、量化研究与回测、数据链路与运维，注册表中的 22 个顶层页面全部收录，包括市场雷达、分钟覆盖、期权热力图和 0DTE 持仓量。视口宽度至少 1080px 时，可从 56px 高的粘性琉璃顶栏悬停、点击或按 `ArrowDown` 展开二级分组浮层（一级按钮支持 `ArrowLeft/ArrowRight` 横向切换，二级浮层支持 `ArrowUp/ArrowDown/Home/End/Escape` 巡航）。浮层分为「核心工作台」和「专题与深度」两栏，每个入口带一行用途说明。较窄视口的顶栏高 52px，点击「菜单」打开侧滑导航，置顶四域胶囊速筛（`全部 / 看盘 / 风控 / 投研 / 运维`）与即时搜页框，展开时默认挂载全量 22 个链接。导航提供跳至主要内容、当前页标记，并在主导航和品牌链接中保留显式的 `?market=replay`、`?research=replay`、`?calendar=replay` 与 `?portfolio=replay`。

`/strategies`（含 `/strategies/:id`）、`/factors`、`/backtests`、`/portfolio` 与 `/portfolio/risk` 在 `<main>` 顶部显示页内子工作台（L3），把原先只能靠查询参数打开的子视图（如 `?library=studies`、`?view=screener`、`?view=strategy`、`?portfolio=subaccounts`、`?view=preorder`）变成可见的胶囊链接（支持 `ArrowLeft/ArrowRight/Home/End` 横向键盘切换，`< 640px` 窄屏为带边缘渐隐提示的单行横滑胶囊条），并标出当前所在的业务域。合成回放下无法打开的私有子视图显示原因，不提供会失败的链接。

顶栏右侧的全局会话胶囊在所有页面显示管理员会话状态、服务端对齐的剩余有效期倒计时（默认 60 分钟，优先同步 `GET /api/v1/me/capabilities` 的可选 `expires_in` 与响应头 `X-Admin-Session-Expires-In`）与已获准能力，并提供无刷新「管理游客公开范围」链接与「安全退出管理员会话」（触发器支持 `ArrowDown` 进入面板）。有效管理员会话内，输入、点击、切页签/路由及同源生产机管理心跳经节流调用 `PUT /api/v1/admin/session` 自动续期至至少 60 分钟；定时能力复核、生产机摘要与通道状态等后台轮询显式携带 `X-Fertile-Background-Poll: 1` 且绝不续期，空闲页面严格随服务端到期并清理内存 CSRF、私有查询缓存与私有流，且管理会话续期绝不延长实盘委托许可。胶囊只反映页面已经完成的能力核对；只有用户打开胶囊（实时模式且尚未核对）或在胶囊内登录时才读取 `/api/v1/me/capabilities`，因此首屏请求白名单不变，回放模式从不自动核对。

视觉系统采用「月夜黄金时代」主题：[设计令牌](../src/app/tokens.css)定义深穹夜空底色、月华文字、冰青主交互色、始源淡金点睛（含 `--line-gold` 半透明始源金描边与 `--gold-hairline` 渐隐细线）与金融语义色。淡金只用于品牌铭牌、当前分组标记、1px 细线与授权锚点。`< 1080px` 窄屏与粗指针设备通过 `--touch-target-height: 44px` 统一抬升工具栏、筛选器与浮层动作热区（保留 `< 768px` 首屏折叠态势舱按钮与紧凑矩阵单元格高度以确保主 K 线首屏可见）。内部面板（因子双图序列、相关性矩阵、研究任务主从面板、算力面板、策略 DAG 与多账户管控台）统一以自身容器 `@container` 或 `ResizeObserver` 实测 `data-viewport-tier` 决定多列拆分，避免外层主从分栏收窄时误拆拥挤子列。品牌与一级标题使用 `--font-display` 古典衬线，价格、数量、时间戳、摘要与计数器使用等宽 `tabular-nums lining-nums`。浮层与折叠采用 180ms `cubic-bezier(0.16, 1, 0.3, 1)`，只变换透明度和位移；在线与告警指示点使用 2.8s 呼吸，`prefers-reduced-motion: reduce` 时全部关闭。图表画布颜色与令牌保持一致。

非首屏页面按路由加载，加载时主内容区显示暗色骨架。合成数据随对应的回放视图按需加载。旧研究示例和合成作业链接仍可打开，必要时会补上 `research=replay`，保留原路径、版本及作业参数。[页面路由](../src/app/routes/README.md) · [构建](build.md)

## 行情终端与显式回放

仪表盘在行情权限内显示 SPX、NDX、VIX、US10Y、DXY、BTC、ETH 基准（可选中基准卡支持 `ArrowLeft/ArrowRight/Home/End` 横向巡航与激活态顶部金线）。基准条通过授权行情投影读取有限的最近记录，缺少投影的产品沿用终端已读的授权 WAL。各标的按场所选取最新成交或已收盘 K 线，使用同分区前一笔成交或同周期前收比较。同一纳秒的成交按各自的 epoch 和 seq 排序，更正沿用原成交的标识。比特币和以太币优先使用已有现货，也可明确标识永续场所。指数槽位只展示对应指数。采集状态负责标注陈旧，缺少状态时显示时效未知，缺少成交或收盘时不推算价格。US10Y 当前没有适配的数据源。回放使用同一合成行情的 BTC、ETH 快照。

多面板工作台在 app 层组合现有面板，行情图表与订单簿共用一个终端的标的选择、快照与订阅。期权流水与 GEX 使用各自的期权筛选。上移、下移和通栏通过键盘可操作，顺序与宽度存在当前浏览器，可恢复默认。只保存布局偏好。独立行情和期权路由继续可用，与工作台之间导航时保留 `?market=replay`。[工作台操作](../RUNBOOK.md#验证多面板工作台) · [图表分工与署名](build.md#图表分工与署名)

布局只借鉴 [FINOS Workspace](https://github.com/finos-labs/finos-workspace)（Apache-2.0）的[公开面板安排](https://workspace.finos.org/)，用本仓 React 和 CSS 独立实现，未 fork 或复制源码。[FINOS Labs](https://community.finos.org/docs/governance/lifecycle-stages/labs) 阶段不承诺成熟交付。[OpenBB Workspace 归档](https://github.com/openbb-finance/workspace) 仅作历史对照。

以下项目均非前端依赖，也无需为工作台安装。

- [OpenBB Open Data Platform](https://github.com/openbq-org/OpenBB) 提供数据层（[V5 许可证](https://docs.openbb.co/odp/python/faqs/license)，Apache-2.0）。[旧仓库地址](https://github.com/OpenBB-finance/OpenBB) 对应同一数据项目，托管 Workspace 不纳入本仓 UI。
- [Grafana](https://github.com/grafana/grafana) 仅可用于独立运维监控，默认 AGPL-3.0-only，例外见[许可说明](https://github.com/grafana/grafana/blob/main/LICENSING.md)。
- [Apache Superset](https://github.com/apache/superset)（Apache-2.0）仅作可选的独立 BI。

web 行情和合成回放都保留十进制源字符串。图表仅在传入 Lightweight Charts 时转成近似坐标，报价、成交、档位及主图读数使用原始精度。行情类别、时间、来源与时效见[行情终端](../src/features/market/README.md)，图表署名见[共享组件](../src/components/README.md)。

陈旧的 L1 与历史 K 线可保留并标记陈旧。场所盘口的双侧价格梯子按单档或累计数量显示深度，并在表头上方展示纯 `BigInt` 买卖总深度占比微条、在中线价差旁附基点（`bps`）辅助签。订单簿在断序、重置、陈旧、断开或权限撤回时立即清空档位与深度条，等新快照恢复。窄屏的图表工具栏同时提供标的、最新价、自选和报价深度抽屉入口。视口宽度小于 768px 时，可在默认收起的「筛选/详情」中调整盘口日期并查看次要元信息。顶部系统状态条继续使用 web 接口，使用 `?market=replay` 时行情面板显示 Fixture 标记。

快照要求买价严格递减、卖价严格递增、每档数量为正。同价的不同十进制写法按同一个价位处理。单档增量用二分查找定位，多档增量按各价位最后一次更新与原有序档位合并，零数量表示删除。未改变的一侧可沿用原数组。梯子复用有序结果，累计数量与深度比例仍按两侧共同的精度和最大值计算。

主图、自选行情、L1 和永续摘要使用「价量历史」类别。盘口与逐笔使用「订单簿细节」类别，按标的、场所、产品及细节流分别读取采集起点，标出返回样本的时间范围或快照时点。[面板接入与筛选语义](../src/components/README.md#行情数据类别)
期权与行情共享状态、来源与时间展示组件。期权流表将时间、合约和记录状态分列并提供行内证据。GEX 的行权价分布使用高对比多空双极色阶（正值翡绿、负值玫红）、纯 `BigInt` 正负敞口占比平衡条、始源金 `Gamma flip` 锚点和精确读数的横柱，0DTE 仍可独立读取。合成回放继续展示观察、核验、缺口及敞口输入。[期权功能](../src/features/options/README.md) · [适配层](../src/api/README.md#期权视图适配层)

盘口梯子、GEX 横柱和期权流水只参考外部页面的公开布局，在现有 React 与 CSS 中独立实现。盘口参考交易所梯子和累计深度，GEX 参考按行权价分组的正负柱，流水参考列对齐和行内详情。此次没有引入 git submodule、fork、第三方源码或样式文件，也没有新增图表依赖。K 线继续使用 TradingView Lightweight Charts 5.3.0，保留可见署名和链接。[Binance](https://academy.binance.com/en/articles/what-is-an-order-book-and-how-does-it-work) · [Orderbook](https://github.com/mihailgaberov/orderbook) · [SpotGamma TRACE](https://spotgamma.com/trace/) · [Gex-Multi](https://github.com/itsfabtrading/Gex-Multi) · [Cheddar Flow](https://www.cheddarflow.com/)

## 请求、状态与刷新

[`src/api/index.ts`](../src/api/index.ts) 配置全局唯一的同源 web client。Hey API 与 TanStack Query 插件从 `openapi/web.commit` 锁定的 `openapi/web.openapi.json` 生成 [`src/api/generated`](../src/api/generated/README.md)。U4 通过同一客户端接入 W3 通知与 W4 集成和恢复状态，U9 使用该客户端接入 W5 主动静默。U4 合成适配器仅用于显式注入的离线用例。[U4 适配层](../src/api/README.md#u4-适配层) · [W5 主动静默](../src/api/README.md#w5-主动静默)

查询结果默认在 15 秒内视为新鲜。系统状态每 30 秒刷新，作业列表每 5 秒刷新，排队或运行中的详情每 2 秒刷新。行情新鲜度由 web 根据采集器的时间和阈值报告。

工作台使用服务端标的和日期覆盖验证请求，提交与按幂等键查询使用临时 Bearer 令牌。响应未知时查询原提交，服务确认该键没有作业后才提供同键重试。未确认请求的参数与键只存于浏览器会话，令牌仅随授权请求发送。排队、运行、业务失败、作业超时和浏览器离线分别显示。数据来源、实际覆盖、模拟成本和审计随成功结果显示。操作步骤与当前研究限制见 [运行手册](../RUNBOOK.md#验证历史回测工作台)。

配置研究页面由 app 注入同源 W2b 适配层，`?research=replay` 显式选择合成适配层。浏览器会话保存待确认的不可变版本引用、时间窗和作业键。演示作业元数据仅由合成适配层保存。[适配接口和 fixture 来源](../src/features/research/README.md)

历史均线和配置策略的复盘页面共用序列与成交视图。日线读取绑定作业与标的，遵循对应回测和行情读取权限。缺失的基准、快照字段与研究日线各自保留可用性状态。配对盈亏和波动范围使用精确十进制计算，图表坐标由绘图库近似表示。[回测复盘](../RUNBOOK.md#验证回测复盘)

「账户策略回执」通过同源管理员接口 `GET /api/v1/strategy-lab/account-strategies` 读取可绑定版本、依赖和 Paper、Live 回执。页面只匹配当前通道、实体、子账户、策略 ID、版本、完整摘要和绑定修订号。最近已结委托与本轮信号分开，分别显示时间、申请量与实成量，区分全成、部分成交撤余单和零成交撤单。时间按 UTC 显示，快照与读取时刻相差超过一分钟时提示核验。回放和访客不请求该接口，读失败隐藏旧回执。选择账户核准的版本只填入绑定草稿，Live 仍需独立授权。研究登记和旧 Paper 单窗无法替代账户审批。换绑开始、完成和中止均核对相同的待交接策略、完整摘要及当前修订，完成或中止后重读修订和关闭状态。

多账户与虚拟子账户分配、父子双层事前风控、执行模式切换、安全策略交接与三级「停止新增委托」（按虚拟子账户 / 按实体账户 / 全局停止）通过 [`src/api/subaccountsWeb.ts`](../src/api/subaccountsWeb.ts) 复用同源管理员会话、`Origin`、`X-CSRF-Token` 与稳定 `Idempotency-Key` 提交，无需上传 JSON 或手工编辑文件。新建子账户与新绑定策略默认关闭委托；开启委托须单次确认与当前上游一致的预检摘要，界面以当前状态与待切换目标对照胶囊及三档语义样式（关闭 / 仅信号 / 开启委托始源金边界）明确区分，Live 额外要求本机短期临时授权引用（绝不接收券商密码，重启不自动开启）。写请求若遇 `504` 超时，界面引导先回读账户状态核实，再以原幂等键对账重试。所有余额、分配、手续费、滑点、风控剩余额度与归因均在 [`src/domain/subaccountAttribution.ts`](../src/domain/subaccountAttribution.ts) 用 `BigInt` 定点运算完成：汇总仅按同环境同币种统计顶层实体核验本金（父实体与虚拟子账户不重复相加，并以三段资金树比例条与分配草稿预检对比条呈现），`external_unassigned` 独立单列；组合详情与风控页同步基于纯 `BigInt` 提供 `≈` 千分位伴随读数、现金/保证金比例条、持仓多空与敞口堆叠配置条、净希腊值极性/覆盖微条、25% 阈值集中度横条及滚动峰值水下回撤面积 SVG 曲线；独立查看对象选择器（实体账户、虚拟子账户、策略版本、标的、日期区间、本地预设与双对象并排对比）与活动执行目标完全解耦，严格隔离 `信号假设收益`、`离线回测`、`内部模拟`、`Paper` 与 `Live` 五桶归因（未成交信号绝不计入已实现收益，缺佣金、缺行情或对账未完备标为 `未知`）。

## 实时消息与陈旧提示

正式行情使用同源 WebSocket 读取 F1 行情帧与 WAL checkpoint，使用同源 `/api/v1/events` SSE 接收 `permissions`、`reset` 以及运维 `job`、`alert`、`backup` 事件帧。收到 `job`、`alert`、`backup` 或 `reset` 时，由会话层精准触发对应回测作业、研究运行、告警概览、Drive 备份与系统状态 TanStack Query 缓存失效刷新（不新建额外 `EventSource`）。标的切换、断序或授权撤回时废弃旧盘口；重新建立订阅前核对 REST 快照。精确映射见 [Web API 入口](../src/api/README.md#行情视图适配层)。

期权实时观察通过同源 W16 SSE 推送，并以最近已应用的发布游标续传。断线时保留有时间标注的观察，收到重置时撤下旧列表并用同合约 REST 快照重建。逐笔核验由 W9 提供。[期权流接口](../src/api/README.md#期权视图适配层)

行情和期权流在当前指数退避上限内随机选择重试时间。后台将窗口放大，直至同一 15 秒上限。标签页回到前台时立即检查连接。在等待重连或连接已连续 30 秒缺少有效活动时，用原续传位置重新确认；近期活跃的连接继续使用。[实时流适配](../src/api/README.md#行情视图适配层)

系统面板通过轮询更新服务探测、行情源、更新时间和陈旧标的统计。除 `/blog*` 外的所有主要工作区顶部均显示紧凑可交互健康呼吸灯带（`SystemStatusStrip`），展示 Web、数据库、Finance 熔断和行情采集新鲜度指示点，异常项支持一键下钻 `/system`、`/alerts` 或 `/market/coverage`；仅注册表声明 `systemStatus` 的路由自动发起首屏请求，其余路由复用缓存并提供按需「核对」按钮，不引入额外首屏请求。系统页异步加载的邮件投递状态也订阅该查询，由概览负责轮询。回测页在浏览器离线时保留最近读取的数据并显示离线提示，恢复后支持重新读取。

构建、托管与 tag 追溯见 [build.md](build.md)，系统约定见 [README](README.md)。

## 管理员连接检查

`/settings/integrations` 在管理员鉴权成功后经 [`integrationsWeb`](../src/api/integrationsWeb.ts) 每 30 秒通过同源 `GET /api/v1/system/production` 读取生产机摘要，并提供受管接口四步生命周期晋级步进轨、过期安全的生产机服务态势比例条与数据源水位卡四段分区覆盖条。非受管环境隐藏面板。未初始化、读失败、格式非法和过期分开展示，不把上次记录当成在线信号。历史区间仅为已见日期的边界，完整性还要看待处理、缺口和授权限制。只有存在实际缺口和有效样本的 IBKR 行情可直接打开底层分钟覆盖。缺少样本时保留缺口数，期权、成交流与宏观来源按原始口径展示，不使用默认股票代替。HTTPS 持有者点击「管理生产机」，在同站 `/manage/production/` 复用 Web 会话，修改凭据、更新采集或恢复需重新验证。需要 Web 和主机服务同时接入受控配置通道。通过生产摘要响应头 `X-Fertile-Production-Console: v1` 判断同站通道是否接入。受管 HTTPS 站点缺少该响应头时隐藏管理跳转。旧版未启用游客看板的服务与 HTTP 回环维护保留固定本机 8091 跳转，其他明文远程地址无管理跳转。生产机、市场雷达和研究任务沿用各自的权限检查。

系统页 `/system` 通过现有 `integrations` 管理员权限展示行情 API、券商 API、Google Drive、IBKR 和 ThetaData，并配 `0–500ms` 握手/响应头延迟微条、Drive 1 小时 RPO 年龄量尺与四节点备份恢复链步进轨，以及四阶 WAL 水位流水线；通知与事件页配套 24 小时跨午夜静默时段可视化时间轴与活动告警 3 秒态势摘要带。前端只使用生成的 web 客户端读取 `GET /api/v1/system/dependencies`。服务端选择目标、测量时间并处理超时。页面不保存外部地址与凭据。

面板每 30 秒更新，也支持手动刷新。web 会复用最近 10 秒的观测，界面显示服务端检查时间。TCP 耗时反映握手，HTTP 耗时计至响应头，达到 500 毫秒时显示延迟偏高。未配置或没有响应的依赖不展示毫秒数。读取失败、数据不完整或离线时隐藏旧结果，备份和采集质量继续独立读取。此处的网络状态不推断行情权限、交易可用性或 Drive 备份完整性。

受管入口和页面使用同一套身份核验。持有者会话更换、退出、核验失败或断网会撤下原私有内容，清除查询和未提交的公开范围草稿。独立公开范围页支持退出。保存时遇到超时先按原会话读取范围确认，结果未知时要求重新核对。同站标签页收到公开范围变化通知即撤下旧看板并重新读取。受管站点通过同源管理会话读取系统与行情状态、示例回测、数据集、作业列表、详情和复盘。非受管开发环境可匿名读取上述状态、示例、数据集以及旧版作业及其复盘。配置作业和复盘 K 线始终需要管理员权限。博客模块仍按需加载。

## 研究与组合的宽屏阅读、HiDPI 与数值分层

工作台和图表各自通过 `useViewportTiers` 标出[可用宽度与设备像素比](../src/hooks/README.md)。全部非 `/blog*` 工作台路由（仪表盘、交易、多面板工作台、市场雷达与分钟覆盖、事件日历、期权、组合、研究、回测、复盘日志、资料与设置运维页）在三档宽屏下同步对齐 `.masthead-inner`、`.system-strip` 与 `.workspace` 宽度：

- **MBP 16" Retina XDR / 4K 200%**（`1728px <= width < 2440px`）：容器放宽至 `min(1980px, calc(100% - clamp(48px, 4vw, 88px)))`，`/workspace` 展开为 3 列，因子序列双图与子账户实体网格同步多列展开。
- **标准 4K 150% / QHD+**（`2440px <= width < 3200px`）：容器放宽至 `min(2960px, calc(100% - 88px))`，`/workspace` 展开为 4 列，相关性热力矩阵与审计表、研究任务与算力面板支持同屏联动；`[data-dpr-tier='scaled']` 提升 1px 细线对比度以消除 1.5x 分数缩放发虚。
- **标准 4K 原生 100%**（`width >= 3200px`）：容器放宽至 `min(3560px, calc(100% - 88px))`，在 `max-resolution: 1.25dppx` 下将根字号平滑提升至 `18px`（保持顶栏高度 `<= 56px`），`AnalysisChart` 矢量渲染器与 `MarketChart` 画布同步按根 `rem` 比例与视口档位（`data-viewport-tier` / `data-dpr-tier`）动态缩放刻度字号、网格留白与物理缓冲；`BacktestSeriesCharts` 在 `@container (min-width: 1480px)` 下自动展开为左右双列联动视图；博客与研究资料正文（`72ch–74ch`）保持 `68ch–82ch` 阅读行宽护栏，纵向高屏（`min-height: 1050px / 1380px`）按 `dvh` 阶梯释放 K 线、分析图与权益画布高度。

全站交互控件在 `< 1080px` 窄屏与 `(pointer: coarse)` 粗指针设备上统一保障 `>= 44px` 触控热区（严保 `< 1080px` 顶栏 `52px` 与 `390×844` 首屏主 K 线可见），跨模块跳转统一透传活跃 `*=replay` 参数（`portfolio=replay` 激活时自动保留 `view=accounts|subaccounts` 子视图），且在 `@media (prefers-reduced-motion: reduce)` 下将令牌过渡时长（`--progressive-transition`、`--bar-grow-transition`）与组件动画全量归零。数值呈现遵守「视觉主层清爽易读 + 审计台账原值无损」双层规则：图表坐标轴、悬停 Tooltip 主读数、热力格标签与摘要徽章统一采用 [decimal.ts](../src/domain/decimal.ts) 的纯 `BigInt` 半进位分级格式化（绝不经浮点 `toFixed`，微额非零值保留极性方向）；所有 `<ReadingTable>` 审计台账、表单输入与规范摘要原文 100% 保留原始十进制字符串，并以深色凹陷等宽表格样式降低视觉噪声。屏幕变化只影响显示，不能用像素密度改变读源、权限或真实记录数。
