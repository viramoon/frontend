import { Link, useNavigate } from 'react-router-dom';
import type {
  RadarBoard,
  RadarFocus,
  RadarHit,
  RadarResponse,
  RadarRow,
  ScannerCode,
} from '../../api/generated/types.gen';
import { decimalBarPercent } from '../../domain/decimal';
import {
  boards,
  boardStates,
  exact,
  focuses,
  instant,
  tone,
  type RadarSelection,
  type RadarLink,
} from './model';

type Props = {
  page: RadarResponse;
  selection: RadarSelection;
  link: RadarLink;
};

function Board({
  item,
  selection,
  link,
}: {
  item: RadarBoard;
  selection: RadarSelection;
  link: RadarLink;
}) {
  const { code, state, matched, selected, live, updated_ms } = item;
  const current = selection.board === code;
  const active = state === 'active';
  return (
    <Link
      className="rd-board"
      data-board={state}
      aria-current={current ? 'true' : undefined}
      to={link({ ...selection, board: code, offset: 0 })}
      title={code + ' · ' + boardStates[state]}
    >
      <span className="rd-between">
        <strong>{boards[code]}</strong>
        <small>{instant(updated_ms)}</small>
      </span>
      {active ? (
        <span className="rd-board-count">
          <b>{matched}</b> 上榜
          <span>{selected} 入池</span>
          <span>{live} 实时</span>
        </span>
      ) : (
        <span
          className={
            state === 'paused' || state === 'connecting'
              ? 'rd-muted'
              : 'rd-caution'
          }
        >
          {boardStates[state]}
        </span>
      )}
      <span className="rd-board-meter" aria-hidden="true">
        <i style={{ flexGrow: live }} />
        <i style={{ flexGrow: selected - live }} />
        <i style={{ flexGrow: matched - selected }} />
      </span>
    </Link>
  );
}

export function Scanner({ page, selection, link }: Props) {
  const navigate = useNavigate();
  const { scanner: s, motion: m } = page;
  const { focus = 'scanned', board } = selection;
  const active = s?.boards.filter((b) => b.state === 'active').length ?? 0;
  const selected = s?.boards.find((b) => b.code === board);
  const counts = {
    scanned: s?.matched,
    multiple: s?.multiple,
    rapid_up: m?.up,
    rapid_down: m?.down,
  };
  const rapid = focus === 'rapid_up' || focus === 'rapid_down';
  return (
    <section className="rd-panel rd-scanner" aria-labelledby="rd-scan">
      <div className="rd-between">
        <h2 id="rd-scan">
          IBKR 美股扫描
          {s && (
            <small>
              {active} / {s.boards.length} 榜接收中
            </small>
          )}
        </h2>
        {s && (
          <div className="rd-inline rd-scan-totals">
            <span>今日累计 {exact(s.seen)}</span>
            <span>
              当前去重 <b>{s.matched}</b>
            </span>
            <span>
              已入池 <b>{s.selected}</b>
            </span>
            <span>
              实时 <b>{s.live}</b>
            </span>
          </div>
        )}
      </div>
      {s ? (
        <>
          <select
            className="rd-picker"
            aria-label="快速选择榜单"
            value={board ?? ''}
            onChange={(event) => {
              const value = event.currentTarget.value;
              void navigate(
                link({
                  ...selection,
                  board: s.boards.find((b) => b.code === value)?.code,
                  offset: 0,
                }),
              );
            }}
          >
            <option value="">不限榜单 · {s.boards.length} 个方向</option>
            {board && !selected && (
              <option value={board}>{boards[board]}（未配置）</option>
            )}
            {s.boards.map((b) => (
              <option key={b.code} value={b.code}>
                {boards[b.code]}（
                {b.state === 'active'
                  ? b.matched + ' 上榜 / ' + b.live + ' 实时'
                  : boardStates[b.state]}
                ）
              </option>
            ))}
          </select>
          <nav aria-label="扫描榜单" className="rd-boards">
            {s.boards.map((item) => (
              <Board
                key={item.code}
                item={item}
                link={link}
                selection={selection}
              />
            ))}
          </nav>
        </>
      ) : (
        <p className="rd-muted">
          市场扫描未启用。
          {m
            ? '仍可查看已获得实时行情的标的在 3 分钟内的涨跌。'
            : '请核对 IBKR 数据源和扫描配置。'}
        </p>
      )}
      <nav className="rd-pills rd-focus" aria-label="扫描方向">
        {(Object.keys(focuses) as RadarFocus[]).map((f) => (
          <Link
            key={f}
            to={link({ ...selection, focus: f, offset: 0 })}
            aria-current={f === focus ? 'true' : undefined}
          >
            {focuses[f]}{' '}
            <b
              className={
                f === 'rapid_up' ? 'rd-up' : f === 'rapid_down' ? 'rd-down' : ''
              }
            >
              {exact(counts[f])}
            </b>
          </Link>
        ))}
        <small>
          数字为全池统计 ·{' '}
          {m ? exact(m.measured) + ' 个可计算涨跌' : '分钟监控未启用'}
        </small>
      </nav>
      <div className="rd-inline">
        {board && (
          <>
            <strong>
              {boards[board]} ·{' '}
              {selected ? boardStates[selected.state] : '未配置'}
            </strong>
            <Link to={link({ ...selection, board: undefined, offset: 0 })}>
              清除榜单 ×
            </Link>
          </>
        )}
        <small>
          {rapid
            ? '全池实时标的含指数和期货，选榜后仅看该榜。连续 4 个闭合分钟收盘价，3 分钟涨跌达到 ±1% 才计入。'
            : '点榜单按原名次查看。速率榜只表示成交活跃度，价格来自独立行情线。'}
        </small>
      </div>
      {rapid && selection.scope === 'waiting' && (
        <p className="rd-caution">
          候补没有实时行情线，无法计算 3 分钟涨跌。
          <Link to={link({ ...selection, scope: 'live', offset: 0 })}>
            切换到实时 ›
          </Link>
        </p>
      )}
      <details className="rd-plan">
        <summary>备选扫描方向与配置</summary>
        <p>
          最多同时运行 10
          榜。想看开盘缺口，可将开盘以来涨跌换成双向跳空。关注资金活跃度，可用美元成交额替换成交量。关注波动率，可搭配隐波下降与隐波相对历史水平。
        </p>
        <p>
          在服务端私有配置 <code>ib.scanner.codes</code>{' '}
          中替换代码。实际支持情况由 TWS 或 Gateway
          参数目录和数据权限决定。此页只筛选已接收的数据。
        </p>
        <ul>
          {(Object.keys(boards) as ScannerCode[]).map((code) => (
            <li key={code}>
              <span>
                {boards[code]}{' '}
                {s?.boards.some((b) => b.code === code) && (
                  <small className="rd-blue">已配置</small>
                )}
              </span>
              <code>{code}</code>
            </li>
          ))}
        </ul>
      </details>
    </section>
  );
}

export function Rank({ hit }: { hit: RadarHit }) {
  const { previous_rank: previous, rank, streak } = hit;
  const diff = previous == null ? 0 : previous - rank;
  return (
    <>
      <b>#{rank}</b>{' '}
      <span className={diff > 0 ? 'rd-blue' : 'rd-muted'}>
        {previous == null
          ? '新上榜'
          : diff > 0
            ? '↑ ' + diff
            : diff < 0
              ? '↓ ' + -diff
              : '持平'}
      </span>
      <small className="rd-sub">
        {previous != null && '上批 #' + previous + ' · '}连续 {streak} 批
      </small>
    </>
  );
}

export function Move({ row }: { row: RadarRow }) {
  const pct = row.move_3m_pct;
  if (pct == null) return <>—</>;
  const cls = tone(pct);
  const barPct = decimalBarPercent(pct, '5');
  return (
    <span className="rd-move-cell">
      <span className={cls}>{exact(pct, true)}%</span>
      {barPct > 0 && (
        <span className="rd-move-bar" aria-hidden="true">
          <i className={cls} style={{ width: `${barPct}%` }} />
        </span>
      )}
    </span>
  );
}

export function Hits({ row, link }: { row: RadarRow; link: RadarLink }) {
  if (!row.scan_hits?.length) return null;
  return (
    <section className="rd-hit-detail">
      <h3>
        当前命中 <small>共 {row.scan_hits.length} 榜 · 箭头表示名次变化</small>
      </h3>
      <ul>
        {row.scan_hits.map((h) => (
          <li key={h.code}>
            <Link to={link({ view: 'scan', board: h.code })}>
              {boards[h.code]} ↗
            </Link>
            <span>
              <Rank hit={h} />
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
