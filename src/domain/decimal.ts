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
