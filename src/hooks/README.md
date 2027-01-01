# 共享 hooks

仅容纳无功能依赖、可跨页面复用的 hook；业务查询与领域状态留在 features 的 hooks。共享 hook 不创建第二个 API client。

[管理员授权](useAdminProduct.ts) 供页面、标的搜索和回测复盘中的受限日线使用，周期性能力复核附带 `X-Fertile-Background-Poll: 1` 不触发续期。权限变更与缓存清理由[应用层](../app/routes/AdminSession.tsx)统一管理。[会话交互续期](useAdminSessionRenewal.ts) 在有效管理员会话内监听显式交互与同源生产机心跳并节流调用 `PUT /api/v1/admin/session`，空闲到期时通过被动背景复核随服务端严格失效。见[会话回归](../testing/admin-session.test.tsx)与[续期回归](../testing/admin-session-renewal.test.tsx)。

[快照有效期](useSnapshotExpired.ts) 按接收时间计算经过时长，在页面恢复可见时再次检查。雷达和 OPRA 持仓量各自选择过期阈值。

[容器与像素比档位](useViewportTiers.ts) 在实际容器上展开 `{...useViewportTiers()}` 返回的回调 ref 和只读属性。每个挂载点按 `ResizeObserver` 提供的内容宽度独立分档。窗口共享一个当前分辨率的 `matchMedia` 监听，每次像素比变化重新订阅，窗口缩放也会复核。卸载时断开容器观察，最后一个订阅者退出时解绑窗口监听。缺少观察器时按窗口缩放重新测量。没有 DOM 时返回未量宽与标准像素比。挂载、缩放和跨屏不读写 Web Storage，不改变取数、抽样或授权。

| 属性 | 档位与边界 |
| --- | --- |
| `data-viewport-tier` | 未测量或不可见时 `unmeasured`。宽度按 CSS 像素从小到大为 `compact`、`standard`、`wide`、`ultrawide`、`4k`，后四档的下界依次为 768、1440、2440 和 3200。 |
| `data-dpr-tier` | 小于 1 为 `reduced`，1 为 `standard`，大于 1 且小于 2 为 `scaled`，2 至不足 3 为 `high`，3 及以上为 `ultra`。 |

[独立测试](../testing/viewport-tiers.test.tsx) 模拟纯分辨率变化与宿主解绑。[浏览器检查](../../scripts/visual-studies.test.mjs) 变更同一窗口的视口和设备比例，验证 3840 像素桌面、2440 和 3560 像素工作区、组合图表、窄屏与单次读取。

[useFactorCorrelations](useFactorCorrelations.ts) 以会话、固定矩阵引用及行列偏移区分已请求的分块。只在用户明确选择读取后调用研究适配器。切换分块时取消旧请求，离开后不保留缓存。拒绝访问时撤下读数。

[useStudyIndex](useStudyIndex.ts) 将任务筛选条件隔离在当前会话，按需续页。每次刷新从首屏取得新游标，以已读页数为上限重新核验。续页只合入对应的原列表，禁止重复任务或游标。未授权时撤下前序读数，停止轮询。
