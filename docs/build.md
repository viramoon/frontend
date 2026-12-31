# 从 web 契约构建静态页面

从仓库根目录运行。Node 24.22.3 和 pnpm 12.18.0 与 fertile/deploy/toolchain.env 一致。pnpm-lock.yaml 锁定 React、Vite、TypeScript 和 Hey API 的依赖。

```sh
source /home/box/fertile/env.sh
pnpm install --frozen-lockfile
pnpm check:client
pnpm typecheck
pnpm lint
pnpm format:check
pnpm test
pnpm build
pnpm test:visual
```

在 Linux 上运行 `pnpm test:visual` 前，用 `fc-list ':lang=zh-cn' family | grep -Fx 'Noto Sans CJK SC'` 确认 Chrome 有中文字体。Debian 和 Ubuntu 可安装 `fonts-noto-cjk`。完整 CI 在启动浏览器前检查，缺少时安装并复核。缺字会改变中文列宽，导致手机视口的分源分区明细无法验证横向键盘滚动。

更新依赖时先运行 `pnpm audit --prod` 检查浏览器依赖，再用 `pnpm audit` 检查包含构建与测试工具的完整锁文件。更新后从冻结锁文件重装，执行上面的生成比对和页面检查。开发服务器只在受信任的本地环境使用，部署时由 Web 提供静态文件。

React Router DOM 7.18.8、Vite 7.3.8 和 Vitest 4.1.12 与当前路由分包及回放用例一起验证。typescript-eslint 8.76.0 引入修复后的文件匹配依赖。Hey API 生成器保持 0.99.0。`pnpm-workspace.yaml` 仅对指定的解析器与共享库版本覆盖其固定的 js-yaml、cross-spawn 和 semver 依赖，js-yaml 沿用仓库补丁。升级生成器时应先检查上游约束，移除不再需要的覆盖后重新生成锁文件并执行 `pnpm check:client`。

Git 防护和离线浏览器用例的检查命令见[行情样本与截图防护](data-guard.md#本地复测)。

运行 `pnpm dev` 可从浏览器打开开发服务器。Vite 将 `/api` 和 `/healthz` 默认代理到 `http://127.0.0.1:8090`。测试另一个隔离实例时，可用 `WEB_PROXY_TARGET=http://127.0.0.1:18090 pnpm dev`。生产构建使用同源相对路径，浏览器调用托管页面的 web。

## 按改动范围验证

[文档检查](../.github/workflows/docs-check.yml)核对 PR 关联、标题和正文数据防护、文档与链接、YAML、Skill 的名称和描述。只编辑 PR 标题或正文时重跑文档检查，Frontend 用独立的 metadata 并发组和同名汇总确认代码任务已跳过，保留同一提交的 check 结果。变更 PR 目标分支时按新基准重新分类、扫描历史并执行选中的检查。

[Frontend](../.github/workflows/frontend.yml) 在 PR 和主线推送中用[分类脚本](../scripts/ci-plan.mjs)检查 Git 对象。PR 核对检出合并提交的两个父提交，比较基准与合并树。main 比较推送前后完整提交。改名拆为删除与新增，混合改动取所有检查的并集。下表的 L0–L3 表示改动影响，每级包含上一级的检查。PR、`main` 与 `ha-runthrough` 推送均执行日常检查，即使达到 L3 也不构建整站或启动浏览器。

| 级别 | 触发范围 | 本级检查 |
| --- | --- | --- |
| L0 | 仅普通非可执行的根说明、文档目录、模块 README、议题和 PR 模板说明、Skill Markdown | `plan` 禁用安装脚本，用冻结的生产依赖运行 Git 历史[数据防护](data-guard.md)、防护和分类回归。无需编译或浏览器 |
| L1 | 已映射的单个功能或领域目录中的普通 TypeScript 逻辑、普通 Vitest 用例 | `verify` 执行类型、lint、依赖边界、格式和全部 Vitest，覆盖共享模块调用者 |
| L2 | Web API、读流、OpenAPI、生成客户端、生成脚本、多个逻辑模块 | 独立取回 Web 主线，校验 `openapi/web.commit` 可达且上游快照逐字节相同，执行 `pnpm check:client` 重新生成核对。Web 从源码导出，总仓复验正式锁 |
| L3 | TSX 页面、CSS、图表、离线回放数据和展示模型、行情访问和提交授权、恢复、交易和风控、CI 或分类脚本、未映射路径、特殊文件模式、缺少差异和 `ha-runthrough` 推送 | 日常按 L2 全部核验，记录高影响范围供版本验收复核 |

取不到可信比较基准或树差异为空时选择 L3，数据防护必须通过。检出与事件矛盾、Git 命令异常或分类失败时阻止通过。新提交只取消同仓同工作流同 PR 的旧运行。重跑、主线与手动运行按运行号隔离。保留原有 `Frontend / check` 名称作必检汇总，`文档检查` 独立保留。汇总核对分类、数据防护、工作作业和步骤结果，仅接受计划内的跳过。失败、取消或缺失均需查明原因后重跑。分支保护无需更名，勿把有条件的 `verify` 单独设为必检。

在锁定工具链执行 `node --test scripts/check-docs-pr.test.mjs scripts/ci-plan.test.mjs` 回放差异、重命名、来源偏差和失败汇总，另按[防护手册](data-guard.md#本地复测)运行对象检查。用 `bash scripts/check-web-source.sh ../web` 复验已更新 `origin/main` 的独立 Web 检出。总仓准备 bumpversion 时，由版本负责人在 Actions 选择 Frontend → Run workflow，选取指向待锁定提交的分支或标签。仅手动派发执行 L3 及 `pnpm build`，在同一份构建上运行 `pnpm test:visual` 的行情、研究和生产面板三组离线浏览器用例。核对运行事件为 `workflow_dispatch`、完整提交 SHA 与候选锁一致、`check` 成功并记录运行链接。候选提交变更后重新验证。回滚时通过新 PR 还原本次工作流及配套脚本、测试和文档，确认原名检查全量通过，不改版本或保护规则。

按 `plan` 日志中的 daily 或 full 和 L0–L3 分组，分别统计 PR 与主线。按运行号和尝试去重，记录样本数、提交到首作业启动的排队时间、首作业开始至末作业结束的执行时间、提交到汇总结束的中位数及 P95、所有作业累计执行分钟、取消次数、pnpm 缓存命中与实际查询次数。取消的尝试另计耗时，不混入成功分位数。没有线上样本前只记录本地回放结果。

## 更新生成客户端

```sh
web_sha=$(git -C ../web rev-parse HEAD)
scripts/gen-web-client.sh from-web ../web "$web_sha"
pnpm check:client
```

脚本从指定 Git 提交导出 web OpenAPI，用 Hey API 和 TanStack Query 插件生成 src/api/generated。openapi/web.commit 记录完整提交，openapi/web.openapi.json 保存该提交的代码导出。单仓更新使用 `pnpm generate:client`，CI 用 `pnpm check:client` 在临时目录再生成并核对。集成仓库可用 `scripts/gen-web-client.sh --check /path/to/contracts/web.openapi.json` 同时比较外部快照与生成结果。

`from-web` 同步同一提交的 [market-names.json](../src/domain/market/market-names.json)。[来源核验](../scripts/check-web-source.sh)在检查 OpenAPI 后，按锁定的 Prettier 版本统一两边缩进和换行，逐字节核对生成结果。名称表是 Finance 导出的公开代码格式、系列与底层关系和旧名称，不能用于推断持有者清单、用途许可或合约规格。更改上游策略后按 Finance → Web → 前端的顺序重新导出，勿手改客户端或名称表。

使用 `from-web` 时，脚本在临时目录将指定提交解包为本次构建的输入，保留源码内容，使用新的文件时间。这样即使连续导出多个历史提交并共用 Cargo 的构建缓存，也会重新编译相应的 Web 导出器。回到旧提交后同样需要执行生成比对。

若 Web 仅更新了 Finance 来源，仍按上面的顺序从 Web 合入提交重新生成。接口字节相同时，提交中的生成差异应仅有 `openapi/web.commit`。总仓更新三个 gitlink 后运行 `scripts/contract-diff.sh --check-pins` 验证完整链路。主机配置、券商凭据和委托授权使用主生产机本地管理页，公开 SPA 不打包管理页或其密钥。

## 将 dist 交给 web

`pnpm build` 产出 dist/index.html 和 dist/assets 中带摘要的脚本与样式。将完整 dist 作为同一批构建交给 web 的 WEB_STATIC_ROOT。web 对首页和 SPA 回落使用 no-cache，对带摘要的资源使用一年 immutable 缓存，缺失的资源返回 404。代码库只保存输入、源码和锁文件。

仪表盘的权限入口和它与系统页共用的状态概览随入口加载。通过行情权限检查后，目录读取和行情终端模块加载并行进行。策略、因子、回测各有独立入口。期权、设置、事件、系统详情和博客按访问路由加载。构建将 Lightweight Charts 与其画布依赖合为一个按需加载的包。未登录仪表盘、博客、策略目录和未接入的账户页无需下载这个包。React 与路由、TanStack Query、js-yaml 仍分别打包。

行情和期权合成数据在对应页面启用 `?market=replay` 时加载，研究合成数据在 URL 启用 `?research=replay` 时加载。使用离线回放前，浏览器需要先获取应用、对应路由和回放资源。切换版本后，如果浏览器请求的旧资源已经失效，用户可在错误提示中重新加载当前地址，获取最新的入口和资源清单。

查看 `pnpm build` 输出中 `dist/index.html` 引用的入口脚本体积及各 chunk 的 500 kB 告警。入口体积按构建产物未 gzip 的大小统计。离线视觉检查从同一份 dist 提供页面和隔离合成响应，验证普通页面与显式回放的脚本加载范围。

### 图表分工与署名

行情 K 线和账户净权益曲线使用 npm 的 [TradingView Lightweight Charts](https://github.com/tradingview/lightweight-charts) 5.3.0（Apache-2.0）。按[项目说明](https://github.com/tradingview/lightweight-charts/blob/master/README.md)与[文档](https://tradingview.github.io/lightweight-charts/docs)要求，两处图表下方都显示 [NOTICE](https://github.com/tradingview/lightweight-charts/blob/master/NOTICE) 署名、版权信息、[TradingView 链接](https://www.tradingview.com/)及[随站分发的声明](../public/third-party/lightweight-charts/NOTICE)。页面已直接提供链接，画布关闭 `attributionLogo`。构建须保留 `dist/third-party/lightweight-charts/` 下的 LICENSE 和 NOTICE。应用只引入图表库，未接入 Advanced Charts 或交易平台。

配置回测的净值、回撤和因子的 Rank IC 衰减使用 [Apache ECharts](https://github.com/apache/echarts) 6.1.0（Apache-2.0），有可绘制数据时按需加载分析渲染器及独立的 zrender 静态块。Vite 从锁定的 npm 包逐字节复制 ECharts 的 LICENSE 和 NOTICE，以及 zrender 的 LICENSE 和 tslib 的许可证及声明到 `dist/third-party/`。分析面板链接到相应声明，离线浏览器测试对比构建文件与包内原文。随完整静态构建发布这些文件。[Apache ECharts 项目](https://echarts.apache.org/) · [分析读数说明](../src/features/research/README.md#分析图表与逐会话读数)

### 部署与回滚

fertile 的 web 源站监听 `127.0.0.1:8090`，现有站点使用 `8080`。Ruler 管理 `https://fertile.viramoon.com` 的入口、路由与验收，具体部署以 fertile 的服务清单为准。

只有 fertile 对外发版。Ruler 使用总仓库的部署入口选择匹配的 web 和静态资源，检查后整体切换或回滚。详见 [fertile 发版规则](https://github.com/viramoon/fertile/blob/main/docs/release.md)。
