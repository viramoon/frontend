import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { parseAccountStrategies } from '../api/accountStrategies';
import { targetPermit } from '../api/channelPermit';
import type { DomainVirtualSubAccount } from '../domain/subaccountAttribution';
import type {
  GatewayBindingRequest,
  GatewaySetExecutionModeRequest,
  GatewayStrategySwitchRequest,
} from '../api/generated/types.gen';
import { WebRequestError } from '../api';
import {
  createSubaccountIdempotencyKey,
  normalizeSubaccountError,
} from '../api/subaccountsWeb';
import {
  childConfirmation,
  currentReceipt,
  selectedStrategy,
  strategyIdentity,
  strategyKey,
  versionRef,
  type AccountStrategies,
  type AccountStrategy,
  type AccountStrategyReceipt,
} from '../domain/accountStrategies';
import { AccountStrategyReceipts } from '../features/portfolio/AccountStrategyReceipts';
import { localGrant } from '../api/localGrant';
import { BindingActions } from '../features/portfolio/BindingActions';
import { StrategyHandoff } from '../features/portfolio/StrategyHandoff';
import { ExecutionModeControl } from '../features/portfolio/ExecutionModeControl';
import {
  confirmationFor,
  modeApplied,
  type AccountControlProps,
  type GuardedWrite,
} from '../features/portfolio/accountControl';
import { syntheticSubaccountDetails } from '../features/portfolio/subaccountSyntheticData';

// Synthetic data only. The two runs differ in the very last digest character.
const first: AccountStrategy = {
  strategy_id: 'trend',
  strategy_version: 'v3',
  strategy_digest: 'a'.repeat(64),
  title: '合成趋势',
  kind: 'lab',
  instrument: 'ALPHA.XNYS',
  frequency: '1d',
  holding_bars: 7,
  inputs: ['ALPHA.XNYS', 'BETA.XNAS'],
};
const second: AccountStrategy = {
  ...first,
  strategy_digest: 'a'.repeat(63) + 'b',
  holding_bars: null,
};
const now = 1798594700000;
const receipt: AccountStrategyReceipt = {
  ...strategyIdentity(first),
  channel: 'paper',
  account_id: 'paper-core',
  sub_account_id: 'alpha-intraday',
  binding_revision: 3,
  instrument: first.instrument,
  inputs: [...first.inputs],
  status: 'submitted',
  reason: 'ioc_remainder_cancelled',
  at_ns: '1798594699999999999',
  signal_ns: '1798594699123456789',
  held: 0,
  target: Number.MAX_SAFE_INTEGER,
  stop_price: '9'.repeat(64) + '.' + '0'.repeat(127) + '1',
};
function catalog(): AccountStrategies {
  return structuredClone({
    schema: 'account-strategies.v1',
    strategies: [first, second],
    receipts: [receipt],
  });
}

function account(channel: 'paper' | 'live' = 'paper') {
  const detail = structuredClone(syntheticSubaccountDetails['paper-core']);
  const { entity } = detail;
  entity.environment = channel;
  entity.live_authorized = channel === 'live';
  entity.connection.read_only_market_gateway = true;
  entity.reconciliation.external_quarantined = false;
  entity.execution_mode = 'execution_enabled';
  entity.execution_enabled = true;
  const [sub] = entity.sub_accounts;
  sub.strategy_version_ref = versionRef(first);
  sub.strategy_digest = first.strategy_digest;
  sub.execution_mode = 'signal_only';
  sub.execution_enabled = false;
  detail.active_reservations = [];
  return { entity, sub, detail };
}

const clients: QueryClient[] = [];
afterEach(() => {
  cleanup();
  clients.splice(0).forEach((client) => client.clear());
  vi.unstubAllGlobals();
});

describe('validated private account strategy projection', () => {
  it('retains complete keys, decimal text, UTC nanoseconds, nulls and both channels', () => {
    const page = catalog();
    page.receipts.push({
      ...receipt,
      channel: 'live',
      held: null,
      instrument: null,
      inputs: [],
    });
    page.strategies.push({
      ...first,
      kind: 'declaration',
      strategy_id: 'separate',
    });
    page.strategies.push({
      ...first,
      kind: 'minute',
      strategy_id: 'minute',
      frequency: '1m',
    });
    expect(parseAccountStrategies(page)).toEqual(page);
    expect(versionRef(first)).toBe('trend@vv3');
    expect(selectedStrategy(page, second)?.holding_bars).toBeNull();
    expect(
      selectedStrategy(page, { ...second, strategy_digest: 'b'.repeat(64) }),
    ).toBeUndefined();
    expect(strategyIdentity(first)).toEqual({
      strategy_id: 'trend',
      strategy_version: 'v3',
      strategy_digest: first.strategy_digest,
    });
    expect(
      parseAccountStrategies({ ...page, strategies: [], receipts: [] })
        .strategies,
    ).toHaveLength(0);
  });

  it.each([
    { schema: 'account-strategies.v2' },
    { code: 'not part of contract' },
    { strategies: [first, first] },
    { receipts: [receipt, receipt] },
    { strategies: Array(513).fill(first) },
    { receipts: Array(513).fill(receipt) },
    { strategies: null },
    { receipts: [null] },
  ])('rejects a malformed catalog %#', (change) => {
    expect(() => parseAccountStrategies({ ...catalog(), ...change })).toThrow();
  });

  it.each([
    { kind: 'paper' },
    { strategy_id: '9trend' },
    { strategy_version: 'a'.repeat(33) },
    { strategy_digest: 'A'.repeat(64) },
    { holding_bars: 0 },
    { holding_bars: 1.1 },
    { holding_bars: 100001 },
    { frequency: '1h' },
    { inputs: ['REF.XNAS'] },
    { inputs: [] },
    { inputs: [first.instrument, first.instrument] },
    { title: '\n' },
    { title: 'U12345678' },
    { title: 'x'.repeat(193) },
    { instrument: null, inputs: [] },
    { channel: 'live' },
    { inputs: [first.instrument, 'A/B'] },
    {
      inputs: [
        first.instrument,
        ...Array.from({ length: 32 }, (_, i) => 's' + i),
      ],
    },
  ])('rejects an invalid approved option %#', (change) => {
    expect(() =>
      parseAccountStrategies({
        ...catalog(),
        strategies: [{ ...first, ...change }],
      }),
    ).toThrow();
  });

  it.each([
    { channel: 'simulate' },
    { account_id: 'du1234' },
    { sub_account_id: 'child.' },
    { binding_revision: '1' },
    { binding_revision: 'a'.repeat(64) },
    { binding_revision: -1 },
    { strategy_id: 'x@v' },
    { reason: 'internal message' },
    { reason: 'x'.repeat(81) },
    { stop_price: '0.00' },
    { stop_price: '1e-3' },
    { stop_price: 1.5 },
    { stop_price: '9'.repeat(65) },
    { held: -1 },
    { target: 2 ** 53 },
    { at_ns: 1 },
    { signal_ns: '0' },
    { status: 'simulated' },
    { instrument: null },
    { inputs: ['ALPHA.XNYS'] },
    { inputs: [...first.inputs].reverse() },
    { unknown: null },
    { instrument: 'BETA.XNAS' },
  ])('rejects a malformed or mislabeled receipt %#', (change) => {
    expect(() =>
      parseAccountStrategies({
        ...catalog(),
        receipts: [{ ...receipt, ...change }],
      }),
    ).toThrow();
  });

  it('requires every nullable field and accepts empty unresolved dependencies', () => {
    const page = catalog();
    const item = {
      ...receipt,
      instrument: null,
      inputs: [],
      held: null,
      target: null,
      at_ns: '1',
      signal_ns: null,
      stop_price: null,
      reason: null,
    };
    expect(
      parseAccountStrategies({ ...page, receipts: [item] }).receipts[0],
    ).toEqual(item);
    for (const key of Object.keys(item)) {
      const incomplete = Object.fromEntries(
        Object.entries(item).filter(([k]) => k !== key),
      );
      expect(() =>
        parseAccountStrategies({ ...page, receipts: [incomplete] }),
      ).toThrow();
    }
    for (const key of Object.keys(second)) {
      const incomplete = Object.fromEntries(
        Object.entries(second).filter(([k]) => k !== key),
      );
      expect(() =>
        parseAccountStrategies({ ...page, strategies: [incomplete] }),
      ).toThrow();
    }
  });
});

describe('account, parameter and revision scope', () => {
  it.each([
    { channel: 'live' },
    { account_id: 'other' },
    { sub_account_id: 'other' },
    { strategy_id: 'other' },
    { strategy_version: '3' },
    { strategy_digest: second.strategy_digest },
    { binding_revision: 2 },
  ])(
    'does not associate a receipt that differs in one coordinate %#',
    (change) => {
      const { entity, sub } = account();
      const page = parseAccountStrategies({
        ...catalog(),
        receipts: [{ ...receipt, ...change }],
      });
      expect(currentReceipt(page, entity, sub)).toBeUndefined();
    },
  );

  it('keeps historical observations separate from approval, exact position, current grant and full execution', () => {
    const { entity, sub } = account();
    const page = catalog();
    const props = {
      entities: [{ ...entity, sub_accounts: [sub] }],
      asOf: now,
      failed: false,
      refresh: vi.fn(),
    };
    const ui = render(<AccountStrategyReceipts {...props} catalog={page} />);
    expect(screen.getByText('已提交')).toBeVisible();
    expect(screen.getByText(/未成交的剩余数量已取消/)).toBeVisible();
    expect(screen.queryByText(/全部成交/)).toBeNull();
    expect(screen.getByText('0 / 9007199254740991 股')).toBeVisible();
    expect(screen.getByText('止损 ' + receipt.stop_price!)).toBeVisible();
    expect(screen.getByTitle(receipt.at_ns)).toHaveTextContent(
      '2026-12-30 01:38:19.999999999Z',
    );
    expect(screen.getByTitle(receipt.signal_ns!)).toHaveTextContent(
      '2026-12-30 01:38:19.123456789Z',
    );
    fireEvent.click(screen.getByText(/合成趋势 · 1d/));
    expect(screen.getByText('持有期 7 根日线')).toBeVisible();
    fireEvent.click(screen.getByText('刷新回执'));
    expect(props.refresh).toHaveBeenCalledTimes(1);
    ui.rerender(
      <AccountStrategyReceipts
        {...props}
        catalog={{ ...page, strategies: [second] }}
        asOf={now + 301_000}
      />,
    );
    expect(screen.getByText(/当前绑定不在已审核目录/)).toBeVisible();
    expect(screen.getByText(/仅供历史核对/)).toBeVisible();
    expect(screen.queryByText(second.strategy_digest)).toBeNull();
    ui.rerender(<AccountStrategyReceipts {...props} catalog={page} failed />);
    expect(screen.getByRole('status')).toHaveTextContent('无法核验候选');
    expect(screen.queryByText('止损 ' + receipt.stop_price!)).toBeNull();
    ui.rerender(
      <AccountStrategyReceipts
        {...props}
        catalog={page}
        entities={[{ ...entity, sub_accounts: [entity.sub_accounts[1]] }]}
      />,
    );
    expect(screen.queryByText('止损 ' + receipt.stop_price!)).toBeNull();
    expect(screen.getByText(/当前绑定暂无匹配回执/)).toBeVisible();
  });

  it.each([
    ['blocked', 'stale_quote', '下单前报价已过期'],
    ['blocked', 'local_quote_unavailable', '本地报价源没有可用快照'],
    [
      'reconcile_required',
      'commission_over_reserve',
      '实际佣金超过预留，请先核对成交、费用与资金，再重新授权',
    ],
    ['blocked', 'invalid_fee_reserve', '费用预留无效'],
    ['blocked', 'insufficient_cash', '资金不足'],
    ['blocked', 'wrong_quote_source', '行情来源不符'],
    ['blocked', 'quote_changed', '报价已变'],
    ['blocked', 'quote_changed_before_send', '发单前报价已变'],
    ['blocked', 'position_changed', '持仓已变'],
    ['blocked', 'stale_signal_before_send', '发单前信号已过期'],
    ['blocked', 'authorization_required', '缺少当前账户的执行许可'],
    ['blocked', 'future_block', '执行受阻，请刷新核对账户状态'],
    ['signal_only', 'signal_only', '仅观察，不发委托'],
    ['blocked', 'contract_mismatch', '交易合约与核准记录不符'],
    ['reconcile_required', 'reconcile_required', '核对未决委托'],
    ['filled', 'holding_period', '全部成交'],
    ['filled', 'stop_loss', '触发止损'],
  ])(
    'shows %s and %s without substituting another status',
    (status, reason, text) => {
      const { entity, sub } = account();
      const page = parseAccountStrategies({
        ...catalog(),
        receipts: [{ ...receipt, status, reason }],
      });
      render(
        <AccountStrategyReceipts
          asOf={now}
          failed={false}
          refresh={vi.fn()}
          catalog={page}
          entities={[{ ...entity, sub_accounts: [sub] }]}
        />,
      );
      const panel = screen.getByRole('region', { name: '账户策略回执' });
      expect(panel).toHaveTextContent(text);
      expect(panel).not.toHaveTextContent(reason);
      if (status !== 'filled') expect(panel).not.toHaveTextContent('全部成交');
    },
  );
});

function slot(channel: 'paper' | 'live', timestamp = Date.now()) {
  return {
    configured: true,
    armed: true,
    simulated: false,
    targetAccountId: 'paper-core',
    entities: [
      {
        id: 'paper-core',
        children: [
          {
            id: 'alpha-intraday',
            plan: 'trend',
            version: 'v3',
            digest: first.strategy_digest,
            bindingRevision: 3,
            switch: 'steady',
          },
        ],
      },
    ],
    liveGrant:
      channel === 'live'
        ? {
            accountId: 'paper-core',
            reference: 'grant-live-' + 'a'.repeat(32),
            issuedNs: String(BigInt(timestamp - 1_000) * 1_000_000n),
            expiresNs: String(BigInt(timestamp + 120_000) * 1_000_000n),
          }
        : undefined,
  };
}

it.each(['paper', 'live'] as const)(
  'requires exact %s host and ledger approval including an A → B → A revision',
  (channel) => {
    const { sub, entity } = account(channel);
    const grant = slot(channel, now);
    const child = {
      ...childConfirmation(sub)!,
      sub_account_id: sub.sub_account_id,
    };
    const check = () =>
      targetPermit(grant, channel, entity.account_id, child, now);
    expect(check()).toBeTruthy();
    expect(targetPermit(grant, channel, 'other', child, now)).toBeNull();
    expect(
      targetPermit(
        grant,
        channel,
        entity.account_id,
        { ...child, sub_account_id: 'other' },
        now,
      ),
    ).toBeNull();
    expect(
      targetPermit(
        grant,
        channel,
        entity.account_id,
        { ...child, binding_revision: 5 },
        now,
      ),
    ).toBeNull();
    expect(
      targetPermit(
        grant,
        channel,
        entity.account_id,
        { ...child, strategy_digest: second.strategy_digest },
        now,
      ),
    ).toBeNull();
    grant.entities[0].children[0].switch = 'awaiting_handoff';
    expect(check()).toBeNull();
    grant.entities[0].children[0].switch = 'steady';
    grant.entities[0].children.push({ ...grant.entities[0].children[0] });
    expect(check()).toBeNull();
    grant.entities.push({ ...grant.entities[0] });
    expect(
      targetPermit(grant, channel, entity.account_id, null, now),
    ).toBeNull();
    expect(childConfirmation({ ...sub, binding_revision: 0 })).toBeUndefined();
    expect(
      childConfirmation({ ...sub, binding_revision: 2 ** 32 }),
    ).toBeUndefined();
    expect(
      childConfirmation({ ...sub, pending_strategy_ref: versionRef(second) }),
    ).toBeUndefined();
  },
);

function controls(channel: 'paper' | 'live' = 'paper') {
  const original = account(channel);
  const ledger = structuredClone(original.detail);
  const child: DomainVirtualSubAccount = ledger.entity.sub_accounts[0];
  const host = slot(channel);
  const notify = vi.fn();
  const fresh = catalog();
  const readCatalog = vi.fn(async () => parseAccountStrategies(fresh));
  const fail = vi.fn();
  const lifetime = new AbortController();
  const write: GuardedWrite = async (_label, id, prefix, run) => {
    expect(id).toBe(original.entity.account_id);
    try {
      await run(createSubaccountIdempotencyKey(prefix), lifetime.signal);
    } catch (error) {
      fail(error);
    }
  };
  const props = {
    entity: original.entity,
    sub: original.sub,
    catalog: catalog(),
    readCatalog,
    busy: false,
    write,
    notify,
  } satisfies AccountControlProps;
  const calls: { path: string; body: unknown; headers: Headers }[] = [];
  const options = {
    wrongDigest: false,
    changedRisk: false,
    denied: false,
    wrongAccount: false,
    refused: false,
    blocked: false,
    disarmOnSwitch: false,
    statusReads: 0,
    statusFailures: [] as number[],
  };
  vi.stubGlobal(
    'fetch',
    vi.fn(async (req: Request) => {
      const { origin, pathname: path } = new URL(req.url);
      expect(origin).toBe(location.origin);
      expect(req.cache).toBe('no-store');
      expect(req.credentials).toBe('same-origin');
      if (path === '/api/v1/me/capabilities')
        return Response.json(
          options.denied
            ? { subject: 'anonymous', products: [] }
            : {
                subject: 'admin',
                products: ['portfolio'],
                csrf_token: 'synthetic-csrf',
              },
        );
      if (
        path === '/api/v1/accounts/subaccounts/paper-core' &&
        req.method === 'GET'
      )
        return Response.json(ledger);
      const body = await req.clone().json();
      expect(req.method).toBe('POST');
      expect(req.headers.get('Origin')).toBe(origin);
      expect(req.headers.get('X-CSRF-Token')).toBe('synthetic-csrf');
      if (path === '/manage/production/action') {
        expect(body).toEqual({ action: 'status', args: {}, revision: '' });
        options.statusReads++;
        const status = options.statusFailures.shift();
        if (status) return Response.json({}, { status });
        if (options.disarmOnSwitch && child.switch_state !== 'steady') {
          ledger.entity.execution_enabled = false;
          ledger.entity.execution_mode = 'signal_only';
          ledger.entity.live_authorized = false;
          host.armed = false;
        }
        return Response.json({ status: { channels: { [channel]: host } } });
      }
      expect(req.headers.get('Idempotency-Key')).toBeTruthy();
      calls.push({ path, body, headers: req.headers });
      if (options.refused)
        return Response.json(
          {
            error: {
              code: 'confirmation_mismatch',
              message: 'do not display private details',
            },
          },
          { status: 409 },
        );
      if (path === '/api/v1/execution/subaccounts/paper-core/mode') {
        const request = body as GatewaySetExecutionModeRequest;
        const target = request.sub_account_id ? child : ledger.entity;
        target.execution_enabled = request.mode === 'execution_enabled';
        target.execution_mode = request.mode;
        if (options.wrongDigest) child.strategy_digest = second.strategy_digest;
        return Response.json(ledger.entity);
      }
      if (path === '/api/v1/accounts/subaccounts/paper-core/bindings') {
        const request = body as GatewayBindingRequest;
        if (!request.dry_run && request.strategy) {
          child.strategy_version_ref = versionRef(request.strategy);
          child.strategy_digest = options.wrongDigest
            ? first.strategy_digest
            : request.strategy.strategy_digest;
          child.execution_mode = 'signal_only';
          if (options.changedRisk) child.risk_profile!.max_daily_orders = 999;
        }
        return Response.json({
          target: request.target,
          account_id: options.wrongAccount ? 'other' : 'paper-core',
          sub_account_id: request.sub_account_id,
          valid: !options.blocked,
          applied: !request.dry_run,
          strategy_version_ref: request.strategy
            ? versionRef(request.strategy)
            : null,
          risk_profile_digest: request.risk_profile
            ? child.risk_profile?.digest
            : null,
          dominance_violations: options.blocked
            ? ['parent_child_dominance_violation']
            : [],
          state_breaches: [],
        });
      }
      if (path === '/api/v1/execution/subaccounts/paper-core/strategy-switch') {
        const request = body as GatewayStrategySwitchRequest;
        const beginning = request.action === 'begin';
        child.execution_enabled = false;
        child.execution_mode = beginning
          ? 'pausing_old_binding'
          : 'signal_only';
        child.switch_state = beginning ? 'awaiting_handoff' : 'steady';
        child.pending_strategy_ref = beginning ? versionRef(second) : null;
        child.pending_strategy_digest = beginning
          ? second.strategy_digest
          : null;
        if (!beginning) child.binding_revision++;
        if (request.action === 'complete') {
          child.strategy_digest = options.wrongDigest
            ? first.strategy_digest
            : second.strategy_digest;
        }
        return Response.json({
          sub_account_id: child.sub_account_id,
          account_id: 'paper-core',
          binding_revision: child.binding_revision,
          execution_mode: child.execution_mode,
          execution_enabled: false,
          switch_state: child.switch_state,
          active_strategy_ref: child.strategy_version_ref,
          pending_strategy_ref: child.pending_strategy_ref,
          pending_strategy_digest: beginning
            ? options.wrongDigest
              ? first.strategy_digest
              : second.strategy_digest
            : null,
          in_flight_orders: [],
          residual_positions: { 'ALPHA.XNYS': '100.01' },
          daily_orders_used: 3,
          daily_buy_notional_used: '999.0100',
          handoff_options: ['retain_legacy', 'transfer_to_new_binding'],
        });
      }
      throw Error('Unexpected path');
    }),
  );
  return {
    original,
    ledger,
    child,
    host,
    props,
    notify,
    fail,
    calls,
    fresh,
    options,
    lifetime,
  };
}

describe('reviewed strategy and risk binding', () => {
  function binding() {
    const page = controls();
    for (const child of [page.original.sub, page.child]) {
      child.strategy_version_ref = null;
      child.strategy_digest = null;
      child.execution_mode = 'disabled';
      child.binding_revision = 1;
    }
    const props = {
      ...page.props,
      level: 'sub_account' as const,
      profile: page.original.sub.risk_profile!,
      switchInstead: vi.fn(),
    };
    const ui = render(<BindingActions {...props} />);
    const select = screen.getByLabelText('从已登记策略选择');
    const dry = () => screen.getByText('预检校验');
    const save = () => screen.getByText('确认保存绑定');
    return { ...page, props, ui, select, dry, save };
  }
  it('requires an explicit exact selection, a matching dry run and independent confirmation, writes only the triad', async () => {
    const { select, dry, save, calls, notify } = binding();
    expect(dry()).toBeDisabled();
    expect(save()).toBeDisabled();
    expect(within(select).getAllByRole('option')).toHaveLength(3);
    fireEvent.change(select, { target: { value: strategyKey(second) } });
    expect(screen.getByText('按策略动态决定')).toBeVisible();
    expect(screen.getByText(second.strategy_digest)).toBeVisible();
    expect(calls).toHaveLength(0);
    expect(save()).toBeDisabled();
    fireEvent.click(dry());
    await waitFor(() => expect(save()).toBeEnabled());
    fireEvent.click(save());
    await waitFor(() =>
      expect(notify).toHaveBeenCalledWith(
        expect.stringContaining('绑定已回读核验'),
      ),
    );
    expect(calls).toHaveLength(2);
    for (const [i, call] of calls.entries()) {
      const body = call.body as GatewayBindingRequest;
      expect(body.strategy).toEqual(strategyIdentity(second));
      expect(body.dry_run).toBe(i === 0);
      expect(body.sub_account_id).toBe('alpha-intraday');
      expect(call.path).toMatch(/\/bindings$/);
    }
    expect(calls[0].headers.get('Idempotency-Key')).not.toBe(
      calls[1].headers.get('Idempotency-Key'),
    );
    expect(sessionStorage.length + localStorage.length).toBe(0);
  });

  it.each([false, true])(
    'keeps existing child limits when binding a strategy and verifies the readback (limits changed %s)',
    async (changed) => {
      const { props, ui, select, dry, save, calls, options, notify, fail } =
        binding();
      options.changedRisk = changed;
      ui.rerender(<BindingActions {...props} preserveRisk />);
      expect(
        screen.queryByRole('checkbox', { name: /仅更新子账户风控/ }),
      ).toBeNull();
      fireEvent.change(select, { target: { value: strategyKey(second) } });
      fireEvent.click(dry());
      await waitFor(() => expect(save()).toBeEnabled());
      expect(screen.getByRole('status')).toHaveTextContent('沿用风控摘要');
      expect(screen.getByRole('status')).toHaveTextContent(
        props.profile.digest,
      );
      fireEvent.click(save());
      await waitFor(() =>
        expect(fail.mock.calls.length + notify.mock.calls.length).toBe(1),
      );
      expect(calls).toHaveLength(2);
      calls.forEach((call, i) =>
        expect(call.body).toMatchObject({
          dry_run: i === 0,
          risk_profile: null,
          strategy: strategyIdentity(second),
        }),
      );
      if (changed) {
        expect(fail).toHaveBeenCalledWith(
          expect.objectContaining({ code: 'readback_mismatch' }),
        );
        expect(notify).not.toHaveBeenCalled();
      } else
        expect(notify).toHaveBeenCalledWith(
          expect.stringContaining('绑定已回读核验'),
        );
    },
  );

  it.each(['parent', 'child', 'binding'])(
    'rechecks current %s after the risk preview before the final bind request',
    async (changed) => {
      const { props, ui, select, dry, save, calls, fail, ledger, child } =
        binding();
      ui.rerender(<BindingActions {...props} preserveRisk />);
      fireEvent.change(select, { target: { value: strategyKey(second) } });
      fireEvent.click(dry());
      await waitFor(() => expect(save()).toBeEnabled());
      if (changed === 'parent')
        ledger.entity.risk_profile!.max_order_notional = '500';
      if (changed === 'child') child.risk_profile!.digest = 'c'.repeat(64);
      if (changed === 'binding') child.strategy_digest = first.strategy_digest;
      fireEvent.click(save());
      await waitFor(() =>
        expect(fail).toHaveBeenCalledWith(
          expect.objectContaining({ code: 'confirmation_mismatch' }),
        ),
      );
      expect(calls).toHaveLength(1);
      expect(calls[0].body).toMatchObject({
        dry_run: true,
        risk_profile: null,
      });
      expect(save()).toBeDisabled();
    },
  );

  it('discards dry runs on edits, rejects wrong targets and never silently substitutes another approved digest', async () => {
    const { select, dry, save, ui, props, fail, options } = binding();
    fireEvent.change(select, { target: { value: strategyKey(second) } });
    fireEvent.click(dry());
    await waitFor(() => expect(save()).toBeEnabled());
    ui.rerender(
      <BindingActions
        {...props}
        profile={{ ...props.profile, max_daily_orders: 0 }}
      />,
    );
    expect(save()).toBeDisabled();
    ui.rerender(<BindingActions {...props} />);
    expect(save()).toBeDisabled();
    options.wrongAccount = true;
    fireEvent.click(dry());
    await waitFor(() =>
      expect(fail).toHaveBeenCalledWith(
        expect.objectContaining({ code: 'readback_mismatch' }),
      ),
    );
    expect(save()).toBeDisabled();
    ui.rerender(
      <BindingActions
        {...props}
        catalog={{ ...catalog(), strategies: [first] }}
      />,
    );
    expect(screen.getByRole('alert')).toHaveTextContent('未选择其他版本');
    expect(screen.getByLabelText('从已登记策略选择')).toHaveValue('');
    expect(dry()).toBeDisabled();
    for (const input of screen.getAllByRole('textbox'))
      expect(input).toHaveAttribute('readonly');
  });

  it('never saves a rejected preview and rechecks the selected identity before posting', async () => {
    const { select, dry, save, fresh, fail, calls, options } = binding();
    fireEvent.change(select, { target: { value: strategyKey(second) } });
    options.blocked = true;
    fireEvent.click(dry());
    const violationAlert = await screen.findByRole('alert');
    expect(violationAlert).toHaveTextContent(
      '子账户风控限额不得超出账户总风控上限',
    );
    expect(violationAlert).not.toHaveTextContent(
      'parent_child_dominance_violation',
    );
    expect(save()).toBeDisabled();
    options.blocked = false;
    fireEvent.click(dry());
    await waitFor(() => expect(save()).toBeEnabled());
    fresh.strategies = [first];
    fireEvent.click(save());
    await waitFor(() =>
      expect(fail).toHaveBeenCalledWith(
        expect.objectContaining({ code: 'confirmation_mismatch' }),
      ),
    );
    expect(
      calls.every((call) => (call.body as GatewayBindingRequest).dry_run),
    ).toBe(true);
    expect(save()).toBeDisabled();
  });

  it('moves an already bound account to the switch wizard without sending anything', () => {
    const { props, calls } = controls();
    const switchInstead = vi.fn();
    render(
      <BindingActions
        {...props}
        requested={second}
        level="sub_account"
        profile={props.sub.risk_profile!}
        switchInstead={switchInstead}
      />,
    );
    expect(screen.getByText('预检校验')).toBeDisabled();
    fireEvent.click(screen.getByText('带入安全切换向导'));
    expect(switchInstead).toHaveBeenCalledWith(strategyIdentity(second));
    expect(calls).toHaveLength(0);
  });
});

it.each([
  ['strategy_switch_in_progress', '交接'],
  ['subaccount_state_conflict', '当前持仓'],
  ['reconciliation_or_quarantine_block', '对账差异'],
  ['stop_new_orders_active', '停发新单'],
  ['live_authorization_missing', '实盘交易授权缺失或已失效'],
  ['missing_parent_risk_profile', '尚未设置账户风控'],
  ['missing_child_risk_profile', '尚未设置子账户风控'],
  ['missing_strategy_binding', '尚未绑定策略'],
])('explains %s without leaking the upstream message', (code, hint) => {
  const detail = 'private host details';
  const error = normalizeSubaccountError(
    new WebRequestError(
      code === 'live_authorization_missing' ? 403 : 409,
      detail,
      code,
      { message: detail },
    ),
  );
  expect(error.message).toContain(hint);
  expect(error.code).toBe(code);
  expect(error.message).not.toContain(code);
  expect(error.message).not.toContain(detail);
  expect(error.serverMessage).toBeUndefined();
});

describe('exact strategy handoff', () => {
  function handoff() {
    const page = controls();
    const props = {
      ...page.props,
      requested: second,
      detail: page.original.detail,
    };
    const ui = render(<StrategyHandoff {...props} />);
    const complete = () => screen.getByText(/确认交接并切入/);
    expect(complete()).toBeDisabled();
    const begin = () =>
      fireEvent.click(screen.getByText(/暂停旧绑定新单并检查仓位/));
    const reread = (detail = page.ledger) =>
      ui.rerender(
        <StrategyHandoff
          {...props}
          entity={detail.entity}
          sub={detail.entity.sub_accounts[0]}
          detail={detail}
        />,
      );
    return { ...page, ui, complete, begin, reread };
  }

  it.each([0, 1, 2])(
    'observes host disarm after begin and %i busy status reads before presenting the refreshed ledger for handoff',
    async (busy) => {
      const {
        begin,
        ledger,
        host,
        options,
        notify,
        reread,
        complete,
        calls,
        fail,
      } = handoff();
      options.disarmOnSwitch = true;
      options.statusFailures = Array(busy).fill(409);
      begin();
      await waitFor(() => expect(notify).toHaveBeenCalledTimes(1));
      expect(options.statusReads).toBe(busy + 1);
      expect(host.armed).toBe(false);
      expect(ledger.entity.execution_enabled).toBe(false);
      reread(structuredClone(ledger));
      fireEvent.click(screen.getByLabelText(/显式交接转移/));
      expect(complete()).toBeEnabled();
      fireEvent.click(complete());
      await waitFor(() => expect(notify).toHaveBeenCalledTimes(2));
      expect(fail).not.toHaveBeenCalled();
      expect(
        calls.map(({ body }) => (body as GatewayStrategySwitchRequest).action),
      ).toEqual(['begin', 'complete']);
      expect(ledger.entity.execution_enabled).toBe(false);
      expect(ledger.entity.sub_accounts[0].execution_enabled).toBe(false);
    },
  );

  it.each([
    [503, 1],
    [429, 1],
    [409, 3],
  ])(
    'retains a valid begin receipt after host status %i, and still checks the parent before complete',
    async (status, total) => {
      const { begin, ledger, options, notify, reread, complete, calls, fail } =
        handoff();
      options.statusFailures = Array(4).fill(status);
      begin();
      await waitFor(() =>
        expect(notify).toHaveBeenCalledWith(
          expect.stringContaining('主机状态暂时无法读取'),
        ),
      );
      expect(options.statusReads).toBe(total);
      reread(structuredClone(ledger));
      fireEvent.click(screen.getByLabelText(/显式交接转移/));
      ledger.entity.execution_enabled = false;
      fireEvent.click(complete());
      await waitFor(() =>
        expect(fail).toHaveBeenCalledWith(
          expect.objectContaining({ code: 'confirmation_mismatch' }),
        ),
      );
      expect(calls).toHaveLength(1);
      expect(complete()).toBeDisabled();
      expect(screen.getByText('中止切换')).toBeEnabled();
    },
  );

  it.each([false, true])(
    'keeps begin digest, waits for reservations and checks revision after complete (bad readback %s)',
    async (bad) => {
      const { begin, reread, complete, calls, notify, fail, ledger, options } =
        handoff();
      begin();
      await waitFor(() => expect(notify).toHaveBeenCalledTimes(1));
      const waiting = structuredClone(ledger);
      waiting.active_reservations =
        syntheticSubaccountDetails['paper-core'].active_reservations;
      expect(waiting.active_reservations.length).toBeGreaterThan(0);
      reread(waiting);
      expect(screen.getByLabelText('选择换绑策略')).toBeDisabled();
      expect(
        screen.getByText(
          /最近一次回读。提交时按服务端最新账本处理仓位，价格和数量均未锁定/,
        ),
      ).toBeVisible();
      expect(screen.getByText(/100.01/)).toBeVisible();
      expect(screen.getByLabelText(/显式交接转移/)).toBeDisabled();
      expect(complete()).toBeDisabled();
      reread(structuredClone(ledger));
      expect(complete()).toBeDisabled();
      fireEvent.click(screen.getByLabelText(/显式交接转移/));
      expect(complete()).toBeEnabled();
      options.wrongDigest = bad;
      fireEvent.click(complete());
      await waitFor(() =>
        expect(notify.mock.calls.length + fail.mock.calls.length).toBe(2),
      );
      expect(calls.map((c) => c.body)).toEqual(
        ['begin', 'complete'].map((action) => ({
          action,
          operator: 'web_admin',
          sub_account_id: 'alpha-intraday',
          binding_revision: 3,
          new_strategy: strategyIdentity(second),
          handoff_mode: action === 'begin' ? null : 'transfer_to_new_binding',
        })),
      );
      if (bad)
        expect(fail).toHaveBeenCalledWith(
          expect.objectContaining({ code: 'readback_mismatch' }),
        );
      else
        expect(notify).toHaveBeenLastCalledWith(
          expect.stringContaining('修订 4'),
        );
      expect(ledger.entity.sub_accounts[0].execution_enabled).toBe(false);
    },
  );

  it('allows abort after loss of approval or reload, but only for the exact pending identity and revision', async () => {
    const { begin, notify, ui, props, calls, ledger, fresh } = handoff();
    begin();
    await waitFor(() => expect(notify).toHaveBeenCalledTimes(1));
    ui.unmount();
    fresh.strategies = [first];
    const detail = structuredClone(ledger);
    const entity = detail.entity;
    render(
      <StrategyHandoff
        {...props}
        catalog={undefined}
        entity={entity}
        sub={entity.sub_accounts[0]}
        detail={detail}
      />,
    );
    expect(screen.getByText(second.strategy_digest)).toBeVisible();
    expect(screen.getByText(/确认交接并切入/)).toBeDisabled();
    fireEvent.click(screen.getByText('中止切换'));
    await waitFor(() =>
      expect(notify).toHaveBeenLastCalledWith(
        expect.stringContaining('已中止'),
      ),
    );
    expect(calls[1].body).toMatchObject({
      action: 'abort',
      binding_revision: 3,
      new_strategy: strategyIdentity(second),
    });
    expect(props.readCatalog).toHaveBeenCalledTimes(1);
    expect(ledger.entity.sub_accounts[0].binding_revision).toBe(4);
  });

  it.each(['parent risk', 'child risk', 'in-flight', 'approval'] as const)(
    'requires a new transfer choice after polling observes a change in %s, even if the old snapshot returns',
    async (change) => {
      const { begin, notify, ledger, complete, calls, reread, props, ui } =
        handoff();
      begin();
      await waitFor(() => expect(notify).toHaveBeenCalledOnce());
      reread(structuredClone(ledger));
      fireEvent.click(screen.getByLabelText(/显式交接转移/));
      expect(complete()).toBeEnabled();
      const changed = structuredClone(ledger);
      const entity = changed.entity;
      switch (change) {
        case 'parent risk':
          entity.risk_profile!.max_order_notional = '100.00';
          break;
        case 'child risk':
          entity.sub_accounts[0].risk_profile!.digest = 'c'.repeat(64);
          break;
        case 'in-flight':
          changed.active_reservations =
            syntheticSubaccountDetails['paper-core'].active_reservations;
          break;
        case 'approval':
          break;
      }
      ui.rerender(
        <StrategyHandoff
          {...props}
          catalog={change === 'approval' ? undefined : props.catalog}
          entity={entity}
          sub={entity.sub_accounts[0]}
          detail={changed}
        />,
      );
      expect(complete()).toBeDisabled();
      reread(structuredClone(ledger));
      expect(complete()).toBeDisabled();
      expect(screen.getByLabelText(/显式交接转移/)).not.toBeChecked();
      expect(calls).toHaveLength(1);
      fireEvent.click(screen.getByLabelText(/保留原归属/));
      expect(complete()).toBeEnabled();
    },
  );

  it('shows the native quantity, multiplier and cost in original currency, rechecking units independently of quote changes', async () => {
    const { begin, notify, ledger, child, reread, complete, calls } = handoff();
    begin();
    await waitFor(() => expect(notify).toHaveBeenCalledOnce());
    const position = child.positions[0];
    Object.assign(position, {
      symbol: 'ES-20270319',
      asset: 'future',
      quantity: '-1',
      quantity_unit: 'contract',
      multiplier: '50',
      mark_price: '6000.25',
      mark_amount: '-300012.5',
      cost_basis: '-300000',
      currency: 'USD',
    });
    reread(structuredClone(ledger));
    const summary = () => screen.getByText(/账本当前持仓/);
    expect(summary()).toHaveTextContent(
      'ES-20270319 期货 -1 手 · 乘数 50 · 成本 -300000 USD',
    );
    expect(summary()).not.toHaveTextContent('-300012.5');
    fireEvent.click(screen.getByLabelText(/显式交接转移/));
    position.mark_price = '5900.01';
    position.mark_amount = '-295000.5';
    reread(structuredClone(ledger));
    expect(complete()).toBeEnabled();
    position.quantity_unit = 'share';
    reread(structuredClone(ledger));
    expect(summary()).toHaveTextContent('-1 未知');
    expect(complete()).toBeDisabled();
    position.quantity_unit = 'contract';
    reread(structuredClone(ledger));
    expect(complete()).toBeDisabled();
    fireEvent.click(screen.getByLabelText(/保留原归属/));
    position.multiplier = null;
    reread(structuredClone(ledger));
    expect(summary()).toHaveTextContent('乘数 未提供');
    expect(complete()).toBeDisabled();
    expect(calls).toHaveLength(1);
  });

  it.each([
    'revision',
    'digest',
    'positions',
    'asset',
    'currency',
    'quantity unit',
    'multiplier',
    'cost basis',
    'legacy',
    'in-flight',
  ] as const)(
    'rejects changes in %s between review and complete',
    async (change) => {
      const { begin, notify, reread, ledger, child, complete, calls, fail } =
        handoff();
      begin();
      await waitFor(() => expect(notify).toHaveBeenCalledTimes(1));
      reread(structuredClone(ledger));
      fireEvent.click(screen.getByLabelText(/保留原归属/));
      expect(complete()).toBeEnabled();
      switch (change) {
        case 'revision':
          child.binding_revision++;
          break;
        case 'digest':
          child.pending_strategy_digest = first.strategy_digest;
          break;
        case 'positions':
          child.positions[0].quantity = '765.4321';
          break;
        case 'asset':
          child.positions[0].asset = 'future';
          break;
        case 'currency':
          child.positions[0].currency = 'EUR';
          break;
        case 'quantity unit':
          child.positions[0].quantity_unit = 'contract';
          break;
        case 'multiplier':
          child.positions[0].multiplier = '100';
          break;
        case 'cost basis':
          child.positions[0].cost_basis = '18000.01';
          break;
        case 'legacy':
          child.legacy_positions = { 'ALPHA.XNYS': '1' };
          break;
        case 'in-flight':
          ledger.active_reservations =
            syntheticSubaccountDetails['paper-core'].active_reservations;
          break;
      }
      fireEvent.click(complete());
      await waitFor(() =>
        expect(fail).toHaveBeenCalledWith(
          expect.objectContaining({ code: 'confirmation_mismatch' }),
        ),
      );
      expect(calls).toHaveLength(1);
      expect(notify).toHaveBeenCalledTimes(1);
    },
  );

  it('never confirms a begin receipt for the wrong digest, but leaves abort available', async () => {
    const { options, begin, fail, complete, reread, calls, notify, ledger } =
      handoff();
    options.wrongDigest = true;
    begin();
    await waitFor(() =>
      expect(fail).toHaveBeenCalledWith(
        expect.objectContaining({ code: 'readback_mismatch' }),
      ),
    );
    reread(structuredClone(ledger));
    expect(complete()).toBeDisabled();
    fireEvent.click(screen.getByText('中止切换'));
    await waitFor(() =>
      expect(notify).toHaveBeenCalledWith(expect.stringContaining('已中止')),
    );
    expect(calls[1].body).toMatchObject({
      action: 'abort',
      binding_revision: 3,
      new_strategy: strategyIdentity(second),
    });
    expect(ledger.entity.sub_accounts[0].binding_revision).toBe(4);
  });
});

describe('account execution confirmation', () => {
  function open(channel: 'paper' | 'live' = 'paper', entityOnly = false) {
    const page = controls(channel);
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false, gcTime: 0 } },
    });
    clients.push(client);
    const form = (props: AccountControlProps) => (
      <QueryClientProvider client={client}>
        <ExecutionModeControl {...props} />
      </QueryClientProvider>
    );
    const ui = render(
      form({ ...page.props, sub: entityOnly ? undefined : page.props.sub }),
    );
    const update = (props: AccountControlProps) => ui.rerender(form(props));
    return { ...page, update };
  }
  const start = () =>
    fireEvent.click(screen.getByText('开启委托（需核对预检摘要）'));
  const arm = () => screen.getByText('核对预检摘要并确认开启委托');
  async function review() {
    start();
    await waitFor(() => expect(arm()).toBeEnabled());
  }

  it.each(['paper', 'live'] as const)(
    'sends one explicitly reviewed %s confirmation and no order or grant',
    async (channel) => {
      const { calls, notify, host, original } = open(channel);
      await review();
      expect(screen.getByText(first.strategy_digest)).toBeVisible();
      expect(screen.getByText('修订 3')).toBeVisible();
      expect(calls).toHaveLength(0);
      expect(screen.queryByRole('textbox')).toBeNull();
      fireEvent.click(arm());
      await waitFor(() =>
        expect(notify).toHaveBeenCalledWith(
          expect.stringContaining('已开启委托'),
        ),
      );
      expect(calls).toHaveLength(1);
      expect(calls[0].path).toBe(
        '/api/v1/execution/subaccounts/paper-core/mode',
      );
      expect(calls[0].body).toEqual({
        mode: 'execution_enabled',
        operator: 'web_admin',
        sub_account_id: 'alpha-intraday',
        confirmation: {
          environment: channel,
          masked_account_id: 'paper-core',
          sub_account_id: 'alpha-intraday',
          strategy_version_ref: 'trend@vv3',
          strategy_digest: first.strategy_digest,
          binding_revision: 3,
          capital: '45000.00',
          risk_limits_digest: original.sub.risk_profile?.digest,
          max_order_notional: '15000.00',
          max_gross_exposure: '40000.00',
          max_daily_loss: '1500.00',
          max_drawdown_bps: '300',
          expires_ns: null,
          live_grant_ref: host.liveGrant?.reference ?? null,
        },
      });
      expect(screen.queryByText('核对预检摘要并确认开启委托')).toBeNull();
      expect(localStorage.length + sessionStorage.length).toBe(0);
    },
  );

  it('does not require or transmit strategy fields when enabling only the parent', async () => {
    const { calls, notify, props } = open('paper', true);
    await review();
    fireEvent.click(arm());
    await waitFor(() => expect(notify).toHaveBeenCalledOnce());
    const request = calls[0].body as GatewaySetExecutionModeRequest;
    expect(request.sub_account_id).toBeNull();
    expect(request.confirmation?.capital).toBe(props.entity.verified_capital);
    expect(request.confirmation).not.toHaveProperty('strategy_version_ref');
    expect(request.confirmation).not.toHaveProperty('strategy_digest');
    expect(request.confirmation).not.toHaveProperty('binding_revision');
    const result = {
      ...props.entity,
      execution_mode: 'signal_only',
      execution_enabled: false,
    };
    expect(modeApplied(props.entity, undefined, 'disabled', result)).toBe(true);
    expect(modeApplied(props.entity, props.sub, 'disabled', result)).toBe(
      false,
    );
  });

  it.each([
    'revision',
    'digest',
    'risk',
    'limit',
    'approval',
    'inputs',
    'permit',
    'host binding',
    'denied',
    'expired',
  ] as const)(
    'rechecks %s at the moment of confirmation, never automatically retrying',
    async (change) => {
      const { host, child, calls, fail, notify, fresh, options } = open('live');
      await review();
      switch (change) {
        case 'revision':
          child.binding_revision = 5;
          break;
        case 'digest':
          child.strategy_digest = second.strategy_digest;
          break;
        case 'risk':
          child.risk_profile!.digest = '3'.repeat(64);
          break;
        case 'limit':
          child.risk_profile!.max_daily_loss = '1.0001';
          break;
        case 'approval':
          fresh.strategies = [second];
          break;
        case 'inputs':
          fresh.strategies[0].inputs = ['ALPHA.XNYS'];
          fresh.receipts = [];
          break;
        case 'permit':
          host.liveGrant!.reference = 'grant-live-' + 'b'.repeat(32);
          break;
        case 'host binding':
          host.entities[0].children[0].bindingRevision = 4;
          break;
        case 'denied':
          options.denied = true;
          break;
        case 'expired':
          host.liveGrant!.expiresNs = host.liveGrant!.issuedNs;
          break;
      }
      fireEvent.click(arm());
      await waitFor(() => expect(fail).toHaveBeenCalledOnce());
      expect(calls).toHaveLength(0);
      expect(notify).not.toHaveBeenCalled();
      expect(screen.queryByText('核对预检摘要并确认开启委托')).toBeNull();
    },
  );
  it.each(['wrongDigest', 'refused'] as const)(
    'does not claim success or reuse the previous confirmation after %s',
    async (problem) => {
      const { calls, fail, notify, options } = open();
      await review();
      options[problem] = true;
      fireEvent.click(arm());
      await waitFor(() => expect(fail).toHaveBeenCalledOnce());
      expect(fail.mock.calls[0][0].message).not.toContain('private details');
      expect(calls).toHaveLength(1);
      expect(notify).not.toHaveBeenCalled();
      expect(screen.queryByText('核对预检摘要并确认开启委托')).toBeNull();
    },
  );

  it('drops a review on scope change and allows disabling even without approval or a host permit', async () => {
    const { props, update, host, calls, notify } = open('live');
    await review();
    host.armed = false;
    update({ ...props, sub: props.entity.sub_accounts[1] });
    expect(screen.queryByText('核对预检摘要并确认开启委托')).toBeNull();
    update({ ...props, catalog: undefined });
    start();
    expect(arm()).toBeDisabled();
    expect(screen.getByRole('alert')).toHaveTextContent('当前绑定未获核验');
    fireEvent.click(screen.getByText('已关闭'));
    fireEvent.click(screen.getByText('确认切换为已关闭'));
    await waitFor(() => expect(notify).toHaveBeenCalledOnce());
    expect(calls).toHaveLength(1);
    expect(calls[0].body).toEqual({
      mode: 'disabled',
      sub_account_id: 'alpha-intraday',
      operator: 'web_admin',
      confirmation: null,
    });
  });

  it('requires independent Live authorization, a valid child binding and an unfenced target', () => {
    const { entity, sub } = account('live');
    const confirm = () =>
      confirmationFor(entity, sub, catalog(), 'grant-live-' + 'a'.repeat(32));
    expect(confirm()).toMatchObject({
      binding_revision: 3,
      strategy_digest: first.strategy_digest,
    });
    entity.live_authorized = false;
    expect(confirm).toThrow();
    entity.live_authorized = true;
    sub.switch_state = 'awaiting_handoff';
    expect(confirm).toThrow();
    sub.switch_state = 'steady';
    entity.active_fences = [
      {
        scope: 'sub_account',
        account_id: 'paper-core',
        sub_account_id: 'other',
        active: true,
        allow_close_only: true,
        operator: 'test',
        reason: 'stop',
        triggered_at_ns: 1,
      },
    ];
    expect(confirm()).toMatchObject({ binding_revision: 3 });
    entity.active_fences[0].sub_account_id = sub.sub_account_id;
    expect(confirm).toThrow();
    entity.active_fences = [];
    entity.reconciliation.external_quarantined = true;
    expect(confirm).toThrow();
  });
});

it('preserves exact standalone nanosecond integers, rejecting stale, excessive or unsafe grants', () => {
  const draft = {
    reference: 'grant-local-2026-01',
    operator: 'local_admin',
    ttl: '1',
    expiry: '1798594700000000001',
  };
  const value = localGrant(draft, now);
  expect(JSON.stringify(value?.request)).toContain(
    '"issued_ns":1798594640000000001',
  );
  expect(JSON.stringify({ expires_ns: value?.expiresNs })).toBe(
    '{"expires_ns":1798594700000000001}',
  );
  for (const bad of [
    { ttl: '0' },
    { ttl: '481' },
    { ttl: '1x' },
    { expiry: '1798594699999999999' },
    { expiry: '1798594800000000001' },
    { reference: 'secret' },
    { operator: 'cookie' },
  ]) {
    expect(localGrant({ ...draft, ...bad }, now)).toBeNull();
  }
});

it('validates optional order state, side, quantities, independent UTC time and fee reconciliation', () => {
  const order = {
    side: 'sell',
    status: 'partially_filled_cancelled',
    requested: 10,
    filled: 6,
    at_ns: '1798594699211111111',
  };
  const page = (last_order: unknown) => ({
    ...catalog(),
    receipts: [{ ...receipt, last_order }],
  });
  expect(parseAccountStrategies(page(order)).receipts[0].last_order).toEqual(
    order,
  );
  expect(parseAccountStrategies(page(null)).receipts[0].last_order).toBeNull();
  for (const invalid of [
    { side: 'buyback' },
    { status: 'cancelled' },
    { status: 'filled' },
    { status: 'unknown' },
    { requested: 0 },
    { filled: 0 },
    { filled: 10 },
    { filled: 3.5 },
    { at_ns: 11 },
    { at_ns: '00' },
    { raw: 'blocked' },
  ]) {
    expect(() =>
      parseAccountStrategies(page({ ...order, ...invalid })),
    ).toThrow();
  }
  expect(() =>
    parseAccountStrategies({
      ...catalog(),
      receipts: [{ ...receipt, reason: 'commission_over_reserve' }],
    }),
  ).toThrow();
});
