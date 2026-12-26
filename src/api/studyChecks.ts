export class InvalidStudyResponse extends Error {}
export function check(value: unknown): asserts value {
  if (!value) throw new InvalidStudyResponse();
}

export function choice<T extends object>(
  labels: T,
  value: unknown,
): value is keyof T {
  return typeof value === 'string' && Object.hasOwn(labels, value);
}

export function count(
  value: unknown,
  max = 4294967295,
  min = 0,
): value is number {
  return (
    typeof value === 'number' &&
    Number.isSafeInteger(value) &&
    value >= min &&
    value <= max
  );
}

export function digest(value: unknown) {
  return (
    typeof value === 'string' &&
    value.length === 64 &&
    /^[0-9a-f]{64}$/.test(value)
  );
}
export function timestamp(value: unknown) {
  return count(value, 2 ** 40, 1);
}
