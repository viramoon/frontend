import { privateOptions, privateRequest } from './adminWeb';
import { dependencyHealth } from './generated/sdk.gen';
import type { ConnectionCheck, Dependency } from './generated/types.gen';

export const dependencyNames = {
  market_api: '行情 API',
  broker_api: '券商 API',
  google_drive: 'Google Drive',
  ibkr: 'IBKR',
  thetadata: 'ThetaData',
} satisfies Record<Dependency, string>;

function validCheck(row: ConnectionCheck) {
  if (!Object.hasOwn(dependencyNames, row.dependency)) return false;
  if (row.state === 'unconfigured')
    return (
      row.method == null && row.latency_ms == null && row.http_status == null
    );
  if (row.method !== 'tcp' && row.method !== 'http') return false;
  if (row.state === 'timeout' || row.state === 'unreachable')
    return row.latency_ms == null && row.http_status == null;
  if (
    row.state !== 'reachable' &&
    row.state !== 'slow' &&
    row.state !== 'http_error'
  )
    return false;
  if (
    row.latency_ms == null ||
    !Number.isSafeInteger(row.latency_ms) ||
    row.latency_ms < 0
  )
    return false;
  if (row.method === 'tcp')
    return row.http_status == null && row.state !== 'http_error';
  const code = row.http_status;
  return (
    code != null &&
    Number.isInteger(code) &&
    code >= 100 &&
    code <= 599 &&
    (row.state === 'http_error') === (code < 200 || code >= 300)
  );
}

export const readDependencies = (signal: AbortSignal) =>
  privateRequest(async () => {
    const { data } = await dependencyHealth({ ...privateOptions, signal });
    if (
      !Number.isFinite(Date.parse(data.checked_at)) ||
      !Array.isArray(data.checks) ||
      data.checks.length !== Object.keys(dependencyNames).length ||
      !data.checks.every(validCheck) ||
      new Set(data.checks.map((item) => item.dependency)).size !==
        data.checks.length
    )
      throw new Error('Invalid dependency observation');
    return data;
  });
