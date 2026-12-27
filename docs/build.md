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

更新依赖时先运行 `pnpm audit --prod` 检查浏览器依赖，再用 `pnpm audit` 检查包含构建与测试工具的完整锁文件。更新后从冻结锁文件重装，执行上面的生成比对和页面检查。开发服务器只在受信任的本地环境使用，部署时由 Web 提供静态文件。

React Router DOM 7.18.8、Vite 7.3.8 和 Vitest 4.1.12 与当前路由分包及回放用例一起验证。typescript-eslint 8.76.0 引入修复后的文件匹配依赖。Hey API 生成器保持 0.99.0。`pnpm-workspace.yaml` 仅对指定的解析器与共享库版本覆盖其固定的 js-yaml、cross-spawn 和 semver 依赖，js-yaml 沿用仓库补丁。升级生成器时应先检查上游约束，移除不再需要的覆盖后重新生成锁文件并执行 `pnpm check:client`。

Git 防护和离线浏览器用例的检查命令见[行情样本与截图防护](data-guard.md#本地复测)。

运行 `pnpm dev` 可从浏览器打开开发服务器。Vite 将 `/api` 和 `/healthz` 默认代理到 `http://127.0.0.1:8090`。测试另一个隔离实例时，可用 `WEB_PROXY_TARGET=http://127.0.0.1:18090 pnpm dev`。生产构建使用同源相对路径，浏览器调用托管页面的 web。

## 更新生成客户端

```sh
web_sha=$(git -C ../web rev-parse HEAD)
scripts/gen-web-client.sh from-web ../web "$web_sha"
pnpm check:client
```

脚本从指定 Git 提交导出 web OpenAPI，用 Hey API 和 TanStack Query 插件生成 src/api/generated。openapi/web.commit 记录完整提交，openapi/web.openapi.json 保存该提交的代码导出。单仓更新使用 `pnpm generate:client`，CI 用 `pnpm check:client` 在临时目录再生成并核对。集成仓库可用 `scripts/gen-web-client.sh --check /path/to/contracts/web.openapi.json` 同时比较外部快照与生成结果。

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
