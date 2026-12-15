import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import { createWebMarketAdapter } from '../../api/marketWeb';
import { useAdminSession } from '../../hooks/useAdminProduct';

function createSession() {
  const adapter = createWebMarketAdapter();
  let users = 0;
  let stop: (() => void) | undefined;
  return {
    adapter,
    attach() {
      users++;
      stop ??= adapter.start();
      return () => {
        users--;
        // The search dialog can hand off to the chart in the same render.
        queueMicrotask(() => {
          if (users === 0) {
            stop?.();
            stop = undefined;
          }
        });
      };
    },
  };
}

const Context = createContext<ReturnType<typeof createSession> | null>(null);

export function MarketSession({ children }: { children: ReactNode }) {
  const generation = useAdminSession()?.generation;
  const session = useMemo(createSession, [generation]);
  return <Context.Provider value={session}>{children}</Context.Provider>;
}

// Callers mount this hook after confirming the same market product capability.
export function useAuthorizedMarket() {
  return useSearchMarket(true)!;
}

export function useSearchMarket(enabled: boolean) {
  const session = useContext(Context);
  if (!session) throw new Error('MarketSession is required');
  const { adapter, attach } = session;
  useSyncExternalStore(adapter.subscribe, adapter.revision);
  useEffect(() => (enabled ? attach() : undefined), [attach, enabled]);
  return enabled ? adapter : undefined;
}

export function useMarketControls() {
  return useContext(Context)?.adapter.web;
}
