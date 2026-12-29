import type {
  AccountStrategyCatalog,
  AccountStrategyReceipt,
  AccountStrategyStatus,
  EntityAccountView,
} from '../../api/generated/types.gen';
import { Stamp } from './AccountUI';

const statusNames: Record<AccountStrategyStatus, string> = {
  disabled: '已停用',
  signal_only: '仅运行信号',
  waiting: '等待信号',
  holding: '持仓中',
  submitted: '已提交',
  filled: '全部成交',
  partially_filled_cancelled: '部分成交，余单已撤',
  cancelled: '零成交，已撤单',
  blocked: '已阻断',
  reconcile_required: '待对账',
};

const reasons: Record<string, string> = {
  authorization_required: '需主机授权',
  expired: '授权或信号已过期',
  approval_required: '需核准策略版本',
  binding_changed: '绑定已变更',
  stop_loss: '触发止损',
  holding_period: '持有期结束',
  commission_over_reserve: '实际佣金超过预留',
  reconcile_required: '核对券商流水后再操作',
  stale_input: '输入已过期',
  stale_quote: '报价已过期',
  waiting_for_bar: '等待完整行情',
  pre_switch_or_replayed_signal_timestamp: '旧信号不重发',
};

function milliseconds(ns: string) {
  return Number(BigInt(ns) / 1_000_000n);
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
      <Stamp at={milliseconds(order.at_ns)} />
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
  const at = milliseconds(item.at_ns);
  const stale = asOf - at > 60_000 || at - asOf > 60_000;
  const reason =
    item.reason &&
    item.reason !== item.status &&
    item.reason !== 'ioc_remainder_cancelled'
      ? item.reason
      : null;
  return (
    <>
      <td>
        <strong>{statusNames[item.status]}</strong>
        {reason && <div>{reasons[reason] ?? reason}</div>}
        <div>
          <Stamp at={at} />
        </div>
        {stale && (
          <span className="ac-badge" data-state="stale">
            回执时间异常或已过期
          </span>
        )}
      </td>
      <td>
        {item.instrument ?? '—'}
        {item.inputs.length > 0 && (
          <div className="ac-muted">依赖 {item.inputs.join('、')}</div>
        )}
        {item.signal_ns && (
          <div>
            信号 <Stamp at={milliseconds(item.signal_ns)} />
          </div>
        )}
      </td>
      <td className="ac-amount">
        {item.held ?? '—'} / {item.target ?? '—'} 股
        <div>止损 {item.stop_price ?? '—'}</div>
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
  entities: EntityAccountView[];
  catalog?: AccountStrategyCatalog;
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
      const item = catalog?.receipts.find(
        (r) =>
          r.channel === entity.environment &&
          r.account_id === entity.account_id &&
          r.sub_account_id === sub.sub_account_id &&
          r.binding_revision === sub.binding_revision &&
          r.strategy_digest === sub.strategy_digest &&
          r.strategy_id + '@v' + r.strategy_version ===
            sub.strategy_version_ref,
      );
      return [
        <tr
          key={[entity.environment, entity.account_id, sub.sub_account_id].join(
            '/',
          )}
        >
          <th scope="row">
            {entity.environment === 'live' ? 'Live' : 'Paper'} ·{' '}
            {entity.account_id} / {sub.sub_account_id}
            <div className="ac-muted" title={sub.strategy_digest}>
              {sub.strategy_version_ref} · rev {sub.binding_revision} ·{' '}
              {sub.strategy_digest.slice(0, 12)}
            </div>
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
    <section className="ac-panel" aria-label="账户策略回执">
      <div className="ac-row">
        <h3>账户策略回执</h3>
        <button type="button" onClick={refresh}>
          刷新回执
        </button>
      </div>
      <p className="ac-muted">
        时间均为 UTC。快照仅说明上次计算结果，执行权限以主机授权和账户开关为准。
      </p>
      {failed ? (
        <p role="status">账户策略回执暂不可用，请核对实验室配置及访问权限。</p>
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
