import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import type {
  EntityAccountView,
  SubaccountAuditPage,
} from '../../api/generated/types.gen';
import { readSubaccountAudit } from '../../api/subaccountsWeb';
import { UtcTime } from '../../components/OperationsStates';
import { syntheticSubaccountAuditPage } from './subaccountSyntheticData';

const ACTION_LABELS: Record<string, string> = {
  allocate: '本金分配 (allocate)',
  bind_dry_run: '绑定预检 (bind_dry_run)',
  bind: '正式绑定 (bind)',
  set_execution_mode: '切换委托模式 (set_execution_mode)',
  strategy_switch: '安全策略切换 (strategy_switch)',
  stop_new_orders: '停止新增委托 (stop_new_orders)',
};

const OUTCOME_LABELS: Record<string, string> = {
  intent: '已登记意图 (intent)',
  succeeded: '已成功 (succeeded)',
  rejected: '已拒绝 (rejected)',
  timeout_unknown: '网关超时待核实 (timeout_unknown)',
  reconciled: '已对账结清 (reconciled)',
};

export function SubaccountAuditLedgerPanel({
  replay,
  entities,
}: {
  replay: boolean;
  entities: readonly EntityAccountView[];
}) {
  const [open, setOpen] = useState(false);
  const [accountFilter, setAccountFilter] = useState('');
  const [subFilter, setSubFilter] = useState('');
  const [actionFilter, setActionFilter] = useState('');
  const [limit, setLimit] = useState(50);
  const [beforeStack, setBeforeStack] = useState<number[]>([]);

  const before = beforeStack[beforeStack.length - 1];

  const auditQuery = useQuery({
    queryKey: [
      'portfolio',
      'web',
      'subaccounts-audit',
      accountFilter,
      subFilter.trim(),
      actionFilter,
      limit,
      before ?? 'latest',
    ],
    queryFn: ({ signal }) =>
      readSubaccountAudit(
        {
          account_id: accountFilter || undefined,
          sub_account_id: subFilter.trim() || undefined,
          action: actionFilter || undefined,
          limit,
          before,
        },
        signal,
      ),
    enabled: !replay && open,
    staleTime: 0,
    gcTime: 0,
    retry: false,
  });

  const page: SubaccountAuditPage | undefined = replay
    ? {
        items: syntheticSubaccountAuditPage.items.filter((item) => {
          if (accountFilter && item.target_account_id !== accountFilter)
            return false;
          if (
            subFilter.trim() &&
            item.target_sub_account_id !== subFilter.trim()
          )
            return false;
          if (actionFilter && item.action !== actionFilter) return false;
          return true;
        }),
        next_before: null,
      }
    : auditQuery.data;

  function resetPagination() {
    setBeforeStack([]);
  }

  return (
    <section
      className="subaccount-panel"
      aria-labelledby="subaccount-audit-ledger-heading"
    >
      <div className="subaccount-section-header">
        <div>
          <h2 id="subaccount-audit-ledger-heading">控制与停单审计台账</h2>
          <p className="subaccount-muted">
            追加只读执行控制与三级停单治理台账（按幂等键与规范载荷摘要聚合；筛选器与当前执行管理目标完全解耦）。
          </p>
        </div>
        <div className="subaccount-inline-actions">
          {!replay && open && (
            <button
              type="button"
              disabled={auditQuery.isFetching}
              onClick={() => void auditQuery.refetch()}
            >
              {auditQuery.isFetching ? '刷新中…' : '刷新台账'}
            </button>
          )}
          <button
            type="button"
            aria-expanded={open}
            onClick={() => setOpen((prev) => !prev)}
          >
            {open ? '收起审计台账' : '展开控制与停单审计台账'}
          </button>
        </div>
      </div>

      {open && (
        <div className="subaccount-form-grid">
          <div
            className="subaccount-filter-row"
            role="group"
            aria-label="控制审计台账筛选"
          >
            <label>
              实体账户过滤
              <select
                aria-label="审计实体账户过滤"
                value={accountFilter}
                onChange={(event) => {
                  setAccountFilter(event.currentTarget.value);
                  resetPagination();
                }}
              >
                <option value="">全部实体（含全局围栏）</option>
                {entities.map((entity) => (
                  <option key={entity.account_id} value={entity.account_id}>
                    {entity.account_id}
                  </option>
                ))}
              </select>
            </label>
            <label>
              虚拟子账户代号
              <input
                aria-label="审计虚拟子账户代号"
                type="text"
                placeholder="精确子账户 ID（留空不过滤）"
                value={subFilter}
                onChange={(event) => {
                  setSubFilter(event.currentTarget.value);
                  resetPagination();
                }}
              />
            </label>
            <label>
              控制动作过滤
              <select
                aria-label="审计控制动作过滤"
                value={actionFilter}
                onChange={(event) => {
                  setActionFilter(event.currentTarget.value);
                  resetPagination();
                }}
              >
                <option value="">全部控制动作</option>
                {Object.entries(ACTION_LABELS).map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <label>
              每页条数
              <select
                aria-label="审计每页条数"
                value={String(limit)}
                onChange={(event) => {
                  setLimit(Number(event.currentTarget.value));
                  resetPagination();
                }}
              >
                <option value="20">20</option>
                <option value="50">50</option>
                <option value="100">100</option>
              </select>
            </label>
          </div>

          {!replay && auditQuery.isPending ? (
            <p role="status">正在读取控制与停单审计台账…</p>
          ) : !replay && auditQuery.isError ? (
            <div className="subaccount-alert fault" role="alert">
              <p>
                审计台账读取失败：
                {auditQuery.error instanceof Error
                  ? auditQuery.error.message
                  : '服务暂不可用'}
              </p>
              <button type="button" onClick={() => void auditQuery.refetch()}>
                重试
              </button>
            </div>
          ) : page && page.items.length === 0 ? (
            <p role="status" className="subaccount-muted">
              当前筛选条件下暂无控制与停单审计记录。
            </p>
          ) : page ? (
            <>
              <div className="result-table-wrap">
                <table aria-label="子账户控制与停单审计表">
                  <thead>
                    <tr>
                      <th>审计序号</th>
                      <th>动作</th>
                      <th>目标账户 / 子账户</th>
                      <th>结果状态</th>
                      <th>HTTP / 错误码</th>
                      <th>幂等键 (Idempotency-Key)</th>
                      <th>请求摘要 (SHA-256)</th>
                      <th>发起时间</th>
                      <th>完成时间</th>
                    </tr>
                  </thead>
                  <tbody>
                    {page.items.map((item) => (
                      <tr key={item.audit_id}>
                        <td>
                          <code>#{item.audit_id}</code>
                        </td>
                        <td>{ACTION_LABELS[item.action] ?? item.action}</td>
                        <td>
                          <code>
                            {item.target_account_id || '全局围栏'}
                            {item.target_sub_account_id
                              ? ` / ${item.target_sub_account_id}`
                              : ''}
                          </code>
                        </td>
                        <td>
                          {OUTCOME_LABELS[item.outcome_status] ??
                            item.outcome_status}
                        </td>
                        <td>
                          <code>
                            {item.http_status ?? '—'}
                            {item.error_code ? ` · ${item.error_code}` : ''}
                          </code>
                        </td>
                        <td>
                          <code>{item.idempotency_key}</code>
                        </td>
                        <td>
                          <code title={item.request_sha256}>
                            {item.request_sha256.slice(0, 12)}…
                          </code>
                        </td>
                        <td>
                          <UtcTime value={item.created_at} />
                        </td>
                        <td>
                          {item.completed_at ? (
                            <UtcTime value={item.completed_at} />
                          ) : (
                            '待决'
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {(beforeStack.length > 0 ||
                (page.next_before !== null &&
                  page.next_before !== undefined)) && (
                <div className="subaccount-inline-actions">
                  {beforeStack.length > 0 && (
                    <button type="button" onClick={resetPagination}>
                      回到最新页
                    </button>
                  )}
                  {page.next_before !== null &&
                    page.next_before !== undefined && (
                      <button
                        type="button"
                        disabled={!replay && auditQuery.isFetching}
                        onClick={() => {
                          if (
                            page.next_before !== null &&
                            page.next_before !== undefined
                          ) {
                            setBeforeStack((prev) => [
                              ...prev,
                              page.next_before as number,
                            ]);
                          }
                        }}
                      >
                        更早记录（before #{page.next_before}）
                      </button>
                    )}
                </div>
              )}
            </>
          ) : null}
        </div>
      )}
    </section>
  );
}
