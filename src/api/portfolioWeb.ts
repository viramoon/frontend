import { privateOptions, privateRequest, marketReadSignal } from './adminWeb';
import {
  accountOverview,
  accountActivity,
  getPortfolio,
} from './generated/sdk.gen';
import type { AccountActivityData } from './generated/types.gen';

export function readPortfolio(signal?: AbortSignal, account?: string) {
  return privateRequest(async () => {
    const { data } = await getPortfolio({
      ...privateOptions,
      signal: signal ? marketReadSignal(signal) : AbortSignal.timeout(15_000),
      query: account ? { account } : undefined,
    });
    return data;
  });
}

export function readAccounts(signal: AbortSignal) {
  return privateRequest(async () => {
    const { data } = await accountOverview({
      ...privateOptions,
      signal: marketReadSignal(signal),
    });
    return data;
  });
}

export function readAccountEvents(
  query: AccountActivityData['query'],
  signal: AbortSignal,
) {
  return privateRequest(async () => {
    const { data } = await accountActivity({
      ...privateOptions,
      signal: marketReadSignal(signal),
      query,
    });
    return data;
  });
}
