# 共享 hooks

仅容纳无功能依赖、可跨页面复用的 hook；业务查询与领域状态留在 features 的 hooks。共享 hook 不创建第二个 API client。

[管理员授权](useAdminProduct.ts) 供页面、标的搜索和公开作业中的受限日线使用。权限变更与缓存清理由[应用层](../app/routes/AdminSession.tsx)统一管理。见[会话回归](../testing/admin-session.test.tsx)。

[快照有效期](useSnapshotExpired.ts) 按接收时间计算经过时长，在页面恢复可见时再次检查。雷达和 OPRA 持仓量各自选择过期阈值。
