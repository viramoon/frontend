import type {
  PaperAsset,
  PaperAssignment,
  PaperInputs,
  PaperRevision,
} from './paper';

export function isPaperInstrument(
  value: unknown,
  asset: PaperAsset,
  indexRoots?: readonly string[],
): value is string {
  if (typeof value !== 'string' || value.startsWith('VX-')) return false;
  // Older previews remain readable. Drafts require fresh compiler capabilities.
  const recognized = indexRoots?.includes(value.split('.')[0]);
  if (asset === 'index')
    return recognized !== false && /^[A-Z][A-Z0-9-]{0,15}\.INDEX$/.test(value);
  return (
    !recognized &&
    /^[A-Z][A-Z0-9-]{0,15}\.(?:XNYS|NYSE|XNAS|NASDAQ|ARCX|ARCA)$/.test(value)
  );
}

export function validAssignment(
  inputs: PaperInputs,
  values: Record<string, unknown>,
  indexRoots?: readonly string[],
): values is PaperAssignment {
  const used = new Set<string>();
  return (
    Object.keys(inputs).length === Object.keys(values).length &&
    Object.entries(inputs).every(([role, asset]) => {
      const value = values[role];
      if (
        !Object.hasOwn(values, role) ||
        !isPaperInstrument(value, asset, indexRoots)
      )
        return false;
      const ticker = value.split('.')[0];
      if (used.has(ticker)) return false;
      used.add(ticker);
      return true;
    })
  );
}

// This is an inert input to the private CLI. It cannot grant execution or
// opt the operator into an untested run, even after browser confirmation.
export function bindingJson(
  revision: PaperRevision,
  instruments: PaperAssignment,
  backtestId: string | null,
) {
  return JSON.stringify({
    apiVersion: 'fertile.finance/paper-binding/v1',
    kind: 'PaperBinding',
    id: revision.id,
    version: revision.version,
    strategy_sha256: revision.contentSha256,
    instruments,
    backtest_id: backtestId,
  });
}
