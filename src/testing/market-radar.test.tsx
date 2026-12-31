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

it('opens each condition separately when the remaining trade keys coincide', async () => {
  const page = replayAlerts({ session_date: today });
  const block = page.rows[0];
  mount('?view=tape', (url) =>
    Response.json(
      url.pathname === api
        ? replayRadar({})
        : {
            ...page,
            rows: [block, { ...block, condition: 95, kind: 'sweep' }],
            next_cursor: null,
          },
    ),
  );
  const rows = await tape();
  const toggles = rows.querySelectorAll('button.rd-expand');
  expect(toggles).toHaveLength(2);
  fireEvent.click(toggles[1]);
  expect(toggles[0]).toHaveAttribute('aria-expanded', 'false');
  expect(toggles[1]).toHaveAttribute('aria-expanded', 'true');
  expect(rows).toHaveTextContent('条件 95');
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

const scanTable = () =>
  screen.findByRole('table', { name: '扫描结果与实时覆盖' });
const pickScan = (section: string, pattern: RegExp) =>
  fireEvent.click(
    within(screen.getByRole('navigation', { name: section })).getByRole(
      'link',
      { name: pattern },
    ),
  );

it('keeps board and motion URL fields typed and isolated from other radar views', () => {
  const parse = (q: string) => radarSelection(new URLSearchParams(q));
  for (const q of [
    'board=TOP_PERC_GAIN',
    'view=signals&focus=scanned',
    'view=oi&board=HOT_BY_VOLUME',
    'view=scan&focus=constructor',
    'view=scan&board=constructor',
    'view=scan&focus=',
    'view=scan&focus=rapid_up&focus=multiple',
    'view=scan&board=MOST_ACTIVE&board=MOST_ACTIVE',
    'view=scan&board=TOP_PERC_GAIN&session_date=2026-11-19',
    'view=scan&board=SPX',
    'view=scan&kind=block',
    'view=scan&symbol=DU123456',
    'view=scan&offset=0.5',
  ])
    expect(parse(q), q).toBeNull();
  for (const focus of ['scanned', 'multiple', 'rapid_up', 'rapid_down']) {
    const value = parse(
      'view=scan&scope=flow&board=TOP_PERC_GAIN&focus=' +
        focus +
        '&offset=25&symbol=spy',
    )!;
    expect(value).toMatchObject({
      view: 'scan',
      board: 'TOP_PERC_GAIN',
      focus,
      scope: 'flow',
      symbol: 'SPY',
      offset: 25,
    });
    expect(parse(radarSearch(value, 'market=replay'))).toEqual(value);
  }
});

it('combines stock rankings with other evidence and keeps deduplicated totals across pages', () => {
  const rows = replayRadar({ focus: 'scanned', limit: 500 });
  const s = rows.scanner!;
  expect(s.boards).toHaveLength(10);
  expect(s.matched).toBe(rows.matched);
  expect(s.matched).toBe(new Set(rows.rows.map((r) => r.symbol)).size);
  expect(
    rows.rows.some(
      (r) =>
        r.symbol === 'VIX' || r.symbol === 'SPX' || r.symbol.startsWith('VX-'),
    ),
  ).toBe(false);
  expect(
    replayRadar({ focus: 'multiple', symbol: 'AMD', scope: 'premarket' })
      .rows[0].group,
  ).toBe('scanner');
  expect(replayRadar({ focus: 'multiple' }).matched).toBe(s.multiple);
  for (const b of s.boards) {
    const first = replayRadar({ board: b.code, focus: 'scanned' });
    const next = replayRadar({ board: b.code, focus: 'scanned', offset: 25 });
    const list = [...first.rows, ...next.rows];
    expect(list.length).toBe(b.matched);
    expect(first.scanner).toEqual(s);
    expect(replayRadar({ board: b.code, scope: 'live' }).matched).toBe(b.live);
    expect(replayRadar({ board: b.code, scope: 'selected' }).matched).toBe(
      b.selected,
    );
    expect(replayRadar({ board: b.code, scope: 'waiting' }).matched).toBe(
      b.matched - b.selected,
    );
    const results = list.map(
      (r) => r.scan_hits!.find((h) => h.code === b.code)!,
    );
    expect(results.map((h) => h.rank)).toEqual(
      results.map((_, index) => index + 1),
    );
    const previous = results.flatMap((h) =>
      h.previous_rank == null ? [] : [h.previous_rank],
    );
    expect(new Set(previous).size).toBe(previous.length);
    if (b.state !== 'active') expect(list).toHaveLength(0);
  }
  for (const focus of ['rapid_up', 'rapid_down'] as const) {
    const page = replayRadar({ focus, limit: 500 });
    expect(page.rows.length).toBe(
      focus === 'rapid_up' ? page.motion!.up : page.motion!.down,
    );
    expect(
      page.rows.every(
        (r) => r.state === 'live' && r.consecutive >= 4 && r.move_3m_pct,
      ),
    ).toBe(true);
    expect(replayRadar({ focus, scope: 'waiting' }).matched).toBe(0);
  }
  expect(
    replayRadar({ focus: 'rapid_up', symbol: 'QQQ' }).rows[0].move_3m_pct,
  ).toBe('1');
  expect(
    replayRadar({ focus: 'rapid_down', symbol: 'AMD' }).rows[0].move_3m_pct,
  ).toBe('-1');
});

it('drills from a ranked offline board into short moves, candidate details, and expiration evidence', async () => {
  onlineManager.setOnline(false);
  const { fetch } = mount('?market=replay&view=scan');
  await scanTable();
  expect(screen.getAllByText('已超时').length).toBeGreaterThan(0);
  expect(screen.getAllByText('目录不支持').length).toBeGreaterThan(0);
  pickScan('扫描榜单', /^当日涨幅/);
  expect(await screen.findByText('1–25 / 38')).toBeVisible();
  const gainers = await scanTable();
  expect(gainers.querySelector('tbody tr')).toHaveTextContent('NVDA');
  expect(gainers.querySelector('tbody tr')).toHaveTextContent('上批 #2');
  expect(gainers.querySelector('tbody tr')).toHaveTextContent('+1.278009%');
  expect(urlText()).toContain('board=TOP_PERC_GAIN');
  fireEvent.click(screen.getByRole('link', { name: '下一页' }));
  await screen.findByText('26–38 / 38');
  expect(urlText()).toContain('offset=25');
  expect((await scanTable()).querySelector('tbody tr')).toHaveTextContent(
    '#26',
  );
  pickScan('扫描方向', /^3 分急涨/);
  expect((await scanTable()).querySelector('tbody tr')).toHaveTextContent(
    'NVDA',
  );
  expect(urlText()).not.toContain('offset=');
  expect(urlText()).toContain('board=TOP_PERC_GAIN');
  expect(urlText()).toContain('focus=rapid_up');
  click('NVDA');
  expect(screen.getByText('当前命中')).toBeVisible();
  expect(screen.getByRole('link', { name: '查看 NVDA 大单 ›' })).toBeVisible();
  pickScan('候选范围', /^0DTE$/);
  const expiry = await scanTable();
  expect(urlText()).toContain('scope=expiring');
  expect(urlText()).toContain('focus=rapid_up');
  expect(urlText()).toContain('board=TOP_PERC_GAIN');
  fireEvent.click(
    within(expiry).getByRole('link', { name: 'QQQ ' + today + ' 两日 OI' }),
  );
  await oi();
  expect(urlText()).not.toMatch(/focus=|board=|scope=/);
  click('测试后退');
  await scanTable();
  expect(urlText()).toContain('scope=expiring');
  pickScan('扫描榜单', /^隐含波动率上升/);
  expect(await screen.findByText(/隐含波动率上升 · 目录不支持/)).toBeVisible();
  expect(screen.queryByRole('table')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('link', { name: '清除榜单 ×' }));
  await scanTable();
  expect(urlText()).not.toContain('board=');
  expect(urlText()).toContain('focus=rapid_up');
  expect(fetch).not.toHaveBeenCalled();
});

it('reads scanner parameters through the authorized client without showing old hits after denial', async () => {
  let allowed = true;
  const { urls, unexpected } = mount(
    '?view=scan&scope=live&focus=multiple&board=MOST_ACTIVE&symbol=spy',
    (url) => {
      if (url.pathname !== api) return failure(500);
      return allowed
        ? Response.json(
            replayRadar({
              focus: 'multiple',
              scope: 'live',
              board: 'MOST_ACTIVE',
              symbol: 'SPY',
            }),
          )
        : failure(403);
    },
  );
  expect(await scanTable()).toHaveTextContent('SPY');
  expect(urls).toHaveLength(1);
  expect(fromQuery(urls[0])).toEqual({
    scope: 'live',
    focus: 'multiple',
    board: 'MOST_ACTIVE',
    symbol: 'SPY',
    offset: '0',
    limit: '25',
  });
  allowed = false;
  click('刷新');
  await screen.findByText('没有行情展示权限');
  expect(
    screen.queryByRole('navigation', { name: '扫描榜单' }),
  ).not.toBeInTheDocument();
  expect(screen.queryByRole('table')).not.toBeInTheDocument();
  expect(unexpected).toEqual([]);
});

it('allows live-line moves without the optional scanner and explains missing boards', async () => {
  const { urls } = mount('?view=scan&board=HIGH_OPEN_GAP', (url) => {
    const q = fromQuery(url);
    const synthetic = replayRadar({ focus: 'rapid_up', symbol: 'QQQ' });
    return Response.json({
      ...synthetic,
      scanner: null,
      budget: { ...synthetic.budget, scanner: null },
      matched: q.board || q.focus !== 'rapid_up' ? 0 : 1,
      rows:
        q.board || q.focus !== 'rapid_up'
          ? []
          : synthetic.rows.map((r) => ({ ...r, scan_hits: null })),
    });
  });
  await screen.findByText(/市场扫描未启用/);
  expect(screen.getByText(/向上跳空 · 未配置/)).toBeVisible();
  expect(fromQuery(urls[0]).focus).toBe('scanned');
  fireEvent.click(screen.getByRole('link', { name: '清除榜单 ×' }));
  await screen.findByText(/市场扫描未启用/);
  pickScan('扫描方向', /^3 分急涨/);
  expect(await scanTable()).toHaveTextContent('未命中榜单');
  expect(fromQuery(urls.at(-1)!)).toEqual({
    scope: 'all',
    focus: 'rapid_up',
    offset: '0',
    limit: '25',
  });
});

it('separates live breadth, signed tick statistics and the time of the last trade from level one', async () => {
  const page = replayRadar({});
  const row = { ...page.rows[0], state: 'live', price: null, quote_ms: null };
  const updated_ms = 36000000;
  const quote_ms = 35990000;
  const rows = [
    {
      ...row,
      symbol: 'AD-NYSE',
      l1: { updated_ms, advancing: '1024', declining: '0', unchanged: null },
    },
    {
      ...row,
      symbol: 'VOL-NASD',
      l1: {
        updated_ms,
        advancing: '9007199254740993',
        declining: '120',
        unchanged: '36',
      },
    },
    {
      ...row,
      symbol: 'TICK-NASD',
      price: '-33',
      quote_ms,
      l1: { updated_ms, last: '-33' },
    },
    {
      ...row,
      symbol: 'TICK-NYSE',
      price: '0',
      quote_ms,
      l1: { updated_ms, last: '0' },
    },
    {
      ...row,
      symbol: 'SYNTH',
      price: '123.450',
      quote_ms,
      l1: {
        updated_ms,
        last: '123.450',
        bid: '123.44999999999999999',
        bid_size: '10',
      },
    },
  ];
  mount('', () => Response.json({ ...page, rows }));
  const table = within(await pool());
  click('AD-NYSE');
  expect(table.getByText('市场宽度 · 家数')).toHaveTextContent('10:00:00 ET');
  expect(table.getByText('1,024')).toBeVisible();
  expect(table.getByText('下跌').parentElement).toHaveTextContent('下跌0');
  expect(table.getByText('持平').parentElement).toHaveTextContent('持平—');
  expect(table.queryByText('买价 / 量')).toBeNull();
  click('VOL-NASD');
  expect(table.getByText('市场宽度 · 成交量')).toBeVisible();
  expect(table.getByText('9,007,199,254,740,993')).toBeVisible();
  expect(table.getByRole('row', { name: /TICK-NASD/ })).toHaveTextContent(
    '-33',
  );
  click('TICK-NYSE');
  expect(table.getByText('最新读数').parentElement).toHaveTextContent(
    '最新读数0',
  );
  expect(table.getByRole('row', { name: /SYNTH/ })).toHaveTextContent(
    '09:59:50',
  );
  click('SYNTH');
  expect(table.getByText('一档行情')).toHaveTextContent('10:00:00 ET');
  expect(table.getByText('123.44999999999999999 / 10')).toBeVisible();
});

it('keeps numeric futures exact across radar and coverage while leaving option roots separate', async () => {
  const parse = (s: string) => radarSelection(new URLSearchParams(s));
  expect(parse('symbol=6e-20261218')?.symbol).toBe('6E-20261218');
  for (const symbol of [
    '6E-20260229',
    '6E-202612',
    '6F-20261218',
    '6E',
    'ES-20260231',
  ])
    expect(parse('symbol=' + symbol)).toBeNull();
  expect(parse('view=tape&symbol=6E-20261218')).toBeNull();
  expect(parse('view=oi&root=ES-20261218&expiry=2026-12-18')).toBeNull();
  const { fetch } = mount('?market=replay&symbol=6E-20261218');
  const link = await screen.findByRole('link', { name: '分钟覆盖 ↗' });
  expect(link).toHaveAttribute(
    'href',
    '/market/coverage?market=replay&symbol=6E-20261218',
  );
  expect(screen.queryByRole('link', { name: /期权热力图/ })).toBeNull();
  expect(fetch).not.toHaveBeenCalled();
});
