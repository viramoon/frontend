import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { bearerAuth } from '../api';
import { optionsFlowSnapshot, optionsFlowSse } from '../api/generated/sdk.gen';
import type {
  DepthBook,
  ExposureView,
  OptionChainPage,
  OptionExposureResponse,
  OptionFlowObservationPage,
  OptionFlowStreamSnapshot,
  OptionFlowVerificationPage,
} from '../api/generated/types.gen';
import { AppRoutes } from '../app/routes/AppRoutes';

const api = '/api/v1';
const time = '2026-11-19T13:30:00.000Z';
const end = '2026-11-19T14:00:00.000Z';
const exact = '123.0123456789123456789';
const interest = '9007199254740993.1234';
const access = {
  source: 'ibkr',
  product: 'opra',
  license: 'synthetic',
  display_live: true,
  record_local: false,
  derive_non_display: true,
  backup_personal_drive: false,
};
const row = {
  con_id: 9001,
  symbol: 'SYN',
  expiry: '2026-11-19',
  multiplier: '100',
  primary_exchange: 'SYNTHETIC',
  right: 'call',
  strike: exact,
} satisfies OptionChainPage['items'][number];
const book = {
  access: { ...access, product: 'nasdaq-totalview' },
  symbol: 'AAPL',
  venue: 'XNAS',
  state: 'receiving',
  received_at: time,
  market_data_type: null,
  permissions: {
    equity_l1_confirmed: true,
    totalview_confirmed: true,
    eds_confirmed: true,
  },
  requested_rows: 2,
  returned_rows: 1,
  bids: [{ price: '12.000000000001', size: '0.000000000123' }],
  asks: [],
} satisfies DepthBook;
const coverage = {
  candidate_contracts: 2,
  valid_contracts: 1,
  partial: true,
  universe_complete: false,
  eligible_open_interest: interest,
  total_open_interest: null,
  observed: { earliest: time, latest: end },
  open_interest_dates: ['2026-11-18'],
  unconfirmed_open_interest_dates: 1,
  exclusions: {
    missing_gamma: 1,
    missing_open_interest: 0,
    spot_gamma_skew: 0,
    stale_gamma: 0,
    stale_spot: 0,
  },
};
const exposure = {
  coverage,
  totals: { absolute: exact, gex: null },
  by_strike: [
    { strike: '130.25000000001', totals: { absolute: exact, gex: null } },
  ],
  by_expiry: [{ expiry: '2026-11-19', totals: { absolute: exact, gex: null } }],
  walls: { largest_absolute: { exposure: exact, strike: '130.25000000001' } },
  flip: { status: 'unavailable', reason: 'not_directional_scenario' },
} satisfies ExposureView;

const clients: QueryClient[] = [];
function mount(path: string, handle: (url: URL) => Response, admin = true) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  clients.push(client);
  const unexpected: string[] = [];
  const fetch = vi.fn(async (request: Request) => {
    const url = new URL(request.url);
    expect(url.origin).toBe(location.origin);
    expect(request.method).toBe('GET');
    expect(request.credentials).toBe('same-origin');
    expect(request.cache).toBe('no-store');
    if (url.pathname === api + '/me/capabilities')
      return Response.json(
        admin
          ? { subject: 'admin', products: ['restricted_market_data'] }
          : { subject: 'anonymous', products: ['system'] },
      );
    try {
      return handle(url);
    } catch (error) {
      unexpected.push(url.pathname);
      throw error;
    }
  });
  vi.stubGlobal('fetch', fetch);
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <AppRoutes />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return { fetch, unexpected };
}

const failure = (status: number, code: string) =>
  Response.json({ error: { code, message: code } }, { status });

function typeInput(label: string, value: string) {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
}

afterEach(() => {
  cleanup();
  for (const client of clients.splice(0)) client.clear();
  vi.unstubAllGlobals();
});

it('uses the W16 snapshot cursor unchanged in the generated SSE resume request', async () => {
  const cursor = '00000000000000000000000000000000.9001.18446744073709551613';
  const query = { con_id: row.con_id, start: time, end };
  const snapshot: OptionFlowStreamSnapshot = {
    cursor,
    snapshot: { ...query, access, as_of: end, items: [], next_offset: null },
  };
  const status = { con_id: row.con_id, schema_version: '1.0', state: 'live' };
  const fetch = vi.fn<(request: Request) => Promise<Response>>();
  fetch
    .mockResolvedValueOnce(Response.json(snapshot))
    .mockResolvedValueOnce(
      new Response(
        'event: status\nid: ' +
          cursor +
          '\ndata: ' +
          JSON.stringify(status) +
          '\n\n',
        { headers: { 'Content-Type': 'text/event-stream' } },
      ),
    );
  vi.stubGlobal('fetch', fetch);
  const auth = bearerAuth('synthetic-w16-admin');
  const { data } = await optionsFlowSnapshot({
    auth,
    query,
    throwOnError: true,
  });
  expect(data).toEqual(snapshot);

  const onSseEvent = vi.fn();
  const { stream } = await optionsFlowSse({
    auth,
    query: { con_id: query.con_id },
    headers: { 'Last-Event-ID': data.cursor },
    onSseEvent,
    sseMaxRetryAttempts: 1,
  });
  expect(await stream.next()).toEqual({ value: status, done: false });
  expect((await stream.next()).done).toBe(true);
  expect(onSseEvent).toHaveBeenCalledWith(
    expect.objectContaining({ id: cursor, event: 'status' }),
  );
  expect(fetch).toHaveBeenCalledTimes(2);
  const [[snapshotRequest], [sseRequest]] = fetch.mock.calls;
  for (const request of [snapshotRequest, sseRequest]) {
    expect(new URL(request.url).origin).toBe(location.origin);
    expect(request.method).toBe('GET');
    expect(request.headers.get('Authorization')).toBe(
      'Bearer synthetic-w16-admin',
    );
  }
  const snapshotUrl = new URL(snapshotRequest.url);
  expect(snapshotUrl.pathname).toBe(api + '/options/flow/snapshot');
  expect(Object.fromEntries(snapshotUrl.searchParams)).toEqual({
    ...query,
    con_id: String(query.con_id),
  });
  const sseUrl = new URL(sseRequest.url);
  expect(sseUrl.pathname).toBe(api + '/options/flow/sse');
  expect(Object.fromEntries(sseUrl.searchParams)).toEqual({
    con_id: String(query.con_id),
  });
  expect(sseRequest.headers.get('Last-Event-ID')).toBe(cursor);
});

it('loads W8 paged chains, exact venue depth, and backend GEX scenarios with 0DTE, walls and OI coverage', async () => {
  const user = userEvent.setup();
  let depthReads = 0;
  const { unexpected } = mount('/options/exposure', (url) => {
    switch (url.pathname) {
      case api + '/options/chain': {
        expect(url.searchParams.get('underlying_con_id')).toBe('9000');
        const next = url.searchParams.get('after_con_id');
        const page: OptionChainPage = {
          access,
          as_of: time,
          discovery_complete: Boolean(next),
          underlying_con_id: 9000,
          items: next
            ? [
                {
                  ...row,
                  con_id: 9002,
                  right: 'put',
                  strike: '122.00000000001',
                },
              ]
            : [row],
          next_after_con_id: next ? null : 9001,
        };
        if (next) expect(next).toBe('9001');
        return Response.json(page);
      }
      case api + '/market/depth':
        expect(url.searchParams.get('symbol')).toBe('AAPL');
        return Response.json(
          ++depthReads === 1 ? book : { ...book, state: 'reset' },
        );
      case api + '/options/exposure': {
        expect(url.searchParams.get('underlying_id')).toBe('SPY.ARCA');
        const scenario = url.searchParams.get('scenario');
        expect(['absolute', 'dealer_short']).toContain(scenario);
        const data: OptionExposureResponse = {
          access,
          report: {
            as_of: time,
            underlying_id: 'SPY.ARCA',
            model_version: 'synthetic-gex-v1',
            session_date: '2026-11-19',
            spot: { observed_at: time, value: '123.55' },
            scenario: scenario === 'dealer_short' ? scenario : 'absolute',
            all:
              scenario === 'dealer_short'
                ? {
                    ...exposure,
                    flip: { status: 'no_flip' },
                    totals: { absolute: exact, gex: '-0.00000000001' },
                    walls: {
                      ...exposure.walls,
                      largest_positive: {
                        strike: '125.12500000001',
                        exposure: '90.000000000001',
                      },
                      most_negative: {
                        strike: '140.87500000001',
                        exposure: '-100.000000000002',
                      },
                    },
                  }
                : exposure,
            zero_dte: {
              ...exposure,
              totals: { absolute: '0', gex: '0' },
              flip: {
                status: 'crossings',
                crossings: [{ lower_spot: '120.01', upper_spot: '120.02' }],
              },
            },
            later: exposure,
            timing: {
              max_gamma_age_seconds: 20,
              max_spot_age_seconds: 20,
              max_spot_gamma_skew_seconds: 15,
            },
          },
        };
        return Response.json(data);
      }
      default:
        throw new Error('Unexpected options request');
    }
  });
  expect(await screen.findByText(/OI 基准日 2026-11-18/)).toHaveTextContent(
    `${interest} / 未知`,
  );
  expect(screen.getByText(/Gamma flip · 未评估/)).toBeVisible();
  const strike = screen.getByRole('region', { name: '按行权价敞口' });
  const strikeRow = within(strike).getByRole('listitem', {
    name: '行权价 130.25000000001',
  });
  expect(within(strikeRow).getByText('130.25000000001')).toBeVisible();
  expect(within(strikeRow).getByText(exact)).toBeVisible();
  expect(within(strike).getByText('现价')).toHaveTextContent('现价 123.55');
  expect(within(strike).getByText('绝对 wall')).toHaveTextContent(
    '绝对 wall 130.25000000001',
  );
  expect(strike).toHaveAttribute('tabindex', '0');
  expect(screen.getByText(/绝对集中 wall/)).toHaveTextContent(
    `绝对集中 wall 130.25000000001（${exact}） · 最大正 wall 未知 · 最大负 wall 未知`,
  );
  await user.selectOptions(screen.getByLabelText('敞口假设'), 'dealer_short');
  expect(await screen.findByText(/网格内无过零点/)).toBeVisible();
  expect(screen.getByText(/净 GEX -0.00000000001/)).toBeVisible();
  expect(screen.getByText(/绝对集中 wall/)).toHaveTextContent(
    `绝对集中 wall 130.25000000001（${exact}） · 最大正 wall 125.12500000001（90.000000000001） · 最大负 wall 140.87500000001（-100.000000000002）`,
  );
  const signedChart = within(
    screen.getByRole('region', { name: '按行权价敞口' }),
  );
  expect(signedChart.getByText('正值 wall')).toHaveTextContent(
    '正值 wall 125.12500000001',
  );
  expect(signedChart.getByText('负值 wall')).toHaveTextContent(
    '负值 wall 140.87500000001',
  );
  await user.selectOptions(screen.getByLabelText('到期范围'), 'zero_dte');
  expect(screen.getByText(/Gamma flip · 120.01–120.02/)).toBeVisible();
  expect(signedChart.getByText('Gamma flip')).toHaveTextContent(
    'Gamma flip 120.01–120.02',
  );

  typeInput('标的 IBKR ConId', '9000');
  await user.click(screen.getByRole('button', { name: '读取期权链' }));
  const chain = await screen.findByRole('region', { name: '期权合约表' });
  expect(within(chain).getByText(exact)).toBeVisible();
  await user.click(screen.getByRole('button', { name: '下一页合约' }));
  const next = await screen.findByRole('region', { name: '期权合约表' });
  expect(within(next).getByText('122.00000000001')).toBeVisible();

  await user.selectOptions(screen.getByLabelText('Nasdaq 深度标的'), 'AAPL');
  const levels = await screen.findByRole('region', { name: '场所深度档位' });
  expect(within(levels).getByText('12.000000000001')).toBeVisible();
  expect(within(levels).getByText('0.000000000123')).toBeVisible();
  expect(screen.getByText(/订单簿细节/).closest('p')).toHaveTextContent(
    '采集起点未知',
  );
  await user.click(screen.getByRole('button', { name: '刷新场所深度' }));
  expect(await screen.findByText(/盘口已重置/)).toBeVisible();
  expect(screen.getByText('当前暂无可展示的深度档位')).toBeVisible();
  expect(screen.queryByRole('region', { name: '场所深度档位' })).toBeNull();
  expect(screen.queryByText('12.000000000001')).toBeNull();
  expect(screen.queryByText('0.000000000123')).toBeNull();
  expect(depthReads).toBe(2);
  expect(unexpected).toEqual([]);
});

it('reads W9 observation evidence and independently shows verification errors and retry', async () => {
  let verificationCalls = 0;
  const quoteTime = '2026-11-19T13:29:59.000Z';
  const gapStart = '2026-11-19T13:45:00.000Z';
  const quoteBid = '123.000000000000000001';
  const quoteAsk = '123.020000000000000001';
  const { unexpected } = mount('/options/flow', (url) => {
    expect(url.searchParams.get('con_id')).toBe('9001');
    expect(url.searchParams.get('start')).toBe(time);
    expect(url.searchParams.get('end')).toBe(end);
    if (url.pathname === api + '/options/flow/observations') {
      const observation: OptionFlowObservationPage = {
        access,
        as_of: end,
        con_id: 9001,
        start: time,
        end,
        next_offset: null,
        items: [
          {
            budget: {
              account_lines: 100,
              as_of: end,
              confirmed_options: 1,
              discovery_complete: false,
              hot_lines: 16,
              observed_options: 1,
              phase: 'online',
              reserve_lines: 30,
              rotation_lines: 45,
              stock_lines: 9,
            },
            coverage: null,
            clue: {
              cohort: {
                expiry: row.expiry,
                session_segment: 1,
                underlying_con_id: 9000,
              },
              con_id: 9001,
              generation: '11',
              multiplier: '100',
              observed_at: time,
              rule_version: 'synthetic-observation-v1',
              status: 'pending_verification',
              observation: {
                kind: 'volume_increase',
                evidence: {
                  comparison: { baseline_samples: 2, elapsed_millis: 50 },
                  delta_contracts: '12',
                  estimated_premium: exact,
                  earlier_cumulative_volume: { received_at: time, value: '88' },
                  later_cumulative_volume: { received_at: end, value: '100' },
                },
              },
            },
          },
        ],
      };
      return Response.json(observation);
    }
    if (url.pathname === api + '/options/flow/verification') {
      if (++verificationCalls === 1)
        return failure(502, 'finance_upstream_error');
      const verified: OptionFlowVerificationPage = {
        access: { ...access, product: 'opra-history' },
        con_id: 9001,
        start: time,
        end,
        counts: {
          non_trade_markers: 0,
          pending_intervals: 0,
          pending_trade_rows: 0,
          unavailable_intervals: 1,
          unknown: 1,
          unresolved_amendments: 0,
          verified: 1,
        },
        durable_through: null,
        issues: [
          {
            kind: 'trades',
            start: gapStart,
            end,
            observed_at: end,
            reason: 'no_history',
          },
        ],
        max_quote_age_ms: 500,
        multiplier: '100',
        next_offset: null,
        observation_coverage: null,
        quote_start: quoteTime,
        verified_at: end,
        trades: [
          {
            trade: {
              batch: {
                kind: 'trades',
                obtained_at: end,
                page: 1,
                requested_start: time,
              },
              occurrence: 1,
              row: {
                exchange: 'SYNTHETIC',
                occurred_at: time,
                past_limit: false,
                price: exact,
                quantity: '2',
                special_conditions: 'SYN',
                unreported: false,
              },
            },
            condition: {
              mapping_version: 'synthetic-condition-v1',
              meaning: { status: 'mapped', condition: 'provider_sweep' },
            },
            identity: 'unknown',
            inference: {
              confidence: 'unknown',
              direction: 'unknown',
              reason: 'stale_quote',
              rule_version: 'synthetic-direction-v1',
              quote: {
                age_ms: 1000,
                quote: {
                  batch: {
                    kind: 'bid_ask',
                    obtained_at: end,
                    page: 1,
                    requested_start: quoteTime,
                  },
                  occurrence: 1,
                  row: {
                    occurred_at: quoteTime,
                    bid: quoteBid,
                    ask: quoteAsk,
                    bid_past_low: false,
                    ask_past_high: false,
                  },
                },
              },
            },
            status: 'active',
            premium: exact,
            suspected_scale: {
              block_contracts_threshold: '2.000000000000001',
              institution_scale_premium_threshold: exact,
            },
          },
        ],
      };
      const original = verified.trades[0];
      verified.trades.push({
        ...original,
        trade: { ...original.trade, occurrence: 2 },
        condition: {
          ...original.condition,
          meaning: { status: 'mapped', condition: 'cancellation' },
        },
        status: 'cancelled',
        link: {
          action: {
            kind: 'cancellation',
            target_native_id: 'synthetic-original',
            revision: '2',
          },
          occurrence: { occurred_at: time, occurrence: 1, page: 1 },
        },
      });
      return Response.json(verified);
    }
    throw new Error('Unexpected options flow request');
  });
  const user = userEvent.setup();
  await screen.findByLabelText('流水合约 IBKR ConId');
  typeInput('流水合约 IBKR ConId', '9001');
  typeInput('开始时间（UTC）', '2026-11-19T13:30');
  typeInput('结束时间（UTC，不含）', '2026-11-19T14:00');
  await user.click(screen.getByRole('button', { name: '读取流水' }));
  const observation = await screen.findByRole('row', {
    name: /累计放量.*待历史核验/,
  });
  await user.click(within(observation).getByRole('button', { name: '证据' }));
  expect(screen.getByText(new RegExp(`估计权利金额 ${exact}`))).toBeVisible();
  await user.selectOptions(screen.getByLabelText('流水类型'), 'verified');
  expect(
    await screen.findByText('上游服务暂不可用，请稍后刷新重试。'),
  ).toBeVisible();
  expect(screen.queryByText(/HTTP 502|finance_upstream_error/)).toBeNull();
  expect(
    screen.queryByRole('row', { name: /累计放量.*待历史核验/ }),
  ).toBeNull();
  await user.click(screen.getByRole('button', { name: '重新读取核验流水' }));
  expect(
    await screen.findByText(/已核验 1 · 方向未知 1 · 不可用区间 1/),
  ).toBeVisible();
  const verification = screen.getByRole('table', { name: '核验流水' });
  const verifiedRow = within(
    within(verification).getByRole('row', { name: /sweep 条件.*已核验/ }),
  );
  expect(
    within(verification).getByRole('columnheader', { name: '时间（UTC）' }),
  ).toBeVisible();
  expect(verifiedRow.getByText('2026-11-19 13:30:00.000')).toHaveAttribute(
    'datetime',
    time,
  );
  expect(verifiedRow.getByText(exact)).toBeVisible();
  expect(verifiedRow.getByText('大额权利金')).toBeVisible();
  expect(verifiedRow.queryByText('疑似 block')).toBeNull();
  await user.click(verifiedRow.getByRole('button', { name: '证据' }));
  expect(
    screen.getByText(/原始条件 SYN · 映射 synthetic-condition-v1/),
  ).toBeVisible();
  expect(
    screen.getByText(`报价证据 ${quoteBid} / ${quoteAsk} · 1000 ms`),
  ).toBeVisible();
  expect(screen.getByText('订阅覆盖未知')).toBeVisible();
  const canceledRow = within(
    within(verification).getByRole('row', { name: /取消.*已取消/ }),
  );
  expect(canceledRow.getByRole('cell', { name: '—' })).toBeVisible();
  expect(canceledRow.queryByText('大额权利金')).toBeNull();
  await user.click(canceledRow.getByRole('button', { name: '证据' }));
  expect(
    screen.getByText(
      /成交关联 cancellation · 关联 synthetic-original · 修订 2/,
    ),
  ).toBeVisible();
  const gaps = screen.getByRole('list', { name: '核验缺口' });
  expect(within(gaps).getByRole('listitem')).toHaveTextContent(
    '2026-11-19 13:45:00.000 UTC 至 2026-11-19 14:00:00.000 UTC · trades · no_history',
  );
  expect(unexpected).toEqual([]);
});

it('denies private W8 reads to an anonymous browser', async () => {
  const { fetch } = mount(
    '/options/exposure',
    () => {
      throw new Error('Unexpected private read');
    },
    false,
  );
  expect(await screen.findByText('此页面需要 web 管理员会话。')).toBeVisible();
  expect(
    fetch.mock.calls.map(([request]) => new URL(request.url).pathname),
  ).toEqual([api + '/me/capabilities']);
});

it.each([
  { read: 'exposure', mode: null, title: '暂无敞口数据' },
  { read: 'flow/observations', mode: 'observed', title: '暂无观察流水数据' },
  { read: 'flow/verification', mode: 'verified', title: '暂无核验流水数据' },
])(
  'renders market_read_not_found from $read as a no-data state',
  async ({ read, mode, title }) => {
    const path = api + '/options/' + read;
    const { unexpected, fetch } = mount(
      mode ? '/options/flow' : '/options/exposure',
      (url) => {
        if (url.pathname !== path)
          throw new Error('Unexpected empty-state request');
        if (mode) {
          expect(url.searchParams.get('con_id')).toBe('9001');
          expect(url.searchParams.get('start')).toBe(time);
          expect(url.searchParams.get('end')).toBe(end);
        } else {
          expect(url.searchParams.get('underlying_id')).toBe('SPY.ARCA');
        }
        return failure(404, 'market_read_not_found');
      },
    );
    if (mode) {
      const user = userEvent.setup();
      await user.selectOptions(await screen.findByLabelText('流水类型'), mode);
      typeInput('流水合约 IBKR ConId', '9001');
      typeInput('开始时间（UTC）', '2026-11-19T13:30');
      typeInput('结束时间（UTC，不含）', '2026-11-19T14:00');
      await user.click(screen.getByRole('button', { name: '读取流水' }));
    }

    const empty = await screen.findByText(title);
    expect(empty).toBeVisible();
    expect(empty.closest('[role="status"]')).toBeVisible();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryByText(/待接入|读取失败/)).toBeNull();
    expect(
      fetch.mock.calls.map(([request]) => new URL(request.url).pathname),
    ).toEqual([api + '/me/capabilities', path]);
    expect(unexpected).toEqual([]);
  },
);

it('distinguishes a pending exposure feed from errors and missing results', async () => {
  const { unexpected } = mount('/options/exposure', (url) => {
    if (url.pathname === api + '/options/exposure')
      return failure(503, 'finance_contract_pending');
    throw new Error('Unexpected pending exposure request');
  });
  const pending = await screen.findByText('敞口待接入');
  expect(pending.closest('[role="status"]')).toBeVisible();
  expect(screen.queryByRole('alert')).toBeNull();
  expect(screen.queryByText('暂无敞口数据')).toBeNull();
  expect(screen.queryByText(/finance_contract_pending/)).toBeNull();
  expect(unexpected).toEqual([]);
});

it('continues to report a different exposure 404 as a read failure', async () => {
  const { unexpected } = mount('/options/exposure', (url) => {
    if (url.pathname === api + '/options/exposure')
      return failure(404, 'route_not_found');
    throw new Error('Unexpected failing exposure request');
  });
  const alert = await screen.findByRole('alert');
  expect(within(alert).getByText('敞口读取失败')).toBeVisible();
  expect(
    within(alert).getByText('未找到对应记录，请刷新状态后核对。'),
  ).toBeVisible();
  expect(within(alert).queryByText(/HTTP 404|route_not_found/)).toBeNull();
  expect(screen.queryByText('暂无敞口数据')).toBeNull();
  expect(unexpected).toEqual([]);
});

it.each(['flow', 'exposure'])(
  'replaces the former underlying and selected contract on %s',
  async (page) => {
    const user = userEvent.setup();
    mount(`/options/${page}?instrument=AAPL.XNAS&con_id=9001`, (url) => {
      expect(url.pathname).toBe(api + '/options/chain');
      expect(url.searchParams.get('underlying_con_id')).toBe('272093');
      return Response.json({
        access,
        as_of: time,
        discovery_complete: true,
        underlying_con_id: 272093,
        items: [
          { ...row, con_id: 9002, symbol: 'MSFT' },
          { ...row, con_id: 9003, symbol: 'UNKNOWN' },
        ],
        next_after_con_id: null,
      });
    });
    await user.click(await screen.findByRole('button', { name: 'MSFT' }));
    await user.click(screen.getByRole('button', { name: '读取期权链' }));
    await user.click(
      await screen.findByRole('button', { name: '选择流水合约 9002' }),
    );
    if (page === 'flow') {
      await user.click(
        screen.getByRole('button', { name: '展开统一流水汇总' }),
      );
      expect(screen.getByLabelText('汇总检索 ConId')).toHaveValue('9002');
      expect(screen.getByLabelText('汇总检索标的代号')).toHaveValue(
        'MSFT.XNAS',
      );
    } else {
      expect(
        screen.getByRole('link', { name: /查看该合约期权流水/ }),
      ).toHaveAttribute(
        'href',
        '/options/flow?con_id=9002&instrument=MSFT.XNAS',
      );
      await user.click(
        screen.getByRole('button', { name: '选择流水合约 9003' }),
      );
      expect(
        screen.getByRole('link', { name: /查看该合约期权流水/ }),
      ).toHaveAttribute('href', '/options/flow?con_id=9003');
    }
  },
);
