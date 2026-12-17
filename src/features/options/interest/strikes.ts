import type { InterestContract } from '../../../api/generated/types.gen';
import { decimalKeys, scaledDecimal } from '../decimal';
import { compare } from './model';

export type Strike = {
  key: bigint;
  strike: string;
  call: bigint | null;
  put: bigint | null;
  change: bigint | null;
  matched: number;
  observed: number;
};
export function movement(contract: InterestContract) {
  return contract.current && contract.previous
    ? BigInt(contract.current.value) - BigInt(contract.previous.value)
    : null;
}

// A selection must survive a new, more precise strike entering the chain.
export function strikeId(strike: string) {
  const [whole, digits = ''] = strike.split('.');
  return scaledDecimal(BigInt(whole + digits), digits.length);
}

export function strikes(contracts: InterestContract[]) {
  const keys = decimalKeys(contracts.map((c) => c.strike));
  const sums = new Map<bigint, Strike>();
  let high = 0n;
  const ordered = contracts
    .map((contract, i) => {
      const key = keys[i];
      const { strike, right, current } = contract;
      const row = sums.get(key) ?? {
        key,
        strike,
        call: null,
        put: null,
        change: null,
        observed: 0,
        matched: 0,
      };
      if (current) {
        row.observed++;
        const count = (row[right] ?? 0n) + BigInt(current.value);
        row[right] = count;
        if (count > high) high = count;
      }
      const delta = movement(contract);
      if (delta != null) {
        row.change = (row.change ?? 0n) + delta;
        row.matched++;
      }
      sums.set(key, row);
      return { contract, key, delta, id: strikeId(strike) };
    })
    .sort(
      (a, b) =>
        compare(a.key, b.key) ||
        a.contract.right.localeCompare(b.contract.right) ||
        a.contract.con_id - b.contract.con_id,
    );
  const observed = [...sums.values()]
    .filter((row) => row.observed)
    .sort((a, b) => compare(a.key, b.key));
  const peak = (side: 'call' | 'put') => {
    const max = observed.reduce(
      (prev, cur) => ((cur[side] ?? 0n) > prev ? cur[side]! : prev),
      0n,
    );
    return max > 0n
      ? observed.filter((row) => row[side] === max).map((row) => row.strike)
      : [];
  };
  // Include both side peaks even if other, more balanced strikes have larger totals.
  const magnitude = (row: Strike) =>
    (row.call ?? 0n) > (row.put ?? 0n) ? (row.call ?? 0n) : (row.put ?? 0n);
  const bands = [...observed]
    .sort((a, b) => compare(magnitude(b), magnitude(a)))
    .slice(0, 10);
  for (const side of ['call', 'put'] as const) {
    const top = peak(side)[0];
    if (top && !bands.some((row) => row.strike === top))
      bands.push(observed.find((row) => row.strike === top)!);
  }
  bands.sort((a, b) => compare(a.key, b.key));
  return {
    ordered,
    bands,
    high,
    count: observed.length,
    call: peak('call'),
    put: peak('put'),
  };
}
export type StrikeAnalysis = ReturnType<typeof strikes>;
