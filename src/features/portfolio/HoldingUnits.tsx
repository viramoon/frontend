import type {
  AccountHolding,
  VirtualSubAccountView,
} from '../../api/generated/types.gen';
import { decimalMultiply, fixedDecimal, fixedText } from '../../domain/decimal';
import { Amount, assets } from './AccountUI';
import './account-strategies.css';

export function quantityUnit(asset: string, declared?: string | null) {
  const shares = asset === 'stock' || asset === 'etf';
  const contracts = ['future', 'option', 'fop'].includes(asset);
  if (
    declared != null &&
    declared !== (shares ? 'share' : contracts ? 'contract' : null)
  )
    return '未知';
  if (shares) return '股';
  if (asset === 'future') return '手';
  if (contracts) return '张';
  return '原单位';
}

// Do not multiply the provider's market value, P&L, cost or margin. A local
// quote amount can only be calculated from native quantity and a unit mark.
export function quoteValue(
  row: Pick<AccountHolding, 'asset' | 'quantity' | 'multiplier' | 'mark'>,
) {
  const unit = quantityUnit(row.asset);
  if (unit === '原单位' || !row.mark) return null;
  const q = fixedDecimal(row.quantity),
    p = fixedDecimal(row.mark),
    m = fixedDecimal(row.multiplier);
  if (
    !q ||
    !p ||
    !m ||
    m.units <= 0n ||
    (unit === '股' && m.units !== 10n ** BigInt(m.places)) ||
    (unit !== '股' && q.units % 10n ** BigInt(q.places) !== 0n)
  )
    return null;
  return fixedText(decimalMultiply(decimalMultiply(q, p), m), true);
}

export function amountBasis(asset: string) {
  switch (asset) {
    case 'stock':
    case 'etf':
      return '持仓市值';
    case 'future':
      return '报价金额';
    case 'option':
    case 'fop':
      return '权利金市值';
    default:
      return '口径未知';
  }
}

export function SubaccountHoldings({
  accounts,
}: {
  accounts: readonly Pick<
    VirtualSubAccountView,
    'sub_account_id' | 'positions'
  >[];
}) {
  const rows = accounts.flatMap((a) =>
    a.positions.map((h) => ({ sub: a.sub_account_id, h })),
  );
  if (!rows.length) return null;
  return (
    <details>
      <summary>子账户持仓与数量单位 · {rows.length} 项</summary>
      <p className="ac-muted">
        按原币展示。期货报价金额不计入现金权益，期权权利金不等于标的名义。无逐仓证据时不分摊账户保证金。
      </p>
      <div
        className="ac-scroll"
        tabIndex={0}
        role="region"
        aria-label="子账户原币持仓"
      >
        <table>
          <thead>
            <tr>
              {[
                '子账户',
                '实际标的',
                '资产',
                '带方向数量',
                '乘数',
                '原币',
                '估价',
                '报价金额及口径',
                '权益市值',
                '未实现',
                '逐仓保证金',
              ].map((label) => (
                <th key={label} scope="col">
                  {label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map(({ sub, h }) => (
              <tr key={[sub, h.symbol, h.asset, h.currency].join('|')}>
                <th scope="row">{sub}</th>
                <td>{h.symbol}</td>
                <td>{assets[h.asset] ?? h.asset}</td>
                <td>
                  <Amount
                    value={h.quantity}
                    unit={quantityUnit(h.asset, h.quantity_unit)}
                    exact
                  />
                </td>
                <td>
                  <Amount value={h.multiplier} exact />
                </td>
                <td>{h.currency}</td>
                <td>
                  <Amount value={h.mark_price} exact />
                </td>
                <td>
                  <Amount value={h.mark_amount} exact />{' '}
                  <small className="ac-basis-pill" data-asset={h.asset}>
                    {amountBasis(h.asset)}
                  </small>
                </td>
                <td>
                  <Amount
                    value={
                      ['future', 'fop'].includes(h.asset)
                        ? null
                        : h.market_value
                    }
                    emptyTitle={
                      ['future', 'fop'].includes(h.asset)
                        ? '期货与期货期权报价金额不计入现金权益市值'
                        : '数据不可用'
                    }
                    exact
                  />
                </td>
                <td>
                  <Amount value={h.unrealized_pnl} exact tone />
                </td>
                <td>未提供</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}
