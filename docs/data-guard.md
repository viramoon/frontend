# 行情样本与截图防护

v1 的付费数据、真实行情及衍生样本、截图、录屏、数据库和日志导出留在获准的私有环境。GitHub 仓库、PR、issue、LFS 和 CI artifact 均在该数据边界之外。前端测试使用合成输入或以合成数据生成的本地回放。账户看板只消费管理员只读接口，前端测试无需账户或券商连接。现有回测提交是历史仿真入口。

## 合成来源

| 种子 | 生成方式 | 使用位置 |
| --- | --- | --- |
| 绑定账户策略 | [固定合成子账户](../src/features/portfolio/subaccountSyntheticData.ts)配合虚构标的、重复字符摘要、手写十进制值和纳秒时间。内存请求模拟主机许可、审核变化、旧仓、委托和回执，无真实账户或交易连接 | [双通道组件测试](../src/testing/account-strategies.test.tsx)、[子账户工作台](../src/testing/subaccounts-execution.test.tsx)、[研究与账户跳转](../src/testing/strategy-lab.test.tsx) |
| 策略实验室 | 手工编写虚构文档、因子、版本、十进制参数与回测分组。固定 UTC 时点及重复字符摘要模拟主机绑定、版本变化和回执。另从 2018 年元旦起按日递增 1,488 点，用轮次和试验序号构造收益，先取完整曲线和归档摘要，再移除假设基准并校验可见记录。独立回测从 2019 年元旦逐日递增 1,500 个观测，固定合成基准与末日收益，并用相差一个最小十进制单位的反例核验末值。不读取私人资料、行情、账户或外部连接 | [研究及执行测试](../src/testing/strategy-lab.test.tsx) |
| `market-terminal-v1` | 固定的虚构基价、价格步长、48 个收盘偏移及成交量公式。U2a 的扩展标的按数值种子用 32 位线性同余序列扰动偏移。以固定 UTC 时钟生成 1 小时 K 线及报价，以 BigInt 聚合 4 小时 K 线。价格和数量分别以十进制字符串保存精度。 | 终端、自选列表、精确读数、组件与浏览器渲染测试 |
| MINI 分钟回执 | [分钟回放生成器](../src/features/minute-coverage/fixture.ts)复用固定演示日和分钟序号，在预设位置生成缺口和重试，标记虚构的 MINI 展示许可，按当日 19:00 UTC 构造可重试时间。无供应商连接。 | [分钟覆盖](../src/testing/minute-coverage.test.tsx)及离线浏览器回放 |
| 合约时点与金额 | [合成系列](../src/testing/syntheticSeries.ts)在固定 UTC 分钟构造两个虚构到期日、价格、成交数、授权和缺失乘数。另从 2026 年 1 月 2 日起逐日构造 128 个期限，每期从 100.001 至 100.032 以整毫递增各一对 Call 与 Put。IV 由期限序号和 32 位定点常量构造，合约页只有首行。[分钟覆盖](../src/testing/minute-coverage.test.tsx) 使用合成回放交易日的固定 UTC 缺口端点，精确到纳秒。账户、挂牌与金额边界均手写定点向量，不读取源数据。 | [叠加](../src/testing/series-overlay.test.tsx)、[完整曲面](../src/testing/option-surface.test.tsx)、[持仓](../src/testing/holding-units.test.tsx)、[权利金](../src/testing/series-amounts.test.ts)、[身份](../src/testing/series-identity.test.ts)和[断网浏览器](../scripts/visual-market.test.mjs) |
| `options-terminal-v1` | SPY 和 AAPL 分别使用 1801 和 1802 的 32 位线性同余序列，由 BigInt 生成虚构报价、流量、IV、gamma、权利金和 GEX。时钟、OI、缺口与条件码由代码设定，flip 由合成情景网格点推导。QQQ 使用固定空态。 | 期权流水、敞口、组件和离线浏览器测试。[期权生成器](../src/features/options/optionsFixture.ts) · [持仓量回放](../src/features/options/interest/fixture.ts) 复用合成合约，按固定日期与离散偏移构造两日变化，不读取真实行情 |
| `radar-session-2026-11-19` | [固定时钟样本](../src/features/radar/fixture.ts) 以循环位置和整数公式生成虚构的候选、名额、异动、逐笔依据、复盘及 3 个公布日的持仓量。按美东 11 月 19 日校验默认日，合成日历仅演示工作日。 | 市场雷达、组件回归和断网 Chromium 验收。无真实账户、持仓或历史行情。 |
| W2a 测试 WAL | 固定 UTC 时间和虚构的 SYNTH.XNAS 定点价格与数量，按位置生成事件和超过安全整数的序号，含分离的交易所、接收及首次可用时钟，无交易所时间的逐笔，以及跨页盘口与逐笔的固定位置用例。完全替换 HTTP、WebSocket 和 SSE。 | 正式路由接入用例。[测试生成器](../src/testing/market-web.test.tsx) |
| 逐笔排序 | 从 UTC 2000 年 1 月 1 日零时起生成 12,000 笔合成成交。每毫秒 1 笔或同一时刻 8 笔，价格固定为 10.0100，数量固定为 1。另用手写序号、更正和相差 1 纳秒的合成时间验证顺序。 | [逐笔基准](../src/testing/market-trades.bench.ts) · [顺序回归](../src/testing/market-benchmarks.test.ts) |
| K 线时间轴事件 | 价格和成交量固定为 `1`。回归用例使用 2000 年 1 月 3 日的手写边界与从当天零时起的 4,096 根分钟线，取最早 32 个开盘时刻。基准从 2000 年 1 月 1 日 UTC 零时起生成 12,000 根分钟线，均匀抽取 64 个开盘时刻作为事件。所有输入在内存生成。 | [区间和读取次数回归](../src/testing/market-chart-events.test.tsx) · [组件渲染基准](../src/testing/market-chart-events.bench.tsx) |
| K 线周期聚合 | 以手写的十进制价量和固定 UTC 分钟构造起止时间、时区偏移、乱序与缺口。基准从 2000 年 1 月 3 日 UTC 零时起生成 12,000 根分钟线，开收盘价均为 10，高低各偏移 10⁻¹⁸，成交量交替为 2 和 0.000001。 | [周期回归](../src/testing/market-periods.test.ts) · [聚合基准](../src/testing/market-periods.bench.ts) |
| 盘口与重连 | 种子 9173，每步乘 48271 后对 2147483647 取余。生成 80 批买卖盘更新，每批 1、2、3 或 120 档，价格由 -32 至 32 的整数拼接 `.0100` 或 `.01`，数量为 0 至 4。另用固定的虚构帧、错误码和模拟时钟触发断线与前台重连。 | [精确增量对照测试](../src/testing/order-book.test.ts) · [重连测试](../src/testing/stream-retry.test.ts) |
| `colab-task.v1` 合成任务 | [固定任务](../src/testing/studyFixture.ts) 使用虚构代号、重复字符构造的清单摘要、手写的日期和整数计数。按字母顺序编码 12 个字段并复算 SHA-256。进度时间使用测试时钟，改变阶段、权限、计数及摘要覆盖异常分支。 | [只读列表与契约反例](../src/testing/study-plans.test.tsx)及[隔离浏览器](../scripts/visual-studies.test.mjs)，不涉及云盘、券商或 Colab 连接 |
| 矩阵 v4 混合列表 | [合成声明](../src/testing/studyFixture.ts) 手工构造虚构对象引用、整数预算、时间窗和十进制字符串，规范排序后复算摘要。 | [列表回归](../src/testing/study-plans.test.tsx)检查整数版对象仅计数、私有报告不进入缓存，旧版与云端记录仍可核对。[矩阵回归](../src/testing/w5a-watermarks-v4-lineage.test.tsx) 使用[虚构字符串版引用与固定参数](../src/testing/studyFixture.ts)核验分片回执、显存降级和只读跳转 |
| 合成阅读区与事件 | [固定输入](../src/testing/studyFixture.ts) 用 18 个行号和 8 个列名构造虚构表格，插入空行、缺日期、长文本、精确小数和重复原列名。事件计数为手工构造，跨语言摘要来自 Finance 的公开合成例。费用临界值取 [Web 的合成盘中样本](https://github.com/viramoon/web/blob/main/docs/studies.md#复核费用临界值)，按精确价差扣费后取 34 位有效数字，另测等值零的指数写法。混合方向例固定入场 10000，出场依次为 10200、10800、10200。相消例取 [Finance 合成用例](https://github.com/viramoon/finance/blob/main/tests/test_event_returns.py) 的三对价差和极小均值构造。后者取前 29 个两两互质的整数入场价刻度，按这 29 个刻度重算价差，成本为零，正向序列把最前两笔移到末尾，反向序列保留原顺序。两者的三笔滚动评分均为 `1/27`，平均收益绝对值约为 `5E-973`。 | [组件测试](../src/testing/study-evidence.test.tsx)与[隔离浏览器](../scripts/visual-studies.test.mjs)，无真实来源 |
| U3 合成研究 | finance `b21f241` 的三份配置样例与仓库内的固定演示结果，生成方式见 [研究工作台](../src/features/research/README.md)。 | 策略配置校验、因子报告和作业恢复 |
| 看盘闭环研究回放 | 固定 UTC 日期、显式种入已有虚构行情场景的标的，以及手写的合成排序、分值、仓位与缺失状态。数值覆盖相邻精确小数和陈旧快照，无生产发布输入。 | 仅显式研究回放及其离线单测、渲染测试。[因子排行](../src/features/research/fixtures/factorScreener.ts) · [候选池](../src/features/research/fixtures/candidates.ts) |
| `u4-operations-v1` | 手工定义权限、投递、恢复和采集状态，以 UTC 2000-01-03 12:00 为基准加减固定时长。 | 离线用例，使用显式注入的合成适配器。无提供商样本、邮箱地址或密钥。 |
| `account-dashboard-synthetic-v1` | 固定 2026 年 11 月 UTC 日历，整数偏移生成两个虚构标的的 29 次平仓、一次剩余开仓与一次转入。四个虚构账户覆盖模拟、现货、永续和过期。没有生产来源。 | `?portfolio=replay&view=accounts`、离线单测及宽窄屏渲染。[多账户样例](../src/features/portfolio/portfolioFixture.ts) |
| `account-portfolio-synthetic-v1` | 固定的四个虚构标的、四个交易日和精确十进制常量。金额由合成数量和价格设定，回放无券商账户或生产记录。 | `?portfolio=replay` 与离线浏览器组合用例。[组合样例](../src/features/portfolio/portfolioFixture.ts) |

种子的全部原始参数都在代码内可审查。回放适配器生成合成指标、盘口事件和逐笔，和 OHLCV 生成器分别登记。新增测试样本时，提交生成器及来源说明，列明种子、算法和数据范围，并在检查器登记生成器路径。变更来源由代码审查核对。视觉用例从终端的 `data-fixture-seed` 和可见的 Fixture 标记验证来源。[合成生成器](../src/features/market/marketFixture.ts) · [回放适配器](../src/features/market/fixtureAdapter.ts) · [U4 合成实现](../src/api/operationsFixture.ts) · [登记与校验](../scripts/check-data-guard.mjs)

U3 的首个提交早于 UG 合并。历史范围检查使用首个提交的 SHA 与六个已核对的 blob ID 识别其来源。暂存区及后续快照要求源文件标记，所有快照继续检查正文和数据特征。

## 浏览器测试

回放渲染用例用 `?market=replay` 显式进入回放，读取本地 `dist` 的页面、脚本和样式，系统状态及示例回测接口分别返回固定的 503 和 404。Playwright 在浏览器上下文内完成全部路由响应，拒绝其他 HTTP 方法、地址和 WebSocket，阻止 service worker 和下载。测试用的 origin 走内存拦截，浏览器禁用代理和主机名解析。

宽屏用例验证 K 线 Canvas、周期切换和合成报价，窄屏用例验证抽屉中的合成报价、键盘焦点和采集前的盘口提示。两种视口的 PNG 只在内存验证签名和尺寸。CI 禁止保存或上传截图、录屏、trace 和测试报告。私有环境留存获准的资料时，使用工作树外的私有目录。[渲染用例](../scripts/visual-market.test.mjs)

期权浏览器用例沿用同一内存路由拦截，核对种子和首屏摘要、情景切换、移动端的证据键盘操作及表格溢出。期权回放只读取构建静态资源。

W8 的窄屏接线用例使用同一拦截器，返回合成的管理员能力、敞口待接入状态和场所档位，验证待接入和键盘焦点。不会启动本机 HTTP 服务。

研究图表用例在同一离线路由拦截器下查看 `?research=replay` 因子窗口，并用固定十进制值模拟配置作业返回的逐会话权益。宽屏与 320px 用例检查 SVG、完整读数、空报告与键盘展开。屏幕图像仅在测试内存中验证。Vite 直接从锁定的 npm 包输出 ECharts 及传递依赖的分发声明到 `dist/third-party/`，浏览器套件对比上游字节。[构建说明](build.md#将-dist-交给-web)

## Git 对象检查

JSON 按结构检查嵌套记录和表头数组，逐条区分字段集合。这样可以接受 web 导出的单行 OpenAPI，仍会拒绝嵌入样本的契约；`openapi/web.openapi.json` 同时要求顶层为合法 JSON 对象。分隔符文本继续检查首行字段。


| 入口 | 检查范围 | 生效的白名单 |
| --- | --- | --- |
| `pre-commit` | Git 索引中的路径和暂存 blob。 | 当前 `HEAD`。 |
| `pre-push` | 每个非删除 ref 的待推送提交和 tip。缺少可用的历史边界时扫描全部可达提交。 | 推送远端在本机记录的 `main`。推送目标为 `main` 本身时，使用远端报告的更新前 SHA。 |
| 前端 CI | 检查基准之外的提交和检出的 tip，包括后来删除的内容。PR 的 tip 为 CI 合并结果。 | PR 的目标基准 SHA。push 事件使用更新前 SHA。 |
| 手动全量 | 先检查整个索引，再扫描从可信分叉点到检出的提交及 tip，包括后来删除的内容。 | 索引按当前 HEAD 检查，范围以 HEAD 的第一父提交与 origin/main 的共同祖先为基准，避免把分支自身当作已批准来源。共同祖先不可用则失败。 |

找不到可信基准时，白名单为空。一次范围检查始终使用同一基准，推送过的功能分支提交也不会为同一 PR 授权。待检查的白名单发生变更会输出 `allowlist-change`，有效的清单变更可以独立提交和审查。新增或修改的条目只在进入对应可信基准后授权文件。文件内容仍按实际 Git blob 匹配 SHA-256。

检查器以稳定规则名和转义后的路径报告违规，不回显 blob 内容。普通文件每个 blob 上限为 256 KiB；导出的契约 `openapi/web.openapi.json` 与生成客户端 `src/api/generated/` 每个 blob 上限与总仓策略一致（1 MiB），仍须通过全部文本、媒体、JSON 结构与行情特征检查。普通放行要求文件是已知源码、配置或文档类型，正文为 UTF-8 纯文本，同时通过文件特征检查。识别项包含带 XML 序言的 SVG、XPM、XBM 和 Netpbm 光栅，改名后仍会检查正文。二进制、媒体和无法归类的文件默认拒绝。数据、截图、录屏和报告目录受路径规则保护。LFS 指针和常见行情导出也会被拦截。具名 fixture、sample 和 replay 源须有登记及可审查的合成来源。

检查器用锁定的 YAML 解析器读取工作流和仓库任意目录中的 `action.yml` 或 `action.yaml`，检查有效的 `uses` 字段。遇到 `./` 引用时，从同一个 Git 快照查找本地 composite action 或声明了 `workflow_call` 的工作流，最多跟随 8 层引用。缺失、歧义、越出仓库、YAML 无法解析、循环和超深引用均会失败。GitHub artifact 与 release asset 的上传动作在这些定义中会被拦截。

本地钩子依赖每个克隆启用，CI 负责阻止违规变更合并。GitHub 网页附件和手工粘贴由提交者遵守同一数据边界。FG、WG、TG 可对齐检查维度、违规规则名称、合成来源登记及日志约定。[钩子安装](../RUNBOOK.md#安装提交与推送钩子)

## 文件白名单

确需提交获准分发的静态资产时，先合入仅包含白名单更新的 PR，再通过后续 PR 提交文件。

1. 核对来源和分发许可。白名单适用于图标、第三方许可证等获准文件。真实行情、衍生样本和截图仍受 v1 数据边界约束。
2. 在工作树外用 `sha256sum` 计算文件摘要。在清单写入仓库相对路径 `path`、64 位小写十六进制 `sha256` 和说明来源及用途的 `source`。第一个 PR 只提交这项清单更新，由维护者核对来源及摘要。
3. 清单 PR 合入后，从包含批准记录的目标分支开始后续 PR，再加入文件并运行 `node scripts/check-data-guard.mjs --staged`。改名或改内容须重新审批。工作流、本地 action 和行情 fixture 继续走各自的规则。

[白名单清单](../scripts/data-guard-allowlist.json)

## 本地复测

```sh
node scripts/check-data-guard.mjs --staged
node scripts/check-data-guard.mjs --range origin/main HEAD
node --test --test-isolation=none scripts/check-data-guard.test.mjs
pnpm test
pnpm build
pnpm test:visual
```

浏览器用例使用已安装的 Google Chrome。所有 PR 都执行 Git 对象扫描。文档检查在 PR 创建和更新（包括仅修改标题或正文）时另行检查 PR 文本中的嵌入媒体、录屏和行情表头，报错不回显原文。日常静态检查、客户端和单测按[改动范围](build.md#按改动范围验证)执行。版本准备时手动运行生产构建与浏览器回归。frontend 静态文件由 web 托管，服务清单由 fertile 维护。[构建说明](build.md)
