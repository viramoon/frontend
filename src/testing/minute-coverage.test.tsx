import '@testing-library/jest-dom/vitest';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import {
  QueryClient,
  QueryClientProvider,
  onlineManager,
} from '@tanstack/react-query';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { AppRoutes } from '../app/routes/AppRoutes';
import { coverageLink } from '../app/routes/coverageLinks';
import { Summary } from '../features/minute-coverage/Grid';
import { sample } from '../features/minute-coverage/fixture';
import {
  clock,
  dateLimits,
  coverageMinute,
  lastSession,
  counts,
  minuteStatus,
  reasons,
  period,
  replayDay,
  segments,
  selection,
  shift,
  validate,
  type Query,
} from '../features/minute-coverage/model';

const base: Query = {
  symbol: 'SPY',
  start: '2026-11-17',
  end: replayDay,
  detail: replayDay,
};
const path = '/market/coverage';
const endpoint = '/api/v1/market/radar/coverage';
const contract = { expiry: '2026-11-20', strike: '425.1250', right: 'P' };
const replay = path + '?market=replay&symbol=SPY';
const live = path + '?' + new URLSearchParams({ ...base, ...contract });
const clients: QueryClient[] = [];
function Address() {
  const loc = useLocation();
  return <output aria-label="地址">{loc.pathname + loc.search}</output>;
}
function locationParams() {
  return new URL(screen.getByLabelText('地址').textContent!, location.origin)
    .searchParams;
}
function mount(
  href: string,
  handler?: (url: URL) => Response | Promise<Response>,
  granted = true,
) {
  const calls: URL[] = [];
  const unexpected: string[] = [];
  const fetch = vi.fn(async (request: Request) => {
    const url = new URL(request.url);
    if (
      request.method !== 'GET' ||
      request.cache !== 'no-store' ||
      request.credentials !== 'same-origin' ||
      url.origin !== location.origin
    )
      unexpected.push(url.href);
    if (url.pathname === '/api/v1/me/capabilities')
      return Response.json(
        granted
          ? { subject: 'admin', products: ['restricted_market_data'] }
          : { subject: 'anonymous', products: [] },
      );
    calls.push(url);
    if (handler && url.pathname === endpoint) return handler(url);
    unexpected.push(url.href);
    return Response.json({}, { status: 500 });
  });
  vi.stubGlobal('fetch', fetch);
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  clients.push(client);
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[href]}>
        <AppRoutes />
        <Address />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return { calls, unexpected, fetch };
}
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  for (const client of clients.splice(0)) client.clear();
  onlineManager.setOnline(true);
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
const grid = () =>
  screen.findByRole('region', { name: '交易日分钟空洞图' }, { timeout: 6000 });
const detail = () =>
  within(screen.getByRole('complementary', { name: '分钟明细' }));
const select = (name: string | RegExp) =>
  fireEvent.click(screen.getByRole('button', { name }));
const input = (name: string, value: string) =>
  fireEvent.change(screen.getByLabelText(name), { target: { value } });

it('bounds inclusive windows, validates complete option tuples and pages over leap and DST boundaries', () => {
  const read = (params: string) =>
    selection(new URLSearchParams(params), replayDay);
  expect(read('symbol=spy&end=2007-01-01')).toEqual({
    symbol: 'SPY',
    start: '2007-01-01',
    end: '2007-01-01',
    detail: '2007-01-01',
  });
  expect(read('symbol=VX-20261216')?.symbol).toBe('VX-20261216');
  expect(read('end=2024-03-03')?.detail).toBe('2024-03-01');
  expect(shift('2024-02-28', 1)).toBe('2024-02-29');
  expect(shift('2024-03-10', 1)).toBe('2024-03-11');
  expect(period(base, 1, replayDay)).toBeUndefined();
  expect(period({ ...base, ...contract }, -1, replayDay)).toEqual({
    ...base,
    ...contract,
    start: '2026-11-14',
    end: '2026-11-16',
    detail: '2026-11-16',
  });
  expect(validate({ ...base, start: shift(base.end, -92) }, replayDay)).toBe(
    '',
  );
  expect(
    validate({ ...base, start: shift(base.end, -93) }, replayDay),
  ).toContain('93');
  for (const params of [
    'symbol=U123',
    'symbol=DU123',
    'symbol=A..A',
    'symbol=QQQ&symbol=SPY',
    'symbol=VX-20260229',
    'strike=1',
    'expiry=2026-12-18&strike=2.01',
    'expiry=2026-12-18&right=C&strike=0',
    'expiry=2026-12-18&right=C&strike=01.50',
    'expiry=2026-12-18&right=P&strike=0.0001',
    'expiry=2026-12-18&right=S&strike=2',
    'start=2026-02-30',
    'end=2026-11-20',
    'end=2006-12-31',
    'detail=2026-11-01',
    'start=2025-01-01',
  ])
    expect(read(params), params).toBeUndefined();
});
it('separates confirmed no-trade minutes from retry gaps and actual bars', () => {
  const data = sample(base);
  const day = {
    session_date: '2025-11-26',
    start_minute: 570,
    minutes: 'n'.repeat(390),
    state: 'settled_sparse',
    reason: 'no_trade_confirmed',
  };
  const short = { ...day, minutes: 'b' + 'n'.repeat(208) + 'b' };
  const retry = { ...day, minutes: 'nn', state: 'retry', reason: 'partial' };
  expect(counts([day, short, retry])).toMatchObject({
    total: 602,
    bars: 2,
    zero: 0,
    empty: 2,
  });
  expect(minuteStatus(day, 'n')).toBe('已复核无成交');
  expect(minuteStatus(short, 'b')).toBe('已返回分钟柱');
  expect(reasons.outside_lifecycle).toContain('合约有效期');
  render(<Summary data={{ ...data, days: [day], bars: [] }} />);
  expect(screen.queryByText(/无法确认是否有成交|待排查/)).toBeNull();
  expect(screen.getByText(/已复核无成交 390 分钟/)).toBeInTheDocument();
});

it('does not add unclosed, unavailable, provisional zero or archived minutes to returned bars', () => {
  const d = {
    session_date: base.end,
    start_minute: 570,
    state: 'retry',
    minutes: 'bbpzzqnnlwxrusaaff',
  };
  expect(counts([d])).toEqual({
    total: 16,
    bars: 3,
    provisional: 1,
    zero: 3,
    empty: 3,
    open: 4,
    stored: 3,
  });
  expect(segments(d).slice(0, 2)).toEqual([
    { start: 570, end: 572, code: 'b' },
    { start: 572, end: 573, code: 'p' },
  ]);
  expect(clock(segments(d).at(-1)!.end)).toBe('09:48');
});
it('keeps replay offline while selecting gaps, bars, skipped sessions and smaller windows', async () => {
  onlineManager.setOnline(false);
  const { fetch } = mount(replay);
  await grid();
  expect(detail().getByLabelText('定位分钟')).toHaveValue('09:59');
  select(/11:26–11:33/);
  expect(detail().getByLabelText('定位分钟')).toHaveValue('11:26');
  select('前一分钟');
  expect(detail().getByText('收')).toBeVisible();
  input('定位分钟', '09:30');
  expect(detail().getByRole('button', { name: '前一分钟' })).toBeDisabled();
  select(/2026-11-15 休市/);
  expect(await detail().findByText('休市日不计入应采分钟。')).toBeVisible();
  expect(detail().queryByText('收')).toBeNull();
  fireEvent.click(screen.getByText('仅看有缺口日'));
  expect(screen.queryByRole('button', { name: /2026-11-15 休市/ })).toBeNull();
  expect(
    screen.queryByRole('button', { name: /2026-11-16 已覆盖/ }),
  ).toBeNull();
  select(/2026-11-11 已阻断/);
  expect(await detail().findByText(/请核对供应商订阅权限/)).toBeVisible();
  select('近 31 天');
  await grid();
  expect(locationParams().get('start')).toBe('2026-10-20');
  select('← 前一区间');
  await grid();
  expect(locationParams().get('end')).toBe('2026-10-19');
  expect(fetch).not.toHaveBeenCalled();
});
it('validates the contract form and avoids creating holes for holidays or early closes', async () => {
  const { unexpected } = mount(replay + '&start=2025-11-27&end=2025-11-28');
  await grid();
  expect(
    screen.getByRole('button', { name: /2025-11-28 .*已过 210/ }),
  ).toBeVisible();
  expect(detail().getByLabelText('定位分钟')).toHaveAttribute('max', '12:59');
  const row = screen.getByRole('button', { name: /2025-11-28 .*已过 210/ });
  const strip = row.querySelector('.mc-strip')!;
  vi.spyOn(strip, 'getBoundingClientRect').mockReturnValue(
    new DOMRect(0, 0, 390, 12),
  );
  fireEvent.mouseMove(strip, { clientX: 350 });
  expect(screen.getByText(/15:20 · 当日已收市/)).toBeVisible();
  fireEvent.click(strip, { clientX: 350, detail: 1 });
  expect(detail().getByLabelText('定位分钟')).toHaveValue('09:30');
  select('期权');
  input('期权根', 'spxw');
  input('到期日', '2025-11-28');
  input('行权价', '0.0001');
  select('查询覆盖');
  expect(screen.getByRole('alert')).toHaveTextContent('0.001');
  input('行权价', '515.125');
  input('方向', 'P');
  select('查询覆盖');
  await grid();
  expect(screen.getByText('SPXW · 2025-11-28 · 515.125 · Put')).toBeVisible();
  fireEvent.click(screen.getByRole('link', { name: '查看底层' }));
  await grid();
  expect(locationParams().get('symbol')).toBe('SPX');
  expect(locationParams().has('strike')).toBe(false);
  expect(locationParams().get('detail')).toBe('2025-11-28');
  expect(unexpected).toEqual([]);
});
it('preserves exactly one contract, retains replay and drops unrelated parameters', () => {
  const search = '?market=replay&view=zero&root=XYZ&start=unrelated';
  const href = coverageLink(search, true, 'SPXW', replayDay, contract);
  const params = new URL(href, location.origin).searchParams;
  expect(Object.fromEntries(params)).toEqual({
    market: 'replay',
    symbol: 'SPXW',
    detail: replayDay,
    end: replayDay,
    ...contract,
  });
  expect(coverageLink(search, true, 'VIXW')).toBe(
    path + '?market=replay&symbol=VIX',
  );
});
it('queries only the private Web endpoint, removes prior detail on a day change, and hides stale prices on denial', async () => {
  let finish!: (r: Response) => void;
  const deferred = new Promise<Response>((resolve) => {
    finish = resolve;
  });
  let n = 0;
  const page = sample({ ...base, ...contract });
  const { calls, unexpected } = mount(live, () => {
    if (++n === 1) return Response.json(page);
    if (n === 2) return deferred;
    return Response.json({ message: 'hidden upstream text' }, { status: 403 });
  });
  await grid();
  expect(Object.fromEntries(calls[0].searchParams)).toEqual({
    ...base,
    ...contract,
  });
  select('前一分钟');
  expect(detail().getByText('临时零成交')).toBeVisible();
  expect(detail().queryByText('收')).toBeNull();
  select('前一分钟');
  expect(detail().getByText('收')).toBeVisible();
  select(/2026-11-18 /);
  expect(await detail().findByText('正在读取分钟明细…')).toBeVisible();
  expect(detail().queryByText('收')).toBeNull();
  expect(calls[1].searchParams.get('detail')).toBe('2026-11-18');
  const next = sample({ ...base, ...contract, detail: '2026-11-18' });
  next.bars[0].open = '1.234567890123456789';
  await act(async () => {
    finish(Response.json(next));
    await deferred;
  });
  input('定位分钟', '09:30');
  expect(await detail().findByText('1.234567890123456789')).toBeVisible();
  select('刷新');
  expect(await screen.findByRole('alert')).toHaveTextContent('已隐藏数据');
  expect(screen.queryByText('1.234567890123456789')).toBeNull();
  expect(screen.queryByText('hidden upstream text')).toBeNull();
  expect(screen.queryByRole('region', { name: '交易日分钟空洞图' })).toBeNull();
  expect(unexpected).toEqual([]);
});
it('never opens a private ledger for an anonymous viewer', async () => {
  const { calls } = mount(live, undefined, false);
  expect(await screen.findByLabelText('管理令牌')).toBeVisible();
  expect(calls).toEqual([]);
});
it('does not revive a previous overview while rechecking after a denied detail request', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-11-19T19:00:00Z'));
  const days = { ...base, start: shift(replayDay, -13) };
  let finish!: (r: Response) => void;
  const deferred = new Promise<Response>((resolve) => {
    finish = resolve;
  });
  const denied = () => Response.json({}, { status: 403 });
  let n = 0;
  const { calls } = mount(path + '?' + new URLSearchParams(days), () => {
    if (++n === 1) return Response.json(sample(days));
    return n === 2 ? denied() : deferred;
  });
  await grid();
  select(/2026-11-18 /);
  expect(await screen.findByRole('alert')).toHaveTextContent('已隐藏数据');
  select('近 14 天');
  await waitFor(() => expect(calls.length).toBe(3));
  expect(calls[2].href).toBe(calls[0].href);
  expect(screen.queryByText('已收分钟柱')).toBeNull();
  expect(screen.queryByLabelText('交易日分钟空洞图')).toBeNull();
  await act(async () => {
    finish(denied());
    await deferred;
  });
  expect(await screen.findByRole('alert')).toHaveTextContent('已隐藏数据');
});
it('rolls a default live window on New York midnight and keeps an explicit window pinned', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-11-20T04:59:59Z'));
  const { calls } = mount(path + '?symbol=SPY', (url) =>
    Response.json(sample(Object.fromEntries(url.searchParams) as Query)),
  );
  await grid();
  expect(calls[0].searchParams.get('end')).toBe('2026-11-19');
  vi.setSystemTime(new Date('2026-11-20T05:00:01Z'));
  fireEvent.focus(window);
  await waitFor(() =>
    expect(calls.at(-1)?.searchParams.get('end')).toBe('2026-11-20'),
  );
  await grid();
  expect(screen.getByLabelText('结束日期')).toHaveValue('2026-11-20');
  select('近 14 天');
  vi.setSystemTime(new Date('2026-11-21T05:00:01Z'));
  fireEvent(document, new Event('visibilitychange'));
  expect(screen.getByLabelText('结束日期')).toHaveAttribute(
    'max',
    '2026-11-21',
  );
  expect(screen.getByLabelText('结束日期')).toHaveValue('2026-11-20');
  expect(screen.queryByText('每分钟刷新')).toBeNull();
});
it('maps the root to a cash name when switching the form to the underlying', async () => {
  mount(coverageLink('', true, 'NDXP', replayDay, contract));
  await grid();
  select('底层');
  select('查询覆盖');
  await grid();
  expect(screen.getByLabelText('标的代码')).toHaveValue('NDX');
  expect(locationParams().get('symbol')).toBe('NDX');
  expect(locationParams().has('expiry')).toBe(false);
});
it('rejects responses for a different contract even on a successful transport', async () => {
  mount(live, () =>
    Response.json(sample({ ...base, ...contract, right: 'C' })),
  );
  expect(
    await screen.findByText(/返回的标的或日期与所选条件不一致/),
  ).toBeVisible();
  expect(screen.queryByRole('region', { name: '交易日分钟空洞图' })).toBeNull();
});

it('separates dated contract families from options and retains signed index bars', () => {
  for (const root of [
    'VX',
    'VXM',
    'ES',
    'NQ',
    'RTY',
    'SOFR',
    '6E',
    'YM',
    'ZN',
    'ZB',
    'GC',
    'CL',
  ]) {
    const symbol = root + '-20261218';
    expect(selection(new URLSearchParams({ symbol }), replayDay)?.symbol).toBe(
      symbol,
    );
    expect(sample({ ...base, symbol }).asset).toBe('future');
    expect(validate({ ...base, symbol, ...contract }, replayDay)).not.toBe('');
    expect(
      selection(new URLSearchParams({ symbol: root + '-20260229' }), replayDay),
    ).toBeUndefined();
  }
  for (const symbol of [
    'INDU',
    'TICK-NASD',
    'TRIN-NYSE',
    'AD-NASD',
    'VOL-NYSE',
  ]) {
    const data = sample({ ...base, symbol });
    expect(data.asset).toBe('index');
    expect(data.bars[0].volume).toBeNull();
    if (symbol === 'TICK-NASD') {
      expect(data.bars[0].open).toBe('-2');
      expect(data.bars[2].open).toBe('0');
    }
  }
  expect(coverageMinute(18 * 60, true)).toBe(0);
  expect(coverageMinute(0, true)).toBe(360);
  expect(clock(1380, true)).toBe('17:00');
  expect(clock(1140, true)).toBe('13:00');
  expect(clock(570, false)).toBe('09:30');
});

it('advances only the futures date ceiling at 18:00 in New York across both offsets', () => {
  for (const [date, utc] of [
    ['2026-07-02', 22],
    ['2026-11-19', 23],
  ] as const) {
    const boundary = Date.parse(date + 'T' + utc + ':00:00Z');
    const before = dateLimits(false, new Date(boundary - 1));
    const after = dateLimits(false, new Date(boundary));
    expect(lastSession(before, '6E-20261218')).toBe(date);
    expect(lastSession(after, '6E-20261218')).toBe(shift(date, 1));
    expect(lastSession(after, 'SPY')).toBe(date);
    expect(lastSession(after, 'TICK-NYSE')).toBe(date);
  }
});

it('positions extended futures at the prior evening, across midnight and at the actual close', async () => {
  const { fetch } = mount(
    path + '?market=replay&symbol=6E-20261218&start=2026-11-16&end=2026-11-16',
  );
  await grid();
  expect(screen.queryByRole('link', { name: /期权热力图/ })).toBeNull();
  expect(detail().getByLabelText('定位分钟')).toHaveValue('18:00');
  expect(detail().getByLabelText('定位分钟')).toHaveAttribute('max', '16:59');
  expect(detail().getByText(/纽约日期 2026-11-15/)).toBeVisible();
  input('定位分钟', '23:59');
  expect(detail().getByText('前日 23:59–00:00')).toBeVisible();
  select('后一分钟');
  expect(detail().getByText(/纽约日期 2026-11-16/)).toBeVisible();
  expect(detail().getByLabelText('定位分钟')).toHaveValue('00:00');
  expect(detail().getByRole('slider')).toHaveValue('360');
  input('定位分钟', '16:59');
  expect(detail().getByRole('button', { name: '后一分钟' })).toBeDisabled();
  input('定位分钟', '17:00');
  expect(detail().getByLabelText('定位分钟')).toHaveValue('16:59');
  input('标的代码', 'VXM-20261218');
  input('开始日期', '2025-11-28');
  input('结束日期', '2025-11-28');
  select('查询覆盖');
  await grid();
  expect(detail().getByLabelText('定位分钟')).toHaveAttribute('max', '12:59');
  expect(detail().getByRole('slider')).toHaveAttribute('max', '1139');
  expect(fetch).not.toHaveBeenCalled();
});

it('aligns legacy VX cash sessions inside the new overnight grid without changing ledger offsets', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-11-19T19:00:00Z'));
  const q = {
    ...base,
    symbol: 'VX-20261216',
    start: '2026-11-16',
    end: '2026-11-17',
    detail: '2026-11-16',
  };
  mount(path + '?' + new URLSearchParams(q), () => {
    const page = sample(q);
    page.days[0].start_minute = 570;
    page.days[0].minutes = 'b'.repeat(390);
    page.bars = page.bars.filter((b) => b.minute >= 570 && b.minute < 960);
    return Response.json(page);
  });
  await grid();
  expect(detail().getByLabelText('定位分钟')).toHaveValue('09:30');
  const row = screen.getByRole('button', { name: /2026-11-16 .*已过 390/ });
  const strip = row.querySelector('.mc-strip')!;
  vi.spyOn(strip, 'getBoundingClientRect').mockReturnValue(
    new DOMRect(0, 0, 1380, 12),
  );
  fireEvent.mouseMove(strip, { clientX: 10 });
  expect(screen.getByText(/前日 18:10 · 当日未开市/)).toBeVisible();
  fireEvent.click(strip, { clientX: 990, detail: 1 });
  expect(detail().getByLabelText('定位分钟')).toHaveValue('10:30');
  expect(detail().getByRole('slider')).toHaveValue('630');
});

it('rechecks the active session date at 18:00 and narrows IB gap navigation back to the stock date', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-11-19T22:59:59Z'));
  const { calls } = mount(path + '?symbol=6E-20261218', (url) => {
    const q = Object.fromEntries(url.searchParams) as Query;
    const page = sample(q);
    return Response.json({
      ...page,
      watermarks: {
        source: 'ib',
        gaps: 1,
        sample_gap_symbols: ['INDU'],
      },
    });
  });
  await grid();
  expect(calls[0].searchParams.get('end')).toBe('2026-11-19');
  vi.setSystemTime(new Date('2026-11-19T23:00:00Z'));
  fireEvent.focus(window);
  await waitFor(() =>
    expect(calls.at(-1)?.searchParams.get('end')).toBe('2026-11-20'),
  );
  await grid();
  select('INDU');
  await waitFor(() =>
    expect(calls.at(-1)?.searchParams.get('symbol')).toBe('INDU'),
  );
  expect(calls.at(-1)?.searchParams.get('end')).toBe('2026-11-19');
  expect(calls.at(-1)?.searchParams.get('detail')).toBe('2026-11-19');
});

it('keeps option gap samples informational and displays extended settled sparse minute counts', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-11-19T19:00:00Z'));
  const q = { ...base, symbol: 'ES-20261218' };
  const page = sample(q);
  page.days[2].receipt = {
    settled_sparse: true,
    settled_sparse_detail: {
      observed_minutes: 6,
      expected_minutes: 1380,
      confirmations: 2,
    },
    archive_replicas_verified: false,
    research_snapshot_published: false,
    attempt_count: 2,
  };
  mount(path + '?' + new URLSearchParams(q), () =>
    Response.json({
      ...page,
      watermarks: {
        source: 'options',
        gaps: 1,
        sample_gap_symbols: ['SPXW'],
      },
    }),
  );
  await grid();
  expect(screen.getByText('实测 6 / 应采 1380 分钟 · 2 次确认')).toBeVisible();
  expect(screen.getByText('SPXW')).toBeVisible();
  expect(screen.queryByRole('button', { name: 'SPXW' })).toBeNull();
});

it('keeps the published UTC gap interval on a licensed option and removes it on a ledger outage', async () => {
  const snapshot = sample({ ...base, ...contract });
  const span = {
    start: replayDay + 'T16:26:00.000000001Z',
    end: replayDay + 'T16:33:00.000000001Z',
    reason: 'pending_backfill' as const,
  };
  snapshot.gap_spans = [span];
  let reads = 0;
  const { calls, unexpected } = mount(live, () =>
    ++reads === 1
      ? Response.json(snapshot)
      : Response.json({}, { status: 503 }),
  );
  await grid();
  const gaps = within(screen.getByRole('region', { name: '缺口区间' }));
  expect(gaps.getByText(span.start)).toHaveAttribute('datetime', span.start);
  expect(gaps.getByText(span.end)).toHaveAttribute('datetime', span.end);
  expect(gaps.getByText('待补采')).toHaveAttribute(
    'data-gap-reason',
    span.reason,
  );
  select('刷新');
  expect(await screen.findByRole('alert')).toHaveTextContent(
    '本地分钟账本不可用',
  );
  expect(screen.queryByRole('region', { name: '缺口区间' })).toBeNull();
  expect(screen.queryByText(span.start)).toBeNull();
  expect(calls).toHaveLength(2);
  expect(unexpected).toEqual([]);
});

it('keeps the last tradable minute of a dated future separate from the inactive tail', async () => {
  const date = '2026-09-18';
  const q = { symbol: 'ES-20260918', start: date, end: date, detail: date };
  const block = {
    session_date: date,
    state: 'retry',
    reason: 'partial',
    start_minute: 0,
    last_trade_at: '2026-09-18T13:30:00Z',
    minutes: 'n'.repeat(929) + 'b' + 'o'.repeat(450),
  };
  const last = {
    minute: 929,
    open: '1',
    high: '2',
    low: '1',
    close: '1.125',
    volume: '3',
  };
  const { unexpected } = mount(path + '?' + new URLSearchParams(q), () =>
    Response.json({ ...sample(q), days: [block], bars: [last] }),
  );
  await grid();
  expect(counts([block])).toMatchObject({
    total: 930,
    bars: 1,
    empty: 929,
    open: 0,
    zero: 0,
  });
  expect(detail().getByText(/最后交易时刻.*09:30:00/)).toBeVisible();
  input('定位分钟', '09:29');
  expect(detail().getByText('1.125')).toBeVisible();
  select('后一分钟');
  expect(detail().getByText('已过最后交易时刻')).toBeVisible();
  expect(detail().queryByText('1.125')).toBeNull();
  expect(detail().getByText(/不计入应采分钟/)).toBeVisible();
  expect(unexpected).toEqual([]);
});

it('does not display an unverified or displaced final session suffix', async () => {
  const date = '2026-09-18';
  const q = { symbol: 'ES-20260918', start: date, end: date, detail: date };
  const block = {
    session_date: date,
    state: 'retry',
    reason: 'partial',
    start_minute: 0,
    last_trade_at: '2026-09-18T13:30:00Z',
    minutes: 'n'.repeat(929) + 'o'.repeat(451),
  };
  mount(path + '?' + new URLSearchParams(q), () =>
    Response.json({ ...sample(q), days: [block], bars: [] }),
  );
  expect(await screen.findByRole('alert')).toBeVisible();
  expect(screen.queryByRole('complementary', { name: '分钟明细' })).toBeNull();
});

it('keeps the full final trading instant and shows no elapsed minutes before the first minute closes', async () => {
  const date = '2025-03-21';
  const q = { symbol: 'ES-20250321', start: date, end: date, detail: date };
  const cutoff = '2025-03-21T13:30:00.123456789Z';
  const page = sample(q);
  page.as_of = '2025-03-20T22:01:01.999999999Z';
  page.days = [
    {
      session_date: date,
      state: 'pending',
      start_minute: 0,
      last_trade_at: cutoff,
      minutes: 'f'.repeat(930) + 'o'.repeat(450),
    },
  ];
  const { calls, unexpected } = mount(path + '?' + new URLSearchParams(q), () =>
    Response.json(page),
  );
  await grid();
  expect(detail().getByText(/最后交易时刻.*09:30:00\.123456789/)).toBeVisible();
  expect(detail().getByText(cutoff)).toHaveAttribute('datetime', cutoff);
  expect(detail().getByText('所选交易日尚无已收完的分钟。')).toBeVisible();
  expect(detail().queryByText('已过时段没有发现缺口。')).toBeNull();
  expect(
    screen.getByRole('button', { name: /有柱 0，已过 0 分钟/ }),
  ).toBeVisible();
  input('定位分钟', '09:29');
  expect(detail().getByText('尚未收完')).toBeVisible();
  select('后一分钟');
  expect(detail().getByText('已过最后交易时刻')).toBeVisible();
  fireEvent.click(screen.getByText('仅看有缺口日'));
  expect(screen.getByText('所选区间没有符合条件的缺口。')).toBeVisible();
  expect(calls).toHaveLength(1);
  expect(unexpected).toEqual([]);
});

it('preserves the short winter session receipt and clears the exact cutoff on display denial', async () => {
  const date = '2025-11-28';
  const q = { symbol: 'ES-20251128', start: date, end: date, detail: date };
  const cutoff = '2025-11-28T14:30:00Z';
  const page = sample(q);
  page.as_of = '2025-11-28T22:00:02Z';
  page.days = [
    {
      session_date: date,
      state: 'settled_sparse',
      start_minute: 0,
      last_trade_at: cutoff,
      minutes: 'n'.repeat(930) + 'o'.repeat(210),
      receipt: {
        settled_sparse: true,
        settled_sparse_detail: {
          expected_minutes: 1140,
          observed_minutes: 0,
          confirmations: 2,
        },
        archive_replicas_verified: false,
        research_snapshot_published: false,
        attempt_count: 2,
      },
    },
  ];
  let reads = 0;
  const { calls, unexpected } = mount(
    path + '?' + new URLSearchParams(q),
    () =>
      ++reads === 1 ? Response.json(page) : Response.json({}, { status: 403 }),
  );
  await grid();
  expect(detail().getByText(/原账时段 1140 分钟/)).toBeVisible();
  expect(
    detail().getByText(/最后交易时刻.*09:30:00（纽约时间）/),
  ).toBeVisible();
  expect(detail().getByText(cutoff)).toHaveAttribute('datetime', cutoff);
  expect(screen.getByText(/已复核无成交 930 分钟/)).toBeVisible();
  select('刷新');
  expect(await screen.findByRole('alert')).toHaveTextContent('已隐藏数据');
  expect(screen.queryByText(cutoff)).toBeNull();
  expect(screen.queryByRole('complementary', { name: '分钟明细' })).toBeNull();
  expect(calls).toHaveLength(2);
  expect(unexpected).toEqual([]);
});

it('binds MINI to its own ledger, visible retry receipt and query scope', async () => {
  const day = '2025-07-03';
  const query = { ...base, start: day, end: day, detail: day };
  const mini = sample({ ...query, product: 'mini' });
  mini.days[0] = {
    session_date: day,
    state: 'retry',
    start_minute: 570,
    reason: 'empty',
    minutes: 'n'.repeat(210),
    receipt: {
      attempt_count: 0,
      archive_replicas_verified: false,
      research_snapshot_published: false,
      due_ms: Date.parse('2025-07-03T18:00:00Z'),
      failure_cause: 'empty',
      settled_sparse: false,
    },
  };
  mini.bars = [];
  const { calls, unexpected } = mount(
    path + '?' + new URLSearchParams(query),
    (url) =>
      Response.json(
        url.searchParams.get('symbol') === 'EQUS.MINI:SPY'
          ? mini
          : sample(query),
      ),
  );
  await grid();
  input('底层来源', 'mini');
  select('查询覆盖');
  await grid();
  expect(locationParams().get('product')).toBe('mini');
  expect(Object.fromEntries(calls.at(-1)!.searchParams)).toEqual({
    ...query,
    symbol: 'EQUS.MINI:SPY',
  });
  expect(detail().getByText('待重试缺口')).toBeVisible();
  expect(detail().getByText('2025-07-03 18:00:00 UTC')).toBeVisible();
  expect(
    detail().getByRole('button', { name: /09:30–13:00\s*已查未返回\s*210 分/ }),
  ).toBeVisible();
  expect(screen.queryByText('核对水位与分区回执')).toBeNull();
  expect(screen.queryByText('研究快照未发布')).toBeNull();
  expect(screen.queryByText(/已尝试 0 次/)).toBeNull();
  input('底层来源', 'ib');
  select('查询覆盖');
  await grid();
  expect(locationParams().has('product')).toBe(false);
  expect(calls.at(-1)!.searchParams.get('symbol')).toBe('SPY');
  expect(screen.getByText('核对水位与分区回执')).toBeVisible();
  expect(unexpected).toEqual([]);
});

it('rejects unsupported MINI combinations and mismatched legacy replies', async () => {
  for (const params of [
    'product=mini&symbol=SPX',
    'product=mini&symbol=ES-20261218',
    'product=summary',
    'product=mini&product=mini',
    'product=mini&expiry=2026-11-20&strike=425&right=P',
  ])
    expect(selection(new URLSearchParams(params), replayDay)).toBeUndefined();
  mount(path + '?' + new URLSearchParams({ ...base, product: 'mini' }), () =>
    Response.json(sample(base)),
  );
  expect(
    await screen.findByText(/返回的标的或日期与所选条件不一致/),
  ).toBeVisible();
  expect(screen.queryByRole('region', { name: '交易日分钟空洞图' })).toBeNull();
});
