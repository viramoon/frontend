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
import { act } from '@testing-library/react';
import {
  amount,
  combine,
  full,
  matrix,
  ratio,
  selection,
  sum,
  syntheticDate as today,
  type MatrixQuery,
  type PrintQuery,
  type AuditQuery,
} from '../features/options/heatmap/model';
import {
  auditSample,
  matrixSample,
  printsSample,
} from '../features/options/heatmap/fixture';
const path = '/options/heatmap';
const replay = '?market=replay';
const query = { root: 'SPY', session_date: today };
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
afterEach(() => {
  cleanup();
  onlineManager.setOnline(true);
  for (const c of clients.splice(0)) c.clear();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
const compare = () =>
  screen.findByRole('region', { name: '逐笔报价核对' }, { timeout: 6000 });
const panel = () => screen.getByLabelText('选中合约');
function sample(url: URL) {
  const q = Object.fromEntries(url.searchParams);
  if (url.pathname.endsWith('/heatmap'))
    return matrixSample({
      ...query,
      ...q,
      zero_dte: q.zero_dte === 'true',
    } as MatrixQuery);
  if (url.pathname.endsWith('/prints'))
    return printsSample({ ...q, unusual: q.unusual === 'true' } as PrintQuery);
  return auditSample(q as AuditQuery);
}

it('shows tape and EOD separately even when a legacy card preferred EOD', () => {
  const tile = matrix(matrixSample(query))[0][0];
  const C = {
    ...tile.C!,
    volume: '117',
    eod_volume: '117',
    tape_volume: '900',
  };
  expect(amount({ ...tile, C }, 'volume', 'C')).toBe('900');
  expect(amount({ ...tile, C }, 'eod_volume', 'C')).toBe('117');
  const onlyEod = { ...tile, C: { ...C, tape_volume: null } };
  expect(amount(onlyEod, 'volume', 'C')).toBeNull();
  expect(amount(onlyEod, 'eod_volume', 'C')).toBe('117');
});

it('keeps prices, signed exposure, zero and unavailable legs distinct', () => {
  const map = matrixSample(query);
  const t = matrix(map)[0][0];
  const cell = { ...t.C!, oi: '0', gex: '9007199254740993.000001' };
  expect(amount({ ...t, C: cell }, 'oi', 'C')).toBe('0');
  expect(amount({ ...t, C: cell, P: undefined }, 'oi', 'both')).toBeNull();
  expect(
    amount(
      { ...t, C: cell, P: { ...cell, right: 'P', gex: '9007199254740993' } },
      'net',
      'both',
    ),
  ).toBe('0.000001');
  expect(full(sum(['9007199254740993.9', '0.2']), true)).toBe(
    '+9,007,199,254,740,994.1',
  );
  expect(sum(['0', null])).toBeNull();
  expect(ratio(0, 0)).toBe('—');
  const c = map.report!.comparisons[0];
  const result = combine([
    { ...c, matched: 1, other: 2, premium: '9007199254740993.9' },
    { ...c, matched: 200, other: 200, premium: '0.2' },
  ]);
  expect(ratio(result.matched, result.other)).toBe('99.5%');
  expect(result.premium).toBe('9007199254740994.1');
});
it('rejects duplicated roots, synthetic account-like identifiers, invalid calendar days and future dates', () => {
  for (const bad of [
    'root=U123456',
    'root=SPY&root=QQQ',
    'view=toString',
    'session_date=2026-02-29',
    'session_date=2026-11-20',
    'root=SPY%2F..',
  ])
    expect(selection(new URLSearchParams(bad), true)).toBeNull();
  expect(selection(new URLSearchParams('root=spxw&view=zero'), true)).toEqual({
    root: 'SPXW',
    view: 'zero',
    day: today,
  });
});
it('drills through the matrix with the keyboard, changes metric and pages on both axes without network traffic', async () => {
  const { fetch } = mount(replay);
  await compare();
  const grid = screen.getByRole('table', { name: '未平仓量热力图' });
  expect(grid.querySelectorAll('tbody button')).toHaveLength(21 * 8);
  const initial = grid.querySelector<HTMLButtonElement>(
    '[aria-pressed="true"]',
  )!;
  initial.focus();
  fireEvent.keyDown(initial, { key: 'ArrowRight' });
  const next = grid.querySelector<HTMLButtonElement>('[data-pos="10-1"]')!;
  expect(next).toHaveFocus();
  fireEvent.click(next);
  expect(panel()).toHaveTextContent('2026-11-20');
  change('热力图指标', 'net');
  expect(screen.getByRole('table', { name: '情景 GEX热力图' })).toBeVisible();
  change('定位行权价', '589');
  click('定位');
  await waitFor(() => expect(panel()).toHaveTextContent('SPY · 589'));
  click('上一组行权价');
  await screen.findByText('行权价 8–28 / 49');
  click('下一组到期');
  await screen.findByText('到期 9–12 / 12');
  expect(panel()).toHaveTextContent(/2027-/);
  expect(fetch).not.toHaveBeenCalled();
}, 15000);
it('uses the last tradable date for AM roots and preserves both OI destinations', async () => {
  mount(replay + '&view=zero&root=VIXW');
  await compare();
  expect(
    screen.getByText(/最后交易日 2026-11-19 · 到期 2026-11-20/),
  ).toBeVisible();
  const grid = screen.getByRole('table', { name: '成交量热力图' });
  expect(grid.querySelectorAll('tbody button')).toHaveLength(63);
  const ib = screen.getByText(/IBKR 持仓量时间轴/).closest('a')!;
  expect(Object.fromEntries(new URL(ib.href).searchParams)).toMatchObject({
    symbol: 'VIX',
    market: 'replay',
    session_date: today,
  });
  const td = screen.getByText(/ThetaData 同到期日两日 OI/).closest('a')!;
  const link = new URL(td.href);
  expect(link.pathname).toBe('/market/radar');
  expect(Object.fromEntries(link.searchParams)).toMatchObject({
    market: 'replay',
    view: 'oi',
    session_date: today,
    root: 'VIXW',
    expiry: '2026-11-20',
  });
  fireEvent.click(within(screen.getByLabelText('合约方向')).getByText('Put'));
  await waitFor(() =>
    expect(
      screen
        .getByLabelText('选择明细合约')
        .querySelector('[aria-pressed=true]'),
    ).toHaveTextContent('Put'),
  );
  click('前一工作日');
  await waitFor(() => expect(urlText()).toContain('session_date=2026-11-18'));
  expect(urlText()).toContain('view=zero');
}, 15000);
it('compares four books, time and size, filters and walks the historical cursor', async () => {
  mount(replay);
  const evidence = await compare();
  for (const label of [
    '实时实收',
    '当日顺序',
    '历史严格',
    '历史含同毫秒',
    '1.25 × 140',
    '1.21 × 180',
    '14 ms',
    '首次可用 ET',
    '首次可用时戳',
    '取接收与交易所时刻中较晚者',
    '9100000000000034',
  ])
    expect(evidence).toHaveTextContent(label);
  const tape = screen.getByLabelText('按时间倒序的成交记录');
  fireEvent.click(within(tape).getAllByRole('button')[2]);
  expect(evidence).toHaveTextContent('配对敏感');
  expect(evidence).toHaveTextContent('主动卖');
  fireEvent.click(screen.getByLabelText('仅看异常大单'));
  await compare();
  click('更早成交');
  await screen.findByText(/第 2 页 · 12 笔/);
  click('较新成交');
  await screen.findByText(/第 1 页 · 50 笔/);
  click('查看分钟表');
  change('分钟指标', 'iv');
  expect(screen.getByLabelText('检查分钟')).toBeVisible();
  expect(screen.getByLabelText('可查看每日公布持仓量').children.length).toBe(
    23,
  );
}, 15000);
it('reads the root-wide block tape without imposing expiry, strike, or right', async () => {
  const { urls, unexpected } = mount(
    '?session_date=2026-11-19&view=blocks',
    (url) => Response.json(sample(url)),
  );
  await compare();
  const uri = urls.find((u) => u.pathname.endsWith('/prints'))!;
  expect(Object.fromEntries(uri.searchParams)).toEqual({
    ...query,
    unusual: 'true',
  });
  expect(unexpected).toEqual([]);
  expect(screen.getByText(/不限到期日与行权价/)).toBeVisible();
});
it('shows partial snapshots, excludes dirty days and surfaces source conflict and missing live audit evidence', async () => {
  const { urls } = mount('?session_date=2026-11-19&view=audit', (url) => {
    const report = auditSample(
      Object.fromEntries(url.searchParams) as AuditQuery,
    );
    Object.assign(report.sessions[0], {
      pending: true,
      source_conflicts: 5,
      stream_open: true,
      stream_invalid: 2,
      sources: [],
    });
    report.sessions[0].comparisons[0].signed = 0;
    return Response.json(report);
  });
  await screen.findByText(/排除 1 日待汇总/);
  expect(screen.getByText(/5 笔源冲突/)).toHaveTextContent('无共同判向样本');
  expect(screen.getByText(/5 笔源冲突/)).toHaveTextContent('连接未闭合');
  expect(screen.getByText(/5 笔源冲突/)).toHaveTextContent('全市场无效消息 2');
  expect(screen.getByText(/5 笔源冲突/)).toHaveTextContent(
    '当日顺序无任务记录',
  );
  expect(screen.getByText('左侧覆盖率')).toBeVisible();
  expect(urls[0].searchParams.get('start')).toBe('2026-10-21');
  change('比较配对方式', 'strict_inclusive');
  click('7 天');
  await screen.findByText(/2026-11-13 至 2026-11-19/);
  expect(urls.at(-1)?.searchParams.get('start')).toBe('2026-11-13');
});
it('keeps the current timestamp explicit when a pinned print falls off the live page', async () => {
  let second = false;
  const { client } = mount('?session_date=2026-11-19&view=blocks', (url) => {
    if (url.pathname.endsWith('/prints')) {
      const page = printsSample({ ...query, unusual: true });
      page.pending = true;
      if (second) page.rows.splice(2, 1);
      return Response.json(page);
    }
    return Response.json(sample(url));
  });
  const evidence = await compare();
  expect(screen.getByText(/逐笔与日汇总尚未同步/)).toBeVisible();
  fireEvent.click(
    within(screen.getByLabelText('按时间倒序的成交记录')).getAllByRole(
      'button',
    )[2],
  );
  expect(evidence).toHaveTextContent('9100000000000032');
  second = true;
  await act(async () => {
    await client.refetchQueries({
      queryKey: ['options-web', 'heatmap', 'live', 'prints'],
    });
  });
  await screen.findByText(/所选成交已不在当前页/);
  expect(screen.queryByRole('region', { name: '逐笔报价核对' })).toBeNull();
  click('回到本页最新');
  expect(await compare()).toHaveTextContent('9100000000000034');
});
it('requires the product before requesting private data', async () => {
  const { urls } = mount('?session_date=2026-11-19', undefined, false);
  await screen.findByText('此页面需要 web 管理员会话。');
  expect(urls).toEqual([]);
});
it.each([401, 403])(
  'immediately hides other private pages if any active request is denied with %i',
  async (status) => {
    let allowed = true;
    const { client, unexpected } = mount('?session_date=2026-11-19', (url) =>
      !allowed &&
      !url.searchParams.has('before') &&
      url.pathname.endsWith('/prints')
        ? failure(status)
        : Response.json(sample(url)),
    );
    await compare();
    click('更早成交');
    await screen.findByText(/第 2 页 · 12 笔/);
    allowed = false;
    await act(async () => {
      await client.refetchQueries({
        queryKey: ['options-web', 'heatmap', 'live', 'prints'],
      });
    });
    await screen.findByText(/已隐藏全部行情/);
    expect(screen.queryByLabelText('选中合约')).toBeNull();
    expect(screen.queryByLabelText('逐笔报价核对')).toBeNull();
    expect(screen.queryByText(/never show/)).toBeNull();
    expect(unexpected).toEqual([]);
    allowed = true;
    click('重新核验');
    await compare();
  },
  15000,
);
it('redacts upstream errors and explicitly retries a rate limit', async () => {
  let first = true;
  mount('?session_date=2026-11-19', (url) =>
    first ? failure(429) : Response.json(sample(url)),
  );
  await screen.findByText(/请求受限/);
  expect(screen.queryByText(/never show/)).toBeNull();
  first = false;
  click('重试');
  await compare();
});

it('preserves a pinned contract and print when the matrix moves away from the strike', async () => {
  let moved = false;
  const { client, urls } = mount('?session_date=2026-11-19', (url) => {
    if (
      url.pathname.endsWith('/heatmap') &&
      moved &&
      !url.searchParams.has('center')
    ) {
      const p = matrixSample({ ...query, center: '608' });
      p.report!.spot = '608';
      return Response.json(p);
    }
    return Response.json(sample(url));
  });
  await compare();
  fireEvent.click(
    screen
      .getByLabelText('可横向滚动的期权矩阵')
      .querySelector('[data-pos="0-2"]')!,
  );
  await waitFor(() =>
    expect(screen.getByLabelText('逐笔报价核对')).toHaveTextContent(
      'SPY · 2026-11-23 · 620 C',
    ),
  );
  fireEvent.click(
    within(screen.getByLabelText('按时间倒序的成交记录')).getAllByRole(
      'button',
    )[2],
  );
  moved = true;
  await act(async () => {
    await client.refetchQueries({
      queryKey: ['options-web', 'heatmap', 'live', 'matrix'],
    });
  });
  await screen.findByText(/已移出当前矩阵/);
  expect(screen.getByLabelText('逐笔报价核对')).toHaveTextContent(
    '9100000000000032',
  );
  expect(panel()).toHaveTextContent('SPY · 620');
  expect(panel()).toHaveTextContent('该侧缺少合约数据');
  expect(
    urls
      .filter((u) => u.pathname.endsWith('/prints'))
      .at(-1)
      ?.searchParams.get('strike'),
  ).toBe('620');
  click('取消固定');
  await waitFor(() => expect(panel()).toHaveTextContent('SPY · 608'));
}, 15000);

it('keeps Put and the selected older print when repositioning a detached strike', async () => {
  let moved = false;
  const { client } = mount('?session_date=2026-11-19', (url) => {
    if (
      url.pathname.endsWith('/heatmap') &&
      moved &&
      !url.searchParams.has('center')
    ) {
      return Response.json(matrixSample({ ...query, center: '588' }));
    }
    return Response.json(sample(url));
  });
  await compare();
  click('Put 明细');
  await waitFor(() =>
    expect(screen.getByLabelText('逐笔报价核对')).toHaveTextContent('610 P'),
  );
  click('更早成交');
  await screen.findByText(/第 2 页 · 12 笔/);
  fireEvent.click(
    within(screen.getByLabelText('按时间倒序的成交记录')).getAllByRole(
      'button',
    )[2],
  );
  const previous = screen.getByLabelText('逐笔报价核对').textContent;
  moved = true;
  await act(async () => {
    await client.refetchQueries({
      queryKey: ['options-web', 'heatmap', 'live', 'matrix'],
    });
  });
  await screen.findByText(/已移出当前矩阵/);
  click('定位原行权价');
  await screen.findByText(/第 2 页 · 12 笔/);
  expect(screen.getByLabelText('逐笔报价核对').textContent).toBe(previous);
  expect(screen.queryByText(/已移出当前矩阵/)).toBeNull();
}, 15000);
