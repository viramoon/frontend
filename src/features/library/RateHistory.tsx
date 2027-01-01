import { useViewportTiers } from '../../hooks/useViewportTiers';
import { useState } from 'react';
import type {
  LibraryColumn,
  LibraryTable,
} from '../../api/generated/types.gen';
import { missingCell } from '../../api/libraryWeb';
import { compareDecimals, signedDecimalDelta } from '../../domain/decimal';
import { choiceLabels } from './tableValues';

type Point = { day: string; value: string; percent: number };
function Plot({ points, name }: { points: Point[]; name: string }) {
  const viewport = useViewportTiers();
  const [selected, pick] = useState<number>();
  const [hovered, setHovered] = useState<number>();
  const sliderIndex =
    selected === undefined
      ? points.length - 1
      : Math.min(selected, points.length - 1);
  const active =
    hovered === undefined ? sliderIndex : Math.min(hovered, points.length - 1);
  const x = (i: number) => (i * 600) / (points.length - 1);
  const y = (p: Point) => 120 - 1.2 * p.percent;
  const focus = points[active];
  const sliderFocus = points[sliderIndex];
  const stripPct = (s: string) => s.slice(0, -1).replaceAll(',', '');
  const spanDelta =
    points.length >= 2
      ? signedDecimalDelta(stripPct(focus.value), stripPct(points[0].value))
      : null;
  return (
    <div {...viewport} className="lib-history">
      <div
        className="lib-focus"
        data-hovered={hovered !== undefined ? 'true' : undefined}
      >
        <span>{focus.day}</span>
        <strong>{focus.value}</strong>
        {spanDelta && (
          <small
            className="lib-focus-delta"
            data-sign={
              spanDelta.sign > 0 ? 'up' : spanDelta.sign < 0 ? 'down' : 'flat'
            }
            aria-hidden="true"
          >
            较首期 {spanDelta.text} pp
          </small>
        )}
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
          onMouseLeave={() => setHovered(undefined)}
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
          {points.map((p, idx) => (
            <circle
              key={p.day}
              className="lib-hit-dot"
              cx={x(idx)}
              cy={y(p)}
              r="12"
              fill="transparent"
              onMouseEnter={() => setHovered(idx)}
              onClick={() => pick(idx)}
            />
          ))}
        </svg>
      </div>
      <input
        type="range"
        aria-label={name + '观察日'}
        aria-valuetext={sliderFocus.day + ' ' + sliderFocus.value}
        min={0}
        max={points.length - 1}
        value={sliderIndex}
        onChange={(e) => {
          setHovered(undefined);
          pick(Number(e.target.value));
        }}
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

type Series = {
  table: LibraryTable;
  rows: string[][];
  date: number;
  group: number;
  days: ReadonlyMap<string, string | undefined>;
  columns?: LibraryColumn[];
};

function trend(
  { table, rows, date, group, columns, days }: Series,
  name: string,
) {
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
    const day = days.get(row[date]);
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
  const labels = choiceLabels(measures, '指标');
  const name = measures.includes(column) ? column : measures[0];
  // A selected metric can be sparse or invalid even when others are usable.
  // Validate that one series independently and keep the selector mounted.
  const result = trend(series, name);
  return (
    <div className="lib-trend">
      <label>
        走势指标
        <select value={name} onChange={(e) => setColumn(e.target.value)}>
          {measures.map((m, i) => (
            <option key={m} value={m}>
              {labels[i]}
            </option>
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
            name={labels[measures.indexOf(name)]}
          />
          <small>按有值的观察日等距排列。拖动滑块或按方向键查看数值。</small>
        </>
      )}
    </div>
  );
}
