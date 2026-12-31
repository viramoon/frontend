export type FixedDecimal = { units: bigint; places: number };

export const zeroDecimal: FixedDecimal = { units: 0n, places: 0 };

export function fixedDecimal(value: string): FixedDecimal | null {
  if (!/^-?\d+(?:\.\d+)?$/.test(value)) return null;
  const [whole, fraction = ''] = value.split('.');
  return { units: BigInt(whole + fraction), places: fraction.length };
}

export function fixedText({ units, places }: FixedDecimal, trim = false) {
  if (places === 0) return units.toString();
  const digits = (units < 0n ? -units : units)
    .toString()
    .padStart(places + 1, '0');
  const fraction = digits.slice(-places);
  const displayed = trim ? fraction.replace(/0+$/, '') : fraction;
  return `${units < 0n ? '-' : ''}${digits.slice(0, -places)}${displayed ? `.${displayed}` : ''}`;
}

function shifted(value: FixedDecimal, places: number) {
  return value.units * 10n ** BigInt(places - value.places);
}

export function decimalSubtract(left: FixedDecimal, right: FixedDecimal) {
  const places = Math.max(left.places, right.places);
  return { units: shifted(left, places) - shifted(right, places), places };
}

export function compareDecimals(left: string, right: string) {
  const a = fixedDecimal(left);
  const b = fixedDecimal(right);
  if (!a || !b) return null;
  const { units } = decimalSubtract(a, b);
  return units === 0n ? 0 : units < 0n ? -1 : 1;
}

export function decimalNegate(value: FixedDecimal): FixedDecimal {
  return { units: -value.units, places: value.places };
}

export function decimalAdd(left: FixedDecimal, right: FixedDecimal) {
  return decimalSubtract(left, decimalNegate(right));
}

export function decimalMultiply(left: FixedDecimal, right: FixedDecimal) {
  return {
    units: left.units * right.units,
    places: left.places + right.places,
  };
}

export function decimalDivide(
  numerator: FixedDecimal,
  denominator: FixedDecimal,
  places: number,
  shift = 0,
): FixedDecimal | null {
  if (denominator.units <= 0n) return null;
  const exponent = places + shift + denominator.places - numerator.places;
  const top = numerator.units * 10n ** BigInt(Math.max(0, exponent));
  const bottom = denominator.units * 10n ** BigInt(Math.max(0, -exponent));
  const magnitude = top < 0n ? -top : top;
  const rounded = (magnitude + bottom / 2n) / bottom;
  return { units: top < 0n ? -rounded : rounded, places };
}

export function decimalDifference(left: string, right: string, shift = 0) {
  const a = fixedDecimal(left);
  const b = fixedDecimal(right);
  if (!a || !b) return null;
  const difference = decimalSubtract(a, b);
  const places = Math.max(0, difference.places - shift);
  return fixedText({ units: shifted(difference, places + shift), places });
}

export function returnPercentage(last: string, prior: string) {
  const value = fixedDecimal(last);
  const base = fixedDecimal(prior);
  if (!value || !base) return null;
  const ratio = decimalDivide(decimalSubtract(value, base), base, 8, 2);
  return ratio && fixedText(ratio);
}

export function decimalSign(
  value: string | null | undefined,
): -1 | 0 | 1 | null {
  if (!value) return null;
  const trimmed = value.trim().replace(/^\+/, '').replace(/%$/, '');
  const parsed = fixedDecimal(trimmed);
  if (!parsed) return null;
  return parsed.units === 0n ? 0 : parsed.units < 0n ? -1 : 1;
}

export function signedDecimalDelta(
  current: string | null | undefined,
  baseline: string | null | undefined,
): { text: string; sign: -1 | 0 | 1 } | null {
  if (!current || !baseline) return null;
  const left = fixedDecimal(
    current.trim().replace(/^\+/, '').replace(/%$/, ''),
  );
  const right = fixedDecimal(
    baseline.trim().replace(/^\+/, '').replace(/%$/, ''),
  );
  if (!left || !right) return null;
  const diff = decimalSubtract(left, right);
  const raw = fixedText(diff);
  const sign: -1 | 0 | 1 = diff.units === 0n ? 0 : diff.units < 0n ? -1 : 1;
  return {
    text: sign > 0 ? `+${raw}` : raw,
    sign,
  };
}

function absFixed(value: FixedDecimal): FixedDecimal {
  return {
    units: value.units < 0n ? -value.units : value.units,
    places: value.places,
  };
}

export function maxDecimalMagnitude(
  values: readonly (string | null | undefined)[],
): string {
  let best: FixedDecimal | null = null;
  let bestText = '0';
  for (const item of values) {
    if (!item) continue;
    const cleaned = item.trim().replace(/^\+/, '').replace(/%$/, '');
    const parsed = fixedDecimal(cleaned);
    if (!parsed) continue;
    const mag = absFixed(parsed);
    if (!best || decimalSubtract(mag, best).units > 0n) {
      best = mag;
      bestText = fixedText(mag);
    }
  }
  return bestText;
}

export function decimalBarPercent(
  value: string | null | undefined,
  maxMagnitude: string | null | undefined,
): number {
  if (!value || !maxMagnitude) return 0;
  const parsed = fixedDecimal(
    value.trim().replace(/^\+/, '').replace(/%$/, ''),
  );
  const maxParsed = fixedDecimal(
    maxMagnitude.trim().replace(/^\+/, '').replace(/%$/, ''),
  );
  if (!parsed || !maxParsed) return 0;
  const mag = absFixed(parsed);
  const cap = absFixed(maxParsed);
  if (cap.units === 0n) return 0;
  const places = Math.max(mag.places, cap.places);
  const scaledMag = shifted(mag, places);
  const scaledCap = shifted(cap, places);
  if (scaledCap <= 0n) return 0;
  const permille = (scaledMag * 1000n) / scaledCap;
  const bounded = permille > 1000n ? 1000n : permille < 0n ? 0n : permille;
  return Number(bounded) / 10;
}

export type HumanDecimalKind =
  | 'currency'
  | 'percent'
  | 'ratio'
  | 'bps'
  | 'stat';

export type HumanDecimalOptions = {
  kind: HumanDecimalKind;
  places?: number;
  signed?: boolean;
  unit?: string;
  trimZeros?: boolean;
  scaleBy100?: boolean;
  thousands?: boolean;
  underflow?: boolean;
};

function insertThousands(whole: string): string {
  return whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

function expandScientific(text: string): string | null {
  const match = /^(-?)(\d+)(?:\.(\d+))?[eE]([+-]?\d+)$/.exec(text.trim());
  if (!match) return null;
  const [, sign, whole, frac = '', expText] = match;
  const exp = Number.parseInt(expText, 10);
  if (!Number.isSafeInteger(exp) || Math.abs(exp) > 120) return null;
  const digits = whole + frac;
  const point = whole.length + exp;
  if (point <= 0) {
    return `${sign}0.${'0'.repeat(-point)}${digits}`;
  }
  if (point >= digits.length) {
    return `${sign}${digits}${'0'.repeat(point - digits.length)}`;
  }
  return `${sign}${digits.slice(0, point)}.${digits.slice(point)}`;
}

function roundDecimalText(
  raw: string,
  places: number,
  scaleBy100 = false,
): {
  negative: boolean;
  whole: string;
  fraction: string;
  zero: boolean;
  nonZeroInput: boolean;
} | null {
  const trimmed = raw.trim().replace(/^\+/, '').replace(/%$/, '');
  const cleaned = expandScientific(trimmed) ?? trimmed;
  if (!/^-?\d+(?:\.\d+)?$/.test(cleaned)) return null;
  const negative = cleaned.startsWith('-');
  const unsigned = negative ? cleaned.slice(1) : cleaned;
  let [whole, fraction = ''] = unsigned.split('.');
  whole = whole.replace(/^0+(?=\d)/, '') || '0';
  const nonZeroInput = /[1-9]/.test(whole) || /[1-9]/.test(fraction);
  if (scaleBy100) {
    const padded = fraction.padEnd(2, '0');
    whole = (whole + padded.slice(0, 2)).replace(/^0+(?=\d)/, '') || '0';
    fraction = padded.slice(2);
  }
  const safePlaces = Math.max(0, Math.floor(places));
  const targetFraction = fraction.padEnd(safePlaces, '0');
  const keptFraction = targetFraction.slice(0, safePlaces);
  const nextDigit = fraction[safePlaces];
  let units = BigInt(whole + keptFraction);
  if (nextDigit !== undefined && nextDigit >= '5') {
    units += 1n;
  }
  if (units === 0n) {
    return {
      negative,
      whole: '0',
      fraction: '0'.repeat(safePlaces),
      zero: true,
      nonZeroInput,
    };
  }
  const digits = units.toString().padStart(safePlaces + 1, '0');
  return {
    negative,
    whole: safePlaces === 0 ? digits : digits.slice(0, -safePlaces),
    fraction: safePlaces === 0 ? '' : digits.slice(-safePlaces),
    zero: false,
    nonZeroInput,
  };
}

function smallestStep(places: number): string {
  if (places <= 0) return '1';
  return `0.${'0'.repeat(places - 1)}1`;
}

/**
 * Pure string + BigInt financial display formatter (Round Half Up).
 * Never converts to floating-point Number; preserves sign direction when
 * non-zero values round below the display quantum.
 */
export function formatHumanDecimal(
  value: string | null | undefined,
  options: HumanDecimalOptions,
): string {
  if (value == null || value.trim() === '') return '—';
  const { kind } = options;
  const places =
    options.places ?? (kind === 'stat' ? 4 : kind === 'bps' ? 2 : 2);
  const trimZeros = options.trimZeros ?? kind === 'bps';
  const underflow = options.underflow ?? true;
  const rounded = roundDecimalText(value, places, options.scaleBy100 ?? false);
  if (!rounded) return value;
  const thousands =
    options.thousands ?? (kind !== 'stat' || rounded.whole.length >= 4);

  const suffix =
    kind === 'percent'
      ? '%'
      : kind === 'bps'
        ? ' bp'
        : options.unit
          ? ` ${options.unit}`
          : '';

  if (underflow && rounded.zero && rounded.nonZeroInput) {
    const step = smallestStep(places);
    if (kind === 'stat') {
      return `${rounded.negative ? '>−' : '<'}${step}${suffix}`;
    }
    return `${rounded.negative ? '> -' : '< '}${step}${suffix}`;
  }

  const wholeOut = thousands ? insertThousands(rounded.whole) : rounded.whole;
  const fracOut = trimZeros
    ? rounded.fraction.replace(/0+$/, '')
    : rounded.fraction;
  const sign = rounded.zero
    ? ''
    : rounded.negative
      ? '-'
      : options.signed
        ? '+'
        : '';
  return `${sign}${wholeOut}${fracOut ? `.${fracOut}` : ''}${suffix}`;
}

export function formatCurrency(
  value: string | null | undefined,
  currency?: string,
  options?: { signed?: boolean; places?: number },
): string {
  return formatHumanDecimal(value, {
    kind: 'currency',
    unit: currency,
    signed: options?.signed,
    places: options?.places ?? 2,
  });
}

export function formatPercent(
  value: string | null | undefined,
  options?: { signed?: boolean; places?: number; scaleBy100?: boolean },
): string {
  return formatHumanDecimal(value, {
    kind: 'percent',
    signed: options?.signed,
    places: options?.places ?? 2,
    scaleBy100: options?.scaleBy100 ?? false,
  });
}

export function formatRatio(
  value: string | null | undefined,
  options?: { signed?: boolean; places?: number },
): string {
  return formatHumanDecimal(value, {
    kind: 'ratio',
    signed: options?.signed,
    places: options?.places ?? 2,
  });
}

export function formatBps(
  value: string | null | undefined,
  options?: { signed?: boolean; places?: number },
): string {
  return formatHumanDecimal(value, {
    kind: 'bps',
    signed: options?.signed,
    places: options?.places ?? 2,
  });
}

export function formatStat(
  value: string | null | undefined,
  places = 4,
  options?: { signed?: boolean },
): string {
  return formatHumanDecimal(value, {
    kind: 'stat',
    places,
    signed: options?.signed,
    thousands: false,
  });
}

function normalizeAxisNumber(value: number): string {
  if (!Number.isFinite(value)) return '';
  if (Object.is(value, -0) || Math.abs(value) < 1e-12) return '0';
  const precise = value.toPrecision(12);
  const expanded = expandScientific(precise) ?? precise;
  if (!expanded.includes('.')) return expanded;
  return expanded.replace(/\.?0+$/, '') || '0';
}

/**
 * Formats an axis tick cleanly using pure string + BigInt rounding.
 * Accepts ECharts numeric axis values or raw decimal strings, stripping
 * IEEE-754 step noise and never emitting inequality markers on coordinate axes.
 */
export function formatAxisDecimal(
  value: number | string,
  unit?: string,
): string {
  const raw =
    typeof value === 'number'
      ? normalizeAxisNumber(value)
      : (() => {
          const trimmed = value.trim();
          return expandScientific(trimmed) ?? trimmed;
        })();
  if (!raw) return '';
  const kind: HumanDecimalKind =
    unit === '%' ? 'percent' : unit === 'bp' || unit === 'bps' ? 'bps' : 'stat';
  const zeroSuffix = kind === 'percent' ? '%' : kind === 'bps' ? ' bp' : '';
  if (raw === '0' || raw === '-0') return `0${zeroSuffix}`;
  const cleaned = raw.replace(/^[+-]/, '');
  const [whole = '0', frac = ''] = cleaned.split('.');
  const leadingZeros = /^0*/.exec(frac)?.[0].length ?? 0;
  const places =
    kind === 'percent'
      ? 2
      : whole.length >= 4
        ? 0
        : whole !== '0'
          ? 2
          : leadingZeros >= 3
            ? Math.min(10, leadingZeros + 2)
            : 4;
  return formatHumanDecimal(raw, {
    kind,
    places,
    trimZeros: true,
    thousands: whole.length >= 4,
    underflow: false,
  });
}
