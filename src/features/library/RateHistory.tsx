import { useState } from 'react';
import type {
  LibraryColumn,
  LibraryTable,
} from '../../api/generated/types.gen';
import { missingCell } from '../../api/libraryWeb';
import { compareDecimals } from '../../domain/decimal';
import { sessionDate } from '../../domain/sessionDate';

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

// Match the Web publisher's percent grammar before normalizing a v2 value.
// A leading sign and complete thousands groups are legal. Spaces are not.
function percent(value: string, declared: boolean) {
  if (declared) {
    if (
      value.length - 1 > 128 ||
      !/^[+-]?(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?%$/.test(value)
    )
      return null;
  } else if (!/^\d+(\.\d+)?%$/.test(value)) return null;
  const raw = value.slice(0, -1).replace(/^\+/, '').replaceAll(',', '');
  const lower = compareDecimals(raw, '0');
  const upper = compareDecimals(raw, '100');
  if (lower == null || lower < 0 || upper == null || upper > 0) return null;
  // Only SVG coordinates may use approximate values.
  return Number(raw);
}

// A display date column may contain timestamps in text cells, but an
// identifier or an arbitrary suffix is not an observation. Keep the stated
// calendar day, including when the offset would put it on another UTC day.
const displayDate =
  /^(\d{4}-\d{2}-\d{2})(?:[T ](?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d+)?)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)?)?$/i;
function observationDay(value: string, column?: LibraryColumn) {
  if (column && column.kind !== 'text' && column.kind !== 'date') return;
  const day = column?.kind === 'date' ? value : displayDate.exec(value)?.[1];
  return day && !day.startsWith('0000') && sessionDate(day) ? day : undefined;
}

type Series = {
  table: LibraryTable;
  rows: string[][];
  date: number;
  group: number;
  columns?: LibraryColumn[];
};

function trend({ table, rows, date, group, columns }: Series, name: string) {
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
    return '选择单一' + table.category_column + '查看比率走势。';
  if (
    group >= 0 &&
    columns &&
    observations.some((r) => missingCell(r[group], columns[group]))
  )
    return '类别缺失，无法确认单一序列。';
  const points: Point[] = [];
  const seen = new Set<string>();
  for (const row of observations) {
    const value = columns ? row[index] : row[index].trim();
    if (!value) continue;
    const day = observationDay(row[date], columns?.[date]);
    if (!day) return '观察日期无效，请核对原表。';
    if (seen.has(day)) return '观察日期重复，请缩小筛选范围或核对原表。';
    seen.add(day);
    const rate = percent(value, columns != null);
    if (rate == null)
      return '百分比格式或范围无效，请核对原表中的 0% 至 100% 数值。';
    points.push({ day, value, percent: rate });
  }
  if (points.length < 4) return '有效观察不足 4 个，请核对缺失值或调整筛选。';
  points.sort((a, b) => a.day.localeCompare(b.day));
  return { points, category: observations[0]?.[group] };
}

export function RateHistory(series: Series) {
  const { table, columns } = series;
  const [column, setColumn] = useState('');
  const measures = table.columns.filter(
    (c, i) =>
      /(胜率|覆盖率|命中率|正确率)/.test(c) &&
      (!columns || (columns[i].kind === 'percent' && columns[i].unit === '%')),
  );
  if (!measures.length) return null;
  const name = measures.includes(column) ? column : measures[0];
  // A selected metric can be sparse or invalid even when others are usable.
  // Validate that one series independently and keep the selector mounted.
  const result = trend(series, name);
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
      {typeof result === 'string' ? (
        <p className="lib-hint" role="status">
          {result}
        </p>
      ) : (
        <>
          <Plot
            key={[
              name,
              result.points.length,
              result.points.at(-1)?.day,
              result.points[0].day,
              result.category,
            ].join('/')}
            points={result.points}
            name={name}
          />
          <small>按有值的观察日等距排列。拖动滑块或按方向键查看数值。</small>
        </>
      )}
    </div>
  );
}
