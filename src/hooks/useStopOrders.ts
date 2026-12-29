import { useState, useSyncExternalStore } from 'react';
import type {
  EntityAccountView,
  GatewayStopNewOrdersRequest,
  StopNewOrdersResponse,
} from '../api/generated/types.gen';
import {
  createSubaccountIdempotencyKey,
  normalizeSubaccountError,
  readSubaccountOverview,
  submitStopNewOrders,
} from '../api/subaccountsWeb';
import { useAdminSession } from './useAdminProduct';

type Target = { entity: string; sub: string };

// Undefined means a manual input. A loaded, empty directory must never
// turn a previously selected ID into an unverified manual target.
export function useStopTarget(
  entities: readonly EntityAccountView[] | undefined,
  initial?: string,
  initialSub?: string,
) {
  const [target, setTarget] = useState<Target | null>(null);
  const entity = target?.entity ?? initial ?? entities?.[0]?.account_id ?? '';
  const selected = entities?.find((entry) => entry.account_id === entity);
  const sub =
    target?.sub ??
    initialSub ??
    selected?.sub_accounts[0]?.sub_account_id ??
    '';
  const validEntity = entities && !selected ? '' : entity;
  const validSub =
    entities && !selected?.sub_accounts.some((s) => s.sub_account_id === sub)
      ? ''
      : sub;
  // Pin the initial IDs before any directory refresh. After removal they
  // stay cleared even if a later response happens to contain the same IDs.
  if (
    (!target && (!entities || entities.length > 0)) ||
    (target && (validEntity !== entity || validSub !== sub))
  ) {
    setTarget({ entity: validEntity, sub: validSub });
  }
  return {
    entity: validEntity,
    sub: validSub,
    selected,
    setEntity: (value: string) =>
      setTarget({
        entity: value,
        sub:
          entities?.find((e) => e.account_id === value)?.sub_accounts[0]
            ?.sub_account_id ?? '',
      }),
    setSub: (value: string) => setTarget({ entity: validEntity, sub: value }),
  };
}

type Scope = 'sub_account' | 'entity' | 'global';
type Action = 'trigger' | 'clear';
type Pending = {
  key: string;
  body: GatewayStopNewOrdersRequest;
  state: 'sending' | 'unknown' | 'checking' | 'verified';
  message: string;
};

function sameOperation(
  a: GatewayStopNewOrdersRequest,
  b: GatewayStopNewOrdersRequest,
) {
  return (
    a.scope === b.scope &&
    a.action === b.action &&
    a.account_id === b.account_id &&
    a.sub_account_id === b.sub_account_id
  );
}

// Keep uncertain writes across route changes for this login only. Reserve
// synchronously so rapid clicks cannot produce two keys before React commits.
function createPendingStore() {
  let entries: Pending[] = [];
  const listeners = new Set<() => void>();
  return {
    snapshot: () => entries,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    replace(current: Pending | undefined, next?: Pending) {
      if (current && !entries.includes(current)) return false;
      entries = entries.filter((entry) => entry !== current);
      if (next) entries.push(next);
      for (const listener of listeners) listener();
      return true;
    },
  };
}
const pendingByLogin = new WeakMap<
  object,
  ReturnType<typeof createPendingStore>
>();
function pendingStore(login: object) {
  const store = pendingByLogin.get(login) ?? createPendingStore();
  pendingByLogin.set(login, store);
  return store;
}

export function useStopOrders({
  entity,
  sub,
  reason,
  allowCloseOnly = true,
  replay = false,
  onSettled,
}: Target & {
  reason: string;
  allowCloseOnly?: boolean;
  replay?: boolean;
  onSettled?: () => void;
}) {
  const login = useAdminSession()?.loginScope;
  const [local] = useState(createPendingStore);
  const store = login && !replay ? pendingStore(login) : local;
  const entries = useSyncExternalStore(store.subscribe, store.snapshot);
  const [receipt, setReceipt] = useState<StopNewOrdersResponse | null>(null);
  const [error, setError] = useState('');

  function request(scope: Scope, action: Action): GatewayStopNewOrdersRequest {
    return {
      scope,
      action,
      reason,
      operator: 'web_admin',
      allow_close_only: allowCloseOnly,
      account_id: scope === 'global' ? null : entity,
      sub_account_id: scope === 'sub_account' ? sub : null,
    };
  }
  function blocked(scope: Scope, action: Action = 'trigger') {
    return (
      (scope !== 'global' && !entity.trim()) ||
      (scope === 'sub_account' && !sub.trim()) ||
      store
        .snapshot()
        .some((p) => sameOperation(p.body, request(scope, action)))
    );
  }
  async function send(entry: Pending, previous?: Pending) {
    if (!store.replace(previous, entry)) return;
    const { body, key } = entry;
    setError('');
    setReceipt(null);
    try {
      const result = await submitStopNewOrders(body, key);
      store.replace(entry);
      setReceipt(result);
      onSettled?.();
    } catch (err) {
      const failure = normalizeSubaccountError(err);
      if (
        failure.isTimeoutReadBeforeRetry ||
        failure.status == null ||
        failure.status >= 500 ||
        failure.code === 'write_in_progress_read_first'
      ) {
        store.replace(entry, {
          ...entry,
          state: 'unknown',
          message: failure.message,
        });
      } else {
        store.replace(entry);
        setError(
          [body.account_id ?? '全局', body.sub_account_id, failure.message]
            .filter(Boolean)
            .join(' · '),
        );
        if (failure.code === 'fence_state_observed_read_first') onSettled?.();
      }
    }
  }
  function fire(scope: Scope, action: Action = 'trigger') {
    if (blocked(scope, action)) return;
    const body = request(scope, action);
    if (replay) {
      setReceipt({
        fence: {
          scope,
          account_id: body.account_id ?? '*',
          sub_account_id: body.sub_account_id ?? '*',
          active: action === 'trigger',
          allow_close_only: allowCloseOnly,
          operator: body.operator,
          reason,
          triggered_at_ns: 1_798_286_400_000_000_000,
        },
        in_flight_open_orders: [],
        remaining_positions: {},
      });
      return;
    }
    void send({
      body,
      key: createSubaccountIdempotencyKey('stop-' + scope),
      state: 'sending',
      message: '',
    });
  }
  async function verify(entry: Pending) {
    if (entry.state !== 'unknown' && entry.state !== 'verified') return;
    const reading: Pending = { ...entry, state: 'checking' };
    if (!store.replace(entry, reading)) return;
    try {
      const result = await readSubaccountOverview();
      const { account_id, sub_account_id, scope } = entry.body;
      const account = result.entities.find((e) => e.account_id === account_id);
      if (
        !['available', 'ready'].includes(result.state) ||
        (account_id && !account) ||
        (sub_account_id &&
          !account?.sub_accounts.some(
            (s) => s.sub_account_id === sub_account_id,
          ))
      ) {
        store.replace(reading, {
          ...entry,
          state: 'unknown',
          message: '未读到原停单目标，请重新核对。',
        });
        return;
      }
      const active =
        scope === 'global'
          ? result.global_fence?.active
          : account?.active_fences.some(
              (f) =>
                f.active &&
                f.scope === scope &&
                (scope !== 'sub_account' ||
                  f.sub_account_id === sub_account_id),
            );
      store.replace(reading, {
        ...entry,
        state: 'verified',
        message: active
          ? '已回读，原目标围栏已触发。请核对在途委托。'
          : '已回读，原目标围栏未触发。',
      });
    } catch (err) {
      store.replace(reading, {
        ...entry,
        state: 'unknown',
        message:
          '回读失败，请重新核对。' + normalizeSubaccountError(err).message,
      });
    }
  }
  function retry(entry: Pending) {
    if (entry.state === 'verified')
      void send({ ...entry, state: 'sending', message: '' }, entry);
  }
  return { entries, receipt, error, blocked, fire, verify, retry };
}
