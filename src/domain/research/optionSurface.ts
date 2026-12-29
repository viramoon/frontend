import { compareDecimals } from '../decimal';
import { sessionDate } from '../sessionDate';
import { researchDecimal } from './readings';
import type { OptionOverlayView } from './lineage';

export type Surface = Pick<
  OptionOverlayView,
  'sessionDate' | 'termStructure' | 'smilePoints'
>;

const positive = (value: unknown) =>
  researchDecimal(value) && compareDecimals(value, '0') === 1;

// This surface covers the full published snapshot. The chain shown beside it
// is only one page and cannot be used to infer or filter these observations.
export function optionSurface(
  {
    sessionDate: day,
    termStructure: terms = [],
    smilePoints: smile = [],
  }: Surface,
  requestedExpiry?: string,
) {
  if (
    !Array.isArray(terms) ||
    !Array.isArray(smile) ||
    terms.length > 128 ||
    smile.length > 128 * 64 ||
    !sessionDate(day)
  )
    return null;
  const validExpiry = (expiry: string) =>
    typeof expiry === 'string' &&
    expiry >= day &&
    !!sessionDate(expiry) &&
    (!requestedExpiry || expiry === requestedExpiry);
  const groups = new Map<
    string,
    NonNullable<Surface['smilePoints']>[number][]
  >();
  let previous = '';
  for (const point of smile) {
    if (
      !point ||
      !validExpiry(point.expiry) ||
      point.expiry < previous ||
      !positive(point.strike) ||
      !positive(point.iv) ||
      !['C', 'P'].includes(point.right)
    )
      return null;
    const group = groups.get(point.expiry) ?? [];
    if (group.length >= 64) return null;
    const last = group.at(-1);
    if (last) {
      const order = compareDecimals(last.strike, point.strike);
      if (order === 1 || (order === 0 && last.right >= point.right))
        return null;
    }
    group.push(point);
    groups.set(point.expiry, group);
    previous = point.expiry;
  }
  if (groups.size > 128) return null;
  previous = '';
  for (const term of terms) {
    if (
      !term ||
      !validExpiry(term.expiry) ||
      term.expiry <= previous ||
      !positive(term.atmStrike) ||
      !positive(term.atmIv)
    )
      return null;
    if (
      smile.length &&
      !groups
        .get(term.expiry)
        ?.some(
          (p) =>
            compareDecimals(p.strike, term.atmStrike) === 0 &&
            compareDecimals(p.iv, term.atmIv) === 0,
        )
    )
      return null;
    previous = term.expiry;
  }
  return { terms, groups };
}
