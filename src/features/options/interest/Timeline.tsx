import {
  useMemo,
  useState,
  type KeyboardEvent,
  type PointerEvent,
} from 'react';
import type {
  InterestDay,
  InterestPoint,
  InterestWindow,
} from '../../../api/generated/types.gen';
import { DataState } from '../../../components/TerminalStates';
import { Table } from '../web/ReadComponents';
import { chartModel, type Track } from './chart';
import {
  aligned,
  clock,
  direction,
  eastern,
  formatCount,
  metricNames,
  total,
  valueAt,
  type AlignedRow,
  type Metric,
} from './model';

function DayReading({
  side,
  day,
  point,
  metric,
}: {
  side: Track;
  day?: InterestDay | null;
  point?: InterestPoint;
  metric: Metric;
}) {
  const value = valueAt(point, metric === 'change' ? 'total' : metric);
  return (
    <div>
      <span>
        <i className={'oi-key ' + side} />
        {day?.session_date ?? '对比日未采集'}
      </span>
      <strong>{formatCount(value)}</strong>
      <small>
        {point
          ? eastern(point.observed_at) +
            ' ET · ' +
            point.observed_contracts +
            '/' +
            day?.candidate_contracts +
            ' 份合约'
          : '该时段无读数'}
      </small>
    </div>
  );
}

function PointTable({
  rows,
  window,
}: {
  rows: AlignedRow[];
  window: InterestWindow;
}) {
  return (
    <details className="oi-series-data">
      <summary>查看逐时读数 · {rows.length} 个时段</summary>
      <Table
        label="按美东时间对齐的持仓量"
        headers={[
          '美东时间',
          '观察日合计',
          '观察日 Call',
          '观察日 Put',
          '观察日覆盖',
          '对比日合计',
          '对比日 Call',
          '对比日 Put',
          '对比日覆盖',
          '同合约变化',
          '可比数',
        ]}
      >
        {rows.map(({ minute, current, previous }) => (
          <tr key={minute}>
            <th scope="row">{clock(minute)}</th>
            {[current, previous].flatMap((point, i) => [
              <td key={i + '-total'}>{formatCount(total(point))}</td>,
              <td key={i + '-call'}>{formatCount(point?.calls)}</td>,
              <td key={i + '-put'}>{formatCount(point?.puts)}</td>,
              <td key={i + '-coverage'}>
                {point
                  ? point.observed_contracts +
                    '/' +
                    (i ? window.previous : window.current)?.candidate_contracts
                  : '—'}
              </td>,
            ])}
            <td className={direction(total(current?.change))}>
              {formatCount(total(current?.change), true)}
            </td>
            <td>{current?.change?.matched_contracts ?? '—'}</td>
          </tr>
        ))}
      </Table>
    </details>
  );
}

function Plot({
  rows,
  window,
  metric,
  split,
}: {
  rows: AlignedRow[];
  window: InterestWindow;
  metric: Metric;
  split: boolean;
}) {
  const model = useMemo(
    () => chartModel(rows, metric, split, window.bucket_minutes),
    [rows, metric, split, window.bucket_minutes],
  );
  const [picked, setPicked] = useState<{ minute: number; side: Track } | null>(
    null,
  );
  if (!model)
    return (
      <DataState
        kind="empty"
        title={
          metric === 'change'
            ? '暂无同一时段的可比合约'
            : '该方向暂无持仓量读数'
        }
        detail="缺失值不会按零绘制。"
      />
    );
  const { cursors, tracks, paths, axis, x, labels, separate } = model;
  const requested =
    picked &&
    cursors.find(
      (c) =>
        c.minute === picked.minute && (!separate || picked.side === c.side),
    );
  const cursor =
    requested ||
    cursors
      .slice()
      .reverse()
      .find((c) => rows[c.index].current && c.side === 'current') ||
    cursors[cursors.length - 1];
  const active = cursors.indexOf(cursor);
  const row = rows[cursor.index];
  const difference = row.current?.change;
  const delta =
    metric === 'calls' || metric === 'puts'
      ? difference?.[metric]
      : total(difference);
  const signed = metric === 'change';
  function pointAt(event: PointerEvent<HTMLDivElement>) {
    const rect = event.currentTarget.getBoundingClientRect();
    if (rect.width < 1) return;
    const pos = (event.clientX - rect.left) / rect.width;
    setPicked(
      cursors.reduce((prev, node) =>
        Math.abs(prev.pos - pos) < Math.abs(node.pos - pos) ? prev : node,
      ),
    );
  }
  function move(event: KeyboardEvent<HTMLDivElement>) {
    const index: Record<string, number> = {
      ArrowLeft: active - 1,
      ArrowDown: active - 1,
      ArrowUp: active + 1,
      ArrowRight: active + 1,
      Home: 0,
      End: cursors.length - 1,
      PageUp: active + 6,
      PageDown: active - 6,
    };
    if (!Object.hasOwn(index, event.key)) return;
    event.preventDefault();
    setPicked(
      cursors[Math.max(0, Math.min(index[event.key], cursors.length - 1))],
    );
  }
  const label = clock(row.minute) + ' ET';
  const tickText = (value: bigint) => formatCount(value, signed);
  const wide = axis.ticks.some((tick) => tickText(tick).length > 11);
  const base = wide ? axis.ticks[0] : 0n;
  return (
    <>
      <div className="oi-tracker">
        <div className="oi-picked">
          <span>{window.bucket_minutes} 分钟区间</span>
          <strong>{label}</strong>
          <button
            type="button"
            disabled={!picked}
            onClick={() => setPicked(null)}
          >
            跟随最新
          </button>
        </div>
        <DayReading
          side="current"
          day={window.current}
          point={row.current}
          metric={metric}
        />
        <DayReading
          side="previous"
          day={window.previous}
          point={row.previous}
          metric={metric}
        />
        <div>
          <span>同合约变化</span>
          <strong className={direction(delta)}>
            {formatCount(delta, true)}
          </strong>
          <small>
            {difference
              ? '双日匹配 ' + difference.matched_contracts + ' 份合约'
              : '无可比读数'}
          </small>
        </div>
      </div>
      {wide && (
        <p className="oi-hint">
          纵轴基准 {formatCount(base)} 张，刻度显示相对基准的变化。
        </p>
      )}
      {separate && (
        <div className="oi-split-head">
          <span>{window.previous?.session_date}</span>
          <span>{window.current.session_date}</span>
        </div>
      )}
      <div className="oi-chart-area">
        <div
          className="oi-plot"
          role="slider"
          tabIndex={0}
          aria-label="按美东时段检查持仓量"
          aria-valuemin={0}
          aria-valuemax={cursors.length - 1}
          aria-valuenow={active}
          aria-valuetext={
            label +
            '，观察日 ' +
            formatCount(valueAt(row.current, signed ? 'total' : metric)) +
            '，对比日 ' +
            formatCount(valueAt(row.previous, signed ? 'total' : metric)) +
            '，变化 ' +
            formatCount(delta, true)
          }
          onKeyDown={move}
          onPointerMove={pointAt}
          onPointerDown={pointAt}
        >
          {axis.ticks.map((tick) => {
            const text = formatCount(tick - base, wide || signed);
            return (
              <div
                key={String(tick)}
                className={'oi-gridline' + (tick === 0n ? ' zero' : '')}
                style={{ top: axis.y(tick) * 100 + '%' }}
              >
                <span title={tickText(tick)}>
                  {text.length > 12
                    ? text.slice(0, 5) + '…' + text.slice(-3)
                    : text}
                </span>
              </div>
            );
          })}
          {labels.map(({ minute, x }, i) => (
            <span
              key={i}
              className={'oi-x-label' + (i % 2 ? ' secondary' : '')}
              style={{ left: x * 100 + '%' }}
            >
              {clock(minute)}
            </span>
          ))}
          {separate && <i className="oi-split" />}
          <svg
            viewBox="0 0 1000 220"
            preserveAspectRatio="none"
            aria-hidden="true"
          >
            {paths.map(
              ({ side, line, dots }) =>
                line && (
                  <g key={side} className={side}>
                    <path
                      d={line}
                      fill="none"
                      strokeWidth={2.4}
                      strokeDasharray={side === 'previous' ? '7 4' : undefined}
                      vectorEffect="non-scaling-stroke"
                    />
                    <path
                      d={dots}
                      fill="none"
                      strokeWidth={rows.length > 80 ? 3.5 : 5.5}
                      strokeLinecap="round"
                      vectorEffect="non-scaling-stroke"
                    />
                  </g>
                ),
            )}
          </svg>
          {tracks.map((side) => {
            const value = valueAt(row[side], metric);
            const left = x(row.minute, side) * 100 + '%';
            return (
              <div key={side}>
                {(separate || side === 'current') && (
                  <i className="oi-cursor" style={{ left }} />
                )}
                {value !== null && (
                  <i
                    className={'oi-cursor-mark ' + side}
                    style={{ left, top: axis.y(value) * 100 + '%' }}
                  />
                )}
              </div>
            );
          })}
        </div>
      </div>
      <div className="oi-plot-caption">
        <span>
          {signed ? '同合约差值' : '已观测持仓量'}范围{' '}
          {formatCount(model.low, signed)} 至 {formatCount(model.high, signed)}{' '}
          张
        </span>
        <span>美东时间 ET · 移动指针、轻触或使用方向键查看</span>
      </div>
    </>
  );
}

export function Timeline({ window }: { window: InterestWindow }) {
  const [metric, setMetric] = useState<Metric>('total');
  const [split, setSplit] = useState(false);
  const rows = useMemo(() => aligned(window), [window]);
  const splitAvailable = Boolean(
    window.previous?.points.length &&
      window.current.points.length &&
      metric !== 'change',
  );
  return (
    <section
      id="oi-axis"
      className="option-panel oi-timeline"
      aria-label="持仓量时间轴"
    >
      <div className="oi-row">
        <h2>
          持仓量时间轴 <small>OI · 张</small>
        </h2>
        <div className="oi-segments" role="group" aria-label="持仓量指标">
          {(Object.keys(metricNames) as Metric[]).map((key) => (
            <button
              key={key}
              type="button"
              aria-pressed={metric === key}
              onClick={() => setMetric(key)}
            >
              {metricNames[key]}
            </button>
          ))}
        </div>
        {splitAvailable && (
          <div className="oi-segments" role="group" aria-label="时间轴布局">
            <button
              type="button"
              aria-pressed={!split}
              onClick={() => setSplit(false)}
            >
              同刻叠加
            </button>
            <button
              type="button"
              aria-pressed={split}
              onClick={() => setSplit(true)}
            >
              按日排列
            </button>
          </div>
        )}
      </div>
      <Plot
        rows={rows}
        window={window}
        metric={metric}
        split={split && splitAvailable}
      />
      <p className="oi-hint">
        每 {window.bucket_minutes}{' '}
        分钟按合约保留最后读数。缺报和覆盖数变化处断线，空档不补值。同合约差值比较两日相同时段都已观测的合约。
      </p>
      {rows.length > 0 && <PointTable rows={rows} window={window} />}
    </section>
  );
}
