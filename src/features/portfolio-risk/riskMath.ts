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

const greekKeys = ['delta', 'gamma', 'vega', 'theta'] as const;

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

export function maximumDrawdown(history: readonly PortfolioEquityPoint[]) {
  let peak: { value: Decimal; point: PortfolioEquityPoint } | undefined;
  let comparable = false;
  let largest:
    | {
        loss: bigint;
        basis: bigint;
        peak: PortfolioEquityPoint;
        trough: PortfolioEquityPoint;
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
    comparable = true;
    if (close >= basis) {
      peak = { value, point };
      continue;
    }

    const loss = basis - close;
    if (!largest || loss * largest.basis > largest.loss * basis) {
      largest = { loss, basis, peak: peak.point, trough: point };
    }
  }

  if (!comparable) return null;
  if (!largest) return { percent: '0' };

  // Rank the ratios exactly. Round only the displayed percentage, to four decimal places.
  const integer =
    (largest.loss * 1_000_000n + largest.basis / 2n) / largest.basis;
  return {
    percent: integer === 0n ? '<0.0001' : format({ integer, scale: 4 }),
    peak: largest.peak,
    trough: largest.trough,
  };
}
