import { useState } from 'react';
import type { AccountSummary } from '../../api/generated/types.gen';
import { compareDecimals } from '../../domain/decimal';
import type { Selection } from './AccountJournal';
import { Amount, Indicator, Options, Toggle, assets } from './AccountUI';

const bands = [
  ['negative_5', '≤ −5%'],
  ['negative_1', '−5% 至 −1%'],
  ['small_loss', '−1% 至 0'],
  ['flat', '持平'],
  ['small_gain', '0 至 1%'],
  ['positive_1', '1% 至 5%'],
  ['positive_5', '≥ 5%'],
  ['unknown', '待核实'],
];
const axes = {
  symbol: '标的',
  strategy: '策略',
  sector: '板块',
  asset: '资产类别',
};

export function AccountAnalytics({
  account,
  show,
}: {
  account: AccountSummary;
  show: (s: Selection) => void;
}) {
  const currencies = Array.from(
    new Set(account.statistics.map((s) => s.currency)),
  );
  const [selected, setSelected] = useState('');
  const [axis, setAxis] = useState('symbol');
  const [sort, setSort] = useState('net');
  const currency = currencies.includes(selected)
    ? selected
    : currencies.includes(account.currency)
      ? account.currency
      : currencies[0];
  const data = account.statistics.filter((s) => s.currency === currency);
  const all = data.find((r) => r.dimension === 'all');
  const parts = data
    .filter((r) => r.dimension === axis)
    .sort((a, b) => {
      if (sort === 'count')
        return b.trades - a.trades || a.name.localeCompare(b.name);
      if (a.known_net == null || b.known_net == null)
        return Number(a.known_net == null) - Number(b.known_net == null);
      return (
        (sort === 'net' ? -1 : 1) *
        (compareDecimals(a.known_net, b.known_net) ?? 0)
      );
    });
  const distribution = bands.map(([key, title]) => ({
    key,
    title,
    n: data.find((v) => v.dimension === 'band' && v.name === key)?.trades ?? 0,
  }));
  const maximum = Math.max(1, ...distribution.map((r) => r.n));
  return (
    <section className="ac-panel" aria-label="平仓收益分析">
      <div className="ac-row">
        <h3>
          平仓收益分析{' '}
          <small>
            {account.issues.includes('statistics_window')
              ? '总计含全部记录，归因仅列高频项'
              : '全部已采集记录'}
          </small>
        </h3>
        {currencies.length > 1 ? (
          <Options
            value={currency}
            all={false}
            label="结算币种"
            options={Object.fromEntries(currencies.map((u) => [u, u]))}
            onChange={setSelected}
          />
        ) : (
          <span className="ac-muted">{currency ?? account.currency}</span>
        )}
      </div>
      {all ? (
        <>
          <dl className="ac-strip">
            <Indicator
              name="已核实净收益"
              caption={all.known + ' / ' + all.trades + ' 批已核实'}
            >
              <Amount value={all.known_net} tone />
            </Indicator>
            <Indicator
              name="胜率"
              caption={
                all.wins +
                ' 盈 · ' +
                all.losses +
                ' 亏 · ' +
                (all.known - all.wins - all.losses) +
                ' 平'
              }
            >
              <Amount value={all.win_pct} unit="%" />
            </Indicator>
            <Indicator name="平均盈亏比" caption="平均盈利 ÷ 平均亏损">
              <Amount value={all.payoff} />
            </Indicator>
            <Indicator name="最大盈利批次">
              <Amount value={all.wins > 0 ? all.max_net : null} tone />
            </Indicator>
            <Indicator name="最大亏损批次">
              <Amount value={all.losses > 0 ? all.min_net : null} tone />
            </Indicator>
            <Indicator
              name="平均浮盈 / 浮亏"
              caption={all.samples + ' 批有持仓样本'}
            >
              <Amount value={all.avg_mfe} tone /> /{' '}
              <Amount value={all.avg_mae} tone />
            </Indicator>
          </dl>
          <div className="ac-analysis">
            <div className="ac-distribution">
              <h4>单批收益率分布</h4>
              {distribution.map(({ key, title, n }, i) => (
                <div className="ac-bar" key={key}>
                  <span>{title}</span>
                  <div>
                    <i
                      data-sign={i < 3 ? -1 : i > 3 && i < 7 ? 1 : 0}
                      style={{ width: (n / maximum) * 100 + '%' }}
                    />
                  </div>
                  <b>{n}</b>
                </div>
              ))}
            </div>
            <div className="ac-attribution">
              <div className="ac-row">
                <Toggle
                  label="归因维度"
                  options={axes}
                  value={axis}
                  onChange={setAxis}
                />
                <Options
                  label="排序"
                  value={sort}
                  options={{
                    net: '净收益降序',
                    loss: '净收益升序',
                    count: '批次数',
                  }}
                  all={false}
                  onChange={setSort}
                />
              </div>
              <div
                className="ac-scroll"
                role="region"
                tabIndex={0}
                aria-label="归因统计"
              >
                <table>
                  <thead>
                    <tr>
                      {[
                        axes[axis as keyof typeof axes],
                        '净收益',
                        '核实 / 全部',
                        '胜率',
                        '盈亏比',
                        '手续费',
                        '资金费',
                      ].map((v) => (
                        <th scope="col" key={v}>
                          {v}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {parts.map((v) => (
                      <tr key={v.name}>
                        <th scope="row">
                          {axis === 'symbol' || axis === 'strategy' ? (
                            <button
                              type="button"
                              className="ac-link"
                              onClick={() => {
                                if (axis === 'symbol')
                                  show({ kind: 'trade', symbol: v.name });
                                else show({ kind: 'trade', strategy: v.name });
                              }}
                            >
                              {v.name === 'unassigned' ? '未归因' : v.name}
                            </button>
                          ) : axis === 'asset' ? (
                            (assets[v.name] ?? v.name)
                          ) : v.name === 'other' ? (
                            '未分类'
                          ) : (
                            v.name
                          )}
                        </th>
                        <td>
                          <Amount value={v.known_net} tone />
                        </td>
                        <td>
                          {v.known} / {v.trades}
                        </td>
                        <td>
                          <Amount value={v.win_pct} unit="%" />
                        </td>
                        <td>
                          <Amount value={v.payoff} />
                        </td>
                        <td>
                          <Amount value={v.fees} />
                        </td>
                        <td>
                          <Amount value={v.funding} tone />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="ac-muted">
                选择标的或策略可查明细。未核实的批次不参与净收益、胜率和盈亏比计算。
              </p>
            </div>
          </div>
        </>
      ) : (
        <p className="ac-note">已采集范围内还没有可匹配的平仓记录。</p>
      )}
    </section>
  );
}
