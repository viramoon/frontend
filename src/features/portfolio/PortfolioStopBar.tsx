import { useState } from 'react';
import type { EntityAccountView } from '../../api/generated/types.gen';
import { useStopOrders, useStopTarget } from '../../hooks/useStopOrders';
import { StopOrderNotices } from '../../components/StopOrderNotices';
import { formatFenceScopeLabel } from '../../domain/userFacingErrors';

export function PortfolioStopBar({
  entities,
  defaultAccountId,
  defaultSubAccountId,
  replay = false,
  onSettled,
}: {
  entities?: readonly EntityAccountView[];
  defaultAccountId?: string;
  defaultSubAccountId?: string;
  replay?: boolean;
  onSettled?: () => void;
}) {
  const {
    entity: entityInput,
    sub: subInput,
    selected: selectedEntityObj,
    setEntity: setEntityInput,
    setSub: setSubInput,
  } = useStopTarget(entities, defaultAccountId, defaultSubAccountId);
  const effectiveEntity = entityInput.trim();
  const effectiveSub = subInput.trim();
  const [allowCloseOnly, setAllowCloseOnly] = useState(true);
  const [reason, setReason] = useState('manual_risk_fence');
  const stop = useStopOrders({
    entity: effectiveEntity,
    sub: effectiveSub,
    reason: reason.trim() || 'manual_risk_fence',
    allowCloseOnly,
    replay,
    onSettled,
  });
  const lastReceipt = stop.receipt;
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
            disabled={stop.blocked('sub_account')}
            onClick={() => stop.fire('sub_account')}
          >
            按虚拟子账户停止新增委托
          </button>
          <button
            type="button"
            className="ac-stop-btn"
            disabled={stop.blocked('entity')}
            onClick={() => stop.fire('entity')}
          >
            按实体账户停止新增委托
          </button>
          <button
            type="button"
            className="ac-stop-btn ac-stop-global"
            disabled={stop.blocked('global')}
            onClick={() => stop.fire('global')}
          >
            全局停止新增委托
          </button>
        </div>
      </div>

      <details className="ac-stop-options">
        <summary>指定停单范围、仅平仓放行与解除围栏</summary>
        <div className="ac-filters">
          <label>
            实体账户别名
            {entities ? (
              <select
                aria-label="停单目标实体账户"
                value={effectiveEntity}
                onChange={(e) => {
                  setEntityInput(e.currentTarget.value);
                }}
              >
                {!effectiveEntity && (
                  <option value="">请重新选择实体账户</option>
                )}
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
            {entities ? (
              <select
                aria-label="停单目标虚拟子账户"
                value={effectiveSub}
                onChange={(e) => setSubInput(e.currentTarget.value)}
              >
                {!effectiveSub && <option value="">请重新选择子账户</option>}
                {selectedEntityObj?.sub_accounts.map((sub) => (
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
            允许减仓/平仓单
          </label>
          <button
            type="button"
            disabled={stop.blocked('global', 'clear')}
            onClick={() => stop.fire('global', 'clear')}
          >
            解除全局停单围栏
          </button>
        </div>
      </details>

      <StopOrderNotices control={stop} className="ac-alert" />
      {lastReceipt && (
        <div className="ac-stop-receipt" role="status">
          <div className="ac-row">
            <strong>
              围栏已{lastReceipt.fence.active ? '生效' : '解除'} · 范围{' '}
              {formatFenceScopeLabel(lastReceipt.fence.scope)} · 目标{' '}
              {lastReceipt.fence.account_id}
              {lastReceipt.fence.sub_account_id
                ? ` / ${lastReceipt.fence.sub_account_id}`
                : ''}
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
