const firstRetryMs = 1000;
const maxRetryMs = 15_000;
const backgroundMultiplier = 4;
const freshnessWindowMs = 30_000;

export function streamNeedsCheck(lastActivity: number) {
  return Date.now() - lastActivity >= freshnessWindowMs;
}

export function streamRetry(retry: () => void, checkForeground: () => void) {
  let cap = firstRetryMs;
  let stopped = false;
  let hidden = document.visibilityState === 'hidden';
  let pending: { started: number; cap: number; jitter: number } | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;

  function run() {
    clearTimeout(timer);
    pending = undefined;
    if (!stopped) retry();
  }

  function arm() {
    if (!pending) return;
    clearTimeout(timer);
    const limit = hidden
      ? Math.min(maxRetryMs, pending.cap * backgroundMultiplier)
      : pending.cap;
    const deadline = pending.started + Math.floor(pending.jitter * limit);
    timer = setTimeout(run, Math.max(0, deadline - Date.now()));
  }

  function onVisibility() {
    const nextHidden = document.visibilityState === 'hidden';
    if (hidden === nextHidden) return;
    hidden = nextHidden;
    if (hidden) arm();
    else if (pending) run();
    else checkForeground();
  }

  document.addEventListener('visibilitychange', onVisibility);
  return {
    schedule() {
      if (stopped) return;
      pending = { started: Date.now(), cap, jitter: Math.random() };
      cap = Math.min(maxRetryMs, cap * 2);
      arm();
    },
    reset() {
      cap = firstRetryMs;
    },
    stop() {
      stopped = true;
      clearTimeout(timer);
      pending = undefined;
      document.removeEventListener('visibilitychange', onVisibility);
    },
  };
}
