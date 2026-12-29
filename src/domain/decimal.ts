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
