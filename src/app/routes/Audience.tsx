import { lazy, Suspense, useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useLocation } from 'react-router-dom';
import { interruptedLogout, observeAdminSession } from '../../api/adminWeb';
import { readAudience, guestBoardEnabled } from '../../api/guest';
import { GuestBoard, PublicationPage } from './GuestBoard';

const Workspace = lazy(async () => ({
  default: (await import('./AppRoutes')).AppRoutes,
}));

export function Audience() {
  const { pathname } = useLocation();
  const client = useQueryClient();
  const [view, setView] = useState<'guest' | 'holder' | 'pending'>('pending');
  useEffect(() => {
    let active = true;
    let generation = 0;
    let current: typeof view = 'pending';
    let pending: AbortController | undefined;
    function hide() {
      generation++;
      pending?.abort();
      client.clear();
      current = 'guest';
      setView('guest');
    }
    async function verify() {
      if (interruptedLogout()) {
        hide();
        return;
      }
      const stamp = ++generation;
      pending?.abort();
      pending = new AbortController();
      try {
        const role = await readAudience(
          AbortSignal.any([pending.signal, AbortSignal.timeout(8000)]),
        );
        if (!active || stamp !== generation) return;
        if (role !== current) client.clear();
        current = role;
        setView(role);
      } catch {
        if (active && stamp === generation) hide();
      }
    }
    void verify();
    const listener = observeAdminSession((event) => {
      if (
        event.kind === 'logout' ||
        (event.kind === 'check' && !event.products?.length)
      )
        hide();
      else if (event.kind === 'recheck') void verify();
    });
    const timer = window.setInterval(() => {
      if (current === 'holder') void verify();
    }, 10000);
    const focus = () => {
      void verify();
    };
    const restore = (event: PageTransitionEvent) => {
      if (event.persisted) window.location.reload();
    };
    window.addEventListener('focus', focus);
    window.addEventListener('pageshow', restore);
    window.addEventListener('pagehide', hide);
    return () => {
      active = false;
      pending?.abort();
      listener.stop();
      window.clearInterval(timer);
      window.removeEventListener('focus', focus);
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
  if (view === 'guest') return <GuestBoard />;
  if (view === 'holder' && pathname === '/settings/publication')
    return <PublicationPage />;
  return (
    <Suspense fallback={<p className="guest">正在打开工作台…</p>}>
      <Workspace />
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
