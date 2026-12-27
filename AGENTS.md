# 编码 agent 工作规范

本规范从初始化 PR 起生效。开始工作先读本文件、关联 issue 的最新方案和本仓库文档；issue #1 的「方案 v2」优先于正文 v1。

[前端模块地图](docs/agent-map.md) · [总仓总览](https://github.com/viramoon/fertile/blob/main/docs/agent-map.md)。下文「本 issue」与禁止创建源码的初始化范围仅指 issue #1。后续实现以当前 issue 和仓库代码、文档为准。

## 任务与交付

- 一个任务对应一个 issue；一个 agent 会话只做一个 issue，越界改动另开 issue。
- 分支命名为 `issue-<号>-<简述>`；本次初始化使用 `issue-1-init`。禁止直接推送 `main`，所有变更必须走 PR，CI 必须通过后才能合并。
- 开发中测出的问题在本分支修复到测试通过，不另开 issue；issue 只记录需求和现网问题。
- PR 描述必须含 `Closes #<号>`、改动说明、测试结果以及开发中问题的解决过程。逐条核对 issue 的验收标准。
- 代码变更必须在同一个 PR 同步更新文档；仓库文档是当前事实（current truth），仓库之外不维护第二份文档。
- 方案改版以 issue 评论追加，写明改了什么、为什么，保留原文作为历史；重大决策使用 [ADR 模板](docs/adr/TEMPLATE.md)。

## 硬规则

- 不许为了让测试通过而削弱、删除、绕过或改写测试；修复导致失败的问题。
- 生成的文件（OpenAPI 快照、生成的客户端等）只能通过生成器或导出流程修改，禁止手改。
- 不做与本 issue 无关的顺手重构。
- finance、web 的价格、数量、金额等交易相关数值必须用精确类型（定点 / Decimal / 项目领域类型），不用浮点；跨接口传输也必须保留精度。
- 本仓库专属 Codex skill 放在 `.agents/skills/<名字>/SKILL.md`，元数据必含 `name` 和 `description`；通用 skill 在 [agent](https://github.com/viramoon/agent/tree/main/skills) 维护，不在各仓库复制。

## 初始化范围与校验

issue #1 只写中文文档和仓库组织结构，允许最小文档检查 CI；不写 Rust / Python / TypeScript / JavaScript 实现，不添加 Cargo.toml、package.json、pyproject 等构建配置。未来目录只放 README 说明，未定项写 `TBD` 并说明要填什么，不能把设计占位当成已运行的能力。

提交前检查必需文件、非空内容、相对链接、YAML 格式、文档一致性和 `git diff --check`；PR 上的文档检查必须通过。详细知识放置规则见 [docs/README.md](docs/README.md)。

## frontend 专属规则

涉及订阅、Web 权限、研究或装机时，先读配套的 `fertile/AGENTS.md`，核对[用户操作共识](https://github.com/viramoon/fertile/blob/main/AGENTS.md#先核对用户怎样操作)与开发部署约定。单一 Web 入口只分游客和生产机 Token 持有者。游客只读公开数据。游客市场温度只展示 NDX、SPX、INDU、RUT、VIX 五个指数获准公开的点位、较前收盘的涨跌幅、数据时间和延迟标识。缺许可或数据时显示“暂无数据”，不从私人缓存补值。选股、自选和个股行情仅供持有者使用，游客不能跳转到行情终端或查询其他标的。所选匿名账户卡按原币种显示净值（含持仓市值）和近几日每日盈亏金额。收益日历热力图只按日展示盈亏百分比。策略曲线匿名，完全平仓后才成对显示开平仓日期和该笔收益率，不显示逐笔金额或标的。KOL 公开内容与内部研究分开。切回游客后清除私有数据及订阅。持有者可查行情缺口，自选不改变采集。分通道和账户展示交易计划、开关与实际许可，区分调度状态、计算回执和课题结论。

禁止功能之间互相引用；页面在 app 层组合功能。全局只有一个 API client，frontend 只调用 web。src/api/generated 只能通过 Hey API（加 TanStack Query 插件）更新，禁止手改。Vite 静态产物交给 web 托管，不增加独立服务或 service.yaml。生产机摘要经 `integrationsWeb` 读取。当前账户和存储向导只能跳转本机服务。统一入口接入前保留该边界，不让远程浏览器直连生产机内部端口。接入后，只有持有者可通过同站管理页操作。验证两种身份的可见性、会话过期和窄屏布局。
