import { lazy, Suspense, useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useLocation } from 'react-router-dom';
import {
  checkAdminSession,
  interruptedLogout,
  observeAdminSession,
  observeLogout,
  type SignOut,
} from '../../api/adminWeb';
import { guestBoardEnabled } from '../../api/guest';
import { useAdminSessionRenewal } from '../../hooks/useAdminSessionRenewal';
import { GuestBoard, PublicationPage } from './GuestBoard';

const Workspace = lazy(async () => ({
  default: (await import('./AppRoutes')).AppRoutes,
}));

export function Audience() {
  const { pathname } = useLocation();
  const client = useQueryClient();
  const [view, setView] = useState<'guest' | 'holder' | 'pending'>('pending');
  const [generation, setGeneration] = useState(0);
  const [expiresAt, setExpiresAt] = useState<number | undefined>();
  const [logout, setLogout] = useState<SignOut | undefined>(interruptedLogout);
  // PublicationPage renders outside AppRoutes/AdminSession, so handle
  // interaction renewal and idle expiry here while on /settings/publication.
  useAdminSessionRenewal(
    view === 'holder' && pathname === '/settings/publication',
    expiresAt,
  );
  useEffect(() => {
    let current: typeof view = 'pending';
    let locked = interruptedLogout();
    let pending: AbortController | undefined;

    function enter(next: 'guest' | 'holder') {
      if (next === current && next === 'guest') return;
      // The shared observer emits only changed grants or a replaced session.
      // Discard React form state too, even if both sessions are holders.
      client.clear();
      current = next;
      setGeneration((n) => n + 1);
      setView(next);
    }
    function hide() {
      pending?.abort();
      listener.suspend();
      setExpiresAt(undefined);
      enter('guest');
    }
    function verify(background = true) {
      if (locked || !navigator.onLine) {
        hide();
        return;
      }
      pending?.abort();
      pending = new AbortController();
      // Successful and failed checks both notify the observer, in request order.
      void checkAdminSession(pending.signal, { background }).catch(
        () => undefined,
      );
    }
    const listener = observeAdminSession((event) => {
      if (event.kind === 'expiry') {
        setExpiresAt(event.expiresAt);
      } else if (event.kind === 'logout') {
        locked = event.status;
        setLogout(locked);
        hide();
      } else if (event.kind === 'expired') {
        hide();
      } else if (event.kind === 'check' && !locked) {
        const next =
          event.holder && event.products?.length ? 'holder' : 'guest';
        setExpiresAt(next === 'holder' ? event.expiresAt : undefined);
        enter(next);
      } else if (event.kind === 'recheck') verify(true);
    });
    const stopLogout = observeLogout();
    verify(true);
    const timer = window.setInterval(() => {
      if (current === 'holder') verify(true);
    }, 10000);
    const restore = (event: PageTransitionEvent) => {
      if (event.persisted) window.location.reload();
    };
    const revalidate = () => verify(true);
    window.addEventListener('offline', hide);
    window.addEventListener('online', revalidate);
    window.addEventListener('focus', revalidate);
    window.addEventListener('pageshow', restore);
    window.addEventListener('pagehide', hide);
    return () => {
      pending?.abort();
      stopLogout?.();
      listener.stop();
      window.clearInterval(timer);
      window.removeEventListener('offline', hide);
      window.removeEventListener('online', revalidate);
      window.removeEventListener('focus', revalidate);
      window.removeEventListener('pageshow', restore);
      window.removeEventListener('pagehide', hide);
    };
  }, [client]);
  if (view === 'pending')
    return (
      <p className="guest" role="status">
        正在核对访问权限…
      </p>
    );
  if (view === 'guest') return <GuestBoard logout={logout} />;
  if (view === 'holder' && pathname === '/settings/publication')
    return <PublicationPage key={generation} />;
  return (
    <Suspense fallback={<p className="guest">正在打开工作台…</p>}>
      <Workspace key={generation} />
    </Suspense>
  );
}

export function Entry() {
  return guestBoardEnabled() ? (
    <Audience />
  ) : (
    <Suspense fallback={<p>正在打开工作台…</p>}>
      <Workspace />
    </Suspense>
  );
}
