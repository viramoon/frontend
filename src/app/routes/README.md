# 页面路由

[策略实验室](../../features/research/StrategyLab.tsx)使用 `/strategies?library=lab`，在策略、因子、回测的正式子导航中仅对持有研究权限的管理员可见。`object` 存放形如 `factor:vol@2` 的版本引用，重复或未知引用提示重新选择。`view=execution` 查看或停用历史单窗。持有 `portfolio` 权限的用户可从已审核版本进入 `/portfolio?portfolio=subaccounts&tab=bind`。本次登录内的短引用只预填草稿。实验室参数、回测结果、策略摘要、绑定修订号和确认状态不进入 URL。原分钟策略库仍使用 `library=paper`，登记后需通过账户目录审核。

[组合分派](PortfolioRoute.tsx) 先区分 `/portfolio?portfolio=replay` 和正式入口。合成回放只在显式选择后加载，不请求账户接口。正式页面先通过 `portfolio` 产品授权，再加载界面和只读账户数据。显式选择子账户时并行加载[账户工作台](../../features/portfolio/AccountWorkspace.tsx)与[子账户管控](../../features/portfolio/SubaccountControlCenter.tsx)，无需先读取单账户快照。[回测分派](BacktestRoute.tsx) 仅在选择历史模式后加载均线工作台，研究作业详情无需等待历史页。切换模式和浏览器后退沿用原有 URL。

子账户策略草稿、研究卡、计划、报告和因子回查使用[同一会话内的引用](../../hooks/useStudyLink.ts)。切换同一因子的筛选与评价视图保留对应版本。整页重载或会话更换后引用失效，须从当前目录重新定位。研究区的「退出管理员会话」先撤下私有视图，再由 Web 确认退出。失败后保留「重试退出」。

受管站点先由 [Audience](Audience.tsx) 核验会话。游客访问首页和工作台深链时显示公开看板。管理会话通过核验后或在非受管开发环境中，工作台首页 `/` 转到 `/dashboard`，未知路径显示找不到页面与返回入口。行情默认挂载同源 web 适配器，`?market=replay` 按需加载合成行情和期权数据。交易、期权、策略、因子、回测、设置、事件、系统和博客页面按路由加载，等待时在主内容区显示暗色骨架。

策略详情按 `:id` 匹配，可附带 `?version=` 选择登记版本。`/backtests` 和 `?job=` 使用历史均线工作台，`?view=strategy` 和 `?run=` 使用配置工作台。默认策略、因子和配置工作台需要 web 管理员会话，`?research=replay` 按需加载合成适配层。打开无 `version` 参数的旧 `/strategies/example` 或 `/backtests?run=fixture-<序号>` 时，应用先在当前 URL 补上 `research=replay`。既有作业从当前浏览器会话恢复。旧目录的策略深链在 W2b 目录中优先匹配同一 ID 与版本。无研究权限或目录成功读取后缺少匹配且有本地示例时，应用同样补上 `research=replay`。若 URL 同时出现两种作业参数，优先读取 `?job=`。app 将同一策略作业提交状态传给编译页和配置回测页，有查询上下文时在确认后刷新作业列表。[AppRoutes](AppRoutes.tsx) · [页面地图](../../../docs/architecture.md#页面与功能)

[管理会话](AdminSession.tsx) 管理各页面和顶栏搜索的权限，并订阅已建立 `/api/v1/events` 流中的 `job`、`alert`、`backup` 与 `reset` 运维事件，精准失效对应回测、研究运行、告警、备份与系统状态查询缓存。每次挂载受限页面都要等本次核验完成，当前页面每 30 秒复查。同一会话和权限的正常轮询保留页面输入及查询。`/dashboard` 首屏顶部挂载可折叠双态 [全局健康与态势总览舱](FirstScreenHealthDeck.tsx)。非受管开发环境未登录时展示四联健康卡与渐进解锁卡（不预加载重型图表或合成模块），已登录按当前会话获准产品懒加载 [四联管理员态势卡](FirstScreenAdminCards.tsx)（加载期间展示等高四卡琉璃骨架保持 `CLS = 0`，就绪后附态势比例微条，未获授权产品零请求），`< 768px` 与 `?market=replay` 默认折叠为单行摘要胶囊且不写 Web Storage。会话更换、产品变化、核验失败或离线时，清除受限查询和行情连接，保留公开数据和合成回放。网络恢复后重新核验，核验失败可点击「重新读取」。

导航采用浏览器 History API。生产环境由 web 提供 SPA 回退，API、健康检查及缺失静态资源保留各自的 HTTP 语义。

注册表统一声明路径、顶栏标签、一行用途说明、四个业务域（态势与看盘、期权与组合风控、量化研究与回测、数据链路与运维）及域内「核心工作台 / 专题与深度」两栏、回放参数和系统状态条。桌面二级分组浮层和窄屏侧滑导航使用同一份注册信息，展开时按「核心在前、专题在后」的次序挂载链接。`navigationDomain` 为页内子工作台提供域名与页名。浏览器前进、后退和页面切换都会关闭导航菜单和标的搜索框。主导航传递显式的 `market`、`research`、`calendar` 与 `portfolio` 回放标记。新增页面时在注册表创建条目，并在应用层为该条目提供页面及适用的权限边界。[路由注册表](registry.ts) · [页面组合](AppRoutes.tsx)

注册表挂载的页面和研究回放入口均经过错误边界。主内容区出错时，导航、跳转入口和适用的系统状态条照常保留。一般渲染异常可在当前地址重新挂载出错页面，并保留共用的查询缓存。Vite 报告的动态资源加载错误会提供「重新加载页面」按钮。只有用户点击后才会刷新整个文档，重新获取入口，保留路径、查询参数和锚点。导航到其他地址会清除旧页面的错误状态。各页面继续展示自身的权限、空态和网络降级状态。[错误边界](../../components/RouteErrorBoundary.tsx)

账户与组合归入期权与组合风控域，打开页面时加载模块。`/portfolio` 读取管理员账户视图。仅在有净权益历史时加载曲线模块，绘图资源下载期间仍可查看精确金额和历史表。`?portfolio=accounts` 打开分账户看板，`?portfolio=detail&account=<别名>` 打开持仓和敞口。`?portfolio=replay` 显式加载该页面的合成回放，追加 `&view=accounts` 切到多账户样例。

组合风险归入期权与组合风控域。`/portfolio/risk` 按管理员的 `portfolio` 授权读取风险与审计记录。正式页面提供三级一键停止新增委托，操作不自动撤单或平仓。导航携带 `portfolio=replay` 时，该页提示没有合成风险视图，停用两个子工作台，不读取正式账户或显示停单控件。可以返回合成账户，或选择「退出回放并查看正式组合风险」重新核验权限。

`/review-journal` 在量化研究与回测域中单独加载，使用已有的 `strategy_research` 权限校验。日志在浏览器保存，配置回测 Run ID 关联打开已有作业详情。[复盘日志](../../features/review/README.md)

`/workspace` 在态势与看盘域和仪表盘中提供入口，使用同一行情终端的自选、周期、筛选、盘口和实时状态。当前浏览器保存布局顺序与通栏偏好，窄屏按相同顺序堆叠。[工作台操作](../../../RUNBOOK.md#验证多面板工作台)

## 看盘联动

`/factors?view=screener` 打开因子筛选与排行，`/strategies/:id` 的登记版本详情展示最新候选池的可用状态。两处在显式研究回放中读取合成发布结果，正式页面只有后端可展示的结果才可加入自选。排行中的标的进入 `/dashboard?instrument=…#market-chart`，候选池可同步至同一策略的自选分组。策略分组名称在发起同步的浏览器中保存，正式成员以已有 Web 自选接口为准。研究回放与行情回放共用现有浏览器自选偏好，正式与合成自选分别更新。

登记候选、因子行、模拟成交账本、持仓、风控集中度与拦截审计、雷达、分钟覆盖、生产机与恢复缺口列表共用同一个 `SymbolBadge` 组件。完整 `InstrumentId` 与裸代号均可点击进入对应主图（或当前面板指定主目标），更多按钮与右键菜单提供默认自选及 10 项跨模块直达动作（含实时与回放一致指向 `/backtests?view=strategy` 的配置策略回测入口，以及复盘日志预填入口）。非受管开发环境的受保护页面在未登录时由 [AdminProductAccess](AdminProductAccess.tsx) 提供管理员令牌表单及「查看系统与源水位 ↗」「切合成回放预览 ↗」下一步引导链接，不发起未授权私有请求。[标的组件](../../components/SymbolBadge.tsx) · [纯路径构造](../../domain/market/symbolNavigation.ts)

终端的 Cmd/Ctrl+K 沿用标的搜索入口。输入代码进入主图，`flow SPY` 可选中期权流水的标的，`oi SPY` 或 `0dte SPY` 打开该标的的[当日到期看板](InterestRoute.tsx)，`radar` 或 `radar SPY` 按底层代码打开[市场雷达](RadarRoute.tsx)，`screen` 打开排行。雷达标的可来自池外期权流，因此快捷入口无需等待行情目录。雷达与两日 OI 互跳时只沿用相应的标的或合约参数及已有回放模式。在行情回放中执行 `screen` 会同时打开研究回放。公开博客沿用既有公开浏览入口。

命令面板输入 `heatmap` 或 `heatmap SPXW` 可直接打开 `/options/heatmap`。按期权根查询，保留回放上下文。正式页面单独校验受限行情权限。

命令面板输入 `gaps SPY` 打开 [分钟覆盖](../../features/minute-coverage/README.md)。`/market/coverage` 要求受限行情权限，支持指定交易日和完整期权合约。显式回放只用合成数据。

[页内子工作台](ContextSubBar.tsx)位于 `<main>` 顶部，只在策略（含 `/strategies/:id` 策略详情）、因子、回测、账户与组合、组合风险五个页面显示（可用胶囊链接支持 `ArrowLeft/ArrowRight/Home/End` 键盘横向切换，`< 640px` 窄屏收敛为带边缘渐隐提示的单行横滑胶囊条）。子视图仍由原查询参数决定，页面组件从地址读取当前子视图，因此前进、后退与分享链接保持一致。`/portfolio` 也接受 `?portfolio=accounts` 打开分账户看板，`/portfolio/risk` 的「希腊值敞口 / 事前风控审计」只由 `?view=preorder` 决定。

[会话胶囊](SessionCapsule.tsx)挂在顶栏右侧，在所有页面可用（触发器支持 `ArrowDown` 打开并聚焦面板首项，管理员态展示与服务端对齐的默认 60 分钟剩余有效期倒计时，受管管理员态提供无刷新 SPA 路由进入 `/settings/publication`）。它订阅共享的管理员会话状态，不在挂载时发起请求；打开胶囊时（非回放且状态未核对）才调用 `checkAdminSession`。有效交互（输入、点击、切页签/路由及受控同源 `postMessage` 心跳）由 [AdminSession](AdminSession.tsx) 与 [Audience](Audience.tsx) 通过 `useAdminSessionRenewal` 节流续期，仅后台轮询不续期并按服务端到期严格撤下私有视图、清空私有查询缓存与断开私有订阅。退出调用与研究页相同的 `closeAdminSession`，失败时保持私有内容隐藏并提供重试。

[标的搜索](InstrumentSearch.tsx)在输入框下方提供 `screen`、`radar`、`gaps`、`heatmap`、`oi` 快捷命令胶囊（点击填入命令并聚焦输入框），并在标的列表下方提供可按关键词实时筛选的四域工作台页面速达网格（无匹配行情标的时支持 `ArrowUp` / `ArrowDown` 在速达链接间切换高亮并按 `Enter` 直达目标页面，未授权会话下保持零 `role="option"` 暴露，保留显式回放参数）。桌面端[主导航](TerminalNavigation.tsx)支持 `ArrowLeft` / `ArrowRight` 跨一级业务域切换与 `ArrowDown` 直入二级浮层链接巡航；窄屏 `< 1080px` 侧滑导航置顶四域胶囊速筛与搜页框，打开时默认展示全部 22 个页面链接。
