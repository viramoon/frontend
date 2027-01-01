import { priceCoverage, amountReason } from '../../../domain/market/amounts';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import type { OptionPrint, QuoteMatch } from '../../../api/generated/types.gen';
import {
  methods,
  clock,
  full,
  tradePremium,
  stamp,
  type Method,
  type Selection,
  type Contract,
} from './model';
import { data, usePrints, useAudit, ReadState, type Mode } from './reads';
import type { LinkToOi } from './Heatmap';

const why: Record<string, string> = {
  ordered: '顺序配对',
  consistent: '两种时间配对一致',
  single: '单一历史配对',
  unstable: '配对敏感',
  conflict: '成交冲突',
  correction: '更正',
  unknown: '无法判向',
  buy: '主动买',
  sell: '主动卖',
  missing: '无盘口',
  stale: '报价过旧',
  thin: '深度不足',
  locked: '锁盘或倒挂',
  outside: '价差之外',
  mid: '中间区域',
  condition: '特殊成交条件',
  contradiction: '方向矛盾',
  nonfirm: '报价条件受限',
};
const sourceNames = Object.keys(methods) as Method[];
const preferable = (p: OptionPrint) => sourceNames.find((key) => p[key])!;
function quote(q: QuoteMatch, side: 'bid' | 'ask') {
  const size = side === 'bid' ? q.bid_size : q.ask_size;
  return q[side] != null ? full(q[side]) + ' × ' + full(size) : '—';
}
function Compare({
  row,
  selected,
  interest,
}: {
  row: OptionPrint;
  selected: Selection;
  interest: LinkToOi;
}) {
  return (
    <section className="hm-evidence" aria-label="逐笔报价核对">
      <div className="hm-between">
        <b>
          {selected.root} · {row.expiry} · {row.strike} {row.right} ·{' '}
          {clock(row.ms, true)} ET
        </b>
        <Link to={interest(selected.root, selected.day, row.expiry)}>
          ThetaData 两日 OI ↗
        </Link>
      </div>
      <div className="hm-tick">
        <span>序号 {row.sequence}</span>
        <span>{row.native_id ?? '旧版逐笔，合约规格未确认'}</span>
        {row.spec_version && (
          <span title={row.spec_version}>
            规格 {row.spec_version.slice(0, 12)} · 乘数{' '}
            {row.multiplier ?? '未知'}
          </span>
        )}
        {!row.multiplier && (
          <span className="hm-caution">
            权利金未知 · {amountReason(row.amount_reason)}
          </span>
        )}
        <span>成交场所 {row.exchange}</span>
        <span>条件 {row.condition}</span>
        <strong>{why[row.quality]}</strong>
        {row.cluster && (
          <span>500 毫秒跨场所合计 {full(row.cluster)} 美元</span>
        )}
      </div>
      <div
        className="hm-scroll"
        tabIndex={0}
        role="region"
        aria-label="四种来源和盘口"
      >
        <table className="hm-table">
          <thead>
            <tr>
              {[
                '来源',
                '成交价 × 张数',
                'Bid × 量',
                'Ask × 量',
                '报价时刻',
                '间隔',
                '主动侧判断',
                '对侧等效张',
                '报价场所 B / A',
                '报价条件 B / A',
                '首次可用 ET',
              ].map((k) => (
                <th key={k}>{k}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {sourceNames.map((k) => {
              const q = row[k];
              return (
                <tr key={k}>
                  <th>{methods[k]}</th>
                  {q ? (
                    <>
                      <td>
                        {full(q.price)} × {full(q.size)}
                      </td>
                      <td>{quote(q, 'bid')}</td>
                      <td>{quote(q, 'ask')}</td>
                      <td>{clock(q.quote_ms, true)}</td>
                      <td>
                        {q.quote_ms != null ? row.ms - q.quote_ms + ' ms' : '—'}
                      </td>
                      <td
                        className={
                          q.side === 'buy'
                            ? 'hm-up'
                            : q.side === 'sell'
                              ? 'hm-down'
                              : ''
                        }
                      >
                        {why[q.side]}
                      </td>
                      <td>{full(q.dealer, true)}</td>
                      <td>
                        {q.bid_exchange ?? '—'} / {q.ask_exchange ?? '—'}
                      </td>
                      <td>
                        {q.bid_condition ?? '—'} / {q.ask_condition ?? '—'}
                      </td>
                      <td title={q.available_ns}>{stamp(q.available_ns)}</td>
                    </>
                  ) : (
                    <td className="hm-muted" colSpan={10}>
                      该来源未记录此笔
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {row.live?.trade_order && (
        <p className="hm-order">
          实收连接始于 {stamp(row.live.stream_start_ns)} ET · 报价顺序{' '}
          {row.live.quote_order ?? '—'} → 成交顺序 {row.live.trade_order} ·
          首次可用时戳 {row.live.available_ns} ns（取接收与交易所时刻中较晚者）
        </p>
      )}
      <p className="hm-order">
        {['ordered', 'consistent'].includes(row.quality)
          ? '按相对买卖价差的偏移估算对侧流量，无法辨别参与者身份或开平仓。'
          : '该笔不纳入有方向流量。各来源判断只用于对照。'}{' '}
        历史严格只取更早的报价，含同毫秒的配对可能与实收顺序不同。
      </p>
    </section>
  );
}
type Props = {
  selected: Selection;
  mode: Mode;
  interest: LinkToOi;
  contract?: Contract;
  summaryCount?: number;
};
const id = (r: OptionPrint) =>
  [
    r.native_id,
    r.contract_id,
    r.spec_version,
    r.ms,
    r.expiry,
    r.strike,
    r.right,
    r.exchange,
    r.sequence,
    r.condition,
  ].join('|');
// Selection lives at the book level. Repositioning the strike window
// temporarily unmounts this table while the new page is being fetched.
export function useTapeSelection(blocks = false) {
  const [large, setLarge] = useState(blocks);
  const [cursors, setCursors] = useState<string[]>([]);
  const [key, pick] = useState('');
  function change(next: string[]) {
    setCursors(next);
    pick('');
  }
  function reset(value = blocks) {
    setLarge(value);
    change([]);
  }
  return { large, cursors, key, pick, change, reset };
}
export type TapeSelection = ReturnType<typeof useTapeSelection>;
export function Blocks(props: Props) {
  const tape = useTapeSelection(true);
  const {
    selected: { day, root },
    mode,
  } = props;
  const summary = useAudit({ root, start: day, end: day }, mode);
  const dayReport = data(summary)?.sessions[0];
  return (
    <>
      <ReadState read={summary} label="汇总" />
      {dayReport && (
        <div className="hm-box hm-source hm-between">
          <b>
            {dayReport.unusual} 笔触发 · {dayReport.trades} 笔可用成交
          </b>
          <small>
            汇总于 {stamp(dayReport.generated_ns)} ET ·{' '}
            {priceCoverage(
              dayReport.priced_contracts?.toString(),
              dayReport.unpriced_contracts?.toString(),
              null,
              'unknown_multiplier',
            )}{' '}
            · 盘口缺失或无效 {dayReport.missing} · 方向不稳 {dayReport.unstable}
          </small>
        </div>
      )}
      {dayReport?.pending && (
        <p className="hm-caution" role="status">
          日汇总待更新，异常大单以逐笔明细为准。
        </p>
      )}
      {data(summary) && (
        <Tape {...props} tape={tape} summaryCount={dayReport?.unusual} />
      )}
    </>
  );
}
export function Tape({
  selected,
  mode,
  contract,
  interest,
  summaryCount,
  tape,
}: Props & { tape: TapeSelection }) {
  const { large, cursors, key, pick, change } = tape;
  const read = usePrints(
    {
      root: selected.root,
      session_date: selected.day,
      ...contract,
      unusual: large || undefined,
      before: cursors.at(-1),
    },
    mode,
  );
  const page = data(read);
  const active = key ? page?.rows.find((r) => id(r) === key) : page?.rows[0];
  const mismatched =
    page &&
    !contract &&
    !cursors.length &&
    (summaryCount == null ||
      (page.next_cursor
        ? summaryCount <= page.rows.length
        : summaryCount !== page.rows.length));
  const next = page?.next_cursor;
  return (
    <section
      id="option-tape"
      className={contract ? 'hm-tape' : 'hm-box hm-tape'}
      aria-label={contract ? '合约逐笔成交' : '全链异常大单'}
    >
      <div className="hm-between hm-titlebar">
        <h2>
          {contract ? '合约逐笔成交' : '全链异常大单'}{' '}
          <small>
            {selected.root} · {selected.day} ET
          </small>
        </h2>
        {contract ? (
          <label>
            <input
              type="checkbox"
              checked={large}
              onChange={(e) => {
                tape.reset(e.target.checked);
              }}
            />
            仅看异常大单
          </label>
        ) : (
          <span className="hm-tag">不限到期日与行权价</span>
        )}
      </div>
      <p className="hm-note">
        {large
          ? '包括达到配置金额的单笔，及 500 毫秒内跨场所、同合约、同向的累计触发。'
          : ''}
        按实收、当日顺序、历史严格、历史含同毫秒依次取值。点击成交时间核对四份记录。
      </p>
      <ReadState read={read} label="逐笔记录" />
      {page && (
        <>
          {!contract && (
            <small>
              日汇总和逐笔明细分别刷新。
              {!mode.replay && read.dataUpdatedAt
                ? '本页读取于 ' +
                  stamp(String(BigInt(read.dataUpdatedAt) * 1000000n)) +
                  ' ET'
                : ''}
            </small>
          )}
          {!contract && (page.pending || mismatched) && (
            <p className="hm-caution" role="status">
              逐笔与日汇总尚未同步，暂勿直接比较总量。
            </p>
          )}
          {key && !active ? (
            <div className="hm-caution hm-flex" role="status">
              所选成交已不在当前页，请重新选取或翻页核对。
              <button type="button" onClick={() => pick('')}>
                回到本页最新
              </button>
            </div>
          ) : active ? (
            <Compare row={active} {...{ selected, interest }} />
          ) : (
            <div className="hm-empty">
              <h3>{large ? '未找到达到阈值的成交' : '没有可展示的逐笔成交'}</h3>
              <p>请核对所选交易日的实收和补录时段。</p>
            </div>
          )}
          {!!page.rows.length && (
            <div
              className="hm-scroll hm-records"
              role="region"
              aria-label="按时间倒序的成交记录"
              tabIndex={0}
            >
              <table className="hm-table">
                <thead>
                  <tr>
                    {[
                      '成交时间 ET',
                      '到期日',
                      '行权价',
                      '类型',
                      '成交价',
                      '张数',
                      '权利金 $',
                      'Bid',
                      'Ask',
                      '报价间隔',
                      '判向',
                      '来源',
                      '核验结果',
                      '场所',
                      '条件',
                    ].map((k) => (
                      <th key={k}>{k}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {page.rows.map((r) => {
                    const name = preferable(r),
                      q = r[name]!;
                    const premium = tradePremium(selected.root, r, q);
                    const signed = ['ordered', 'consistent'].includes(
                      r.quality,
                    );
                    return (
                      <tr
                        key={id(r)}
                        className={r === active ? 'is-current' : ''}
                        onClick={() => pick(id(r))}
                      >
                        <th>
                          <button
                            type="button"
                            aria-pressed={r === active}
                            onClick={() => pick(id(r))}
                          >
                            {clock(r.ms, true)}
                          </button>
                        </th>
                        <td>{r.expiry}</td>
                        <td>{r.strike}</td>
                        <td>{r.right === 'C' ? 'Call' : 'Put'}</td>
                        <td>
                          {r.unusual && (
                            <span
                              className="hm-gold"
                              title={r.cluster ? '跨场所组合' : '异常大单'}
                            >
                              ◆{' '}
                            </span>
                          )}
                          {full(q.price)}
                        </td>
                        <td>{full(q.size)}</td>
                        <td
                          title={
                            premium === null
                              ? amountReason(r.amount_reason)
                              : '合约乘数 ' + r.multiplier
                          }
                        >
                          {premium === null ? '未知' : full(premium)}
                        </td>
                        <td>{full(q.bid)}</td>
                        <td>{full(q.ask)}</td>
                        <td>
                          {q.quote_ms != null
                            ? String(r.ms - q.quote_ms) + ' ms'
                            : '—'}
                        </td>
                        <td
                          className={
                            signed
                              ? q.side === 'buy'
                                ? 'hm-up'
                                : 'hm-down'
                              : 'hm-muted'
                          }
                        >
                          {signed ? why[q.side] : '未知'}
                        </td>
                        <td>{methods[name]}</td>
                        <td>{why[r.quality]}</td>
                        <td>{r.exchange}</td>
                        <td>{r.condition}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          <div className="hm-between hm-pager">
            <small>
              第 {cursors.length + 1} 页 · {page.rows.length} 笔
              {cursors.length ? ' · 翻页期间不自动刷新' : ''}
            </small>
            <div className="hm-flex">
              <button
                type="button"
                onClick={() => change(cursors.slice(0, -1))}
                disabled={!cursors.length}
              >
                较新成交
              </button>
              <button
                type="button"
                onClick={() => {
                  if (next) change([...cursors, next]);
                }}
                disabled={!next}
              >
                更早成交
              </button>
            </div>
          </div>
        </>
      )}
    </section>
  );
}
