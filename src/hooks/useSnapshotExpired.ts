import { useEffect, useState } from 'react';

// Use the cache's receive time, independent of the exchange clock. Background
// tabs may defer timers, so verify again when the user returns.
export function useSnapshotExpired(received: number | undefined, ttl: number) {
  const [expiredAt, setExpiredAt] = useState<number>();
  useEffect(() => {
    if (received == null) return;
    const deadline = received + ttl;
    function check() {
      if (Date.now() >= deadline) setExpiredAt(deadline);
    }
    const timer = window.setTimeout(check, Math.max(0, deadline - Date.now()));
    document.addEventListener('visibilitychange', check);
    window.addEventListener('pageshow', check);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', check);
      window.removeEventListener('pageshow', check);
    };
  }, [received, ttl]);
  return received != null && expiredAt === received + ttl;
}
