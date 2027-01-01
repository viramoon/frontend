# 共享 UI

此目录存放可跨功能复用的 UI。各功能维护自己的行情、业务数据和页面布局。

- `MarketChart` 绘制 K 线和成交量。移动十字光标或用键盘操作历史选择控件，可查看选中时间的开、高、低、收和成交量原始十进制字符串；叠加成交标记（`markers`）时预留常驻标记读数槽以消除扫掠布局抖动（`CLS = 0`，普通无标记 K 线不增加额外行高）。用日期滑块、时间轴事件或成交定位选中 K 线后，图表重排会按该日期校准十字光标，必要时平移可见范围。移动指针、滚轮缩放、拖动或触控跟踪可接管选择。追加数据时，历史选择保留原日期，末柱选择跟随最新柱或复盘指定日期。更换数据区间后重新定位。Canvas 不可用时，仍可键盘查看精确读数。[图表组件](MarketChart.tsx)
- `TerminalStates` 提供加载（配月华呼吸微光环）、陈旧、无权、空态及来源、新鲜度、回放、延迟、fixture 标记。状态采用可辨识的文字，空态可使用原创简笔元素。`SourceDetails` 仅在调用方确认实时、数据新鲜且无回放或延迟标记时为状态圆点添加呼吸效果。系统减少动态效果设置会关闭过渡和动画。[状态组件](TerminalStates.tsx)
- `BacktestSeriesCharts` 使用共享 `AnalysisChart` 显示联动净值与回撤（在 `@container (min-width: 1480px)` 宽容器下自动左右双列并排展开）、可选基准和逐会话精确读数。`AnalysisChart` 支持折线或柱状（`chartType`）、零轴参考虚线（`zeroLine`）及多序列叠加，悬停读数始终展示原始十进制字符串。[回测序列](BacktestSeriesCharts.tsx) · [分析图](AnalysisChart.tsx)
- `BacktestTradeReview` 提供带成交箭头的复盘日线、配对交易（保留原始十进制读数并附盈亏正负极性着色与纯 `BigInt` 比例 MAE/MFE 偏离微条、深色凹陷吸顶表头）、成交账本、受阻订单和决策快照。`BacktestReviewNotice` 展示回测复盘的离线、无权限、旧作业和读取失败状态。[成交复盘](BacktestTradeReview.tsx) · [读取状态](BacktestReviewNotice.tsx)

应用主题色统一在 [tokens.css](../app/tokens.css) 定义，由 [styles.css](../app/styles.css) 加载。图表指标可用 `--chart-line-*` 键传入配色，图表从容器样式读取 Canvas 所需色值，精确读数也使用同一变量。指标仍接受字面 CSS 颜色。

## K 线时间轴事件

[时间轴](MarketChartEvents.tsx)按事件发生时刻排序。点击事件会选中覆盖该时刻的 K 线，包含开盘时刻，排除结束时刻。相邻两根线交界处选中后一根。缺口和图表时段之后的事件只显示文字，保留「待核对」标记。早于首根开盘或时间无效的事件不显示。旧数据缺少结束时刻时，沿用下一根开盘作为边界，末根只匹配开盘时刻。

[定位逻辑](../domain/market/chartTime.ts)将带时区的时间统一到 UTC，保留纳秒精度。纯日期 `YYYY-MM-DD` 按当天 UTC 零时定位。在按开盘时间递增的 K 线上二分查找，同次匹配复用已解析的开盘时刻。终端在完整标的 ID 和日历来源不变时复用筛选结果。K 线或事件列表更新后重新定位，仅移动十字光标时复用匹配结果。

[离线回归](../testing/market-chart-events.test.tsx)检查选择位置、缺口、边界和开盘时间读取次数。运行 `NODE_ENV=production pnpm exec vitest bench --run src/testing/market-chart-events.bench.tsx` 可测量 [12,000 根 K 线与 64 个事件的组件首次渲染](../testing/market-chart-events.bench.tsx)。对比版本时，两边使用同一基准文件。基准通过 React 输出静态 HTML，计时包含定位、排序和渲染，排除输入生成与浏览器绘制。

## 行情数据类别

- 价格、成交量、综合 L1 或其他非逐笔的行情摘要可用 `<DataClassLabel kind="price-volume" />`。由面板提供历史来源、覆盖和最新读数时间。
- U2b 期权流水等依赖已采集逐笔的面板可在标题下使用 `DetailPanelData`，传入 `availableFrom`、`range`，并将经区间筛选的内容作为子节点。适配层按所选标的、场所、产品和数据类别提供必需的 `availableFrom`（UTC `YYYY-MM-DD`）。缺少日期时，调用方隐藏细节面板或显示明确的未采集或已关闭状态。`range` 使用 `{ start, end }`，两端是 UTC 日期，可传空字符串。单端留空表示无界，两端留空清除筛选。该组件处理早于起点、跨起点及无效区间提示，`includesDetailTime` 可按区间和起点筛选已标准化的 UTC 时间。
- U2b 敞口若展示 OI、IV、GEX 等汇总快照，可使用价量历史类别作为行情摘要标识，并保留各指标自己的基准日和输入覆盖。依赖自采细节的独立区块使用细节类别。逐笔观察与历史核验应分别使用各自的起点、证据覆盖与不可补区间，面板负责展示适配层给出的这些信息。

[共享标注与状态](PanelDataClass.tsx) · [行情适配层](../api/README.md#行情视图适配层)
## 标的、实体胶囊与因果脉络条

- `SymbolBadge` 同时兼容完整 `InstrumentId`（如 `AAPL.XNAS`）与裸代号/期权根（如 `SPY`、`NVDA`），支持 `ArrowUp`/`ArrowDown`/`Home`/`End`/`Escape` 键盘导航，并在渐进浮层中提供默认自选与 10 项跨模块直达动作（`K 线主面板`、`交易盯盘`、`市场雷达`、`分钟空洞图`、`期权流水`、`GEX 敞口`、`期权热力图`、`0DTE 持仓对比`、`配置策略回测 (?view=strategy)`、`写入复盘日志`）。[标的组件](SymbolBadge.tsx)
- `EntityPopover` 提供无 `src/api` 与 `src/features` 依赖的通用 `EntityCapsule`、`ObjectRefCapsule`（版本化投研对象胶囊）、`StrategyRefCapsule`（策略/Paper 版本核验与子账户准备绑定胶囊）及 `BacktestRunActions`（回测运行一键 K 线叠加与带参复盘预填），触发器支持 `ArrowDown/ArrowUp` 展开并聚焦首/末动作，浮层顶部带对象身份铭牌并在窄屏/粗指针下满足 `44px` 触控热区。[实体胶囊](EntityPopover.tsx)
- `CausalLineageBar` 与 `ResearchLineageView` 以紧凑三段式脉络条（`上游输入 / 来源` → `当前聚焦对象` → `下游消费 / 去向`）串联投研证据链、资金风控与五桶归因链、数据采集供给链，默认不挤压首屏工作台；展开后渲染交互式「有向证据流拓扑图」（按跳数分组上游、锚定根与下游节点，节点在 `canDisplayLineageMetrics` 许可门禁通过时内联展示得分/折减/缺口微指标胶囊，悬停高亮相连有向边、为带权导轨路径叠加始源金流光并标注受限许可传染）、支持按类型/标的/主题/可见分区（`dev`/`holdout`）/质量/审核状态执行服务端目录筛选，以及受限行情授权下的点时 K 线与期权叠加。[因果脉络条](CausalLineageBar.tsx) · [投研全血缘](ResearchLineageView.tsx)
- `DecisionSignalsDrawer` 为 `/trading` 与 `/strategies` 提供只读审批决策信号抽屉，保留完整 `target_shares` 原始十进制字符串的同时置顶多头/空头/平仓归零极性统计胶囊并绘制纯 `BigInt` 比例幅度微条。[决策信号抽屉](DecisionSignalsDrawer.tsx)

## 长序列与精确读数

[ReadingTable](ReadingTable.tsx) 直接用列定义读取原始行，每页最多挂载 64 行，采用深色凹陷等宽审计台账样式（吸顶表头、固定行头表面与 `overscroll-behavior: contain` 紧凑默认视窗，超过 8 行时提供纯内存态「展开台账 / 收起台账」高度切换，不写入任何浏览器存储）。首页、前后页和末页采用月夜胶囊按钮并配页码进度微条，分页组支持 `ArrowLeft/ArrowRight/Home/End` 键盘翻页，键盘可聚焦表格横向滚动。组合净权益明细使用此组件，翻页只更新内存中的当前页，不裁剪图表数据。

[AnalysisChart](AnalysisChart.tsx) 保持矢量 `SVGRenderer`，随根 `rem` 字号比例动态缩放刻度文字、图例、留白与描边线宽（适配原生 4K `@1x` `18px` 根字号），支持样本外 `MarkArea` 柔和阶段走廊、纯 `BigInt` 纵轴刻度（`formatAxisDecimal`，自动剥离 IEEE-754 步进噪声且不在坐标轴输出不等式）、双行「清爽格式化值 + 原始精确值」悬停提示、分组净值 `Q1` 至 `Q_max` 动态首尾与中间分位色阶对比以及同组 `linkGroup` 十字光标联动；`MarketChart` 在 `data-dpr-tier` 变化时即时触发画布物理缓冲重绘。

[SeriesReadings、LossReadings 与 HistogramReadings](ResearchReadings.tsx) 接受已经过校验的序列、损失和分箱。分界由调用方传入与横轴同精度的 `validationStart`。各线以原始标签对齐，缺失用断点和「不可用」表达。末箱含上界。`HistogramReadings` 在 `source="factor"` 且多箱时于表格上方渲染带峰值高亮、零轴跨界虚线标记与点击分箱锁定的紧凑分布柱条（`aria-hidden="true"`，内不含按钮）；`LossReadings` 标注最低 `validation_loss` 早停锚点轮次。试验分箱与损失以 `source="trial"` 选择试验精度。原值、数量和截断提示与图形坐标分开，便于检查全部记录。见[合成长序列检查](../testing/research-readings.test.tsx)与[阶段二视觉与格式化回归](../testing/stage2-visuals-decimal.test.tsx)。

[缺口区间](GapSpans.tsx) 自带独立样式表，在原始明细表上方展示按 UTC 跨度着色的四类原因（休市、稀疏、待补、未订）时长构成标题、分段色带、超出 120 段时的溢出提示与常驻零抖动（`CLS = 0`）悬停/点选检视槽。[点时期权波动率](OptionSurface.tsx) 与 [SeriesSurface](SeriesSurface.tsx) 在当前已授权结果内切换期限结构和逐履约价读数（提供 Call 圆点 / Put 菱形散点画布、常驻零抖动读数槽、点击锁定与方向键 `←/→/Home/End/Escape` 逐点检视，严守不插值连线），切换到期日不请求新数据。隐含波动率与行权价保留源精度。缺失的看涨或看跌权利金显示为未知，零金额保留原值。[关联对象指标](LineageMetrics.tsx) 以紧凑琉璃胶囊展示验证得分、多重检验调整衰减对比、缺口数与组合权重，并与 [ResearchLineageView](ResearchLineageView.tsx) 共享 `canDisplayLineageMetrics` 与 `verifiedCombinationWeight` 分区和许可门禁（`holdout`、留出污染、缺展示许可或已撤销节点绝不泄露得分与权重，仅 `dev`、允许展示、无受限许可且未撤销的验证/合成对象才在拓扑节点与汇聚/发散导轨边上呈现权重与始源金流光），未提供的值不补零。[停单回读通知](StopOrderNotices.tsx) 自带跨路由独立样式表，以两步核对警示卡展示超时回读与原幂等键对账操作，并高亮当前待执行的核实或对账步骤按钮。
