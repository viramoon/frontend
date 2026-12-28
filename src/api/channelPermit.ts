import { adminMutationHeaders, privateOptions } from './adminWeb';
import { client } from './generated/client.gen';

type Slot = {
  configured: boolean;
  armed: boolean;
  simulated: boolean;
  targetAccountId: string | null;
  liveGrant?: {
    accountId: string;
    reference: string;
    issuedNs: string;
    expiresNs: string;
  };
};

export function currentPermit(
  slot: Slot | undefined,
  environment: string,
  accountId: string,
  nowMs = Date.now(),
) {
  if (
    slot?.configured !== true ||
    slot.armed !== true ||
    slot.simulated !== false ||
    slot.targetAccountId !== accountId ||
    !accountId
  )
    return null;
  if (environment === 'paper') return { reference: null, expiry: null };
  const grant = slot.liveGrant;
  if (
    environment !== 'live' ||
    !grant ||
    grant.accountId !== accountId ||
    !/^grant-live-[a-f0-9]{32}$/.test(grant.reference) ||
    !/^[0-9]{19}$/.test(grant.issuedNs) ||
    !/^[0-9]{19}$/.test(grant.expiresNs)
  )
    return null;
  const now = BigInt(nowMs) * 1000000n,
    issued = BigInt(grant.issuedNs),
    end = BigInt(grant.expiresNs);
  if (issued > now || end <= now || end - issued > 28800000000000n) return null;
  return {
    reference: grant.reference,
    expiry: new Date(Number(end / 1000000n)).toISOString(),
  };
}

export async function readChannelPermit(
  environment: string,
  accountId: string,
  signal: AbortSignal,
) {
  signal = AbortSignal.any([signal, AbortSignal.timeout(10_000)]);
  const headers = await adminMutationHeaders('portfolio', signal);
  const response = await client.post({
    ...privateOptions,
    url: '/manage/production/action',
    credentials: 'same-origin',
    redirect: 'error',
    signal,
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: { action: 'status', args: {}, revision: '' },
  });
  const data = response.data as {
    status?: { channels?: Record<string, Slot> };
  };
  return currentPermit(
    data?.status?.channels?.[environment],
    environment,
    accountId,
  );
}
