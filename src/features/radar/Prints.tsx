import { Fragment, useState, type CSSProperties } from 'react';
import type { RadarAlert } from '../../api/generated/types.gen';
import { SymbolBadge } from '../../components/SymbolBadge';
import { decimalBarPercent, maxDecimalMagnitude } from '../../domain/decimal';
import { exact, instant, kinds, sides, tone, type RadarLink } from './model';
import { InterestLink, ScrollTable, SymbolLink } from './Common';

// Only quantize the final screen position. Preserve exact source prices.
export function quoteMarker({
  bid,
  ask,
  price,
}: Pick<RadarAlert, 'bid' | 'ask' | 'price'>) {
  if (!bid || !ask) return null;
  const parts = [bid, ask, price].map((s) => s.split('.'));
  const places = Math.max(...parts.map(([, f]) => f?.length ?? 0));
  const [b, a, p] = parts.map(([i, f = '']) =>
    BigInt(i + f.padEnd(places, '0')),
  );
  if (b >= a || p < b || p > a) return null;
  return String(((p - b) * 10000n) / (a - b));
}
function Quote({ alert: a }: { alert: RadarAlert }) {
  const marker = quoteMarker(a);
  return (
    <div className="rd-book">
      <div>
        <span>{exact(a.bid)}</span>
        <span>{exact(a.ask)}</span>
      </div>
      {marker != null ? (
        <div className="rd-track" aria-hidden="true">
          <i style={{ left: 'calc(' + marker + ' * 0.01%)' }} />
        </div>
      ) : (
        <small>{a.bid ? '报价区间外' : '无有效报价'}</small>
      )}
    </div>
  );
}
export function Prints({
  rows,
  link,
}: {
  rows: RadarAlert[];
  link: RadarLink;
}) {
  const [detail, setDetail] = useState('');
  const peakPremium = maxDecimalMagnitude(
    rows.map((a) => a.cluster_premium ?? a.premium_estimate),
  );
  const buyCount = rows.filter((a) => a.taker === 'buy').length;
  const sellCount = rows.filter((a) => a.taker === 'sell').length;
  const clusterCount = rows.filter((a) => Boolean(a.cluster_premium)).length;
  return (
    <>
      {rows.length > 0 && (
        <div className="rd-prints-digest" aria-hidden="true">
          <span>本页 {rows.length} 笔</span>
          <span className="rd-up">主动买 {buyCount}</span>
          <span className="rd-down">主动卖 {sellCount}</span>
          {clusterCount > 0 && <span>跨场簇 {clusterCount}</span>}
        </div>
      )}
      <ScrollTable label="大单成交明细" variant="prints">
        <thead>
          <tr>
            <th>时间 · ET</th>
            <th>标的</th>
            <th>合约 · 点此看 OI</th>
            <th>类型 / 方向</th>
            <th>张数</th>
            <th>成交价</th>
            <th>买一 / 卖一</th>
            <th>估算权利金 · USD</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((a) => {
            const key = [
              a.session,
              a.root,
              a.expiry,
              a.strike,
              a.right,
              a.ms,
              a.exchange,
              a.sequence,
              a.condition,
            ].join('/');
            const open = detail === key;
            const rawPrem = a.cluster_premium ?? a.premium_estimate;
            const premPct = decimalBarPercent(rawPrem, peakPremium);
            return (
              <Fragment key={key}>
                <tr className={open ? 'rd-selected' : ''}>
                  <th scope="row">
                    <button
                      type="button"
                      aria-expanded={open}
                      className="rd-expand"
                      onClick={() => setDetail(open ? '' : key)}
                    >
                      {open ? '▾ ' : '▸ '}
                      {instant(a.ms, true)}
                    </button>
                  </th>
                  <td>
                    <SymbolLink link={link} symbol={a.symbol} />
                  </td>
                  <td>
                    <InterestLink
                      link={link}
                      root={a.root}
                      expiry={a.expiry}
                      day={a.session}
                    >
                      {a.root} {exact(a.strike)}{' '}
                      <b className={a.right === 'C' ? 'rd-blue' : 'rd-gold'}>
                        {a.right}
                      </b>
                      <small className="rd-sub">{a.expiry} ↗</small>
                    </InterestLink>
                  </td>
                  <td>
                    {kinds[a.kind]}
                    <small
                      className={
                        'rd-sub ' +
                        (a.taker === 'buy'
                          ? 'rd-up'
                          : a.taker === 'sell'
                            ? 'rd-down'
                            : '')
                      }
                    >
                      {sides[a.taker]}
                    </small>
                  </td>
                  <td>
                    <span className="rd-narrow">张数 </span>
                    {exact(a.contracts)}
                  </td>
                  <td>
                    <span className="rd-narrow">成交 </span>
                    {exact(a.price)}
                  </td>
                  <td>
                    <span className="rd-narrow rd-book-label">买一 / 卖一</span>
                    <Quote alert={a} />
                  </td>
                  <td
                    className="rd-bright"
                    data-prem-bar={premPct > 0 ? 'true' : undefined}
                    style={
                      premPct > 0
                        ? ({ '--bar-pct': `${premPct}%` } as CSSProperties)
                        : undefined
                    }
                  >
                    <span className="rd-narrow">$</span>
                    {exact(rawPrem)}
                    <small className="rd-sub">
                      {a.cluster_premium ? '跨场合计' : '单笔'}
                    </small>
                  </td>
                </tr>
                {open && (
                  <tr className="rd-extra">
                    <td colSpan={8}>
                      <div className="rd-pad rd-inline">
                        <SymbolBadge instrument={a.symbol} />
                        <span>
                          报价年龄{' '}
                          {a.quote_age_ms == null
                            ? '—'
                            : exact(a.quote_age_ms) + ' ms'}
                        </span>
                        <span>单笔估算 {exact(a.premium_estimate)} USD</span>
                        <span>
                          假设做市商为对侧{' '}
                          <b className={tone(a.inferred_dealer_change)}>
                            {exact(a.inferred_dealer_change, true)}
                          </b>{' '}
                          张
                        </span>
                        <span>
                          场所 {a.exchange} · 条件 {a.condition} · 序列{' '}
                          {a.sequence}
                        </span>
                      </div>
                    </td>
                  </tr>
                )}
              </Fragment>
            );
          })}
        </tbody>
      </ScrollTable>
    </>
  );
}
