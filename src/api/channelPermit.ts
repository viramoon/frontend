import {
  adminMutationHeaders,
  backgroundPollHeaders,
  privateOptions,
} from './adminWeb';
import { WebRequestError } from './index';
import { client } from './generated/client.gen';

import type { ChildConfirmation } from '../domain/accountStrategies';

type HostTarget = {
  id: string;
  children?: {
    id: string;
    plan: string;
    version: string;
    digest: string;
    bindingRevision: number;
    switch: string;
  }[];
};
type Slot = {
  entities?: HostTarget[];
  configured: boolean;
  armed: boolean;
  simulated: boolean;
  targetAccountId: string | null;
  liveGrant?: {
    accountId: string;
    reference: string;
    issuedNs: string;
    expiresNs?: string | null;
    persistent?: boolean;
    mode?: 'none' | 'temporary' | 'persistent';
  };
};

export type ChannelPermit = {
  reference: string | null;
  issuedNs: string | null;
  expiresNs: string | null;
  expiry: string | null;
  persistent: boolean;
  mode: 'temporary' | 'persistent';
};

export function currentPermit(
  slot: Slot | undefined,
  environment: string,
  accountId: string,
  nowMs = Date.now(),
): ChannelPermit | null {
  if (
    slot?.configured !== true ||
    slot.armed !== true ||
    slot.simulated !== false ||
    slot.targetAccountId !== accountId ||
    !accountId
  )
    return null;
  if (environment === 'paper')
    return {
      reference: null,
      expiry: null,
      issuedNs: null,
      expiresNs: null,
      persistent: true,
      mode: 'persistent',
    };
  const grant = slot.liveGrant;
  if (
    environment !== 'live' ||
    !grant ||
    grant.accountId !== accountId ||
    typeof grant.reference !== 'string' ||
    typeof grant.issuedNs !== 'string' ||
    !/^grant-live-[a-f0-9]{32}$/.test(grant.reference) ||
    !/^[0-9]{19}$/.test(grant.issuedNs)
  )
    return null;
  if (grant.mode === 'none') return null;
  const isPersistent = grant.persistent === true || grant.mode === 'persistent';
  // Reject contradictory metadata and never silently upgrade temporary grants.
  if (
    (grant.mode === 'persistent' && grant.persistent === false) ||
    (grant.mode === 'temporary' && grant.persistent === true) ||
    (isPersistent && grant.expiresNs != null)
  )
    return null;
  const now = BigInt(nowMs) * 1000000n,
    issued = BigInt(grant.issuedNs);
  if (issued > now) return null;
  if (isPersistent) {
    return {
      reference: grant.reference,
      issuedNs: grant.issuedNs,
      expiresNs: null,
      expiry: null,
      persistent: true,
      mode: 'persistent',
    };
  }
  if (
    typeof grant.expiresNs !== 'string' ||
    !/^[0-9]{19}$/.test(grant.expiresNs)
  )
    return null;
  const end = BigInt(grant.expiresNs);
  if (end <= now || end - issued > 28800000000000n) return null;
  return {
    reference: grant.reference,
    issuedNs: grant.issuedNs,
    expiresNs: grant.expiresNs,
    expiry: new Date(Number(end / 1000000n)).toISOString(),
    persistent: false,
    mode: 'temporary',
  };
}

export function targetPermit(
  slot: Slot | undefined,
  environment: string,
  accountId: string,
  child: (ChildConfirmation & { sub_account_id: string }) | null,
  nowMs = Date.now(),
) {
  const permit = currentPermit(slot, environment, accountId, nowMs);
  if (!permit || !Array.isArray(slot?.entities)) return null;
  const entities = slot.entities.filter((e) => e?.id === accountId);
  if (entities.length !== 1) return null;
  if (!child) return permit;
  const rows = entities[0].children;
  if (!Array.isArray(rows)) return null;
  const matches = rows.filter((c) => c?.id === child.sub_account_id);
  const [record] = matches;
  if (
    matches.length !== 1 ||
    record.switch !== 'steady' ||
    typeof record.plan !== 'string' ||
    typeof record.version !== 'string' ||
    record.plan + '@v' + record.version !== child.strategy_version_ref ||
    record.digest !== child.strategy_digest ||
    record.bindingRevision !== child.binding_revision
  )
    return null;
  return permit;
}

export async function readChannelPermit(
  environment: string,
  accountId: string,
  signal: AbortSignal,
  child: (ChildConfirmation & { sub_account_id: string }) | null,
) {
  signal = AbortSignal.any([signal, AbortSignal.timeout(10_000)]);
  const headers = await adminMutationHeaders('portfolio', signal, {
    background: true,
  });
  const response = await client.post({
    ...privateOptions,
    url: '/manage/production/action',
    credentials: 'same-origin',
    redirect: 'error',
    signal,
    headers: {
      ...headers,
      ...backgroundPollHeaders,
      'Content-Type': 'application/json',
    },
    body: { action: 'status', args: {}, revision: '' },
  });
  const data = response.data as {
    status?: { channels?: Record<string, Slot> };
  };
  return targetPermit(
    data?.status?.channels?.[environment],
    environment,
    accountId,
    child,
  );
}

// A host retiring a worker can return busy or changed while holding its
// control lock. Only repeat the read-only status query, never the mutation
// that started the handoff or a grant/enable request.
export async function observeChannelAfterPause(
  environment: string,
  accountId: string,
  signal: AbortSignal,
) {
  for (let attempt = 0; attempt < 3; attempt++) {
    signal.throwIfAborted();
    try {
      await readChannelPermit(environment, accountId, signal, null);
      return true;
    } catch (error) {
      signal.throwIfAborted();
      if (!(error instanceof WebRequestError && error.status === 409)) break;
    }
  }
  return false;
}
