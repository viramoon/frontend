import { bearerAuth, WebRequestError } from './index';
import {
  capabilities,
  createSession,
  deleteSession,
  renewSession,
} from './generated/sdk.gen';
import type {
  Capabilities,
  Product,
  SessionCreated,
} from './generated/types.gen';
import { OperationError } from '../domain/operations';

export const DEFAULT_ADMIN_SESSION_TTL_SECONDS = 3600;
export const ADMIN_SESSION_RENEWAL_THROTTLE_MS = 60_000;
const SESSION_EXPIRES_IN_HEADER = 'x-admin-session-expires-in';
export const BACKGROUND_POLL_HEADER = 'X-Fertile-Background-Poll';
export const USER_ACTION_HEADER = 'X-Fertile-User-Action';
export const backgroundPollHeaders = {
  [BACKGROUND_POLL_HEADER]: '1',
} as const;
export const userActionHeaders = {
  [USER_ACTION_HEADER]: '1',
} as const;

export type CapabilitiesWithExpiry = Capabilities;

export type RenewAdminSessionResult =
  | { status: 'renewed'; expiresIn: number; expiresAt: number }
  | { status: 'throttled' }
  | { status: 'inactive' }
  | { status: 'unsupported' }
  | { status: 'expired' }
  | { status: 'unavailable' };

const sameOrigin = {
  throwOnError: true,
  cache: 'no-store',
  credentials: 'same-origin',
} as const;

export type SignOut = 'pending' | 'failed' | 'closed';
type SessionChange =
  | { kind: 'login'; confirming: boolean }
  | { kind: 'recheck' }
  | { kind: 'expiry'; expiresAt: number }
  | { kind: 'expired' }
  | { kind: 'logout'; status: SignOut };
export type SessionEvent =
  | {
      kind: 'check';
      products?: Product[];
      product?: Product;
      loginScope: object;
      holder: boolean;
      expiresAt?: number;
    }
  | SessionChange;
type AccessEvent =
  | {
      kind: 'check';
      data?: CapabilitiesWithExpiry;
      product?: Product;
      expiresAt?: number;
    }
  | { kind: 'renewed'; csrfToken: string; expiresAt: number }
  | SessionChange;
type Observer = (order: number, event: AccessEvent) => void;
const observers = new Set<Observer>();
let sequence = 0;
let loginAttempt = 0;
let pendingWrites = new AbortController();

type ActiveSessionState = {
  csrfToken: string;
  expiresAt: number;
  expiryConfirmed: boolean;
  ttlSeconds: number;
  lastRenewedAt: number;
  renewalUnsupported?: boolean;
};
let activeSession: ActiveSessionState | undefined;
let inFlightRenewal: Promise<RenewAdminSessionResult> | undefined;

function clearActiveSession() {
  activeSession = undefined;
  inFlightRenewal = undefined;
}

function parsePositiveSeconds(value: unknown): number | undefined {
  if (typeof value === 'number') {
    return Number.isFinite(value) && value > 0 ? Math.floor(value) : undefined;
  }
  if (typeof value === 'string' && /^\d+$/.test(value.trim())) {
    const parsed = Number(value.trim());
    return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : undefined;
  }
  return undefined;
}

function extractExpiresIn(
  response?: Response,
  body?: { expires_in?: unknown },
): number | undefined {
  return (
    parsePositiveSeconds(body?.expires_in) ??
    parsePositiveSeconds(response?.headers.get(SESSION_EXPIRES_IN_HEADER))
  );
}

function recordCapabilitiesSession(
  data: CapabilitiesWithExpiry,
  response?: Response,
  knownCreated?: { csrfToken: string; ttlSeconds: number; createdAt: number },
): number | undefined {
  if (data.subject !== 'admin' || !data.csrf_token) {
    clearActiveSession();
    return undefined;
  }
  const now = Date.now();
  const explicitSeconds = extractExpiresIn(response, data);
  if (knownCreated && knownCreated.csrfToken === data.csrf_token) {
    const seconds = explicitSeconds ?? knownCreated.ttlSeconds;
    const ttlSeconds = Math.max(seconds, knownCreated.ttlSeconds);
    activeSession = {
      csrfToken: data.csrf_token,
      expiresAt: now + seconds * 1000,
      expiryConfirmed: true,
      ttlSeconds,
      lastRenewedAt: knownCreated.createdAt,
    };
    return activeSession.expiresAt;
  }
  if (activeSession && activeSession.csrfToken === data.csrf_token) {
    if (explicitSeconds !== undefined) {
      activeSession.expiresAt = now + explicitSeconds * 1000;
      activeSession.expiryConfirmed = true;
      if (explicitSeconds > activeSession.ttlSeconds) {
        activeSession.ttlSeconds = explicitSeconds;
      }
    }
    return activeSession.expiresAt;
  }
  const seconds = explicitSeconds ?? DEFAULT_ADMIN_SESSION_TTL_SECONDS;
  const lowRemaining =
    explicitSeconds !== undefined &&
    explicitSeconds <
      DEFAULT_ADMIN_SESSION_TTL_SECONDS -
        ADMIN_SESSION_RENEWAL_THROTTLE_MS / 1000;
  activeSession = {
    csrfToken: data.csrf_token,
    expiresAt: now + seconds * 1000,
    expiryConfirmed: explicitSeconds !== undefined,
    ttlSeconds: Math.max(seconds, DEFAULT_ADMIN_SESSION_TTL_SECONDS),
    lastRenewedAt: lowRemaining ? 0 : now,
  };
  return activeSession.expiresAt;
}

function syncExpiryFromResponse(response: Response, request?: Request) {
  if (!activeSession) return;
  const seconds = parsePositiveSeconds(
    response.headers.get(SESSION_EXPIRES_IN_HEADER),
  );
  if (seconds === undefined) return;
  const now = Date.now();
  const expiresAt = now + seconds * 1000;
  activeSession.expiresAt = expiresAt;
  activeSession.expiryConfirmed = true;
  const isBackground =
    request?.headers.get(BACKGROUND_POLL_HEADER)?.trim() === '1';
  const isMutatingOrExplicit =
    !isBackground &&
    (request?.headers.get(USER_ACTION_HEADER)?.trim() === '1' ||
      (request !== undefined &&
        request.method !== 'GET' &&
        request.method !== 'HEAD'));
  if (isMutatingOrExplicit) {
    activeSession.lastRenewedAt = now;
    if (seconds > activeSession.ttlSeconds) {
      activeSession.ttlSeconds = seconds;
    }
  }
  announce(sequence, { kind: 'expiry', expiresAt });
}

export function adminSessionExpiresAt(): number | undefined {
  return activeSession?.expiresAt;
}

export function adminSessionRemainingSeconds(
  now = Date.now(),
): number | undefined {
  if (!activeSession) return undefined;
  return Math.max(0, Math.ceil((activeSession.expiresAt - now) / 1000));
}

export function syncAdminSessionExpiry(seconds: number) {
  if (!activeSession) return;
  const parsed = parsePositiveSeconds(seconds);
  if (parsed === undefined) return;
  const expiresAt = Date.now() + parsed * 1000;
  activeSession.expiresAt = expiresAt;
  if (parsed > activeSession.ttlSeconds) {
    activeSession.ttlSeconds = parsed;
  }
  announce(sequence, { kind: 'expiry', expiresAt });
}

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
    if (event.kind === 'expiry') {
      if (token && order >= last) {
        receive({ kind: 'expiry', expiresAt: event.expiresAt });
      }
      return;
    }
    if (event.kind === 'renewed') {
      if (token && order >= last) {
        last = order;
        token = event.csrfToken;
        receive({ kind: 'expiry', expiresAt: event.expiresAt });
      }
      return;
    }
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
    if (
      event.kind === 'login' ||
      event.kind === 'logout' ||
      event.kind === 'expired'
    ) {
      cancelPendingWrites();
      if (event.kind === 'logout' || event.kind === 'expired') {
        token = undefined;
        loginScope = {};
      }
      grants = undefined;
      receive(event);
      return;
    }
    const { data, product, expiresAt } = event;
    const products = data
      ? data.subject === 'admin'
        ? [...data.products].sort()
        : []
      : undefined;
    const next = products?.join(',');
    if (data && next === grants && token === data.csrf_token) {
      if (expiresAt !== undefined) receive({ kind: 'expiry', expiresAt });
      return;
    }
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
      expiresAt,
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
      if (observers.delete(observer)) {
        cancelPendingWrites();
        if (observers.size === 0) clearActiveSession();
      }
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
  const request = input instanceof Request ? input : undefined;
  if (
    request &&
    request.credentials === 'same-origin' &&
    !request.headers.has('Authorization') &&
    !request.signal.aborted
  ) {
    if (response.status === 401) {
      clearActiveSession();
      announce(order, { kind: 'recheck' });
    } else if (response.ok) {
      syncExpiryFromResponse(response, request);
    }
  }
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

async function fetchCapabilities(
  signal?: AbortSignal,
  options?: { background?: boolean },
): Promise<{ data: CapabilitiesWithExpiry; response: Response }> {
  const { data, response } = await capabilities({
    ...sameOrigin,
    headers: options?.background ? backgroundPollHeaders : undefined,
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
  return { data: data as CapabilitiesWithExpiry, response };
}

async function readCapabilities(
  signal?: AbortSignal,
  product?: Product,
  options?: { background?: boolean },
) {
  const order = ++sequence;
  try {
    const { data, response } = await fetchCapabilities(signal, options);
    const expiresAt = recordCapabilitiesSession(data, response);
    announce(order, { kind: 'check', data, product, expiresAt });
    return data;
  } catch (error) {
    if (!signal?.aborted) {
      clearActiveSession();
      announce(order, { kind: 'check', product });
    }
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
async function readGrants(
  signal?: AbortSignal,
  product?: Product,
  options?: { background?: boolean },
) {
  const pending = login;
  if (pending) {
    const result = await pending.result;
    signal?.throwIfAborted();
    if (pending.attempt !== loginAttempt || !('products' in result))
      throw new OperationError('unavailable');
    return [...result.products];
  }
  const data = await readCapabilities(signal, product, options);
  return data.subject === 'admin' ? [...data.products].sort() : [];
}

export async function hasAdminProduct(
  product: Product,
  signal?: AbortSignal,
  options?: { background?: boolean },
) {
  return privateRequest(async () =>
    (await readGrants(signal, product, options)).includes(product),
  );
}

export async function checkAdminSession(
  signal?: AbortSignal,
  options?: { background?: boolean },
) {
  return privateRequest(() => readGrants(signal, undefined, options));
}

export async function renewAdminSession(
  options: { force?: boolean; signal?: AbortSignal } = {},
): Promise<RenewAdminSessionResult> {
  if (!activeSession || activeLogout || login) {
    return { status: 'inactive' };
  }
  if (activeSession.renewalUnsupported) {
    return { status: 'unsupported' };
  }
  if (inFlightRenewal) {
    return inFlightRenewal;
  }
  const now = Date.now();
  if (
    !options.force &&
    now - activeSession.lastRenewedAt < ADMIN_SESSION_RENEWAL_THROTTLE_MS
  ) {
    return { status: 'throttled' };
  }
  const sessionAtStart = activeSession;
  const order = ++sequence;
  const signal = options.signal
    ? AbortSignal.any([options.signal, AbortSignal.timeout(10_000)])
    : AbortSignal.timeout(10_000);
  const run = (async (): Promise<RenewAdminSessionResult> => {
    try {
      const result = await renewSession({
        ...sameOrigin,
        throwOnError: false,
        headers: {
          Origin: window.location.origin,
          'X-CSRF-Token': sessionAtStart.csrfToken,
        },
        signal,
      });
      const response = result.response;
      if (activeSession !== sessionAtStart || activeLogout) {
        return { status: 'inactive' };
      }
      if (!response) {
        sessionAtStart.lastRenewedAt = Date.now();
        return { status: 'unavailable' };
      }
      if (response.status === 404 || response.status === 405) {
        sessionAtStart.renewalUnsupported = true;
        return { status: 'unsupported' };
      }
      if (response.status === 401 || response.status === 403) {
        clearActiveSession();
        cancelPendingWrites();
        announce(order, { kind: 'expired' });
        return { status: 'expired' };
      }
      if (!response.ok) {
        sessionAtStart.lastRenewedAt = Date.now();
        return { status: 'unavailable' };
      }
      const body =
        typeof result.data === 'object' && result.data !== null
          ? (result.data as Partial<SessionCreated>)
          : undefined;
      const nextCsrf =
        typeof body?.csrf_token === 'string' && body.csrf_token.trim()
          ? body.csrf_token
          : sessionAtStart.csrfToken;
      const expiresIn =
        extractExpiresIn(response, body) ??
        sessionAtStart.ttlSeconds ??
        DEFAULT_ADMIN_SESSION_TTL_SECONDS;
      const refreshedAt = Date.now();
      const expiresAt = refreshedAt + expiresIn * 1000;
      activeSession = {
        csrfToken: nextCsrf,
        expiresAt,
        expiryConfirmed: true,
        ttlSeconds: Math.max(expiresIn, sessionAtStart.ttlSeconds),
        lastRenewedAt: refreshedAt,
      };
      announce(order, { kind: 'renewed', csrfToken: nextCsrf, expiresAt });
      return { status: 'renewed', expiresIn, expiresAt };
    } catch {
      if (activeSession === sessionAtStart) {
        sessionAtStart.lastRenewedAt = Date.now();
      }
      return { status: 'unavailable' };
    }
  })();
  inFlightRenewal = run;
  try {
    return await run;
  } finally {
    if (inFlightRenewal === run) inFlightRenewal = undefined;
  }
}

export function notifyAdminSessionActivity() {
  // A restored cookie on a legacy read-only server has only an estimated
  // deadline. Wait for a confirmed session before sending automatic writes.
  if (!activeSession?.expiryConfirmed) return;
  void renewAdminSession();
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
  let createdTtlSeconds = DEFAULT_ADMIN_SESSION_TTL_SECONDS;
  let createdAt = Date.now();
  try {
    const { data, response } = await privateRequest(() =>
      createSession({
        ...sameOrigin,
        auth: bearerAuth(token),
        headers: { Origin: window.location.origin },
        signal: AbortSignal.timeout(10_000),
      }),
    );
    created = data;
    createdTtlSeconds =
      extractExpiresIn(response, data) ?? DEFAULT_ADMIN_SESSION_TTL_SECONDS;
    createdAt = Date.now();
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
    clearActiveSession();
    announce(order, { kind: 'login', confirming });
  }
  if (stale()) return { status: 'cancelled' };
  const check = ++sequence;
  let verified: CapabilitiesWithExpiry | undefined;
  let expiresAt: number | undefined;
  try {
    const { data: current, response: capResponse } =
      await fetchCapabilities(signal);
    if (stale()) return { status: 'cancelled' };
    if (current.subject === 'anonymous') {
      verified = current;
      clearActiveSession();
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
    expiresAt = recordCapabilitiesSession(current, capResponse, {
      csrfToken: created.csrf_token,
      ttlSeconds: createdTtlSeconds,
      createdAt,
    });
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
      } else announce(check, { kind: 'check', data: verified, expiresAt });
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
  clearActiveSession();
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
      headers: backgroundPollHeaders,
      signal: AbortSignal.timeout(logoutTimeout),
    };
    const { data } = await capabilities(options);
    if (activeLogout !== attempt) return;
    if (data.subject === 'admin' && data.csrf_token) {
      const { response } = await deleteSession({
        ...sameOrigin,
        signal: AbortSignal.timeout(logoutTimeout),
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
  options?: { background?: boolean },
) {
  // A delayed capability response may belong to a view that has already
  // been revoked, even if the replacement session grants the same product.
  if (login) throw new OperationError('forbidden');
  const owner = adminWriteSignal();
  const lifetime = signal ? AbortSignal.any([signal, owner]) : owner;
  const data = await readCapabilities(lifetime, undefined, options);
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
