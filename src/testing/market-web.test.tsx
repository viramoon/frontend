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
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import webOpenApi from '../../openapi/web.openapi.json?raw';
import apiDocs from '../api/README.md?raw';
import type {
  BookSnapshot,
  ErrorBody,
  Event,
  MarketInstrumentsResponse,
  MarketSubscriptionBudgetResponse,
  MarketWatermarks,
  WalRecord,
} from '../api/generated/types.gen';
import { createWebMarketAdapter } from '../api/market';
import { sameChartAccess } from '../api/market/bars';
import { readBook } from '../api/market/quotes';
import {
  readPartitionCatalog,
  readPartitionRecords,
} from '../api/market/partitions';
import { readWindow } from '../api/market/wal';
import { marketTracks, type Track } from '../api/marketWebModel';
import { foldBook, level } from '../api/marketWebModel';
import { MarketTerminal } from '../features/market/MarketTerminal';
import { AppRoutes } from '../app/routes/AppRoutes';

const instrument = 'SYNTH.XNAS';
const source = 'synthetic';
const product = 'test-equity';
const license = 'synthetic-display';
const price = '100.123456789012345678';
const size = '0.000000000000000001';
const snapshot: BookSnapshot = {
  bids: [{ price, quantity: size }],
  asks: [{ price: '101.00', quantity: '3.000' }],
};
const asOf = '2026-11-21T12:00:00Z';
const epoch = '9007199254740993';
const access = {
  source,
  product,
  license,
  display_live: true,
  record_local: true,
  derive_non_display: false,
  backup_personal_drive: false,
};
const budgetPath = '/api/v1/market/subscriptions/budget';
// Hand-picked synthetic counts, distinct from the replay allocation and Web slots.
const brokerBudget = {
  access,
  as_of: asOf,
  account_lines: 123,
  reserve_lines: 19,
  stock_lines: 7,
  hot_lines: 13,
  rotation_lines: 28,
  phase: 'online',
  confirmed_options: 35,
  observed_options: 28,
  discovery_complete: true,
} satisfies MarketSubscriptionBudgetResponse;

function nanos(iso: string) {
  return (BigInt(Date.parse(iso)) * 1_000_000n).toString();
}

// A fixed clock and literals generate each mock WAL row. No provider samples are used.
function row(
  position: number,
  date: string,
  channel: string,
  value:
    | Pick<Extract<Event, { kind: 'snapshot' }>, 'kind' | 'payload'>
    | Pick<Extract<Event, { kind: 'status' }>, 'kind' | 'payload'>
    | Pick<Extract<Event, { kind: 'delta' }>, 'kind' | 'payload'>
    | Pick<Extract<Event, { kind: 'trade' }>, 'kind' | 'payload'>
    | Pick<Extract<Event, { kind: 'bar_closed' }>, 'kind' | 'payload'>,
  clocks?: { receive: string; available: string },
): WalRecord {
  const time = nanos(date);
  return {
    position: String(position),
    generation: '1',
    event: {
      ...value,
      schema_version: '1.0',
      channel,
      source,
      product,
      license,
      instrument_id: instrument,
      asset_kind: 'stock',
      venue: 'XNAS',
      epoch,
      seq: (BigInt(epoch) + BigInt(position)).toString(),
      cursor: 'synthetic-' + position,
      revision: '0',
      exchange_ts: time,
      receive_ts: clocks ? nanos(clocks.receive) : time,
      first_available_ts: clocks ? nanos(clocks.available) : time,
    },
  };
}

const rows = [
  row(1, '2026-11-15T12:00:00Z', 'book', {
    kind: 'snapshot',
    payload: snapshot,
  }),
  row(2, '2026-11-17T12:00:00Z', 'trades', {
    kind: 'trade',
    payload: { price, quantity: size, side: 'unknown' },
  }),
  row(3, '2026-11-20T10:00:00Z', 'bars-1h', {
    kind: 'bar_closed',
    payload: {
      open_ts: nanos('2026-11-20T09:00:00Z'),
      open: price,
      high: '102',
      low: '99',
      close: price,
      volume: size,
    },
  }),
  row(4, '2026-11-20T12:00:00Z', 'book', {
    kind: 'snapshot',
    payload: snapshot,
  }),
  row(5, '2026-11-21T12:00:00Z', 'trades', {
    kind: 'trade',
    payload: { price, quantity: size, side: 'unknown' },
  }),
];

it('rejects a zero-size quoted level outside a delta', () => {
  expect(() => level({ price, quantity: '0.000' })).toThrow();
});

it('keeps both copies of a conflicting baseline in a cross-page replay', async () => {
  const first = row(1, asOf, 'book', { kind: 'snapshot', payload: snapshot });
  const conflict = row(1, asOf, 'book', {
    kind: 'snapshot',
    payload: { ...snapshot, asks: [] },
  });
  const last: WalRecord = {
    ...first,
    position: '130',
    event: {
      ...first.event,
      schema_version: '1.0',
      kind: 'delta',
      seq: (BigInt(first.event.seq) + 1n).toString(),
      payload: { updates: [{ side: 'bid', price, quantity: '2' }] },
    },
  };
  const { event } = await readBook(
    {
      kind: 'book',
      partition: {
        source,
        product,
        channel: 'book',
        instrument_id: instrument,
      },
      window: {
        records: [first, { ...conflict, position: '2' }, last],
        policy: access,
        observedAt: asOf,
        durable: last.position,
      },
    },
    undefined,
    undefined,
    new AbortController().signal,
  );
  expect(event).toBeUndefined();
});

it('distinguishes a repeated snapshot from a conflicting position during historical replay', () => {
  const first = row(1, asOf, 'book', { kind: 'snapshot', payload: snapshot });
  const repeated = {
    ...first,
    position: '2',
    event: { ...first.event, receive_ts: nanos('2026-11-21T12:00:01Z') },
  };
  expect(foldBook([first, repeated])).toMatchObject({
    kind: 'snapshot',
    bids: snapshot.bids,
  });
  const conflicting = row(1, asOf, 'book', {
    kind: 'snapshot',
    payload: { ...snapshot, bids: [{ price, quantity: '8.00' }] },
  });
  expect(foldBook([first, { ...conflicting, position: '2' }])).toBeUndefined();
  const later = row(3, asOf, 'book', { kind: 'snapshot', payload: snapshot });
  expect(
    foldBook([first, { ...conflicting, position: '2' }, later]),
  ).toMatchObject({
    kind: 'snapshot',
    seq: BigInt(later.event.seq),
  });
});

it.each(['degraded', 'disconnected'] as const)(
  'requires a fresh snapshot after a %s status during historical replay',
  (state) => {
    const first = row(1, asOf, 'book', { kind: 'snapshot', payload: snapshot });
    const lost = row(2, asOf, 'book', { kind: 'status', payload: { state } });
    const connected = row(3, asOf, 'book', {
      kind: 'status',
      payload: { state: 'connected' },
    });
    const update = row(4, asOf, 'book', {
      kind: 'delta',
      payload: { updates: [{ side: 'bid', price, quantity: '2' }] },
    });
    const fresh = row(5, asOf, 'book', {
      kind: 'snapshot',
      payload: { bids: [], asks: snapshot.asks },
    });
    expect(foldBook([first, lost])).toBeUndefined();
    expect(foldBook([first, lost, connected])).toBeUndefined();
    expect(foldBook([first, lost, connected, update])).toBeUndefined();
    expect(foldBook([first, lost, connected, update, fresh])).toMatchObject({
      kind: 'snapshot',
      seq: BigInt(fresh.event.seq),
      bids: [],
      asks: snapshot.asks,
    });
  },
);

const coverage = {
  after: '0',
  through: '5',
  durable_through: '5',
  next_after: null,
  scanned_records: 5,
};
const metadata = { as_of: asOf, access, instrument_id: instrument, coverage };

class MockSocket {
  static opened: MockSocket[] = [];
  sent: unknown[] = [];
  closed = false;
  onopen?: () => void;
  onclose?: () => void;
  onmessage?: (event: { data: string }) => void;

  constructor(readonly url: URL) {
    MockSocket.opened.push(this);
  }
  send(message: string) {
    this.sent.push(JSON.parse(message));
  }
  close() {
    this.closed = true;
  }
  frame(value: unknown) {
    this.onmessage?.({ data: JSON.stringify(value) });
  }
}

class MockEvents extends EventTarget {
  static opened: MockEvents[] = [];
  closed = false;
  constructor(readonly url: string) {
    super();
    MockEvents.opened.push(this);
  }
  close() {
    this.closed = true;
  }
  frame(type: string, value: unknown) {
    this.dispatchEvent(new MessageEvent(type, { data: JSON.stringify(value) }));
  }
}

type Call = { path: string; query: URLSearchParams; request: Request };

function mockWeb(
  admin = true,
  perpetual = false,
  wal = rows,
  readBudget: () => Response | Promise<Response> = () =>
    Response.json({}, { status: 503 }),
  readCatalog?: () => Response,
  {
    pageCaps = {},
    indexed = false,
    durablePosition,
  }: {
    pageCaps?: Record<string, number>;
    indexed?: boolean;
    durablePosition?: string;
  } = {},
) {
  let ids: string[] = [];
  let revision = 3;
  const namedGroups = new Map<
    string,
    { revision: number; instrument_ids: string[] }
  >();
  let focus: string | null = null;
  const forwardDemand = vi.fn<() => Response | undefined>();
  const calls: Call[] = [];
  const unexpected: string[] = [];
  const perpetualId = 'SYNTH-USD-PERP.SYNTHETIC';
  const derivative: WalRecord = {
    ...rows[4],
    position: '6',
    event: {
      ...rows[4].event,
      instrument_id: perpetualId,
      asset_kind: 'perpetual',
      venue: 'SYNTHETIC',
      channel: 'perpetual_context',
      schema_version: '2.0',
      revision: '0',
      kind: 'perpetual_context',
      payload: {
        mark_price: price,
        funding_rate: '0.000000001',
        open_interest: '12.0001',
      },
    },
  };
  // W6 WAL pages can carry split perpetual events alongside the combined
  // context that W2a still returns from /market/derivatives.
  const records: WalRecord[] = perpetual
    ? [
        ...wal,
        derivative,
        {
          ...derivative,
          position: '7',
          event: {
            ...derivative.event,
            channel: 'funding_rate',
            kind: 'funding_rate',
            payload: { rate: '-0.000000002', next_funding_ts: null },
          },
        },
        {
          ...derivative,
          position: '8',
          event: {
            ...derivative.event,
            channel: 'open_interest',
            kind: 'open_interest',
            payload: { quantity: '12.000000000000000001' },
          },
        },
      ]
    : wal;
  const durable = durablePosition ?? String(records.length);
  async function mock(request: Request) {
    const url = new URL(request.url);
    const path = url.pathname;
    function page(max: number, fromBeginning = false) {
      const through = Number(url.searchParams.get('through') ?? durable);
      const limit = Number(url.searchParams.get('limit') ?? max);
      const after = Number(
        url.searchParams.get('after') ??
          (fromBeginning ? 0 : Math.max(0, through - limit)),
      );
      const end = Math.min(
        through,
        after + Math.min(limit, pageCaps[path] ?? limit),
      );
      return {
        records: records.slice(after, end),
        coverage: {
          after: String(after),
          through: String(through),
          durable_through: durable,
          next_after: end < through ? String(end) : null,
          scanned_records: end - after,
        },
      };
    }
    calls.push({ path, query: url.searchParams, request });
    if (url.origin !== window.location.origin)
      throw new Error('External mock request');
    switch (path) {
      case '/api/v1/me/capabilities':
        return Response.json(
          admin
            ? {
                subject: 'admin',
                products: ['restricted_market_data'],
                csrf_token: 'fixture-csrf',
              }
            : { subject: 'anonymous', products: ['market_status'] },
        );
      case '/api/v1/system/status':
        return Response.json({}, { status: 503 });
      case '/api/v1/backtests/sample':
        return Response.json({}, { status: 404 });
      case '/api/v1/market/calendar':
        return Response.json({ events: [], coverage: [] });
      case '/api/v1/market/calendar/external':
        return Response.json({
          status: 'disconnected',
          events: [],
          budget_exhausted: false,
        });
      case '/api/v1/market/products':
        return Response.json({ as_of: asOf, items: [access] });
      case '/api/v1/market/projection/market-partitions': {
        if (!indexed) return Response.json({}, { status: 404 });
        const byPartition = new Map<string, WalRecord[]>();
        for (const record of records) {
          const { instrument_id, channel } = record.event;
          const key = [instrument_id, channel].join('/');
          const entries = byPartition.get(key) ?? [];
          entries.push(record);
          byPartition.set(key, entries);
        }
        const items = [...byPartition.entries()]
          .sort(([left], [right]) => left.localeCompare(right))
          .map(([, entries]) => {
            const { instrument_id, channel, asset_kind, venue } =
              entries[0].event;
            const availability = entries
              .map(({ event }) => event.first_available_ts)
              .sort();
            return {
              instrument_id,
              channel,
              asset_kind,
              venue,
              kinds: [...new Set(entries.map(({ event }) => event.kind))],
              first_available_ts: availability[0],
              last_available_ts: availability.at(-1),
              latest_position: entries.at(-1)?.position,
              latest_snapshot_position:
                entries
                  .slice()
                  .reverse()
                  .find(({ event }) => event.kind === 'snapshot')?.position ??
                null,
            };
          });
        return Response.json({
          access,
          as_of: asOf,
          projected_through: durable,
          items,
          next_after: null,
        });
      }
      case '/api/v1/market/projection/market-partition-records': {
        const through = url.searchParams.get('through') ?? durable;
        const before = url.searchParams.get('before');
        const from = url.searchParams.get('from_ns');
        const until = url.searchParams.get('until_ns');
        const available = url.searchParams.get('until_available_ns');
        const limit = Number(url.searchParams.get('limit') ?? 128);
        const found = records.filter(({ position, event }) => {
          const time =
            event.kind === 'bar_closed'
              ? event.payload.open_ts
              : (event.exchange_ts ?? event.receive_ts);
          return (
            event.instrument_id === url.searchParams.get('instrument_id') &&
            event.channel === url.searchParams.get('channel') &&
            BigInt(position) <= BigInt(through) &&
            (!before || BigInt(position) < BigInt(before)) &&
            (!from || BigInt(time) >= BigInt(from)) &&
            (!until || BigInt(time) < BigInt(until)) &&
            (!available || BigInt(event.first_available_ts) < BigInt(available))
          );
        });
        const page = found.slice(-limit);
        return Response.json({
          access,
          as_of: asOf,
          through,
          projected_through: durable,
          records: page,
          next_before: found.length > page.length ? page[0].position : null,
        });
      }
      case '/api/v1/market/instruments':
        return (
          readCatalog?.() ??
          Response.json({
            state: 'ready',
            source,
            items: [{ instrument, stale: false }],
          })
        );
      case '/api/v1/market/watermarks':
        return Response.json({
          access,
          as_of: asOf,
          watermarks: {
            local_durable: durable,
            projected: durable,
            remote_verified: null,
            source_latest: null,
          },
        } satisfies MarketWatermarks);
      case '/api/v1/market/wal': {
        const raw = page(512, true);
        return Response.json({
          access,
          as_of: asOf,
          through: raw.coverage.through,
          durable_through: durable,
          next_after: raw.coverage.next_after,
          records: raw.records,
        });
      }
      case '/api/v1/market/derivatives':
        return Response.json({
          ...metadata,
          instrument_id: perpetualId,
          records: [derivative],
        });
      case '/api/v1/market/quotes':
      case '/api/v1/market/book': {
        const cutoff = url.searchParams.get('as_of');
        const scanned = page(128);
        const found = scanned.records
          .slice()
          .reverse()
          .find(
            ({ event }) =>
              event.kind === 'snapshot' &&
              event.channel === url.searchParams.get('channel') &&
              (!cutoff ||
                BigInt(event.first_available_ts) <= BigInt(nanos(cutoff))),
          );
        if (!found)
          return Response.json({
            ...metadata,
            coverage: scanned.coverage,
            state: 'unknown',
          });
        const event = found.event;
        return Response.json({
          ...metadata,
          coverage: scanned.coverage,
          state: 'observed',
          ...snapshot,
          bid: snapshot.bids[0],
          ask: snapshot.asks[0],
          observation: {
            channel: event.channel,
            venue: event.venue,
            epoch: event.epoch,
            seq: event.seq,
            exchange_ts: event.exchange_ts,
            receive_ts: event.receive_ts,
            position: found.position,
          },
        });
      }
      case '/api/v1/market/trades': {
        const from = url.searchParams.get('from');
        const until = url.searchParams.get('until');
        const scanned = page(128);
        return Response.json({
          ...metadata,
          coverage: scanned.coverage,
          records: scanned.records.filter(
            ({ event }) =>
              (event.kind === 'trade' ||
                (event.kind === 'correction' &&
                  event.payload.replacement.kind === 'trade')) &&
              (!from ||
                (event.exchange_ts !== null &&
                  BigInt(event.exchange_ts) >= BigInt(nanos(from)))) &&
              (!until ||
                (event.exchange_ts !== null &&
                  BigInt(event.exchange_ts) < BigInt(nanos(until)))),
          ),
        });
      }
      case '/api/v1/market/bars':
        return Response.json({ ...metadata, records: [rows[2]] });
      case '/api/v1/indicators':
        return Response.json({
          items: [{ id: 'close', source_kind: 'bar_closed' }],
        });
      case '/api/v1/indicators/values':
        return Response.json({
          ...metadata,
          items: [{ record: rows[2], value: price }],
          indicator: 'close',
        });
      case '/api/v1/market/subscriptions':
        return Response.json({
          web: { limit: 8, active: 1, available: 7 },
          finance_lines: 'finance_contract_pending',
        });
      case budgetPath:
        return readBudget();
      case '/api/v1/market/depth-focus':
        if (request.method === 'PUT') {
          const body = await request.json();
          const failure = forwardDemand();
          if (failure) return failure;
          focus = body.action === 'set' ? body.instrument_id : null;
        }
        return Response.json({ instrument_id: focus });
      case '/api/v1/watchlists/default':
        if (request.method === 'PUT') {
          const body = await request.clone().json();
          if (body.revision !== revision)
            return Response.json({}, { status: 409 });
          ids = body.instrument_ids;
          revision++;
          const failure = forwardDemand();
          if (failure) return failure;
        }
        return Response.json({ id: 'default', revision, instrument_ids: ids });
      case '/api/v1/watchlists/us-stocks':
      case '/api/v1/watchlists/option-anomalies':
      case '/api/v1/watchlists/crypto-perps': {
        const id = path.split('/').at(-1)!;
        const current = namedGroups.get(id) ?? {
          revision: 0,
          instrument_ids: [],
        };
        if (request.method === 'GET') return Response.json({ id, ...current });
        const body = await request.clone().json();
        if (body.revision !== current.revision)
          return Response.json({}, { status: 409 });
        const next = {
          revision: current.revision + 1,
          instrument_ids: body.instrument_ids,
        };
        namedGroups.set(id, next);
        return Response.json({ id, ...next });
      }
      case '/api/v1/options/flow/observations':
        return Response.json(
          { error: { code: 'finance_contract_pending' } },
          { status: 503 },
        );
      default:
        unexpected.push(path);
        return Response.json({}, { status: 404 });
    }
  }
  vi.stubGlobal('fetch', vi.fn(mock));
  return { calls, unexpected, forwardDemand, namedGroups };
}

function mount(path: string) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <AppRoutes />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const quotes = () =>
  within(screen.getByRole('complementary', { name: '报价与来源' }));
const depth = () => within(quotes().getByRole('region', { name: '盘口深度' }));
const trades = () => within(screen.getByRole('region', { name: '已成交记录' }));
const beforeCollection = '采集开始前无细节数据';

beforeEach(() => {
  localStorage.clear();
  MockSocket.opened = [];
  MockEvents.opened = [];
  vi.stubGlobal('WebSocket', MockSocket);
  vi.stubGlobal('EventSource', MockEvents);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it('saves independent watchlist groups and reconciles only the group with a stale revision', async () => {
  const { calls, namedGroups, unexpected } = mockWeb();
  const user = userEvent.setup();
  mount('/dashboard');
  const list = within(
    await screen.findByRole(
      'complementary',
      { name: '自选列表' },
      { timeout: 3000 },
    ),
  );
  const groups = within(list.getByRole('tablist', { name: '自选分组' }));

  async function add(label: string) {
    await user.click(groups.getByRole('tab', { name: label }));
    expect(groups.getByRole('tab', { name: label })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    expect(await list.findByText('此分组暂无已保存标的')).toBeVisible();
    await user.click(list.getByRole('button', { name: '加入当前组' }));
    expect(
      await list.findByRole('button', { name: '移出当前组' }),
    ).toBeVisible();
  }

  await add('美股观察');
  await add('加密永续');
  expect(namedGroups.get('us-stocks')).toEqual({
    revision: 1,
    instrument_ids: [instrument],
  });
  expect(namedGroups.get('crypto-perps')).toEqual({
    revision: 1,
    instrument_ids: [instrument],
  });

  await user.click(groups.getByRole('tab', { name: '美股观察' }));
  const remove = await list.findByRole('button', { name: '移出当前组' });
  await waitFor(() => expect(remove).toBeEnabled());
  namedGroups.set('us-stocks', {
    revision: 2,
    instrument_ids: [instrument, 'SECOND-SYNTH.XNAS'],
  });
  await user.click(remove);
  expect(
    await list.findByText('自选已在其他页面更新，请核对后重试。'),
  ).toBeVisible();
  await waitFor(() => expect(remove).toBeEnabled());
  await user.click(remove);
  await waitFor(() =>
    expect(namedGroups.get('us-stocks')).toEqual({
      revision: 3,
      instrument_ids: ['SECOND-SYNTH.XNAS'],
    }),
  );
  expect(namedGroups.get('crypto-perps')?.instrument_ids).toEqual([instrument]);
  expect(
    calls.some(
      ({ path, request }) =>
        path.endsWith('/watchlists/default') && request.method === 'PUT',
    ),
  ).toBe(false);
  expect(unexpected).toEqual([]);
}, 15000);

it('uses verified WAL close and volume for the live watchlist radar', async () => {
  const current = row(6, '2026-11-20T11:00:00Z', 'bars-1h', {
    kind: 'bar_closed',
    payload: {
      open_ts: nanos('2026-11-20T10:00:00Z'),
      open: price,
      high: '102',
      low: '99',
      close: price,
      volume: '0.000000000000000003',
    },
  });
  const { unexpected } = mockWeb(true, false, [...rows, current]);
  mount('/dashboard');
  const list = within(
    await screen.findByRole('complementary', { name: '自选列表' }),
  );
  expect(await list.findByText('量比 3.00×')).toBeVisible();
  expect(list.getByText('1h 0.00%')).toBeVisible();
  expect(list.getByText(`1h 收盘 ${price}`)).toBeVisible();
  expect(unexpected).toEqual([]);
});

it('defaults dashboard to the W2a catalog, bars, indicators and policy-approved quote', async () => {
  const { calls, unexpected } = mockWeb();
  mount('/dashboard');
  const chart = within(
    await screen.findByRole('region', { name: '主 K 线与成交量' }),
  );
  expect(await chart.findByLabelText('K 线精确读数')).toBeVisible();
  expect(chart.getByText('数据类别 · 价量历史')).toBeVisible();
  expect(
    chart.getByText(/synthetic · test-equity.*WAL 已扫描 5 条/),
  ).toBeVisible();
  expect(
    within(chart.getByLabelText('指标')).getByRole('option', {
      name: '收盘价',
    }),
  ).toBeInTheDocument();
  expect(
    quotes().getByRole('table', { name: '场所最优报价' }),
  ).toHaveTextContent(price);
  expect(
    chart.getByText(price, { selector: '.market-compact-price' }).parentElement,
  ).toHaveTextContent('最优买');
  expect(screen.queryByText('Fixture · 示例数据')).toBeNull();
  for (const path of [
    '/api/v1/market/instruments',
    '/api/v1/market/products',
    '/api/v1/market/wal',
    '/api/v1/market/quotes',
    '/api/v1/market/bars',
    '/api/v1/indicators/values',
  ]) {
    expect(calls.find((call) => call.path === path)?.request.cache, path).toBe(
      'no-store',
    );
  }
  expect(unexpected).toEqual([]);
});

it.each([
  { route: '/dashboard', hotLines: brokerBudget.hot_lines },
  { route: '/trading', hotLines: 0 },
])(
  'shows actual broker line counts and Web slots despite the legacy pending marker on $route',
  async ({ route, hotLines }) => {
    let deliverBudget!: (response: Response) => void;
    const response = new Promise<Response>((resolve) => {
      deliverBudget = resolve;
    });
    const { calls, unexpected } = mockWeb(true, false, rows, () => response);
    mount(route);

    expect(await screen.findByText('Web 订阅 1/8 · 可用 7')).toBeVisible();
    expect(screen.getByText('正在读取券商线路额度')).toBeVisible();
    expect(screen.queryByText('券商线路额度待接入')).toBeNull();

    deliverBudget(Response.json({ ...brokerBudget, hot_lines: hotLines }));
    expect(await screen.findByText('IBKR L1 预算 123 行')).toBeVisible();
    expect(
      screen.getByText(
        `股票常驻 7 · 热点期权 ${hotLines} · 期权轮换 28 · 余量 19`,
      ),
    ).toBeVisible();
    expect(screen.getByText('Web 订阅 1/8 · 可用 7')).toBeVisible();
    expect(screen.queryByText('券商线路额度待接入')).toBeNull();
    expect(screen.queryByRole('region', { name: '模拟额度' })).toBeNull();
    const request = calls.find(({ path }) => path === budgetPath)?.request;
    expect(request?.method).toBe('GET');
    expect(request?.cache).toBe('no-store');
    expect(request?.credentials).toBe('same-origin');
    expect(unexpected).toEqual([]);
  },
);

it.each([
  { route: '/dashboard', catalogStatus: 200, title: '暂无标的' },
  { route: '/trading', catalogStatus: 200, title: '暂无标的' },
  { route: '/dashboard', catalogStatus: 502, title: '行情暂不可用' },
  { route: '/trading', catalogStatus: 502, title: '行情暂不可用' },
])(
  'shows broker budget and Web slots with an empty or failed catalog ($catalogStatus) on $route',
  async ({ route, catalogStatus, title }) => {
    const emptyCatalog: MarketInstrumentsResponse = {
      state: 'ready',
      source,
      items: [],
    };
    const catalogError: ErrorBody = {
      error: {
        code: 'market_upstream_error',
        message: 'Synthetic instrument catalog unavailable',
      },
    };
    const { calls, unexpected } = mockWeb(
      true,
      false,
      [],
      () => Response.json(brokerBudget),
      () =>
        Response.json(catalogStatus === 200 ? emptyCatalog : catalogError, {
          status: catalogStatus,
        }),
    );
    mount(route);

    expect(await screen.findByText(title)).toBeVisible();
    if (catalogStatus === 502)
      expect(
        screen.getByRole('button', { name: '重新读取行情' }),
      ).toBeVisible();
    await waitFor(() =>
      expect(
        calls
          .map(({ path }) => path)
          .filter(
            (path) =>
              path === budgetPath || path === '/api/v1/market/subscriptions',
          )
          .sort(),
      ).toEqual(['/api/v1/market/subscriptions', budgetPath]),
    );
    const budget = within(
      await screen.findByRole('region', { name: '订阅额度' }),
    );
    expect(await budget.findByText('IBKR L1 预算 123 行')).toBeVisible();
    expect(
      budget.getByText('股票常驻 7 · 热点期权 13 · 期权轮换 28 · 余量 19'),
    ).toBeVisible();
    expect(await budget.findByText('Web 订阅 1/8 · 可用 7')).toBeVisible();
    expect(budget.queryByText('券商线路额度待接入')).toBeNull();
    expect(budget.queryByRole('button')).toBeNull();
    expect(MockSocket.opened).toEqual([]);
    expect(unexpected).toEqual([]);
  },
);

it.each([
  { name: 'upstream failure', status: 502, code: 'market_upstream_error' },
  { name: 'product access denied', status: 403, code: 'forbidden' },
  { name: 'explicit pending', status: 503, code: 'finance_contract_pending' },
])(
  'keeps Web slots when the broker budget reports $name',
  async ({ status, code }) => {
    const { unexpected } = mockWeb(true, false, rows, () =>
      Response.json({ error: { code } }, { status }),
    );
    mount('/trading');

    expect(await screen.findByText('券商线路额度待接入')).toBeVisible();
    expect(await screen.findByText('Web 订阅 1/8 · 可用 7')).toBeVisible();
    expect(screen.queryByText(/IBKR L1 预算/)).toBeNull();
    expect(
      await screen.findByRole('table', { name: '场所订单簿' }),
    ).toBeVisible();
    expect(unexpected).toEqual([]);
  },
);

it('clears the last broker counts when a refresh returns an incomplete budget', async () => {
  const readBudget = vi
    .fn(() => Response.json(brokerBudget))
    .mockImplementationOnce(() => Response.json(brokerBudget))
    .mockImplementationOnce(() => Response.json({ account_lines: 123 }));
  const { unexpected } = mockWeb(true, false, rows, readBudget);
  mount('/trading');
  expect(await screen.findByText('IBKR L1 预算 123 行')).toBeVisible();

  act(() =>
    MockEvents.opened.at(-1)?.frame('reset', {
      schema_version: '1.0',
      kind: 'reset',
      reason: 'cursor_unavailable',
    }),
  );
  expect(await screen.findByText('券商线路额度待接入')).toBeVisible();
  expect(screen.queryByText(/IBKR L1 预算/)).toBeNull();
  expect(screen.getByText('Web 订阅 1/8 · 可用 7')).toBeVisible();
  expect(unexpected).toEqual([]);
});

it('revokes the restricted market view when the broker budget reports an expired session', async () => {
  const { unexpected } = mockWeb(true, false, rows, () =>
    Response.json({}, { status: 401 }),
  );
  mount('/trading');

  expect(await screen.findByText('无权读取行情')).toBeVisible();
  expect(
    screen.queryByRole('region', { name: '订阅额度与深度焦点' }),
  ).toBeNull();
  expect(screen.queryByRole('region', { name: '订阅额度' })).toBeNull();
  expect(MockEvents.opened[0]?.closed).toBe(true);
  expect(unexpected).toEqual([]);
});

it('uses separate first committed dates and queries only collectable dates at the trading route', async () => {
  const { calls, unexpected } = mockWeb();
  mount('/trading');
  await screen.findByRole('table', { name: '逐笔成交' });
  expect(depth().getByText('2026-11-15')).toHaveAttribute(
    'datetime',
    '2026-11-15',
  );
  expect(trades().getByText('2026-11-17')).toHaveAttribute(
    'datetime',
    '2026-11-17',
  );
  expect(trades().getByText(/WAL 已扫描 5 条/)).toBeVisible();
  expect(trades().getByRole('table')).toHaveTextContent(size);
  const requestsBefore = calls.filter(
    ({ path }) =>
      path === '/api/v1/market/book' || path === '/api/v1/market/trades',
  ).length;

  fireEvent.change(screen.getByLabelText('结束日期（不含）'), {
    target: { value: '2026-11-15' },
  });
  await waitFor(() =>
    expect(depth().getByText(beforeCollection)).toBeVisible(),
  );
  expect(trades().getByText(beforeCollection)).toBeVisible();
  expect(depth().queryByRole('table')).toBeNull();
  expect(trades().queryByRole('table')).toBeNull();
  expect(
    calls.filter(
      ({ path }) =>
        path === '/api/v1/market/book' || path === '/api/v1/market/trades',
    ),
  ).toHaveLength(requestsBefore);

  fireEvent.change(screen.getByLabelText('结束日期（不含）'), {
    target: { value: '2026-11-21' },
  });
  await screen.findByRole('table', { name: '逐笔成交' });
  expect(depth().getByText(beforeCollection)).toBeVisible();
  expect(depth().getByRole('table')).toBeVisible();
  expect(trades().getByText(beforeCollection)).toBeVisible();
  expect(trades().getByRole('table').querySelectorAll('tbody tr')).toHaveLength(
    1,
  );
  expect(
    calls
      .filter(({ path }) => path === '/api/v1/market/trades')
      .at(-1)
      ?.query.get('until'),
  ).toBe('2026-11-21T00:00:00.000000000Z');
  expect(
    calls
      .filter(({ path }) => path === '/api/v1/market/book')
      .at(-1)
      ?.query.get('as_of'),
  ).toBe('2026-11-20T23:59:59.999999999Z');
  expect(unexpected).toEqual([]);
});

it('uses first availability across UTC midnight rather than the exchange or receive day', async () => {
  const exchanged = '2026-11-17T23:59:58Z';
  const clocks = {
    receive: '2026-11-17T23:59:59Z',
    available: '2026-11-18T00:00:01Z',
  };
  const { calls } = mockWeb(true, false, [
    row(1, exchanged, 'book', { kind: 'snapshot', payload: snapshot }, clocks),
    row(
      2,
      exchanged,
      'trades',
      { kind: 'trade', payload: { price, quantity: size, side: 'unknown' } },
      clocks,
    ),
    ...rows.slice(2),
  ]);
  mount('/trading');
  await screen.findByRole('table', { name: '逐笔成交' });
  const isDetail = ({ path }: Call) =>
    path === '/api/v1/market/book' || path === '/api/v1/market/trades';
  const count = calls.filter(isDetail).length;
  fireEvent.change(screen.getByLabelText('结束日期（不含）'), {
    target: { value: '2026-11-18' },
  });
  await waitFor(() =>
    expect(depth().getByText(beforeCollection)).toBeVisible(),
  );
  for (const panel of [depth(), trades()]) {
    expect(panel.getByText('2026-11-18')).toHaveAttribute(
      'datetime',
      '2026-11-18',
    );
    expect(panel.getByText(beforeCollection)).toBeVisible();
    expect(panel.queryByRole('table')).toBeNull();
  }
  expect(calls.filter(isDetail)).toHaveLength(count);
});

it('keeps trades without exchange timestamps under the same receive-time boundaries as their display', async () => {
  const bounds = ['2026-11-18T00:00:00Z', '2026-11-19T00:00:00Z'];
  const received = bounds.map((date, i) => {
    const trade = row(i + 2, date, 'trades', {
      kind: 'trade',
      payload: {
        price: i === 0 ? '18.0001' : '19.0001',
        quantity: size,
        side: 'unknown',
      },
    });
    return { ...trade, event: { ...trade.event, exchange_ts: null } };
  });
  const { calls, unexpected } = mockWeb(true, false, [rows[0], ...received]);
  mount('/trading');
  const table = await screen.findByRole('table', { name: '逐笔成交' });
  expect(table).toHaveTextContent('18.0001');
  expect(table).toHaveTextContent('19.0001');

  fireEvent.change(screen.getByLabelText('起始日期'), {
    target: { value: '2026-11-18' },
  });
  fireEvent.change(screen.getByLabelText('结束日期（不含）'), {
    target: { value: '2026-11-19' },
  });
  await waitFor(() =>
    expect(trades().getByText('WAL 已扫描 1 条 · 位置 (1, 2]')).toBeVisible(),
  );
  expect(trades().getByRole('table')).toHaveTextContent('18.0001');
  expect(trades().queryByText('19.0001')).toBeNull();
  const displayedTime = within(trades().getByRole('table')).getByText(
    '2026-11-18 00:00:00.000000000 UTC',
  );
  expect(displayedTime).toHaveAttribute(
    'datetime',
    '2026-11-18T00:00:00.000000000Z',
  );
  expect(
    calls
      .filter(({ path }) => path === '/api/v1/market/trades')
      .at(-1)
      ?.query.get('until'),
  ).toBe('2026-11-19T00:00:00.000000000Z');
  expect(unexpected).toEqual([]);
});

it('discovers late partitions and returns all scoped records across short pages', async () => {
  const middle = '2026-11-18T12:00:00Z';
  const firstTrade = row(4800, middle, 'trades', {
    kind: 'trade',
    payload: { price: '4800.0001', quantity: size, side: 'unknown' },
  });
  const lastTrade = row(5200, middle, 'trades', {
    kind: 'trade',
    payload: { price: '5200.0001', quantity: size, side: 'unknown' },
  });
  const middleBook = row(4750, middle, 'book', {
    kind: 'snapshot',
    payload: snapshot,
  });
  const updates: WalRecord = {
    ...middleBook,
    position: '5100',
    event: {
      ...middleBook.event,
      schema_version: '1.0',
      kind: 'delta',
      seq: (BigInt(middleBook.event.seq) + 1n).toString(),
      payload: {
        updates: [{ ...snapshot.bids[0], side: 'bid', quantity: '7.22345' }],
      },
    },
  };
  const tailBook = row(5900, asOf, 'book', {
    kind: 'snapshot',
    payload: snapshot,
  });
  const tailTrade = row(5950, asOf, 'trades', {
    kind: 'trade',
    payload: { price, quantity: size, side: 'unknown' },
  });
  const known = new Map(
    [middleBook, firstTrade, updates, lastTrade, tailBook, tailTrade].map(
      (record) => [record.position, record],
    ),
  );
  const wal = Array.from({ length: 6000 }, (_, index) => {
    const position = String(index + 1);
    return (
      known.get(position) ?? {
        ...rows[2],
        position,
        event: { ...rows[2].event, channel: 'unselected' },
      }
    );
  });
  const { calls, unexpected } = mockWeb(
    true,
    false,
    wal,
    undefined,
    undefined,
    {
      pageCaps: { '/api/v1/market/wal': 2048, '/api/v1/market/trades': 80 },
    },
  );
  mount('/trading');
  await screen.findByRole('table', { name: '逐笔成交' });
  expect(trades().getByText('2026-11-18')).toBeVisible();
  fireEvent.change(screen.getByLabelText('起始日期'), {
    target: { value: '2026-11-18' },
  });
  fireEvent.change(screen.getByLabelText('结束日期（不含）'), {
    target: { value: '2026-11-19' },
  });
  await waitFor(() =>
    expect(trades().getByRole('table')).toHaveTextContent('4800.0001'),
  );
  expect(trades().getByRole('table')).toHaveTextContent('5200.0001');
  expect(
    trades().getByRole('table').querySelector('tbody tr'),
  ).toHaveTextContent('5200.0001');
  expect(trades().getByRole('table').querySelectorAll('tbody tr')).toHaveLength(
    2,
  );
  expect(depth().getByText('7.22345')).toBeVisible();
  expect(depth().getByText(/盘口位置 \[4750, 5100\]/)).toBeVisible();
  expect(
    trades().getByText(/WAL 已扫描 401 条 · 位置 \(4799, 5200\]/),
  ).toBeVisible();
  const history = calls.filter(
    ({ path, query }) =>
      path === '/api/v1/market/trades' &&
      query.get('until') === '2026-11-19T00:00:00.000000000Z',
  );
  expect(history.length).toBeGreaterThan(1);
  expect(new Set(history.map(({ query }) => query.get('through'))).size).toBe(
    1,
  );
  expect(history.map(({ query }) => query.get('after'))).toContain('4879');
  expect(
    calls
      .filter(({ path }) => path === '/api/v1/market/wal')
      .map(({ query }) => query.get('after')),
  ).toEqual(['0', '2048', '4096']);
  expect(unexpected).toEqual([]);
});

it('discovers a sparse indexed instrument and reads just its selected histories', async () => {
  const laterPrice = '99.321234567890123456';
  const laterBook = row(
    4,
    '2026-11-16T12:00:00Z',
    'book',
    {
      kind: 'snapshot',
      payload: { ...snapshot, bids: [{ price: laterPrice, quantity: size }] },
    },
    { receive: '2026-11-20T12:00:00Z', available: '2026-11-20T12:00:00Z' },
  );
  const otherRows = Array.from({ length: 6000 }, (_, index) => ({
    ...rows[1],
    position: String(index + 6),
    event: { ...rows[1].event, instrument_id: 'ZZZZ-SYNTH.XNAS' },
  }));
  const { calls, unexpected } = mockWeb(
    true,
    false,
    [...rows.slice(0, 3), laterBook, rows[4], ...otherRows],
    undefined,
    undefined,
    { indexed: true, durablePosition: '100005' },
  );
  mount('/trading');
  await screen.findByRole('table', { name: '逐笔成交' });
  expect(trades().getByText('2026-11-17')).toBeVisible();
  expect(depth().getByText(laterPrice)).toBeVisible();
  fireEvent.change(screen.getByLabelText('结束日期（不含）'), {
    target: { value: '2026-11-18' },
  });
  await waitFor(() =>
    expect(
      trades().getByRole('table').querySelectorAll('tbody tr'),
    ).toHaveLength(1),
  );
  expect(depth().getByText(price)).toBeVisible();
  expect(MockSocket.opened).toEqual([]);
  expect(calls.some(({ path }) => path === '/api/v1/market/wal')).toBe(false);
  const reads = calls.filter(({ path }) =>
    path.endsWith('/market-partition-records'),
  );
  expect(reads.length).toBeGreaterThan(0);
  expect(
    reads.every(
      ({ query }) =>
        query.get('instrument_id') === instrument &&
        query.get('through') === '100005',
    ),
  ).toBe(true);
  const cutoff = nanos('2026-11-18T00:00:00Z');
  expect(
    reads.some(
      ({ query }) =>
        query.get('channel') === 'book' &&
        query.get('until_available_ns') === cutoff,
    ),
  ).toBe(true);
  expect(
    reads.some(
      ({ query }) =>
        query.get('channel') === 'trades' && query.get('until_ns') === cutoff,
    ),
  ).toBe(true);
  expect(unexpected).toEqual([]);
});

it('clears live depth and shared quotes as soon as the feed degrades', async () => {
  mockWeb(true, false, rows, undefined, undefined, { indexed: true });
  mount('/trading');
  await screen.findByRole('table', { name: '场所订单簿' }, { timeout: 3000 });
  const socket = MockSocket.opened.at(-1)!;
  const connected = row(5, asOf, 'book', {
    kind: 'status',
    payload: { state: 'connected' },
  });
  const update = row(6, asOf, 'book', {
    kind: 'delta',
    payload: { updates: [{ side: 'bid', price, quantity: '42' }] },
  });
  const degraded = row(7, asOf, 'book', {
    kind: 'status',
    payload: { state: 'degraded' },
  });
  act(() => {
    socket.onopen?.();
    socket.frame({ type: 'checkpoint', after: '5' });
    socket.frame(connected.event);
    socket.frame(update.event);
  });
  expect(depth().getByText('42')).toBeVisible();
  expect(
    quotes().getByRole('table', { name: '场所最优报价' }),
  ).toHaveTextContent('42');
  act(() => socket.frame(degraded.event));
  expect(depth().getByText('盘口失同步')).toBeVisible();
  expect(depth().queryByRole('table')).toBeNull();
  expect(quotes().getByText('暂无最优报价')).toBeVisible();
  expect(socket.closed).toBe(true);
});

it('starts indexed live replay at the verified snapshot and clears the book on reset', async () => {
  const { calls, unexpected } = mockWeb(
    true,
    false,
    rows,
    undefined,
    undefined,
    { indexed: true },
  );
  mount('/trading');
  await screen.findByRole('table', { name: '场所订单簿' });
  const socket = MockSocket.opened.at(-1)!;
  act(() => socket.onopen?.());
  expect(socket.sent).toEqual([
    {
      type: 'subscribe',
      source,
      product,
      instrument_id: instrument,
      channel: 'book',
      after: '3',
    },
  ]);
  act(() => socket.frame({ type: 'checkpoint', after: '5' }));
  act(() => socket.frame({ type: 'reset', reason: 'snapshot_required' }));
  expect(depth().getByText('盘口失同步')).toBeVisible();
  expect(depth().queryByRole('table')).toBeNull();
  expect(calls.some(({ path }) => path === '/api/v1/market/wal')).toBe(false);
  expect(unexpected).toEqual([]);
});

it('restores the default book across WAL pages on entry and after clearing dates without a live snapshot', async () => {
  const middle = '2026-11-18T12:00:00Z';
  const first = row(1, middle, 'book', { kind: 'snapshot', payload: snapshot });
  const update: WalRecord = {
    ...first,
    position: '200',
    event: {
      ...first.event,
      schema_version: '1.0',
      kind: 'delta',
      seq: (BigInt(first.event.seq) + 1n).toString(),
      payload: {
        updates: [{ ...snapshot.bids[0], side: 'bid', quantity: '7.22345' }],
      },
    },
  };
  const wal = Array.from({ length: 600 }, (_, index) => {
    const position = String(index + 1);
    if (position === first.position) return first;
    if (position === update.position) return update;
    return {
      ...rows[2],
      position,
      event: { ...rows[2].event, channel: 'unselected' },
    };
  });
  const { unexpected } = mockWeb(true, false, wal);
  mount('/trading');
  await screen.findByRole('region', { name: '盘口深度' });
  expect(await depth().findByText('7.22345')).toBeVisible();
  expect(depth().getByText(/盘口位置 \[1, 200\]/)).toBeVisible();
  const initial = MockSocket.opened.at(-1)!;
  act(() => initial.onopen?.());
  expect(initial.sent).toEqual([
    {
      type: 'subscribe',
      source,
      product,
      channel: 'book',
      instrument_id: instrument,
      after: '600',
    },
  ]);

  fireEvent.change(screen.getByLabelText('结束日期（不含）'), {
    target: { value: '2026-11-18' },
  });
  await waitFor(() =>
    expect(depth().getByText(beforeCollection)).toBeVisible(),
  );
  expect(depth().queryByRole('table')).toBeNull();
  fireEvent.change(screen.getByLabelText('结束日期（不含）'), {
    target: { value: '' },
  });
  await waitFor(() => expect(depth().getByText('7.22345')).toBeVisible());
  expect(depth().queryByText(beforeCollection)).toBeNull();
  expect(initial.closed).toBe(true);
  expect(MockSocket.opened.at(-1)).not.toBe(initial);
  expect(unexpected).toEqual([]);
});

it('uses authorized same-origin streams, exact sequence deltas, watchlist revisions and depth focus writes', async () => {
  const { calls, unexpected } = mockWeb();
  mount('/trading');
  await screen.findByRole('table', { name: '场所订单簿' });
  const socket = MockSocket.opened.at(-1)!;
  expect(socket.url.pathname).toBe('/api/v1/stream/market');
  expect(socket.url.host).toBe(window.location.host);
  act(() => socket.onopen?.());
  expect(socket.sent).toEqual([
    {
      type: 'subscribe',
      source,
      product,
      channel: 'book',
      instrument_id: instrument,
      after: '3',
    },
  ]);
  act(() =>
    socket.frame({
      ...rows[3].event,
      kind: 'delta',
      seq: (BigInt(epoch) + 5n).toString(),
      payload: {
        updates: [{ side: 'bid', price, quantity: '7.00000000000001' }],
      },
    }),
  );
  expect(depth().getByText('7.00000000000001')).toBeVisible();

  const save = screen.getByRole('button', { name: '保存到自选' });
  fireEvent.click(save);
  expect(await screen.findByRole('button', { name: '移出自选' })).toBeVisible();
  const watchPut = calls.find(
    ({ request, path }) =>
      request.method === 'PUT' && path === '/api/v1/watchlists/default',
  );
  expect(watchPut?.request.headers.get('X-CSRF-Token')).toBe('fixture-csrf');

  expect(await screen.findByText('Web 订阅 1/8 · 可用 7')).toBeVisible();
  expect(screen.getByText('券商线路额度待接入')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: '设为深度焦点' }));
  expect(await screen.findByText('当前焦点 ' + instrument)).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: '清除深度焦点' }));
  expect(await screen.findByText('当前焦点 未设置')).toBeVisible();

  const events = MockEvents.opened.at(-1)!;
  expect(events.url).toBe('/api/v1/events');
  const bookReads = calls.filter(
    ({ path }) => path === '/api/v1/market/book',
  ).length;
  act(() =>
    events.frame('reset', {
      schema_version: '1.0',
      kind: 'reset',
      reason: 'cursor_unavailable',
    }),
  );
  expect(socket.closed).toBe(true);
  expect(screen.queryByText('7.00000000000001')).toBeNull();
  expect(
    await screen.findByRole('table', { name: '场所订单簿' }),
  ).toBeVisible();
  expect(
    calls.filter(({ path }) => path === '/api/v1/market/book'),
  ).toHaveLength(bookReads + 1);
  const restored = MockSocket.opened.at(-1)!;
  expect(restored).not.toBe(socket);
  act(() =>
    events.frame('permissions', {
      schema_version: '1.0',
      kind: 'permissions',
      state: 'revoked',
      products: [],
    }),
  );
  expect(await screen.findByText('无权读取行情')).toBeVisible();
  expect(screen.queryByRole('table', { name: '场所订单簿' })).toBeNull();
  expect(socket.closed).toBe(true);
  expect(restored.closed).toBe(true);
  expect(events.closed).toBe(true);
  expect(unexpected).toEqual([]);
});

it('documents only the HTTP response codes W15 added to the two PUT endpoints', () => {
  const {
    paths,
  }: {
    paths: Record<string, { put: { responses: Record<string, unknown> } }>;
  } = JSON.parse(webOpenApi);
  // Response codes from the batch two web contract (fcfda737).
  const baselineResponses = {
    '/api/v1/watchlists/{id}': [
      '200',
      '400',
      '401',
      '403',
      '409',
      '413',
      '429',
      '503',
      '504',
    ],
    '/api/v1/market/depth-focus': [
      '200',
      '400',
      '401',
      '403',
      '413',
      '429',
      '504',
    ],
  };
  const addedResponses = Object.entries(baselineResponses).map(
    ([path, baseline]) =>
      Object.keys(paths[path].put.responses)
        .filter((status) => !baseline.includes(status))
        .join('、'),
  );
  const w15Row = apiDocs
    .split('\n')
    .find((line) => line.startsWith('| W15 自选与深度焦点 |'));
  const documented = w15Row?.match(
    /自选增加 ([\d、]+)，深度焦点增加 ([\d、]+)。/,
  );

  expect(documented?.slice(1)).toEqual(addedResponses);
});

it('keeps managed watchlist and depth focus separate from production collection', async () => {
  const { unexpected } = mockWeb();
  const original = fetch;
  vi.stubGlobal('fetch', async (request: Request) => {
    const response = await original(request);
    if (request.method === 'PUT')
      response.headers.set('X-Finance-Subscription-State', 'local-only');
    return response;
  });
  mount('/trading');
  await screen.findByRole('table', { name: '场所订单簿' });
  fireEvent.click(screen.getByRole('button', { name: '保存到自选' }));
  expect(
    await quotes().findByText(
      '自选已保存，采集范围未改变。请在生产机配置中管理订阅。',
    ),
  ).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: '设为深度焦点' }));
  expect(
    await quotes().findByText(
      '焦点已保存，采集范围未改变。请在生产机配置中管理订阅。',
    ),
  ).toBeVisible();
  expect(screen.getByText('当前焦点 ' + instrument)).toBeVisible();
  expect(unexpected).toEqual([]);
});

it('reads back the saved watchlist revision after a W15 forwarding timeout', async () => {
  const { calls, unexpected, forwardDemand } = mockWeb();
  forwardDemand.mockImplementation(() =>
    Response.json({ error: { code: 'finance_timeout' } }, { status: 504 }),
  );
  mount('/trading');
  fireEvent.click(await screen.findByRole('button', { name: '保存到自选' }));

  expect(
    await screen.findByText('已重新读取保存状态，订阅需求未获确认。'),
  ).toBeVisible();
  const remove = screen.getByRole('button', { name: '移出自选' });
  const requests = () =>
    calls
      .filter(({ path }) => path === '/api/v1/watchlists/default')
      .map(({ request }) => request);
  expect(requests().map(({ method }) => method)).toEqual(['GET', 'PUT', 'GET']);

  fireEvent.click(remove);
  expect(
    await screen.findByRole('button', { name: '保存到自选' }),
  ).toBeVisible();
  expect(requests().map(({ method }) => method)).toEqual([
    'GET',
    'PUT',
    'GET',
    'PUT',
    'GET',
  ]);
  expect(await requests()[3].json()).toEqual({
    revision: 4,
    instrument_ids: [],
  });
  expect(unexpected).toEqual([]);
});

it('keeps the existing depth focus after W15 rejects an ineligible instrument', async () => {
  const { calls, unexpected, forwardDemand } = mockWeb();
  forwardDemand.mockImplementation(() =>
    Response.json(
      { error: { code: 'unsupported_depth_focus' } },
      { status: 400 },
    ),
  );
  mount('/trading');
  fireEvent.click(await screen.findByRole('button', { name: '设为深度焦点' }));

  expect(await screen.findByText('此标的不支持深度焦点。')).toBeVisible();
  expect(screen.queryByText('当前焦点 ' + instrument)).not.toBeInTheDocument();
  expect(
    calls
      .filter(({ path }) => path === '/api/v1/market/depth-focus')
      .map(({ request }) => request.method),
  ).toEqual(['GET', 'PUT', 'GET']);
  expect(unexpected).toEqual([]);
});

it('clears old levels on disconnect and reopens the selected partition after its exact checkpoint', async () => {
  mockWeb();
  mount('/trading');
  await screen.findByRole('table', { name: '场所订单簿' });
  const first = MockSocket.opened.at(-1)!;
  const after = '9007199254740994';
  expect(quotes().getByText('已更新')).not.toHaveClass('freshness-live');
  act(() => first.frame({ type: 'checkpoint', after }));
  expect(quotes().getByText('已更新')).toHaveClass('freshness-live');
  act(() => first.onclose?.());
  expect(quotes().getByText('数据陈旧')).not.toHaveClass('freshness-live');
  expect(depth().getByText('连接中断')).toBeVisible();
  expect(depth().queryByRole('table')).toBeNull();
  await waitFor(() => expect(MockSocket.opened).toHaveLength(2), {
    timeout: 2000,
  });
  const second = MockSocket.opened.at(-1)!;
  act(() => second.onopen?.());
  expect(second.sent).toEqual([
    {
      type: 'subscribe',
      source,
      product,
      channel: 'book',
      instrument_id: instrument,
      after,
    },
  ]);
});

it('reads F1 perpetual context without a quote and preserves exact fields', async () => {
  const { calls, unexpected } = mockWeb(true, true);
  mount('/trading');
  fireEvent.click(
    await screen.findByRole('button', { name: /^SYNTH-USD-PERP\.SYNTHETIC/ }),
  );
  const summary = within(
    await screen.findByRole('region', { name: '永续合约指标' }),
  );
  for (const value of [price, '0.000000001', '12.0001'])
    expect(summary.getByText(value)).toBeVisible();
  expect(quotes().getByText('暂无最优报价')).toBeVisible();
  expect(
    calls
      .find(({ path }) => path === '/api/v1/market/wal')
      ?.query.get('through'),
  ).toBe('8');
  expect(
    calls
      .find(({ path }) => path === '/api/v1/market/derivatives')
      ?.query.get('channel'),
  ).toBe('perpetual_context');
  expect(unexpected).toEqual([]);
});

it('does not open W2a reads or streams for anonymous sessions', async () => {
  const { calls, unexpected } = mockWeb(false);
  mount('/trading');
  expect(
    await screen.findByRole('button', { name: '建立管理员会话' }),
  ).toBeVisible();
  expect(calls.map(({ path }) => path)).toEqual(['/api/v1/me/capabilities']);
  expect(MockSocket.opened).toEqual([]);
  expect(MockEvents.opened).toEqual([]);
  expect(unexpected).toEqual([]);
});

it('shows a web option contract pending response and keeps replay explicit', async () => {
  const { unexpected } = mockWeb();
  const page = mount('/options/flow');
  fireEvent.change(await screen.findByLabelText('流水合约 IBKR ConId'), {
    target: { value: '9001' },
  });
  fireEvent.change(screen.getByLabelText('开始时间（UTC）'), {
    target: { value: '2026-11-19T13:30' },
  });
  fireEvent.change(screen.getByLabelText('结束时间（UTC，不含）'), {
    target: { value: '2026-11-19T14:00' },
  });
  fireEvent.click(screen.getByRole('button', { name: '读取流水' }));
  expect(await screen.findByText('当前功能尚未在服务端启用。')).toBeVisible();
  expect(screen.queryByText(/finance_contract_pending/)).toBeNull();
  expect(screen.queryByText('Fixture · 示例数据')).toBeNull();
  page.unmount();
  mount('/options/flow?market=replay');
  expect(await screen.findByText('Fixture · 示例数据')).toBeVisible();
  expect(unexpected).toEqual([]);
});

it('keeps the original watchlist revision while a second writer refreshes the catalog', async () => {
  const { calls } = mockWeb();
  const adapter = createWebMarketAdapter();
  const web = adapter.web!;
  const stop = adapter.start();
  try {
    await waitFor(() => expect(web.catalog).toBe('ready'));
    const fetcher = globalThis.fetch;
    let release!: () => void;
    const headers = new Promise<void>((resolve) => {
      release = resolve;
    });
    vi.stubGlobal('fetch', async (request: Request) => {
      if (new URL(request.url).pathname === '/api/v1/me/capabilities')
        await headers;
      return fetcher(request);
    });
    const draft = [instrument];
    const pending = web.save(draft);
    draft.push('LATER.XNAS');
    const path = '/api/v1/watchlists/default';
    await fetcher(
      new Request(location.origin + path, {
        method: 'PUT',
        body: JSON.stringify({ revision: 3, instrument_ids: ['OTHER.XNAS'] }),
      }),
    );
    web.refresh();
    await waitFor(() => expect(web.saved).toEqual(['OTHER.XNAS']));
    release();
    await pending;
    const puts = calls.filter(
      (call) => call.path === path && call.request.method === 'PUT',
    );
    expect(await puts[1].request.json()).toEqual({
      revision: 3,
      instrument_ids: [instrument],
    });
    expect(web.saved).toEqual(['OTHER.XNAS']);
    expect(web.message).toBe('自选已在其他页面更新，请核对后重试。');
  } finally {
    stop();
  }
});

it('hides stale live depth, keeps historical snapshots and resumes on a fresh catalog', async () => {
  let stale = true;
  const { calls } = mockWeb(
    true,
    false,
    rows,
    undefined,
    () =>
      Response.json({
        state: 'ready',
        source,
        items: [{ instrument, stale }],
      }),
    { indexed: true },
  );
  mount('/trading');
  await screen.findByRole('table', { name: '逐笔成交' });
  const books = () =>
    calls.filter(
      ({ path, query }) =>
        path.endsWith('/market-partition-records') &&
        query.get('channel') === 'book',
    );
  expect(books()).toHaveLength(1);
  expect(depth().getByText('盘口陈旧')).toBeVisible();
  expect(depth().queryByRole('table')).toBeNull();
  expect(quotes().getByRole('table', { name: '场所最优报价' })).toBeVisible();

  const cutoff = screen.getByLabelText('结束日期（不含）');
  fireEvent.change(cutoff, { target: { value: '2026-11-21' } });
  expect(
    await screen.findByRole('table', { name: '场所订单簿' }),
  ).toBeVisible();
  expect(books().some(({ query }) => query.has('until_available_ns'))).toBe(
    true,
  );
  fireEvent.change(cutoff, { target: { value: '' } });
  expect(await screen.findByText('盘口陈旧')).toBeVisible();
  stale = false;
  act(() => MockEvents.opened.at(-1)?.frame('reset', {}));
  expect(
    await screen.findByRole('table', { name: '场所订单簿' }),
  ).toBeVisible();
});

const nextDelta = {
  ...rows[3].event,
  kind: 'delta',
  seq: (BigInt(epoch) + 5n).toString(),
  payload: { updates: [{ side: 'bid', price, quantity: '42' }] },
};

it('marks only the subscribed book live when the L1 quote has its own partition', async () => {
  const mixed = [
    ...rows,
    row(6, asOf, 'l1', { kind: 'snapshot', payload: snapshot }),
  ];
  mockWeb(true, false, mixed, undefined, undefined, { indexed: true });
  mount('/trading');
  await screen.findByRole('table', { name: '场所订单簿' });
  const socket = MockSocket.opened.at(-1)!;
  act(() => {
    socket.onopen?.();
    socket.frame({ type: 'checkpoint', after: '6' });
    socket.frame(nextDelta);
  });
  expect(socket.sent).toMatchObject([{ channel: 'book' }]);
  expect(depth().getByText(/盘口时效 实时/)).toBeVisible();
  expect(depth().getByText('42')).toBeVisible();
  expect(quotes().getByText('已更新')).not.toHaveClass('freshness-live');
  expect(quotes().getByText('报价快照')).toBeVisible();
  expect(
    quotes().getByRole('table', { name: '场所最优报价' }),
  ).toHaveTextContent(size);
  act(() => socket.onclose?.());
  expect(depth().getByText('连接中断')).toBeVisible();
  expect(quotes().getByText('已更新')).not.toHaveClass('freshness-live');
});

it('accepts the same indexed baseline after a disconnect for both depth and quotes', async () => {
  mockWeb(true, false, rows, undefined, undefined, { indexed: true });
  mount('/trading');
  await screen.findByRole('table', { name: '场所订单簿' });
  const first = MockSocket.opened.at(-1)!;
  act(() => {
    first.onopen?.();
    first.frame({ type: 'checkpoint', after: '5' });
    first.onclose?.();
  });
  expect(depth().queryByRole('table')).toBeNull();
  await waitFor(() => expect(MockSocket.opened.at(-1)).not.toBe(first), {
    timeout: 3000,
  });
  const second = MockSocket.opened.at(-1)!;
  act(() => {
    second.onopen?.();
    second.frame(rows[3].event);
    second.frame({ type: 'checkpoint', after: '5' });
    second.frame(nextDelta);
  });
  expect(second.sent).toMatchObject([{ after: '3' }]);
  expect(depth().getByText('42')).toBeVisible();
  expect(
    quotes().getByRole('table', { name: '场所最优报价' }),
  ).toHaveTextContent('42');
});

it('keeps the revised trade time and price across separate WAL pages and an original redelivery', async () => {
  const original = rows[1];
  const correction: WalRecord = {
    ...original,
    position: '3',
    event: {
      ...original.event,
      kind: 'correction',
      schema_version: '1.0',
      seq: (BigInt(original.event.seq) + 1n).toString(),
      revision: '1',
      exchange_ts: nanos('2026-11-17T12:00:01Z'),
      receive_ts: nanos('2026-11-17T12:00:02Z'),
      first_available_ts: nanos('2026-11-17T12:00:02Z'),
      payload: {
        target_epoch: original.event.epoch,
        target_seq: original.event.seq,
        replacement: {
          kind: 'trade',
          payload: { price: '110', quantity: size, side: 'unknown' },
        },
      },
    },
  };
  const path = '/api/v1/market/trades';
  const { calls } = mockWeb(
    true,
    false,
    [rows[0], original, correction, { ...original, position: '4' }],
    undefined,
    undefined,
    { pageCaps: { [path]: 1 } },
  );
  mount('/trading');
  await screen.findByRole('table', { name: '场所订单簿' });
  fireEvent.change(screen.getByLabelText('起始日期'), {
    target: { value: '2026-11-17' },
  });
  await screen.findByText('WAL 已扫描 3 条 · 位置 (1, 4]');
  const table = trades().getByRole('table');
  expect(table.querySelectorAll('tbody tr')).toHaveLength(1);
  expect(within(table).getByText('110')).toBeVisible();
  expect(table.querySelector('time')).toHaveAttribute(
    'datetime',
    '2026-11-17T12:00:01.000000000Z',
  );
  expect(
    calls
      .filter((call) => call.path === path && call.query.has('from'))
      .map((call) => call.query.get('after')),
  ).toEqual(['1', '2', '3']);
});

const selectedMarket = {
  id: instrument,
  cryptoMarket: 'binance-spot',
} as const;
const selectedOptions = { period: null, pinned: [], follow: null };
const tradePartition: Track = {
  partition: { instrument_id: instrument, source, product, channel: 'trades' },
  window: { policy: access, records: [], durable: '5', observedAt: asOf },
  kind: 'trade',
  indexed: { through: '5', latestPosition: '5', lastAvailable: asOf },
};

function projectionReply(
  records: WalRecord[],
  next_before: string | null = null,
) {
  return Response.json({
    access,
    as_of: asOf,
    records,
    next_before,
    through: '5',
    projected_through: '5',
  });
}

it.each([
  { name: 'another partition', records: [rows[0], rows[4]] },
  {
    name: 'another license',
    records: [{ ...rows[4], event: { ...rows[4].event, license: 'other' } }],
  },
  { name: 'repeated positions', records: [rows[1], rows[1], rows[4]] },
  { name: 'descending positions', records: [rows[4], rows[1]] },
  {
    name: 'ahead of the pinned cutoff',
    records: [{ ...rows[4], position: '6' }],
  },
  { name: 'zero generation', records: [{ ...rows[4], generation: '0' }] },
  { name: 'wrong cursor', records: [rows[1], rows[4]], cursor: '3' },
  { name: 'empty page with a cursor', records: [], cursor: '2' },
  {
    name: 'exclusive upper bound',
    records: [rows[4]],
    bounds: { before: '5' },
  },
  {
    name: 'outside event time',
    records: [rows[4]],
    bounds: { until_ns: rows[4].event.exchange_ts! },
  },
  {
    name: 'outside availability',
    records: [rows[4]],
    bounds: { until_available_ns: rows[4].event.first_available_ts },
  },
  {
    name: 'too many records',
    records: [rows[1], rows[4]],
    bounds: { limit: 1 },
  },
])(
  'rejects a projection page with $name',
  async ({ records, cursor, bounds }) => {
    vi.stubGlobal('fetch', async () => projectionReply(records, cursor));
    await expect(
      readPartitionRecords(
        tradePartition,
        new AbortController().signal,
        bounds,
      ),
    ).rejects.toThrow();
  },
);

it('keeps a short ordered partition page with the exact continuation', async () => {
  vi.stubGlobal('fetch', async () => projectionReply([rows[1]], '2'));
  const page = await readPartitionRecords(
    tradePartition,
    new AbortController().signal,
    { before: '5' },
  );
  expect(page.records).toEqual([rows[1]]);
  expect(page.next_before).toBe('2');
});

it.each([
  { latest_position: '6', latest_snapshot_position: '3' },
  { latest_position: '4', latest_snapshot_position: '5' },
  { latest_position: '0', latest_snapshot_position: null },
  { latest_position: '4', latest_snapshot_position: '0' },
])(
  'rejects an impossible directory position $latest_position / $latest_snapshot_position',
  async (item) => {
    vi.stubGlobal('fetch', async () =>
      Response.json({
        access,
        as_of: asOf,
        projected_through: '5',
        next_after: null,
        items: [
          {
            instrument_id: instrument,
            channel: 'book',
            venue: 'XNAS',
            asset_kind: 'stock',
            kinds: ['snapshot'],
            first_available_ts: '100',
            last_available_ts: '200',
            ...item,
          },
        ],
      }),
    );
    await expect(
      readPartitionCatalog(access, new AbortController().signal),
    ).rejects.toThrow();
  },
);

it.each([
  { product: 'another' },
  { source: 'another' },
  { license: 'other' },
  { venue: 'OTHER' },
  { receive_ts: '-1' },
  { exchange_ts: '18446744073709551616' },
  { kind: 'not_an_event' },
  { revision: '2' },
  { kind: 'reset', seq: '1' },
  {
    kind: 'correction',
    revision: '1',
    payload: {
      target_epoch: rows[0].event.epoch,
      target_seq: rows[0].event.seq,
      replacement: { kind: 'snapshot', payload: snapshot },
    },
  },
])(
  'does not checkpoint a WAL page with inconsistent event metadata %j',
  async (change) => {
    mockWeb();
    const base = globalThis.fetch;
    const checkpoint = vi.fn();
    vi.stubGlobal('fetch', async (request: Request) => {
      const response = await base(request);
      if (!new URL(request.url).pathname.endsWith('/market/wal'))
        return response;
      const data = await response.json();
      Object.assign(data.records[0].event, change);
      return Response.json(data);
    });
    await expect(
      readWindow(access, new AbortController().signal, undefined, checkpoint),
    ).rejects.toThrow();
    expect(checkpoint).not.toHaveBeenCalled();
  },
);

it('rejects a directory page beyond the requested limit', async () => {
  vi.stubGlobal('fetch', async () =>
    Response.json({
      access,
      as_of: asOf,
      projected_through: '101',
      items: Array.from({ length: 101 }, (_, index) => ({
        instrument_id: instrument,
        channel: 'book-' + String(index).padStart(3, '0'),
        venue: 'XNAS',
        asset_kind: 'stock',
        kinds: ['snapshot'],
        first_available_ts: '100',
        last_available_ts: '200',
        latest_position: String(index + 1),
        latest_snapshot_position: String(index + 1),
      })),
      next_after: null,
    }),
  );
  await expect(
    readPartitionCatalog(access, new AbortController().signal),
  ).rejects.toThrow('Oversized partition page');
});

it.each([undefined, false, ''])(
  'rejects a missing or malformed directory continuation %j',
  async (next_after) => {
    vi.stubGlobal('fetch', async () =>
      Response.json({
        access,
        as_of: asOf,
        projected_through: '5',
        items: [],
        next_after,
      }),
    );
    await expect(
      readPartitionCatalog(access, new AbortController().signal),
    ).rejects.toThrow();
  },
);

it('isolates records per partition and preserves control and correction order', () => {
  const gap: WalRecord = {
    ...rows[0],
    position: '6',
    event: {
      ...rows[0].event,
      kind: 'gap',
      payload: { reason: 'synthetic-gap', from_ts: '1', to_ts: '2' },
    },
  };
  const records = [...rows, gap];
  const result = marketTracks([
    { policy: access, durable: '6', observedAt: asOf, records },
  ]);
  expect(
    result.tracks.map((track) =>
      track.window.records.map((record) => record.position),
    ),
  ).toEqual([['1', '4', '6'], ['2', '5'], ['3']]);
  expect(result.tracks[0].snapshot).toBe(rows[3]);
  expect(result.tracks.every((track) => track.window.durable === '6')).toBe(
    true,
  );
  expect(records).toHaveLength(6);
});

function chartPage(close = price) {
  const hours = ['08', '09', '10'].map((hour) => `2026-11-20T${hour}:00:00Z`);
  return Response.json({
    series: {
      source,
      product,
      instrument_id: instrument,
      timeframe: '1h',
      adjustment: 'raw',
    },
    provenance: {
      license,
      display: 'authorized_display',
      calendar_id: 'synthetic',
      market_timezone: 'UTC',
    },
    as_of: asOf,
    next_start: null,
    indicators: [],
    coverage: { returned_closed_bars: 2, returned_provisional: false },
    rows: hours.slice(0, 2).map((open_ts, index) => ({
      bar: {
        open_ts,
        end_ts: hours[index + 1],
        open: price,
        high: '102',
        low: '99',
        close: index ? price : close,
        volume: size,
      },
      provisional: false,
      indicator_values: [],
    })),
  });
}

function pendingChart() {
  const { unexpected } = mockWeb(true, false, rows, undefined, undefined, {
    indexed: true,
  });
  const fetcher = globalThis.fetch;
  const replies: Array<(reply: Response) => void> = [];
  const jobs = vi.fn(() =>
    Response.json({
      id: 42,
      status: 'succeeded',
      request: {},
      summary: {
        currency: 'USD',
        strategy_report: {
          fills: [
            {
              instrument_id: instrument,
              fill_ts: nanos('2026-11-20T08:30:00Z'),
              side: 'buy',
              price,
              quantity: size,
            },
          ],
        },
      },
    }),
  );
  vi.stubGlobal('fetch', async (request: Request) => {
    const path = new URL(request.url).pathname;
    if (path === '/api/v1/market/chart')
      return new Promise<Response>((resolve) => replies.push(resolve));
    if (path === '/api/v1/backtests/42') return jobs();
    return fetcher(request);
  });
  return { replies, jobs, unexpected };
}

it('keeps the selected candle and fills during an authorized catalog refresh', async () => {
  const { replies, jobs, unexpected } = pendingChart();
  const adapter = createWebMarketAdapter();
  const stop = adapter.start();
  const ui = render(
    <MarketTerminal adapter={adapter} instrument={instrument} />,
  );
  try {
    await waitFor(() => expect(replies).toHaveLength(1));
    await act(async () => replies[0](chartPage()));
    const slider = await screen.findByRole('slider', { name: 'K 线时间' });
    fireEvent.change(slider, { target: { value: '0' } });
    fireEvent.click(screen.getByText('叠加与标记'));
    fireEvent.change(screen.getByLabelText('已有回测作业 ID'), {
      target: { value: '42' },
    });
    fireEvent.click(screen.getByRole('button', { name: '读取成交' }));
    const fills = await screen.findByRole('list', { name: 'K 线标记' });
    expect(fills).toHaveTextContent(price);
    const bars = adapter.history(selectedMarket, '1h')!.bars;
    const socket = MockSocket.opened.at(-1)!;
    act(() => adapter.web!.refresh());
    await waitFor(() => expect(replies).toHaveLength(2));
    expect(socket.closed).toBe(true);
    expect(adapter.read(selectedMarket)).toEqual({ availability: 'loading' });
    expect(slider).toBeInTheDocument();
    expect(screen.getByText(/暂时显示上次读取的 K 线/)).toBeVisible();
    expect(fills).toHaveTextContent(price);
    await act(async () => replies[1](chartPage()));
    await waitFor(() => expect(MockSocket.opened).toHaveLength(2));
    expect(adapter.history(selectedMarket, '1h')!.bars).toBe(bars);
    expect(slider).toHaveValue('0');
    expect(fills).toBeVisible();
    expect(jobs).toHaveBeenCalledTimes(1);

    act(() => adapter.web!.refresh());
    await waitFor(() => expect(replies).toHaveLength(3));
    const corrected = '100.123456789012345679';
    await act(async () => replies[2](chartPage(corrected)));
    await waitFor(() =>
      expect(adapter.history(selectedMarket, '1h')?.bars[0].close).toBe(
        corrected,
      ),
    );
    expect(jobs).toHaveBeenCalledTimes(1);
    act(() => adapter.web!.refresh());
    await waitFor(() => expect(replies).toHaveLength(4));
    await act(async () => replies[3](Response.json({}, { status: 403 })));
    await waitFor(() =>
      expect(adapter.history(selectedMarket, '1h')).toBeUndefined(),
    );
    expect(screen.queryByRole('slider', { name: 'K 线时间' })).toBeNull();
    expect(screen.queryByRole('list', { name: 'K 线标记' })).toBeNull();
    expect(unexpected).toEqual([]);
  } finally {
    ui.unmount();
    stop();
  }
});

it.each(['revocation', 'unwatch', 'reset', 'switch'] as const)(
  'drops retained history immediately on %s and ignores a late chart response',
  async (reason) => {
    const { replies } = pendingChart();
    const adapter = createWebMarketAdapter();
    const stop = adapter.start();
    const unwatch = adapter.watch!(selectedMarket, {
      ...selectedOptions,
      period: '1h',
    });
    try {
      await waitFor(() => expect(replies).toHaveLength(1));
      replies[0](chartPage());
      await waitFor(() =>
        expect(adapter.history(selectedMarket, '1h')?.bars).toHaveLength(2),
      );
      const prior = adapter.history(selectedMarket, '1h');
      adapter.web!.refresh();
      await waitFor(() => expect(replies).toHaveLength(2));
      expect(adapter.history(selectedMarket, '1h')).toBe(prior);
      expect(adapter.history(selectedMarket, '1d')).toBeUndefined();
      const events = MockEvents.opened.at(-1)!;
      if (reason === 'revocation')
        events.frame('permissions', {
          schema_version: '1.0',
          kind: 'permissions',
          state: 'revoked',
          products: [],
        });
      if (reason === 'unwatch') unwatch();
      if (reason === 'reset') events.frame('reset', {});
      if (reason === 'switch')
        adapter.watch!(
          { ...selectedMarket, id: 'SECOND.XNAS' },
          {
            ...selectedOptions,
            period: '1h',
          },
        );
      expect(adapter.history(selectedMarket, '1h')).toBeUndefined();
      replies[1](chartPage());
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(adapter.history(selectedMarket, '1h')).toBeUndefined();
      expect(MockSocket.opened).toHaveLength(1);
      expect(MockSocket.opened[0].closed).toBe(true);
    } finally {
      unwatch();
      stop();
    }
  },
);

it('requires the same authorized partitions and non-regressing watermarks to retain a chart', () => {
  const { window, partition } = tradePartition;
  const before = [tradePartition];
  const retains = (track: Track) =>
    sameChartAccess(instrument, before, [track]);
  expect(sameChartAccess(instrument, before, [])).toBe(false);
  expect(sameChartAccess(instrument, [], [])).toBe(false);
  expect(
    retains({ ...tradePartition, window: { ...window, durable: '10' } }),
  ).toBe(true);
  expect(
    retains({ ...tradePartition, window: { ...window, durable: '4' } }),
  ).toBe(false);
  expect(retains({ ...tradePartition, indexed: undefined })).toBe(false);
  expect(retains({ ...tradePartition, kind: 'quote' })).toBe(false);
  for (const change of [
    { source: 'other' },
    { product: 'other' },
    { instrument_id: 'SECOND.XNAS' },
    { channel: 'other' },
  ])
    expect(
      retains({ ...tradePartition, partition: { ...partition, ...change } }),
    ).toBe(false);
  for (const change of [
    { license: 'other' },
    { display_live: false },
    { record_local: false },
  ])
    expect(
      retains({
        ...tradePartition,
        window: { ...window, policy: { ...access, ...change } },
      }),
    ).toBe(false);
});

it('clears a vanished selection and its stream on the same catalog publication', async () => {
  mockWeb();
  const adapter = createWebMarketAdapter();
  const stop = adapter.start();
  const unwatch = adapter.watch!(selectedMarket, selectedOptions);
  try {
    await waitFor(() =>
      expect(adapter.read(selectedMarket).availability).toBe('ready'),
    );
    const socket = MockSocket.opened.at(-1)!;
    expect(socket.closed).toBe(false);
    const fetcher = globalThis.fetch;
    vi.stubGlobal('fetch', async (request: Request) => {
      const path = new URL(request.url).pathname;
      if (path === '/api/v1/market/products')
        return Response.json({ items: [], as_of: asOf });
      if (path === '/api/v1/market/instruments')
        return Response.json({ items: [], state: 'ready', source });
      return fetcher(request);
    });
    const stale: string[] = [];
    const unsubscribe = adapter.subscribe(() => {
      if (
        adapter.web?.catalog === 'ready' &&
        !adapter.instruments.length &&
        adapter.read(selectedMarket).availability === 'ready'
      )
        stale.push('stale');
    });
    adapter.web!.refresh();
    await waitFor(() => expect(adapter.instruments).toHaveLength(0));
    unsubscribe();
    expect(stale).toEqual([]);
    expect(socket.closed).toBe(true);
    expect(adapter.read(selectedMarket)).toEqual({ availability: 'empty' });
  } finally {
    unwatch();
    stop();
  }
});

it('discards focus, quota and line counts between authorized sessions', async () => {
  mockWeb(true, false, rows, () => Response.json(brokerBudget));
  const adapter = createWebMarketAdapter();
  const web = adapter.web!;
  const stop = adapter.start();
  await waitFor(() => expect(web.catalog).toBe('ready'));
  await web.setFocus(instrument);
  expect(web.focus).toBe(instrument);
  expect(web.quota).toBeDefined();
  expect(web.brokerBudget).toBeDefined();
  stop();
  expect(web.focus).toBeUndefined();
  expect(web.quota).toBeUndefined();
  expect(web.brokerBudget).toBeUndefined();
  expect(web.saved).toBeUndefined();
  expect(adapter.instruments).toEqual([]);
  const next = adapter.start();
  try {
    expect(web.focus).toBeUndefined();
    expect(web.quota).toBeUndefined();
  } finally {
    next();
  }
});

it('cannot deliver an old session cleanup or event to a replacement session', async () => {
  mockWeb();
  const adapter = createWebMarketAdapter();
  const first = adapter.start();
  const old = MockEvents.opened.at(-1)!;
  const second = adapter.start();
  const active = MockEvents.opened.at(-1)!;
  try {
    first();
    expect(old.closed).toBe(true);
    expect(active.closed).toBe(false);
    old.frame('permissions', { state: 'revoked' });
    await waitFor(() => expect(adapter.web!.catalog).toBe('ready'));
  } finally {
    second();
  }
});

it('aborts capability and indicator reads with the owning session and ignores late denials', async () => {
  mockWeb();
  const adapter = createWebMarketAdapter();
  const first = adapter.start();
  await waitFor(() => expect(adapter.web!.catalog).toBe('ready'));
  const fetcher = globalThis.fetch;
  const pending: Request[] = [];
  let release!: () => void;
  const ready = new Promise<void>((resolve) => {
    release = resolve;
  });
  vi.stubGlobal('fetch', async (request: Request) => {
    const path = new URL(request.url).pathname;
    if (
      path === '/api/v1/me/capabilities' ||
      path === '/api/v1/market/chart/indicators'
    ) {
      pending.push(request);
      await ready;
      return Response.json({}, { status: 401 });
    }
    return fetcher(request);
  });
  const primary = adapter.web!.save([instrument]);
  const indicators = adapter.readIndicatorCatalog!(
    new AbortController().signal,
  ).catch(() => undefined);
  await waitFor(() => expect(pending).toHaveLength(2));
  first();
  const next = adapter.start();
  try {
    await waitFor(() => expect(adapter.web!.catalog).toBe('ready'));
    release();
    await Promise.all([primary, indicators]);
    expect(pending.every((request) => request.signal.aborted)).toBe(true);
    expect(adapter.web!.catalog).toBe('ready');
    expect(adapter.web!.busy).toBe(false);
  } finally {
    release();
    next();
  }
});

it('clears the whole view when a mutation capability check loses the market product', async () => {
  const { calls } = mockWeb();
  const adapter = createWebMarketAdapter();
  const stop = adapter.start();
  try {
    await waitFor(() => expect(adapter.web!.catalog).toBe('ready'));
    const fetcher = globalThis.fetch;
    vi.stubGlobal('fetch', async (request: Request) =>
      new URL(request.url).pathname === '/api/v1/me/capabilities'
        ? Response.json({ subject: 'anonymous', products: ['market_status'] })
        : fetcher(request),
    );
    await adapter.web!.setFocus(instrument);
    expect(adapter.web!.catalog).toBe('denied');
    expect(adapter.instruments).toHaveLength(0);
    expect(adapter.web!.busy).toBe(false);
    expect(MockEvents.opened.at(-1)?.closed).toBe(true);
    expect(calls.some(({ request }) => request.method === 'PUT')).toBe(false);
  } finally {
    stop();
  }
});
