import {
  useCallback,
  useEffect,
  useReducer,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useLocation } from 'react-router-dom';
import { adminWriteSignal } from '../../api/adminWeb';
import { updateWatchlist } from '../../api/market/watchlistActions';
import { SymbolActionsContext } from '../../components/symbolActions';
import {
  isReplayInstrumentId,
  isStrategyWatchlist,
  localPreferenceNotice,
  resolveCanonicalInstrument,
  watchlistMembers,
  type StrategyWatchlist,
} from '../../domain/market/watchlist';
import {
  readPreferences,
  readReplayWatchlist,
  writeReplayWatchlist,
} from '../../features/market/marketPreferences';
import { useMarketControls } from './MarketSession';
import { instrumentHref } from './symbolNavigation';

const storageKey = 'fertile.market.strategy-watchlist-labels.v1';
type Mode = 'live' | 'replay';
type SavedGroups = Record<Mode, StrategyWatchlist[]>;

function readGroups(): SavedGroups {
  try {
    const data = JSON.parse(
      localStorage.getItem(storageKey) ?? '{}',
    ) as Partial<Record<Mode, unknown>>;
    function entries(mode: Mode) {
      const groups: unknown = data[mode];
      return Array.isArray(groups)
        ? groups.filter(
            (item): item is StrategyWatchlist =>
              !!item &&
              typeof item.id === 'string' &&
              isStrategyWatchlist(item.id) &&
              typeof item.label === 'string',
          )
        : [];
    }
    return { live: entries('live'), replay: entries('replay') };
  } catch {
    return { live: [], replay: [] };
  }
}

export function SymbolSession({
  replay,
  children,
}: {
  replay: boolean;
  children: ReactNode;
}) {
  const { search } = useLocation();
  const market = useMarketControls();
  const mode = replay ? 'replay' : 'live';
  const [groups, setGroups] = useState(readGroups);
  const [, notifyReplay] = useReducer((revision: number) => revision + 1, 0);
  const pending = useRef<{ owner?: AbortSignal; tail: Promise<unknown> }>({
    tail: Promise.resolve(),
  });

  useEffect(() => {
    function sync(event: StorageEvent) {
      if (event.key === storageKey) setGroups(readGroups());
      notifyReplay();
    }
    window.addEventListener('storage', sync);
    return () => window.removeEventListener('storage', sync);
  }, []);

  function register(group: StrategyWatchlist) {
    const stored = readGroups();
    const index = stored[mode].findIndex(({ id }) => id === group.id);
    if (index < 0) stored[mode].push(group);
    else stored[mode][index] = group;
    setGroups(stored);
    try {
      localStorage.setItem(storageKey, JSON.stringify(stored));
    } catch {
      // Labels can still be shown in the current session.
    }
  }

  const writeReplayList = useCallback((id: string, ids: readonly string[]) => {
    writeReplayWatchlist(id, ids);
    notifyReplay();
  }, []);

  function enqueue<T>(work: (owner?: AbortSignal) => Promise<T>) {
    const owner = replay ? undefined : adminWriteSignal();
    const previous = pending.current;
    const tail = previous.owner === owner ? previous.tail : Promise.resolve();
    const result = tail.then(() => {
      if (owner?.aborted) throw new Error('会话已更换，未提交排队的自选更新。');
      return work(owner);
    });
    pending.current = { owner, tail: result.catch(() => {}) };
    return result;
  }

  function addToWatchlist(ids: readonly string[]) {
    return enqueue(async (owner) => {
      const resolvedIds = ids.map((id) =>
        resolveCanonicalInstrument(id, replay),
      );
      if (!replay) {
        const result = await updateWatchlist(
          'default',
          (current) => [...current, ...resolvedIds],
          owner,
        );
        if (!owner?.aborted) market?.refresh();
        if (result === 'local-only') return localPreferenceNotice('自选');
        if (result === 'subscription-unconfirmed')
          throw new Error('自选已保存，订阅需求未获确认。');
        if (result === 'subscription-rejected')
          throw new Error('自选已保存，部分标的不支持订阅。');
        if (result === 'subscription-disabled')
          throw new Error('自选已保存，行情采集未启用。');
        return;
      }
      const { fixtureAdapter } = await import(
        '../../features/market/fixtureAdapter'
      );
      const saved = readPreferences(fixtureAdapter.instruments).saved;
      const known = new Set(
        fixtureAdapter.instruments
          .filter(({ kind }) => kind !== 'diagnostic')
          .map(({ id }) => id),
      );
      if (resolvedIds.some((id) => !known.has(id)))
        throw new Error('合成行情目录未提供该标的。');
      writeReplayList('default', [...saved, ...resolvedIds]);
    });
  }

  function syncWatchlist({
    id,
    label,
    instrumentIds,
  }: {
    id: string;
    label: string;
    instrumentIds: readonly string[];
  }) {
    return enqueue(async (owner) => {
      if (!isStrategyWatchlist(id)) throw new Error('策略自选分组 ID 无效。');
      const members = watchlistMembers(
        instrumentIds,
        replay ? isReplayInstrumentId : undefined,
      );
      if (replay) {
        writeReplayList(id, members);
        register({ id, label });
        return;
      }
      const result = await updateWatchlist(id, () => members, owner);
      if (!owner?.aborted) {
        register({ id, label });
        void market?.readGroup?.(id);
      }
      if (result === 'local-only') return localPreferenceNotice('分组');
      if (result === 'subscription-unconfirmed')
        throw new Error('分组已保存，订阅需求未获确认。');
      if (result === 'subscription-rejected')
        throw new Error('分组已保存，部分标的不支持订阅。');
      if (result === 'subscription-disabled')
        throw new Error('分组已保存，行情采集未启用。');
    });
  }

  return (
    <SymbolActionsContext.Provider
      value={{
        href: (destination, instrument, hint) =>
          instrumentHref(destination, instrument, search, {
            ...hint,
            replay: replay || hint?.replay,
          }),
        addToWatchlist,
        syncWatchlist,
        strategyGroups: groups[mode],
        replayList: readReplayWatchlist,
        writeReplayList,
      }}
    >
      {children}
    </SymbolActionsContext.Provider>
  );
}
