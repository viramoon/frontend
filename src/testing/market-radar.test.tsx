import '@testing-library/jest-dom/vitest';
import {
  onlineManager,
  QueryClient,
  QueryClientProvider,
} from '@tanstack/react-query';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { MemoryRouter, useLocation, useNavigate } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { AppRoutes } from '../app/routes/AppRoutes';
import { marketReadSignal } from '../api/adminWeb';
import { replayRadar, replayAlerts, replayOi } from '../features/radar/fixture';
import {
  checkInterest,
  compareUnsigned,
  exact,
  radarSearch,
  radarSelection,
  type RadarQuery,
} from '../features/radar/model';
import { quoteMarker } from '../features/radar/Prints';

const path = '/market/radar';
const api = '/api/v1' + path;
const today = '2026-11-19';
const query = { root: 'SPXW', expiry: today };
const clients: QueryClient[] = [];
const failure = (status: number) =>
  Response.json(
    { error: { code: 'unavailable', message: 'never show raw upstream text' } },
    { status },
  );
function Location() {
  const navigate = useNavigate();
  const current = useLocation();
  return (
    <>
      <output aria-label="页面地址">{current.pathname + current.search}</output>
      <button onClick={() => void navigate(-1)}>测试后退</button>
    </>
  );
}
type Handler = (url: URL, request: Request) => Response | Promise<Response>;
function mount(search: string, handle?: Handler, admin = true) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  clients.push(client);
  const unexpected: string[] = [];
  const urls: URL[] = [];
  const fetch = vi.fn(async (request: Request) => {
    const url = new URL(request.url);
    if (
      url.origin !== location.origin ||
      request.method !== 'GET' ||
      request.credentials !== 'same-origin' ||
      request.cache !== 'no-store'
    )
      unexpected.push(url.href);
    if (url.pathname === '/api/v1/me/capabilities')
      return Response.json(
        admin
          ? { subject: 'admin', products: ['restricted_market_data'] }
          : { subject: 'anonymous', products: [] },
      );
    urls.push(url);
    if (handle) return handle(url, request);
    unexpected.push(url.href);
    return failure(500);
  });
  vi.stubGlobal('fetch', fetch);
  const view = render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path + search]}>
        <AppRoutes />
        <Location />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return { client, fetch, urls, unexpected, view };
}
const urlText = () => screen.getByLabelText('页面地址').textContent!;
const change = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
const click = (name: string) =>
  fireEvent.click(screen.getByRole('button', { name }));
const viewLink = (name: string) =>
  fireEvent.click(
    within(screen.getByRole('navigation', { name: '市场雷达视图' })).getByRole(
      'link',
      { name },
    ),
  );
const pool = () => screen.findByRole('table', { name: '候选池与实时覆盖' });
const tape = () => screen.findByRole('table', { name: '大单成交明细' });
const oi = () => screen.findByRole('table', { name: '两日 OI 明细' });
const fromQuery = (url: URL) => Object.fromEntries(url.searchParams);

afterEach(() => {
  cleanup();
  onlineManager.setOnline(true);
  for (const c of clients.splice(0)) c.clear();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it('keeps market amounts lossless and does not project a trade outside the book', () => {
  expect(exact('9007199254740993.120', true)).toBe(
    '+9,007,199,254,740,993.120',
  );
  expect(exact(null)).toBe('—');
  expect(exact('0', true)).toBe('0');
  expect(
    compareUnsigned('9007199254740993.2', '9007199254740993.1999999999999'),
  ).toBe(1);
  expect(compareUnsigned('6.0500', '6.05')).toBe(0);
  const q = {
    bid: '1.00000000000000001',
    ask: '1.00000000000000005',
    price: '1.00000000000000004',
  };
  expect(quoteMarker(q)).toBe('7500');
  expect(quoteMarker({ ...q, price: '1' })).toBeNull();
  expect(quoteMarker({ ...q, bid: null })).toBeNull();
  expect(quoteMarker({ ...q, bid: q.ask })).toBeNull();
});

it('roundtrips applied alert filters and rejects ambiguous dates, cursors, account-like keys or invalid views', () => {
  const parse = (s: string) => radarSelection(new URLSearchParams(s));
  const selection = parse(
    'view=tape&symbol=spx&session_date=' +
      today +
      '&kind=cluster&taker=sell&min_premium=111111&expiry=2026-12-04',
  )!;
  expect(selection.symbol).toBe('SPX');
  expect(parse(radarSearch(selection, 'market=replay'))).toEqual(selection);
  for (const s of [
    'symbol=DU1234',
    'symbol=U1234',
    'symbol=../SPY',
    'scope=constructor',
    'view=toString',
    'offset=100001',
    'symbol=SPY&symbol=SPX',
    'market=replay&market=real',
    'view=tape&before=untrusted',
    'view=tape&kind=constructor&session_date=' + today,
    'view=tape&session_date=' + today + '&min_premium=1e6',
    'view=tape&session_date=' + today + '&taker=buy&taker=sell',
    'view=tape&session_date=' + today + '&expiry=2026-11-18',
    'view=tape&scope=live',
    'view=signals&offset=0',
    'view=oi&symbol=SPX',
    'view=oi&root=SPX&expiry=2026-02-30',
    'view=oi&root=VIXW&expiry=' + today + '&session_date=' + today,
    'view=oi&root=SPXW&expiry=' +
      today +
      '&session_date=' +
      today +
      '&compare_date=' +
      today,
  ])
    expect(parse(s), s).toBeNull();
  expect(checkInterest({ ...query, session_date: today })).toBeNull();
});

it('never compares synthetic OI with a future session or changes the count when a day switches columns', () => {
  const latest = replayOi(query);
  const yesterday = replayOi({ ...query, session_date: '2026-11-18' });
  expect(yesterday.current).toEqual(latest.previous);
  for (const r of latest.rows) {
    const same = yesterday.rows.find(
      (a) => a.right === r.right && a.strike === r.strike,
    );
    expect(same?.current).toBe(r.previous);
  }
  expect(latest.rows.some((r) => r.current === '0')).toBe(true);
  expect(latest.rows.some((r) => r.previous == null && r.change == null)).toBe(
    true,
  );
  const unavailable = replayOi({ ...query, session_date: '2026-11-16' });
  expect(unavailable.rows).toHaveLength(0);
  expect(unavailable.previous.published).toBe('2026-11-13');
  expect(replayOi({ ...query, root: 'NONE' }).matched).toBe(0);
});

it('bounds default OI dates by the fixture clock and the actual AM trading day', async () => {
  const far = { root: 'FAR', expiry: '2027-06-18' };
  const same = { ...far, compare_date: today };
  const url = '?market=replay&view=oi&' + new URLSearchParams(same);
  expect(radarSelection(new URLSearchParams(url))).toBeNull();
  expect(() => replayOi(same)).toThrow(/比较日必须早于/);
  expect(() => replayOi({ ...far, session_date: '2026-11-20' })).toThrow(
    /回放日期/,
  );
  expect(() =>
    replayOi({ root: 'VIX', expiry: today, compare_date: '2026-11-18' }),
  ).toThrow(/比较日必须早于/);
  expect(() => replayOi({ ...far, compare_date: '2026-11-15' })).toThrow(
    /工作日/,
  );
  expect(replayOi(far).current.published).toBe(today);
  const { fetch } = mount('?market=replay&view=oi');
  await screen.findByText('ThetaData · 两日持仓量');
  change('期权根', far.root);
  change('到期日', far.expiry);
  change('比较日 · 可选', today);
  click('对比持仓量');
  expect(screen.getByRole('alert')).toHaveTextContent('比较日必须早于');
  expect(screen.queryByRole('table')).not.toBeInTheDocument();
  expect(fetch).not.toHaveBeenCalled();
});

it('warns on failed protection list reads outside the collapsed details without warning when disabled', async () => {
  let positions = 'offline';
  mount('', () => Response.json({ ...replayRadar({}), positions }));
  await pool();
  expect(screen.getByText(/持仓保护名单离线/)).toBeVisible();
  positions = 'disabled';
  click('刷新');
  await waitFor(() =>
    expect(screen.queryByText(/没有持仓保护/)).not.toBeInTheDocument(),
  );
});

it('keeps replay offline across selection, drilldowns, signals and missed observations', async () => {
  onlineManager.setOnline(false);
  const { fetch } = mount('?market=replay');
  const table = await pool();
  expect(await screen.findByText('Fixture · 示例数据')).toBeVisible();
  expect(table.querySelectorAll('tbody tr')).toHaveLength(25);
  fireEvent.click(within(table).getByRole('button', { name: 'SPY' }));
  expect(screen.getByText('RSI · 1 分 / 5 分')).toBeVisible();
  expect(screen.getByText('历史停查')).toBeVisible();
  fireEvent.click(screen.getByRole('link', { name: '下一页' }));
  await screen.findByText('26–50 / 120');
  expect(urlText()).toContain('offset=25');
  fireEvent.click(screen.getByRole('link', { name: '0DTE' }));
  expect(urlText()).toContain('scope=expiring');
  expect(urlText()).not.toContain('offset=');
  const series = await screen.findByRole('link', {
    name: 'SPXW 2026-11-19 两日 OI',
  });
  expect(
    screen.getByRole('link', { name: 'SPX 2026-11-20 两日 OI' }),
  ).toBeVisible();
  fireEvent.click(series);
  expect((await oi()).querySelectorAll('tbody tr')).toHaveLength(25);
  click('下一页');
  expect((await oi()).querySelectorAll('tbody tr')).toHaveLength(13);
  change('合约方向', 'P');
  change('搜索行权价', '6100');
  const filtered = await oi();
  expect(filtered.querySelectorAll('tbody tr')).toHaveLength(1);
  expect(filtered).toHaveTextContent('6,100');
  viewLink('信号与调度');
  expect(
    await screen.findByRole('table', { name: '实时发出记录' }),
  ).toHaveTextContent('QQQ');
  viewLink('盘后复盘');
  await screen.findByText('未知 482');
  click('仅漏报');
  const review = screen.getByRole('table', { name: '复盘信号明细' });
  expect(review.querySelectorAll('tbody tr')).toHaveLength(1);
  expect(review).toHaveTextContent('FAR');
  expect(fetch).not.toHaveBeenCalled();
});

it('gates private reads on admin permissions and validates queries before touching the market API', async () => {
  const anonymous = mount('', undefined, false);
  await screen.findByText('此页面需要 web 管理员会话。');
  expect(anonymous.urls).toEqual([]);
  anonymous.view.unmount();
  const invalid = mount('?view=tape&symbol=A&symbol=B');
  expect(await screen.findByRole('alert')).toHaveTextContent('查询条件无效');
  expect(invalid.urls).toEqual([]);
});

it('sends a normalized, paged, private pool query and hides the old page on a later denial', async () => {
  let denied = false;
  const { client, urls, unexpected, view } = mount(
    '?scope=live&symbol=spy',
    (url) => {
      if (url.pathname !== api) throw new Error(url.pathname);
      const params = fromQuery(url);
      return denied
        ? failure(403)
        : Response.json(
            replayRadar({
              symbol: params.symbol,
              scope: 'live',
              limit: 25,
              offset: 0,
            }),
          );
    },
  );
  expect(await pool()).toHaveTextContent('SPY');
  expect(fromQuery(urls[0])).toEqual({
    scope: 'live',
    symbol: 'SPY',
    offset: '0',
    limit: '25',
  });
  change('精确查询底层标的', ' bad/name ');
  click('查询');
  expect(screen.getByRole('alert')).toHaveTextContent('请用字母开头的底层代码');
  expect(urls).toHaveLength(1);
  change('精确查询底层标的', ' qqq ');
  click('查询');
  await screen.findByRole('button', { name: 'QQQ' });
  expect(fromQuery(urls.at(-1)!)).toEqual({
    scope: 'live',
    symbol: 'QQQ',
    offset: '0',
    limit: '25',
  });
  denied = true;
  click('刷新');
  await screen.findByText('没有行情展示权限');
  expect(screen.queryByRole('table')).not.toBeInTheDocument();
  expect(screen.queryByText(/Fixture|never show raw/)).not.toBeInTheDocument();
  expect(unexpected).toEqual([]);
  view.unmount();
  await waitFor(() =>
    expect(
      client.getQueryCache().findAll({ queryKey: ['options-web'] }),
    ).toHaveLength(0),
  );
});

it.each([
  [429, '已达到请求上限'],
  [503, '雷达尚未启用或暂不可用'],
  [504, '未能读取最新数据'],
] as const)(
  'recovers from %i only with authorized live data',
  async (code, label) => {
    let up = false;
    const { urls, unexpected } = mount('', () =>
      up ? Response.json(replayRadar({})) : failure(code),
    );
    await screen.findByText(label);
    expect(screen.queryByText(/Fixture/)).not.toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    up = true;
    click('刷新');
    await pool();
    expect(urls).toHaveLength(2);
    expect(unexpected).toHaveLength(0);
  },
);

it('prevents private reads in the disabled source, even on the tape view', async () => {
  const { urls, unexpected } = mount('?view=tape', () =>
    Response.json({ ...replayRadar({}), theta: 'disabled' }),
  );
  await screen.findByText('期权逐笔流未启用');
  expect(urls.map((url) => url.pathname)).toEqual([api]);
  expect(unexpected).toHaveLength(0);
});

it('retains the applied ledger date, settlement root, pagination and pause when returning from OI or retrying a snapshot', async () => {
  let down = false;
  const { urls, unexpected } = mount('?view=tape', (url) => {
    const params = fromQuery(url);
    if (url.pathname === api)
      return down
        ? failure(503)
        : Response.json(replayRadar(params as RadarQuery));
    if (url.pathname === api + '/alerts')
      return Response.json(replayAlerts({ session_date: today, ...params }));
    if (url.pathname === api + '/interest')
      return Response.json(replayOi({ ...query, ...params }));
    return failure(500);
  });
  const rows = await tape();
  expect(rows.querySelectorAll('tbody tr')).toHaveLength(100);
  expect(rows).toHaveTextContent('FAR');
  fireEvent.click(screen.getByLabelText('每 5 秒刷新'));
  expect(screen.getByText(/自动刷新已暂停/)).toBeVisible();
  fireEvent.click(rows.querySelector('button')!);
  expect(rows).toHaveTextContent('假设做市商为对侧 -3,600 张');
  fireEvent.click(screen.getByText('更早大单'));
  expect((await tape()).querySelectorAll('tbody tr')).toHaveLength(7);
  expect(urls.at(-1)!.searchParams.get('before')).toBe('synthetic-page-two');
  expect(urlText()).not.toContain('synthetic-page');
  fireEvent.click((await tape()).querySelector('.rd-oi-link')!);
  await oi();
  fireEvent.click(screen.getByText('测试后退'));
  expect((await tape()).querySelectorAll('tbody tr')).toHaveLength(7);
  expect(screen.getByLabelText('每 5 秒刷新')).not.toBeChecked();
  fireEvent.click(screen.getByText('回到最新'));
  await tape();
  change('最低权利金 · USD', '1.2');
  fireEvent.click(screen.getByText('筛选大单'));
  expect(screen.getByRole('alert')).toHaveTextContent('整美元数');
  change('最低权利金 · USD', '230000');
  change('类型', 'cluster');
  change('主动方向', 'sell');
  fireEvent.click(screen.getByText('筛选大单'));
  expect((await tape()).querySelectorAll('tbody tr')).toHaveLength(1);
  expect(fromQuery(urls.at(-1)!)).toEqual({
    session_date: today,
    taker: 'sell',
    kind: 'cluster',
    min_premium: '230000',
  });
  expect(urlText()).toContain('min_premium=230000');
  fireEvent.click(
    screen.getByRole('link', { name: 'SPXW 2026-11-19 两日 OI' }),
  );
  await oi();
  expect(urls.at(-1)!.pathname).toBe(api + '/interest');
  expect(fromQuery(urls.at(-1)!)).toEqual({ ...query, session_date: today });
  fireEvent.click(screen.getByText('测试后退'));
  expect((await tape()).querySelectorAll('tbody tr')).toHaveLength(1);
  expect(screen.getByLabelText('最低权利金 · USD')).toHaveValue('230000');
  down = true;
  click('刷新');
  await screen.findByText('雷达尚未启用或暂不可用');
  down = false;
  click('刷新');
  expect((await tape()).querySelectorAll('tbody tr')).toHaveLength(1);
  expect(screen.getByLabelText('类型')).toHaveValue('cluster');
  expect(screen.getByLabelText('每 5 秒刷新')).not.toBeChecked();
  fireEvent.click(screen.getByText('重置'));
  await tape();
  change('成交日', '2026-11-18');
  fireEvent.click(screen.getByText('筛选大单'));
  await screen.findByText('本次筛选没有已记录的大单');
  expect(fromQuery(urls.at(-1)!)).toEqual({ session_date: '2026-11-18' });
  expect(unexpected).toEqual([]);
}, 15000);

it('uses no pool request for daily OI, displays exact counts, and clears rows on upstream failure', async () => {
  const w = replayOi(query);
  w.current.calls = '9007199254740993';
  w.rows[0].change = '9007199254740992';
  w.rows[1].change = '-9007199254740993';
  w.truncated = true;
  let up = true;
  const { urls, unexpected } = mount('?view=oi', () =>
    up ? Response.json(w) : failure(503),
  );
  await screen.findByText('ThetaData · 两日持仓量');
  expect(urls).toHaveLength(0);
  change('期权根', 'spx');
  change('到期日', today);
  change('公布日 · 可选', today);
  click('对比持仓量');
  expect(screen.getByRole('alert')).toHaveTextContent('上午结算');
  expect(urls).toHaveLength(0);
  change('期权根', 'spxw');
  change('比较日 · 可选', '2026-11-18');
  click('对比持仓量');
  const table = await oi();
  expect(table.querySelector('tbody tr')).toHaveTextContent(
    '-9,007,199,254,740,993',
  );
  expect(screen.getByText('9,007,199,254,740,993')).toBeVisible();
  expect(screen.getByText(/最大的 500/)).toBeVisible();
  expect(urls.map((url) => url.pathname)).toEqual([api + '/interest']);
  expect(fromQuery(urls[0])).toEqual({
    ...query,
    session_date: today,
    compare_date: '2026-11-18',
  });
  up = false;
  click('刷新 OI');
  await screen.findByText('ThetaData 持仓量暂不可用');
  expect(screen.queryByRole('table')).not.toBeInTheDocument();
  expect(screen.queryByText('9,007,199,254,740,993')).not.toBeInTheDocument();
  expect(unexpected).toEqual([]);
});

it('aborts stalled market requests without suppressing route cancellation', () => {
  const timeout = new AbortController();
  const deadline = vi
    .spyOn(AbortSignal, 'timeout')
    .mockReturnValue(timeout.signal);
  const route = new AbortController();
  const first = marketReadSignal(route.signal);
  expect(deadline).toHaveBeenCalledWith(15000);
  route.abort();
  expect(first.aborted).toBe(true);
  const second = marketReadSignal(new AbortController().signal);
  expect(second.aborted).toBe(false);
  timeout.abort();
  expect(second.aborted).toBe(true);
});
