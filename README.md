# frontend

[前端模块地图](docs/agent-map.md) · [总仓总览](https://github.com/viramoon/fertile/blob/main/docs/agent-map.md)

Drive 任务包通过 Google Drive 下发。管理员在 [研究任务](RUNBOOK.md#核对研究任务) 查看单源或多来源补数、云端核验、Colab 状态和回执摘要。从 [研究与战绩](RUNBOOK.md#研究与战绩) 可回查同版历史计划、日线报告、事件配对结果和获准的因子审核记录。研究结果不授予交易权限。

fertile 的前端界面与 submodule。采用 React + TypeScript + Vite SPA，按功能组织。API 由 web 同源提供，构建静态文件也由 web 托管。

受管站点默认展示[游客看板](docs/architecture.md#受管生产机的公开入口)，可查看已公开的匿名账户净值、每日收益率、近七日盈亏、平仓收益、KOL 内容、未来事件和博客。点击「管理」，用生产机 Token 换取会话后进入工作台。游客直接打开工作台、行情或回放链接也只会看到公开内容。

持有者进入 `/dashboard` 通过同源 web 的 W2a 接口提供自选、价量历史、报价与场所盘口。`/trading` 另提供逐笔和永续摘要。两页均展示 W8 券商线路预算和 Web 订阅槽位，目录为空或读取失败时仍可查看额度。有选中标的时可在报价区管理深度焦点。行情读取需要管理员会话。附加 `?market=replay` 可显式进入带 Fixture 标记的合成回放。系统状态和示例回测也可在 `/system` 查看。`/backtests` 可从已导入的日线数据中选择标的，填写日期、均线周期和股数，提交后查看作业状态、覆盖区间和成交审计。告警和通知设置通过 web 管理邮件和投递。接口设置支持草稿、候选测试、启用和回滚；系统页展示 Drive 已验证恢复点和采集缺口。其余入口和后续接入计划见 [页面地图](docs/architecture.md#页面与功能)，操作与异常恢复见 [运行手册](RUNBOOK.md)，开发流程见 [AGENTS.md](AGENTS.md)。

管理员打开「数据链路与运维 → 接口设置」(`/settings/integrations`) 查看生产机采集、缺口、归档和磁盘状态。已启用同站管理时，在 HTTPS 站点点击「管理生产机」进入 `/manage/production/`。在此管理实际订阅，保存自选或深度焦点不会改变生产采集范围。若缺少同站管理通道，先核对部署。旧服务的「打开本机配置」仅供回环维护。离线研究机无需安装前端。

管理员可在 `/alerts` 和 `/settings/notifications` 通过 W5 对单条告警或通知规则设置静默截止时间和原因，也可提前解除。页面展示服务端确认的有效截止时间。[离线验证设置、通知与系统页](RUNBOOK.md#离线验证设置通知与系统页)

[市场雷达](src/features/radar/README.md) 位于 `/market/radar`。从仪表盘打开，或按 Ctrl/Cmd + K 输入 `radar SPY`。盘前看连续日线选出的候选，盘中查看 IBKR 市场扫描、实时覆盖、3 分钟涨跌和 ThetaData 期权大单，盘后核对补录与漏报。选「0DTE」按最后交易日筛选，点期权根对比两日公布的 OI。用 `/market/radar?market=replay` 查看离线示例。正式采集默认关闭。

[期权热力图](src/features/options/README.md#期权热力图) 位于 `/options/heatmap`。从仪表盘、雷达、持仓量页或 Ctrl/Cmd + K 输入 `heatmap SPXW` 进入。按实际期权根和纽约交易日查看行权价与到期矩阵、0DTE、异常大单及实收与历史逐笔对账。[离线验收](RUNBOOK.md#核对期权热力图)。

[期权持仓量](src/features/options/README.md#持仓量与-0dte) 位于 `/options/interest`。从仪表盘打开，或按 Ctrl/Cmd + K 输入 `oi SPY`。默认看今日到期，可指定到期日，按美东时刻比较前后两日的 Call、Put 和同合约变化。用 `/options/interest?market=replay` 体验合成回放。正式数据只在获授权的采集进程内滚动保留七个美东日期，重启清空。

`/options/flow` 通过 W16 订阅所选合约的实时观察，断线后按游标续传，流重置后从快照恢复。通过 W9 按 UTC 区间读取观察和逐笔核验。`/options/exposure` 通过 W8 读取 GEX、OI、期权链与标的的 Nasdaq 场所深度。管理员使用同源会话。服务明确返回 `finance_contract_pending` 时，页面提示「待接入」。`?market=replay` 可浏览带 Fixture 标记的合成数据。[期权页验收](RUNBOOK.md#验证期权页)

管理员打开 [Paper 分钟策略库](src/features/research/README.md#paper-分钟策略库)（`/strategies?library=paper`），可以导入 YAML 或 JSON，核对限额、摘要和本机版本的云盘回执。v2 模板还能核对开发与回测标的，明确选择目标和只读参考后下载绑定请求。登记后仍需独立的发布、审批和执行流程。

`/strategies`、`/factors` 和 `/backtests?view=strategy` 通过 W2b 读取管理员研究数据。上传 YAML 可校验并登记不可变版本，也可直接选择登记版本，再提交配置回测。作业可按原键找回，`?run=<id>` 显示运行清单与模拟成交。`/backtests?job=<id>` 保留历史均线深链。受管站点在登录管理会话后读取历史列表和详情。只有非受管开发环境允许匿名读取旧版作业。翻页沿用 Web 返回的整数游标。`?research=replay` 可使用完整的合成工作流。旧 `/strategies/example` 与 `/backtests?run=fixture-<序号>` 链接继续访问本地合成记录。旧目录的版本深链优先使用可访问的 W2b 登记版本，也可在缺少登记时打开对应合成示例。[研究工作台操作](RUNBOOK.md#验证策略因子与配置回测)

成功作业的复盘工作台通过同源 Web 读取逐会话净值、回撤和可用的基准，以及分页成交和订单审计。配置策略的配对表可定位开平仓期间及附近的研究日线，按同一账户和价格口径比较多个 Run。旧作业仍可查看原有摘要。[回测复盘](RUNBOOK.md#验证回测复盘)

行情面板标注「价量历史」或「订单簿细节」。已提供采集起点的盘口和逐笔显示授权 WAL 中 `first_available_ts` 确认的 UTC 采集日期及返回的样本覆盖，可按 UTC 日期查看。所选区间含采集前日期时显示「采集开始前无细节数据」，跨起点的区间同时显示返回样本。[数据类别与覆盖](src/features/market/README.md#数据类别与覆盖)

客户端按 [web 提交记录](openapi/web.commit) 锁定契约。告警列表随页返回当前事故状态和静默期限。第 3 批契约包含 W14 契约同步、W15 订阅需求转发和 W16 期权流契约。第 3 批支持 U7 研究与期权读取、U8 券商线路预算、U9 主动静默与 U11 实时观察。静态产物由配套 web 托管。[第 3 批契约差异](src/api/README.md#第-3-批契约差异)

## 本地启动

在仓库根目录加载 fertile 的工具链，执行下列命令。启动 web 后，浏览器打开 Vite 输出的本地地址即可查看仪表盘。

```sh
source /home/box/fertile/env.sh
pnpm install --frozen-lockfile
pnpm dev
```

开发服务器默认将 `/api` 与 `/healthz` 代理到 `http://127.0.0.1:8090`。盒子上的 web 同样监听 `127.0.0.1:8090`，现有站点使用 `8080`，公网入口 `https://fertile.viramoon.com` 由 Ruler 管理。构建和部署验证见 [运行手册](RUNBOOK.md)。

## 系统中的位置

| 仓库 | 在 fertile 系统中的职责 |
| --- | --- |
| [fertile](https://github.com/viramoon/fertile) | 金融看板 + 自动交易系统的总仓库；初始化、集成、监控、运维和发布 |
| [finance](https://github.com/viramoon/finance) | 主项目；基于 NautilusTrader 的策略、数据采集、交易、回测和 HTTP API |
| [web](https://github.com/viramoon/web) | axum 后端网关；调用 finance HTTP API，管理 PostgreSQL 业务与博客数据，托管前端静态文件 |
| [frontend](https://github.com/viramoon/frontend) | React + TypeScript + Vite 单页应用；只调用 web |
| [agent](https://github.com/viramoon/agent) | 独立的开发流程知识库；通用 skill、prompt、工作流、评估和复盘 |


系统关系、版本、契约、配置、健康和环境规则见 [docs/README.md](docs/README.md)。服务部署唯一来源是 fertile deploy/，agent 只分发知识；只有 fertile 对外发版，Maas · Ruler 只按 fertile tag 部署 / 回滚。
## 目录说明

```text
frontend/
├── README.md / AGENTS.md / RUNBOOK.md
├── .agents/skills/          本仓库专属 skill 约定
├── src/                    应用、页面与测试
│   ├── app/routes/         页面、provider 与 router
│   ├── features/           market / options / research / trading / backtest / dashboard / blog
│   ├── api/generated/      Hey API + TanStack Query，禁止手改
│   ├── lib/                通用设施说明
│   └── components/ hooks/ stores/ config/ types/ utils/ testing/
├── docs/                   架构、实时协议占位、构建与 ADR
└── .github/                模板、文档检查与前端 CI
```

目录中的 README 说明职责和边界。src/api 是页面请求入口，客户端由锁定的 web 契约生成。

## 文档索引

- [AGENTS.md](AGENTS.md)：开发流程与硬规则
- [docs/README.md](docs/README.md)：知识放置、系统约定与文档索引
- [功能、数据与实时边界](docs/architecture.md)
- [构建与 web 托管](docs/build.md)
- [技术栈决策](docs/adr/ADR-0001-tech-stack.md)
- [目录索引](src/README.md)
- [功能边界](src/features/README.md)
- [生成客户端](src/api/generated/README.md)
- [请求入口](src/api/README.md)
- [发布与回滚手册](RUNBOOK.md)

## 协作与检查

Fertile 只在主仓发布。Web 合入后，以其已公开的完整提交运行 [客户端生成器](scripts/gen-web-client.sh)，核对 `openapi/web.commit` 和快照。即使接口内容相同，也要通过生成器对齐来源。前端合入后，主仓才更新 gitlink，并在发布候选的真实 Web 服务上运行浏览器和深链接检查。

检出、Node.js 环境和缓存操作都固定完整提交并使用 Node.js 24 运行时。升级操作时验证冷安装、锁文件与缓存、生成结果、组件测试和 Vite 生产构建。应用侧 Node.js 与 pnpm 继续由主仓工具链锁定。

一个任务对应一个 issue，使用 issue-<号>-<简述> 分支和 PR，CI 通过后合并，禁止直接推送 main。PR 需含 Closes #<号>、测试结果和逐条验收自检；开发问题在原分支解决，文档随行为在同一 PR 更新。文档 CI 检查必需文件、非空内容、YAML、相对链接及 PR 描述，[前端 CI](docs/build.md#按改动范围验证)每次检查数据入仓，再按改动范围执行静态检查、客户端核验与组件测试。总仓准备 bumpversion 时手动派发生产构建和浏览器回归。

克隆后按[运行手册](RUNBOOK.md#安装提交与推送钩子)启用本地 Git 钩子。行情渲染测试使用可追溯的合成数据，截图只保留在测试进程内存中。[行情样本与截图防护](docs/data-guard.md)
