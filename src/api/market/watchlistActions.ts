import { watchlistMembers } from '../../domain/market/watchlist';
import {
  adminMutationHeaders,
  privateOptions,
  requestStatus,
} from '../adminWeb';
import { WebRequestError } from '../index';
import { getWatchlist, putWatchlist } from '../generated/sdk.gen';
import { OperationError } from '../../domain/operations';

const product = 'restricted_market_data';

function equal(left: readonly string[], right: readonly string[]) {
  return (
    left.length === right.length &&
    left.every((id, index) => id === right[index])
  );
}

function savedStatus(
  data: { unsupported_instrument_ids?: readonly string[] },
  response?: Response,
) {
  if (data.unsupported_instrument_ids?.length) return 'subscription-rejected';
  const state = response?.headers.get('x-finance-subscription-state');
  if (state === 'local-only') return 'local-only';
  if (state === 'disabled') return 'subscription-disabled';
  return 'saved';
}

export async function updateWatchlist(
  id: string,
  change: (current: readonly string[]) => readonly string[],
  owner?: AbortSignal,
) {
  const path = { id };
  async function read() {
    const timeout = AbortSignal.timeout(10_000);
    const { data } = await getWatchlist({
      ...privateOptions,
      path,
      signal: owner ? AbortSignal.any([owner, timeout]) : timeout,
    });
    owner?.throwIfAborted();
    if (
      data.id !== id ||
      !Number.isSafeInteger(data.revision) ||
      data.revision < 0
    )
      throw new Error('无法核对自选版本。');
    return data;
  }

  try {
    const headers = await adminMutationHeaders(product);
    const current = await read();
    owner?.throwIfAborted();
    const members = watchlistMembers(change(current.instrument_ids));
    if (equal(current.instrument_ids, members)) return savedStatus(current);
    try {
      const { data, response } = await putWatchlist({
        ...privateOptions,
        signal: AbortSignal.timeout(10_000),
        path,
        headers,
        body: { revision: current.revision, instrument_ids: members },
      });
      if (data.id === id && equal(data.instrument_ids, members))
        return savedStatus(data, response);
      throw new Error('服务未确认所提交的自选内容。');
    } catch (error) {
      const status = requestStatus(error);
      if (status === 409)
        throw new Error('自选已在其他页面更新，请核对后重试。');
      const lostResponse =
        error instanceof WebRequestError && status === undefined;
      if (!lostResponse && status !== 502 && status !== 503 && status !== 504)
        throw error;
      // A PUT may already have been accepted. Never verify it with a
      // replacement session or imply that switching sessions undid it.
      if (owner?.aborted)
        throw new Error('无法确认保存结果，请核对自选后重试。');
      const saved = await read().catch(() => {
        throw new Error('无法确认保存结果，请核对自选后重试。');
      });
      if (equal(saved.instrument_ids, members))
        return 'subscription-unconfirmed';
      throw new Error('无法确认保存结果，请核对自选后重试。');
    }
  } catch (error) {
    if (
      (error instanceof OperationError && error.code === 'forbidden') ||
      [401, 403].includes(requestStatus(error) ?? 0)
    )
      throw new Error('当前会话无权更新自选。');
    if (requestStatus(error) !== undefined || error instanceof DOMException)
      throw new Error('自选暂时无法更新，请稍后重试。');
    throw error;
  }
}
