# 系统状态与示例回测

核对部署时，在“Web 服务”卡片查看版本和提交。版本取自 `/api/v1/system/status` 的 `web.version`。总仓构建显示选定的 fertile 版本，独立构建显示 Web 包版本。提交显示 `web.commit` 前 12 位，悬停可查看完整的 Web 提交，用它与总仓锁定的 Web 子模块比对。

`/system` 展示完整的系统状态与示例回测；`/dashboard` 在首屏顶部通过双态「全局健康与态势总览舱」优先展示四联公共健康卡片（展开态底部仅保留示例回测参考，折叠态底部保留系统状态与示例回测）。除 `/blog*` 外的所有工作区顶部显示紧凑可交互健康呼吸灯带（`SystemStatusStrip`），呈现 Web、DB、Finance 熔断与行情采集指示点，异常项支持一键下钻 `/system`、`/alerts` 或 `/market/coverage`；非 `systemStatus` 路由仅读取已有缓存并提供手动「核对」按钮，不自动发起首屏请求。两个查询各自显示加载提示与请求错误，示例回测的 404 响应显示空态。状态面板包括 web 版本、提交、启动时间，数据库及 finance 延迟，熔断状态，行情来源、标的数量与陈旧数。业务时间以 UTC 展示，盈亏和币种直接使用接口文本。[请求入口](../../api/README.md)

浏览器将 JSON 数字解析为 JavaScript number。超过安全整数范围的计数显示“超出精确显示范围”，避免展示已舍入的值。查询数据、错误反馈及测试见 [架构](../../../docs/architecture.md) 和 [验收](../../testing/README.md)。
