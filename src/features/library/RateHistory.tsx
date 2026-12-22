import { useState } from 'react';
import type {
  LibraryColumn,
  LibraryTable,
} from '../../api/generated/types.gen';
import { missingCell } from '../../api/libraryWeb';
import { compareDecimals } from '../../domain/decimal';

type Point = { day: string; value: string; percent: number };
function Plot({ points, name }: { points: Point[]; name: string }) {
  const [selected, pick] = useState<number>();
  const active =
    selected === undefined
      ? points.length - 1
      : Math.min(selected, points.length - 1);
  const x = (i: number) => (i * 600) / (points.length - 1);
  const y = (p: Point) => 120 - 1.2 * p.percent;
  const focus = points[active];
  return (
    <div className="lib-history">
      <div className="lib-focus">
        <span>{focus.day}</span>
        <strong>{focus.value}</strong>
      </div>
      <div className="lib-plot">
        <div aria-hidden="true">
          <span>100%</span>
          <span>50%</span>
          <span>0%</span>
        </div>
        <svg
          viewBox="0 -6 600 132"
          preserveAspectRatio="none"
          role="img"
          aria-label={name + '按日期排列'}
        >
          {[0, 60, 120].map((v) => (
            <line
              key={v}
              x1="0"
              x2="600"
              y1={v}
              y2={v}
              stroke="var(--line)"
              strokeDasharray={v === 60 ? '5 4' : undefined}
            />
          ))}
          <polyline
            points={points.map((p, i) => x(i) + ',' + y(p)).join(' ')}
            fill="none"
            stroke="var(--chart-gain-ink)"
            strokeWidth="2.2"
            vectorEffect="non-scaling-stroke"
          />
          <line
            x1={x(active)}
            x2={x(active)}
            y1={0}
            y2={120}
            stroke="var(--chart-line-benchmark)"
            strokeWidth="1.5"
            vectorEffect="non-scaling-stroke"
          />
          <circle
            cx={x(active)}
            cy={y(focus)}
            r="4"
            fill="var(--chart-line-benchmark)"
          />
        </svg>
      </div>
      <input
        type="range"
        aria-label={name + '观察日'}
        aria-valuetext={focus.day + ' ' + focus.value}
        min={0}
        max={points.length - 1}
        value={active}
        onChange={(e) => pick(Number(e.target.value))}
      />
      <div className="lib-axis">
        <span>{points[0].day}</span>
        <span>{points.at(-1)?.day}</span>
      </div>
    </div>
  );
}

export function RateHistory({
  table,
  rows,
  date,
  group,
  columns,
}: {
  table: LibraryTable;
  rows: string[][];
  date: number;
  group: number;
  columns?: LibraryColumn[];
}) {
  const [column, setColumn] = useState('');
  const measures = table.columns.filter((c) =>
    /(胜率|覆盖率|命中率|正确率)/.test(c),
  );
  if (!measures.length || rows.length < 4) return null;
  const name = measures.includes(column) ? column : measures[0];
  const index = table.columns.indexOf(name);
  // Missing markers apply to the source text, before trimming a rate or
  // extracting a day. An ISO date or an ordinary percent can be a marker.
  const observations = columns
    ? rows.filter(
        (r) =>
          !missingCell(r[date], columns[date]) &&
          !missingCell(r[index], columns[index]),
      )
    : rows;
  if (group >= 0 && new Set(observations.map((r) => r[group])).size > 1)
    return (
      <p className="lib-hint">选择单一{table.category_column}查看比率走势。</p>
    );
  const points: Point[] = [];
  for (const row of observations) {
    const day = row[date].slice(0, 10);
    const value = row[index].trim();
    if (!value) continue;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !/^\d+(\.\d+)?%$/.test(value))
      return null;
    const raw = value.slice(0, -1);
    const bound = compareDecimals(raw, '100');
    if (bound == null || bound > 0) return null;
    // Only SVG coordinates may use approximate values.
    points.push({ day, value, percent: Number(raw) });
  }
  if (
    points.length < 4 ||
    new Set(points.map((p) => p.day)).size !== points.length
  )
    return null;
  points.sort((a, b) => a.day.localeCompare(b.day));
  return (
    <div className="lib-trend">
      <label>
        走势指标
        <select value={name} onChange={(e) => setColumn(e.target.value)}>
          {measures.map((m) => (
            <option key={m}>{m}</option>
          ))}
        </select>
      </label>
      <Plot
        key={[
          name,
          points.length,
          points.at(-1)?.day,
          points[0].day,
          observations[0]?.[group],
        ].join('/')}
        points={points}
        name={name}
      />
      <small>按有值的观察日等距排列。拖动滑块或按方向键查看数值。</small>
    </div>
  );
}
