import {
  decimalBarPercent,
  maxDecimalMagnitude,
} from '../../../domain/decimal';
import { cellCoverage, priceCoverage } from '../../../domain/market/amounts';
import { useState, type CSSProperties } from 'react';
import { Link } from 'react-router-dom';
import type {
  OptionCell,
  OptionMinute,
  OptionPrintPage,
  OptionSession,
} from '../../../api/generated/types.gen';
import {
  amount,
  clock,
  compact,
  delta,
  directional,
  full,
  metrics,
  peak,
  proportion,
  ratio,
  single,
  stamp,
  type Side,
  type Leg,
  type Metric,
  type Tile,
  type Selection,
  type Value,
} from './model';
import { usePrints, ReadState, data, type Mode } from './reads';
import { Tape, type TapeSelection } from './Tape';
import type { LinkToOi, LinkToCoverage } from './Heatmap';

type Props = {
  selected: Selection;
  pin: () => void;
  right: Leg;
  setRight: (r: Leg) => void;
  tape: TapeSelection;
  active: Tile;
  side: Side;
  metric: Metric;
  report: OptionSession;
  mode: Mode;
  interest: LinkToOi;
  coverage?: LinkToCoverage;
};
const bilateral: Metric[] = [
  'oi',
  'change',
  'volume',
  'eod_volume',
  'premium',
  'pressure',
  'dealer',
  'gross',
  'net',
  'flow',
  'unknown',
];
function Bilateral({ active, metric }: { active: Tile; metric: Metric }) {
  return (
    <table className="hm-compare" aria-label="同档 Call 和 Put 对比">
      <thead>
        <tr>
          <th>同档数据</th>
          <th className="hm-up">Call</th>
          <th className="hm-down">Put</th>
        </tr>
      </thead>
      <tbody>
        {bilateral.map((m) => {
          const cVal = single(active.C, m);
          const pVal = single(active.P, m);
          const rowPeak = maxDecimalMagnitude([cVal, pVal]);
          return (
            <tr
              key={m}
              data-metric={m}
              className={m === metric ? 'is-current' : ''}
            >
              <th scope="row">{metrics[m][0]}</th>
              {(['C', 'P'] as const).map((legSide) => {
                const rawVal = legSide === 'C' ? cVal : pVal;
                const barPct = decimalBarPercent(rawVal, rowPeak);
                return (
                  <td
                    key={legSide}
                    data-leg={barPct > 0 ? legSide : undefined}
                    style={
                      barPct > 0
                        ? ({ '--bar-pct': `${barPct}%` } as CSSProperties)
                        : undefined
                    }
                    title={full(rawVal, directional(m))}
                  >
                    {compact(rawVal, directional(m))}
                  </td>
                );
              })}
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function Exact({ c, report }: { c: OptionCell; report: OptionSession }) {
  return (
    <details className="hm-exact">
      <summary>原始数值与可用时钟</summary>
      <dl>
        {bilateral.map((m) => (
          <div key={m}>
            <dt>
              {metrics[m][0]} · {metrics[m][1]}
            </dt>
            <dd>{full(single(c, m), directional(m))}</dd>
          </div>
        ))}
        <div>
          <dt>实际合约</dt>
          <dd>{c.native_id ?? '缺少原始合约标识'}</dd>
        </div>
        <div>
          <dt>底层 / 规格 / 权利金乘数</dt>
          <dd title={c.spec_version ?? undefined}>
            {c.underlying_id ?? '未知'} /{' '}
            {c.spec_version?.slice(0, 12) ?? '未核实'} /{' '}
            {c.multiplier ?? '未知'}
          </dd>
        </div>
        <div>
          <dt>计价覆盖</dt>
          <dd>
            {cellCoverage(
              c.tape_volume,
              c.unpriced,
              c.known_premium,
              c.amount_reason,
            )}
          </dd>
        </div>
        <div>
          <dt>主动买入 / 卖出金额</dt>
          <dd>
            {full(c.buy)} / {full(c.sell)}
          </dd>
        </div>
        <div>
          <dt>清算日</dt>
          <dd>{report.business_date}</dd>
        </div>
        <div>
          <dt>OI 公布</dt>
          <dd>{clock(c.publication_ms, true)}</dd>
        </div>
        <div>
          <dt>OI 首次可用</dt>
          <dd>{stamp(c.oi_ns)}</dd>
        </div>
        <div>
          <dt>Greeks 估值参考</dt>
          <dd>
            {full(c.spot)} · {clock(c.spot_ms, true)}
          </dd>
        </div>
        <div>
          <dt>Gamma / IV</dt>
          <dd>
            {full(c.gamma)} / {full(c.iv)}
          </dd>
        </div>
        <div>
          <dt>Greeks 时刻</dt>
          <dd>
            {c.greek_source === 'eod'
              ? '日终'
              : c.greek_source === 'minute'
                ? '分钟'
                : '—'}{' '}
            · {clock(c.greek_ms, true)}
          </dd>
        </div>
        <div>
          <dt>Greeks 首次可用</dt>
          <dd>{stamp(c.greek_ns)}</dd>
        </div>
        <div>
          <dt>最后交易日</dt>
          <dd>
            {c.verified_last_trade ??
              (c.native_id ? '未核实' : c.last_trade + '（旧版日历）')}
          </dd>
        </div>
      </dl>
    </details>
  );
}

function History({ page }: { page: OptionPrintPage }) {
  const [day, setDay] = useState<string>();
  const { observed: o, history } = page;
  const selected =
    history.find((h) => h.session_date === day) ?? history.at(-1);
  const max = peak(history.map((h) => h.cell.oi));
  return (
    <div className="hm-history">
      <div className="hm-between">
        <b>OI 历史</b>
        <small>近 62 个自然日 · {history.length} 条</small>
      </div>
      {selected ? (
        <>
          <div className="hm-between">
            <small>
              {selected.session_date}
              {selected.pending ? ' · 待更新' : ''}
            </small>
            <strong>
              {full(selected.cell.oi)} 张 · Δ {full(selected.cell.change, true)}
            </strong>
          </div>
          <div
            className="hm-bars"
            role="group"
            aria-label="可查看每日公布持仓量"
            onKeyDown={(event) => {
              if (
                event.key !== 'ArrowLeft' &&
                event.key !== 'ArrowRight' &&
                event.key !== 'Home' &&
                event.key !== 'End'
              ) {
                return;
              }
              const buttons = Array.from(
                event.currentTarget.querySelectorAll<HTMLButtonElement>(
                  'button',
                ),
              );
              const curIdx = history.findIndex((h) => h === selected);
              if (curIdx < 0 || buttons.length < 2) return;
              event.preventDefault();
              const nextIdx =
                event.key === 'Home'
                  ? 0
                  : event.key === 'End'
                    ? buttons.length - 1
                    : event.key === 'ArrowRight'
                      ? Math.min(buttons.length - 1, curIdx + 1)
                      : Math.max(0, curIdx - 1);
              setDay(history[nextIdx]?.session_date);
              buttons[nextIdx]?.focus();
            }}
          >
            {history.map((h) => (
              <button
                key={h.session_date}
                type="button"
                tabIndex={h === selected ? 0 : -1}
                title={h.session_date + ' · OI ' + full(h.cell.oi)}
                aria-label={h.session_date + ' 持仓量 ' + full(h.cell.oi)}
                aria-pressed={h === selected}
                onClick={() => setDay(h.session_date)}
                onFocus={() => setDay(h.session_date)}
                onMouseEnter={() => setDay(h.session_date)}
              >
                <span
                  className={h.cell.oi == null ? 'hm-gap' : ''}
                  style={{
                    height: Math.max(3, proportion(h.cell.oi, max) * 100) + '%',
                  }}
                />
              </button>
            ))}
          </div>
          <div className="hm-between">
            <small>{history[0].session_date}</small>
            <small>{history.at(-1)?.session_date}</small>
          </div>
        </>
      ) : (
        <p>所选区间暂无发布记录。</p>
      )}
      {o && (
        <>
          <div className="hm-life">
            <div className="hm-between">
              <b>已观测的合约历史</b>
              <small>{o.days} 日</small>
            </div>
            <p>
              {o.first} 至 {o.last} · {o.flow_days} 日有逐笔
              {o.pending_days ? ' · ' + o.pending_days + ' 日待更新' : ''}
            </p>
            <div className="hm-between">
              <span>累计量 {full(o.volume)}</span>
              <span>未判向 {full(o.unknown)}</span>
            </div>
            <div className="hm-between">
              <span>累计对侧流量</span>
              <b>{full(o.dealer, true)} 等效张</b>
            </div>
            <small>
              只含已记录的交易日，未扣除平仓或提前行权，不能还原真实库存。
            </small>
          </div>
        </>
      )}
    </div>
  );
}

const tracks = {
  pressure: '主动净额',
  volume: '成交量',
  dealer: '对侧流量',
  gamma: 'Gamma',
  iv: '隐含波动率',
  spot: '标的价',
};
type Track = keyof typeof tracks;
function point(o: OptionMinute, m: Track): Value {
  switch (m) {
    case 'volume':
      return o.flow?.volume;
    case 'dealer':
      return o.flow?.dealer;
    case 'pressure':
      return o.flow?.dealer == null ? null : delta(o.flow?.buy, o.flow?.sell);
    default:
      return o.greeks?.[m];
  }
}
function Minutes({ page }: { page: OptionPrintPage }) {
  const [mode, setMode] = useState<Track>('pressure');
  const [at, setAt] = useState<number>();
  const { minutes } = page;
  const signed = mode === 'dealer' || mode === 'pressure';
  const marks = minutes.map((x) => point(x, mode));
  const max = peak(marks);
  const first = minutes[0]?.minute ?? 0,
    last = minutes.at(-1)?.minute ?? 0;
  const width = 900 / (last - first + 1);
  const active = minutes.find((m) => m.minute === at) ?? minutes.at(-1);
  const [display, setDisplay] = useState(false);
  const [slice, setSlice] = useState(0);
  return (
    <section className="hm-minute" aria-label="合约分钟明细">
      <div className="hm-between">
        <h2>
          分钟时间轴 <small>{page.session_date} · ET</small>
        </h2>
        <div className="hm-flex">
          <select
            aria-label="分钟指标"
            value={mode}
            onChange={(e) => setMode(e.target.value as Track)}
          >
            {Object.entries(tracks).map(([key, m]) => (
              <option key={key} value={key}>
                {m}
              </option>
            ))}
          </select>
          <button
            type="button"
            aria-expanded={display}
            onClick={() => setDisplay(!display)}
          >
            {display ? '收起分钟表' : '查看分钟表'}
          </button>
        </div>
      </div>
      {!active ? (
        <p className="hm-note">
          暂无该合约的分钟记录。日级 OI 不会被插值成盘中持仓。
        </p>
      ) : (
        <>
          <div className="hm-tick">
            <b>{clock(active.minute * 60000)}</b>
            <span>
              {tracks[mode]}{' '}
              <strong>
                {mode === 'iv'
                  ? ratio(point(active, mode))
                  : full(point(active, mode), signed)}
              </strong>
            </span>
            <span>主动买 {full(active.flow?.buy)}</span>
            <span>主动卖 {full(active.flow?.sell)}</span>
            <span>未判向 {full(active.flow?.unknown)} 张</span>
            <span>估值参考 {full(active.greeks?.spot)}</span>
            <span>Gamma {full(active.greeks?.gamma)}</span>
          </div>
          {marks.some((v) => v != null) ? (
            <>
              <svg
                className="hm-minute-chart"
                role="img"
                aria-label={tracks[mode] + '分钟图，空白为未记录时段'}
                viewBox="0 0 900 120"
                preserveAspectRatio="none"
                onPointerMove={(e) => {
                  const box = e.currentTarget.getBoundingClientRect();
                  const t =
                    first +
                    Math.floor(
                      ((e.clientX - box.left) / box.width) * (last - first + 1),
                    );
                  if (minutes.some((m) => m.minute === t)) setAt(t);
                }}
              >
                {[12, 36, 60, 84, 108].map((y) => (
                  <line
                    key={y}
                    x1="0"
                    x2="900"
                    y1={y}
                    y2={y}
                    stroke={
                      signed && y === 60
                        ? 'var(--muted)'
                        : 'var(--market-panel-border)'
                    }
                    strokeDasharray={signed && y === 60 ? '' : '4 4'}
                  />
                ))}
                {minutes.map((m, i) => {
                  const v = marks[i];
                  if (v == null) return null;
                  const z = proportion(v, max),
                    h = Math.abs(z) * (signed ? 54 : 104),
                    base = signed ? 60 : 112;
                  return (
                    <rect
                      key={m.minute}
                      x={(m.minute - first) * width + width * 0.1}
                      width={Math.max(0.5, width * 0.8)}
                      height={Math.max(0.8, h)}
                      y={base - (z >= 0 ? h : 0)}
                      fill={
                        m === active
                          ? 'var(--market-warning-ink)'
                          : signed
                            ? z < 0
                              ? 'var(--color-down)'
                              : 'var(--color-up)'
                            : 'var(--chart-line-primary)'
                      }
                    />
                  );
                })}
                <line
                  x1={(active.minute - first + 0.5) * width}
                  x2={(active.minute - first + 0.5) * width}
                  y1="0"
                  y2="120"
                  stroke="var(--market-warning-ink)"
                />
              </svg>
              <input
                aria-label="检查分钟"
                type="range"
                min={0}
                max={minutes.length - 1}
                value={minutes.indexOf(active)}
                onChange={(e) => setAt(minutes[Number(e.target.value)].minute)}
              />
              <div className="hm-between">
                <small>{clock(first * 60000)}</small>
                <small>
                  {marks.filter((v) => v != null).length} 个有效分钟 ·
                  空白表示缺报
                </small>
                <small>{clock(last * 60000)}</small>
              </div>
            </>
          ) : (
            <p className="hm-note">该时段没有可用的{tracks[mode]}。</p>
          )}
          {display && (
            <>
              <div
                className="hm-scroll"
                role="region"
                aria-label="分钟原始数据"
                tabIndex={0}
              >
                <table className="hm-table">
                  <thead>
                    <tr>
                      {[
                        '时间',
                        '成交量',
                        '权利金',
                        '主动买入',
                        '主动卖出',
                        '未判向',
                        '对侧张数',
                        '估值参考',
                        'Gamma',
                        'IV',
                        'Greeks 首次可用',
                        '权利金计价覆盖',
                      ].map((x) => (
                        <th key={x}>{x}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {minutes
                      .slice(slice, slice + 30)
                      .map(({ minute, flow: f, greeks: g }) => (
                        <tr key={minute}>
                          <th>{clock(minute * 60000)}</th>
                          {[
                            f?.volume,
                            f?.premium,
                            f?.buy,
                            f?.sell,
                            f?.unknown,
                            f?.dealer,
                            g?.spot,
                            g?.gamma,
                          ].map((v, i) => (
                            <td key={i}>{full(v)}</td>
                          ))}
                          <td>{ratio(g?.iv)}</td>
                          <td>{stamp(g?.available_ns)}</td>
                          <td>
                            {f
                              ? priceCoverage(
                                  f.priced,
                                  f.unpriced,
                                  f.known_premium,
                                  'unknown_multiplier',
                                )
                              : '—'}
                          </td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
              <div className="hm-flex hm-pager">
                <button
                  type="button"
                  disabled={slice === 0}
                  onClick={() => setSlice(slice - 30)}
                >
                  前 30 条
                </button>
                <small>
                  {slice + 1}–{Math.min(slice + 30, minutes.length)} /{' '}
                  {minutes.length}
                </small>
                <button
                  type="button"
                  disabled={slice + 30 >= minutes.length}
                  onClick={() => setSlice(slice + 30)}
                >
                  后 30 条
                </button>
              </div>
            </>
          )}
        </>
      )}
    </section>
  );
}

export function ContractPanel({
  right,
  setRight,
  tape,
  pin,
  selected,
  active,
  side,
  metric,
  mode,
  report,
  interest,
  coverage,
}: Props) {
  const { root, day } = selected;
  const { expiry, strike } = active;
  const c = active[right];
  const contract = { expiry, strike, right };
  const read = usePrints({ root, session_date: day, ...contract }, mode);
  const page = data(read);
  const value = amount(active, metric, side);
  const tag = [root, expiry, strike, right === 'C' ? 'Call' : 'Put'].join(
    ' · ',
  );
  return (
    <>
      <aside
        onFocusCapture={pin}
        onClickCapture={pin}
        className="hm-contract"
        aria-label="选中合约"
      >
        <div className="hm-between">
          <h2>
            {root} · {strike}
          </h2>
          <span className="hm-tag">{expiry}</span>
        </div>
        <div className="hm-picked">
          <small>
            {side === 'both' ? '双边' : side === 'C' ? 'Call' : 'Put'} ·{' '}
            {metrics[metric][0]}
          </small>
          <strong>
            {full(value, directional(metric))}{' '}
            <small>{metrics[metric][1]}</small>
          </strong>
        </div>
        <Bilateral {...{ active, metric }} />
        <div className="hm-between hm-drill">
          <div className="hm-chips" role="group" aria-label="选择明细合约">
            {(['C', 'P'] as const).map((r) => (
              <button
                type="button"
                key={r}
                aria-pressed={r === right}
                onClick={() => setRight(r)}
              >
                {r === 'C' ? 'Call' : 'Put'} 明细
              </button>
            ))}
          </div>
          <a href="#option-tape">逐笔核对 ↓</a>
        </div>
        {c ? (
          <>
            <div className="hm-triple">
              <div>
                <small>上次 OI</small>
                <b>{full(c.previous)}</b>
              </div>
              <div>
                <small>本次 OI</small>
                <b>{full(c.oi)}</b>
              </div>
              <div>
                <small>IV</small>
                <b>{ratio(c.iv)}</b>
              </div>
            </div>
            <Exact c={c} report={report} />
          </>
        ) : (
          <p className="hm-caution">该侧缺少合约数据。</p>
        )}
        <ReadState read={read} label="合约证据" />
        {page && <History page={page} />}
        {coverage && (
          <Link to={coverage(root, day, contract)}>本合约分钟空洞图 ↗</Link>
        )}
        <Link to={interest(root, day, expiry)}>
          ThetaData 同到期日两日 OI ↗
        </Link>
      </aside>
      <div
        key={tag}
        onFocusCapture={pin}
        onClickCapture={pin}
        className="hm-wide"
      >
        <div className="hm-between hm-strip">
          <b>{tag}</b>
          <small>日内变化来自成交与分钟 Greeks，OI 按交易日公布。</small>
        </div>
        {page?.pending && (
          <p className="hm-note hm-caution">
            逐笔与分钟已有更新，日汇总尚未完成。暂勿直接比较总量。
          </p>
        )}
        {page && <Minutes page={page} />}
        <Tape {...{ selected, mode, contract, interest, tape }} />
      </div>
    </>
  );
}
