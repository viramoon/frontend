import '@testing-library/jest-dom/vitest';
import {
  onlineManager,
  QueryClient,
  QueryClientProvider,
} from '@tanstack/react-query';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation, useNavigate } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { AppRoutes } from '../app/routes/AppRoutes';
import type {
  InterestWindow,
  OptionInterestResponse,
} from '../api/generated/types.gen';
import { replayInterest } from '../features/options/interest/fixture';

const root = '/options/interest';
const endpoint = '/api/v1/options/open-interest';
const gamma = '/api/v1/options/exposure';
const access = {
  source: 'ibkr',
  product: 'opra',
  license: 'synthetic',
  display_live: true,
  record_local: false,
  derive_non_display: true,
  backup_personal_drive: false,
};
const clients: QueryClient[] = [];

function Location() {
  const { pathname, search } = useLocation();
  const navigate = useNavigate();
  return (
    <>
      <output aria-label="页面地址">{pathname + search}</output>
      <button onClick={() => void navigate(-1)}>测试后退</button>
      <button onClick={() => void navigate(root + '?symbol=AAPL')}>
        测试切换
      </button>
    </>
  );
}

type Handle = (url: URL, request: Request) => Response | Promise<Response>;
function mount(path: string, handle?: Handle, admin = true) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  clients.push(client);
  const unexpected: string[] = [];
  const requests: Request[] = [];
  const fetch = vi.fn(async (request: Request) => {
    const url = new URL(request.url);
    requests.push(request);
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
    if (handle) return handle(url, request);
    unexpected.push(url.href);
    return new Response('', { status: 500 });
  });
  vi.stubGlobal('fetch', fetch);
  const view = render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <AppRoutes />
        <Location />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return { client, requests, unexpected, fetch, view };
}
const status = (code: number) =>
  Response.json(
    { error: { code: 'example', message: 'example' } },
    { status: code },
  );
const locationText = () => screen.getByLabelText('页面地址').textContent!;
const summary = () => screen.getByRole('region', { name: '持仓量概览' });
const options = async (symbol = 'SPY'): Promise<OptionInterestResponse> => {
  const { window } = await replayInterest(
    { symbol },
    new AbortController().signal,
  );
  return { access, window };
};
function report(window: InterestWindow, spotAt = window.as_of) {
  const view = {
    coverage: {
      candidate_contracts: 3,
      valid_contracts: 2,
      partial: true,
      exclusions: {
        missing_gamma: 1,
        missing_open_interest: 0,
        stale_gamma: 0,
        stale_spot: 0,
        spot_gamma_skew: 0,
      },
    },
    totals: { absolute: '42.000000000001' },
    walls: { largest_absolute: { strike: '316.01' } },
  };
  return {
    access,
    report: {
      session_date: window.market_date,
      underlying_id: 'SPY.ARCA',
      scenario: 'absolute',
      as_of: window.as_of,
      model_version: 'gex-v1-ibkr-model-gamma-10dp',
      spot: { value: '314.7899999999901', observed_at: spotAt },
      timing: { max_spot_age_seconds: 60 },
      zero_dte: view,
    },
  };
}

afterEach(() => {
  cleanup();
  onlineManager.setOnline(true);
  for (const client of clients.splice(0)) client.clear();
  vi.unstubAllGlobals();
});

it('replays locally, switches expiries and dates in the URL, and never fills an empty date with another session', async () => {
  onlineManager.setOnline(false);
  const { fetch } = mount(root + '?market=replay&instrument=SPY.ARCA');
  const user = userEvent.setup();
  expect(await screen.findByText('Fixture · 示例数据')).toBeVisible();
  await screen.findByRole('region', { name: '0DTE 专注面板' });
  expect(summary()).toHaveTextContent('830');
  expect(summary()).toHaveTextContent('+20');
  expect(summary()).toHaveTextContent('2.952');
  const chart = screen.getByRole('slider');
  fireEvent.keyDown(chart, { key: 'Home' });
  expect(chart).toHaveAttribute(
    'aria-valuetext',
    expect.stringContaining('09:30 ET'),
  );
  await user.click(screen.getByRole('button', { name: '同合约差值' }));
  await user.click(screen.getByRole('button', { name: '跟随最新' }));
  expect(chart).toHaveAttribute(
    'aria-valuetext',
    expect.stringContaining('10:35 ET'),
  );
  const prior = screen.getByLabelText('对比日');
  fireEvent.change(prior, { target: { value: '2026-11-19' } });
  expect(screen.getByRole('button', { name: '对比两日' })).toBeDisabled();
  expect(screen.getByRole('alert')).toHaveTextContent('必须早于观察日');
  fireEvent.change(prior, { target: { value: '2026-11-17' } });
  await user.click(screen.getByRole('button', { name: '对比两日' }));
  await waitFor(() =>
    expect(locationText()).toContain('compare_date=2026-11-17'),
  );
  expect(locationText()).toContain('market=replay');
  expect(locationText()).toContain('expiry=2026-11-19');
  expect(await screen.findByLabelText('对比日')).toHaveValue('2026-11-17');
  await user.selectOptions(screen.getByLabelText('到期日'), '2026-11-27');
  await screen.findByText('2026-11-27 到期');
  expect(
    screen.queryByRole('region', { name: '0DTE 专注面板' }),
  ).not.toBeInTheDocument();
  expect(summary()).toHaveTextContent('等待完整覆盖');
  fireEvent.change(screen.getByLabelText('观察日'), {
    target: { value: '2026-11-16' },
  });
  fireEvent.change(screen.getByLabelText('对比日'), { target: { value: '' } });
  await user.click(screen.getByRole('button', { name: '对比两日' }));
  expect(await screen.findByText('观察日暂无持仓量读数')).toBeVisible();
  expect(screen.queryByRole('slider')).not.toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: '测试后退' }));
  await screen.findByRole('slider');
  await user.selectOptions(screen.getByLabelText('底层标的'), '900003');
  await screen.findByText('观察日暂无持仓量读数');
  expect(screen.queryByText('830')).not.toBeInTheDocument();
  expect(fetch).not.toHaveBeenCalled();
});

it('preserves research and calendar replay while moving between OI providers', async () => {
  const { fetch } = mount(
    root + '?market=replay&research=replay&calendar=replay&symbol=SPY',
  );
  fireEvent.click(
    await screen.findByRole('link', { name: /ThetaData 两日公布值/ }),
  );
  await screen.findByText('ThetaData · 两日持仓量');
  const dest = new URL(locationText(), location.origin);
  expect(dest.pathname).toBe('/market/radar');
  expect(Object.fromEntries(dest.searchParams)).toEqual({
    market: 'replay',
    research: 'replay',
    calendar: 'replay',
    view: 'oi',
  });
  expect(fetch).not.toHaveBeenCalled();
});

it('requires entitlement before private OI reads and makes no anonymous requests for either series', async () => {
  const { requests } = mount(root, undefined, false);
  await screen.findByText('此页面需要 web 管理员会话。');
  expect(requests.map((r) => new URL(r.url).pathname)).toEqual([
    '/api/v1/me/capabilities',
  ]);
  expect(screen.queryByRole('slider')).not.toBeInTheDocument();
});

it('rejects ambiguous selectors and invalid dates before the read', async () => {
  for (const params of [
    'underlying_con_id=1&symbol=SPY',
    'symbol=AAA&symbol=BBB',
    'underlying_con_id=2147483648',
    'expiry=2025-02-29',
    'session_date=2025-03-10&compare_date=2025-03-10',
  ]) {
    const { view, requests } = mount(root + '?' + params);
    expect(await screen.findByRole('alert')).toBeVisible();
    expect(
      requests.filter((r) => new URL(r.url).pathname === endpoint),
    ).toHaveLength(0);
    view.unmount();
  }
});

it('uses the exact private selection, renders large integer marks, and drops OI and GEX on loss of permission', async () => {
  const payload = await options();
  const window = payload.window;
  const last = window.current.points.at(-1)!;
  last.calls = '9007199254740993';
  last.puts = '0';
  const first = window.contracts[0];
  first.current!.value = last.calls;
  let denied = false;
  const { unexpected, requests } = mount(
    root +
      '?instrument=SPY.ARCA&expiry=2026-11-19&session_date=2026-11-19&compare_date=2026-11-18',
    (url) => {
      if (url.pathname === endpoint)
        return denied ? status(403) : Response.json(payload);
      if (url.pathname === gamma) return Response.json(report(window));
      throw new Error(url.pathname);
    },
  );
  await screen.findByText('42.000000000001');
  expect(summary()).toHaveTextContent('9,007,199,254,740,993');
  expect(screen.getByText('314.7899999999901')).toBeVisible();
  expect(screen.getByText(/缺 Gamma 1/)).toBeVisible();
  expect(screen.getByText(/模型 Gamma 取十位小数/)).toBeVisible();
  expect(screen.queryByText(/Fixture/)).not.toBeInTheDocument();
  const urls = requests.map((request) => new URL(request.url));
  expect(
    Object.fromEntries(
      urls.find((url) => url.pathname === endpoint)!.searchParams,
    ),
  ).toEqual({
    symbol: 'SPY',
    expiry: '2026-11-19',
    session_date: '2026-11-19',
    compare_date: '2026-11-18',
  });
  expect(
    Object.fromEntries(
      urls.find((url) => url.pathname === gamma)!.searchParams,
    ),
  ).toEqual({ underlying_id: 'SPY.ARCA', scenario: 'absolute' });
  const link = screen.getByRole('link', { name: /9000012/ });
  expect(link.getAttribute('href')).toContain('con_id=9000012');
  denied = true;
  fireEvent.click(screen.getByRole('button', { name: '刷新' }));
  await screen.findByText('无权查看持仓量');
  expect(screen.queryByRole('slider')).not.toBeInTheDocument();
  expect(screen.queryByText('42.000000000001')).not.toBeInTheDocument();
  expect(screen.queryByText('9,007,199,254,740,993')).not.toBeInTheDocument();
  expect(unexpected).toEqual([]);
});

it('marks paused snapshots and withdraws yesterday’s gamma even if a background tab suspended its timers', async () => {
  const payload = await options();
  const { requests } = mount(root, (url) =>
    url.pathname === endpoint
      ? Response.json(payload)
      : Response.json(report(payload.window)),
  );
  await screen.findByText('42.000000000001');
  const toggle = screen.getByRole('checkbox', { name: '每 30 秒刷新' });
  fireEvent.click(toggle);
  expect(screen.getByText(/自动刷新已暂停/)).toBeVisible();
  expect(screen.getByText('快照时采集在线')).toBeVisible();
  expect(screen.getByText('快照日到期')).toBeVisible();
  expect(screen.queryByText('今日到期')).not.toBeInTheDocument();
  expect(
    screen.queryByRole('link', { name: /完整敞口/ }),
  ).not.toBeInTheDocument();
  const elapsed = vi
    .spyOn(Date, 'now')
    .mockReturnValue(Date.now() + 86_400_000);
  act(() => {
    document.dispatchEvent(new Event('visibilitychange'));
  });
  expect(screen.getByText(/超过 60 秒/)).toBeVisible();
  expect(screen.queryByText('42.000000000001')).not.toBeInTheDocument();
  expect(summary()).toHaveTextContent('830');
  expect(
    requests.filter((r) => new URL(r.url).pathname === gamma),
  ).toHaveLength(1);
  elapsed.mockRestore();
  fireEvent.click(screen.getByRole('button', { name: '刷新' }));
  expect(await screen.findByText('42.000000000001')).toBeVisible();
  expect(screen.queryByText(/超过 60 秒/)).not.toBeInTheDocument();
  expect(toggle).not.toBeChecked();
});

it('keeps a current disconnected day distinct from history and avoids querying an estimate until online', async () => {
  const payload = await options();
  payload.window.phase = 'reconnecting';
  const { requests } = mount(root, (url) =>
    url.pathname === endpoint ? Response.json(payload) : status(500),
  );
  await screen.findByText('采集重连中');
  expect(screen.getByText('今日到期')).toBeVisible();
  expect(
    screen.getByText(/采集恢复后再更新估值|采集恢复后再更新今日估值/),
  ).toBeVisible();
  expect(screen.queryByText('历史观察日')).not.toBeInTheDocument();
  expect(requests.some((r) => new URL(r.url).pathname === gamma)).toBe(false);
  expect(summary()).toHaveTextContent('830');
});

it('suppresses over-age spot and GEX even with a current report timestamp, preserves independent OI and retries on demand', async () => {
  const payload = await options();
  let previous = true;
  mount(root, (url) =>
    url.pathname === endpoint
      ? Response.json(payload)
      : Response.json(
          report(
            payload.window,
            previous ? '2026-11-19T14:30:00Z' : payload.window.as_of,
          ),
        ),
  );
  await screen.findByText(/现货超龄/);
  expect(screen.getByText(/采样 09:30:00 ET/)).toBeVisible();
  expect(screen.queryByText('314.7899999999901')).not.toBeInTheDocument();
  expect(screen.queryByText('42.000000000001')).not.toBeInTheDocument();
  expect(summary()).toHaveTextContent('830');
  previous = false;
  fireEvent.click(screen.getByRole('button', { name: '刷新' }));
  expect(await screen.findByText('314.7899999999901')).toBeVisible();
});

it('refuses another underlying’s GEX and does not request GEX for historical observations or later expiries', async () => {
  const payload = await options();
  const wrong = report(payload.window);
  wrong.report.underlying_id = 'AAPL.XNAS';
  let gammaReads = 0;
  const { requests } = mount(root, async (url) => {
    if (url.pathname === gamma) {
      gammaReads++;
      return Response.json(wrong);
    }
    const { window } = await replayInterest(
      Object.fromEntries(url.searchParams),
      new AbortController().signal,
    );
    return Response.json({ window, access });
  });
  await screen.findByText(/没有同标的、同观察日/);
  expect(screen.queryByText('314.7899999999901')).not.toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('到期日'), {
    target: { value: '2026-11-27' },
  });
  await screen.findByText('2026-11-27 到期');
  expect(
    screen.queryByRole('region', { name: '0DTE 专注面板' }),
  ).not.toBeInTheDocument();
  expect(
    requests.filter((r) => new URL(r.url).pathname === endpoint),
  ).toHaveLength(2);
  expect(gammaReads).toBe(1);
});

it('cancels a slow response when navigating to another underlying, with no previous readings kept after unmount', async () => {
  let signal: AbortSignal | undefined;
  let resolve!: (response: Response) => void;
  const waiting = new Promise<Response>((accept) => {
    resolve = accept;
  });
  const old = await options();
  const next = await options('AAPL');
  const { view, client } = mount(root + '?symbol=SPY', (url, request) => {
    if (url.pathname === gamma) return status(404);
    if (url.searchParams.get('symbol') === 'SPY') {
      signal = request.signal;
      return waiting;
    }
    return Response.json(next);
  });
  await waitFor(() => expect(signal).toBeDefined());
  fireEvent.click(screen.getByRole('button', { name: '测试切换' }));
  await screen.findByText('AAPL');
  expect(signal!.aborted).toBe(true);
  resolve(Response.json(old));
  await waitFor(() =>
    expect(screen.queryByText('SPY')).not.toBeInTheDocument(),
  );
  view.unmount();
  await waitFor(() =>
    expect(
      client.getQueryCache().findAll({ queryKey: ['options-web'] }),
    ).toHaveLength(0),
  );
});

it('retains expiry and confirmed ConId through chain pagination and the two-day drilldown', async () => {
  const row = {
    symbol: 'SPY',
    con_id: 6,
    expiry: '2026-11-27',
    primary_exchange: 'SYNTH',
    strike: '101.5',
    right: 'call',
    multiplier: '100',
  };
  const { requests } = mount('/options/flow', (url) => {
    if (url.pathname === '/api/v1/options/chain')
      return Response.json({
        underlying_con_id: 900001,
        access,
        as_of: '2026-11-19T15:00:00Z',
        discovery_complete: true,
        items: [row],
        next_after_con_id: url.searchParams.has('after_con_id') ? null : 6,
      });
    return status(503);
  });
  const field = await screen.findByLabelText('标的 IBKR ConId');
  fireEvent.change(field, { target: { value: '900001' } });
  fireEvent.change(screen.getByLabelText('期权链到期日（可选）'), {
    target: { value: row.expiry },
  });
  fireEvent.click(screen.getByRole('button', { name: '读取期权链' }));
  fireEvent.click(await screen.findByRole('button', { name: '下一页合约' }));
  await screen.findByRole('button', { name: '期权链首页' });
  const link = await screen.findByRole('link', { name: '两日对比' });
  expect(link.getAttribute('href')).toBe(
    root + '?underlying_con_id=900001&expiry=2026-11-27',
  );
  fireEvent.click(link);
  await screen.findByText(/采集器尚未就绪/);
  const urls = requests.map((r) => new URL(r.url));
  const chain = urls.filter((url) => url.pathname === '/api/v1/options/chain');
  expect(chain).toHaveLength(2);
  expect(chain.map((url) => url.searchParams.get('expiry'))).toEqual([
    row.expiry,
    row.expiry,
  ]);
  expect(chain[1].searchParams.get('after_con_id')).toBe('6');
  expect(
    Object.fromEntries(
      urls.find((url) => url.pathname === endpoint)!.searchParams,
    ),
  ).toEqual({ underlying_con_id: '900001', expiry: row.expiry });
});

it('opens the exact underlying through keyboard OI search without leaving the replay', async () => {
  // jsdom does not implement the native dialog used by global search.
  Object.defineProperties(HTMLDialogElement.prototype, {
    showModal: {
      configurable: true,
      value(this: HTMLDialogElement) {
        this.setAttribute('open', '');
      },
    },
    close: {
      configurable: true,
      value(this: HTMLDialogElement) {
        this.removeAttribute('open');
      },
    },
  });
  const { fetch } = mount(root + '?market=replay');
  await screen.findByRole('slider');
  const user = userEvent.setup();
  await user.click(screen.getByRole('button', { name: '搜索标的' }));
  const search = await screen.findByRole('searchbox', { name: '命令' });
  await user.type(search, 'oi AAPL');
  const choice = await screen.findByRole('option', {
    name: /AAPL.*0DTE 持仓量/,
  });
  expect(choice).toBeVisible();
  await user.keyboard('{Enter}');
  await waitFor(() => expect(locationText()).toContain('instrument=AAPL.'));
  expect(locationText()).toContain('market=replay');
  await screen.findByText('AAPL');
  expect(fetch).not.toHaveBeenCalled();
});
