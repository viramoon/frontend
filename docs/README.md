# 文档与知识放置规则

| 载体 | 保存什么 | 更新方式 |
| --- | --- | --- |
| issue | 需求原话、实现方案和验收标准，作为历史记录 | 方案改版不覆盖原文，以评论追加版本、变化和理由，例如 v2 |
| PR | 怎么实现、测试结果、开发中问题及解决过程 | 关联 `Closes #<号>`，按验收标准自检 |
| 仓库文档 | 当前事实（current truth）与明确标注的设计 | 行为发生变化时，在同一个 PR 更新对应文档 |
| ADR | 重大决策、背景、备选和后果 | `docs/adr/ADR-<编号>-<标题>.md`，使用 [模板](adr/TEMPLATE.md)，后续变更另记 ADR |

原始需求与历史讨论留在 issue，PR 说明实现过程，文档只保留当前结论。仓库之外不维护第二份文档。文档统一用中文。当前目录中的 README 记录各模块已生效的职责与边界，尚未落地的事项必须显式标注 `TBD` 并紧跟待确认事项、确认依据或负责阶段，不能用空文件代替说明。

`frontend` 构建静态产物 `dist/` 交由 `web` 同源托管，本仓库不增加独立服务进程，也不维护 `service.yaml`。系统服务清单、安装入口与主机配置向导统一以 [fertile deploy/](https://github.com/viramoon/fertile/tree/main/deploy) 为唯一准绳。

## PR 文档检查与历史范围

[文档检查](../.github/workflows/docs-check.yml)要求每个 PR 包含 `Closes #<号>` 和测试结果。分批交付时关闭本次完成的子项，另起一行写 `Refs #<父项号>`。检查会拒绝同时关闭引用的父项，评审时仍须对照原议题核实父子关系和交付范围。[#46](https://github.com/viramoon/frontend/pull/46) 和 [#47](https://github.com/viramoon/frontend/pull/47) 曾分别交付看板布局与分析图，单独引用 [#5](https://github.com/viramoon/frontend/issues/5) 的历史写法不再适用。

仅 `issue-<号>-init` 类分支受额外的文档初始化范围限制。检查核对 PR 基准提交与检出合并提交的第一父提交，仅允许新增、修改或删除普通非可执行的 `.md`、`.yaml`、`.yml` 文件。改名时同时核对新旧路径。原有源码不影响此项检查。使用仓库锁定的 Node 版本在仓库根运行 `node --test scripts/check-docs-pr.test.mjs` 可复验。

历史上的 [#1](https://github.com/viramoon/frontend/issues/1) 按方案 v2 初始化中文文档和仓库结构，允许最小文档检查 CI。当时未来目录只放 README，不创建 Rust、Python、TypeScript、JavaScript 实现或构建配置。后续实现遵循[日常开发规范](../AGENTS.md)与对应 issue 的最新方案。

## 系统共同约定

| 仓库 | 在 fertile 系统中的职责 |
| --- | --- |
| [fertile](https://github.com/viramoon/fertile) | 金融看板 + 自动交易系统的总仓库；初始化、集成、监控、运维和发布 |
| [finance](https://github.com/viramoon/finance) | 主项目；基于 NautilusTrader 的策略、数据采集、交易、回测和 HTTP API |
| [web](https://github.com/viramoon/web) | axum 后端网关；调用 finance HTTP API，管理 PostgreSQL 业务与博客数据，托管前端静态文件 |
| [frontend](https://github.com/viramoon/frontend) | React + TypeScript + Vite 单页应用；只调用 web |
| [agent](https://github.com/viramoon/agent) | 独立的开发流程知识库；通用 skill、prompt、工作流、评估和复盘 |

fertile 以 git submodule 引入 finance、web、frontend；agent 是独立仓库，不是 submodule。生产机业务进程由 fertile 编排 `finance`（采集、投影、回测、账户、研究与受控执行）和 `web`；`frontend` 的 Vite 静态构建产物由 `web`（`WEB_STATIC_ROOT`）托管，不单独起服务。离线研究节点只运行研究 worker，不安装也不运行 `web` 与 `frontend`。

- **发布**由 fertile 统一管理。子仓先通过 PR 合入主线，总仓锁定完整提交、核对契约和集成结果，在发布 PR 内更新 `VERSION` 和脚本生成的 `RELEASES.md`。CI 通过并合入后，只给总仓打对应的 `vX.Y.Z` 标签。部署和回滚按总仓标签还原各组件。详见 [fertile 发版规则](https://github.com/viramoon/fertile/blob/main/docs/release.md)。
- **部署**：系统入口为 `sudo ./install.sh production` 与 `sudo ./install.sh research`，服务部署以 [fertile deploy/](https://github.com/viramoon/fertile/tree/main/deploy) 为唯一准绳。生产机账户、数据许可、历史存储与恢复由同站 HTTPS 持有者入口 `/manage/production/` 管理，前端 `/settings/integrations` 经 `integrationsWeb` 只读展示生产机各数据源三级水位、回补积压、`research_dispatcher` 与缺口标的下钻（`/market/coverage?symbol=<SYM>`），旧服务与 HTTP 回环维护保留本机跳转。agent 的 `deploy-map.yaml` 只管 skill / prompt / 工作流分发，涉及服务只引用 fertile。
- **契约与模块边界**：finance、web 的 OpenAPI 从代码导出（Rust 侧用 utoipa），快照存放于 [fertile contracts/](https://github.com/viramoon/fertile/tree/main/contracts)，CI 比对差异；不手写契约，不手改生成客户端。web ↔ finance 走环回 HTTP，frontend 全局只配置一个同源 API client（[`src/api/index.ts`](../src/api/index.ts)），只调用 web。frontend 以 [`openapi/web.commit`](../openapi/web.commit) 记录已合入 web 主线的完整提交，以 [`openapi/web.openapi.json`](../openapi/web.openapi.json) 为输入，通过 Hey API（加 TanStack Query 插件）更新 [`src/api/generated`](../src/api/generated/README.md)，并由 `pnpm check:client` 核对一致性。研究对象跨页深链（`/research-library`、`/factors`、`/strategies`、`/backtests`）统一使用不可变精确版本 `ObjectRef`（`kind`、`id`、`version`、`digest`），点时 K 线与期权叠加严格受 `restricted_market_data` 权限门控。各功能目录（`src/features/*`）禁止互相引用，页面统一在 `src/app` 组合，由 ESLint 规则与 [`scripts/verify-boundaries.mjs`](../scripts/verify-boundaries.mjs) 强校验。
- **配置与账户边界**：运行根由 `FERTILE_ROOT`（`stable` 默认 `/var/lib/fertile`，`cloudbox` 默认 `/home/box/fertile`）与运行时配置决定。IBKR 默认 `IB_ACCOUNT_MODE=paper`；受管采集与账户 Gateway 在 `live` 模式下强制 `ReadOnlyApi=yes` 只读访问并绑定单账户，独立 Live 委托通道要求本机显式临时授权且不复用只读采集连接。前端只消费并展示 `web` 返回的十进制精确数值文本，不转为浮点，也不在浏览器保存外部凭据。
- **路径与恢复**：所有运行时路径从配置读取，`cloudbox` 环境按只有 `/home/box` 持久处理，不硬编码 `/srv`、`/etc`。升级不得自动重置许可、账本与任务。环境约束见 [fertile ADR-001](https://github.com/viramoon/fertile/blob/main/docs/adr/ADR-001-cloud-box-network-constraints.md)。
- **健康**：finance、web 提供 `/healthz`，区分 `live`（进程存活）与 `ready`（关键依赖可用且数据新鲜）；前端运维与分钟覆盖视图同样区分进程存活、双副本归档回执、`settled_sparse`（已复核无成交稀疏日）与可重试/阻断缺口。web/frontend 故障不影响 finance 核心进程，finance 不依赖 Cloudflare Tunnel。

## 本仓库文档索引

[前端模块地图](agent-map.md) · [总仓总览](https://github.com/viramoon/fertile/blob/main/docs/agent-map.md)

- [功能、数据与实时边界](architecture.md)
- [构建与 web 托管](build.md)
- [行情样本与截图防护](data-guard.md)
- [技术栈决策](adr/ADR-0001-tech-stack.md)
- [旧研究计划的写入与回读（已取代）](adr/ADR-0002-study-registration.md)
- [研究卡、事件声明和独立报告的引用](adr/ADR-0003-library-events.md)
- [Google Drive 单入口与研究任务只读边界](adr/ADR-0004-drive-research.md)
- [核对研究任务与历史证据](../src/features/research/README.md#研究任务与历史证据)
- [目录索引](../src/README.md)
- [页面路由与注册表](../src/app/routes/README.md)
- [领域模型与精确计算](../src/domain/README.md)
- [功能边界](../src/features/README.md)
- [请求入口与唯一 client](../src/api/README.md)
- [生成客户端](../src/api/generated/README.md)
- [公共库说明](../src/lib/README.md)
- [发布与回滚手册](../RUNBOOK.md)
