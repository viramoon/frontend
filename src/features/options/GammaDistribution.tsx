import { Fragment } from 'react';
import { decimalKeys, scaledDecimal } from './decimal';
import './gamma-distribution.css';

type GammaBucket = {
  label: string;
  exposure: string | null;
  plotValue: string | null;
  absolute?: string | null;
  zeroDte?: string | null;
};

type GammaReferences = {
  spot?: string | null;
  flips: readonly { lower: string; upper?: string }[];
  walls: {
    absolute?: string | null;
    positive?: string | null;
    negative?: string | null;
  };
};

type Reference = {
  label: string;
  price: string;
  upper?: string;
  tone: 'spot' | 'flip' | 'wall';
};

type Bar = { sign: 'negative' | 'positive' | 'neutral'; width: string };

function relativeBars(buckets: readonly GammaBucket[]) {
  const values = decimalKeys(buckets.map(({ plotValue }) => plotValue ?? '0'));
  const magnitudes = values.map((value) => (value < 0n ? -value : value));
  const peak = magnitudes.reduce(
    (max, value) => (value > max ? value : max),
    0n,
  );
  return values.map(
    (value, index): Bar => ({
      sign: value < 0n ? 'negative' : value > 0n ? 'positive' : 'neutral',
      width: peak ? scaledDecimal((magnitudes[index] * 10000n) / peak, 2) : '0',
    }),
  );
}

function GammaBar({ bar }: { bar: Bar }) {
  return (
    <span className="gamma-bar" data-sign={bar.sign} aria-hidden="true">
      {bar.sign !== 'neutral' && (
        <span className="gamma-bar-half">
          <span className="gamma-bar-fill" style={{ width: `${bar.width}%` }} />
        </span>
      )}
    </span>
  );
}

function AxisLabels() {
  return (
    <span className="gamma-axis-labels" aria-hidden="true">
      <span>−</span>
      <span>0</span>
      <span>+</span>
    </span>
  );
}

function strikeAxis(
  buckets: readonly GammaBucket[],
  references: GammaReferences,
) {
  const { walls, spot, flips } = references;
  const markers: Reference[] = flips.map(({ lower, upper }) => ({
    price: lower,
    upper,
    label: 'Gamma flip',
    tone: 'flip',
  }));
  if (spot) markers.push({ label: '现价', price: spot, tone: 'spot' });
  if (walls.absolute)
    markers.push({ label: '绝对 wall', price: walls.absolute, tone: 'wall' });
  if (walls.positive)
    markers.push({ label: '正值 wall', price: walls.positive, tone: 'wall' });
  if (walls.negative)
    markers.push({ label: '负值 wall', price: walls.negative, tone: 'wall' });

  const prices = decimalKeys([
    ...buckets.map(({ label }) => label),
    ...markers.map(({ price }) => price),
  ]);
  const axis = new Map<
    bigint,
    { rowIndexes: number[]; markers: Reference[] }
  >();
  for (const [index, key] of prices.entries()) {
    const point = axis.get(key) ?? { rowIndexes: [], markers: [] };
    if (index < buckets.length) point.rowIndexes.push(index);
    else point.markers.push(markers[index - buckets.length]);
    axis.set(key, point);
  }
  return [...axis].sort(([left], [right]) => (left < right ? -1 : 1));
}

function ChartReferences({ markers }: { markers: readonly Reference[] }) {
  return (
    <li className="gamma-reference-row">
      <ul className="gamma-references">
        {markers.map(({ label, price, upper, tone }) => (
          <li key={`${label}/${price}/${upper ?? ''}`} data-reference={tone}>
            {label}{' '}
            <span className="gamma-number">
              {price}
              {upper && `–${upper}`}
            </span>
          </li>
        ))}
      </ul>
    </li>
  );
}

function Readout({
  label,
  value,
  extra = false,
}: {
  label: string;
  value: string;
  extra?: boolean;
}) {
  return (
    <dl className={`gamma-readout${extra ? ' gamma-extra' : ''}`}>
      <dt className="option-visually-hidden">{label}</dt>
      <dd className="gamma-number">{value}</dd>
    </dl>
  );
}

function fixedPct2(bpsUnits: bigint) {
  const digits = (bpsUnits < 0n ? 0n : bpsUnits).toString().padStart(3, '0');
  return `${digits.slice(0, -2)}.${digits.slice(-2)}`;
}

function polarityBalance(buckets: readonly GammaBucket[]) {
  const values = decimalKeys(buckets.map(({ plotValue }) => plotValue ?? '0'));
  let negSum = 0n;
  let posSum = 0n;
  for (const v of values) {
    if (v < 0n) negSum += -v;
    else if (v > 0n) posSum += v;
  }
  const total = negSum + posSum;
  if (total <= 0n) return null;
  const negPct = fixedPct2((negSum * 10000n + total / 2n) / total);
  const posPct = fixedPct2((posSum * 10000n + total / 2n) / total);
  return { negPct, posPct };
}

export function GammaStrikePlot({
  title,
  buckets,
  references,
  concentration,
  showAbsolute = false,
  showZeroDte = false,
}: {
  title: string;
  buckets: readonly GammaBucket[];
  references: GammaReferences;
  concentration: boolean;
  showAbsolute?: boolean;
  showZeroDte?: boolean;
}) {
  const axis = strikeAxis(buckets, references);
  const bars = relativeBars(buckets);
  const balance = !concentration ? polarityBalance(buckets) : null;
  const exposureLabel = showAbsolute ? '净 GEX' : 'GEX';
  const extraLabel = showAbsolute ? '绝对集中度' : '其中 0DTE';
  return (
    <figure className="gamma-distribution">
      <figcaption>按行权价敞口</figcaption>
      <ul className="gamma-legend" aria-label="GEX 图例">
        {concentration ? (
          <li data-sign="positive">绝对 gamma 集中度</li>
        ) : (
          <>
            <li data-sign="negative">负值 GEX</li>
            <li data-sign="positive">正值 GEX</li>
          </>
        )}
        <li>行权价（USD） · USD delta / 标的变动 1%</li>
      </ul>
      {balance && (
        <div className="gamma-balance" aria-hidden="true">
          <div className="gamma-balance-labels">
            <span data-sign="negative">负值敞口占比 {balance.negPct}%</span>
            <span data-sign="positive">正值敞口占比 {balance.posPct}%</span>
          </div>
          <div className="gamma-balance-track">
            <span
              className="gamma-balance-neg"
              style={{ width: `${balance.negPct}%` }}
            />
            <span
              className="gamma-balance-pos"
              style={{ width: `${balance.posPct}%` }}
            />
          </div>
        </div>
      )}
      <div
        className="option-table-scroll gamma-scroll"
        tabIndex={0}
        role="region"
        aria-label={title}
      >
        <ul
          className="gamma-strikes"
          data-extra={showAbsolute || showZeroDte}
          role="list"
          aria-label="行权价与 GEX 读数"
        >
          <li className="gamma-strike-axis" aria-hidden="true">
            <span>行权价</span>
            <AxisLabels />
            <span>{exposureLabel}</span>
            {(showAbsolute || showZeroDte) && (
              <span className="gamma-extra-heading">{extraLabel}</span>
            )}
          </li>
          {axis.map(([key, { rowIndexes, markers }]) => (
            <Fragment key={key.toString()}>
              {markers.length > 0 && <ChartReferences markers={markers} />}
              {rowIndexes.map((index) => {
                const bucket = buckets[index];
                return (
                  <li
                    key={bucket.label}
                    className="gamma-strike-row"
                    aria-label={`行权价 ${bucket.label}`}
                  >
                    <span className="gamma-number gamma-strike-price">
                      {bucket.label}
                    </span>
                    <GammaBar bar={bars[index]} />
                    <Readout
                      label={exposureLabel}
                      value={bucket.exposure ?? '未知'}
                    />
                    {(showAbsolute || showZeroDte) && (
                      <Readout
                        label={extraLabel}
                        value={
                          showAbsolute
                            ? (bucket.absolute ?? '未知')
                            : (bucket.zeroDte ?? '—')
                        }
                        extra
                      />
                    )}
                  </li>
                );
              })}
            </Fragment>
          ))}
        </ul>
      </div>
    </figure>
  );
}

export function GammaExpiryTable({
  title,
  buckets,
  showAbsolute = false,
}: {
  title: string;
  buckets: readonly GammaBucket[];
  showAbsolute?: boolean;
}) {
  const bars = relativeBars(buckets);
  return (
    <div
      className="option-table-scroll gamma-scroll"
      tabIndex={0}
      role="region"
      aria-label={title}
    >
      <table className="gamma-table gamma-expiry-table">
        <caption>{title}</caption>
        <thead>
          <tr>
            <th scope="col">到期日</th>
            <th scope="col" aria-hidden="true">
              <AxisLabels />
            </th>
            {showAbsolute && (
              <th scope="col" className="gamma-number">
                绝对集中度
              </th>
            )}
            <th scope="col" className="gamma-number">
              {showAbsolute ? '净 GEX' : 'GEX'}
            </th>
          </tr>
        </thead>
        <tbody>
          {buckets.map((bucket, index) => (
            <tr key={bucket.label}>
              <th scope="row" className="gamma-number">
                {bucket.label}
              </th>
              <td className="gamma-bar-cell" aria-hidden="true">
                <GammaBar bar={bars[index]} />
              </td>
              {showAbsolute && (
                <td className="gamma-number">{bucket.absolute ?? '未知'}</td>
              )}
              <td className="gamma-number">{bucket.exposure ?? '未知'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
