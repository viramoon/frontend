import type {
  PortfolioEquityPoint,
  PortfolioPosition,
} from '../../api/generated/types.gen';

type Decimal = { integer: bigint; scale: number };

function decimal(value: string | null | undefined): Decimal | undefined {
  if (value == null || !/^-?\d+(\.\d+)?$/.test(value)) return undefined;
  const [whole, fraction = ''] = value.split('.');
  return { integer: BigInt(whole + fraction), scale: fraction.length };
}

function atScale(value: Decimal, scale: number) {
  return value.integer * 10n ** BigInt(scale - value.scale);
}

function format({ integer, scale }: Decimal) {
  if (scale === 0) return integer.toString();
  const sign = integer < 0n ? '-' : '';
  const digits = (integer < 0n ? -integer : integer)
    .toString()
    .padStart(scale + 1, '0');
  const fraction = digits.slice(-scale).replace(/0+$/, '');
  return sign + digits.slice(0, -scale) + (fraction ? `.${fraction}` : '');
}

const greekKeys = ['delta', 'gamma', 'vega', 'theta', 'rho'] as const;

export function summarizeGreeks(positions: readonly PortfolioPosition[]) {
  const options = positions.flatMap((position) => {
    if (position.asset_class !== 'option') return [];
    const quantity = decimal(position.quantity);
    return quantity?.integer === 0n ? [] : [{ position, quantity }];
  });

  return {
    total: options.length,
    metrics: greekKeys.map((key) => {
      let sum: Decimal = { integer: 0n, scale: 0 };
      let covered = 0;
      for (const { position, quantity } of options) {
        const value = decimal(position.greeks?.[key]);
        if (!quantity || !value) continue;
        const signed = {
          integer: quantity.integer * value.integer,
          scale: quantity.scale + value.scale,
        };
        const scale = Math.max(sum.scale, signed.scale);
        sum = { integer: atScale(sum, scale) + atScale(signed, scale), scale };
        covered++;
      }
      return { key, value: covered > 0 ? format(sum) : null, covered };
    }),
  };
}

export const concentrationThreshold = 25n;

export function summarizeConcentration(
  positions: readonly PortfolioPosition[],
) {
  let covered = 0;
  const concentrated = positions.filter(({ weight_pct }) => {
    const weight = decimal(weight_pct);
    if (!weight) return false;
    covered++;
    const limit = concentrationThreshold * 10n ** BigInt(weight.scale);
    return weight.integer >= limit || weight.integer <= -limit;
  });
  return { total: positions.length, covered, concentrated };
}

function lossPercent(loss: bigint, basis: bigint) {
  if (loss === 0n) return '0';
  // Keep the ratios exact until display, including declines too small to round up.
  const integer = (loss * 1_000_000n + basis / 2n) / basis;
  return integer === 0n ? '<0.0001' : format({ integer, scale: 4 });
}

export function summarizeDrawdowns(history: readonly PortfolioEquityPoint[]) {
  let peak: { value: Decimal; point: PortfolioEquityPoint } | undefined;
  let latest:
    | { loss: bigint; basis: bigint; point: PortfolioEquityPoint }
    | undefined;
  let largest:
    | {
        loss: bigint;
        basis: bigint;
        peak: PortfolioEquityPoint;
        trough: PortfolioEquityPoint;
        recovery: PortfolioEquityPoint | null;
      }
    | undefined;

  for (const point of history) {
    const value = decimal(point.equity);
    if (!value) continue;
    if (!peak) {
      if (value.integer > 0n) peak = { value, point };
      continue;
    }

    const scale = Math.max(value.scale, peak.value.scale);
    const basis = atScale(peak.value, scale);
    const close = atScale(value, scale);
    const loss = close < basis ? basis - close : 0n;
    latest = { loss, basis, point };
    if (close >= basis) {
      if (largest && !largest.recovery) largest.recovery = point;
      peak = { value, point };
      continue;
    }

    if (!largest || loss * largest.basis > largest.loss * basis) {
      largest = {
        loss,
        basis,
        peak: peak.point,
        trough: point,
        recovery: null,
      };
    }
  }

  if (!latest) return null;
  return {
    maximum: largest
      ? {
          percent: lossPercent(largest.loss, largest.basis),
          peak: largest.peak,
          trough: largest.trough,
          recovery: largest.recovery,
        }
      : { percent: '0' },
    latest: {
      point: latest.point,
      percent: lossPercent(latest.loss, latest.basis),
    },
  };
}

export function maximumDrawdown(history: readonly PortfolioEquityPoint[]) {
  return summarizeDrawdowns(history)?.maximum ?? null;
}

export type UnderwaterDrawdownPoint = {
  at: string;
  lossPermille: number;
};

export type UnderwaterDrawdownSeries = {
  points: UnderwaterDrawdownPoint[];
  maxPermille: number;
  latestPermille: number;
};

export function underwaterDrawdownSeries(
  history: readonly PortfolioEquityPoint[],
): UnderwaterDrawdownSeries {
  let peak: Decimal | undefined;
  const points: UnderwaterDrawdownPoint[] = [];
  let maxPermille = 0;
  let latestPermille = 0;

  for (const point of history) {
    const value = decimal(point.equity);
    if (!value) continue;
    if (!peak) {
      if (value.integer > 0n) {
        peak = value;
        points.push({ at: point.at, lossPermille: 0 });
      }
      continue;
    }

    const scale = Math.max(value.scale, peak.scale);
    const basis = atScale(peak, scale);
    const close = atScale(value, scale);
    const loss = close < basis ? basis - close : 0n;
    const rawPermille = loss === 0n ? 0n : (loss * 1000n + basis / 2n) / basis;
    const bounded =
      rawPermille > 1000n ? 1000n : rawPermille < 0n ? 0n : rawPermille;
    const lossPermille = Number(bounded);
    points.push({ at: point.at, lossPermille });
    if (lossPermille > maxPermille) maxPermille = lossPermille;
    latestPermille = lossPermille;
    if (close >= basis) {
      peak = value;
    }
  }

  return { points, maxPermille, latestPermille };
}
