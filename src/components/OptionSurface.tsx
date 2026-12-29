import { useMemo, useState, type ReactNode } from 'react';
import { optionSurface, type Surface } from '../domain/research/optionSurface';
import { useViewportTiers } from '../hooks/useViewportTiers';
import { ReadingTable } from './ReadingTable';

type Mode = 'overview' | 'term' | 'smile';

export function OptionSurface({
  snapshot,
  requestedExpiry,
  children,
}: {
  snapshot: Surface & { listingRoot?: string };
  requestedExpiry?: string;
  children?: (mode: Mode, expiry: string) => ReactNode;
}) {
  const viewport = useViewportTiers();
  const surface = useMemo(
    () => optionSurface(snapshot, requestedExpiry),
    [snapshot, requestedExpiry],
  );
  const [selection, select] = useState<Mode>(children ? 'overview' : 'term');
  const [expiry, selectExpiry] = useState('');
  if (!surface)
    return <p role="alert">无法核验点时期权的期限、行权价或波动率。</p>;
  const { terms, groups } = surface;
  if (!terms.length && !groups.size) return null;
  const mode =
    selection === 'overview' && children
      ? 'overview'
      : groups.size && (selection === 'smile' || !terms.length)
        ? 'smile'
        : 'term';
  const expiries = [...groups.keys()];
  const active = groups.has(expiry) ? expiry : expiries[0];
  const contracts = children
    ? [
        {
          title: '实际合约',
          read: (p: { contractId?: string }) => p.contractId,
        },
      ]
    : [];
  return (
    <section
      {...viewport}
      aria-label="点时隐含波动率"
      data-surface={mode}
      data-expiry={mode === 'term' ? undefined : active}
    >
      <div className={children ? 'series-panel' : undefined}>
        <div className="series-legend">
          {snapshot.listingRoot && (
            <strong>{snapshot.listingRoot} · 隐含波动率</strong>
          )}
          <div role="group" aria-label="波动率视图">
            {children && (
              <button
                type="button"
                aria-pressed={mode === 'overview'}
                onClick={() => select('overview')}
              >
                全部观测
              </button>
            )}
            <button
              type="button"
              disabled={!terms.length}
              aria-pressed={mode === 'term'}
              onClick={() => select('term')}
            >
              期限结构
            </button>
            <button
              type="button"
              disabled={!groups.size}
              aria-pressed={mode === 'smile'}
              onClick={() => select('smile')}
            >
              波动率微笑
            </button>
          </div>
          {mode !== 'term' && (
            <label>
              {children ? '观察到期日' : '微笑到期日'}{' '}
              <select
                value={active}
                onChange={(e) => selectExpiry(e.target.value)}
              >
                {expiries.map((value) => (
                  <option key={value}>{value}</option>
                ))}
              </select>
            </label>
          )}
        </div>
        {children?.(mode, active)}
      </div>
      {mode === 'smile' && (
        <ReadingTable
          key={active}
          label="波动率微笑读数"
          rows={groups.get(active) ?? []}
          columns={[
            { title: '行权价', read: (p) => p.strike },
            { title: '方向', read: (p) => (p.right === 'C' ? 'Call' : 'Put') },
            { title: '隐含波动率', read: (p) => p.iv },
            ...contracts,
          ]}
        />
      )}
      {mode === 'term' && (
        <ReadingTable<(typeof terms)[number]>
          label="期限结构读数"
          rows={terms}
          columns={[
            { title: '到期日', read: (term) => term.expiry },
            { title: '平值行权价', read: (term) => term.atmStrike },
            { title: '平值隐含波动率', read: (term) => term.atmIv },
            ...contracts,
          ]}
        />
      )}
    </section>
  );
}
