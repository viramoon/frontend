import {
  onlineManager,
  QueryClientContext,
  type QueryKey,
} from '@tanstack/react-query';
import { useContext, useLayoutEffect, useState, type ReactNode } from 'react';
import { statusOptions } from '../../api';
import { guestBoardEnabled } from '../../api/guest';
import {
  checkAdminSession,
  observeAdminSession,
  observeLogout,
  observeOperationalEvents,
  interruptedLogout,
  type SignOut,
  type SessionEvent,
} from '../../api/adminWeb';
import type { Product } from '../../api/generated/types.gen';

import {
  accessKey,
  AdminSessionContext,
  type Session,
} from '../../hooks/useAdminProduct';

function privateQuery({
  queryKey: [group, source, part],
}: {
  queryKey: QueryKey;
}) {
  return (
    ((group === 'research' ||
      group === 'u4' ||
      group === 'portfolio' ||
      group === 'portfolio-risk' ||
      group === 'system' ||
      group === 'trading') &&
      source === 'web') ||
    group === 'options-web' ||
    group === 'market-calendar' ||
    (group === 'backtest-review' && part === 'bars')
  );
}

export function AdminSession({ children }: { children: ReactNode }) {
  const client = useContext(QueryClientContext);
  const [session, setSession] = useState<Session>(() => ({
    generation: 0,
    offline: !onlineManager.isOnline(),
    signOut: interruptedLogout(),
  }));
  useLayoutEffect(() => {
    if (!client) return;
    let signOut: SignOut | undefined = interruptedLogout();
    const replace = (
      products?: Product[],
      current?: Product,
      failed = false,
      loginScope?: object,
    ) => {
      // Removing a query cancels its retryer, including requests whose
      // underlying adapter does not consume the abort signal.
      client.removeQueries({ predicate: privateQuery });
      client.removeQueries({ queryKey: accessKey, type: 'inactive' });
      for (const query of client
        .getQueryCache()
        .findAll({ queryKey: accessKey })) {
        const product = query.queryKey[1] as Product;
        if (product === current) continue;
        void client.cancelQueries({ queryKey: query.queryKey, exact: true });
        client.setQueryData(
          query.queryKey,
          products?.includes(product) ?? false,
        );
      }
      setSession((previous) => ({
        generation: previous.generation + 1,
        loginScope,
        offline: !onlineManager.isOnline(),
        products,
        failed,
        signOut,
      }));
    };
    const receive = (event: SessionEvent) => {
      if (event.kind === 'logout') {
        signOut = event.status;
        replace([]);
        return;
      }
      const reopening = signOut === 'closed';
      if (signOut) {
        if (event.kind !== 'login' || signOut !== 'closed') return;
        signOut = undefined;
      }
      if (event.kind === 'check') {
        replace(
          event.products,
          event.product,
          !event.products,
          event.loginScope,
        );
      } else {
        if (event.kind === 'login') {
          replace();
          if (event.confirming) return;
          if (reopening) {
            // A lost POST may still have set a cookie. The mounted product
            // query still sees the closed session until the next render.
            void checkAdminSession().catch(() => undefined);
            return;
          }
        }
        void client.invalidateQueries({ queryKey: accessKey });
      }
    };
    const subscription = observeAdminSession(receive);
    const stopLogout = guestBoardEnabled() ? undefined : observeLogout();
    const stopOperational = observeOperationalEvents((event) => {
      if (event.kind === 'job') {
        void client.invalidateQueries({ queryKey: ['backtests-web'] });
        void client.invalidateQueries({
          queryKey: ['backtest-review', event.id],
        });
        void client.invalidateQueries({
          queryKey: ['research', 'web', 'runs'],
        });
        void client.invalidateQueries({
          queryKey: ['research', 'web', 'run', event.id],
        });
        void client.invalidateQueries({
          predicate: ({ queryKey }) =>
            typeof queryKey[0] === 'object' &&
            queryKey[0] !== null &&
            '_id' in queryKey[0] &&
            ((queryKey[0] as { _id?: string })._id === 'list' ||
              (queryKey[0] as { _id?: string })._id === 'detail'),
        });
      } else if (event.kind === 'alert') {
        void client.invalidateQueries({ queryKey: ['u4', 'web', 'alerts'] });
        void client.invalidateQueries({ queryKey: statusOptions().queryKey });
      } else if (event.kind === 'backup') {
        void client.invalidateQueries({ queryKey: ['u4', 'web', 'backup'] });
        void client.invalidateQueries({ queryKey: statusOptions().queryKey });
      } else if (event.kind === 'reset') {
        void client.invalidateQueries({ queryKey: ['u4', 'web', 'alerts'] });
        void client.invalidateQueries({ queryKey: ['u4', 'web', 'backup'] });
        void client.invalidateQueries({ queryKey: ['backtests-web'] });
        void client.invalidateQueries({
          queryKey: ['research', 'web', 'runs'],
        });
      }
    });
    function suspend() {
      subscription.suspend();
      replace();
    }
    function restore(event: PageTransitionEvent) {
      if (event.persisted)
        void client?.invalidateQueries({ queryKey: accessKey });
    }
    window.addEventListener('pagehide', suspend);
    window.addEventListener('pageshow', restore);
    const unsubscribe = onlineManager.subscribe((online) => {
      if (!online) {
        suspend();
      } else {
        setSession((previous) => ({ ...previous, offline: false }));
        void client.invalidateQueries({ queryKey: accessKey });
      }
    });
    return () => {
      unsubscribe();
      stopOperational();
      subscription.stop();
      stopLogout?.();
      window.removeEventListener('pagehide', suspend);
      window.removeEventListener('pageshow', restore);
    };
  }, [client]);
  return (
    <AdminSessionContext.Provider value={session}>
      {children}
    </AdminSessionContext.Provider>
  );
}
