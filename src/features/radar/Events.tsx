import { useState } from 'react';
import type { RadarResponse } from '../../api/generated/types.gen';
import {
  boards,
  clock,
  exact,
  instant,
  groups,
  strategies,
  rate,
  tone,
  type RadarLink,
} from './model';
import { Empty, Metric, ScrollTable, SymbolLink } from './Common';

type Props = { page: RadarResponse; link: RadarLink };
export function Signals({ page, link }: Props) {
  return (
    <div className="rd-pair">
      <section className="rd-panel" aria-labelledby="rd-signals">
        <div className="rd-pad">
          <h2 id="rd-signals">
            盘中信号 <small>最近 100 条</small>
          </h2>
        </div>
        <p className="rd-guide">
          只记录当时已入池、有新鲜最新价且分钟线已闭合的触发。补录不会增加捕获数。
        </p>
        {page.signals.length ? (
          <ScrollTable label="实时发出记录">
            <thead>
              <tr>
                <th>标的</th>
                <th>触发</th>
                <th>闭合</th>
                <th>发出 · ET</th>
                <th>入池原因</th>
              </tr>
            </thead>
            <tbody>
              {page.signals.map((s) => (
                <tr key={[s.symbol, s.signal, s.minute].join('/')}>
                  <td>
                    <SymbolLink link={link} symbol={s.symbol} withMenu />
                  </td>
                  <td>{strategies[s.signal]}</td>
                  <td>{clock(s.minute)}</td>
                  <td>{instant(s.emitted_ms, true)}</td>
                  <td>{groups[s.group]}</td>
                </tr>
              ))}
            </tbody>
          </ScrollTable>
        ) : (
          <Empty title="尚未观察到盘中信号">
            未入池、分钟缺口或报价过期均可能导致无法触发。
          </Empty>
        )}
      </section>
      <section className="rd-panel" aria-labelledby="rd-moves">
        <div className="rd-pad">
          <h2 id="rd-moves">
            名单切换 <small>最近 100 条</small>
          </h2>
        </div>
        {page.changes.length ? (
          <ol className="rd-changes">
            {page.changes.map((m, i) => (
              <li key={i}>
                <span>{clock(m.minute)}</span>
                <b className={m.joined ? 'rd-up' : 'rd-down'}>
                  {m.joined ? '+ 入池' : '− 移出'}
                </b>
                <SymbolLink link={link} symbol={m.symbol} withMenu />
                <small>
                  {groups[m.group]}
                  {m.scan_hit && (
                    <span className="rd-sub">
                      {boards[m.scan_hit.code]} #{m.scan_hit.rank}
                    </span>
                  )}
                </small>
              </li>
            ))}
          </ol>
        ) : (
          <Empty title="当前没有切换记录" />
        )}
      </section>
    </div>
  );
}

export function Review({ page, link }: Props) {
  const r = page.review;
  const [filter, setFilter] = useState<'all' | 'captured' | 'missed'>('all');
  const t = page.totals;
  const rows = r?.outcomes.filter(
    (o) => filter === 'all' || o.captured === (filter === 'captured'),
  );
  return (
    <>
      <div className="rd-guide">
        <b>{page.session} 当日回补</b>
        <span>已补齐 {exact(t.backfilled)} 个标的</span>
        <span className={t.backfill_errors ? 'rd-caution' : ''}>
          未补齐或失败 {exact(t.backfill_errors)}
        </span>
        <span>仅合并后覆盖完整时段才算补齐。</span>
      </div>
      {!r ? (
        <Empty title="尚无可用复盘">
          盘中显示上个交易日的记录。首次运行需等收盘后有可用分钟线。
        </Empty>
      ) : (
        <section className="rd-panel" aria-labelledby="rd-review">
          <div className="rd-between rd-pad">
            <h2 id="rd-review">
              捕获与漏报{' '}
              <small>
                {r.session} ·{' '}
                {r.session === page.session ? '当日重算' : '上一交易日'}
              </small>
            </h2>
            <small>已修订 {exact(r.revised)} 条 · 全池统计</small>
          </div>
          <div className="rd-metrics">
            <Metric
              title="已知信号"
              value={r.detected}
              detail={'可评估标的 ' + exact(r.complete + r.partial)}
            />
            <Metric
              title="实际捕获"
              value={r.captured}
              tone="rd-up"
              detail={'捕获率 ' + rate(r.captured, r.detected)}
            />
            <Metric
              title="已知漏报"
              value={r.missed}
              tone="rd-down"
              detail="仅限可重算信号"
            />
            <Metric
              title="盘前 / 异动入池"
              value={exact(r.via_premarket) + ' / ' + exact(r.via_flow)}
              detail={
                r.via_scanner == null
                  ? '对应的捕获条数'
                  : '另有扫描入池捕获 ' + exact(r.via_scanner) + ' 条'
              }
            />
          </div>
          <div className="rd-quality">
            <div className="rd-between">
              <b>分钟覆盖 · {exact(r.universe)} 个标的</b>
              <span className="rd-inline">
                <span className="rd-up">完整 {exact(r.complete)}</span>
                <span className="rd-gold">部分 {exact(r.partial)}</span>
                <span>未知 {exact(r.unknown)}</span>
              </span>
            </div>
            <div className="rd-line-meter" aria-hidden="true">
              {r.complete > 0 && (
                <i className="rd-chip-ready" style={{ flexGrow: r.complete }} />
              )}
              {r.partial > 0 && (
                <i
                  className="rd-chip-limited"
                  style={{ flexGrow: r.partial }}
                />
              )}
              {r.unknown > 0 && (
                <i className="rd-chip-open" style={{ flexGrow: r.unknown }} />
              )}
            </div>
            <small>
              未知范围没有足够连续分钟线，无法据此判断是否漏报。修订数指已实时发出、但最终重算中消失的信号。
            </small>
          </div>
          <div className="rd-between rd-pad">
            <h3>
              复盘明细 <small>最近 100 条</small>
            </h3>
            <div className="rd-pills" role="group" aria-label="复盘明细筛选">
              {(['all', 'captured', 'missed'] as const).map((f) => (
                <button
                  type="button"
                  key={f}
                  aria-pressed={f === filter}
                  onClick={() => setFilter(f)}
                >
                  {{ all: '全部', captured: '已捕获', missed: '仅漏报' }[f]}
                </button>
              ))}
            </div>
          </div>
          {rows?.length ? (
            <ScrollTable label="复盘信号明细">
              <thead>
                <tr>
                  <th>标的</th>
                  <th>闭合 · ET</th>
                  <th>信号</th>
                  <th>结果</th>
                  <th>入池原因</th>
                  <th>15 分钟后涨跌</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((o) => (
                  <tr key={[o.symbol, o.minute, o.signal].join('/')}>
                    <td>
                      <SymbolLink symbol={o.symbol} link={link} withMenu />
                    </td>
                    <td>{clock(o.minute)}</td>
                    <td>{strategies[o.signal]}</td>
                    <td className={o.captured ? 'rd-up' : 'rd-down'}>
                      {o.captured ? '已捕获' : '漏报'}
                    </td>
                    <td>{o.group ? groups[o.group] : '—'}</td>
                    <td className={tone(o.return_15m_pct)}>
                      {o.return_15m_pct == null
                        ? '—'
                        : exact(o.return_15m_pct, true) + '%'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </ScrollTable>
          ) : (
            <Empty title="没有符合条件的复盘明细" />
          )}
          <p className="rd-guide">
            涨跌按触发柱与 15
            分钟后标的收盘价计算。缺少对应柱时留空，不含手续费或滑点。
          </p>
        </section>
      )}
    </>
  );
}
