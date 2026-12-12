export type Level = { price: string; quantity: string };

type Side = 'bid' | 'ask';
type Position = { epoch: bigint; seq: bigint };
type Levels = { bids: readonly Level[]; asks: readonly Level[] };

export type BookEvent =
  | ({ kind: 'snapshot'; asOf: string } & Position & Levels)
  | ({
      kind: 'delta';
      asOf: string;
      updates: readonly (Level & { side: Side })[];
    } & Position)
  | ({ kind: 'reset' } & Position)
  | {
      kind: 'unavailable';
      reason: '盘口陈旧' | '连接中断' | '权限失效' | '盘口失同步';
    };

export type BookState =
  | ({ kind: 'current'; asOf: string } & Position & Levels)
  | { kind: 'waiting'; position?: Position; reason: string };

// The adapter validates wire-level decimals. Keep the original strings for
// display and convert to scaled integers for comparison and arithmetic.
export function bookDecimal(value: string, places = 28) {
  const point = value.indexOf('.');
  if (point < 0) return BigInt(value.padEnd(value.length + places, '0'));
  const digits = value.slice(0, point) + value.slice(point + 1);
  return BigInt(digits.padEnd(point + places, '0'));
}

// The wire decoder accepts canonical decimal text. A deletion does not
// require converting a quantity to a 28-place integer.
export function isZeroQuantity(value: string) {
  return /^-?0(?:\.0+)?$/.test(value);
}

function before(left: bigint, right: bigint, side: Side) {
  return side === 'bid' ? left > right : left < right;
}

function validSnapshot(levels: readonly Level[], side: Side) {
  let previous: bigint | undefined;
  for (const level of levels) {
    const key = bookDecimal(level.price);
    if (
      (previous !== undefined && !before(previous, key, side)) ||
      level.quantity.startsWith('-') ||
      isZeroQuantity(level.quantity)
    )
      return false;
    previous = key;
  }
  return true;
}

// The initial snapshot establishes strict ordering. A single edit can seek
// directly to its level without parsing every other price or re-sorting it.
function editLevel(
  current: readonly Level[],
  side: Side,
  key: bigint,
  value: Level | undefined,
) {
  let low = 0;
  let high = current.length;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (before(bookDecimal(current[middle].price), key, side)) low = middle + 1;
    else high = middle;
  }
  const present =
    low < current.length && bookDecimal(current[low].price) === key;
  if (!present && !value) return current;
  const next = current.slice();
  if (!value) next.splice(low, 1);
  else if (present) next[low] = value;
  else next.splice(low, 0, value);
  return next;
}

function updateLevels(
  current: readonly Level[],
  updates: Extract<BookEvent, { kind: 'delta' }>['updates'],
  side: Side,
) {
  // Quantities replace the absolute level. Only the last update to each
  // numeric price survives, including a deletion or a scale change.
  let changes: Map<bigint, Level | undefined> | undefined;
  for (const update of updates) {
    if (update.side !== side) continue;
    const key = bookDecimal(update.price);
    const value = isZeroQuantity(update.quantity)
      ? undefined
      : { price: update.price, quantity: update.quantity };
    if (updates.length === 1) return editLevel(current, side, key, value);
    changes ??= new Map();
    changes.set(key, value);
  }
  if (!changes) return current;
  // Merge a batch in one pass, avoiding repeated array shifts.
  const edits = [...changes].sort(([a], [b]) =>
    a === b ? 0 : before(a, b, side) ? -1 : 1,
  );
  const next: Level[] = [];
  let index = 0;
  let price = current.length ? bookDecimal(current[0].price) : undefined;
  for (const [key, value] of edits) {
    while (price !== undefined && before(price, key, side)) {
      next.push(current[index++]);
      price =
        index < current.length ? bookDecimal(current[index].price) : undefined;
    }
    if (price === key) {
      index++;
      price =
        index < current.length ? bookDecimal(current[index].price) : undefined;
    }
    if (value) next.push(value);
  }
  while (index < current.length) next.push(current[index++]);
  return next;
}

export const waitingForBook: BookState = {
  kind: 'waiting',
  reason: '等待盘口快照',
};

export function applyBookEvent(state: BookState, event: BookEvent): BookState {
  const previous =
    state.kind === 'current'
      ? { epoch: state.epoch, seq: state.seq }
      : state.position;
  if (event.kind === 'unavailable') {
    return { kind: 'waiting', position: previous, reason: event.reason };
  }

  const { epoch, seq } = event;
  if (previous && epoch < previous.epoch) return state;
  if (event.kind === 'snapshot') {
    if (previous && epoch === previous.epoch && seq <= previous.seq)
      return state;
    if (!validSnapshot(event.bids, 'bid') || !validSnapshot(event.asks, 'ask'))
      return {
        kind: 'waiting',
        position: { epoch, seq },
        reason: '盘口失同步：快照档位无效',
      };
    return {
      kind: 'current',
      epoch,
      seq,
      asOf: event.asOf,
      bids: event.bids,
      asks: event.asks,
    };
  }
  const position = { epoch, seq };
  if (previous && epoch === previous.epoch && seq <= previous.seq) {
    return {
      kind: 'waiting',
      position: previous,
      reason: '盘口失同步：序号重复或回退',
    };
  }
  if (event.kind === 'reset') {
    return { kind: 'waiting', position, reason: '盘口重置，等待新快照' };
  }
  if (
    state.kind !== 'current' ||
    epoch !== state.epoch ||
    seq !== state.seq + 1n
  ) {
    return { kind: 'waiting', position, reason: '盘口失同步：等待新快照' };
  }

  return {
    kind: 'current',
    epoch,
    seq,
    asOf: event.asOf,
    bids: updateLevels(state.bids, event.updates, 'bid'),
    asks: updateLevels(state.asks, event.updates, 'ask'),
  };
}
