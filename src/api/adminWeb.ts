import { bearerAuth, WebRequestError } from './index';
import { capabilities, createSession } from './generated/sdk.gen';
import type { Capabilities, Product } from './generated/types.gen';
import { OperationError } from '../domain/operations';

const sameOrigin = {
  throwOnError: true,
  cache: 'no-store',
  credentials: 'same-origin',
} as const;

type SessionChange = { kind: 'login' } | { kind: 'recheck' };
export type SessionEvent =
  | { kind: 'check'; products?: Product[]; product?: Product }
  | SessionChange;
type AccessEvent =
  | { kind: 'check'; data?: Capabilities; product?: Product }
  | SessionChange;
type Observer = (order: number, event: AccessEvent) => void;
const observers = new Set<Observer>();
let sequence = 0;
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
    if (event.kind === 'login') {
      cancelPendingWrites();
      token = undefined;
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
    token = data?.csrf_token;
    grants = next;
    receive({ kind: 'check', products, product });
  };
  observers.add(observer);
  return () => {
    if (observers.delete(observer)) cancelPendingWrites();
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

async function readCapabilities(signal?: AbortSignal, product?: Product) {
  const order = ++sequence;
  try {
    const { data } = await capabilities({
      ...sameOrigin,
      signal: signal
        ? AbortSignal.any([signal, AbortSignal.timeout(10_000)])
        : AbortSignal.timeout(10_000),
    });
    signal?.throwIfAborted();
    if (!Array.isArray(data.products)) throw new OperationError('unavailable');
    announce(order, { kind: 'check', data, product });
    return data;
  } catch (error) {
    if (!signal?.aborted) announce(order, { kind: 'check', product });
    throw error;
  }
}

export async function hasAdminProduct(product: Product, signal?: AbortSignal) {
  return privateRequest(async () => {
    const data = await readCapabilities(signal, product);
    return data.subject === 'admin' && data.products.includes(product);
  });
}

export async function openAdminSession(token: string) {
  const order = ++sequence;
  try {
    await privateRequest(() =>
      createSession({
        ...sameOrigin,
        auth: bearerAuth(token),
        headers: { Origin: window.location.origin },
        signal: AbortSignal.timeout(10_000),
      }),
    );
  } finally {
    // A lost response may still have replaced the browser's cookie.
    announce(order, { kind: 'login' });
  }
}

export async function adminMutationHeaders(
  product: Product,
  signal?: AbortSignal,
) {
  // A delayed capability response may belong to a view that has already
  // been revoked, even if the replacement session grants the same product.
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
