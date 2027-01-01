import { useState } from 'react';
import {
  combine,
  delta,
  methods,
  type Method,
  compact,
  full,
  pairs,
  proportion,
  ratio,
  shift,
  type Selection,
  type Select,
} from './model';
import { data, ReadState, useAudit, type Mode } from './reads';
import type { OptionSession } from '../../../api/generated/types.gen';

type Pair = keyof typeof pairs;
function flags(s: OptionSession, pair: Pair) {
  const labels: string[] = [];
  const c = s.comparisons.find((x) => x.pair === pair)!;
  if (s.source_conflicts) labels.push(s.source_conflicts + ' 笔源冲突');
  if (!c.signed) labels.push('无共同判向样本');
  for (const kind of pair.split('_') as Method[]) {
    if (kind === 'live') {
      if (!s.live) labels.push('未实收');
      if (s.stream_open !== false)
        labels.push(s.stream_open ? '连接未闭合' : '连接未知');
      if (s.stream_invalid) labels.push('全市场无效消息 ' + s.stream_invalid);
    } else if (!s.sources.some((t) => t.kind === kind)) {
      labels.push(methods[kind] + '无任务记录');
    }
  }
  if (s.pending) labels.push('待更新');
  if (s.interruptions) labels.push(s.interruptions + ' 次中断');
  else if (s.interruptions == null && pair.startsWith('live'))
    labels.push('中断未知');
  if (s.rejected) labels.push(s.rejected + ' 笔拒收');
  if (s.conflicts) labels.push(s.conflicts + ' 笔冲突');
  if (s.sources.some((t) => t.failed)) labels.push('分片异常');
  if (s.sources.some((t) => t.paused)) labels.push('已暂停');
  if (s.sources.some((t) => t.ready + t.failed + t.empty + t.paused < t.total))
    labels.push('排队中');
  if (!s.trades) labels.push('无成交样本');
  if (s.released) labels.push('已归档释放');
  return labels;
}
export function Audit({
  selected,
  mode,
  select,
}: {
  selected: Selection;
  mode: Mode;
  select: Select;
}) {
  const [pair, setPair] = useState<Pair>('live_ordered');
  const [days, setDays] = useState(30);
  const start = shift(selected.day, 1 - days);
  const read = useAudit(
    {
      root: selected.root,
      start: start < '2012-01-01' ? '2012-01-01' : start,
      end: selected.day,
    },
    mode,
  );
  const page = data(read);
  const rows =
    page?.sessions.map((s) => ({
      s,
      c: s.comparisons.find((p) => p.pair === pair)!,
    })) ?? [];
  const all = combine(rows.filter(({ s }) => !s.pending).map(({ c }) => c));
  const pending = rows.filter(({ s }) => s.pending).length;
  const observed = rows.filter(({ s, c }) => !s.pending && c.signed > 0).length;
  return (
    <section className="hm-box hm-audit" aria-label="实收和历史核验">
      <div className="hm-between hm-tools">
        <h2>
          逐笔一致性{' '}
          <small>
            {selected.root} · 截至 {selected.day}
          </small>
        </h2>
        <div className="hm-flex">
          <select
            aria-label="比较配对方式"
            value={pair}
            onChange={(e) => setPair(e.target.value as Pair)}
          >
            {Object.entries(pairs).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
          <div className="hm-chips" role="group" aria-label="核验区间">
            {[7, 30, 62].map((n) => (
              <button
                type="button"
                key={n}
                aria-pressed={n === days}
                onClick={() => setDays(n)}
              >
                {n} 天
              </button>
            ))}
          </div>
        </div>
      </div>
      <ReadState read={read} label="采集核验" />
      {page && (
        <>
          <div className="hm-source hm-between">
            <div className="hm-flex">
              <b>
                {page.start} 至 {page.end}
              </b>
              <span className="hm-tag">{rows.length} 日报告</span>
              <small>
                {observed} 日有双侧判向 · 排除 {pending} 日待汇总数据
              </small>
            </div>
            <small>先汇总分子与分母，再计算跨日比率</small>
          </div>
          <div className="hm-stats">
            <div>
              <small>左侧覆盖率</small>
              <strong>{ratio(all.matched, all.base)}</strong>
              <small>
                {full(all.matched)} / {full(all.base)}
              </small>
            </div>
            <div>
              <small>右侧覆盖率</small>
              <strong>{ratio(all.matched, all.other)}</strong>
              <small>
                {full(all.matched)} / {full(all.other)}
              </small>
            </div>
            <div>
              <small>报价一致率</small>
              <strong>{ratio(all.sameQuote, all.quoted)}</strong>
              <small>
                {full(all.sameQuote)} / {full(all.quoted)}
              </small>
            </div>
            <div>
              <small>双侧可判向</small>
              <strong>{ratio(all.signed, all.matched)}</strong>
              <small>
                {full(all.signed)} / {full(all.matched)}
              </small>
            </div>
            <div>
              <small>方向一致率</small>
              <strong className="hm-up">{ratio(all.agreed, all.signed)}</strong>
              <small>
                {full(all.agreed)} / {full(all.signed)}
              </small>
            </div>
            <div>
              <small>权利金加权一致率</small>
              <strong className="hm-gold">
                {all.unpriced === '0'
                  ? ratio(all.agreedPremium, all.premium)
                  : '未知'}
              </strong>
              <small
                title={full(all.agreedPremium) + ' / ' + full(all.premium)}
              >
                {all.unpriced === '0'
                  ? compact(all.agreedPremium) +
                    ' / ' +
                    compact(all.premium) +
                    ' 美元'
                  : full(all.unpriced) + ' 笔未计价，金额加权不可用'}
              </small>
            </div>
          </div>
          {rows.length ? (
            <>
              <div className="hm-note">
                左侧未匹配 {full(delta(all.base, all.matched))} 笔，右侧未匹配{' '}
                {full(delta(all.other, all.matched))}{' '}
                笔。点击日期进入该日矩阵，橙色文字提示中断、证据不足或采集异常。
              </div>
              <div
                className="hm-scroll"
                tabIndex={0}
                role="region"
                aria-label="每日对账明细"
              >
                <table className="hm-table hm-daily">
                  <thead>
                    <tr>
                      {[
                        '交易日',
                        '左侧覆盖',
                        '右侧覆盖',
                        '报价一致',
                        '可判向 / 配对',
                        '方向一致',
                        '加权一致',
                        '有效样本',
                        '最大单权重',
                        '缺失盘口',
                        '同毫秒',
                        '不稳定',
                        '补录',
                        '核验状态',
                      ].map((h) => (
                        <th key={h}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map(({ s, c }) => {
                      const notices = flags(s, pair);
                      return (
                        <tr key={s.session_date}>
                          <th>
                            <button
                              type="button"
                              onClick={() =>
                                select({
                                  ...selected,
                                  day: s.session_date,
                                  view: 'chain',
                                })
                              }
                            >
                              {s.session_date}
                            </button>
                          </th>
                          <td title={full(c.matched) + ' / ' + full(c.base)}>
                            {ratio(c.matched, c.base)}
                          </td>
                          <td title={full(c.matched) + ' / ' + full(c.other)}>
                            {ratio(c.coverage)}
                            <meter
                              aria-label={s.session_date + ' 成交覆盖率'}
                              min={0}
                              max={100}
                              value={
                                c.coverage
                                  ? Math.round(
                                      proportion(c.coverage, '1') * 100,
                                    )
                                  : 0
                              }
                            />
                          </td>
                          <td
                            title={full(c.same_quote) + ' / ' + full(c.quoted)}
                          >
                            {ratio(c.quote_rate)}
                          </td>
                          <td>
                            {full(c.signed)} / {full(c.matched)}
                          </td>
                          <td title={full(c.agreed) + ' / ' + full(c.signed)}>
                            {ratio(c.agreement)}
                          </td>
                          <td
                            title={
                              full(c.agreed_premium) + ' / ' + full(c.premium)
                            }
                          >
                            {c.unpriced
                              ? '未计价 ' + full(c.unpriced) + ' 笔'
                              : ratio(c.weighted)}
                          </td>
                          <td title={full(c.effective)}>
                            {compact(c.effective)}
                          </td>
                          <td>{ratio(c.max_weight)}</td>
                          <td>{full(s.missing)}</td>
                          <td>{full(s.same_ms)}</td>
                          <td>{full(s.unstable)}</td>
                          <td>{full(s.recovered)}</td>
                          <td
                            className={
                              notices.length ? 'hm-caution' : 'hm-muted'
                            }
                          >
                            {notices.join(' · ') || '已汇总'}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </>
          ) : (
            <div className="hm-empty">
              <h2>没有对应的日报</h2>
              <p>缺报不等于零成交，请检查采集范围与交易日。</p>
            </div>
          )}
        </>
      )}
      <div className="hm-notes">
        <h3>如何判断可用性</h3>
        <p>
          只统计已发布的报告。整日缺失、未订阅与休市都可能没有日报，完整交易日检查请在采集端运行
          audit。缺失盘口、同毫秒、不稳定、补录是全日计数，与选中的配对无关。
        </p>
        <p>
          成交覆盖按同合约、时刻、序号、场所、条件与价量匹配，两侧分别用各自的成交笔数作分母。报价一致比较两边有效的
          Bid 和
          Ask。方向一致只统计双方均能判向的样本，加权一致率还考虑每笔成交额。有效样本少、单笔权重大时应复核异常大单。
        </p>
        <p>
          历史严格排除同毫秒报价，历史含同毫秒允许并入这些报价。高一致率也不能确认交易对手是做市商。
        </p>
      </div>
    </section>
  );
}
