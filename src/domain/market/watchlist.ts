export const watchlistLimit = 64;

export function isInstrumentId(id: string) {
  return /^(?=[A-Z0-9_.-]{1,96}\.[A-Z0-9][A-Z0-9_-]{0,31}(?![\s\S]))[A-Z0-9][A-Z0-9_-]*(?:\.[A-Z0-9][A-Z0-9_-]*)+$/u.test(
    id,
  );
}

export function isReplayInstrumentId(id: string) {
  return isInstrumentId(id) || /^[A-Z0-9]{1,24}-USD(?![\s\S])/u.test(id);
}

export type StrategyWatchlist = { id: `strategy-${string}`; label: string };

export function isStrategyWatchlist(id: string): id is StrategyWatchlist['id'] {
  return /^strategy-[a-z0-9_-]{1,55}(?![\s\S])/u.test(id);
}

export function watchlistMembers(
  ids: readonly string[],
  valid = isInstrumentId,
) {
  const unique = [...new Set(ids)];
  if (unique.some((id) => !valid(id)))
    throw new Error('此操作需要有效的完整行情标的 ID。');
  if (unique.length > watchlistLimit)
    throw new Error('每组最多保存 64 个标的。未更改自选。');
  return unique;
}
