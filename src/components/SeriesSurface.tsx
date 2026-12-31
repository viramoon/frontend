import { useState } from 'react';
import { useViewportTiers } from '../hooks/useViewportTiers';
import { OptionSurface } from './OptionSurface';
import {
  compareDecimals,
  decimalDivide,
  decimalSubtract,
  fixedDecimal,
  formatStat,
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
const coordinateScale = 1_000_000;
function position(text: string, low: string, high: string) {
  const x = fixedDecimal(text),
    lo = fixedDecimal(low),
    hi = fixedDecimal(high);
  if (!x || !lo || !hi) return coordinateScale / 2;
  const n = decimalDivide(decimalSubtract(x, lo), decimalSubtract(hi, lo), 6);
  return n ? Number(n.units) : coordinateScale / 2;
}

function Projection({ marks, term }: Plot) {
  const viewport = useViewportTiers();
  const [hoveredKey, setHoveredKey] = useState<string | null>(null);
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
  const hovered = hoveredKey
    ? marks.find((m) => seriesKey(m) === hoveredKey)
    : undefined;
  const hoveredPx = hovered ? 4 + (x(hovered) * 92) / coordinateScale : null;
  const hoveredPy = hovered
    ? 90 - (position(hovered.iv, iv.lo, iv.hi) * 80) / coordinateScale
    : null;
  return (
    <section
      {...viewport}
      className="series-plot"
      aria-label={label}
      data-series={term ? 'term' : 'smile'}
      data-point-count={marks.length}
    >
      <div className="series-legend">
        <strong>{label}</strong>
        <span className="series-legend-keys">
          <i aria-hidden="true">●</i> Call <b aria-hidden="true">◆</b> Put
        </span>
      </div>
      {hovered && (
        <div className="series-hover-readout" aria-hidden="true">
          <span>{hovered.right === 'C' ? 'Call' : 'Put'}</span>
          <span>
            {term ? hovered.expiry : `K ${formatStat(hovered.strike, 2)}`}
          </span>
          <span title={`原始 IV ${hovered.iv}`}>
            IV {formatStat(hovered.iv, 4)}
          </span>
        </div>
      )}
      <div className="series-axes">
        <div className="series-iv">
          <span title={'IV ' + iv.hi}>IV {formatStat(iv.hi, 4)}</span>
          {!flat && (
            <span title={'IV ' + iv.lo}>IV {formatStat(iv.lo, 4)}</span>
          )}
        </div>
        <svg
          role="img"
          aria-label={label + '，实际观测点详见表格'}
          onMouseLeave={() => setHoveredKey(null)}
        >
          <rect
            x="4%"
            y="10%"
            width="92%"
            height="80%"
            fill="none"
            stroke="currentColor"
            opacity=".16"
            rx="3"
          />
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
          {hoveredPx !== null && hoveredPy !== null && (
            <>
              <line
                className="series-crosshair"
                pointerEvents="none"
                x1={hoveredPx + '%'}
                x2={hoveredPx + '%'}
                y1="10%"
                y2="90%"
                stroke="var(--accent)"
                strokeDasharray="2 3"
                opacity=".65"
              />
              <line
                className="series-crosshair"
                pointerEvents="none"
                x1="4%"
                x2="96%"
                y1={hoveredPy + '%'}
                y2={hoveredPy + '%'}
                stroke="var(--accent)"
                strokeDasharray="2 3"
                opacity=".65"
              />
            </>
          )}
          {marks.map((m) => {
            // Coordinates are ratios of the plot only. Text and markers
            // retain their physical size even on the narrowest layout.
            const key = seriesKey(m);
            const px = 4 + (x(m) * 92) / coordinateScale;
            const py =
              90 - (position(m.iv, iv.lo, iv.hi) * 80) / coordinateScale;
            const active = key === hoveredKey;
            return (
              <g
                key={key}
                data-active={active || undefined}
                onMouseEnter={() => setHoveredKey(key)}
                style={{ transform: 'translate(' + px + '%, ' + py + '%)' }}
              >
                <title>{m.contractId + ' · IV ' + m.iv}</title>
                {m.right === 'C' ? (
                  <circle r={active ? '5.5' : '4'} />
                ) : (
                  <path
                    d={
                      active
                        ? 'M0 -6.5 6.5 0 0 6.5 -6.5 0Z'
                        : 'M0 -5 5 0 0 5 -5 0Z'
                    }
                  />
                )}
              </g>
            );
          })}
        </svg>
        <div className="series-domain">
          <span title={term ? minDate : strike.lo}>
            {term ? minDate : formatStat(strike.lo, 2)}
          </span>
          {!single && (
            <span title={term ? maxDate : strike.hi}>
              {term ? maxDate : formatStat(strike.hi, 2)}
            </span>
          )}
        </div>
      </div>
    </section>
  );
}

export function SeriesSurface({
  data,
  requestedExpiry,
}: {
  data: OptionOverlayView;
  requestedExpiry?: string;
}) {
  return (
    <OptionSurface snapshot={data} requestedExpiry={requestedExpiry}>
      {(mode, expiry) => {
        const visible = data.smile.filter((m) => m.expiry === expiry);
        return (
          <>
            <div className="series-grid">
              {mode !== 'smile' &&
                (data.terms.length ? (
                  <Projection marks={data.terms} term />
                ) : (
                  <p>无可核验的底层参考价，无法选取平值合约。</p>
                ))}
              {mode !== 'term' && <Projection marks={visible} term={false} />}
            </div>
            {mode === 'overview' && (
              <details>
                <summary>
                  查看原始曲面点 · 每个期限取最近平值，缺失处不插值
                </summary>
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
            )}
          </>
        );
      }}
    </OptionSurface>
  );
}
