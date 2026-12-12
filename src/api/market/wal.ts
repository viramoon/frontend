import { marketWal, marketWatermarks } from '../generated/sdk.gen';
import type { MarketTradesData, ProductPolicy } from '../generated/types.gen';
import {
  checkPolicy,
  checkRecord,
  matches,
  u64,
  type ProductWindow,
  type Track,
} from '../marketWebModel';
import { http } from './request';

const walPageSize = 4096;
export const historyLimit = 128;

export function offset(value: string, count: number) {
  const result = u64(value) - BigInt(count);
  return (result > 0n ? result : 0n).toString();
}

export function scannedPageEnd(
  after: bigint,
  through: bigint,
  limit: number,
  scanned: number,
  nextAfter: string | null,
) {
  if (!Number.isSafeInteger(scanned) || scanned < 0 || scanned > limit) return;
  const end = after + BigInt(scanned);
  if (end > through || (end === after && end < through)) return;
  if (nextAfter === (end < through ? String(end) : null)) return end;
}

export async function readWindow(
  policy: ProductPolicy,
  signal: AbortSignal,
  previous: ProductWindow | undefined,
  checkpoint: (window: ProductWindow) => void,
): Promise<ProductWindow> {
  const { source, product } = policy;
  const key = { source, product };
  const { data: head } = await marketWatermarks({
    ...http(signal),
    query: key,
  });
  checkPolicy(head.access, policy);
  const durable = head.watermarks.local_durable;
  const headPosition = u64(durable);
  const reusable =
    previous &&
    previous.policy.license === policy.license &&
    u64(previous.durable) <= headPosition
      ? previous
      : undefined;
  if (reusable?.durable === durable)
    return { ...reusable, policy, observedAt: head.as_of };
  let after = reusable?.durable ?? '0';
  const records = reusable ? [...reusable.records] : [];
  while (u64(after) < headPosition) {
    const { data } = await marketWal({
      ...http(signal),
      query: { ...key, after, through: durable, limit: walPageSize },
    });
    checkPolicy(data.access, policy);
    const start = u64(after);
    const end = scannedPageEnd(
      start,
      headPosition,
      walPageSize,
      data.records.length,
      data.next_after,
    );
    if (
      end === undefined ||
      data.through !== durable ||
      u64(data.durable_through) < headPosition ||
      data.records.some(
        (record, index) => u64(record.position) !== start + BigInt(index + 1),
      )
    )
      throw new Error('Incomplete WAL page');
    signal.throwIfAborted();
    for (const record of data.records) checkRecord(record, policy);
    records.push(...data.records);
    after = String(end);
    // Keep verified progress for a later retry. Publish only at the fixed cutoff.
    checkpoint({ policy, records, durable: after, observedAt: head.as_of });
  }
  return { policy, records, durable, observedAt: head.as_of };
}

export function viewWindow(
  track: Track,
): MarketTradesData['query'] & { channel: string } {
  const rows = track.window.records;
  let index = rows.length - 1;
  while (index >= 0 && !matches(rows[index].event, track)) index--;
  const last = rows[index];
  // A sparse partition can have its latest confirmed record outside the default
  // recent product page. Report the page that contains that known record.
  if (
    last &&
    u64(track.window.durable) - u64(last.position) >= BigInt(historyLimit)
  )
    return {
      ...track.partition,
      after: offset(last.position, historyLimit),
      through: last.position,
      limit: historyLimit,
    };
  return { ...track.partition, limit: historyLimit };
}
