import { privateOptions, privateRequest } from './adminWeb';
import { getPortfolio } from './generated/sdk.gen';

export function readPortfolio(signal?: AbortSignal) {
  return privateRequest(async () => {
    const { data } = await getPortfolio({ ...privateOptions, signal });
    return data;
  });
}
