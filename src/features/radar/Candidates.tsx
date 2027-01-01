import {
  decimalBarPercent,
  decimalDivide,
  decimalSubtract,
  fixedDecimal,
} from '../../domain/decimal';
import { priceCoverage } from '../../domain/market/amounts';
import { Fragment, useState } from 'react';
import { Link } from 'react-router-dom';
import type {
  RadarResponse,
  RadarRow,
  RadarScope,
} from '../../api/generated/types.gen';
import {
  boards,
  clock,
  compareUnsigned,
  exact,
  groups,
  instant,
  pageSize,
  scopes,
  states,
  type RadarSelection,
  type RadarLink,
} from './model';
import { futureExpiry, isOptionRoot } from '../../domain/market/reference';
import { SymbolBadge } from '../../components/SymbolBadge';
import { Empty, InterestLink, RowDetail, ScrollTable } from './Common';

import { Hits, Move, Rank } from './Scanner';

function Rsi({ value }: { value?: string | null }) {
  if (!value) return <>—</>;
  const low = compareUnsigned(value, '30') <= 0;
  const high = compareUnsigned(value, '70') >= 0;
  const pct = decimalBarPercent(value, '100');
  const zone = low ? 'low' : high ? 'high' : 'mid';
  return (
    <span className="rd-rsi-cell">
      {low || high ? (
        <span
          className={low ? 'rd-blue' : 'rd-gold'}
          title={low ? 'RSI ≤ 30' : 'RSI ≥ 70'}
        >
          {exact(value)} {low ? '↓' : '↑'}
        </span>
      ) : (
        <span>{exact(value)}</span>
      )}
      <span className="rd-rsi-gauge" aria-hidden="true">
        <i data-zone={zone} style={{ width: `${pct}%` }} />
      </span>
    </span>
  );
}

function rangeRatioPercent(
  value: string | null | undefined,
  low: string | null | undefined,
  high: string | null | undefined,
): number | null {
  if (!value || !low || !high) return null;
  const v = fixedDecimal(value);
  const lo = fixedDecimal(low);
  const hi = fixedDecimal(high);
  if (!v || !lo || !hi) return null;
  const span = decimalSubtract(hi, lo);
  if (span.units <= 0n) return null;
  const offset = decimalSubtract(v, lo);
  if (offset.units <= 0n) return 0;
  const ratio = decimalDivide(offset, span, 1, 2);
  if (!ratio) return null;
  const scaled = Number(ratio.units) / 10;
  return Math.max(0, Math.min(100, scaled));
}

function Series({ row, link }: { row: RadarRow; link: RadarLink }) {
  return (
    <div className="rd-series">
      {row.series.length
        ? row.series.map((s) => (
            <InterestLink key={s.root + s.expiry} link={link} {...s} />
          ))
        : '—'}
    </div>
  );
}
function breadthUnit(symbol: string) {
  if (symbol === 'AD-NYSE' || symbol === 'AD-NASD') return '家数';
  if (symbol === 'VOL-NYSE' || symbol === 'VOL-NASD') return '成交量';
}

function isReading(symbol: string) {
  return /^(TICK|TRIN)-(NYSE|NASD)$/u.test(symbol);
}

function Quote({ row }: { row: RadarRow }) {
  const unit = breadthUnit(row.symbol);
  if (unit)
    return (
      <>
        {'涨跌平' + unit}
        <small className="rd-sub">{instant(row.l1?.updated_ms)}</small>
      </>
    );
  return (
    <>
      {exact(row.price)}
      <small className="rd-sub">
        {isReading(row.symbol) ? '统计 ' : ''}
        {instant(row.quote_ms)}
      </small>
    </>
  );
}

function LevelOne({ row }: { row: RadarRow }) {
  const book = row.l1;
  const unit = breadthUnit(row.symbol);
  if (unit)
    return (
      <section>
        <h3>
          市场宽度 · {unit}{' '}
          <small>{book && instant(book.updated_ms) + ' ET'}</small>
        </h3>
        <dl>
          <RowDetail label="上涨" value={exact(book?.advancing)} />
          <RowDetail label="下跌" value={exact(book?.declining)} />
          <RowDetail label="持平" value={exact(book?.unchanged)} />
        </dl>
      </section>
    );
  if (isReading(row.symbol))
    return (
      <section>
        <h3>
          市场统计{' '}
          <small>{row.quote_ms != null && instant(row.quote_ms) + ' ET'}</small>
        </h3>
        <dl>
          <RowDetail label="最新读数" value={exact(row.price)} />
        </dl>
      </section>
    );
  if (!book) return null;
  return (
    <section>
      <h3>
        一档行情 <small>{instant(book.updated_ms)} ET</small>
      </h3>
      <dl>
        <RowDetail
          label="买价 / 量"
          value={exact(book.bid) + ' / ' + exact(book.bid_size)}
        />
        <RowDetail
          label="卖价 / 量"
          value={exact(book.ask) + ' / ' + exact(book.ask_size)}
        />
        <RowDetail
          label="成交价 / 量"
          value={exact(book.last) + ' / ' + exact(book.last_size)}
        />
        <RowDetail
          label="累计量 / 增量"
          value={
            exact(book.cumulative_volume) + ' / ' + exact(book.volume_delta)
          }
        />
      </dl>
    </section>
  );
}

function Detail({
  row: r,
  link,
  page,
}: {
  row: RadarRow;
  link: RadarLink;
  page: RadarResponse;
}) {
  const d = r.premarket;
  const m = r.latest;
  if (breadthUnit(r.symbol) || isReading(r.symbol))
    return (
      <div className="rd-expanded">
        <LevelOne row={r} />
      </div>
    );
  const observed = page.theta !== 'disabled' && r.flow_at != null;
  const closePos = d ? rangeRatioPercent(d.close, d.low_20, d.high_20) : null;
  const maPos = d ? rangeRatioPercent(d.ma_20, d.low_20, d.high_20) : null;
  return (
    <div className="rd-expanded">
      <section>
        <h3>
          盘前参考 <small>{d?.as_of ?? '未就绪'}</small>
        </h3>
        {d ? (
          <>
            <dl>
              <RowDetail
                label="收盘 / RSI 14"
                value={exact(d.close) + ' / ' + exact(d.rsi)}
              />
              <RowDetail label="RSI 30 参考价" value={exact(d.oversold_at)} />
              <RowDetail
                label="距离 / ATR 14"
                value={exact(d.distance_atr) + ' / ' + exact(d.atr)}
              />
              <RowDetail
                label="20 日高 / 低"
                value={exact(d.high_20) + ' / ' + exact(d.low_20)}
              />
              <RowDetail label="20 日均价" value={exact(d.ma_20)} />
            </dl>
            {closePos !== null && (
              <div className="rd-range-meter" aria-hidden="true">
                <div className="rd-range-track">
                  {maPos !== null && (
                    <span
                      className="rd-range-ma"
                      style={{ left: `${maPos}%` }}
                    />
                  )}
                  <i
                    className="rd-range-close"
                    style={{ left: `${closePos}%` }}
                  />
                </div>
              </div>
            )}
          </>
        ) : (
          <p>没有连续的日线参考值。常驻和异动标的仍可入池。</p>
        )}
      </section>
      <section>
        <h3>
          闭合分钟线 <small>{m && clock(m.end_minute) + ' ET'}</small>
        </h3>
        {r.history_stopped && (
          <p className="rd-caution">
            该标的今日已停止向 IBKR 请求分钟线。请核对历史权限和合约。
          </p>
        )}
        {m ? (
          <dl>
            <RowDetail
              label="收盘 / 连续柱数"
              value={exact(m.close) + ' / ' + r.consecutive}
            />
            <RowDetail
              label="RSI · 1 分 / 5 分"
              value={exact(m.rsi_1m) + ' / ' + exact(m.rsi_5m)}
            />
            {page.motion && (
              <RowDetail label="3 分钟涨跌" value={<Move row={r} />} />
            )}
            <RowDetail label="估算 VWAP" value={exact(m.vwap_estimate)} />
            <RowDetail label="量比" value={exact(m.volume_ratio)} />
          </dl>
        ) : (
          <p>还没有可用的闭合分钟柱。</p>
        )}
        <Link to={link({ view: 'signals', symbol: r.symbol })}>
          查看信号与调度 ›
        </Link>
      </section>
      {!futureExpiry(r.symbol) && (
        <section>
          <h3>
            期权成交 <small>{observed && instant(r.flow_at) + ' ET'}</small>
          </h3>
          <dl>
            <RowDetail
              label="0DTE 已见张数"
              value={observed ? exact(r.zero_volume) : '—'}
            />
            <RowDetail
              label="全部期限估算权利金"
              value={
                observed
                  ? r.gross_premium == null
                    ? '未知'
                    : '$' + exact(r.gross_premium)
                  : '—'
              }
            />
            {observed && r.priced_contracts != null && (
              <RowDetail
                label="权利金计价覆盖"
                value={priceCoverage(
                  r.priced_contracts,
                  r.unpriced_contracts,
                  r.known_premium,
                  r.amount_reason,
                )}
              />
            )}
          </dl>
          {r.expiring && <Series row={r} link={link} />}
          <div className="rd-symbol-row">
            <SymbolBadge instrument={r.symbol} />
            <Link to={link({ view: 'tape', symbol: r.symbol })}>
              查看 {r.symbol} 大单 ›
            </Link>
          </div>
        </section>
      )}
      <LevelOne row={r} />
      <Hits row={r} link={link} />
    </div>
  );
}

export function Candidates({
  page,
  selection,
  link,
}: {
  page: RadarResponse;
  selection: RadarSelection;
  link: RadarLink;
}) {
  const { scope = 'all', symbol } = selection;
  const { offset, matched, rows } = page;
  const [expanded, setExpanded] = useState<string>();
  const zero = scope === 'expiring';
  const scan = selection.view === 'scan';
  const more = offset + pageSize < matched && offset + pageSize <= 100_000;
  return (
    <section
      className="rd-panel"
      data-scan={scan || undefined}
      aria-label="候选标的"
    >
      <div className="rd-between rd-pad rd-scopes">
        <nav className="rd-pills" aria-label="候选范围">
          {(Object.keys(scopes) as RadarScope[]).map((s) => (
            <Link
              key={s}
              aria-current={scope === s ? 'true' : undefined}
              to={link({ ...selection, scope: s, offset: 0 })}
            >
              {scopes[s]}
            </Link>
          ))}
        </nav>
        <small>
          {exact(matched)} 个匹配 ·{' '}
          {selection.board ? '按榜单原名次' : '按调度优先级'}
          {!scan && <span className="rd-narrow"> · 横滑看指标 →</span>}
        </small>
      </div>
      {zero && (
        <div className="rd-guide">
          <strong>0DTE · 今日最后可交易</strong>
          <span>
            上午结算系列可能次日到期。点实际期权根看两日
            OI。大单列包含全部期限。
          </span>
          {page.expirations !== 'connected' && (
            <span className="rd-caution">到期目录暂不完整，名单可能遗漏。</span>
          )}
        </div>
      )}
      {page.ib === 'disabled' && (
        <p className="rd-guide">
          IBKR 未启用，入池仅代表计划。盘中不会自动订阅底层行情。
        </p>
      )}
      {rows.length ? (
        <ScrollTable
          label={scan ? '扫描结果与实时覆盖' : '候选池与实时覆盖'}
          variant={scan ? 'scanner' : 'pool'}
        >
          <thead>
            <tr>
              <th>标的 / 分组</th>
              {scan && (
                <>
                  <th>{selection.board ? '榜单' : '最佳命中'} / 名次变化</th>
                  <th>3 分钟涨跌</th>
                </>
              )}
              <th>线路状态</th>
              <th>底层价 / 统计</th>
              {scan ? null : zero ? (
                <>
                  <th>实际期权根 · 到期日</th>
                  <th>0DTE 张数</th>
                </>
              ) : (
                <>
                  <th>盘前 RSI</th>
                  <th>RSI 30 参考价</th>
                </>
              )}
              <th>1 分 RSI</th>
              <th>{scan && zero ? '实际期权根 · 到期日' : '5 分 RSI'}</th>
              <th>分钟状态</th>
              <th>大单</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => {
              const open = expanded === r.symbol;
              const observed = r.flow_at != null && page.theta !== 'disabled';
              const m = r.latest;
              const id = 'radar-detail-' + i;
              const hit = selection.board
                ? r.scan_hits?.find((h) => h.code === selection.board)
                : r.scan_hits?.[0];
              return (
                <Fragment key={r.symbol}>
                  <tr className={open ? 'rd-selected' : ''}>
                    <th scope="row">
                      <button
                        type="button"
                        className="rd-expand"
                        aria-expanded={open}
                        aria-controls={open ? id : undefined}
                        onClick={() => setExpanded(open ? undefined : r.symbol)}
                      >
                        <span aria-hidden="true">{open ? '▾' : '▸'}</span>{' '}
                        {r.symbol}
                      </button>
                      <small className="rd-sub">
                        {groups[r.group]} · {r.score} 分
                        {r.expiring && r.group !== 'expiring' && !zero && (
                          <b className="rd-zero">0DTE</b>
                        )}
                      </small>
                    </th>
                    {scan && (
                      <>
                        <td>
                          {hit ? (
                            <>
                              <strong>{boards[hit.code]}</strong>
                              {(r.scan_hits?.length ?? 0) > 1 && (
                                <span className="rd-zero">
                                  {r.scan_hits?.length} 榜
                                </span>
                              )}
                              <div>
                                <Rank hit={hit} />
                              </div>
                            </>
                          ) : (
                            <span className="rd-muted">未命中榜单</span>
                          )}
                        </td>
                        <td>
                          <Move row={r} />
                          <small className="rd-sub">
                            {r.move_3m_pct != null && m
                              ? clock(m.end_minute) + ' 闭合'
                              : '无有效窗口'}
                          </small>
                        </td>
                      </>
                    )}
                    <td>
                      <span className="rd-state" data-line={r.state}>
                        {states[r.state]}
                      </span>
                      <small className="rd-sub">
                        {r.selected_since != null
                          ? instant(r.selected_since).slice(0, 5) + ' 入池'
                          : '未入池'}
                      </small>
                    </td>
                    <td
                      className={r.state === 'live' ? 'rd-bright' : 'rd-muted'}
                    >
                      <Quote row={r} />
                    </td>
                    {scan ? null : zero ? (
                      <>
                        <td>
                          <Series row={r} link={link} />
                        </td>
                        <td>{observed ? exact(r.zero_volume) : '—'}</td>
                      </>
                    ) : (
                      <>
                        <td>
                          <Rsi value={r.premarket?.rsi} />
                        </td>
                        <td>{exact(r.premarket?.oversold_at)}</td>
                      </>
                    )}
                    <td>
                      <Rsi value={scan && !r.ready ? undefined : m?.rsi_1m} />
                    </td>
                    <td>
                      {scan && zero ? (
                        <Series row={r} link={link} />
                      ) : (
                        <Rsi value={scan && !r.ready ? undefined : m?.rsi_5m} />
                      )}
                    </td>
                    <td>
                      {r.history_stopped ? (
                        <span className="rd-caution">历史停查</span>
                      ) : (
                        <span className={r.ready ? 'rd-up' : 'rd-muted'}>
                          {r.ready ? '已就绪' : m ? '未就绪' : '无分钟柱'}
                        </span>
                      )}
                      <small className="rd-sub">
                        {m
                          ? clock(m.end_minute) + ' · ' + r.consecutive + ' 根'
                          : '—'}
                      </small>
                    </td>
                    <td>
                      {r.alert_count > 0 && isOptionRoot(r.symbol) ? (
                        <Link
                          to={link({ view: 'tape', symbol: r.symbol })}
                          aria-label={
                            r.symbol + ' 大单 ' + r.alert_count + ' 条'
                          }
                        >
                          {exact(r.alert_count)} ↗
                        </Link>
                      ) : observed ? (
                        '0'
                      ) : (
                        '—'
                      )}
                    </td>
                  </tr>
                  {open && (
                    <tr id={id} className="rd-extra">
                      <td colSpan={9}>
                        <Detail row={r} link={link} page={page} />
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
          </tbody>
        </ScrollTable>
      ) : (
        <Empty
          title={
            offset
              ? '当前页已无记录'
              : zero
                ? '没有匹配的最后交易日合约'
                : scan
                  ? '没有符合当前筛选的标的'
                  : '未找到匹配候选'
          }
        >
          {symbol && isOptionRoot(symbol) && (
            <>
              未入池标的仍可能有
              <Link to={link({ view: 'tape', symbol })}>期权大单</Link>。{' '}
            </>
          )}
          {scan &&
            (offset > 0 ||
              scope !== 'all' ||
              symbol ||
              selection.board ||
              selection.focus !== 'scanned') && (
              <>
                <Link to={link({ view: 'scan' })}>重置扫描条件</Link>
                {' · '}
              </>
            )}
          <Link to={link({})}>返回全部候选</Link>
        </Empty>
      )}
      <div className="rd-between rd-pad">
        <small>
          {scan
            ? '点标的查看各榜名次、分钟线和期权明细。箭头表示排名变化。'
            : '点标的展开盘前因子、分钟线和期权明细。'}
          横线表示未观测。
        </small>
        {(more || offset > 0) && (
          <nav aria-label="候选分页" className="rd-inline">
            {offset > 0 && (
              <Link
                to={link({
                  ...selection,
                  offset: Math.max(0, offset - pageSize),
                })}
              >
                上一页
              </Link>
            )}
            <span>
              {rows.length ? offset + 1 : 0}–
              {rows.length ? offset + rows.length : 0} / {matched}
            </span>
            {more && (
              <Link to={link({ ...selection, offset: offset + pageSize })}>
                下一页
              </Link>
            )}
          </nav>
        )}
      </div>
    </section>
  );
}
