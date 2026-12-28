import {
  adminMutationHeaders,
  adminWriteSignal,
  privateOptions,
  requestStatus,
} from './adminWeb';
import { client } from './generated/client.gen';

export type Day = { day: string; percent: string | null; pnl: string | null };
export type GuestCard = {
  currency: string;
  equity: string;
  valued_at: string;
  days: Day[];
};
export type Exit = { opened: string; closed: string; percent: string };
export type Board = {
  accounts: GuestCard[];
  strategies: Exit[][];
  kol: string[];
  events: [string, string][];
};
export type Publication = { accounts: Record<string, string[]>; kol: string[] };
export type Choices = {
  etag?: string;
  current: Publication;
  choices: Record<string, string[]>;
};

export function guestBoardEnabled() {
  return Boolean(
    document.querySelector('meta[name="fertile-guest-board"][content="v1"]'),
  );
}

export const publicationChannel = 'fertile.publication';
export async function readBoard(signal: AbortSignal) {
  const { data } = await client.get({
    url: '/public/board',
    credentials: 'omit',
    cache: 'no-store',
    redirect: 'error',
    throwOnError: true,
    signal: AbortSignal.any([signal, AbortSignal.timeout(15_000)]),
  });
  return data as Board;
}
export async function readChoices(signal: AbortSignal) {
  const { data, response } = await client.get({
    ...privateOptions,
    redirect: 'error',
    url: '/manage/publication',
    signal: AbortSignal.any([signal, AbortSignal.timeout(15_000)]),
  });
  return {
    ...(data as Choices),
    etag: response.headers.get('etag') ?? undefined,
  };
}
export async function publish(body: Publication, etag?: string) {
  let next: string | undefined;
  const owner = adminWriteSignal();
  const signal = AbortSignal.any([owner, AbortSignal.timeout(15000)]);
  const headers = await adminMutationHeaders('portfolio', signal);
  try {
    const { response } = await client.put({
      ...privateOptions,
      url: '/manage/publication',
      signal,
      redirect: 'error',
      body,
      headers: {
        ...headers,
        'Content-Type': 'application/json',
        ...(etag ? { 'If-Match': etag } : {}),
      },
    });
    next = response.headers.get('etag') ?? undefined;
    if (response.status !== 204 || (etag && !next))
      throw new Error('Publication not confirmed');
  } catch (error) {
    owner.throwIfAborted();
    const status = requestStatus(error);
    if (status !== undefined && status < 500) throw error;
    // An interrupted save can still have taken effect. Never resend the PUT.
    const { current, etag: savedVersion } = await readChoices(owner);
    const same =
      Object.keys(body.accounts).length ===
        Object.keys(current.accounts).length &&
      Object.entries(body.accounts).every(
        ([key, values]) =>
          Object.hasOwn(current.accounts, key) &&
          current.accounts[key].length === values.length &&
          values.every((v) => current.accounts[key].includes(v)),
      ) &&
      JSON.stringify(current.kol) === JSON.stringify(body.kol);
    if (!same || (etag && !savedVersion)) throw error;
    next = savedVersion;
  }
  if (window.BroadcastChannel) {
    const notice = new BroadcastChannel(publicationChannel);
    notice.postMessage('changed');
    notice.close();
  }
  return next;
}
