# Web API 入口

[index.ts](index.ts) 配置唯一的 Hey API 客户端，baseUrl 取页面 origin。replay 或 paper 等运行模式由服务端决定。生成文件位于 [generated](generated/README.md)，来源和校验方法见 [构建说明](../../docs/build.md#更新生成客户端)。

[研究反馈](labFeedbackWeb.ts) 单独调用 `strategyLabFeedback`，只发送同源、无查询参数、禁止缓存的管理员请求。区分整页 `LabFeedbackReport` 与单轮 `LabFeedback`，核对双项计数、优先级、来源、补采状态、交易日覆盖和原因码。权限失效时清除实验室缓存，校验失败时撤下旧内容。只有已匹配的 SDK 记录可按课题和轮次跳转。

[策略实验室](strategyLabWeb.ts)使用同一生成客户端的 `strategyLabCatalog`、`strategyLabBacktest`、`strategyLabActivate`、`strategyLabDeactivate` 及历史单窗的 `strategyLabExecution`、`strategyLabExecutionStop`。[研究记录](labStudiesWeb.ts) 使用 `strategyLabStudies` 按整轮分页，只合并同一范围且不重叠的结果。静态页面不读取研究文件，校验游标、模型损失、反馈、展示单元格和试验统计后才呈现。提交前复核研究权限与 CSRF 令牌，每次新操作分配唯一幂等键。网络异常不自动重放变更。回测须匹配策略版本、完整十进制配置、因子集合与五档分组。验证段指标、训练与验证期数须同时出现或同时省略。启停信号后回读目录。停止旧窗口须回传已核准的通道、绑定修订和精确回测版本，核对新修订并再次读取执行状态。历史单窗的 64 位字符串修订与账户的整数修订各自核验。切换会话时中止请求，拒绝授权后撤下私有视图。

[子账户适配](subaccountsWeb.ts)复用生成的 `strategyLabAccountStrategies`，由[共享查询](../hooks/useAccountStrategies.ts)按管理员会话读取；同时在保持 [`openapi/web.commit`](../../openapi/web.commit) 与生成客户端原样的前提下，声明可选兼容类型 `EntityBrokerValuationView`、`EntityFundingVerificationView`、`EntityReconciliationWithBrokerView` 与 `EntityAccountViewWithValuation`（含可选 `live_grant_persistent` 与 `live_grant_mode`），向上承接 IBKR 券商只读估值、初始资金核验、双对账与持久交易授权扩展字段，向下兼容旧版未返回这些字段的响应。[账户策略投影校验](accountStrategies.ts)按 `account-strategies.v1` 检查已审核目录与最近观察的结构、输入和精度。回执可属于已撤销的参数版本。展示前按[完整身份和账本修订](../domain/accountStrategies.ts)核对归属。[主机许可](channelPermit.ts)只读取当前状态，按通道与账户独立核验，支持 Live 持久交易授权（无固定到期、超过 8 小时仍有效、拒绝矛盾元数据）并保留对旧短期许可的到期与 8 小时上限校验（绝不静默升级）。子账户还需精确匹配主机及账本的策略、版本、摘要和修订。读取状态不会签发许可。受管主机由同源 `/manage/production/action` 的 `status` 核对通道，Live 只引用主机许可。受管账户换绑开始后，若实体开关已开或 Live 许可仍有效，先读主机状态以同步旧授权失效，再自动回读账本。这一次只读状态请求若收到主机忙或状态变化的 409，最多补读两次。其他失败直接提示，原变更不会重发。仅独立 HTTP 环回开发入口在未持有持久交易授权时保留[短期许可确认](localGrant.ts)，浏览器无法精确序列化纳秒整数时禁止提交。

启用子账户时的 `confirmation` 包含 `strategy_version_ref`、`strategy_digest`、`binding_revision`。实体级不带这三项。降级不附带许可。换绑的 `begin`、`complete` 和 `abort` 都传当前正整数修订和 `new_strategy` 的完整目标。完成须确认仓位处置方式，中止不依赖目标仍在审批目录。冲突先回读账户与审批状态，刷新前不自动重试。

离线浏览器用例读取本地构建，并拦截模拟的系统状态、示例回测、管理员能力检查、W8 敞口和场所深度响应。[浏览器测试边界](../../docs/data-guard.md#浏览器测试)

仪表盘使用 `statusOptions` 和 `sampleOptions` 获取系统与示例摘要。受管站点读取系统状态、行情状态、示例回测、数据集、作业列表、详情和复盘都需要管理员身份。非受管开发环境允许匿名读取上述状态、示例和数据集，匿名作业及复盘仅限 `DemoStrategy` 与 `SmaCrossover`。复盘 K 线始终单独核验权限。历史和配置回测的列表都请求 `include_summary=false`，报告在查看详情或比较选中的作业时读取。历史提交与原键确认携带临时 Bearer 令牌，配置回测使用管理会话。两种工作台都用同一 `Idempotency-Key` 提交和确认。[作业请求](backtestsWeb.ts)

[配置策略回测](researchWeb.ts) 读取 UTC 半开时间窗，转换到页面使用的 `YYYY-MM-DD`。提交时先核对时间窗，只给已换算的日期附加一次 `T00:00:00Z`。含时区偏移的旧记录按同一规则恢复，结束日保持原 UTC 边界。无效时间窗在请求管理凭据前返回参数错误。[日期约定](../features/research/README.md#在线编辑与复制参数)

调用生成客户端时，用 `auth: bearerAuth(token)` 按契约的认证方案传入令牌。回调只向 HTTP Bearer 方案提供令牌，由客户端写入 `Authorization`。管理员会话 Cookie 由浏览器随同源请求管理。

创建会话后，只带同源 Cookie 读取一次 `/api/v1/me/capabilities`。比对新建会话与回读的 CSRF 令牌，匹配后才通知已确认的能力。回读仍是游客、回读失败、缺少目标能力分别提示。即使创建响应丢失，仍清除旧视图并重新核对。回读不会重发 Bearer 令牌或自动重放登录。确认期间重新聚焦、重开顶栏菜单或退出后再登录触发的并发查询只等待本次已核对的产品权限。不能用等待中的结果发起写入。离开原页面后，新页面按自身权限核对。

[管理员接口](adminWeb.ts) 在同源能力查询中比对管理员授权产品及当前 Cookie 对应的 CSRF 令牌，并按服务端默认 60 分钟（3600 秒）对齐会话剩余有效期（优先解析 `GET /api/v1/me/capabilities` 可选 `expires_in` 与响应头 `X-Admin-Session-Expires-In`）。令牌只在请求和订阅闭包内用于确认、节流续期（`renewAdminSession` 调用 `PUT /api/v1/admin/session`，对旧版 404/405 静默降级）及识别会话变更，不加入查询结果、缓存键或浏览器存储。定时能力复核、`GET /api/v1/system/production` 生产机摘要与 `POST /manage/production/action` 只读 `status` 轮询均显式附带 `X-Fertile-Background-Poll: 1`，绝不触发续期；续期绝不延长实盘委托许可。离线、页面挂起、核验失败、续期返回 401/403 或到期均立即清除内存令牌并撤下私有视图，恢复时重新核验。订阅在内存中用空对象区分登录会话，供页面识别同一登录下的多次挂载。退出或停止订阅时清除令牌引用。同源会话请求返回 401 或行情事件流明确通知撤权时会重新核验权限。Bearer 请求和单个产品的 403 保留各自的错误处理。写入前仍单独读取最新能力，等待期间如发生断网、权限撤回或会话更换，取消这次写入。自选更新在排队时绑定当前会话。新会话可以独立更新，旧队列未发出的更新会取消。已发出的请求以服务端处理结果为准，结果未知时不使用新会话代查。

TanStack Query 默认在 15 秒内将读取结果视为新鲜，读取失败由页面提示和提供重新读取。HTTP 错误保留状态码与 web 错误代码。示例接口的 404 显示空结果。提交或确认请求的客户端超时为 10 秒。只有按键查询返回 `404 job_not_found` 时，页面才提供同键同参数重试。[操作与状态说明](../../RUNBOOK.md#验证历史回测工作台)

## 博客公开读取

`GET /api/v1/blog/posts` 返回已发布文章摘要和 `next_offset`。列表使用返回的偏移加载后续结果。`GET /api/v1/blog/posts/{slug}` 返回单篇正文，`404 blog_post_not_found` 对应统一的文章缺失状态。两项请求沿用生成客户端的同源设置，公开请求省略凭据并使用 `no-store`，页面重新进入时重新确认文章可见性。[博客页面](../features/blog/README.md) · [固定的 OpenAPI 来源](../../openapi/web.commit)

## Wave 4A / 4B 补齐端点与渐进数据入口

客户端按 [`openapi/web.commit`](../../openapi/web.commit) 同步生成 [`src/api/generated`](generated/README.md)，并将新生成的运维/治理端点与此前未接线的只读字段全部以按需渐进方式接入，不改变既有页面的首屏请求白名单：

- **回测队列租约态势与作业取消（[backtestsWeb.ts](backtestsWeb.ts)）**：按需调用 `GET /api/v1/backtests/worker-status` 展示 `queue_present`、`queued`、`running`、`leased_running` 与 `unleased_running`（失租孤儿运行作业显式告警）；排队或运行中作业经两步确认调用 `POST /api/v1/backtests/{id}/cancel`（携带同源 `Origin` 与 `X-CSRF-Token` 或临时 Bearer），每次确认均先读取同一编号的作业，`504` 后再次确认时若已取消则不再发起写入，`job_cancelled` 显示为「作业已取消」。
- **审批决策信号只读流水（[decisionSignalsWeb.ts](decisionSignalsWeb.ts)）**：`/trading` 与 `/strategies` 在抽屉展开且管理员会话有效时调用 `GET /api/v1/decisions/signals`（`after`、`limit`），保持 `target_shares` 与纳秒时间戳精确字符串，`404 decision_not_published` 渲染明确未发布空态。
- **四路 Finance 熔断器与子账户控制审计台账（[subaccountsWeb.ts](subaccountsWeb.ts)）**：`SystemStatus.finance.circuits` 在首屏与 `/system` 零额外请求拆解 `research`、`market`、`accounts`、`radar` 四路熔断状态，由 `radar.independent` 区分独立与共享行情回路；`/portfolio?portfolio=subaccounts` 按需展开调用 `GET /api/v1/accounts/subaccounts/audit`（`account_id`、`sub_account_id`、`action`、`limit`、`before`）展示执行控制审计台账。序号与游标均按原始正整数文本保存和转发。
- **系统就绪探针、逐标的时效、订阅线路预算、实时采集缺口与 Drive 灾备恢复点（[systemProbesWeb.ts](systemProbesWeb.ts)、[recoveryWeb.ts](recoveryWeb.ts)）**：`/system` 按需调用 `/healthz/ready`（兼容 200 与 503 `Health` 响应体）、`GET /api/v1/market/status`、`GET /api/v1/market/subscriptions` + `GET /api/v1/market/subscriptions/budget`（在同时持有 `restricted_market_data` 时核对 Web 订阅槽位与券商线路预算分配）与 `GET /api/v1/quality/finance-gaps`，并完整映射 `BackupStatus` 的 `no_verified_point`、`last_recoverable_point`、`coverage`、`disaster_recovery` 与 `last_isolated_restore.point`。
- **行情复权/向左续读、期权汇总/历史批次与研究/告警扩展字段**：[marketChartWeb.ts](marketChartWeb.ts) 正式投影使用分时与日线，支持 `adjustment` 复权切换与基于覆盖范围的[更早 K 线续读](../features/market/README.md)，向前续页的 `next_start` 不用作更早窗口的起点；[market/index.ts](market/index.ts) 提供按需 `marketSubscriptionCoverage` 与 `marketProjectedEvent` 探针；期权页提供按需 `GET /api/v1/options/flow`（需要确认过的合约编号和时间窗口） 与 `GET /api/v1/options/history`；[researchLineageWeb.ts](researchLineageWeb.ts) 与 [researchWeb.ts](researchWeb.ts) 支持目录按类型/标的/主题（`topic`）/可见分区（`visibility_partition`）/质量/审核状态服务端筛选、游标分页、许可到期时间、因子治理演进历史/参数/许可边界/对标因子、历史多轮评估对比、策略编译输入源规格与 `depends_on` 组件拓扑、`conflict_rules` 及多窗口 `cagr_pct`/`volatility_pct`，[studiesWeb.ts](studiesWeb.ts) 为 `research.v4` 保留经校验的 `lifecycle_stage`；[notificationsWeb.ts](notificationsWeb.ts) 支持 `?unacknowledged=true`、`duplicate_count`、`reminder_seconds`、DND/汇总投递明细与按需静默审计。

## 第 3 批契约差异

本批 [web OpenAPI](../../openapi/web.openapi.json) 从 `fcfda737d5152518d1d77cd55a5287c7185f3fb7` 更新至 [锁定的 web main](../../openapi/web.commit) `87283ffa99ad36d1d57bdd44867741bc23eab247`。该 web 已包含锁定 finance `7b874d78501b861a9bde527a7df644f748fec2d1` 的 W14 和增加 F16 期权流的 W16。随后合入的 W15 将 finance 来源前移到包含 F15 的 `e1c77c8abe12969247817a266c3bdbd3f3efcb87`，这是配套集成应使用的 finance 提交。对比两次导出的 JSON，路径由 64 增至 67，两个既有 PUT 有变化，schema 由 294 增至 295。以下路径使用 `/api/v1` 前缀。

| 范围 | 变更 |
| --- | --- |
| W16 WebSocket | 新增 `GET /options/flow/ws`，带已确认的 `con_id`、可选不透明 `cursor`。101 后接收 F16 1.0 文本帧。浏览器使用同源会话 Cookie，握手须带同源 Origin。 |
| W16 SSE | 新增 `GET /options/flow/sse`，带 `con_id` 和可选查询 `cursor`。非空 `Last-Event-ID` 优先。响应为 `text/event-stream`。 |
| W16 恢复快照 | 新增 `GET /options/flow/snapshot`，按 `con_id` 与 `[start, end)` 读取。新增的 `OptionFlowStreamSnapshot` 包含不透明 `cursor` 及既有 `OptionFlowObservationPage`。该游标用于同一合约恢复，逐笔核验继续走 W9 REST。 |
| W15 自选与深度焦点 | `PUT /watchlists/{id}` 和 `PUT /market/depth-focus` 的 200 响应体沿用原定义，新增 `X-Finance-Subscription-State`（`enabled` 或 `disabled`）。自选增加 502，深度焦点增加 502、503。两个 PUT 均沿用 429。web 先保存再转发。遇到需求拒绝或 502、503、504 时，前端读取对应的已保存状态并等待显式操作再次提交。 |
| W14 与既有读取 | 延续 U7 的 W2b、W8、W9，U8 的预算与槽位和 U9 的 W5 静默契约。既有 HTTP 路径、schema 和鉴权方案全部保留。 |

W16 流要求管理员会话或 bearer，重连重新鉴权。收到 `reset_required` 后应关闭旧连接，读取同合约快照，再用快照游标订阅。web 随 F16 持有 `finance.option-flow-ws.schema.json`、`finance.option-flow-sse.schema.json` 和合成的 `finance.option-flow-stream-examples.json`。U11 复用 U10 已生成的 W16 SSE 操作、快照操作与类型。既有行情 WebSocket 和运维 SSE 沿用 1.0。frontend 使用既有 web 托管及 fertile 部署清单。[W16 消息契约](https://github.com/viramoon/web/blob/87283ffa99ad36d1d57bdd44867741bc23eab247/docs/api.md#w16-期权流推送与续传) · [本地验证](../../RUNBOOK.md#验证第-3-批契约)

## 第 2 批契约差异

[web 来源提交](../../openapi/web.commit) 从 `6e5fd80a56c3ab2fd0634fd69ecec3b7315dcd06` 前移到 `fcfda737d5152518d1d77cd55a5287c7185f3fb7`。锁定 web 的 finance 来源为 `86dcc8604b6881d648418a25e6cd13c24d4a9b01`。两版 [OpenAPI](../../openapi/web.openapi.json) 的 JSON 结构对比显示新增 12 个路径、更新 17 个既有路径，并新增 110 个 schema。以下路径使用 `/api/v1` 前缀。

| 范围 | 变化 |
| --- | --- |
| W2b 策略 | 新增 `GET /strategies`（版本页）、`POST /strategies`（登记）、`POST /strategies/validate`（带计划预览的校验）和 `GET /strategies/{id}/versions/{version}`（固定版本的计划预览）。同源会话写入要求 Origin 和 CSRF。单份源文件 UTF-8 上限 256 KiB。 |
| W2b 因子 | 新增 `GET /factors`、`GET /factors/{id}/evaluations`、`GET /factors/{id}/evaluations/{evaluation_id}`，分别返回目录、评价分页及指定因子版本的评价详情。鉴权只对管理员开放。 |
| W2b 回测 | `POST /backtests` 接受 `JobRequest \| BundleSubmission`，新增 404，保留原有 413，并更新同源会话的 `Origin` 参数说明。`GET /backtests` 和 `GET /backtests/{id}` 在受管模式下要求管理员身份，配置作业在两种模式下都仅限管理员读取。游标保持 int64，指向本页末个可见作业。原按键查询路径与历史深链沿用。 |
| W8 期权链 | `GET /options/chain` 增加 `underlying_con_id`、`expiry`、`after_con_id`，新增 200（`OptionChainPage`）、502、504，补充 401、403、429、503 的响应说明。只使用旧 `instrument_id` 的查询仍可收到 `finance_contract_pending`。 |
| W8 敞口 | `GET /options/exposure` 新增 `underlying_id`，保留 `instrument_id` 别名与 `as_of`，说明四种 `scenario`。新增 200（`OptionExposureResponse`）、404、502、504，并补充 401、403、429、503 的响应说明。未支持的情景仍可返回 `finance_contract_pending`。 |
| W8 场所、历史与调度 | 新增 `GET /market/depth`（股票场所档位）、`GET /options/history`（采用纳秒字符串表示区间）、`GET /market/subscriptions/budget`（券商额度）、`GET /market/subscriptions/coverage`（合约订阅区间）。上述路由都需授权。 |
| W9 流水 | `GET /options/flow` 为既有时间窗参数增加必需的合约 ID。新增 200（按模式返回观察页或历史核验页）、404、502、504，更新 503 说明。只传旧 `instrument_id` 需升级查询。新增 `GET /options/flow/observations` 和 `GET /options/flow/verification`，使用合约 ID、UTC 半开时间窗和 offset。 |
| W12 同源鉴权 | 调整 `POST/DELETE /admin/session`、`POST /alerts/{id}/ack`、`PUT/DELETE /alerts/{id}/silence`、`POST /integrations`、`PATCH /integrations/{id}`、`PUT/DELETE /integrations/{id}/credential`、`POST /integrations/{id}/tests`、`POST /notification-channels/{id}/tests`、`PUT /notification-rules/{id}`、`PUT/DELETE /notification-rules/{id}/silence` 的 Origin 参数说明。SSE `GET /events` 和 WS `GET /stream/market` 更新连接鉴权说明。 |
| 既有 schema | `ErrorDetail` 增加可选 JSON Pointer `path` 和一基 `location`。`Product` 增加 `strategy_research`。`Subscriptions.finance_lines` 注明是旧标记，实际额度从独立接口读取。 |
| 新增 schema | 110 个新定义覆盖策略源、计划、诊断、因子、配置提交、期权链、W9 证据、历史 bar、场所深度、额度与覆盖，以及 OI、GEX、wall 和过零区间。HTTP 路径、既有 schema 和鉴权方案没有删除。 |

本仓库此次只锁定 web 的 HTTP 导出和生成客户端。既有 WS 与 SSE 订阅继续使用已部署的 1.0 帧。frontend 无独立的 `service.yaml`、迁移、环境变量、端口或进程；T3b 应匹配 web 与 finance 的完整提交并部署对应 dist。[构建与生成流程](../../docs/build.md)

## W6 契约差异

[web 来源提交](../../openapi/web.commit) 从 `9132c5dc2e40f94d96151fbcc2989abbbb53d778` 前移到 `6e5fd80a56c3ab2fd0634fd69ecec3b7315dcd06`。W6 的 finance 来源为 `fc5e153e9727181f5748659c0610b2fbc2b49769`。以下各项来自两版 [web OpenAPI](../../openapi/web.openapi.json) 的比较。

| 变化 | 接口或 schema | 含义 |
| --- | --- | --- |
| 现有定义 | HTTP 路径与操作 | 沿用现有操作、参数、权限、状态码和响应引用。 |
| 更新引用 | `QualityCoverage.watermarks` | `GET /api/v1/quality/gaps` 的覆盖项水位引用 `QualityWatermarks`，可空。 |
| 新增组件 | `QualityWatermarks` | 直接包含 `local_durable`、`projected`、可空的 `remote_verified` 和 `source_latest`。 |
| 新增组件 | `QualitySourceObservation` | `source_latest` 的观测包含 `channel`、`instrument_id`、`epoch`、`seq`、`receive_ts` 和可空的 `exchange_ts`。 |
| 现有定义 | `MarketWatermarks`、`SourceObservation` | `GET /api/v1/market/watermarks` 继续返回含 `access`、`as_of` 和 `watermarks` 的行情包装结构。 |
| 新增组件 | `FundingRate`、`OpenInterest` | 独立负载分别携带 `rate` 与可空的 `next_funding_ts`，以及 `quantity`。 |
| 更新分支 | `Message` | 加入 `funding_rate` 和 `open_interest`。 |
| 更新版本条件 | `Event` | 1.0 延续原消息集合。2.0 永续事件要求 `revision` 为 `"0"`，允许 `perpetual_context`、`funding_rate`、`open_interest`、`gap`、`reset`、`heartbeat` 和 `status`。 |

W2a REST WAL 可返回新事件。永续摘要沿用 `/market/derivatives` 中的 `perpetual_context`，保留标记价格、资金费率和持仓量的精确文本。行情 WebSocket 仍发送 1.0 帧，遇到 2.0 时由 web 发送 `unsupported_version` 重置。运维 SSE 沿用原协议。frontend 构建后仍由 web 托管。[生成流程](../../docs/build.md#更新生成客户端)

## 行情视图适配层

目录、分页、指标、图表和写入前的能力查询归属于启动它们的会话。结束或撤权会取消请求、定时器和连接，并清除缓存、额度与焦点。旧会话的回调和清理函数不能更新新会话。目录移除标的时，同一次通知就会撤下原有报价。

目录复验通过后，适配器先停止旧订阅并清除实时报价与盘口。对同一次观察，若所选标的分区、来源、产品、许可、读取方式均一致且已提交水位没有回退，重读期间 `read` 返回加载状态，`history` 仍提供已核验的主图历史。标的消失、授权改变、结束观察或会话、流重置均清除旧历史。重读结束后使用新结果，读取失败、无可用历史或拒绝访问时清除旧图。只有每根 K 线的原始时间、结束时间、开高低收、成交量和临时状态都相同时才复用旧的 K 线数组，覆盖信息和指标仍取本次结果。

[分区读取](market/partitions.ts) 核对目录水位、快照位置、分页方向、条数、分区标识和 UTC 半开区间。只有显式空游标表示末页。[行情记录校验](marketWebModel.ts) 在缓存或使用前核对来源、产品、许可、场所、事件版本、时钟、代次和修订目标。产品 WAL 依旧保存完整原始顺序，每个分区只引用自己的记录，控制消息与更正保留在原位置。

[逐笔成交表](market/trades.ts)与[基准条](marketBenchmarks.ts)按交易所时间从新到旧排列，缺少交易所时间时使用接收时间。同一纳秒先比较分区代次 `epoch`，再比较序号 `seq`，数值较大的在前。更正使用修订后的时钟和原成交的代次、序号。按日期读取时，一次扫描用整数纳秒确定位置范围，保留只有接收时间的成交。展示时同一批次内连续落在同一秒的记录共用 UTC 时间前缀，保留九位小数。运行 `pnpm exec vitest bench --run src/testing/market-trades.bench.ts` 可复测合成逐笔解码和排序。

[W2a web 适配器](marketWeb.ts) 实现 [MarketDataAdapter](../domain/market/marketData.ts)。正式行情路由先检查 `restricted_market_data` 管理员会话，再经唯一生成客户端读取标的和产品、WAL 与水位、K 线、指标列、最优报价、盘口、逐笔和永续上下文。读取使用 `no-store`。默认自选 GET/PUT 使用 `default` 自选 ID 和服务端 revision，409 后读回服务器状态。深度焦点可设置或清除，写入带 Origin 和 CSRF。受管 Web 返回 `X-Finance-Subscription-State: local-only` 时，只确认浏览偏好已经保存。实际订阅由生产机配置决定。开发环境仍支持 W15 的 `enabled` 和 `disabled`。连接中断或订阅需求转发失败时，适配器用对应 GET 核对原会话中 web 保存的选择，不自动重发写入。[第 3 批契约差异](#第-3-批契约差异)

[原导入入口](marketWeb.ts) 继续导出 `createWebMarketAdapter`。适配器的目录、会话与选中标的状态集中在 [market/index.ts](market/index.ts)。[selection.ts](market/selection.ts) 汇总所选标的的读取结果与拒绝状态，[quotes.ts](market/quotes.ts)、[trades.ts](market/trades.ts) 和 [bars.ts](market/bars.ts) 分别处理报价与盘口、逐笔、K 线与指标。[wal.ts](market/wal.ts) 验证产品窗口和位置，[request.ts](market/request.ts) 提供共用的请求选项与分页读取。

K 线发布序列经生成客户端读取 `GET /api/v1/market/chart`。浏览器从获准显示的 WAL 产品选择标的、来源和产品，并核对返回的周期、复权口径和许可。指标请求采用 finance 已有的版本化配置，精确数值、预热和缺值按发布顺序读取。对应周期未发布时，已验证的 WAL 或授权发布细周期可用于完整时间桶聚合。基准读取与主图分别校验来源。比较基准时优先查目标周期的发布序列。该周期不支持直接查询、返回 404 或经验证为空时，再查获准的原生分区和更细周期。单次比较读取不会重复查询同一发布序列。授权拒绝、服务故障和来源校验失败会终止本次比较。取消后丢弃迟到结果。[已有回测成交](marketChartMarkers.ts)使用同源作业详情 GET，核对作业、标的和币种。成交按 UTC 纳秒时间筛选并升序排列，同一时刻保持来源顺序。价格和数量沿用精确十进制文本。[行情终端](../features/market/README.md)

主图启用 GEX 叠加后使用同源 W8 `GET /api/v1/options/exposure`，传入当前 `underlying_id` 和 `scenario=call_long_put_short`。绘制前核验返回标的、情景、显示许可、完整覆盖及 `max_spot_age_seconds`。水平虚线使用发布的 `lower_spot`、`upper_spot` 和已有净 GEX 极值行权价。切换标的或关闭叠加会取消读取并撤下旧点位。[行情终端](../features/market/README.md)

顶栏搜索和行情页面共享同一授权行情适配器。搜索只包含已通过产品、许可和分区验证的标的，行情页仍可展示既有诊断状态。默认自选继续自动读取 `default`。选中额外分组后用同一 `GET/PUT /watchlists/{id}` 读取或保存 `us-stocks`、`crypto-perps` 和 `option-anomalies`。保存时一并固定分组成员和对应的 revision。等待 CSRF 请求头时收到的目录刷新不会改变待提交版本。409 或转发结果未知时核对同一 ID。正式组成员仅在当前授权适配器中缓存，保存由 web 持久化。服务端沿用既有组并集语义。[分组操作](../features/market/README.md#搜索与自选分组)

券商线路预算通过 W8 的 `GET /api/v1/market/subscriptions/budget` 读取。页面显示 `account_lines` 上限、`reserve_lines` 预留、`stock_lines` 常驻、`hot_lines` 热点及 `rotation_lines` 轮换行数。预算接口明确返回 `finance_contract_pending` 或无法提供有效预算时显示「券商线路额度待接入」。Web 订阅槽位独立读取 `GET /api/v1/market/subscriptions` 的 `web.active`、`web.limit` 与 `web.available`。其中 `finance_lines` 是兼容字段，券商状态以 W8 响应为准。管理员权限确认后同时发起目录和两项额度读取，空目录或目录读取失败时仍展示取得的额度。HTTP 401 触发会话撤回流程。

适配器优先通过 `/market/projection/market-partitions` 分页取得获准展示的标的、分区、可用起点、最近快照和投影水位。打开页面读取目录，选中标的后通过 `/market/projection/market-partition-records` 按分区和投影水位查询有限记录。同一轮选择内，最优报价与深度来自同一盘口分区且查询截止时间一致时，共用一次读取和快照校验。基准和已加载自选组的小时线按需读取少量记录，分区末位置和许可一致时复用缓存。目录接口返回 404 的产品沿用原有 WAL 适配器，从产品持久前缀按 `next_after` 续读，允许因字节上限提前返回的短页。数据仅驻留当前授权视图的内存，撤权或离开页面时清除。

逐笔在 UTC 半开区间内按交易所时间筛选，缺少交易所时间时用接收时间。同一分区的历史更正按目标 epoch、seq 合并，保留最高修订号及其信封中的时间。重复到达的原记录或低版本更正不会覆盖已应用的修订。投影适配器单次返回最新一页，显示是否有更早记录。投影盘口用结束日午夜前的首次可用时间过滤，最多查四页以核对快照与后续增量。原有 WAL 适配器按固定 `through` 翻页，用过滤前的 `scanned_records` 验证游标，并从已验证 WAL 补入只有接收时间的逐笔。完全早于对应采集起点的区间跳过细节读取，调整日期时取消旧请求。[日期与覆盖语义](../features/market/README.md#数据类别与覆盖)

[同源行情 WebSocket](marketWebStream.ts) 读取 `/api/v1/stream/market` 的 F1 帧和 web 控制帧，使用 bigint 校验分区序号。投影视图仅在最近快照与产品投影水位相距不超过 512 个 WAL 位置时打开流，从快照之前开始重放。快照超出该窗口时，页面按周期读取投影。若仅浏览器断连，重连后的投影重放允许从同一快照重新建立基线。若 F1 报告上游降级、断连、缺口或重置，则清除旧盘口并等待[新的有效快照](../domain/README.md#盘口恢复)。同一次连接内，流适配器校验并应用增量，深度与同分区最优报价共用其结果。原生 EventSource 读取 `/api/v1/events` 的 `permissions` 与 `reset`，权限撤回清除可见数据、关闭两个流并取消 REST。合成适配器用于显式回放和测试。[W6 契约差异](#w6-契约差异)

行情 WebSocket 和期权观察 SSE 的重试从 1 秒上限开始指数退避，每次在 0 到当次上限之间均匀抽取等待时间。后台将当次上限扩大至四倍，并与前台共用 15 秒的硬上限。切回前台立即执行排队重试。仍连接的流会检查最近 30 秒内是否确认了订阅或收到通过校验的数据，期权 SSE 的保活也计入。无近期活动时，行情释放旧连接后用同一 checkpoint 重开，期权用最近已应用的游标重开。检查期间保留已确认数据，行情数据本身的陈旧标记继续由上游状态决定。

行情套接字创建或发送订阅失败、上游暂时不可用及订阅额度耗尽时，清除盘口并按上述退避重试。权限撤回时停止重试。仅在接入已读取的基线期间跳过重放前缀，追上既有水位或应用新帧后再遇到重复或倒退位置时触发重置。历史盘口中同一序号的相邻重复投递可有不同接收时间。若负载、游标、修订、交易所时间或首次可用时间冲突，则等待新的有效快照。

活动行情订阅收到有效 checkpoint 后只标记对应分区为已连接，断连或重置时撤去标记。若盘口与 L1 独立，盘口订阅期间 L1 仍显示定期读取的报价快照。界面只为实时且新鲜的读数添加状态圆点动效。

## 市场雷达

[雷达入口](../features/radar/RadarPanel.tsx) 仅用生成的同源 web 客户端。所有正式请求都要求 `restricted_market_data`。登录状态变更时清理 `options-web` 前缀的私有缓存。使用 `privateOptions`、`gcTime: 0` 和 `marketReadSignal`，切换查询取消原请求，15 秒超时。不会在浏览器持久化响应、行情或分页游标。

| 生成操作 | GET 路径 | 参数与范围 |
| --- | --- | --- |
| `marketRadar` | `/api/v1/market/radar` | 候选范围、底层代码、偏移和页长。`view=scan` 额外传 `focus=scanned/multiple/rapid_up/rapid_down` 之一，可叠加 `board`。服务端完成交叉筛选、排序和分页，返回全池状态、可选榜单及分钟异动摘要、匹配行、近期事件与复盘。 |
| `marketRadarAlerts` | `/api/v1/market/radar/alerts` | 按纽约交易日期、底层、到期日、告警类型、主动侧和最低权利金查询。后续页沿用筛选和不透明的 `before` 游标。 |
| `marketRadarInterest` | `/api/v1/market/radar/interest` | 必填实际期权根和到期日，允许指定公布日和较早的比较日。按需读取，页面不依赖候选池查询。 |
| `marketRadarHeatmap` | `/api/v1/market/radar/heatmap` | 实际根和交易日，可指定 0DTE、行权价中心及两轴分页位置。按精确十进制处理价格、金额与估值 |
| `marketRadarPrints` | `/api/v1/market/radar/prints` | 传完整合约或全根异常成交过滤。合约首页含分钟、近期交易日与观测覆盖。游标限原查询，历史翻页不自动刷新 |
| `marketRadarReconciliation` | `/api/v1/market/radar/reconciliation` | 按根请求至多 62 个自然日的采集核验。六组比较保留双向分母和样本数 |

[期权热力图](../features/options/heatmap/reads.tsx) 使用禁缓存的管理员请求。自动刷新开启时前台每 15 秒更新矩阵和逐笔首页，核验每 60 秒更新。遇到 401 或 403 隐藏整个私有视图，限流后手动重试。离开查询后不保留观察缓存。回放只按需加载独立的合成模块。

## 期权视图适配层

[持仓量看板](../features/options/interest/InterestPanel.tsx) 通过生成操作 `optionsOpenInterest` 读取 `GET /api/v1/options/open-interest`，使用同源管理员会话、`cache: no-store`、`gcTime: 0` 和可取消请求。只把选择条件放进地址栏。数据按回放模式和完整查询隔离。页面默认在前台每 30 秒刷新，可暂停或手动刷新。400、401、403、429 会停止该查询的自动刷新。切换标的或失去权限后清走旧读数。0DTE 仅在今日在线且有已确认的 Instrument ID 时额外读取一次绝对情景的 W8 敞口，并只展示与观察日、标的匹配的 `zero_dte`。其他到期日不请求估值。详情见[日期与覆盖口径](../features/options/README.md#持仓量与-0dte)。

[OptionsDataAdapter](../features/options/optionsData.ts) 定义浏览器内部视图接口。两页通过 `underlyings` 获取可选标的，用 `read(underlying, signal)` 读取含来源、流水与敞口的快照。切换标的或卸载时取消读取并丢弃迟到结果。允许两块内容独立为空，区分读取失败、确认无数据、未知分母和未评估 flip。十进制读数用经过验证的普通十进制字符串，时间以 UTC 字符串传入，交易业务日和 OI 基准日用独立日期。当前快照完整提供可浏览的合成结果，筛选在浏览器内进行。

[实时期权页](../features/options/WebOptions.tsx) 使用生成 SDK 读取 W8 链、标的场所深度和敞口，以及 W9 两类流水。选定 W8 合约后可直接填入 W9 流水查询。页面保留来源、产品许可、实测覆盖、后端情景与原始十进制值。发生 `finance_contract_pending` 时显示「待接入」。返回 `404 market_read_not_found` 时提示暂无数据。授权拒绝、上游错误和成功空结果各自呈现。历史期权链、独立额度和覆盖接口随契约生成，当前页面使用链、深度、敞口与流水的返回值。[合成数据与回放](../features/options/README.md)

[W16 实时观察](optionsFlowWeb.ts) 通过唯一同源客户端请求 `GET /api/v1/options/flow/sse?con_id=…`。收到 `status: live` 时确认起始位置，按事件 ID 去重。发布序号按 BigInt 比较，迟到的观察仍可展示，续传位置只前进。断线后重新鉴权并逐字节发送最近已应用的 `Last-Event-ID`。普通断线保留已确认观察。401 或 403 清除实时列表，`status: disabled` 和 `finance_contract_pending` 显示待接入，上游错误单独提示并退避重试。

每条已应用记录在窗口内同时核对游标、序号、许可和观察内容。相同标识对应不同证据时保留原位置并进入重试。先检查观察代次、到期日、证据十进制文本和订阅区间，再更新列表和续传游标。快照还需确认同一合约、请求窗口和完整分页。401、403 或显式取消展示许可时立即撤下受限内容，拒绝响应的正文无需读完。

F16 每 15 秒发送保活。观察连接的空闲上限与 W16 网关一致，为 45 秒，覆盖建连和前台长时间无响应。超过时限走原退避策略。重置后的快照读取也限 45 秒，异常时只重试快照。关闭订阅会取消请求、计时器和页面可见性监听。

收到 `reset_required` 后，适配器关闭流并撤下旧列表，用同一合约调用 `GET /api/v1/options/flow/snapshot`。恢复查询使用从 `1970-01-01T00:00:00Z` 到 `9999-12-31T23:59:59Z` 的 UTC 半开窗口，读取 finance 有限保留缓冲区里的该合约观察。快照与快照游标成对应用，下一条 SSE 从该位置继续。快照失败时重试快照。订阅、游标和观察只在当前视图内存中保存。W9 的历史时间窗独立设置。[离线验证](../../RUNBOOK.md#验证实时观察与续传)

### 时间、身份与许可

[研究叠加读取](researchLineageWeb.ts)调用 `/api/v1/market/radar/option-overlay`，只向同源 Web 提交 `symbol`、实际 `listing_root`、`underlying_id`、`asset_class`、交易日、最多 25 份合约和可选的分钟、到期日。缓存键含全部身份和时间条件。[校验](seriesOverlay.ts)将响应绑定到查询，核对底层与期权的授权、交易时钟、期权合约标识、计价张数和期限点。拒权、时间不一致和混入其他交易根均停止展示。完整的旧版归档可独立阅读，不能提升为新版估价凭据。

股票和 ETF 取 Databento EQUS.MINI，现金指数取 IBKR，期权取 ThetaData。无法确认调整系列底层时不剥离尾数。只展示可用时间不晚于截止的参考。定点价格、行权价、金额和乘数按契约核对，图形才做像素舍入。详见[期权读数](../features/options/README.md#核对挂牌系列和计价)。

## 研究工作台适配层

[W2b 适配层](researchWeb.ts) 使用生成 SDK 映射策略计划、因子、作业与报告。W2b 的 `BundleSubmission.source` 支持 `inline` 和 `registered`。前端发送 `strategy: "StrategyBundle"`、`source: { kind: "registered", id, version }`、`start` 与 `end`，并通过 `Idempotency-Key` 请求头传递作业键。版本内容与回放输入由 finance 固定。[历史工作台](../features/backtest/Backtests.tsx)读取列表和详情时，受管站点使用同源会话，非受管开发环境省略凭据。列表续页使用服务提供的 int64 游标。由于 JavaScript `number` 无法精确承载全部 int64，读取作业相关 JSON 时保留游标和作业 ID 的数字原文，并按十进制文本构造同源请求。浏览器需要支持 JSON 解析器的原始数字文本才能读取超出安全整数范围的 ID。[研究工作台接口](../features/research/README.md)

已发布作业仍通过详情接口读取汇总、最长完整绩效窗和旧版成交审计。带 `review_schema` 的作业通过[复盘读取适配层](backtestReview.ts)调用 `/api/v1/backtests/{id}/review` 及其 `/fills`、`/blocked`、`/bars` 子路由。适配层保留精确十进制文本与缺值，按作业保存的游标读取完整成交或限制记录，按会话和实际日线行数定位图表。复盘日线沿用行情授权，取自该作业记录的获准研究数据。授权失败、旧作业、无行情和数据源限制各自呈现。[复盘口径](../features/research/README.md#复盘已发布结果)

决策快照的 `reason` 可记录触发信号的原因，也可记录订单受限的原因。拦截与削减记录单独提供状态和可用于筛选的原因。

## U4 适配层

受管生产机在「连接与凭据」管理 Databento 美股与 ETF、ThetaData 个股和指数期权密钥。IBKR 在「双通道与停单」分别保存 Paper 或 Live，自动只读核验并建账。定月期货与现金指数行情可另选已保存的通道。「采集与存储」可预览并管理 Drive 品种清单，换月仅影响收数。旧版分类中的宽度保留作历史说明，受管服务不新增宽度订阅。「账户与策略绑定」进入账户工作台，绑定版本、允许交易、实盘本机许可和风控独立核验。

[生产机状态](../hooks/useProductionStatus.ts)由账户与接口设置共用。HTTPS 生产摘要带有 `X-Fertile-Production-Console: v1` 时，[账户入口](../features/portfolio/IBKRSetupLink.tsx)直达同站管理页的双通道标签。工作台只传固定片段 `#channels`，不传账号、密码或实体别名。生产摘要不可用时仍可查看已授权账户。

[接口设置](../features/integrations/WebIntegrations.tsx)对旧服务返回的 `licensed_options` 和 `ibkr_paper` 也应用受管规则。状态加载中、过期或读取失败均不恢复配置入口。仅在服务明确为未受管、无同站管理或游客看板标记、且目录仍提供该项时保留开发演练。已有活动版本或凭据提供停用和撤销操作，清理完成后自动隐藏。只读检查和历史清理均不改变账户交易权限。

[W3 通知](notificationsWeb.ts)、[W4 集成](integrationsWeb.ts) 和 [W4 备份及质量](recoveryWeb.ts) 使用同一个生成的 web 客户端。管理员使用同源会话，写入带 Origin 与 CSRF。规则和集成更新携带引号包住的 revision，邮件测试携带 UUID 幂等键。

集成从 catalog 读取允许标的和部署配置槽。测试绑定候选版本与 scoped test ID。失败和生产者 `adapter_unavailable` 展示为测试结果，原活动配置继续显示。启用使用最新通过的测试 ID，回滚使用 web 列出的版本。超时先检查服务端 revision 与最新测试，前端不自动重放写入。读取模型只保留凭据版本和轮换时间，界面使用固定掩码。

备份与质量接口需要管理员会话。Drive 恢复点年龄使用 web 按当前时刻计算的 `age_seconds`，告警使用 `alert`。`observed_at` 是状态文件修改时间，只用于展示，文件停止更新时服务端年龄仍会增长。web 以精确时长判定严格超过 3600 秒，再返回整秒年龄。返回 3600 秒且告警开启、生产者未降级时，界面显示超时。缺失、降级和停用分别展示。系统页展示 web 的综合告警。历史 `backup_stale` 事件只有在同一水位判定确认超时时才标为持续。仅有降级或缺少恢复点时，历史事件保留在完整列表，并排除在持续告警筛选之外。当前水位未告警、无法核验和 W3 恢复事件分别展示。缺口翻页比较快照时间，变化时回首屏重读。WAL 位置和计数保留十进制文本。

恢复适配器把生成的 `QualityGapsPage` 直接交给系统页。系统页从覆盖项读取 `QualityWatermarks`，逐字展示位置、序号及接收时间。缺少观测时显示「未知」。[离线验收](../../RUNBOOK.md#离线验证设置通知与系统页)

W3 的收件地址和全局邮件静默时段由 web 配置。[合成实现](operationsFixture.ts) 只在测试或故事中显式注入，并继续提供告警的一小时静默和解除。

告警页用 `incident_active` 判断事件是否属于当前事故。已恢复的历史触发记录保留在完整列表，同一主题再次触发也不会让旧记录进入持续告警筛选。仅对当前活动的备份告警额外核对一次 Drive 水位。旧版 web 缺少该字段时沿用事件阶段和处理结果，无法区分前后两轮事故。

回测完成、期权权利金突增、收盘价突破和跌破阈值的规则固定为单次触发。旧规则的触发次数若超过 1，页面会提示原值，用户保存规则后才改为 1。

### W5 主动静默

告警和通知规则的列表及详情直接读取各自的 `silenced_until`，值为 `null` 表示该目标未静默。每页最多 100 项。只有旧版 web 省略该字段时，客户端才按目标读取 `/api/v1/alerts/{id}/silence` 或 `/api/v1/notification-rules/{id}/silence`，每批最多并发 4 个请求。此时只在 `SilenceStatus.active` 为真时采用 `silence.until`，忽略已到期或解除的审计记录。

在同一路径发 `PUT` 设置静默，JSON 带未来的 RFC 3339 `until` 和去除首尾空白的 `reason`。以无请求体的 `DELETE` 解除。两种写入都要求管理员通知权限、同源会话、`Origin` 和 `X-CSRF-Token`。写入或解除后重新读取状态。连接中断或 HTTP 504 时先向 W5 核对结果，无法确认时提示用户检查最新状态。

现有 `openapi/web.commit` 已锁定含 W5 的 web 提交，升级契约使用[生成流程](../../docs/build.md#更新生成客户端)。[离线验收](../../RUNBOOK.md#离线验证设置通知与系统页)

## Paper 策略文档

[Paper 接口适配](paperStrategiesWeb.ts) 使用生成的 `paperStrategyVersions`、`paperStrategyVersion`、`validatePaperStrategy` 与 `registerPaperStrategy`。复用 `strategy_research` 管理员权限、同源会话、CSRF、登出中断和禁止缓存设置。读取和提交使用十秒截止时间。四种请求收到 401 或 403 响应头后立即通知当前视图，避免错误正文迟到时错过撤权。已取消的请求不能撤下新会话的视图。手动登记仅提交已验证的规范 JSON。完整预览按收到的 UTF-8 字节计算摘要，并与 ID、版本、标的和风控摘要交叉核对。金额始终保留十进制字符串。

写入结果不明时按原版本读取一次。只有 ID、版本和 SHA-256 全部相同才确认成功。目录刷新仅更新同一摘要的核验时间。上传文档、已登记版本和云端核对均不授权执行。详见[使用流程](../features/research/README.md#paper-分钟策略库)。

## 研究计划与证据

[studiesWeb](studiesWeb.ts) 仅调用生成的 `listStudies`，获取同源 `GET /api/v1/research/plans`。使用 `strategy_research` 管理员会话、禁止缓存，15 秒超时。收到 401 或 403 立即撤下私有视图。生成来源由 [web.commit](../../openapi/web.commit) 指向已合入 Web 提交。Web 已移除旧计划写操作，按[生成流程](../../docs/build.md#更新生成客户端)同步客户端。

每页最多 64 条。生成方法 `listStudies` 接受 `schema`、`state`、`study_id` 和 `limit`，下一页原样传入上页的 `next_cursor` 作为 `after`。各页复核筛选条件、任务身份和计划摘要。先核对规范字节 SHA-256，再按协议分开检查。Google Drive 下发的 `colab-task.v1` 使用 [12 字段投影](driveTasks.ts)，仅接收受限标识、清单摘要、起止日期、频率、硬件、超时、到期时间、标的数、期权根数和部分标的策略。浏览器重新计算投影摘要，任务清单摘要只检查格式并用于去重。同名冲突可独立查看，清单原件需在获准环境核对。进度 `coverage` 为已验分区数、所需分区数和排除标的数，后两项单位不同。未知合法阶段映射为中性提示，拒绝自由文本、额外字段、控制动作或夹带的报告结论。只有已验与所需分区相等且非零时才接受 Colab 就绪、运行和完成。详见[只读任务](../features/research/README.md#研究任务与历史证据)。

[矩阵历史记录](matrixNotice.ts)按已发布的 `research.v4` 形状识别。声明上限 64 KiB，核对规范字节、身份、轮次、预算与修订，按代号和版本与其他历史计划一起去重。矩阵报告核对请求摘要、分片、计算验证和产出引用。有可核对的计划四元组时，声明和产出的整数版本保留原始类型。审核回执的字符串版本须与产出唯一对应，同时复核对象类型、编号和摘要。缺少计划四元组且含整数版本的旧条目只缓存存在标记。其余协议保留 16 KiB 上限并拒绝夹带矩阵证据。

日线和事件历史记录按研究代号与版本去重。响应边界校验包括声明字段、摘要、版本、预算、修订顺序、候选集合、许可及结论。用十进制字符和指数定位有效数字，拒绝正回撤、负换手、超出单位区间的 Rank IC 和低于负一的收益，不通过浮点转换比较。仅对非合成报告复核固定结论。Rank IC 有值且不为正，或费后收益未超过基线，结论应为假设被否定。其余为证据不足。合成报告只允许演练标签。比较归一化有效数字与指数，不因末位差异误判。同步时间比浏览器时钟超前超过一分钟时拒绝回执，先检查时钟再刷新。服务端错误详情不会直接展示。

### 受管资料与事件声明

[readLibrary](libraryWeb.ts) 通过生成的 `researchLibrary` 读取同源快照，识别独立 v1 与有时限的 v2。限制为 6 MiB、100 文档、100 表、每表 48 列和 20,000 行、合计 240,000 个数据格。受管资料按 `entry_id` 核对来源角色、列规则和区域，在展示端保留原始显示值。刷新失败标记由 Web 提供，旧版计算许可字段不会开放操作入口。明细见 [Web 资料工具](https://github.com/viramoon/web/blob/main/docs/library.md)。

[studyCards](studyCards.ts) 按同版研究卡摘要、模板、截止纳秒、精确费用及核准口径回查历史事件计划。前端仅在同一管理员会话内保存短期引用。研究资料不可读时撤下关联信息。研究区退出使用 [closeAdminSession](adminWeb.ts) 调用生成的 `deleteSession`，核实 HTTP 204 和后续匿名身份。服务器已经确认匿名时无需再发删除请求。

单标的报告核对排除原因与总数、命中率、基准、共同失效、重叠、可选概率误差和净收益、开发与留出摘要及适用的归档检查点。计划 `cost_bps` 与 `event_finding` 的小数始终按字符串读取，收益保留尾零和大写 `E` 指数。真实事件的 `score` 或 `mean_net_return` 有值且不为正时记为被否定。留出有观察但不足窗时允许 `complete`，此时 `score` 为空，净收益仍参与判定。验证段所有候选均不足窗或留出没有有效观察时，`blocked/no_score` 只显示 `event_gaps` 诊断。[核对读数](../../RUNBOOK.md#核对事件费用观察和结论) · [版本与退化决策](../../docs/adr/ADR-0003-library-events.md)

[因子读端](researchWeb.ts) 从研究阶段依次核对审核记录，只把获准的前进步骤中完整的 `study:` 摘要用于回链。切换筛选和评价视图时保留同一个授权版本。评价清单与详情必须对应选定的因子、版本、数据版本和评价 ID。带研究证据的评价还须与目录数据版本相符，且评价及参与比较的因子分别满足许可要求。

[筛选适配器](factorScreenerWeb.ts) 按 `next_cursor` 读取排行。独立明细以已发布的 `factor_id`、`version`、`universe` 三项原值筛选，再核对对象种类、版本摘要、研究摘要、时点和标的池。直方图依次核对分箱边界与计数，最后一箱含上界。相关矩阵用 `factorCorrelations` 传入完整固定引用，生成客户端负责单次编码，表格校验全局行列编号和上三角。

[研究曲线核对](labCurveEvidence.ts) 按需调用生成方法 `strategyLabStudyCurve`，使用完整归档标识定位课题、轮次与零起始试验索引。对受限展示移除自身的 `projection_digest`，按键递归排序，以紧凑 UTF-8 JSON 加单个换行核对 SHA-256。保留原归档与曲线摘要，逐点核对预览与明细的交集。明细缺少任意预览点时拒绝替换。展示许可变化后重新读取授权范围内的目录。

[实验室目录](strategyLabWeb.ts) 对因子和策略模板的定义核对固定摘要，排除可变的就绪状态和已选试算。[课题目录](labStudiesWeb.ts) 对课题头核对摘要，翻页要求头部一致，轮次仍按独立归档核验。模型引用使用原模型摘要。[计划读取](studiesWeb.ts) 保留 `plan.canonical` 的原字节，计划引用核对请求 ID、版本与原计划摘要。同课题同版的不同请求可以并存。

[因子评价](researchWeb.ts) 收到完整评价引用时直接按固定批次读取。核对因子、版本、批次、摘要和适用的数据版本及许可。退出读取或身份失效时同时中止目录和评价请求，旧页返回后不再追加请求。验收期限独立于展示的统计窗口，只在因子定义中出现，缺省使用旧版的一个交易会话。

[Drive 任务](driveTasks.ts) 的附加频率、日期与标的合计须与原清单一致，分源读数只允许已知来源、状态及原因。[实验室补采反馈](labFeedbackWeb.ts) 对旧单标的请求逐项核对。带 `coverage_unit="partition"` 的请求最多三种来源，核对每种来源的计数、核验状态、原因和汇总，禁止通过数字自行推断已发布。

[研究计划](studiesWeb.ts) 将可读标题、假设、来源课题轮次与父计划摘要保存在外层。标题最多 160 个 Unicode 字符，假设最多 512 个。拒绝控制字符、账户标识、路径和敏感令牌。缺少轮次或课题、父摘要指向自身时拒绝展示。

[研究计划](studiesWeb.ts) 的实际观测次数必须与验收序号对应且不得超过预算。旧版缺省时沿用全预算核验。阶段时间按已给出的 UTC 整秒验序。产出审核要求已完成、有效的研究记录，且逐项精确匹配发布对象。[算力读取](researchLineageWeb.ts) 只接受近五分钟有效快照下的调度会话及经硬件核验的运行节点。档位、分片计数或租约异常时隐藏相应绑定。

[血缘与波动率](researchLineageWeb.ts) 仅保留展示许可、分区、质量、时效与身份均合格的邻居指标。主指标、验证值和多重检验调整值须与元数据一致，缺口数量按源项精确求和。期权期限结构与微笑使用同一份 `marketRadarOptionOverlay`，按请求的标的、日期、分钟及可选到期日核对，独立于合约链的分页。[挂牌校验](seriesOverlay.ts)核对授权、底层来源、期权实际合约和计价覆盖，[曲面校验](../domain/research/optionSurface.ts)核对最多 128 个到期日和每期最多 64 个实测报价，拒绝过期、重复或错序的报价。旧归档保留原有状态，不推断新合约、底层参考价或权利金。

[逐日归因](subaccountsWeb.ts) 使用 `subaccountEntityDetail`，按需传 `daily_limit=1500`、`daily_sub_account_id` 和 `daily_after`。日期和子账户联合升序，续页必须严格早于已读边界，满页时返回的游标须对应页首记录。仅归因行参与跨页合并。

## 研究与账户契约的正式来源

[客户端来源](../../openapi/web.commit) 取自已合入的 Web 主线 `28af9b245085fb5ef782cc7e2fda4f4b0667d4cb`，对应 Finance `2cf4bd5ac981004a5970578b4e6c0c5c20050bf2`。[生成器](../../scripts/gen-web-client.sh) 从同一归档导出 [Web 契约](../../openapi/web.openapi.json) 和 [挂牌名称](../domain/market/market-names.json)。[来源检查](../../scripts/check-web-source.sh) 复核提交归属和文件内容。

[实验室](strategyLabWeb.ts) 的独立回测使用返回的精确 `run_id`。选择或撤销本地信号须另行确认具体运行记录，并复读目录核对当前版本。账户换绑独立走 [子账户接口](subaccountsWeb.ts)，开始、完成及中止都传当前 `binding_revision` 和完整 `new_strategy`。完成与中止只采用待交接策略的实际身份。
