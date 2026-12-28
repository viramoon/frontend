import { useState } from 'react';
import type {
  EntityAccountView,
  GatewayStopNewOrdersRequest,
  StopNewOrdersResponse,
} from '../../api/generated/types.gen';
import {
  createSubaccountIdempotencyKey,
  normalizeSubaccountError,
  readSubaccountOverview,
  submitStopNewOrders,
  type SubaccountControlError,
} from '../../api/subaccountsWeb';

type PendingStopRetry = {
  body: GatewayStopNewOrdersRequest;
  idempotencyKey: string;
  error: SubaccountControlError;
  readVerified: boolean;
};

export function PortfolioStopBar({
  entities = [],
  defaultAccountId = '',
  defaultSubAccountId = '',
  replay = false,
  onSettled,
}: {
  entities?: readonly EntityAccountView[];
  defaultAccountId?: string;
  defaultSubAccountId?: string;
  replay?: boolean;
  onSettled?: () => void;
}) {
  const [entityInput, setEntityInput] = useState(defaultAccountId);
  const [subInput, setSubInput] = useState(defaultSubAccountId);
  const [allowCloseOnly, setAllowCloseOnly] = useState(true);
  const [reason, setReason] = useState('manual_risk_fence');
  const [busyScope, setBusyScope] = useState<string | null>(null);
  const [lastReceipt, setLastReceipt] = useState<StopNewOrdersResponse | null>(
    null,
  );
  const [error, setError] = useState<SubaccountControlError | null>(null);
  const [pendingRetry, setPendingRetry] = useState<PendingStopRetry | null>(
    null,
  );
  const [verifying, setVerifying] = useState(false);

  const effectiveEntity =
    entityInput.trim() || defaultAccountId || entities[0]?.account_id || '';
  const selectedEntityObj = entities.find(
    (e) => e.account_id === effectiveEntity,
  );
  const effectiveSub =
    subInput.trim() || selectedEntityObj?.sub_accounts[0]?.sub_account_id || '';

  async function fireStop(
    scope: 'sub_account' | 'entity' | 'global',
    action: 'trigger' | 'clear' = 'trigger',
    retry?: NonNullable<typeof pendingRetry>,
  ) {
    setError(null);
    if (!retry && scope === 'entity' && !effectiveEntity) {
      setError(
        normalizeSubaccountError(new Error('invalid'), {
          targetAccountId: undefined,
        }),
      );
      return;
    }
    if (
      !retry &&
      scope === 'sub_account' &&
      (!effectiveEntity || !effectiveSub)
    ) {
      setError(
        normalizeSubaccountError(new Error('invalid'), {
          targetAccountId: effectiveEntity || undefined,
        }),
      );
      return;
    }
    const body: GatewayStopNewOrdersRequest = retry?.body ?? {
      scope,
      action,
      allow_close_only: allowCloseOnly,
      operator: 'web_admin',
      reason: reason.trim() || 'manual_risk_fence',
      account_id: scope === 'global' ? null : effectiveEntity,
      sub_account_id: scope === 'sub_account' ? effectiveSub : null,
    };

    if (replay) {
      setLastReceipt({
        fence: {
          scope,
          account_id: body.account_id ?? '*',
          sub_account_id: body.sub_account_id ?? '*',
          active: action === 'trigger',
          allow_close_only: allowCloseOnly,
          operator: 'web_admin',
          reason: body.reason,
          triggered_at_ns: 1_798_286_400_000_000_000,
        },
        in_flight_open_orders: [],
        remaining_positions: {},
      });
      return;
    }

    const key =
      retry?.idempotencyKey ?? createSubaccountIdempotencyKey(`stop-${scope}`);
    setBusyScope(`${action}-${scope}`);
    try {
      const receipt = await submitStopNewOrders(body, key);
      setLastReceipt(receipt);
      setPendingRetry(null);
      onSettled?.();
    } catch (err) {
      const norm = normalizeSubaccountError(err, {
        idempotencyKey: key,
        targetAccountId: body.account_id ?? undefined,
      });
      setError(norm);
      if (norm.isTimeoutReadBeforeRetry) {
        setPendingRetry({
          body,
          idempotencyKey: key,
          error: norm,
          readVerified: false,
        });
      }
    } finally {
      setBusyScope(null);
    }
  }

  async function verifyBeforeRetry() {
    if (!pendingRetry) return;
    setVerifying(true);
    try {
      await readSubaccountOverview();
      setPendingRetry((current) =>
        current === pendingRetry
          ? { ...pendingRetry, readVerified: true }
          : current,
      );
      onSettled?.();
    } catch (err) {
      setError(normalizeSubaccountError(err));
    } finally {
      setVerifying(false);
    }
  }

  const remainingEntries = lastReceipt
    ? Object.entries(lastReceipt.remaining_positions).flatMap(
        ([holder, positions]) =>
          Object.entries(positions).map(([sym, qty]) => ({
            holder,
            sym,
            qty,
          })),
      )
    : [];

  return (
    <section className="ac-panel ac-stop-bar" aria-label="三级一键停止新增委托">
      <div className="ac-row">
        <div>
          <strong>三级一键停止新增委托</strong>
          <span className="ac-muted">
            {' '}
            · 停止新增委托 ≠
            撤单或平仓（在途未结订单与既有持仓不会自动撤销或强平）
          </span>
        </div>
        <div className="ac-row ac-stop-actions">
          <button
            type="button"
            className="ac-stop-btn"
            disabled={busyScope !== null || !effectiveEntity || !effectiveSub}
            onClick={() => void fireStop('sub_account', 'trigger')}
          >
            {busyScope === 'trigger-sub_account'
              ? '停单提交中…'
              : '按虚拟子账户停止新增委托'}
          </button>
          <button
            type="button"
            className="ac-stop-btn"
            disabled={busyScope !== null || !effectiveEntity}
            onClick={() => void fireStop('entity', 'trigger')}
          >
            {busyScope === 'trigger-entity'
              ? '停单提交中…'
              : '按实体账户停止新增委托'}
          </button>
          <button
            type="button"
            className="ac-stop-btn ac-stop-global"
            disabled={busyScope !== null}
            onClick={() => void fireStop('global', 'trigger')}
          >
            {busyScope === 'trigger-global'
              ? '全局停单中…'
              : '全局停止新增委托'}
          </button>
        </div>
      </div>

      <details className="ac-stop-options">
        <summary>指定停单范围、仅平仓放行与解除围栏</summary>
        <div className="ac-filters">
          <label>
            实体账户别名
            {entities.length > 0 ? (
              <select
                aria-label="停单目标实体账户"
                value={effectiveEntity}
                onChange={(e) => {
                  setEntityInput(e.currentTarget.value);
                  setSubInput('');
                }}
              >
                {entities.map((ent) => (
                  <option key={ent.account_id} value={ent.account_id}>
                    {ent.account_id} ({ent.environment.toUpperCase()})
                  </option>
                ))}
              </select>
            ) : (
              <input
                aria-label="停单目标实体账户"
                value={entityInput}
                onChange={(e) => setEntityInput(e.currentTarget.value)}
                placeholder="如 paper-core"
              />
            )}
          </label>
          <label>
            虚拟子账户别名
            {selectedEntityObj && selectedEntityObj.sub_accounts.length > 0 ? (
              <select
                aria-label="停单目标虚拟子账户"
                value={effectiveSub}
                onChange={(e) => setSubInput(e.currentTarget.value)}
              >
                {selectedEntityObj.sub_accounts.map((sub) => (
                  <option key={sub.sub_account_id} value={sub.sub_account_id}>
                    {sub.sub_account_id}
                  </option>
                ))}
              </select>
            ) : (
              <input
                aria-label="停单目标虚拟子账户"
                value={subInput}
                onChange={(e) => setSubInput(e.currentTarget.value)}
                placeholder="如 alpha-intraday"
              />
            )}
          </label>
          <label>
            停单原因备注
            <input
              aria-label="停单原因备注"
              value={reason}
              maxLength={79}
              onChange={(e) => setReason(e.currentTarget.value)}
            />
          </label>
          <label className="ac-check-inline">
            <input
              type="checkbox"
              checked={allowCloseOnly}
              onChange={(e) => setAllowCloseOnly(e.currentTarget.checked)}
            />
            允许减仓/平仓单（allow_close_only）
          </label>
          <button
            type="button"
            disabled={busyScope !== null}
            onClick={() => void fireStop('global', 'clear')}
          >
            解除全局停单围栏
          </button>
        </div>
      </details>

      {pendingRetry ? (
        <div className="ac-alert" role="alert">
          <strong>504 超时待核实（先回读再同键重试）</strong>
          <p>{pendingRetry.error.message}</p>
          <p>
            原停单范围 {pendingRetry.body.account_id ?? '全局'}{' '}
            {pendingRetry.body.sub_account_id ?? ''} ·{' '}
            {pendingRetry.body.allow_close_only
              ? '允许减仓平仓'
              : '禁止一切新单'}
          </p>
          <p>
            原幂等键：<code>{pendingRetry.idempotencyKey}</code>
          </p>
          <div className="ac-row">
            <button
              type="button"
              disabled={verifying}
              onClick={() => void verifyBeforeRetry()}
            >
              {verifying ? '回读核实中…' : '1. 先回读核实当前状态'}
            </button>
            <button
              type="button"
              className="ac-primary"
              disabled={!pendingRetry.readVerified || busyScope !== null}
              onClick={() =>
                void fireStop(
                  pendingRetry.body.scope as
                    | 'sub_account'
                    | 'entity'
                    | 'global',
                  (pendingRetry.body.action as 'trigger' | 'clear') ??
                    'trigger',
                  pendingRetry,
                )
              }
            >
              2. 以原幂等键对账重试
            </button>
            <button type="button" onClick={() => setPendingRetry(null)}>
              关闭挂起提示
            </button>
          </div>
        </div>
      ) : (
        error && (
          <div className="ac-alert" role="alert">
            {error.message}
          </div>
        )
      )}

      {lastReceipt && (
        <div className="ac-stop-receipt" role="status">
          <div className="ac-row">
            <strong>
              围栏已{lastReceipt.fence.active ? '生效' : '解除'} · 层级{' '}
              {lastReceipt.fence.scope} · 目标 {lastReceipt.fence.account_id} /{' '}
              {lastReceipt.fence.sub_account_id}
            </strong>
            <span className="ac-unit">
              {lastReceipt.fence.allow_close_only
                ? '仅放行平仓减仓'
                : '禁止一切新单'}
            </span>
          </div>
          <p className="ac-muted">
            重要提示：停止新增委托仅阻断后续新发委托，下方仍在途未结委托（
            {lastReceipt.in_flight_open_orders.length} 笔）与残余持仓（
            {remainingEntries.length} 项）仍保持原状，需人工核对是否撤单或平仓。
          </p>
          <div className="ac-strip">
            <div>
              <strong>
                当前在途未结订单（{lastReceipt.in_flight_open_orders.length}）
              </strong>
              {lastReceipt.in_flight_open_orders.length === 0 ? (
                <p className="ac-muted">无在途未结订单</p>
              ) : (
                <ul>
                  {lastReceipt.in_flight_open_orders.map((ord) => (
                    <li key={ord.tracking_id}>
                      <code>{ord.tracking_id}</code> · {ord.account_id}/
                      {ord.sub_account_id} · {ord.side} {ord.quantity}{' '}
                      {ord.symbol} @ {ord.limit_price}（已成{' '}
                      {ord.filled_quantity}，预留 {ord.reserved_cash}）
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <div>
              <strong>当前残余持仓（{remainingEntries.length}）</strong>
              {remainingEntries.length === 0 ? (
                <p className="ac-muted">无残余持仓</p>
              ) : (
                <ul>
                  {remainingEntries.map((item) => (
                    <li key={`${item.holder}-${item.sym}`}>
                      {item.holder} · {item.sym}：数量 {item.qty}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
