import {
  boundStrategy,
  currentReceipt,
  executionReason,
  nanoTime,
  receiptStatuses as statusNames,
  type AccountStrategies,
  type AccountStrategyReceipt,
} from '../../domain/accountStrategies';
import {
  executionModeLabel,
  type DomainEntityAccount,
} from '../../domain/subaccountAttribution';

import './account-strategies.css';

function Time({ ns }: { ns: string }) {
  const iso = nanoTime(ns);
  return (
    <time dateTime={iso} title={ns}>
      {iso.replace('T', ' ')}
    </time>
  );
}

function Order({ order }: { order: AccountStrategyReceipt['last_order'] }) {
  if (!order) return <>暂无记录</>;
  return (
    <>
      <strong>{statusNames[order.status]}</strong>
      <div>
        {order.side === 'buy' ? '买入' : '卖出'} · 成交 {order.filled} /{' '}
        {order.requested} 股
      </div>
      <Time ns={order.at_ns} />
    </>
  );
}

function Receipt({
  item,
  asOf,
}: {
  item: AccountStrategyReceipt;
  asOf: number;
}) {
  const at = Number(BigInt(item.at_ns) / 1_000_000n);
  const stale = asOf - at > 60_000 || at - asOf > 60_000;
  const reason = item.reason;
  return (
    <>
      <td data-freshness={stale ? 'stale' : 'live'}>
        <div className="ac-receipt-status-line">
          <span
            className="ac-receipt-fresh-dot"
            data-state={stale ? 'stale' : 'live'}
            aria-hidden="true"
          />
          <strong className="ac-receipt-status" data-status={item.status}>
            {statusNames[item.status]}
          </strong>
        </div>
        {reason && (
          <div className="ac-receipt-reason">
            {executionReason(reason)} · <code>{reason}</code>
          </div>
        )}
        {!reason &&
          (item.status === 'blocked' ||
            item.status === 'reconcile_required') && (
            <div className="ac-receipt-reason">原因未知，请核对主机记录。</div>
          )}
        <div>
          <Time ns={item.at_ns} />
        </div>
        {stale && (
          <>
            <span className="ac-badge" data-state="stale">
              回执时间异常或已过期
            </span>
            <div>仅供历史核对。</div>
          </>
        )}
      </td>
      <td>
        {item.instrument ?? '—'}
        {item.inputs.length > 0 && (
          <div className="ac-muted">依赖 {item.inputs.join('、')}</div>
        )}
        {item.signal_ns && (
          <div>
            信号 <Time ns={item.signal_ns} />
          </div>
        )}
      </td>
      <td className="ac-amount">
        <span className="ac-position-capsule">
          {item.held ?? '—'} / {item.target ?? '—'} 股
        </span>
        <div className="ac-stop-price">止损 {item.stop_price ?? '—'}</div>
      </td>
      <td>
        <Order order={item.last_order} />
      </td>
    </>
  );
}

export function AccountStrategyReceipts({
  entities,
  catalog,
  asOf,
  failed,
  refresh,
}: {
  entities: DomainEntityAccount[];
  catalog?: AccountStrategies;
  asOf: number;
  failed: boolean;
  refresh: () => void;
}) {
  const rows = entities.flatMap((entity) =>
    entity.sub_accounts.flatMap((sub) => {
      if (
        !sub.strategy_version_ref ||
        !sub.strategy_digest ||
        !['paper', 'live'].includes(entity.environment)
      )
        return [];
      const item = currentReceipt(catalog, entity, sub);
      const strategy = boundStrategy(catalog, sub);
      return [
        <tr
          key={[entity.environment, entity.account_id, sub.sub_account_id].join(
            '/',
          )}
          data-env={entity.environment}
        >
          <th scope="row" data-env={entity.environment}>
            <span className="ac-channel-head">
              <span className="ac-channel-tag" data-env={entity.environment}>
                {entity.environment === 'live' ? 'Live' : 'Paper'}
              </span>{' '}
              · {entity.account_id} / {sub.sub_account_id}
            </span>
            <div className="ac-muted" title={sub.strategy_digest}>
              {sub.strategy_version_ref} · rev {sub.binding_revision} ·{' '}
              {sub.strategy_digest.slice(0, 12)}
            </div>
            <div className="ac-muted">
              实体 ·{' '}
              {executionModeLabel(
                entity.execution_mode,
                entity.execution_enabled,
              )}
              {' / '}子账户 ·{' '}
              {executionModeLabel(sub.execution_mode, sub.execution_enabled)}
            </div>
            {strategy ? (
              <details>
                <summary>
                  {strategy.title} · {strategy.frequency}
                </summary>
                <div>
                  标的 {strategy.instrument} · 依赖 {strategy.inputs.join('、')}
                </div>
                <div>
                  持有期{' '}
                  {strategy.holding_bars === null
                    ? '按策略动态决定'
                    : strategy.holding_bars +
                      (strategy.frequency === '1m' ? ' 根分钟线' : ' 根日线')}
                </div>
                <code>{strategy.strategy_digest}</code>
              </details>
            ) : (
              <div>当前绑定不在已审核目录中，不能开启委托。</div>
            )}
          </th>
          {item ? (
            <Receipt item={item} asOf={asOf} />
          ) : (
            <td colSpan={4}>当前绑定暂无匹配回执</td>
          )}
        </tr>,
      ];
    }),
  );
  return (
    <section
      className="ac-panel ac-execution-receipts"
      aria-label="账户策略回执"
    >
      <div className="ac-row">
        <h3>账户策略回执</h3>
        <button type="button" onClick={refresh}>
          刷新回执
        </button>
      </div>
      <p className="ac-muted">
        时间均为
        UTC。每次计算与最近已结委托分别记录。当前持仓以账本为准，发单须同时具备主机许可和父子账户开关。
      </p>
      {failed ? (
        <p role="status">
          账户策略回执暂不可用，无法核验候选。请核对配置及访问权限后刷新。
        </p>
      ) : !catalog ? (
        <p>正在读取回执…</p>
      ) : !rows.length ? (
        <p>暂无已绑定的账户策略。</p>
      ) : (
        <div
          className="ac-scroll"
          role="region"
          aria-label="当前绑定的执行结果"
          tabIndex={0}
        >
          <table>
            <thead>
              <tr>
                <th scope="col">通道与绑定</th>
                <th scope="col">本轮状态与时间</th>
                <th scope="col">标的与输入</th>
                <th scope="col">持仓 / 目标</th>
                <th scope="col">最近已结委托</th>
              </tr>
            </thead>
            <tbody>{rows}</tbody>
          </table>
        </div>
      )}
    </section>
  );
}
