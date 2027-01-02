import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import type { EntityAccountView } from '../../api/generated/types.gen';
import {
  readSubaccountAudit,
  type SubaccountAuditPage,
} from '../../api/subaccountsWeb';
import { UtcTime } from '../../components/OperationsStates';
import {
  formatErrorCodeLabel,
  formatUserFacingError,
} from '../../domain/userFacingErrors';
import { syntheticSubaccountAuditPage } from './subaccountSyntheticData';

const ACTION_LABELS: Record<string, string> = {
  allocate: '本金分配',
  bind_dry_run: '绑定预检',
  bind: '保存绑定',
  set_execution_mode: '切换委托模式',
  strategy_switch: '安全策略切换',
  stop_new_orders: '停止新增委托',
};

const OUTCOME_LABELS: Record<string, string> = {
  intent: '已提交待确认',
  succeeded: '已生效',
  rejected: '已拒绝',
  timeout_unknown: '超时待核实',
  reconciled: '已对账结清',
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
  const [beforeStack, setBeforeStack] = useState<string[]>([]);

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
      className="ac-panel"
      aria-labelledby="subaccount-audit-ledger-heading"
    >
      <div className="ac-row">
        <div>
          <h2 id="subaccount-audit-ledger-heading">交易控制与停单记录</h2>
        </div>
        <div className="ac-row">
          {!replay && open && (
            <button
              type="button"
              disabled={auditQuery.isFetching}
              onClick={() => void auditQuery.refetch()}
            >
              {auditQuery.isFetching ? '刷新中…' : '刷新记录'}
            </button>
          )}
          <button
            type="button"
            aria-expanded={open}
            onClick={() => setOpen((prev) => !prev)}
          >
            {open ? '收起记录' : '展开交易控制与停单记录'}
          </button>
        </div>
      </div>

      {open && (
        <div className="ac-audit-grid">
          <div className="ac-filters" role="group" aria-label="筛选记录">
            <label>
              实体账户
              <select
                aria-label="筛选实体账户"
                value={accountFilter}
                onChange={(event) => {
                  setAccountFilter(event.currentTarget.value);
                  resetPagination();
                }}
              >
                <option value="">全部账户（含全局停单）</option>
                {entities.map((entity) => (
                  <option key={entity.account_id} value={entity.account_id}>
                    {entity.account_id}
                  </option>
                ))}
              </select>
            </label>
            <label>
              虚拟子账户
              <input
                aria-label="筛选虚拟子账户"
                type="text"
                placeholder="输入子账户名称"
                value={subFilter}
                onChange={(event) => {
                  setSubFilter(event.currentTarget.value);
                  resetPagination();
                }}
              />
            </label>
            <label>
              操作类型
              <select
                aria-label="筛选操作类型"
                value={actionFilter}
                onChange={(event) => {
                  setActionFilter(event.currentTarget.value);
                  resetPagination();
                }}
              >
                <option value="">全部操作</option>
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
                aria-label="记录每页条数"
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
          <p className="ac-muted">筛选只影响显示</p>

          {!replay && auditQuery.isPending ? (
            <p role="status">正在读取交易控制与停单记录…</p>
          ) : !replay && auditQuery.isError ? (
            <div className="ac-alert" role="alert">
              <p>
                {formatUserFacingError(auditQuery.error, {
                  fallback: '记录读取失败，请刷新状态后重试。',
                })}
              </p>
              <button type="button" onClick={() => void auditQuery.refetch()}>
                重试
              </button>
            </div>
          ) : page && page.items.length === 0 ? (
            <p role="status" className="ac-muted">
              当前筛选条件下暂无记录。
            </p>
          ) : page ? (
            <>
              <div className="result-table-wrap">
                <table aria-label="交易控制与停单记录表">
                  <thead>
                    <tr>
                      <th>记录编号</th>
                      <th>操作</th>
                      <th>目标账户 / 子账户</th>
                      <th>结果</th>
                      <th>说明</th>
                      <th>发起时间</th>
                      <th>完成时间</th>
                    </tr>
                  </thead>
                  <tbody>
                    {page.items.map((item) => {
                      const note = item.error_code
                        ? formatErrorCodeLabel(item.error_code)
                        : item.outcome_status === 'timeout_unknown'
                          ? '请核对最新账户状态'
                          : '—';
                      return (
                        <tr key={item.audit_id}>
                          <td>
                            <code>#{item.audit_id}</code>
                          </td>
                          <td>{ACTION_LABELS[item.action] ?? '其他操作'}</td>
                          <td>
                            <code>
                              {item.target_account_id || '全局停单'}
                              {item.target_sub_account_id
                                ? ` / ${item.target_sub_account_id}`
                                : ''}
                            </code>
                          </td>
                          <td>
                            <span
                              className="ac-audit-outcome-pill"
                              data-outcome={item.outcome_status}
                            >
                              {OUTCOME_LABELS[item.outcome_status] ?? '待核实'}
                            </span>
                          </td>
                          <td>{note}</td>
                          <td>
                            <UtcTime value={item.created_at} />
                          </td>
                          <td>
                            {item.completed_at ? (
                              <UtcTime value={item.completed_at} />
                            ) : (
                              '处理中'
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <details className="ac-muted">
                <summary>查看追踪编号</summary>
                <ul>
                  {page.items.map((item) => (
                    <li key={item.audit_id}>
                      记录 #{item.audit_id} · 追踪编号{' '}
                      <code>{item.idempotency_key}</code>
                    </li>
                  ))}
                </ul>
              </details>

              {(beforeStack.length > 0 ||
                (page.next_before !== null &&
                  page.next_before !== undefined)) && (
                <div className="ac-row ac-audit-actions">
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
                          const next = page.next_before;
                          if (next) setBeforeStack((prev) => [...prev, next]);
                        }}
                      >
                        查看更早记录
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
