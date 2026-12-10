# 页面路由

首页 `/` 转到 `/dashboard`，未知路径显示找不到页面与返回入口。策略详情按 `:id` 匹配，可附带 `?version=` 选择登记版本。`/backtests` 和 `?job=` 使用历史均线工作台，`?view=strategy` 和 `?run=` 使用配置工作台。默认策略、因子和配置工作台需要 web 管理员会话，`?research=replay` 选择合成适配层。无 `version` 参数的旧 `/strategies/example` 与 `/backtests?run=fixture-<序号>` 直接使用合成适配层，既有作业从当前浏览器会话恢复。旧目录的策略深链在 W2b 目录中优先匹配同一 ID 与版本。无研究权限或目录成功读取后缺少该条目时，才使用对应的本地示例。若 URL 同时出现两种作业参数，优先读取 `?job=`。app 将同一策略作业提交状态传给编译页和配置回测页，有查询上下文时在确认后刷新作业列表。行情默认由 app 挂载同源 web 适配器，`?market=replay` 显式选择合成回放。[AppRoutes](AppRoutes.tsx) · [页面地图](../../../docs/architecture.md#页面与功能)

导航采用浏览器 History API。生产环境由 web 提供 SPA 回退，API、健康检查及缺失静态资源保留各自的 HTTP 语义。

注册表统一声明路径、顶栏标签、行情、研究、运维分组、回放参数和系统状态条。注册次序决定当前平铺导航的标签与键盘顺序。新增页面时在注册表创建条目，并在应用层为该条目提供页面及适用的权限边界。[路由注册表](registry.ts) · [页面组合](AppRoutes.tsx)
