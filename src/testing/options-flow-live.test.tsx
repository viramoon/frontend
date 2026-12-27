import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeAll, expect, it, vi } from 'vitest';
import { AppRoutes } from '../app/routes/AppRoutes';
import type {
  OptionChainPage,
  OptionFlowObservation,
  OptionFlowStreamSnapshot,
  ProductPolicy,
} from '../api/generated/types.gen';

const api = '/api/v1';
const sse = api + '/options/flow/sse';
const snapshot = api + '/options/flow/snapshot';
const contract = 9001;
const time = '2026-11-19T13:30:00.000Z';
const access = {
  source: 'ibkr',
  product: 'opra',
  license: 'fixture.synthetic',
  display_live: true,
  record_local: false,
  derive_non_display: false,
  backup_personal_drive: false,
} satisfies ProductPolicy;

// Fixed synthetic contract/time. The ordinal varies timestamps and the
// trailing digit of the exact premium; these are never broker samples.
function clue(ordinal: number, conId = contract): OptionFlowObservation {
  return {
    budget: {
      phase: 'online',
      as_of: time,
      account_lines: 100,
      reserve_lines: 30,
      stock_lines: 9,
      hot_lines: 16,
      rotation_lines: 45,
      confirmed_options: 1,
      observed_options: 1,
      discovery_complete: true,
    },
    coverage: {
      access,
      con_id: conId,
      covered: [],
      uncovered: [{ start: '2026-11-19T13:29:59Z', end: time }],
      unknown: [],
    },
    clue: {
      con_id: conId,
      generation: '18446744073709551615',
      observed_at: `2026-11-19T13:30:0${ordinal}.000Z`,
      cohort: {
        underlying_con_id: 9000,
        expiry: '2026-11-19',
        session_segment: 0,
      },
      rule_version: 'synthetic-rule-v1',
      status: 'pending_verification',
      multiplier: '25',
      observation: {
        kind: 'volume_increase',
        evidence: {
          delta_contracts: '9007199254740993',
          estimated_premium: `1000000.00000000000000000${ordinal}`,
          earlier_cumulative_volume: { value: '1', received_at: time },
          later_cumulative_volume: {
            value: '9007199254740994',
            received_at: time,
          },
          comparison: {
            baseline_samples: 3,
            elapsed_millis: 1000,
            elevated: true,
            typical_rate: { contracts: '2', elapsed_millis: 1000 },
          },
        },
      },
    },
  };
}

const cursor = (key: string) => `synthetic+/${key}=opaque`;
const version = { schema_version: '1.0' };
function frame(event: string, data: object, id?: string) {
  return (
    `event: ${event}\r\n` +
    (id === undefined ? '' : `id: ${id}\r\n`) +
    `data: ${JSON.stringify({ ...version, ...data })}\r\n\r\n`
  );
}
const live = (id: string, conId = contract) =>
  frame('status', { state: 'live', con_id: conId }, id);
const observation = (id: string, seq: string, ordinal: number) =>
  frame('observation', { seq, access, observation: clue(ordinal) }, id);
const reset = frame('reset_required', {
  con_id: contract,
  snapshot,
  reason: 'cursor_unavailable',
});

function feed() {
  let controller!: ReadableStreamDefaultController<Uint8Array>;
  const cancel = vi.fn();
  const body = new ReadableStream<Uint8Array>({
    start: (stream) => {
      controller = stream;
    },
    cancel,
  });
  const encoder = new TextEncoder();
  return {
    response: new Response(body, {
      headers: { 'Content-Type': 'text/event-stream; charset=utf-8' },
    }),
    send: (...chunks: string[]) =>
      act(async () => {
        for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
      }),
    close: () => act(async () => controller.close()),
    cancel,
  };
}

const clients: QueryClient[] = [];
const requestErrors: unknown[] = [];
function mount(
  handle: (request: Request, url: URL) => Response | Promise<Response>,
  path = '/options/flow',
) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  clients.push(client);
  const calls: Request[] = [];
  vi.stubGlobal('fetch', async (request: Request) => {
    try {
      const url = new URL(request.url);
      expect(url.origin).toBe(location.origin);
      expect(request.method).toBe('GET');
      expect(request.credentials).toBe('same-origin');
      expect(request.cache).toBe('no-store');
      if (url.pathname === api + '/me/capabilities')
        return Response.json({
          subject: 'admin',
          products: ['restricted_market_data'],
        });
      calls.push(request);
      return await handle(request, url);
    } catch (error) {
      requestErrors.push(error);
      throw error;
    }
  });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <AppRoutes />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return calls;
}

function setContract(conId: number) {
  fireEvent.change(screen.getByLabelText('流水合约 IBKR ConId'), {
    target: { value: conId },
  });
}

function snapshotResponse(
  url: URL,
  id: string,
  items: OptionFlowObservation[],
) {
  return Response.json({
    cursor: id,
    snapshot: {
      access,
      as_of: time,
      con_id: contract,
      start: url.searchParams.get('start')!,
      end: url.searchParams.get('end')!,
      items,
      next_offset: null,
    },
  } satisfies OptionFlowStreamSnapshot);
}

function pendingResponse() {
  let resolve!: (value: Response) => void;
  const promise = new Promise<Response>((complete) => {
    resolve = complete;
  });
  return { promise, resolve };
}

async function subscribe(conId = contract) {
  const start = await screen.findByRole('button', { name: '订阅实时观察' });
  setContract(conId);
  fireEvent.click(start);
}

beforeAll(async () => {
  await import('../app/routes/OptionsMarketRoute');
});

afterEach(() => {
  cleanup();
  for (const client of clients.splice(0)) client.clear();
  vi.unstubAllGlobals();
  expect(requestErrors.splice(0)).toEqual([]);
});

it('pushes exact evidence, retains applied observations, and resumes by opaque ID without replay duplicates', async () => {
  const first = feed();
  const second = feed();
  let opens = 0;
  const baseline = cursor('baseline');
  const newest = cursor('published-later');
  const older = cursor('published-earlier');
  const calls = mount((request, url) => {
    expect(url.pathname).toBe(sse);
    expect(url.searchParams.toString()).toBe('con_id=9001');
    expect(request.headers.get('accept')).toBe('text/event-stream');
    expect(request.headers.get('Last-Event-ID')).toBe(opens ? newest : null);
    return (++opens === 1 ? first : second).response;
  });
  await subscribe();
  await waitFor(() => expect(calls).toHaveLength(1));
  const status = live(baseline);
  const cr = status.indexOf('\r') + 1;
  await first.send(
    status.slice(0, cr),
    status.slice(cr),
    ': heartbeat\r\n\r\n',
  );
  expect(await screen.findByText('暂无实时观察线索')).toBeVisible();
  expect(
    screen.getByText('正在接收实时观察').querySelector('.terminal-live-dot'),
  ).toHaveAttribute('aria-hidden', 'true');

  const newFrame = observation(newest, '18446744073709551613', 1);
  const oldFrame = observation(older, '18446744073709551612', 2);
  await first.send(newFrame + oldFrame + newFrame);
  const pushed = await screen.findAllByRole('row', {
    name: /累计放量.*待历史核验/,
  });
  expect(pushed).toHaveLength(2);
  expect(
    pushed.map((row) =>
      row.querySelector('.flow-cell-time time')?.getAttribute('datetime'),
    ),
  ).toEqual([clue(1).clue.observed_at, clue(2).clue.observed_at]);
  const pushedRow = within(
    screen.getByRole('row', { name: /13:30:01.*待历史核验/ }),
  );
  expect(
    pushedRow.getByRole('cell', {
      name: '1000000.000000000000000001 估计',
    }),
  ).toBeVisible();
  const disclose = pushedRow.getByRole('button', { name: '证据' });
  fireEvent.click(disclose);
  const evidence = within(
    document.getElementById(disclose.getAttribute('aria-controls')!)!,
  );
  expect(evidence.getByText(/实测累计量差 9007199254740993/)).toBeVisible();
  expect(
    evidence.getByText(/估计权利金额 1000000\.000000000000000001/),
  ).toBeVisible();
  expect(
    evidence.getByText(/来源 ibkr \/ opra · 许可 fixture\.synthetic/),
  ).toBeVisible();
  expect(evidence.getByText(/未订阅 1/)).toBeVisible();
  expect(screen.queryByText(/核验成交/)).toBeNull();

  await first.close();
  const disconnected = await screen.findByText(/观察流已断开，正在续传/);
  expect(disconnected).toBeVisible();
  expect(disconnected.querySelector('.terminal-live-dot')).toBeNull();
  expect(
    screen.getAllByRole('row', { name: /累计放量.*待历史核验/ }),
  ).toHaveLength(2);
  await waitFor(() => expect(calls).toHaveLength(2), { timeout: 3000 });
  expect(calls[1].headers.get('Last-Event-ID')).toBe(newest);
  await second.send(
    live(newest) +
      oldFrame +
      observation(cursor('following'), '18446744073709551615', 3),
  );
  expect(
    await screen.findByRole('row', { name: /13:30:03.*待历史核验/ }),
  ).toBeVisible();
  expect(
    screen.getAllByRole('row', { name: /累计放量.*待历史核验/ }),
  ).toHaveLength(3);
  expect(screen.getByText('正在接收实时观察')).toBeVisible();
});

it('discards the old view and stream on reset, then uses the same-contract REST snapshot and its cursor', async () => {
  const first = feed();
  const second = feed();
  const acquired = cursor('snapshot');
  const pending = pendingResponse();
  let opens = 0;
  const calls = mount((_request, url) => {
    if (url.pathname === sse) return (++opens === 1 ? first : second).response;
    expect(url.pathname).toBe(snapshot);
    expect(url.searchParams.get('con_id')).toBe(String(contract));
    expect(url.searchParams.get('start')).toBe('1970-01-01T00:00:00Z');
    expect(url.searchParams.get('end')).toBe('9999-12-31T23:59:59Z');
    return pending.promise;
  });
  await subscribe();
  await waitFor(() => expect(calls).toHaveLength(1));
  await first.send(
    live(cursor('base')) + observation(cursor('obsolete'), '4', 1),
  );
  expect(
    await screen.findByRole('row', { name: /13:30:01.*待历史核验/ }),
  ).toBeVisible();
  await first.send(reset + observation(cursor('late-old-frame'), '5', 2));
  expect(await screen.findByText(/观察流已重置/)).toBeVisible();
  expect(screen.queryByText(/累计放量/)).toBeNull();
  await waitFor(() => expect(calls).toHaveLength(2));
  expect(calls[0].signal.aborted).toBe(true);
  expect(first.cancel).toHaveBeenCalledOnce();
  expect(opens).toBe(1);

  const recoveryUrl = new URL(calls[1].url);
  await act(async () =>
    pending.resolve(snapshotResponse(recoveryUrl, acquired, [clue(3)])),
  );
  expect(
    await screen.findByRole('row', { name: /13:30:03.*待历史核验/ }),
  ).toBeVisible();
  await waitFor(() => expect(calls).toHaveLength(3));
  expect(calls[2].headers.get('Last-Event-ID')).toBe(acquired);
  await second.send(live(acquired) + observation(cursor('fresh'), '7', 4));
  expect(
    await screen.findByRole('row', { name: /13:30:04.*待历史核验/ }),
  ).toBeVisible();
  expect(screen.getAllByText(/累计放量/)).toHaveLength(2);
});

it('restores the newest publication first even when its evidence has an earlier timestamp', async () => {
  const first = feed();
  const second = feed();
  const acquired = cursor('snapshot');
  let opens = 0;
  const calls = mount((_request, url) => {
    if (url.pathname === sse) return (++opens === 1 ? first : second).response;
    expect(url.pathname).toBe(snapshot);
    return snapshotResponse(url, acquired, [clue(3), clue(1)]);
  });
  await subscribe();
  await waitFor(() => expect(calls).toHaveLength(1));
  await first.send(reset);
  await waitFor(() => expect(calls).toHaveLength(3));
  await second.send(live(acquired) + observation(cursor('fresh'), '42', 2));
  const table = await screen.findByRole('table', { name: '实时观察流水' });
  const times = Array.from(
    table.querySelectorAll('.flow-cell-time time'),
    (time) => time.getAttribute('datetime'),
  );
  expect(times).toEqual(
    [2, 1, 3].map((ordinal) => clue(ordinal).clue.observed_at),
  );
});

it('keeps only the latest 100 publications without resurrecting evicted observations on replay', async () => {
  const first = feed();
  const second = feed();
  let opens = 0;
  const calls = mount((_request, url) => {
    expect(url.pathname).toBe(sse);
    return (++opens === 1 ? first : second).response;
  });
  await subscribe();
  await waitFor(() => expect(calls).toHaveLength(1));
  const firstFrame = observation(cursor('1'), '1', 1);
  const following = Array.from({ length: 100 }, (_, index) => {
    const seq = String(index + 2);
    return observation(cursor(seq), seq, 2);
  });
  await first.send(live(cursor('base')) + firstFrame + following.join(''));
  const table = await screen.findByRole('table', { name: '实时观察流水' });
  expect(table.querySelectorAll('.flow-cell-time time')).toHaveLength(100);
  expect(screen.getByText(/当前显示最近 100 条观察/)).toBeVisible();
  expect(within(table).queryByText(/13:30:01/)).toBeNull();
  await first.close();
  await waitFor(() => expect(calls).toHaveLength(2), { timeout: 3000 });
  expect(calls[1].headers.get('Last-Event-ID')).toBe(cursor('101'));
  await second.send(
    live(cursor('101')) + firstFrame + observation(cursor('102'), '102', 3),
  );
  expect(table.querySelectorAll('.flow-cell-time time')).toHaveLength(100);
  expect(within(table).queryByText(/13:30:01/)).toBeNull();
  expect(table.querySelector('.flow-cell-time time')).toHaveAttribute(
    'datetime',
    clue(3).clue.observed_at,
  );
});

it('retries a failed recovery snapshot before subscribing and accepts an empty snapshot', async () => {
  const first = feed();
  const second = feed();
  const recovered = cursor('empty-snapshot');
  let opens = 0;
  let reads = 0;
  const calls = mount((request, url) => {
    if (url.pathname === sse) {
      if (++opens === 1) return first.response;
      expect(request.headers.get('Last-Event-ID')).toBe(recovered);
      return second.response;
    }
    expect(url.pathname).toBe(snapshot);
    return ++reads === 1
      ? Response.json(
          { error: { code: 'finance_unavailable' } },
          { status: 503 },
        )
      : snapshotResponse(url, recovered, []);
  });
  await subscribe();
  await waitFor(() => expect(calls).toHaveLength(1));
  await first.send(
    live(cursor('initial')) + observation(cursor('obsolete'), '1', 1),
  );
  expect(await screen.findByText(/累计放量/)).toBeVisible();
  await first.send(reset);
  expect(await screen.findByText(/实时观察上游不可用/)).toBeVisible();
  expect(screen.queryByText(/累计放量/)).toBeNull();
  expect(screen.queryByText('暂无实时观察线索')).toBeNull();
  await waitFor(() => expect(calls).toHaveLength(4), { timeout: 3000 });
  expect(calls.map((call) => new URL(call.url).pathname)).toEqual([
    sse,
    snapshot,
    snapshot,
    sse,
  ]);
  await second.send(live(recovered));
  expect(await screen.findByText('暂无实时观察线索')).toBeVisible();
});

it.each([
  [401, 'authentication_required', '无权查看实时观察'],
  [403, 'market_display_denied', '无权查看实时观察'],
  [503, 'finance_contract_pending', '实时观察待接入'],
])(
  'keeps option flow HTTP %i %s distinct from an empty feed',
  async (status, code, label) => {
    const calls = mount((_request, url) => {
      expect(url.pathname).toBe(sse);
      return Response.json({ error: { code } }, { status });
    });
    await subscribe();
    expect(await screen.findByText(label)).toBeVisible();
    expect(screen.queryByText('暂无实时观察线索')).toBeNull();
    expect(calls).toHaveLength(1);
  },
);

it('shows a 502 as unavailable and retries the same real-time observation', async () => {
  const resumed = feed();
  let attempts = 0;
  const calls = mount((request, url) => {
    expect(url.pathname).toBe(sse);
    expect(url.searchParams.toString()).toBe('con_id=9001');
    expect(request.headers.get('Last-Event-ID')).toBeNull();
    return ++attempts === 1
      ? Response.json(
          { error: { code: 'finance_response_error' } },
          { status: 502 },
        )
      : resumed.response;
  });

  await subscribe();
  expect(await screen.findByText('实时观察上游不可用，等待重试')).toBeVisible();
  expect(screen.queryByText('暂无实时观察线索')).toBeNull();
  await waitFor(() => expect(calls).toHaveLength(2), { timeout: 3000 });

  await resumed.send(live(cursor('retry-baseline')));
  expect(await screen.findByText('暂无实时观察线索')).toBeVisible();
  expect(calls).toHaveLength(2);
});

it('shows a disabled producer as pending and releases the open stream', async () => {
  const disabled = feed();
  const calls = mount(() => disabled.response);
  await subscribe();
  await waitFor(() => expect(calls).toHaveLength(1));
  await disabled.send(frame('status', { state: 'disabled', con_id: contract }));
  expect(await screen.findByText('实时观察待接入')).toBeVisible();
  expect(screen.queryByText('暂无实时观察线索')).toBeNull();
  await waitFor(() => expect(disabled.cancel).toHaveBeenCalledOnce());
  expect(calls[0].signal.aborted).toBe(true);
});

it('clears restricted observations when reauthorization rejects a resumed connection', async () => {
  const first = feed();
  const applied = cursor('applied');
  const calls = mount((request) => {
    if (!request.headers.has('Last-Event-ID')) return first.response;
    expect(request.headers.get('Last-Event-ID')).toBe(applied);
    return Response.json(
      { error: { code: 'authentication_required' } },
      { status: 401 },
    );
  });
  await subscribe();
  await waitFor(() => expect(calls).toHaveLength(1));
  await first.send(live(cursor('base')) + observation(applied, '1', 1));
  expect(await screen.findByText(/累计放量/)).toBeVisible();
  await first.close();
  await waitFor(
    () => expect(screen.getByText('无权查看实时观察')).toBeVisible(),
    { timeout: 3000 },
  );
  expect(screen.queryByText(/累计放量/)).toBeNull();
  expect(calls).toHaveLength(2);
});

it('stops on contract change, explicit stop, and route navigation', async () => {
  const streams = [feed(), feed(), feed()];
  let opens = 0;
  const calls = mount((_request, url) => {
    if (url.pathname === api + '/options/exposure')
      return Response.json(
        { error: { code: 'market_read_not_found' } },
        { status: 404 },
      );
    expect(url.pathname).toBe(sse);
    return streams[opens++].response;
  });
  await subscribe();
  await waitFor(() => expect(calls).toHaveLength(1));
  await streams[0].send(
    live(cursor('base')) + observation(cursor('first'), '1', 1),
  );
  expect(await screen.findByText(/累计放量/)).toBeVisible();
  setContract(9002);
  expect(screen.queryByRole('region', { name: /实时观察 · 合约/ })).toBeNull();
  await waitFor(() => expect(streams[0].cancel).toHaveBeenCalledOnce());
  await subscribe(9002);
  await waitFor(() => expect(calls).toHaveLength(2));
  expect(new URL(calls[1].url).searchParams.get('con_id')).toBe('9002');
  expect(calls[1].headers.has('Last-Event-ID')).toBe(false);
  await streams[1].send(live(cursor('second-base'), 9002));
  const panel = screen.getByRole('region', { name: '实时观察 · 合约 9002' });
  expect(await within(panel).findByText('暂无实时观察线索')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: '停止实时观察' }));
  await waitFor(() => expect(streams[1].cancel).toHaveBeenCalledOnce());

  await subscribe(9002);
  await waitFor(() => expect(calls).toHaveLength(3));
  await streams[2].send(live(cursor('third-base'), 9002));
  expect(await screen.findByText('正在接收实时观察')).toBeVisible();
  const nav = within(screen.getByRole('navigation', { name: '主导航' }));
  fireEvent.click(nav.getByRole('button', { name: '期权与组合风控' }));
  fireEvent.click(nav.getByRole('link', { name: '期权敞口' }));
  await waitFor(() => expect(streams[2].cancel).toHaveBeenCalledOnce());
  expect(calls.slice(0, 3).every(({ signal }) => signal.aborted)).toBe(true);
});

it('reselects the original chain row after a manual contract subscription', async () => {
  const manualStream = feed();
  const chainStream = feed();
  const manualContract = 9002;
  const calls = mount((_request, url) => {
    if (url.pathname === api + '/options/chain') {
      expect(url.searchParams.get('underlying_con_id')).toBe('9000');
      return Response.json({
        access,
        as_of: time,
        underlying_con_id: 9000,
        discovery_complete: true,
        next_after_con_id: null,
        items: [
          {
            con_id: contract,
            symbol: 'SYN',
            expiry: '2026-11-19',
            right: 'call',
            strike: '123.0000000000001',
            multiplier: '25',
          },
        ],
      } satisfies OptionChainPage);
    }
    expect(url.pathname).toBe(sse);
    return url.searchParams.get('con_id') === String(manualContract)
      ? manualStream.response
      : chainStream.response;
  });
  fireEvent.change(await screen.findByLabelText('标的 IBKR ConId'), {
    target: { value: 9000 },
  });
  fireEvent.click(screen.getByRole('button', { name: '读取期权链' }));
  const chainRow = await screen.findByRole('button', {
    name: '选择流水合约 9001',
  });
  fireEvent.click(chainRow);
  expect(screen.getByLabelText('流水合约 IBKR ConId')).toHaveValue(contract);

  await subscribe(manualContract);
  await waitFor(() => expect(calls).toHaveLength(2));
  const manualRequest = calls[1];
  expect(new URL(manualRequest.url).searchParams.get('con_id')).toBe('9002');
  await manualStream.send(
    live(cursor('manual-base'), manualContract) +
      frame(
        'observation',
        { seq: '1', access, observation: clue(1, manualContract) },
        cursor('manual-observation'),
      ),
  );
  expect(
    await screen.findByRole('row', { name: /13:30:01.*待历史核验/ }),
  ).toBeVisible();

  fireEvent.click(chainRow);
  expect(screen.getByLabelText('流水合约 IBKR ConId')).toHaveValue(contract);
  expect(
    screen.queryByRole('region', { name: '实时观察 · 合约 9002' }),
  ).toBeNull();
  expect(
    screen.queryByRole('row', { name: /13:30:01.*待历史核验/ }),
  ).toBeNull();
  expect(manualRequest.signal.aborted).toBe(true);
  await waitFor(() => expect(manualStream.cancel).toHaveBeenCalledOnce());
  expect(calls).toHaveLength(2);

  fireEvent.click(screen.getByRole('button', { name: '订阅实时观察' }));
  await waitFor(() => expect(calls).toHaveLength(3));
  const chainRequest = calls[2];
  expect(new URL(chainRequest.url).searchParams.get('con_id')).toBe('9001');
  expect(chainRequest.headers.has('Last-Event-ID')).toBe(false);
  await chainStream.send(
    live(cursor('chain-base')) + observation(cursor('chain-clue'), '1', 2),
  );
  expect(
    await screen.findByRole('row', { name: /13:30:02.*待历史核验/ }),
  ).toBeVisible();

  fireEvent.click(chainRow);
  expect(
    screen.getByRole('row', { name: /13:30:02.*待历史核验/ }),
  ).toBeVisible();
  expect(chainRequest.signal.aborted).toBe(false);
  expect(calls).toHaveLength(3);
});

it('cancels a pending snapshot and ignores a late result after explicit stop', async () => {
  const first = feed();
  const pending = pendingResponse();
  const calls = mount((_request, url) => {
    if (url.pathname === sse) return first.response;
    expect(url.pathname).toBe(snapshot);
    return pending.promise;
  });
  await subscribe();
  await waitFor(() => expect(calls).toHaveLength(1));
  await first.send(reset);
  await waitFor(() => expect(calls).toHaveLength(2));
  fireEvent.click(screen.getByRole('button', { name: '停止实时观察' }));
  expect(calls[1].signal.aborted).toBe(true);
  await act(async () =>
    pending.resolve(
      snapshotResponse(new URL(calls[1].url), cursor('late'), [clue(1)]),
    ),
  );
  expect(calls).toHaveLength(2);
  expect(screen.queryByText(/累计放量/)).toBeNull();
});

it('keeps explicit replay entirely local without a live subscribe action', async () => {
  const calls = mount(() => {
    throw new Error('Replay requested a web endpoint');
  }, '/options/flow?market=replay');
  expect(
    await screen.findByText('Fixture · 示例数据', { exact: false }),
  ).toBeVisible();
  expect(screen.queryByRole('button', { name: '订阅实时观察' })).toBeNull();
  expect(calls).toHaveLength(0);
});

it('keeps the expanded record linked to the same evidence when a newer publication arrives', async () => {
  const stream = feed();
  const calls = mount(() => stream.response);
  await subscribe();
  await waitFor(() => expect(calls).toHaveLength(1));
  await stream.send(
    live(cursor('initial')) + observation(cursor('original'), '9', 1),
  );
  const table = await screen.findByRole('table', { name: '实时观察流水' });
  const button = within(table).getByRole('button', { name: '证据' });
  fireEvent.click(button);
  const target = button.getAttribute('aria-controls')!;
  const evidence = document.getElementById(target)!;
  expect(evidence).toHaveTextContent('1000000.000000000000000001');
  await stream.send(observation(cursor('newer'), '10', 2));
  expect(button).toHaveAttribute('aria-controls', target);
  expect(document.getElementById(target)).toBe(evidence);
  expect(evidence).toHaveTextContent('1000000.000000000000000001');
  expect(button).toHaveAttribute('aria-expanded', 'true');
});

it('rejects a malformed recovery page and does not subscribe using its cursor', async () => {
  const first = feed();
  const hold = pendingResponse();
  const calls = mount((_, url) => {
    if (url.pathname === sse) return first.response;
    const item = clue(1);
    Object.assign(item.clue, { generation: '18446744073709551616' });
    if (calls.length > 2) return hold.promise;
    return snapshotResponse(url, cursor('bad'), [item]);
  });
  await subscribe();
  await waitFor(() => expect(calls).toHaveLength(1));
  await first.send(reset);
  expect(await screen.findByText(/实时观察上游不可用/)).toBeVisible();
  expect(screen.queryByText(/累计放量/)).toBeNull();
  await waitFor(() => expect(calls.length).toBeGreaterThanOrEqual(3), {
    timeout: 3000,
  });
  expect(new URL(calls[2].url).pathname).toBe(snapshot);
  expect(calls[2].headers.get('Last-Event-ID')).toBeNull();
});

it('handles an unfinished forbidden recovery response without another connection attempt', async () => {
  const first = feed();
  const cancel = vi.fn();
  const calls = mount((_, url) => {
    if (url.pathname === sse) return first.response;
    return new Response(new ReadableStream({ cancel }), { status: 403 });
  });
  await subscribe();
  await waitFor(() => expect(calls).toHaveLength(1));
  await first.send(reset);
  expect(await screen.findByText('无权查看实时观察')).toBeVisible();
  expect(cancel).toHaveBeenCalledOnce();
  expect(calls).toHaveLength(2);
});

it.each(['valid', 'forbidden', 'stopped'] as const)(
  'keeps the last snapshot failure visible during an immediate retry until %s',
  async (result) => {
    const first = feed();
    const second = feed();
    const hold = pendingResponse();
    const recovered = cursor('validated');
    let opens = 0;
    let reads = 0;
    const calls = mount((_, url) => {
      if (url.pathname === sse)
        return ++opens === 1 ? first.response : second.response;
      expect(url.pathname).toBe(snapshot);
      if (++reads > 1) return hold.promise;
      const invalid = clue(1);
      Object.assign(invalid.clue, { generation: '18446744073709551616' });
      return snapshotResponse(url, cursor('untrusted'), [invalid]);
    });
    await subscribe();
    await waitFor(() => expect(calls).toHaveLength(1));
    vi.spyOn(Math, 'random').mockReturnValue(0);
    await first.send(reset);
    await waitFor(() => expect(calls).toHaveLength(3));
    expect(opens).toBe(1);
    expect(reads).toBe(2);
    expect(calls[2].headers.get('Last-Event-ID')).toBeNull();
    expect(screen.queryByText(/累计放量/)).toBeNull();
    const warning =
      await screen.findByText('实时观察上游不可用，正在重试恢复快照');
    expect(warning).toHaveAttribute('role', 'alert');

    if (result === 'stopped') {
      fireEvent.click(screen.getByRole('button', { name: '停止实时观察' }));
      expect(calls[2].signal.aborted).toBe(true);
    }
    await act(async () =>
      hold.resolve(
        result === 'forbidden'
          ? new Response(null, { status: 403 })
          : snapshotResponse(new URL(calls[2].url), recovered, [clue(3)]),
      ),
    );
    expect(screen.queryByText(/正在重试恢复快照/)).toBeNull();
    if (result === 'valid') {
      await waitFor(() => expect(calls).toHaveLength(4));
      expect(screen.getByText(/快照已恢复，正在确认实时连接/)).toHaveAttribute(
        'role',
        'status',
      );
      expect(screen.queryByText('正在接收实时观察')).toBeNull();
      expect(calls[3].headers.get('Last-Event-ID')).toBe(recovered);
      await second.send(live(recovered));
      expect(await screen.findByText('正在接收实时观察')).toBeVisible();
      expect(await screen.findByText(/累计放量/)).toBeVisible();
    } else {
      expect(calls).toHaveLength(3);
      expect(screen.queryByText(/累计放量/)).toBeNull();
      if (result === 'forbidden')
        expect(await screen.findByText('无权查看实时观察')).toBeVisible();
    }
    expect(screen.queryByText(/实时观察上游不可用/)).toBeNull();
  },
);
