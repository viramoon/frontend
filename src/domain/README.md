# 共享领域模型

API 适配器、共享组件与各功能通过此目录共享契约和纯计算。领域模块的本地依赖限于领域层，HTTP 映射留在 API 适配器，界面和 React 状态留在组件或各功能。ESLint 对类型导入、重导出和字面量动态导入应用同一依赖规则。

| 域 | 内容 |
| --- | --- |
| 行情 | 适配器、图表、报价的精确文本契约，以及订单簿状态折叠、定点转换和 UTC 细节区间判定。[行情适配器](market/marketData.ts) · [订单簿](market/orderBook.ts) · [图表契约](market/chart.ts) · [UTC 区间](market/detailRange.ts) · [完整周期聚合](market/marketPeriods.ts) |
| 研究 | 公用的策略、因子、作业和结果契约，以及回放 URL 和请求模式的纯函数。[研究契约](research/adapter.ts) |
| 运维 | 接口设置、通知、恢复状态等视图契约和统一的操作错误类型。[运维契约](operations/index.ts) |
