import {
  onlineManager,
  QueryClientContext,
  type QueryKey,
} from '@tanstack/react-query';
import {
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useInRouterContext, useLocation } from 'react-router-dom';
import { statusOptions } from '../../api';
import { guestBoardEnabled } from '../../api/guest';
import {
  adminSessionExpiresAt,
  checkAdminSession,
  notifyAdminSessionActivity,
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
import { useAdminSessionRenewal } from '../../hooks/useAdminSessionRenewal';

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
    group === 'private' ||
    (group === 'backtest-review' && part === 'bars')
  );
}

function RouterActivityBridge({ active }: { active: boolean }) {
  const { pathname, search, hash } = useLocation();
  const routeKey = `${pathname}${search}${hash}`;
  const previous = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!active) {
      previous.current = routeKey;
      return;
    }
    if (previous.current !== undefined && previous.current !== routeKey) {
      notifyAdminSessionActivity();
    }
    previous.current = routeKey;
  }, [active, routeKey]);
  return null;
}

export function AdminSession({ children }: { children: ReactNode }) {
  const client = useContext(QueryClientContext);
  const inRouter = useInRouterContext();
  const [session, setSession] = useState<Session>(() => ({
    generation: 0,
    expiresAt: adminSessionExpiresAt(),
    offline: !onlineManager.isOnline(),
    signOut: interruptedLogout(),
  }));
  const activeHolder = Boolean(
    session.products?.length && !session.signOut && !session.offline,
  );
  useAdminSessionRenewal(activeHolder, session.expiresAt);
  useLayoutEffect(() => {
    if (!client) return;
    let signOut: SignOut | undefined = interruptedLogout();
    const replace = (
      products?: Product[],
      current?: Product,
      failed = false,
      loginScope?: object,
      expiresAt?: number,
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
        expiresAt: products?.length ? expiresAt : undefined,
        failed,
        signOut,
      }));
    };
    const receive = (event: SessionEvent) => {
      if (event.kind === 'expiry') {
        setSession((previous) =>
          previous.expiresAt === event.expiresAt
            ? previous
            : { ...previous, expiresAt: event.expiresAt },
        );
        return;
      }
      if (event.kind === 'logout') {
        signOut = event.status;
        replace([]);
        return;
      }
      if (event.kind === 'expired') {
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
          event.expiresAt,
        );
      } else {
        if (event.kind === 'login') {
          replace();
          if (event.confirming) return;
          if (reopening) {
            // A lost POST may still have set a cookie. The mounted product
            // query still sees the closed session until the next render.
            void checkAdminSession(undefined, { background: true }).catch(
              () => undefined,
            );
            return;
          }
        }
        const activeAccess = client
          .getQueryCache()
          .findAll({ queryKey: accessKey, type: 'active' });
        if (activeAccess.length > 0) {
          void client.invalidateQueries({ queryKey: accessKey });
        } else if (event.kind === 'recheck') {
          void checkAdminSession(undefined, { background: true }).catch(
            () => undefined,
          );
        }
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
      {inRouter && <RouterActivityBridge active={activeHolder} />}
      {children}
    </AdminSessionContext.Provider>
  );
}
