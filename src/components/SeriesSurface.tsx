import { useState } from 'react';
import {
  compareDecimals,
  decimalDivide,
  decimalSubtract,
  fixedDecimal,
} from '../domain/decimal';
import type {
  OptionOverlayView,
  SurfacePoint,
} from '../domain/research/lineage';

const seriesKey = (p: SurfacePoint) => [p.listingRoot, p.contractId].join('|');
type Plot = { marks: readonly SurfacePoint[]; term: boolean };

function span(values: readonly string[]) {
  const sorted = [...values].sort((a, b) => compareDecimals(a, b) ?? 0);
  return { lo: sorted[0], hi: sorted.at(-1)! };
}

// Only display coordinates are rounded to pixels. Labels, amounts and option
// keys stay in the original fixed-point representation.
function position(text: string, low: string, high: string) {
  const x = fixedDecimal(text),
    lo = fixedDecimal(low),
    hi = fixedDecimal(high);
  if (!x || !lo || !hi) return 500;
  const n = decimalDivide(decimalSubtract(x, lo), decimalSubtract(hi, lo), 3);
  return n ? Number(n.units) : 500;
}

function Projection({ marks, term }: Plot) {
  if (!marks.length) return null;
  const iv = span(marks.map((m) => m.iv));
  const strike = span(marks.map((m) => m.strike));
  const minDate = marks[0].expiry,
    maxDate = marks[marks.length - 1].expiry;
  const x = (mark: SurfacePoint) =>
    term
      ? position(
          String(Date.parse(mark.expiry)),
          String(Date.parse(minDate)),
          String(Date.parse(maxDate)),
        )
      : position(mark.strike, strike.lo, strike.hi);
  const label = term ? '期限结构' : '行权价与隐含波动率';
  const flat = compareDecimals(iv.lo, iv.hi) === 0;
  const single = term
    ? minDate === maxDate
    : compareDecimals(strike.lo, strike.hi) === 0;
  return (
    <section className="series-plot" aria-label={label}>
      <div className="series-legend">
        <strong>{label}</strong>
        <span>
          <i aria-hidden="true">●</i> Call <b aria-hidden="true">◆</b> Put
        </span>
      </div>
      <div className="series-axes">
        <div className="series-iv">
          <span title={'IV ' + iv.hi}>IV {iv.hi}</span>
          {!flat && <span title={'IV ' + iv.lo}>IV {iv.lo}</span>}
        </div>
        <svg role="img" aria-label={label + '，实际观测点详见表格'}>
          {[10, 50, 90].map((y) => (
            <line
              key={y}
              x1="4%"
              x2="96%"
              y1={y + '%'}
              y2={y + '%'}
              stroke="currentColor"
              strokeDasharray="3 4"
              opacity=".28"
            />
          ))}
          {marks.map((m) => {
            // Coordinates are ratios of the plot only. Text and markers
            // retain their physical size even on the narrowest layout.
            const px = 4 + (x(m) * 92) / 1000;
            const py = 90 - (position(m.iv, iv.lo, iv.hi) * 80) / 1000;
            return (
              <g
                key={seriesKey(m)}
                style={{ transform: 'translate(' + px + '%, ' + py + '%)' }}
              >
                <title>{m.contractId + ' · IV ' + m.iv}</title>
                {m.right === 'C' ? (
                  <circle r="4" />
                ) : (
                  <path d="M0 -5 5 0 0 5 -5 0Z" />
                )}
              </g>
            );
          })}
        </svg>
        <div className="series-domain">
          <span>{term ? minDate : strike.lo}</span>
          {!single && <span>{term ? maxDate : strike.hi}</span>}
        </div>
      </div>
    </section>
  );
}

export function SeriesSurface({ data }: { data: OptionOverlayView }) {
  const [selection, setSelection] = useState('');
  const expiries = Array.from(new Set(data.smile.map((m) => m.expiry))).sort();
  if (!expiries.length) return null;
  const expiry = expiries.includes(selection) ? selection : expiries[0];
  const visible = data.smile.filter((m) => m.expiry === expiry);
  return (
    <div className="series-panel">
      <div className="series-legend">
        <strong>{data.listingRoot} · 隐含波动率</strong>
        <label>
          观察到期日{' '}
          <select value={expiry} onChange={(e) => setSelection(e.target.value)}>
            {expiries.map((d) => (
              <option key={d}>{d}</option>
            ))}
          </select>
        </label>
      </div>
      <div className="series-grid">
        {data.terms.length ? (
          <Projection marks={data.terms} term />
        ) : (
          <p>无可核验的底层参考价，无法选取平值合约。</p>
        )}
        <Projection marks={visible} term={false} />
      </div>
      <details>
        <summary>查看原始曲面点 · 每个期限取最近平值，缺失处不插值</summary>
        <div
          className="result-table-wrap"
          role="region"
          aria-label="曲面原始观测点"
          tabIndex={0}
        >
          <table className="result-table">
            <thead>
              <tr>
                <th>类型</th>
                <th>实际合约</th>
                <th>行权价</th>
                <th>IV</th>
              </tr>
            </thead>
            <tbody>
              {[data.terms, visible].map((group, i) =>
                group.map((m) => (
                  <tr key={String(i) + seriesKey(m)}>
                    <td>{i ? '微笑' : '期限'}</td>
                    <td>
                      <code>{m.contractId}</code>
                    </td>
                    <td data-label="行权价">{m.strike}</td>
                    <td data-label="IV">{m.iv}</td>
                  </tr>
                )),
              )}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  );
}
