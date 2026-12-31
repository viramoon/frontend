import { bearerAuth, WebRequestError } from './index';
import {
  capabilities,
  createSession,
  deleteSession,
} from './generated/sdk.gen';
import type {
  Capabilities,
  Product,
  SessionCreated,
} from './generated/types.gen';
import { OperationError } from '../domain/operations';

const sameOrigin = {
  throwOnError: true,
  cache: 'no-store',
  credentials: 'same-origin',
} as const;

export type SignOut = 'pending' | 'failed' | 'closed';
type SessionChange =
  | { kind: 'login'; confirming: boolean }
  | { kind: 'recheck' }
  | { kind: 'logout'; status: SignOut };
export type SessionEvent =
  | {
      kind: 'check';
      products?: Product[];
      product?: Product;
      loginScope: object;
      holder: boolean;
    }
  | SessionChange;
type AccessEvent =
  | { kind: 'check'; data?: Capabilities; product?: Product }
  | SessionChange;
type Observer = (order: number, event: AccessEvent) => void;
const observers = new Set<Observer>();
let sequence = 0;
let loginAttempt = 0;
let pendingWrites = new AbortController();

export function adminWriteSignal() {
  return pendingWrites.signal;
}

function cancelPendingWrites() {
  pendingWrites.abort(new OperationError('forbidden'));
  pendingWrites = new AbortController();
}

// A replaced cookie has a new CSRF token even when all products are unchanged.
// Keep the comparison local to this subscription. Neither the token nor a
// derivative of it belongs in a query key, a query result or browser storage.
export function observeAdminSession(receive: (event: SessionEvent) => void) {
  let last = sequence;
  let recheckStarted = sequence;
  let token: string | null | undefined;
  let loginScope = {};
  let grants: string | undefined;
  const observer: Observer = (order, event) => {
    if (order <= last) {
      // An older login may still set a cookie. Verify it without clearing
      // a newer session until the current credentials actually change.
      if (event.kind === 'login') receive({ kind: 'recheck' });
      return;
    }
    if (event.kind === 'recheck') {
      // A burst of 401 responses from the same page needs one recheck.
      if (order <= recheckStarted) return;
      recheckStarted = sequence;
      receive(event);
      return;
    }
    last = order;
    if (event.kind === 'login' || event.kind === 'logout') {
      cancelPendingWrites();
      if (event.kind === 'logout') {
        token = undefined;
        loginScope = {};
      }
      grants = undefined;
      receive(event);
      return;
    }
    const { data, product } = event;
    const products = data
      ? data.subject === 'admin'
        ? [...data.products].sort()
        : []
      : undefined;
    const next = products?.join(',');
    if (data && next === grants && token === data.csrf_token) return;
    if (grants !== undefined) cancelPendingWrites();
    // An unavailable check invalidates the view, but cannot establish a new
    // login. Only compare confirmed credentials here, within the subscription.
    if (data && token !== data.csrf_token) {
      token = data.csrf_token;
      loginScope = {};
    }
    grants = next;
    receive({
      kind: 'check',
      products,
      product,
      loginScope,
      holder: data?.subject === 'admin' && Boolean(data.csrf_token),
    });
  };
  observers.add(observer);
  return {
    suspend() {
      // Ignore older checks and require new grants after a disconnect.
      last = sequence;
      recheckStarted = sequence;
      grants = undefined;
      cancelPendingWrites();
    },
    stop() {
      token = undefined;
      if (observers.delete(observer)) cancelPendingWrites();
    },
  };
}

function announce(order: number, event: AccessEvent) {
  for (const observer of observers) observer(order, event);
}

export function recheckAdminSession() {
  announce(++sequence, { kind: 'recheck' });
}

const sessionFetch: typeof fetch = async (input, init) => {
  const order = ++sequence;
  const response = await fetch(input, init);
  if (
    response.status === 401 &&
    input instanceof Request &&
    input.credentials === 'same-origin' &&
    !input.headers.has('Authorization') &&
    !input.signal.aborted
  )
    announce(order, { kind: 'recheck' });
  return response;
};

export const privateOptions = { ...sameOrigin, fetch: sessionFetch };

// Keep route/session cancellation while bounding a stalled browser fetch.
// The longest upstream market read (Theta history) has a 10-second deadline.
export function marketReadSignal(signal: AbortSignal) {
  return AbortSignal.any([signal, AbortSignal.timeout(15_000)]);
}

export function requestStatus(error: unknown) {
  return error instanceof WebRequestError ? error.status : undefined;
}

export async function privateRequest<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    if (error instanceof OperationError) throw error;
    switch (requestStatus(error)) {
      case 401:
      case 403:
        throw new OperationError('forbidden');
      case 409:
      case 428:
        throw new OperationError('conflict');
      case 422:
        throw new OperationError('invalid');
      default:
        throw new OperationError('unavailable');
    }
  }
}

async function fetchCapabilities(signal?: AbortSignal) {
  const { data } = await capabilities({
    ...sameOrigin,
    signal: signal
      ? AbortSignal.any([signal, AbortSignal.timeout(10_000)])
      : AbortSignal.timeout(10_000),
  });
  signal?.throwIfAborted();
  if (
    !Array.isArray(data.products) ||
    data.products.some(
      (product) => typeof product !== 'string' || !product.trim(),
    )
  )
    throw new OperationError('unavailable');
  return data;
}

async function readCapabilities(signal?: AbortSignal, product?: Product) {
  const order = ++sequence;
  try {
    const data = await fetchCapabilities(signal);
    announce(order, { kind: 'check', data, product });
    return data;
  } catch (error) {
    if (!signal?.aborted) announce(order, { kind: 'check', product });
    throw error;
  }
}

export type LoginTarget = 'entry' | 'capsule' | Product;
type LoginResult =
  | { status: 'confirmed' | 'denied' | 'notKept'; products: Product[] }
  | { status: 'refused' | 'unconfirmed' | 'cancelled' };
let login: { attempt: number; result: Promise<LoginResult> } | undefined;

// Focus, reopening the capsule and enabling a product after logout can all
// trigger a second read. Share only verified grants, never a token or a
// response that could be broadcast ahead of the login confirmation.
async function readGrants(signal?: AbortSignal, product?: Product) {
  const pending = login;
  if (pending) {
    const result = await pending.result;
    signal?.throwIfAborted();
    if (pending.attempt !== loginAttempt || !('products' in result))
      throw new OperationError('unavailable');
    return [...result.products];
  }
  const data = await readCapabilities(signal, product);
  return data.subject === 'admin' ? [...data.products].sort() : [];
}

export async function hasAdminProduct(product: Product, signal?: AbortSignal) {
  return privateRequest(async () =>
    (await readGrants(signal, product)).includes(product),
  );
}

export async function checkAdminSession(signal?: AbortSignal) {
  return privateRequest(() => readGrants(signal));
}

export async function openAdminSession(
  token: string,
  target: LoginTarget,
  signal: AbortSignal,
) {
  if (signal.aborted) return 'cancelled';
  const attempt = ++loginAttempt;
  const result = exchangeSession(token, target, signal, attempt);
  login = { attempt, result };
  // The next route checks its own grants even if this POST is still pending.
  function release() {
    if (login?.attempt === attempt) login = undefined;
  }
  signal.addEventListener('abort', release, { once: true });
  try {
    return (await result).status;
  } finally {
    signal.removeEventListener('abort', release);
    release();
  }
}

async function exchangeSession(
  token: string,
  target: LoginTarget,
  signal: AbortSignal,
  attempt: number,
): Promise<LoginResult> {
  const order = ++sequence;
  const stale = () => signal.aborted || attempt !== loginAttempt;
  let confirming = false;
  let created: SessionCreated;
  try {
    const { data } = await privateRequest(() =>
      createSession({
        ...sameOrigin,
        auth: bearerAuth(token),
        headers: { Origin: window.location.origin },
        signal: AbortSignal.timeout(10_000),
      }),
    );
    created = data;
    confirming = !stale();
  } catch (cause) {
    if (stale()) return { status: 'cancelled' };
    return {
      status:
        cause instanceof OperationError && cause.code === 'forbidden'
          ? 'refused'
          : 'unconfirmed',
    };
  } finally {
    // Even a lost response may have replaced the cookie. Clear the old view
    // immediately. A successful exchange owns the single follow-up check.
    if (!confirming && login?.attempt === attempt) login = undefined;
    announce(order, { kind: 'login', confirming });
  }
  if (stale()) return { status: 'cancelled' };
  const check = ++sequence;
  let verified: Capabilities | undefined;
  try {
    const current = await fetchCapabilities(signal);
    if (stale()) return { status: 'cancelled' };
    if (current.subject === 'anonymous') {
      verified = current;
      return { status: 'notKept', products: [] };
    }
    if (
      current.subject !== 'admin' ||
      typeof created?.csrf_token !== 'string' ||
      !created.csrf_token.trim() ||
      current.csrf_token !== created.csrf_token
    )
      return { status: 'unconfirmed' };
    verified = current;
    return {
      products: [...current.products].sort(),
      status:
        current.products.length &&
        (target === 'entry' ||
          target === 'capsule' ||
          current.products.includes(target))
          ? 'confirmed'
          : 'denied',
    };
  } catch {
    return { status: stale() ? 'cancelled' : 'unconfirmed' };
  } finally {
    // The managed entry navigates only once. Publishing its probe would
    // also mount the private workspace at the previous guest URL.
    if (target !== 'entry' && attempt === loginAttempt) {
      if (signal.aborted) {
        login = undefined;
        recheckAdminSession();
      } else announce(check, { kind: 'check', data: verified });
    }
  }
}

// Keep only an interrupted-logout flag across reloads. Never persist the
// capability, the token, or the current document. No ordinary poll may
// restore a private view while the result of the DELETE is uncertain.
const interrupted = 'fertile.logout.pending';
export function interruptedLogout(): SignOut | undefined {
  try {
    return sessionStorage.getItem(interrupted) ? 'failed' : undefined;
  } catch {
    return undefined;
  }
}
const channelName = 'fertile.admin.logout';
const logoutTimeout = 10_000;
let logoutChannel: BroadcastChannel | undefined;
let activeLogout: string | undefined;
function locked(status: SignOut) {
  ++loginAttempt;
  login = undefined;
  try {
    if (status === 'closed') sessionStorage.removeItem(interrupted);
    else sessionStorage.setItem(interrupted, '1');
  } catch {
    /* In-memory protection still applies. */
  }
  announce(++sequence, { kind: 'logout', status });
}
function applyLogout(attempt: string, status: SignOut) {
  if (status !== 'pending' && activeLogout !== attempt) return false;
  activeLogout = status === 'pending' ? attempt : undefined;
  locked(status);
  return true;
}
export function observeLogout() {
  if (!window.BroadcastChannel) return;
  const channel = new BroadcastChannel(channelName);
  let deadline: number | undefined;
  logoutChannel = channel;
  channel.onmessage = ({ data }) => {
    const { attempt, status } = data ?? {};
    if (
      typeof attempt !== 'string' ||
      (status !== 'pending' && status !== 'closed' && status !== 'failed')
    )
      return;
    if (!applyLogout(attempt, status)) {
      // A tab opened after the request may not have received its start.
      // Recheck capabilities without accepting an unrelated success.
      if (!activeLogout && status === 'closed') recheckAdminSession();
      return;
    }
    window.clearTimeout(deadline);
    if (status === 'pending') {
      // Closing the initiating tab can abort DELETE without a final message.
      // Keep the local lock, but offer a retry within the same request limit.
      deadline = window.setTimeout(
        () => applyLogout(attempt, 'failed'),
        logoutTimeout,
      );
    }
  };
  return () => {
    window.clearTimeout(deadline);
    channel.close();
    if (channel === logoutChannel) logoutChannel = undefined;
  };
}
function hideSession(attempt: string, status: SignOut) {
  if (applyLogout(attempt, status))
    logoutChannel?.postMessage({ attempt, status });
}
export async function closeAdminSession() {
  const attempt = crypto.getRandomValues(new Uint32Array(4)).join('-');
  hideSession(attempt, 'pending');
  try {
    const options = {
      ...sameOrigin,
      signal: AbortSignal.timeout(logoutTimeout),
    };
    const { data } = await capabilities(options);
    if (activeLogout !== attempt) return;
    if (data.subject === 'admin' && data.csrf_token) {
      const { response } = await deleteSession({
        ...options,
        headers: {
          Origin: window.location.origin,
          'X-CSRF-Token': data.csrf_token,
        },
      });
      if (response.status !== 204) throw new OperationError('unavailable');
      const check = await capabilities(options);
      if (check.data.subject !== 'anonymous')
        throw new OperationError('unavailable');
    } else if (data.subject !== 'anonymous')
      throw new OperationError('unavailable');
    hideSession(attempt, 'closed');
  } catch {
    hideSession(attempt, 'failed');
  }
}

export async function adminMutationHeaders(
  product: Product,
  signal?: AbortSignal,
) {
  // A delayed capability response may belong to a view that has already
  // been revoked, even if the replacement session grants the same product.
  if (login) throw new OperationError('forbidden');
  const owner = adminWriteSignal();
  const lifetime = signal ? AbortSignal.any([signal, owner]) : owner;
  const data = await readCapabilities(lifetime);
  lifetime.throwIfAborted();
  if (
    data.subject !== 'admin' ||
    !data.products.includes(product) ||
    !data.csrf_token
  ) {
    throw new OperationError('forbidden');
  }
  return { Origin: window.location.origin, 'X-CSRF-Token': data.csrf_token };
}

export type OperationalSseEvent =
  | { kind: 'job'; id: string; status: string; attempt: number }
  | {
      kind: 'alert';
      id: string;
      disposition: string;
      phase: string;
      severity: string;
    }
  | { kind: 'backup'; state: string; alert: boolean; degraded: boolean }
  | { kind: 'reset'; reason?: string };

type OperationalListener = (event: OperationalSseEvent) => void;
const operationalListeners = new Set<OperationalListener>();

export function emitOperationalEvent(event: OperationalSseEvent) {
  for (const listener of operationalListeners) listener(event);
}

export function observeOperationalEvents(listener: OperationalListener) {
  operationalListeners.add(listener);
  return () => {
    operationalListeners.delete(listener);
  };
}
