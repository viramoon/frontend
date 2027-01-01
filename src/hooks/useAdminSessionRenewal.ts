import { useEffect } from 'react';
import {
  checkAdminSession,
  notifyAdminSessionActivity,
  syncAdminSessionExpiry,
} from '../api/adminWeb';

const ACTIVITY_MESSAGE_TYPES = new Set([
  'fertile:admin-activity',
  'fertile:production-activity',
]);

function readMessageExpiry(payload: Record<string, unknown>) {
  const raw = payload.expires_in ?? payload.expiresIn;
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) {
    return Math.floor(raw);
  }
  return undefined;
}

/**
 * Renews an active administrator session on explicit user interaction (throttled
 * inside adminWeb) and schedules a passive background recheck when the known
 * expiry deadline elapses. Idle pages and background polls never renew.
 */
export function useAdminSessionRenewal(active: boolean, expiresAt?: number) {
  useEffect(() => {
    if (!active) return;

    function onInteraction() {
      notifyAdminSessionActivity();
    }

    function onMessage(event: MessageEvent) {
      if (event.origin !== window.location.origin) return;
      if (typeof event.data !== 'object' || event.data === null) return;
      const payload = event.data as Record<string, unknown>;
      if (
        typeof payload.type !== 'string' ||
        !ACTIVITY_MESSAGE_TYPES.has(payload.type)
      ) {
        return;
      }
      const expiresIn = readMessageExpiry(payload);
      if (expiresIn !== undefined) {
        syncAdminSessionExpiry(expiresIn);
      }
      notifyAdminSessionActivity();
    }

    const capturePassive = { capture: true, passive: true } as const;
    window.addEventListener('pointerdown', onInteraction, capturePassive);
    window.addEventListener('click', onInteraction, capturePassive);
    window.addEventListener('keydown', onInteraction, capturePassive);
    window.addEventListener('input', onInteraction, capturePassive);
    window.addEventListener('message', onMessage);

    return () => {
      window.removeEventListener('pointerdown', onInteraction, capturePassive);
      window.removeEventListener('click', onInteraction, capturePassive);
      window.removeEventListener('keydown', onInteraction, capturePassive);
      window.removeEventListener('input', onInteraction, capturePassive);
      window.removeEventListener('message', onMessage);
    };
  }, [active]);

  useEffect(() => {
    if (!active || expiresAt === undefined) return;
    const delay = Math.max(0, expiresAt - Date.now());
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      // Confirm authoritative expiry via passive background poll; never renew.
      void checkAdminSession(controller.signal, { background: true }).catch(
        () => undefined,
      );
    }, delay);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [active, expiresAt]);
}
