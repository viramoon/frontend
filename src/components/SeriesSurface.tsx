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
  const [pinnedKey, setPinnedKey] = useState<string | null>(null);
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
  const pinned = pinnedKey
    ? marks.find((m) => seriesKey(m) === pinnedKey)
    : undefined;
  const hovered = hoveredKey
    ? marks.find((m) => seriesKey(m) === hoveredKey)
    : undefined;
  const inspected = pinned ?? hovered;
  const activeKey = inspected ? seriesKey(inspected) : null;
  const inspectedPx = inspected
    ? 4 + (x(inspected) * 92) / coordinateScale
    : null;
  const inspectedPy = inspected
    ? 90 - (position(inspected.iv, iv.lo, iv.hi) * 80) / coordinateScale
    : null;
  return (
    <section
      {...viewport}
      className="series-plot"
      aria-label={label}
      data-series={term ? 'term' : 'smile'}
      data-point-count={marks.length}
      tabIndex={0}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          if (pinned || hovered) {
            event.preventDefault();
            setPinnedKey(null);
            setHoveredKey(null);
          }
          return;
        }
        if (
          event.key === 'ArrowRight' ||
          event.key === 'ArrowLeft' ||
          event.key === 'Home' ||
          event.key === 'End'
        ) {
          event.preventDefault();
          const curIdx = activeKey
            ? marks.findIndex((m) => seriesKey(m) === activeKey)
            : -1;
          const nextIdx =
            event.key === 'Home'
              ? 0
              : event.key === 'End'
                ? marks.length - 1
                : event.key === 'ArrowRight'
                  ? curIdx < 0
                    ? 0
                    : Math.min(marks.length - 1, curIdx + 1)
                  : curIdx < 0
                    ? marks.length - 1
                    : Math.max(0, curIdx - 1);
          const target = marks[nextIdx];
          if (target) setPinnedKey(seriesKey(target));
        }
      }}
    >
      <div className="series-legend">
        <strong>{label}</strong>
        <span className="series-legend-keys">
          <i aria-hidden="true">●</i> Call <b aria-hidden="true">◆</b> Put
        </span>
      </div>
      <div
        className="series-hover-readout"
        data-pinned={pinned ? 'true' : undefined}
        aria-hidden="true"
      >
        {inspected ? (
          <>
            <span>{inspected.right === 'C' ? 'Call' : 'Put'}</span>
            <span>
              {term ? inspected.expiry : `K ${formatStat(inspected.strike, 2)}`}
            </span>
            <span title={`原始 IV ${inspected.iv}`}>
              IV {formatStat(inspected.iv, 4)}
            </span>
            {pinned && <span className="series-pin-tag">已锁定 · Esc</span>}
          </>
        ) : (
          <span className="series-idle-hint">
            {marks.length} 个实测点 · 点选或方向键检视
          </span>
        )}
      </div>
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
          {inspectedPx !== null && inspectedPy !== null && (
            <>
              <line
                className="series-crosshair"
                pointerEvents="none"
                x1={inspectedPx + '%'}
                x2={inspectedPx + '%'}
                y1="10%"
                y2="90%"
                stroke={pinned ? 'var(--gold-primordial)' : 'var(--accent)'}
                strokeDasharray="2 3"
                opacity=".65"
              />
              <line
                className="series-crosshair"
                pointerEvents="none"
                x1="4%"
                x2="96%"
                y1={inspectedPy + '%'}
                y2={inspectedPy + '%'}
                stroke={pinned ? 'var(--gold-primordial)' : 'var(--accent)'}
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
            const active = key === activeKey;
            return (
              <g
                key={key}
                data-active={active || undefined}
                data-pinned={key === pinnedKey ? 'true' : undefined}
                onMouseEnter={() => setHoveredKey(key)}
                onClick={() =>
                  setPinnedKey((prev) => (prev === key ? null : key))
                }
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
