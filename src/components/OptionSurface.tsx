import { useMemo, useState } from 'react';
import { optionSurface, type Surface } from '../domain/research/optionSurface';
import { useViewportTiers } from '../hooks/useViewportTiers';
import { ReadingTable } from './ReadingTable';

export function OptionSurface({
  snapshot,
  requestedExpiry,
}: {
  snapshot: Surface;
  requestedExpiry?: string;
}) {
  const viewport = useViewportTiers();
  const surface = useMemo(
    () => optionSurface(snapshot, requestedExpiry),
    [snapshot, requestedExpiry],
  );
  const [smile, showSmile] = useState(false);
  const [expiry, selectExpiry] = useState('');
  if (!surface)
    return <p role="alert">无法核验点时期权的期限、行权价或波动率。</p>;
  const { terms, groups } = surface;
  if (!terms.length && !groups.size) return null;
  const showPoints = !!groups.size && (smile || !terms.length);
  const expiries = [...groups.keys()];
  const active = groups.has(expiry) ? expiry : expiries[0];
  return (
    <section
      {...viewport}
      aria-label="点时隐含波动率"
      data-surface={showPoints ? 'smile' : 'term'}
      data-expiry={showPoints ? active : undefined}
    >
      <div role="group" aria-label="波动率视图">
        <button
          type="button"
          disabled={!terms.length}
          aria-pressed={!showPoints}
          onClick={() => showSmile(false)}
        >
          期限结构
        </button>
        <button
          type="button"
          disabled={!groups.size}
          aria-pressed={showPoints}
          onClick={() => showSmile(true)}
        >
          波动率微笑
        </button>
      </div>
      {showPoints ? (
        <>
          <label>
            微笑到期日
            <select
              value={active}
              onChange={(e) => selectExpiry(e.target.value)}
            >
              {expiries.map((value) => (
                <option key={value}>{value}</option>
              ))}
            </select>
          </label>
          <ReadingTable
            key={active}
            label="波动率微笑读数"
            rows={groups.get(active) ?? []}
            columns={[
              { title: '行权价', read: (p) => p.strike },
              {
                title: '方向',
                read: (p) => (p.right === 'C' ? 'Call' : 'Put'),
              },
              { title: '隐含波动率', read: (p) => p.iv },
            ]}
          />
        </>
      ) : (
        <ReadingTable
          label="期限结构读数"
          rows={terms}
          columns={[
            { title: '到期日', read: (term) => term.expiry },
            { title: '平值行权价', read: (term) => term.atmStrike },
            { title: '平值隐含波动率', read: (term) => term.atmIv },
          ]}
        />
      )}
    </section>
  );
}
