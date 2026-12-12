import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  cleanup,
  render,
  renderHook,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { MarketChart } from '../components/MarketChart';
import {
  useCalendarView,
  useCalendarWatchlist,
} from '../app/routes/CalendarView';
import type { WebMarketControls } from '../domain/market/marketData';
import {
  NextUp,
  type CalendarViewData,
} from '../features/calendar/DecisionCalendar';

afterEach(cleanup);

it('includes readable named watchlists while hiding saved instruments after permission loss', () => {
  const readGroup = vi
    .fn<NonNullable<WebMarketControls['readGroup']>>()
    .mockResolvedValue(undefined);
  const controls: WebMarketControls = {
    catalog: 'ready',
    saved: ['SYNTH.XNAS'],
    busy: false,
    readGroup,
    group: (id) =>
      id === 'us-stocks'
        ? { state: 'ready', instruments: ['SYNTH.XNAS', 'ALSO-SYNTH.XNAS'] }
        : { state: 'denied' },
    save: vi.fn(),
    setFocus: vi.fn(),
    refresh: vi.fn(),
  };
  const { result, rerender } = renderHook(useCalendarWatchlist, {
    initialProps: controls,
  });
  expect(result.current).toEqual(['SYNTH.XNAS', 'ALSO-SYNTH.XNAS']);
  expect(readGroup.mock.calls.flat()).toEqual([
    'us-stocks',
    'crypto-perps',
    'option-anomalies',
  ]);
  rerender({ ...controls, catalog: 'denied' });
  expect(result.current).toEqual([]);
  expect(readGroup).toHaveBeenCalledTimes(3);
});

it('filters relevant high events by the selected horizon and keeps stale results visible', async () => {
  const now = Date.parse('2026-11-18T12:00:00Z');
  const base = {
    id: 'synthetic-1',
    title: '合成近端',
    starts_at: '2026-11-19T01:00:00Z',
    kind: 'external',
    scope: 'issuer',
    timezone: 'America/New_York',
    status: 'unverified',
    impact: 'high',
    symbols: ['SYNTH'],
    source: { name: '合成试验' },
  } as const;
  const event = { ...base, symbols: [...base.symbols] };
  const data: CalendarViewData = {
    watching: ['SYNTH.XNAS'],
    external: 'stale',
    events: [
      event,
      {
        ...event,
        id: 'synthetic-2',
        title: '合成远端',
        starts_at: '2026-11-21T02:00:00Z',
      },
      { ...event, id: 'synthetic-3', title: '合成无关', symbols: ['OTHER'] },
      { ...event, id: 'synthetic-4', title: '合成一般', impact: 'medium' },
    ],
  };
  render(
    <MemoryRouter>
      <NextUp data={data} calendarHref="/calendar" fixedNow={now} />
    </MemoryRouter>,
  );
  const next = within(screen.getByRole('region', { name: 'Next Up' }));
  expect(next.getByText('合成近端')).toBeVisible();
  expect(next.getByText('合成远端')).toBeVisible();
  expect(next.getByText(/保留上一次结果/)).toBeVisible();
  expect(next.queryByText('合成无关')).not.toBeInTheDocument();
  expect(next.queryByText('合成一般')).not.toBeInTheDocument();
  await userEvent.selectOptions(next.getByRole('combobox'), '24');
  expect(next.queryByText('合成远端')).not.toBeInTheDocument();
  expect(next.getByText('还有 13 小时 0 分钟')).toBeVisible();
});

it('locates an existing bar from a chart event without selecting a future time', async () => {
  const firstTime = '2026-11-18T12:00:00Z';
  const lastTime = '2026-11-18T13:00:00Z';
  const candle = {
    open: '1.2300',
    high: '1.2380',
    low: '1.2280',
    close: '1.2330',
    volume: '0.0200',
  };
  render(
    <MarketChart
      bars={[
        { ...candle, time: firstTime },
        { ...candle, time: lastTime, close: '1.2350' },
      ]}
      instrument="SYNTH.XNAS"
      currency="USD"
      events={[
        { id: 'future', time: '2026-11-18T14:00:00Z', label: '合成未来' },
        { id: 'covered', time: '2026-11-18T12:30:00Z', label: '合成已发生' },
      ]}
      timeZone="UTC"
    />,
  );
  const selected = screen.getByRole('slider', { name: 'K 线时间' });
  expect(selected).toHaveAttribute(
    'aria-valuetext',
    expect.stringContaining('1.2350 USD'),
  );
  await userEvent.click(screen.getByRole('button', { name: /合成已发生/ }));
  expect(selected).toHaveAttribute(
    'aria-valuetext',
    expect.stringContaining('1.2330 USD'),
  );
  expect(screen.getByText(/图表时段之后/)).toBeVisible();
  expect(screen.queryByRole('button', { name: /合成未来/ })).toBeNull();
});

it('keeps intervals overlapping midnight and applies half-open boundaries to point events', async () => {
  const start = '2026-11-26T05:00:00Z';
  const from = '2026-11-27T00:00:00Z';
  const until = '2026-12-11T00:00:00Z';
  const events = [
    { id: 'overlap', starts_at: start, ends_at: '2026-11-27T05:00:00Z' },
    { id: 'ended', starts_at: start, ends_at: from },
    { id: 'before', starts_at: start },
    { id: 'first', starts_at: from, ends_at: null },
    { id: 'after', starts_at: until },
  ];
  const client = new QueryClient();
  vi.stubGlobal('fetch', async (request: Request) =>
    Response.json({
      events: request.url.includes('external') ? [] : events,
    }),
  );
  try {
    const { result } = renderHook(
      () => useCalendarView(undefined, false, '2026-11-27'),
      {
        wrapper: ({ children }) => (
          <QueryClientProvider client={client}>{children}</QueryClientProvider>
        ),
      },
    );
    await waitFor(() =>
      expect(result.current.events.map(({ id }) => id)).toEqual([
        'overlap',
        'first',
      ]),
    );
  } finally {
    vi.unstubAllGlobals();
    client.clear();
  }
});
