# 文档与知识放置规则

| 载体 | 保存什么 | 更新方式 |
| --- | --- | --- |
| issue | 需求原话、实现方案和验收标准，作为历史记录 | 方案改版不覆盖原文，以评论追加版本、变化和理由，例如 v2 |
| PR | 怎么实现、测试结果、开发中问题及解决过程 | 关联 `Closes #<号>`，按验收标准自检 |
| 仓库文档 | 当前事实（current truth）与明确标注的设计 | 行为发生变化时，在同一个 PR 更新对应文档 |
| ADR | 重大决策、背景、备选和后果 | `docs/adr/ADR-<编号>-<标题>.md`，使用 [模板](adr/TEMPLATE.md)，后续变更另记 ADR |

原始需求与历史讨论留在 issue，PR 说明实现过程，文档只保留当前结论；仓库之外不维护第二份文档。文档统一用中文。目录中的 README 说明职责与边界，不代表该模块已经实现。

`TBD` 必须紧跟待确认事项、确认依据或负责阶段，不能用空文件代替说明。当前所有 service.yaml、配置例子和脚本说明均为设计文档，不能直接部署。

## 系统共同约定

| 仓库 | 在 fertile 系统中的职责 |
| --- | --- |
| [fertile](https://github.com/viramoon/fertile) | 金融看板 + 自动交易系统的总仓库；初始化、集成、监控、运维和发布 |
| [finance](https://github.com/viramoon/finance) | 主项目；基于 NautilusTrader 的策略、数据采集、交易、回测和 HTTP API |
| [web](https://github.com/viramoon/web) | axum 后端网关；调用 finance HTTP API，管理 PostgreSQL 业务与博客数据，托管前端静态文件 |
| [frontend](https://github.com/viramoon/frontend) | React + TypeScript + Vite 单页应用；只调用 web |
| [agent](https://github.com/viramoon/agent) | 独立的开发流程知识库；通用 skill、prompt、工作流、评估和复盘 |

fertile 以 git submodule 引入 finance、web、frontend；agent 是独立仓库，不是 submodule。常驻业务服务只有 finance（trader / collector / api）和 web；frontend 构建产物由 web 托管，不单独起服务。

- **发布**由 fertile 统一管理。子仓先通过 PR 合入主线，总仓锁定完整提交、核对契约和集成结果，在发布 PR 内更新 `VERSION` 和脚本生成的 `RELEASES.md`。CI 通过并合入后，只给总仓打对应的 `vX.Y.Z` 标签。部署和回滚按总仓标签还原各组件。详见 [fertile 发版规则](https://github.com/viramoon/fertile/blob/main/docs/release.md)。
- **部署**：服务部署以 [fertile deploy/](https://github.com/viramoon/fertile/tree/main/deploy) 为唯一准绳。agent 的 deploy-map.yaml 只管 skill / prompt / 工作流分发，涉及服务只引用 fertile。
- **契约**：finance、web 的 OpenAPI 从代码导出（Rust 侧用 utoipa），快照存放于 [fertile contracts/](https://github.com/viramoon/fertile/tree/main/contracts)，CI 比对差异；不手写契约，不手改生成客户端。web ↔ finance 走 HTTP，frontend 只调用 web。frontend 的生成输入为 openapi/web.openapi.json，openapi/web.commit 记录 web 来源。总仓库从各服务当前指针重新导出与比对。
- **配置**：部署环境使用 `config/base.yaml` + `config/cloudbox.yaml` 或 `config/stable.yaml`，profile 与运行模式是两个独立维度。finance 的运行模式为 Backtest / Sandbox / Live；paper 与实盘是 Live 下不同账户配置。本阶段云电脑只用 IBKR paper；未来迁移专用机器的实盘需另行验证。
- **路径与恢复**：按只有 `/home/box` 持久处理。所有运行时路径从配置读取，默认根目录位于 `/home/box` 下，不硬编码 `/srv`、`/etc`。系统级改动纳入可重复执行的初始化设计。环境约束见 [fertile ADR-001](https://github.com/viramoon/fertile/blob/main/docs/adr/ADR-001-cloud-box-network-constraints.md)。
- **健康**：finance、web 提供 `/healthz`，区分 `live`（进程存活）与 `ready`（关键依赖可用且数据新鲜）。web/frontend 故障不影响 finance 交易核心，finance 不依赖 Cloudflare Tunnel。

## 本仓库文档索引

[前端模块地图](agent-map.md) · [总仓总览](https://github.com/viramoon/fertile/blob/main/docs/agent-map.md)

- [功能、数据与实时边界](architecture.md)
- [构建与 web 托管](build.md)
- [行情样本与截图防护](data-guard.md)
- [技术栈决策](adr/ADR-0001-tech-stack.md)
- [研究计划的校验、回读与会话边界](adr/ADR-0002-study-registration.md)
- [研究卡、事件声明和独立报告的引用](adr/ADR-0003-library-events.md)
- [研究计划操作与恢复](../src/features/research/README.md#分布式研究计划)
- [目录索引](../src/README.md)
- [功能边界](../src/features/README.md)
- [生成客户端](../src/api/generated/README.md)
- [唯一 client](../src/lib/README.md)
- [发布与回滚手册](../RUNBOOK.md)
