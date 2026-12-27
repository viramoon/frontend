import { adminMutationHeaders, privateOptions } from './adminWeb';
import { client } from './generated/client.gen';
import { capabilities } from './generated/sdk.gen';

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
  current: Publication;
  choices: Record<string, string[]>;
};

export function guestBoardEnabled() {
  return Boolean(
    document.querySelector('meta[name="fertile-guest-board"][content="v1"]'),
  );
}

export async function readAudience(signal: AbortSignal) {
  const { data } = await capabilities({ ...privateOptions, signal });
  if (data.subject === 'admin' && data.csrf_token) return 'holder';
  return 'guest';
}
export async function readBoard(signal: AbortSignal) {
  const { data } = await client.get({
    url: '/public/board',
    credentials: 'omit',
    cache: 'no-store',
    redirect: 'error',
    throwOnError: true,
    signal,
  });
  return data as Board;
}
export async function readChoices(signal: AbortSignal) {
  const { data } = await client.get({
    ...privateOptions,
    url: '/manage/publication',
    signal,
  });
  return data as Choices;
}
export async function publish(body: Publication) {
  const signal = AbortSignal.timeout(15000);
  const headers = await adminMutationHeaders('portfolio', signal);
  await client.put({
    ...privateOptions,
    url: '/manage/publication',
    signal,
    body,
    headers: { ...headers, 'Content-Type': 'application/json' },
  });
}
