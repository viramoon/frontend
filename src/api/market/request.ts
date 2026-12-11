import { privateOptions } from '../adminWeb';

const timeout = 12_000;

export function http(signal: AbortSignal) {
  return {
    ...privateOptions,
    signal: AbortSignal.any([signal, AbortSignal.timeout(timeout)]),
  };
}

export async function collectPages<T>(
  read: (
    offset: number,
  ) => Promise<{ items: T[]; next_offset?: number | null }>,
) {
  const items: T[] = [];
  let pageOffset = 0;
  while (true) {
    const page = await read(pageOffset);
    items.push(...page.items);
    if (page.next_offset == null) return items;
    if (page.next_offset <= pageOffset) throw new Error('Invalid pagination');
    pageOffset = page.next_offset;
  }
}
