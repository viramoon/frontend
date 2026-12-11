# 页面路由

首页 `/` 转到 `/dashboard`，未知路径显示找不到页面与返回入口。行情默认挂载同源 web 适配器，`?market=replay` 按需加载合成行情和期权数据。交易、期权、策略、因子、回测、设置、事件、系统和博客页面按路由加载，等待时在主内容区显示暗色骨架。

策略详情按 `:id` 匹配，可附带 `?version=` 选择登记版本。`/backtests` 和 `?job=` 使用历史均线工作台，`?view=strategy` 和 `?run=` 使用配置工作台。默认策略、因子和配置工作台需要 web 管理员会话，`?research=replay` 按需加载合成适配层。打开无 `version` 参数的旧 `/strategies/example` 或 `/backtests?run=fixture-<序号>` 时，应用先在当前 URL 补上 `research=replay`。既有作业从当前浏览器会话恢复。旧目录的策略深链在 W2b 目录中优先匹配同一 ID 与版本。无研究权限或目录成功读取后缺少匹配且有本地示例时，应用同样补上 `research=replay`。若 URL 同时出现两种作业参数，优先读取 `?job=`。app 将同一策略作业提交状态传给编译页和配置回测页，有查询上下文时在确认后刷新作业列表。[AppRoutes](AppRoutes.tsx) · [页面地图](../../../docs/architecture.md#页面与功能)

导航采用浏览器 History API。生产环境由 web 提供 SPA 回退，API、健康检查及缺失静态资源保留各自的 HTTP 语义。

注册表统一声明路径、顶栏标签、行情、研究、运维分组、回放参数和系统状态条。桌面分组菜单和窄屏侧滑导航使用同一份注册信息，组内按注册次序排列。主导航传递显式行情和研究回放标记。新增页面时在注册表创建条目，并在应用层为该条目提供页面及适用的权限边界。[路由注册表](registry.ts) · [页面组合](AppRoutes.tsx)

账户与组合归入行情交易分组，打开页面时加载模块。`/portfolio` 读取管理员账户视图。`?portfolio=replay` 显式加载该页面的合成回放。

组合风险归入行情交易分组。`/portfolio/risk` 单独加载该页面，使用与账户视图相同的管理员授权与只读接口。

`/review-journal` 在量化研究分组中单独加载，使用已有的 `strategy_research` 权限校验。日志在浏览器保存，配置回测 Run ID 关联打开已有作业详情。[复盘日志](../../features/review/README.md)
