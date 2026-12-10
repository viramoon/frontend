# frontend 架构

采用 React + TypeScript + Vite 单页应用。frontend 是 fertile submodule，通过 web 读取系统与行情状态并提交回测。web（axum）同源托管静态产物与 API，使用 `127.0.0.1:8090`。Ruler 管理公网入口 `https://fertile.viramoon.com`，现有站点使用 `8080`。

## 页面与功能

| 路由 | 当前功能 | 后续接入的 web 接口 |
| --- | --- | --- |
| `/`、`/dashboard` | 管理员行情使用 W2a 自选、价量历史、指标、最优报价和场所订单簿。系统状态与示例回测为独立公共区。 | W8 券商线路预算和 Web 订阅槽位在空目录或目录读取失败时仍可查看 |
| `/trading` | W2a 只读报价、场所盘口、逐笔、永续摘要和自选。 | 与仪表盘共用订阅额度及深度焦点 |
| `/options/flow` | 管理员读取 W8 合约链与 W9 观察、核验及证据，可订阅 W16 实时观察及续传。显式回放提供合成流水。 | 覆盖依赖授权数据源、所选合约及历史区间 |
| `/options/exposure` | 管理员读取 W8 期权链、场所深度及 OI、GEX、0DTE 和情景。 | 实际覆盖依赖授权行情所有者 |
| `/strategies`、`/strategies/:id` | W2b 管理员研究目录、不可变版本、YAML 校验、行列诊断和登记。 | 编译资源由 finance 生产 |
| `/factors` | W2b 因子定义、阶段、训练、验证、样本外覆盖、IC 衰减和费前费后报告。 | 评价报告依赖已发布的研究快照 |
| `/backtests` | 历史工作台通过 `?job=` 查看均线作业，公开列表支持续页。配置工作台使用 `?view=strategy` 查看作业及按键找回，用 `?run=` 读运行清单和模拟成交。 | 配置作业依赖 W2b 与 finance 固定的回放输入 |
| `/settings/integrations` | 通过 W4 目录和版本接口管理草稿、凭据、候选测试、启用和回滚。 | 实际探测以生产者可用性、权限与证据为准 |
| `/alerts` | 通过 W3 展示告警、投递与确认，通过 W5 设置或解除单条告警的静默。 | Drive 持续告警由 W4 恢复水位核验 |
| `/settings/notifications` | 通过 W3 读取和更新规则并测试邮件，通过 W5 设置或解除通知规则的静默。 | 收件地址与 SMTP 配置由 web 部署管理 |
| `/system` | 保留系统、行情采集状态及示例回测，显示 W3 通知健康。管理员可通过 W4 查看 Drive 恢复点、采集水位与缺口。 | 备份与 F3 质量数据由部署发布 |
| `/blog` | 保留文章列表入口及空态。 | 博客后续 issue 待排期，当前契约草案未定义博客接口。 |

表中的 API 路径以 `/api/v1` 为前缀。后续列记录 v1 方案 §E2 中各页面依赖的能力和草案路径，实际接入以合入并锁定的 web 契约为准。现有页面继续调用系统和回测接口。

页面在 app 层组合各 feature。路由注册表定义路径、导航分组、回放参数传递和系统状态条的显示范围。应用层为各注册项绑定页面和权限边界。[路由结构](../src/app/routes/README.md)

页面通过生成客户端配合 TanStack Query 访问 web。系统状态和示例回测各有加载提示。系统状态的请求失败（含 404）显示错误提示。示例回测的 404 显示「暂无示例回测」，其余请求失败显示错误提示。盈亏直接显示接口返回的十进制文本。[请求入口](../src/api/README.md)

## 层间依赖

领域层统一保存行情、研究和运维契约及纯计算。API 适配器依赖生成客户端和领域模型。共享组件使用领域模型展示读数及状态。各功能通过自身适配器或公共 API 读写数据，并由 app 组合。ESLint 检查层间与功能间的导入方向，`scripts/verify-boundaries.mjs` 覆盖别名、相对路径、类型导入、重导出和字面量动态导入。生成文件参与依赖检查，格式仍以生成器输出为准。[领域目录](../src/domain/README.md) · [依赖规则](../scripts/module-boundaries.mjs)

## 行情终端与显式回放

web 行情和合成回放都保留十进制源字符串。图表仅在传入 Lightweight Charts 时转成近似坐标，报价、成交、档位及主图读数使用原始精度。行情类别、时间、来源与时效见[行情终端](../src/features/market/README.md)，图表署名见[共享组件](../src/components/README.md)。

陈旧的 L1 与历史 K 线可保留并标记陈旧。场所盘口的双侧价格梯子按单档或累计数量显示深度。订单簿在断序、重置、陈旧、断开或权限撤回时立即清空档位与深度条，等新快照恢复。窄屏使用自选和报价深度抽屉。顶部系统状态条继续使用 web 接口，使用 `?market=replay` 时行情面板显示 Fixture 标记。

主图、自选行情、L1 和永续摘要使用「价量历史」类别。盘口与逐笔使用「订单簿细节」类别，按标的、场所、产品及细节流分别读取采集起点，标出返回样本的时间范围或快照时点。[面板接入与筛选语义](../src/components/README.md#行情数据类别)
期权与行情共享状态、来源与时间展示组件。期权流表将时间、合约和记录状态分列并提供行内证据。GEX 的行权价分布使用带正负轴和精确读数的横柱，0DTE 仍可独立读取。合成回放继续展示观察、核验、缺口及敞口输入。[期权功能](../src/features/options/README.md) · [适配层](../src/api/README.md#期权视图适配层)

盘口梯子、GEX 横柱和期权流水只参考外部页面的公开布局，在现有 React 与 CSS 中独立实现。盘口参考交易所梯子和累计深度，GEX 参考按行权价分组的正负柱，流水参考列对齐和行内详情。此次没有引入 git submodule、fork、第三方源码或样式文件，也没有新增图表依赖。K 线继续使用 TradingView Lightweight Charts 5.3.0，保留可见署名和链接。[Binance](https://academy.binance.com/en/articles/what-is-an-order-book-and-how-does-it-work) · [Orderbook](https://github.com/mihailgaberov/orderbook) · [SpotGamma TRACE](https://spotgamma.com/trace/) · [Gex-Multi](https://github.com/itsfabtrading/Gex-Multi) · [Cheddar Flow](https://www.cheddarflow.com/)

## 请求、状态与刷新

src/api 配置唯一的同源 web client。Hey API 与 TanStack Query 插件从 `openapi/web.commit` 锁定的 OpenAPI 生成客户端。U4 通过同一客户端接入 W3 通知与 W4 集成和恢复状态，U9 使用该客户端接入 W5 主动静默。U4 合成适配器仅用于显式注入的离线用例。[U4 适配层](../src/api/README.md#u4-适配层) · [W5 主动静默](../src/api/README.md#w5-主动静默)

查询结果默认在 15 秒内视为新鲜。系统状态每 30 秒刷新，作业列表每 5 秒刷新，排队或运行中的详情每 2 秒刷新。行情新鲜度由 web 根据采集器的时间和阈值报告。

工作台使用服务端标的和日期覆盖验证请求，提交与按幂等键查询使用临时 Bearer 令牌。响应未知时查询原提交，服务确认该键没有作业后才提供同键重试。未确认请求的参数与键只存于浏览器会话，令牌仅随授权请求发送。排队、运行、业务失败、作业超时和浏览器离线分别显示。数据来源、实际覆盖、模拟成本和审计随成功结果显示。操作步骤与当前研究限制见 [运行手册](../RUNBOOK.md#验证历史回测工作台)。

配置研究页面由 app 注入同源 W2b 适配层，`?research=replay` 显式选择合成适配层。浏览器会话保存待确认的不可变版本引用、时间窗和作业键。演示作业元数据仅由合成适配层保存。[适配接口和 fixture 来源](../src/features/research/README.md)

## 实时消息与陈旧提示

正式行情使用同源 WebSocket 读取 F1 行情帧与 WAL checkpoint，使用同源 SSE 接收权限和重置。标的切换、断序或授权撤回时废弃旧盘口；重新建立订阅前核对 REST 快照。精确映射见 [Web API 入口](../src/api/README.md#行情视图适配层)。

期权实时观察通过同源 W16 SSE 推送，并以最近已应用的发布游标续传。断线时保留有时间标注的观察，收到重置时撤下旧列表并用同合约 REST 快照重建。逐笔核验由 W9 提供。[期权流接口](../src/api/README.md#期权视图适配层)

系统面板通过轮询更新服务探测、行情源、更新时间和陈旧标的统计。顶部状态条复用同一查询的缓存并显示摘要。回测页在浏览器离线时保留最近读取的数据并显示离线提示，恢复后支持重新读取。

构建、托管与 tag 追溯见 [build.md](build.md)，系统约定见 [README](README.md)。
