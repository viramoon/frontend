import { objectRefHref } from '../domain/research/lineage';
import '@testing-library/jest-dom/vitest';
import { createHash, webcrypto } from 'node:crypto';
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
import {
  MemoryRouter,
  useNavigate,
  type NavigateFunction,
} from 'react-router-dom';
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { AppRoutes } from '../app/routes/AppRoutes';
import { webResearch } from '../api/researchWeb';
import { InvalidStudyResponse, studiesWeb } from '../api/studiesWeb';
import { readLibrary } from '../api/libraryWeb';
import {
  reading,
  daily,
  eventStudy,
  projection,
  literalTable,
  observation,
  marker,
  pairedRate,
} from './studyFixture';
import { libraryKey } from '../hooks/useResearchLibrary';

const plans = '/api/v1/research/plans';
const route = '/strategies?library=studies';
const endpoint = '/api/v1/research/library';
const library = '/research-library';
const button = (name: string | RegExp) => screen.getByRole('button', { name });
const click = (name: string | RegExp) => fireEvent.click(button(name));
const change = (name: string, value: string) =>
  fireEvent.change(screen.getByLabelText(name), { target: { value } });
const client = new QueryClient({
  defaultOptions: { queries: { retry: false, gcTime: 0 } },
});
let navigate: NavigateFunction;
function Router() {
  navigate = useNavigate();
  return <AppRoutes />;
}
const visit = (path: string) =>
  act(async () => {
    await navigate(path);
  });
const card = reading().cards[0];
const spec = eventStudy();
const planWrites: string[] = [];
function planSummary(s: Record<string, unknown>) {
  return {
    ...projection(s),
    rounds: 2,
    max_attempts: 6,
    research_id: s.research_id,
    version: s.version,
  };
}
function entry(s: Record<string, unknown> = spec, progress?: unknown) {
  return {
    plan: planSummary(s),
    actions: [],
    attempt_limit: 6,
    revision: 0,
    state: 'active',
    priority: 1,
    progress,
  };
}
const complete = {
  revision: 0,
  status: 'complete',
  reason: 'none',
  synced_at: 1704067201,
  accepted: [2, 5, 10],
  pending: [],
  attempts: 4,
  failures: 0,
  duplicates: 0,
  conflicts: 0,
  sessions: [],
  permission: 'generated',
  report: 'a'.repeat(64),
  verdict: 'simulation',
  resource_trend: 'unknown',
  paper: 'unknown',
  coverage: 'unknown',
};
const noScore = {
  ...complete,
  status: 'blocked',
  reason: 'no_score',
  report: '',
  verdict: 'unknown',
  event_gaps: {
    phase: 'holdout',
    evaluated: 0,
    excluded: 8,
    exclusions: { missing_partition: 7, unsettled: 1 },
  },
};
function mount(path = library) {
  const state = {
    admin: true,
    csrf: 'synthetic',
    fail: false,
    active: true,
    datasetReads: 0,
    read: (): Response | Promise<Response> => Response.json(reading()),
    items: [] as unknown[],
    factors: [] as unknown[],
    deletes: [] as Request[],
  };
  vi.stubGlobal('fetch', async (req: Request) => {
    const url = new URL(req.url);
    expect(url.origin).toBe(location.origin);
    if (url.pathname === '/api/v1/me/capabilities')
      return Response.json(
        state.admin
          ? {
              subject: 'admin',
              products: ['strategy_research'],
              csrf_token: state.csrf,
            }
          : { subject: 'anonymous', products: [] },
      );
    if (req.method === 'DELETE' && url.pathname === '/api/v1/admin/session') {
      state.deletes.push(req);
      if (state.fail) return new Response(null, { status: 503 });
      if (state.active) state.admin = false;
      return new Response(null, { status: 204 });
    }
    if (url.pathname === endpoint) return state.read();
    if (url.pathname === '/api/v1/backtests/datasets') {
      state.datasetReads++;
      return Response.json({ items: [] });
    }
    if (url.pathname === '/api/v1/backtests' && req.method === 'GET')
      return Response.json({ items: [] });
    if (url.pathname === '/api/v1/factors')
      return Response.json({ schema_version: 1, items: state.factors });
    if (url.pathname === '/api/v1/factors/synthetic-factor/evaluations')
      return Response.json({ schema_version: 1, items: [] });
    if (url.pathname.startsWith(plans) && req.method !== 'GET')
      planWrites.push(req.method + ' ' + url.pathname);
    if (url.pathname === plans && req.method === 'GET')
      return Response.json({ items: state.items });
    return new Response(null, { status: 404 });
  });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <Router />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return state;
}
beforeAll(async () => {
  await Promise.all([
    import('../features/library/ResearchLibraryPage'),
    import('../app/routes/ResearchRoutes'),
    import('../features/research/FactorCatalog'),
  ]);
});
beforeEach(() => {
  vi.stubGlobal('crypto', webcrypto);
});
afterEach(() => {
  cleanup();
  client.clear();
  vi.unstubAllGlobals();
  sessionStorage.clear();
  localStorage.clear();
  expect(planWrites.splice(0)).toEqual([]);
});

it('opens the historical backtest on demand and restores the configured view on back', async () => {
  const state = mount('/backtests?view=strategy');
  await screen.findByText('暂无配置作业。');
  expect(state.datasetReads).toBe(0);
  fireEvent.click(screen.getByRole('link', { name: '历史均线回测' }));
  await screen.findByText('暂无历史数据。请管理员先导入经过审核的日线。');
  expect(state.datasetReads).toBe(1);
  expect(button('提交回测')).toBeDisabled();
  await act(async () => {
    await navigate(-1);
  });
  await screen.findByText('暂无配置作业。');
  expect(screen.queryByLabelText('历史标的')).toBeNull();
  expect(state.datasetReads).toBe(1);
});

it('reads v2 metadata, hidden fields, empty rows, exact original coordinates and text-only cells', async () => {
  mount();
  await screen.findByRole('heading', { name: '合成文档' });
  expect(screen.getByLabelText('第 1 节第 3 段')).toBeVisible();
  expect(screen.getByText('<script>仅作文本</script>')).toBeVisible();
  change('检索正文与文内表', '文内样例');
  expect(screen.getByText('未结算')).toBeVisible();
  expect(screen.queryByText('第一段')).toBeNull();
  change('阅读区域', 'data');
  expect(screen.getByText(/页签 gid=8/)).toHaveTextContent('B5:I22@4');
  change('查找记录', marker);
  expect(screen.getByText('1 / 18 条记录')).toBeVisible();
  click('展开原表第 5 行');
  expect(screen.getByText(marker)).toBeVisible();
  expect(screen.getAllByText('1,200.0300').length).toBeGreaterThan(1);
  expect(screen.getAllByText('900719925474099300').length).toBeGreaterThan(1);
  expect(screen.getAllByText('=TEXT(0)')[0].closest('a')).toBeNull();
  click('展开全部列');
  expect(screen.getAllByText('原列 · 说明').length).toBeGreaterThan(0);
  click('重置');
  change('原表行号', '6');
  expect(button('展开原表第 6 行')).toBeVisible();
  change('日期起', '2024-01-01');
  expect(screen.getByText('没有匹配记录。')).toBeVisible();
  expect(localStorage.length + sessionStorage.length).toBe(0);
});

function history(rates: string[], missing: string[], dates: string[]) {
  const data = reading();
  const table = data.tables[0];
  const source = data.sources[1];
  table.columns[3] = '命中率';
  source.columns[3] = {
    name: '命中率',
    label: '命中率',
    kind: 'percent',
    unit: '%',
    zone: '',
    missing,
  };
  source.columns[0].missing = dates;
  source.locator = 'B5:I' + (4 + rates.length) + '@4';
  table.rows = rates.map((rate, i) => {
    const row = [...table.rows[0]];
    row[0] = '2024-01-' + String(i + 1).padStart(2, '0');
    row[3] = rate;
    return row;
  });
  return data;
}

function twoRates(coverage: string[], first = false) {
  const data = history(['50%', '51%', '52%', '53%', '54%', '55%'], [], []);
  const table = data.tables[0];
  const source = data.sources[1];
  const index = first ? 2 : 4;
  table.columns[index] = '覆盖率';
  source.columns[index] = {
    ...source.columns[3],
    name: '覆盖率',
    label: '覆盖率',
    missing: ['99%'],
  };
  table.rows.forEach((row, i) => {
    row[index] = coverage[i];
  });
  return data;
}

it.each([false, true])(
  'keeps other rate series reachable when a short series is first=%s',
  async (first) => {
    const state = mount(library + '?view=records');
    const data = twoRates(['40%', '41%', '42%', '99%', '99%', '99%'], first);
    state.read = () => Response.json(data);
    await screen.findByRole('heading', { name: '合成原表' });
    if (!first) {
      expect(screen.getByLabelText('命中率观察日')).toHaveAttribute('max', '5');
      change('走势指标', '覆盖率');
    }
    expect(screen.getByLabelText('走势指标')).toHaveValue('覆盖率');
    expect(screen.queryByRole('slider')).toBeNull();
    expect(screen.getByText(/有效观察不足 4 个/)).toBeVisible();
    click('重置');
    click('重新读取');
    await waitFor(() => expect(button('重新读取')).toBeEnabled());
    change('走势指标', '命中率');
    expect(screen.getByLabelText('命中率观察日')).toHaveAttribute(
      'aria-valuetext',
      '2024-01-06 55%',
    );
  },
);

it('keeps other rate series reachable after category, duplicate date and missing filters', async () => {
  const state = mount(library + '?view=records');
  const data = twoRates(['40%', '41%', '42%', '43%', '99%', '99%']);
  const rows = data.tables[0].rows;
  rows[4][0] = rows[3][0];
  rows[5][1] = '甲';
  state.read = () => Response.json(data);
  await screen.findByRole('heading', { name: '合成原表' });
  expect(screen.getByText('选择单一类别查看比率走势。')).toBeVisible();
  change('类别', '乙');
  expect(screen.queryByRole('slider')).toBeNull();
  expect(screen.getByText(/观察日期重复/)).toBeVisible();
  change('走势指标', '覆盖率');
  expect(screen.getByLabelText('覆盖率观察日')).toHaveAttribute('max', '3');
  change('日期起', '2024-01-02');
  expect(screen.queryByRole('slider')).toBeNull();
  expect(screen.getByLabelText('走势指标')).toHaveValue('覆盖率');
  click('重置');
  expect(screen.getByLabelText('覆盖率观察日')).toHaveAttribute('max', '3');
  change('走势指标', '命中率');
  expect(screen.getByText('选择单一类别查看比率走势。')).toBeVisible();
});

it('plots v2 signed and grouped source percents with the original text and exact bounds', async () => {
  const state = mount(library + '?view=records');
  const values = ['+52.5%', '-0.000%', '0,001%', '+000,100.0000%'];
  state.read = () => Response.json(history(values, [], []));
  await screen.findByRole('heading', { name: '合成原表' });
  const slider = screen.getByLabelText('命中率观察日');
  const curve = screen.getByRole('img', { name: '命中率按日期排列' });
  expect(curve.querySelector('polyline')).toHaveAttribute(
    'points',
    '0,57 200,120 400,118.8 600,0',
  );
  values.forEach((v, i) => {
    fireEvent.change(slider, { target: { value: String(i) } });
    expect(slider).toHaveAttribute(
      'aria-valuetext',
      '2024-01-0' + (i + 1) + ' ' + v,
    );
  });
});

it.each([
  '-0.000000000000000000000000001%',
  '+0,100.000000000000000000001%',
  '0,01%',
  '0000,001%',
  '00,0,001%',
  '1.2,300%',
  ' 20%',
  '20% ',
  '1e1%',
  '0'.repeat(128) + '1%',
])(
  'rejects invalid or out-of-range v2 percent %s without hiding a valid metric',
  async (invalid) => {
    const state = mount(library + '?view=records');
    state.read = () =>
      Response.json(
        twoRates(['40%', '41%', '42%', '43%', '44%', invalid], true),
      );
    await screen.findByRole('heading', { name: '合成原表' });
    expect(screen.queryByRole('slider')).toBeNull();
    expect(screen.getByText(/百分比格式或范围/)).toBeVisible();
    change('走势指标', '命中率');
    expect(screen.getByLabelText('命中率观察日')).toHaveAttribute('max', '5');
  },
);

it.each([
  ['text', '%'],
  ['identifier', '%'],
  ['text', '原文'],
  ['identifier', '原文'],
  ['percent', '原文'],
])(
  'does not infer a v2 percent from the title with kind %s and unit %s',
  async (kind, unit) => {
    const state = mount(library + '?view=records');
    const data = twoRates(['40%', '41%', '42%', '43%', '44%', '45%']);
    data.sources[1].columns[3].kind = kind;
    data.sources[1].columns[3].unit = unit;
    state.read = () => Response.json(data);
    await screen.findByRole('heading', { name: '合成原表' });
    expect(screen.queryByRole('option', { name: '命中率' })).toBeNull();
    expect(screen.getByLabelText('覆盖率观察日')).toHaveAttribute('max', '5');
  },
);

it('keeps percent-like text and identifiers in the table without offering a trend', async () => {
  const state = mount(library + '?view=records');
  const data = twoRates(['40%', '41%', '42%', '43%', '44%', '45%']);
  const columns = data.sources[1].columns;
  columns[3].kind = 'text';
  columns[4].kind = 'identifier';
  columns[3].unit = columns[4].unit = '原文';
  state.read = () => Response.json(data);
  await screen.findByRole('heading', { name: '合成原表' });
  expect(screen.queryByLabelText('走势指标')).toBeNull();
  expect(screen.queryByRole('slider')).toBeNull();
  expect(screen.getByText('6 / 6 条记录')).toBeVisible();
});

it('handles a declared missing group and a bad date per metric while keeping the original rows available', async () => {
  const state = mount(library + '?view=records');
  const data = twoRates(['40%', '41%', '42%', '43%', '99%', '99%']);
  const rows = data.tables[0].rows;
  rows[4][0] = '2024-02-30';
  rows[5][1] = 'N/A';
  state.read = () => Response.json(data);
  await screen.findByRole('heading', { name: '合成原表' });
  change('类别', 'N/A');
  expect(screen.getByText(/类别缺失，无法确认/)).toBeVisible();
  change('类别', '乙');
  expect(screen.getByText(/观察日期无效/)).toBeVisible();
  expect(screen.queryByRole('slider')).toBeNull();
  change('走势指标', '覆盖率');
  expect(screen.getByLabelText('覆盖率观察日')).toHaveAttribute('max', '3');
  expect(screen.getByText('5 / 6 条记录')).toBeVisible();
});

it.each([
  ['identifier', '2024-01-04'],
  ['text', '2024-02-31'],
  ['text', '2024-01-04备注'],
  ['text', '2024-01-04T25:00:00Z'],
  ['text', '2024-01-04T00:01:02Z后缀'],
  ['date', '2024-01-04T00:00:00Z'],
])(
  'does not chart a date column with kind %s and value %s as a day',
  async (kind, last) => {
    const state = mount(library + '?view=records');
    const data = history(['50%', '51%', '52%', '53%'], [], []);
    data.sources[1].columns[0].kind = kind;
    data.tables[0].rows[3][0] = last;
    state.read = () => Response.json(data);
    await screen.findByRole('heading', { name: '合成原表' });
    expect(screen.queryByRole('slider')).toBeNull();
    expect(screen.getByText(/观察日期无效/)).toBeVisible();
    expect(screen.getByText('4 / 4 条记录')).toBeVisible();
  },
);

it('keeps the displayed day of valid text timestamps, including an offset crossing UTC midnight', async () => {
  const state = mount(library + '?view=records');
  const data = history(['50%', '51%', '52%', '53%'], [], []);
  data.sources[1].columns[0].kind = 'text';
  const rows = data.tables[0].rows;
  rows[1][0] += ' 09:34';
  rows[2][0] += 'T12:00:00Z';
  rows[3][0] += 'T23:45:12.012345678-08:00';
  state.read = () => Response.json(data);
  await screen.findByRole('heading', { name: '合成原表' });
  expect(screen.getByLabelText('命中率观察日')).toHaveAttribute(
    'aria-valuetext',
    '2024-01-04 53%',
  );
});

function asVersion(data: ReturnType<typeof reading>, version: number) {
  const { tables, as_of, published_at } = data;
  return version === 1
    ? { version, tables, as_of, published_at, documents: [] }
    : data;
}

it('distinguishes tabs, literal symbols, reserved categories and generated labels without changing raw values', async () => {
  const state = mount(library + '?view=records');
  const data = literalTable();
  const groups = [
    '全部',
    '全部（原表值）',
    'A\tB',
    'A B',
    '␠',
    '⟨U+2420⟩',
    '类别 1 · 全部',
    'A\nB',
  ];
  data.tables[0].rows.forEach((row, i) => {
    row[1] = groups[i];
  });
  const metrics = ['命中率␠', '命中率⟨U+2420⟩', '命中率\t'];
  metrics.forEach((name, i) => {
    data.tables[0].columns[i + 2] = name;
    data.sources[1].columns[i + 2].name = name;
    data.sources[1].columns[i + 2].label = name;
  });
  state.read = () => Response.json(data);
  await screen.findByRole('heading', { name: '合成原表' });
  const options = (name: string) =>
    within(screen.getByLabelText(name)).getAllByRole('option');
  for (const [name, values] of [
    ['类别', ['', ...groups]],
    ['走势指标', metrics],
  ] as const) {
    const all = options(name);
    expect(new Set(all.map((o) => o.textContent)).size).toBe(values.length);
    values.forEach((v, i) => expect(all[i]).toHaveValue(v));
  }
  expect(options('类别')[3]).toHaveTextContent('A⇥B');
  expect(options('类别')[8]).toHaveTextContent('A↵B');
  change('类别', 'A\tB');
  expect(screen.getByText('1 / 8 条记录')).toBeVisible();
  expect(button('展开原表第 7 行')).toBeVisible();
});

it('keeps the precise linked card across equivalent rereads and stops at a changed reference', async () => {
  const state = mount(route);
  state.items = [entry(spec)];
  state.read = () => Response.json(literalTable());
  fireEvent.click(await screen.findByRole('button', { name: /回到原表/ }));
  await screen.findByRole('heading', { name: '合成原表' });
  change('日期起', '2024-03-04');
  const refreshed = literalTable();
  refreshed.valid_until = '2099-03-02T00:00:00Z';
  state.read = () => Response.json(refreshed);
  click('重新读取');
  await screen.findByText('8 / 8 条记录');
  expect(screen.getByRole('heading', { name: '合成原表' })).toBeVisible();
  expect(screen.getByText('合成假设是否成立')).toBeVisible();
  expect(screen.getByLabelText('日期起')).toHaveValue('');
  state.read = () =>
    Response.json({
      ...refreshed,
      cards: [{ ...card, version: 4, card_digest: '7'.repeat(64) }],
    });
  click('重新读取');
  await screen.findByText(/不会替换为其他版本/);
  expect(screen.queryByText('合成假设是否成立')).toBeNull();
  expect(screen.queryByLabelText('日期起')).toBeNull();
});

it('clears local filters and retains the selected table on a one-second publication change', async () => {
  const state = mount(library + '?view=records');
  const data = literalTable();
  state.read = () => Response.json(data);
  await screen.findByRole('heading', { name: '合成原表' });
  change('检索全部资料', '合成原表');
  change('日期起', '2024-03-04');
  state.read = () =>
    Response.json({ ...data, published_at: '2024-03-07T00:00:01Z' });
  click('重新读取');
  await screen.findByText('8 / 8 条记录');
  expect(screen.getByRole('heading', { name: '合成原表' })).toBeVisible();
  expect(screen.getByLabelText('检索全部资料')).toHaveValue('');
  expect(screen.getByLabelText('日期起')).toHaveValue('');
});

it.each([1, 2])(
  'keeps whitespace-distinct category and metric labels selectable in v%s',
  async (version) => {
    const state = mount(library + '?view=records');
    state.read = () => Response.json(asVersion(literalTable(), version));
    await screen.findByRole('heading', { name: '合成原表' });
    const group = within(screen.getByLabelText('类别'));
    const measures = within(screen.getByLabelText('走势指标'));
    expect(group.getByRole('option', { name: /^Beta$/ })).toHaveValue('Beta');
    expect(group.getByRole('option', { name: 'Beta␠' })).toHaveValue('Beta ');
    expect(measures.getByRole('option', { name: '近月␠␠覆盖率' })).toHaveValue(
      '近月  覆盖率',
    );
    change('类别', 'Beta');
    expect(screen.getByRole('slider')).toHaveAttribute(
      'aria-valuetext',
      '2024-03-04 99%',
    );
    change('类别', 'Beta ');
    expect(screen.getByText('4 / 8 条记录')).toBeVisible();
    expect(screen.getByRole('slider')).toHaveAttribute(
      'aria-valuetext',
      '2024-03-04 23%',
    );
    change('走势指标', '近月  覆盖率');
    expect(screen.getByRole('slider')).toHaveAttribute(
      'aria-valuetext',
      '2024-03-04 37%',
    );
    change('走势指标', '近月 覆盖率');
    expect(screen.getByRole('slider')).toHaveAttribute(
      'aria-valuetext',
      '2024-03-04 47%',
    );
  },
);

it.each([1, 2])(
  'uses the same real days in v%s ordering, inclusive filters and rate charts',
  async (version) => {
    const state = mount(library + '?view=records');
    const data = history(['50%', '51%', '52%', '53%', '54%', '55%'], [], []);
    data.sources[1].columns[0].kind = 'text';
    data.as_of = '2024-03-06';
    data.published_at = '2024-03-07T00:00:00Z';
    [
      '2024-02-29',
      '2024-03-01',
      '2024-03-02 10:30',
      '2024-03-04T23:45:00-08:00',
      '2024-02-30',
      '2024-03-05备注',
    ].forEach((v, i) => {
      data.tables[0].rows[i][0] = v;
    });
    state.read = () => Response.json(asVersion(data, version));
    await screen.findByRole('heading', { name: '合成原表' });
    expect(screen.getByText('6 / 6 条记录')).toBeVisible();
    expect(screen.getByText('2024-03-05备注')).toBeInTheDocument();
    expect(screen.queryByRole('slider')).toBeNull();
    const body = within(
      screen.getByRole('region', { name: '合成原表明细' }),
    ).getAllByRole('row');
    expect(body[1]).toHaveTextContent('2024-03-04T23:45:00-08:00');
    change('日期起', '2024-03-05');
    change('日期止', '2024-03-05');
    expect(screen.getByText('没有匹配记录。')).toBeVisible();
    change('日期起', '2024-02-29');
    change('日期止', '2024-03-04');
    expect(screen.getByText('4 / 6 条记录')).toBeVisible();
    expect(screen.queryByText('2024-02-30')).toBeNull();
    expect(screen.getByRole('slider')).toHaveAttribute(
      'aria-valuetext',
      '2024-03-04 53%',
    );
    change('日期起', '2024-03-04');
    expect(screen.getByText('1 / 6 条记录')).toBeVisible();
    click('重置');
    expect(screen.getByText('6 / 6 条记录')).toBeVisible();
  },
);

it.each([1, 2])(
  'resets v%s table filters on same-second replacement and rollback while preserving identical refetches',
  async (version) => {
    const state = mount(library + '?view=records');
    const original = literalTable();
    const replacement = literalTable();
    replacement.tables[0].title = '替换原表';
    replacement.sources[1].revision = 'r13';
    replacement.sources[1].digest = 'a'.repeat(64);
    replacement.cards[0].version++;
    replacement.cards[0].card_digest = 'b'.repeat(64);
    state.read = () => Response.json(asVersion(original, version));
    await screen.findByRole('heading', { name: '合成原表' });
    change('类别', 'Beta');
    change('日期起', '2024-03-02');
    change('走势指标', '近月 覆盖率');
    await act(async () => {
      await client.refetchQueries({ queryKey: libraryKey });
    });
    expect(screen.getByText('2 / 8 条记录')).toBeVisible();
    expect(screen.getByLabelText('走势指标')).toHaveValue('近月 覆盖率');
    const next = asVersion(replacement, version);
    state.read = () =>
      Response.json({
        ...next,
        tables: [
          {
            ...next.tables[0],
            date_column: undefined,
            category_column: undefined,
          },
        ],
      });
    click('重新读取');
    await screen.findByRole('heading', { name: '替换原表' });
    expect(screen.getByText('8 / 8 条记录')).toBeVisible();
    expect(screen.queryByLabelText('类别')).toBeNull();
    expect(screen.queryByLabelText('日期起')).toBeNull();
    expect(screen.queryByLabelText('走势指标')).toBeNull();
    change('查找记录', 'filter-to-clear');
    state.read = () => Response.json(asVersion(original, version));
    click('重新读取');
    await screen.findByRole('heading', { name: '合成原表' });
    expect(screen.getByText('8 / 8 条记录')).toBeVisible();
    expect(screen.getByLabelText('查找记录')).toHaveValue('');
    expect(screen.getByLabelText('日期起')).toHaveValue('');
    expect(screen.getByLabelText('类别')).toHaveValue('');
    expect(screen.getByLabelText('走势指标')).toHaveValue('命中率');
  },
);

it.each([1, 2])(
  'never indexes a removed date column on a v%s replacement with the same ID and time',
  async (version) => {
    const state = mount(library + '?view=records');
    const data = asVersion(literalTable(), version);
    state.read = () => Response.json(data);
    await screen.findByRole('heading', { name: '合成原表' });
    change('日期起', '2024-03-04');
    expect(screen.getByText('2 / 8 条记录')).toBeVisible();
    state.read = () =>
      Response.json({
        ...data,
        tables: [{ ...data.tables[0], date_column: undefined }],
      });
    click('重新读取');
    await waitFor(() => expect(screen.queryByLabelText('日期起')).toBeNull());
    expect(screen.getByText('8 / 8 条记录')).toBeVisible();
    expect(screen.getByLabelText('类别')).toHaveValue('');
  },
);

it.each([1, 2])(
  'drops a hidden category filter on v%s refresh without a new publication second',
  async (version) => {
    const state = mount(library + '?view=records');
    const data = asVersion(literalTable(), version);
    state.read = () => Response.json(data);
    await screen.findByRole('heading', { name: '合成原表' });
    change('类别', 'Beta');
    expect(screen.getByText('4 / 8 条记录')).toBeVisible();
    state.read = () =>
      Response.json({
        ...data,
        tables: [{ ...data.tables[0], category_column: undefined }],
      });
    click('重新读取');
    await waitFor(() => expect(screen.queryByLabelText('类别')).toBeNull());
    expect(screen.getByText('8 / 8 条记录')).toBeVisible();
  },
);

it('resets hidden reading filters when a refresh switches schemas in either direction', async () => {
  const state = mount();
  await screen.findByText('第一段');
  change('阅读区域', 'data');
  change('检索全部资料', '合成原表');
  expect(screen.getByRole('heading', { name: '合成原表' })).toBeVisible();
  const { as_of, published_at, tables, documents } = reading();
  const old = {
    ...documents[0],
    title: '旧版文档',
    source_url: documents[0].source_url.split('?')[0],
  };
  state.read = () =>
    Response.json({
      version: 1,
      documents: [old],
      tables,
      as_of,
      published_at,
    });
  click('重新读取');
  await waitFor(() => expect(screen.queryByLabelText('阅读区域')).toBeNull());
  expect(screen.getByRole('heading', { name: '旧版文档' })).toBeVisible();
  expect(screen.getByLabelText('检索正文与文内表')).toHaveValue('');
  change('检索正文与文内表', '旧版');
  state.read = () => Response.json(reading());
  click('重新读取');
  expect(await screen.findByLabelText('阅读区域')).toHaveValue('');
  expect(screen.getByLabelText('检索全部资料')).toHaveValue('');
  expect(screen.getByLabelText('检索正文与文内表')).toHaveValue('');
  expect(screen.getByText('第一段')).toBeVisible();
});

it.each([
  ['100.0000000000000000000001%', false],
  ['100.0000000000000000000000%', true],
  ['99.9999999999999999999999%', true],
])(
  'checks %s at the exact upper limit before plotting',
  async (last, valid) => {
    const state = mount(library + '?view=records');
    state.read = () =>
      Response.json(history(['50%', '51%', '52%', last], [], []));
    await screen.findByRole('heading', { name: '合成原表' });
    if (valid)
      expect(screen.getByRole('slider')).toHaveAttribute(
        'aria-valuetext',
        '2024-01-04 ' + last,
      );
    else expect(screen.queryByRole('slider')).toBeNull();
  },
);

it.each(['99%', 'N/A'])(
  'omits a declared %s from the v2 plot and slider without removing the original row',
  async (marker) => {
    const state = mount(library + '?view=records');
    state.read = () =>
      Response.json(
        history(['50%', '51%', '52%', '53%', '54%', marker], [marker], []),
      );
    const slider = await screen.findByRole('slider', { name: '命中率观察日' });
    expect(
      within(screen.getByRole('region', { name: '合成原表明细' })).getByText(
        marker,
      ),
    ).toHaveTextContent(marker + '（缺失）');
    expect(slider).toHaveAttribute('max', '4');
    expect(slider).toHaveAttribute('aria-valuetext', '2024-01-05 54%');
    const curve = screen.getByRole('img', { name: '命中率按日期排列' });
    expect(
      curve.querySelector('polyline')?.getAttribute('points')?.split(' '),
    ).toHaveLength(5);
    expect(screen.getByText('6 / 6 条记录')).toBeVisible();
  },
);

it('excludes missing dates and N/A before graph validation and preserves exact observed zero', async () => {
  const state = mount(library + '?view=records');
  const precise = '52.00000000000000002%';
  state.read = () =>
    Response.json(
      history(
        ['0%', '51%', precise, '53%', '54%', 'N/A'],
        ['N/A'],
        ['2024-01-05'],
      ),
    );
  await screen.findByRole('heading', { name: '合成原表' });
  const slider = screen.getByRole('slider', { name: '命中率观察日' });
  expect(slider).toHaveAttribute('max', '3');
  expect(slider).toHaveAttribute('aria-valuetext', '2024-01-04 53%');
  fireEvent.change(slider, { target: { value: '0' } });
  expect(slider).toHaveAttribute('aria-valuetext', '2024-01-01 0%');
  fireEvent.change(slider, { target: { value: '2' } });
  expect(slider).toHaveAttribute('aria-valuetext', '2024-01-03 ' + precise);
});

it('requires four valid date and rate pairs even when missing markers look like valid observations', async () => {
  const state = mount(library + '?view=records');
  state.read = () =>
    Response.json(
      history(['50%', '51%', '52%', '99%', '54%'], ['99%'], ['2024-01-05']),
    );
  await screen.findByRole('heading', { name: '合成原表' });
  expect(screen.queryByRole('slider')).toBeNull();
  expect(screen.queryByRole('img', { name: '命中率按日期排列' })).toBeNull();
  expect(screen.getByText('5 / 5 条记录')).toBeVisible();
});

it('preserves numeric-looking values in a v1 chart with no missing metadata', async () => {
  const state = mount(library + '?view=records');
  const { tables, as_of, published_at } = history(
    ['50%', '51%', '52%', '99%'],
    ['99%'],
    [],
  );
  state.read = () =>
    Response.json({ version: 1, tables, documents: [], as_of, published_at });
  const slider = await screen.findByRole('slider', { name: '命中率观察日' });
  expect(slider).toHaveAttribute('aria-valuetext', '2024-01-04 99%');
});

it('refuses expired, misaligned or untrusted documents, and closes stale research while keeping reading available', async () => {
  const data = reading();
  for (const invalid of [
    { valid_until: '2000-01-01T00:00:00Z' },
    { sources: data.sources.slice(0, 1) },
    { sources: [data.sources[0], { ...data.sources[1], locator: 'B6:I22@4' }] },
    { cards: [{ ...card, as_of_ns: Number(card.as_of_ns) }] },
    { cards: [{ ...card, study_scope: { ...card.study_scope, train: 1 } }] },
    {
      documents: [
        {
          ...data.documents[0],
          source_url: 'https://other.invalid/edit?tab=t.1',
        },
      ],
    },
  ]) {
    vi.stubGlobal('fetch', async () => Response.json({ ...data, ...invalid }));
    await expect(readLibrary(new AbortController().signal)).rejects.toThrow();
  }
  const state = mount();
  state.read = () => Response.json({ ...data, stale_reason: 'source_changed' });
  await screen.findByText(/最近刷新失败/);
  expect(screen.queryByText('预填合成模拟')).toBeNull();
  expect(screen.queryByText('预填真实研究计划')).toBeNull();
});

it('keeps a failed or unconfirmed sign-out locked across routes and clears pending responses before retry', async () => {
  const state = mount();
  await screen.findByText('第一段');
  state.fail = true;
  let release!: (v: Response) => void;
  state.read = () =>
    new Promise<Response>((resolve) => {
      release = resolve;
    });
  click('重新读取');
  await waitFor(() => expect(release).toBeTypeOf('function'));
  click('退出管理员会话');
  expect(screen.queryByText('第一段')).toBeNull();
  expect(client.getQueryData(libraryKey)).toBeUndefined();
  await screen.findByText(/无法确认服务端/);
  await act(async () => {
    release(Response.json(reading()));
  });
  await visit(route);
  await visit(library);
  expect(screen.queryByText('第一段')).toBeNull();
  state.fail = false;
  state.active = false;
  click('重试退出');
  await screen.findByText(/无法确认服务端/);
  state.active = true;
  click('重试退出');
  await screen.findByText('管理员会话已退出。');
  expect(state.deletes).toHaveLength(3);
  for (const req of state.deletes) {
    expect(req.headers.get('X-CSRF-Token')).toBe('synthetic');
    expect(req.credentials).toBe('same-origin');
    expect(req.cache).toBe('no-store');
  }
  expect(sessionStorage.length).toBe(0);
  expect(client.getQueryData(libraryKey)).toBeUndefined();
});
it('clears the linked v3 source after losing data rights while independently retaining the read-only plan', async () => {
  const state = mount();
  state.items = [entry({ ...spec, snapshot: 'd'.repeat(64) })];
  await screen.findByText('查看关联计划与报告');
  expect(screen.queryByText(/预填/)).toBeNull();
  click('查看关联计划与报告');
  await screen.findByRole('article', { name: '计划详情' });
  await screen.findByText('合成假设是否成立');
  expect(screen.queryByLabelText('快照摘要')).toBeNull();
  expect(screen.queryByText('确认登记此版本')).toBeNull();
  state.read = () => new Response(null, { status: 503 });
  click('刷新列表');
  await screen.findByText(/同版研究卡不可读/);
  expect(screen.queryByText('合成假设是否成立')).toBeNull();
  expect(screen.queryByLabelText('计划详情')).toBeNull();
  click('查看全部任务');
  await screen.findByText(/同版原件不可读/);
  expect(screen.getByText('版本证据与规范内容')).toBeVisible();
  expect(screen.queryByText(/暂停计划|恢复计划|取消计划|收紧预算/)).toBeNull();
  expect(screen.queryByLabelText('新优先级')).toBeNull();
});
it('keeps old unmapped card evidence read-only and refuses to replace it with a different version', async () => {
  const state = mount();
  const old = Object.fromEntries(
    Object.entries(card).filter(([k]) => !k.startsWith('study_')),
  );
  state.read = () =>
    Response.json({
      ...reading(),
      cards: [{ ...old, status: 'awaiting_data', data_gaps: ['缺少报价'] }],
    });
  state.items = [entry()];
  await screen.findByText('查看关联计划与报告');
  expect(screen.queryByText(/预填/)).toBeNull();
  click('查看关联计划与报告');
  await screen.findByRole('article', { name: '计划详情' });
  expect(screen.queryByLabelText('合成配对基准')).toBeNull();
  fireEvent.click(screen.getByText('版本证据与规范内容'));
  expect(Object.keys(JSON.parse(entry().plan.canonical))).toHaveLength(30);
  expect(screen.getByText(spec.as_of_ns)).toBeVisible();
  expect(screen.getByText('0.0500')).toBeVisible();
  expect(screen.getByText('equal-width-v1')).toBeVisible();
  expect(screen.getByText(entry().plan.canonical)).toBeVisible();
  state.read = () =>
    Response.json({
      ...reading(),
      cards: [{ ...card, version: 4, card_digest: 'f'.repeat(64) }],
    });
  click(/回到原文/);
  await screen.findByText(/不会替换为其他版本/);
  expect(screen.queryByText('第一段')).toBeNull();
});

const readIndex = async (items: unknown[]) => {
  vi.stubGlobal('fetch', async (request: Request) => {
    expect(request.method).toBe('GET');
    expect(new URL(request.url).pathname).toBe(plans);
    return Response.json({ items });
  });
  const result = await studiesWeb.list(new AbortController().signal);
  if (!result.every((row) => row.kind === 'history'))
    throw new Error('Expected historical study');
  return result;
};
it('agrees with the Finance reference digest and all seven templates, including paired first releases', async () => {
  const shared = {
    ...spec,
    as_of_ns: '1704067200000000000',
    baseline: 'matched-direction-v1',
    card_digest:
      'c758fe7bc3901712ad5f1381f1674f4880ec749767c254b6069587fdbf35c619',
    category: 'macro',
    cost_bps: '5',
    lookbacks: [2, 3, 5],
    research_id: 'simulation',
    source_id: 'example',
    template: 'event-surprise-v1',
    train: 12,
    validation: 10,
    version: 1,
    visibility: 'public',
  };
  const [verified] = await readIndex([entry(shared)]);
  expect(verified.plan.digest).toBe(
    '6be7a11f06a10a6b68b02c491955e67132c989d2d5d78a77f6ba2e3e1cca4f28',
  );
  const rows = await readIndex(
    [
      ['prediction-audit-v1', 'prediction'],
      ['drawdown-audit-v1', 'drawdown'],
      ['expiry-pricing-v1', 'expiry'],
      ['intraday-direction-v1', 'intraday'],
      ['event-surprise-v1', 'macro'],
      ['event-surprise-v1', 'earnings'],
      ['decision-window-v1', 'macro'],
      ['news-window-v1', 'news'],
    ].map(([template, category], i) =>
      entry({ ...shared, template, category, version: i + 1 }),
    ),
  );
  expect(rows).toHaveLength(8);
  for (const change of [
    { as_of_ns: '01704067200000000000' },
    { as_of_ns: '1699999999999999999' },
    { as_of_ns: '9223372036854775808' },
    { as_of_ns: 1704067200000000000 },
    { window_ns: '14400000000000' },
    { category: 'news' },
    { timezone: 'local' },
    { source_id: '../path' },
    { instrument: 'name/' },
    { compute: 'gpu_only' },
    { baseline: 'equal-width-v1' },
    { verification: 'historical' },
    { template: 'custom' },
    { extra: null },
    { cost_bps: '0.00000000000000001' },
  ])
    await expect(
      readIndex([entry({ ...shared, ...change })]),
    ).rejects.toThrow();
});
it('separates UTC decision dates, event nanoseconds and rolling pairs in historical v3 evidence', async () => {
  const state = mount(route);
  state.items = [entry()];
  const result = within(
    await screen.findByRole('article', { name: '计划详情' }),
  );
  fireEvent.click(result.getByText('版本证据与规范内容'));
  expect(result.queryByRole('textbox')).toBeNull();
  expect(
    result.getByText('训练期（UTC 决策日期数）').nextElementSibling,
  ).toHaveTextContent('60');
  expect(
    result.getByText('验证期（UTC 决策日期数）').nextElementSibling,
  ).toHaveTextContent('30');
  expect(
    result.getByText('候选滚动窗口（有效配对数）').nextElementSibling,
  ).toHaveTextContent('2、5、10');
  for (const label of [
    'research.v3',
    '训练期（UTC 决策日期数）',
    '验证期（UTC 决策日期数）',
    '候选滚动窗口（有效配对数）',
    '事件窗口（纳秒）',
  ])
    expect(result.getByText(label)).toBeVisible();
});

it('shows an event refutation with exact rates and no factor promotion', async () => {
  const state = mount(route);
  state.items = [
    entry(
      { ...spec, snapshot: '9'.repeat(64) },
      {
        ...complete,
        event_finding: observation(),
        verdict: 'rejected',
        permission: 'report_approved',
      },
    ),
  ];
  await screen.findByText('假设被否定');
  expect(screen.getByText('5 个有效配对 · 已验收')).toBeVisible();
  expect(screen.queryByText('5 日 · 已验收')).toBeNull();
  expect(screen.getByText('选中滚动窗口（有效配对数）')).toBeVisible();
  expect(screen.getByText(pairedRate)).toBeVisible();
  expect(screen.getByText('共同失效')).toBeVisible();
  expect(screen.queryByText('Rank IC')).toBeNull();
  expect(screen.queryByText('日线因子复核')).toBeNull();
});

const intraday = {
  ...spec,
  template: 'intraday-direction-v1',
  category: 'intraday',
  baseline: 'matched-direction-v1',
  cost_bps: '100.0000000000000001',
  snapshot: '9'.repeat(64),
};
const paired = {
  ...observation(),
  chosen_lag: 2,
  at_boundary: true,
  excluded: 0,
  overlapping: 0,
  exclusions: {},
};

// Two identical non-overlapping observations at the fee boundary. Reference
// values use the exact signed price difference before rounding to 34 digits.
// With just the first observation, the mean alone determines the verdict.
it.each([
  // Mean after fees, signal and baseline hit rates, rolling difference, verdict.
  ['1.000000000000000001000000000000000E-38', '1', '0', '1', 'inconclusive'],
  ['-0.02000000000000000002000000000000000', '0', '1', '-1', 'rejected'],
  ['-1.010101010101010100999897969594939E-40', '0', '0', '0', 'rejected'],
  ['0', '0', '0', '0', 'rejected'],
  ['0E-16', '0', '0', '0', 'rejected'],
  ['0E-38', '0', '0', '0', 'rejected'],
  ['1.010101010101009998979695949392929E-54', '1', '0', '1', 'inconclusive'],
  ['-1.010101010101010203040506070809111E-54', '0', '0', '0', 'rejected'],
])(
  'reads the original intraday mean %s and checks both full and short holdouts',
  async (mean_net_return, hit_rate, baseline_rate, score, verdict) => {
    function result(evaluated: number) {
      const event_finding = {
        ...paired,
        evaluated,
        hit_rate,
        baseline_rate,
        joint_misses: hit_rate === '0' && baseline_rate === '0' ? evaluated : 0,
        mean_net_return,
        score: evaluated === 1 ? null : score,
      };
      return {
        ...complete,
        permission: 'report_approved',
        verdict,
        event_finding,
      };
    }
    for (const evaluated of [1, 2]) {
      const progress = result(evaluated);
      const [row] = await readIndex([entry(intraday, progress)]);
      expect(row.plan.spec).toEqual(intraday);
      expect(row.progress).toEqual(progress);
      const opposite = verdict === 'rejected' ? 'inconclusive' : 'rejected';
      await expect(
        readIndex([entry(intraday, { ...progress, verdict: opposite })]),
      ).rejects.toThrow(InvalidStudyResponse);
    }
    const state = mount(route);
    state.items = [entry(intraday, result(1))];
    const report = within(
      await screen.findByRole('region', { name: '事件验收报告' }),
    );
    expect(report.getByText('观察不足，未评分')).toBeVisible();
    expect(
      report.getByText('平均费后收益').nextElementSibling?.textContent,
    ).toBe(mean_net_return);
    expect(
      report.getByText(verdict === 'rejected' ? '假设被否定' : '证据不足'),
    ).toBeVisible();
  },
);

// Finance's four-observation examples use loss, gain, gain, loss.
// Averaging the rounded returns would erase both nonzero means.
const fourPairs = {
  evaluated: 4,
  hit_rate: '0.5',
  baseline_rate: '0.5',
  score: '0.3333333333333333333333333333333333',
};
// The 29-observation means underflow to zero in JS numbers. The order
// leaves a positive rolling score in both cases, so the mean decides.
const twentyNinePairs = {
  evaluated: 29,
  hit_rate: '0.4827586206896551724137931034482759',
  baseline_rate: '0.5172413793103448275862068965517241',
  score: '0.03703703703703703703703703703703704',
};
it.each([
  ['1.101915831071513440342514760699997E-37', 'inconclusive', fourPairs],
  ['-3.656150094626820968512753056799472E-37', 'rejected', fourPairs],
  ['0', 'rejected', fourPairs],
  ['5.024416292709166694385768274108333E-973', 'inconclusive', twentyNinePairs],
  [
    '-5.024416292709166694385768274108333E-973',
    'rejected',
    {
      ...twentyNinePairs,
      hit_rate: twentyNinePairs.baseline_rate,
      baseline_rate: twentyNinePairs.hit_rate,
    },
  ],
] as const)(
  'checks the verdict when gains and losses leave a mean of %s',
  async (mean_net_return, verdict, stats) => {
    const plan = {
      ...intraday,
      lookbacks: [3, 5, 10],
      cost_bps: stats.evaluated === 4 ? '7.0000000000000001' : '0',
    };
    const event_finding = {
      ...paired,
      ...stats,
      chosen_lag: 3,
      joint_misses: 0,
      mean_net_return,
    };
    const progress = {
      ...complete,
      accepted: plan.lookbacks,
      permission: 'report_approved',
      verdict,
      event_finding,
    };
    const opposite = verdict === 'rejected' ? 'inconclusive' : 'rejected';
    await expect(
      readIndex([entry(plan, { ...progress, verdict: opposite })]),
    ).rejects.toThrow(InvalidStudyResponse);

    const state = mount(route);
    state.items = [entry(plan, progress)];
    const report = within(
      await screen.findByRole('region', { name: '事件验收报告' }),
    );
    expect(
      report.getByText(verdict === 'rejected' ? '假设被否定' : '证据不足'),
    ).toBeVisible();
    for (const [name, value] of [
      ['有效观察', String(stats.evaluated)],
      ['命中率', stats.hit_rate],
      ['基准命中率', stats.baseline_rate],
      ['滚动配对差', stats.score],
      ['平均费后收益', mean_net_return],
    ])
      expect(report.getByText(name).nextElementSibling?.textContent).toBe(
        value,
      );
  },
);

it('refuses missing, numeric or malformed intraday means even for a rejected report', async () => {
  for (const mean_net_return of [
    null,
    0,
    '-1e-54',
    '-0.' + '0'.repeat(40) + '1',
  ]) {
    const event_finding = {
      ...paired,
      evaluated: 2,
      hit_rate: '0',
      baseline_rate: '0',
      joint_misses: 2,
      score: '0',
      mean_net_return,
    };
    const progress = {
      ...complete,
      permission: 'report_approved',
      verdict: 'rejected',
      event_finding,
    };
    await expect(readIndex([entry(intraday, progress)])).rejects.toThrow(
      InvalidStudyResponse,
    );
  }
});

it('keeps exact rates and costs from a mapped card to the report, then retires it on cancellation', async () => {
  const state = mount();
  const data = reading();
  const mapped = data.cards[0];
  mapped.cost_bps = intraday.cost_bps;
  mapped.template = intraday.template;
  mapped.baseline = intraday.baseline;
  mapped.study_scope.baseline = intraday.baseline;
  mapped.study_scope.category = intraday.category;
  state.read = () => Response.json(data);
  const plan = intraday;
  state.items = [entry(plan)];
  await screen.findByText('查看关联计划与报告');
  expect(screen.getByText(intraday.cost_bps)).toBeVisible();
  expect(screen.queryByText(/预填/)).toBeNull();
  click('查看关联计划与报告');
  await screen.findByRole('article', { name: '计划详情' });
  fireEvent.click(screen.getByText('版本证据与规范内容'));
  expect(screen.getByText(intraday.cost_bps)).toBeVisible();
  expect(screen.getByText(intraday.snapshot)).toBeVisible();
  expect(screen.queryByText('确认登记此版本')).toBeNull();

  // Entry 10000, exits 10200, 10800, 10200. Signals -1, +1, -1 against
  // opposite baselines give two tied windows despite the positive mean.
  const event_finding = {
    ...paired,
    evaluated: 3,
    hit_rate: '0.3333333333333333333333333333333333',
    baseline_rate: '0.6666666666666666666666666666666667',
    joint_misses: 0,
    mean_net_return: '0.003333333333333333323333333333333333',
    score: '0',
  };
  const progress = {
    ...complete,
    permission: 'report_approved',
    verdict: 'rejected',
    event_finding,
  };
  const row = entry(plan, progress);
  state.items = [row];
  click('刷新列表');
  const report = within(
    await screen.findByRole('region', { name: '事件验收报告' }),
  );
  expect(report.getByText('假设被否定')).toBeVisible();
  expect(
    report.getByText(
      'SYN · matched-direction-v1 · 成本 ' + intraday.cost_bps + ' 基点',
    ),
  ).toBeVisible();
  for (const [name, value] of [
    ['有效观察', '3'],
    ['命中率', event_finding.hit_rate],
    ['基准命中率', event_finding.baseline_rate],
    ['共同失效', '0'],
    ['滚动配对差', '0'],
    ['平均费后收益', event_finding.mean_net_return],
  ])
    expect(report.getByText(name).nextElementSibling?.textContent).toBe(value);
  expect(report.getByText(complete.report)).toBeVisible();
  expect(screen.queryByText('日线因子复核')).toBeNull();

  // A late completion from the previous revision must not resurrect results.
  state.items = [
    {
      ...row,
      state: 'cancelled',
      revision: 1,
      actions: [
        { action: 'cancel', value: 0, created: 1704067202, revision: 1 },
      ],
    },
  ];
  click('刷新列表');
  await screen.findByText('已登记取消，等待本次修订的停止回执。');
  expect(screen.queryByRole('region', { name: '事件验收报告' })).toBeNull();
  expect(screen.queryByText(complete.report)).toBeNull();
  expect(screen.queryByText(event_finding.mean_net_return)).toBeNull();
  expect(screen.getByText(row.plan.digest)).toBeInTheDocument();
  expect(planWrites).toEqual([]);
});

it.each(['validation', 'holdout'])(
  'distinguishes %s exclusions without promoting a blocked attempt to a report',
  async (phase) => {
    const state = mount(route);
    state.items = [
      entry(spec, { ...noScore, event_gaps: { ...noScore.event_gaps, phase } }),
    ];
    await screen.findByText(
      (phase === 'holdout' ? '留出段' : '验证段') + ' · 无法评分',
    );
    expect(screen.getByText('缺少分区')).toBeVisible();
    expect(screen.getByText('未结算')).toBeVisible();
    expect(screen.queryByText('命中率')).toBeNull();
    expect(screen.queryByText(/报告摘要/)).toBeNull();
  },
);
it('rejects mixed results, unbounded counts, contradictory verdicts and unapproved exclusions', async () => {
  const f = observation();
  for (const p of [
    { ...complete, event_finding: f, revision: 1 },
    { ...complete, event_finding: f, finding: {} },
    { ...complete, event_finding: f, verdict: 'rejected' },
    { ...complete, event_finding: f, event_gaps: noScore.event_gaps },
    ...[
      { evaluated: 0 },
      { evaluated: 1 },
      { joint_misses: 13 },
      { joint_misses: 0 },
      { joint_misses: 7 },
      { hit_rate: '0.4166666666666666666666666666666666' },
      { baseline_rate: '0.20' },
      { hit_rate: '1E-99999' },
      { hit_rate: '1.000000000000000000000001' },
      { hit_rate: 0.2 },
      { excluded: 4 },
      { exclusions: { other: 3 } },
      { holdout_sha256: f.development_sha256 },
      { score: null },
      { mean_net_return: '1.0' },
    ].map((change) => ({ ...complete, event_finding: { ...f, ...change } })),
    { ...noScore, event_gaps: null },
    { ...noScore, event_gaps: { ...noScore.event_gaps, evaluated: 1 } },
    {
      ...noScore,
      event_gaps: { ...noScore.event_gaps, phase: 'validation', evaluated: 2 },
    },
    { ...noScore, event_gaps: { ...noScore.event_gaps, extra: 4 } },
    { ...noScore, attempts: 3 },
  ])
    await expect(readIndex([entry(spec, p)])).rejects.toThrow();
  const [one] = await readIndex([
    entry(spec, {
      ...complete,
      event_finding: {
        ...f,
        evaluated: 1,
        joint_misses: 1,
        hit_rate: '0',
        baseline_rate: '0',
        score: null,
      },
    }),
  ]);
  expect(one.progress?.event_finding?.score).toBeNull();
});
it('checks exact paired counts at the observation limit without expanding arbitrary exponents', async () => {
  const event_finding = {
    ...observation(),
    evaluated: 1000000,
    excluded: 0,
    exclusions: {},
    overlapping: 0,
    hit_rate: '1.00E-6',
    baseline_rate: '1',
    joint_misses: 0,
  };
  const [row] = await readIndex([entry(spec, { ...complete, event_finding })]);
  expect(row.progress?.event_finding).toEqual(event_finding);
});
it('keeps verified stops and unrelated plans when projections contradict control replay', async () => {
  const result = { ...complete, event_finding: observation() };
  const stopped = {
    ...complete,
    status: 'cancelled',
    reason: 'cancelled',
    accepted: [],
    report: '',
    verdict: 'unknown',
  };
  const controlled = (action: string, state: string, progress: object) => ({
    ...entry(spec, { ...progress, revision: 1 }),
    revision: 1,
    actions: [{ action, created: 1704067200, value: 0, revision: 1 }],
    state,
    attempt_limit: action === 'lower_budget' ? 0 : 6,
  });
  for (const progress of [
    result,
    noScore,
    { ...stopped, accepted: [2] },
    { ...stopped, conflicts: 1 },
    { ...stopped, event_finding: observation() },
  ]) {
    const [cancelled, other] = await readIndex([
      controlled('cancel', 'cancelled', progress),
      entry(daily),
    ]);
    expect(cancelled).toMatchObject({
      state: 'cancelled',
      revision: 1,
      progress: null,
    });
    expect(other.plan.spec).toEqual(daily);
  }
  const [cancelled] = await readIndex([
    controlled('cancel', 'cancelled', stopped),
  ]);
  expect(cancelled.progress?.status).toBe('cancelled');
  for (const [action, state] of [
    ['pause', 'paused'],
    ['lower_budget', 'active'],
  ]) {
    for (const p of [result, noScore]) {
      const [row] = await readIndex([controlled(action, state, p)]);
      expect(row.progress).toEqual({ ...p, revision: 1 });
    }
    for (const status of ['running', 'queued']) {
      const [row] = await readIndex([
        controlled(action, state, { ...stopped, status, reason: 'none' }),
      ]);
      expect(row.progress).toBeNull();
    }
  }
});
it.each([daily, spec])(
  'keeps a cancelled $schema plan read-only and never offers to copy it',
  async (s) => {
    const state = mount(route);
    state.items = [
      {
        ...entry(s),
        state: 'cancelled',
        revision: 1,
        actions: [
          { action: 'cancel', value: 0, created: 1704067200, revision: 1 },
        ],
      },
    ];
    const note = await screen.findByText(/此版本已取消/);
    expect(screen.queryByRole('button', { name: '恢复计划' })).toBeNull();
    expect(note).toHaveTextContent('原声明、控制历史和停止诊断');
    expect(note).not.toHaveTextContent('可复制');
    expect(screen.queryByText('以此版新建')).toBeNull();
    expect(screen.queryByLabelText('控制计划')).toBeNull();
  },
);

it.each([
  ['cancelled', 'cancelled', '取消已同步'],
  ['blocked', 'permission', '数据或报告许可不足'],
  ['review', 'conflict', '证据冲突'],
])(
  'retains only the %s diagnosis and control history for a stopped projection',
  async (status, reason, diagnosis) => {
    const state = mount(route);
    state.items = [
      {
        ...entry(spec, {
          ...complete,
          revision: 1,
          status,
          reason,
          accepted: [],
          pending: [],
          report: '',
          verdict: 'unknown',
          conflicts: reason === 'conflict' ? 1 : 0,
        }),
        state: 'cancelled',
        revision: 1,
        actions: [
          { action: 'cancel', value: 0, created: 1704067200, revision: 1 },
        ],
      },
    ];
    await screen.findByText(/此版本已取消/);
    expect(screen.getByText(new RegExp(diagnosis))).toBeVisible();
    expect(screen.queryByRole('progressbar')).toBeNull();
    expect(
      screen.queryByText(/个已验收|未列入本轮|累计尝试|匿名会话|输入覆盖/),
    ).toBeNull();
    expect(screen.getByText('版本证据与规范内容')).toBeVisible();
    expect(screen.getByText('控制历史 · 1')).toBeVisible();
    expect(screen.getByText('修订 1 · 取消')).toBeInTheDocument();
  },
);

async function refreshFactors() {
  await act(async () => {
    await client.invalidateQueries({
      queryKey: ['research', 'web', 'factors'],
    });
  });
}

it.each(['/factors', '/factors?view=screener'])(
  'requires explicit reselection if a chosen version disappears in %s',
  async (url) => {
    const state = mount(url);
    const factor = (version: string) => ({
      factor_id: 'synthetic-factor',
      version,
      state: 'research',
      tradable: false,
      selectable_for_backtest: false,
      access: {
        record_local: true,
        derive_non_display: true,
        redistribute: false,
        license: 'synthetic',
      },
      details: {
        kind: 'factor',
        history: [],
        data_version: 'dataset-' + version,
        definition: '定义-' + version,
        availability_rule: 'session_close',
        warmup_sessions: '1',
      },
    });
    state.factors = [factor('1'), factor('2')];
    await screen.findByLabelText('因子版本');
    change('因子版本', 'synthetic-factor@2');
    expect(screen.getByLabelText('因子版本')).toHaveValue('synthetic-factor@2');
    state.factors = [factor('1')];
    await refreshFactors();
    await waitFor(() =>
      expect(
        screen.queryByRole('option', { name: /synthetic-factor · 2/ }),
      ).toBeNull(),
    );
    expect(screen.getByRole('alert')).toHaveTextContent('所选因子版本已不可用');
    expect(screen.getByLabelText('因子版本')).toHaveValue('');
    expect(screen.getByLabelText('因子版本')).toHaveDisplayValue(
      '请选择可用版本',
    );
    expect(screen.getByLabelText('因子版本')).toBeEnabled();
    expect(screen.queryByText(/定义-[12]/)).toBeNull();
    change('因子版本', 'synthetic-factor@1');
    expect(screen.getByLabelText('因子版本')).toHaveValue('synthetic-factor@1');
    expect(screen.queryByText(/所选因子版本已不可用/)).toBeNull();
    state.factors = [];
    await refreshFactors();
    await waitFor(() =>
      expect(screen.getByLabelText('因子版本')).toBeDisabled(),
    );
    expect(screen.getByLabelText('因子版本')).toHaveDisplayValue(
      '暂无因子版本',
    );
  },
);

it('follows reviewed daily evidence by exact report digest and factor version in both directions', async () => {
  const state = mount(route);
  state.items = [
    entry(
      { ...daily, snapshot: '4'.repeat(64) },
      {
        ...complete,
        permission: 'report_approved',
        verdict: 'inconclusive',
        finding: {
          chosen_lag: 5,
          at_boundary: false,
          tied: 1,
          rank_ic: null,
          net_return: '0.04',
          benchmark: '0.02',
          drawdown: '-0.05',
          turnover: '0.1',
        },
      },
    ),
  ];
  const factor = {
    factor_id: 'synthetic-factor',
    version: '1',
    state: 'out_of_sample_validation',
    tradable: false,
    selectable_for_backtest: false,
    access: {
      license: 'synthetic',
      derive_non_display: true,
      record_local: true,
      redistribute: false,
    },
    details: {
      kind: 'factor',
      history: [
        {
          previous: 'research',
          current: 'out_of_sample_validation',
          reason: 'reviewed',
          evidence_ref: 'study:' + complete.report,
        },
      ],
      definition: '合成定义',
      availability_rule: 'session_close',
      warmup_sessions: '3',
      data_version: 'synthetic',
    },
  };
  state.factors = [
    {
      ...factor,
      version: '0',
      state: 'research',
      details: { ...factor.details, history: [] },
    },
    factor,
  ];
  await screen.findByText(/查看审核记录/);
  click(/查看审核记录/);
  await screen.findByText('study:' + complete.report);
  fireEvent.click(screen.getByRole('link', { name: '定义与评价' }));
  expect(await screen.findByLabelText('因子版本')).toHaveValue(
    'synthetic-factor@1',
  );
  await screen.findByText('该版本暂无评价报告。');
  click('核对日线报告');
  await screen.findByText('验收报告');
  expect(screen.getByText('5 日 · 已验收')).toBeVisible();
  expect(screen.getByText(complete.report)).toBeVisible();
  await screen.findByText(/查看审核记录/);
  click(/查看审核记录/);
  await screen.findByText('study:' + complete.report);
  state.factors = [state.factors[0]];
  await refreshFactors();
  await screen.findByText(/未找到同一因子版本与已批准报告/);
  expect(screen.getByLabelText('因子版本')).toHaveValue('');
  expect(screen.getByLabelText('因子版本')).toBeEnabled();
  expect(
    screen.queryByRole('option', { name: /synthetic-factor · 1/ }),
  ).toBeNull();
  state.factors.push({
    ...factor,
    state: 'research',
    details: { ...factor.details, history: [] },
  });
  await refreshFactors();
  await screen.findByRole('option', { name: /synthetic-factor · 1/ });
  expect(screen.getByLabelText('因子版本')).toHaveValue('');
  expect(screen.queryByText('核对日线报告')).toBeNull();
  fireEvent.click(screen.getByRole('link', { name: '定义与评价' }));
  expect(screen.getByLabelText('因子版本')).toHaveValue('');
  expect(screen.queryByText('合成定义')).toBeNull();
  change('因子版本', 'synthetic-factor@0');
  expect(screen.getByLabelText('因子版本')).toHaveValue('synthetic-factor@0');
  expect(screen.getByText('合成定义')).toBeVisible();
  state.factors = [
    { ...factor, version: '2', state: 'observe_only' },
    {
      ...factor,
      version: '3',
      access: { ...factor.access, record_local: false },
    },
    { ...factor, version: '4', selectable_for_backtest: true },
    {
      ...factor,
      version: '5',
      details: {
        ...factor.details,
        history: [{ ...factor.details.history[0], reason: '' }],
      },
    },
  ];
  for (const f of await webResearch.listFactors())
    expect(f.studyReports).toEqual([]);
});

it('rejects a different factor, version, dataset or evaluation on the detail read', async () => {
  const item = {
    factor_id: 'synthetic-factor',
    version: '1',
    data_version: 'synthetic',
    evaluation_id: 'example',
    access: {
      license: 'synthetic',
      derive_non_display: true,
      redistribute: false,
      record_local: true,
    },
    peer_factors: [],
    cost_bps: '0.0100',
    windows: [],
  };
  const selection = {
    id: item.factor_id,
    version: item.version,
    studyDataVersion: item.data_version,
  };
  let detail = item;
  vi.stubGlobal('fetch', async (request: Request) => {
    const url = new URL(request.url);
    expect(url.searchParams.get('version')).toBe(item.version);
    return Response.json(
      url.pathname.endsWith('/evaluations')
        ? { items: [item] }
        : { item: detail },
    );
  });
  expect((await webResearch.factorReport(selection))?.costBps).toBe('0.0100');
  await expect(
    webResearch.factorReport({ ...selection, studyDataVersion: 'different' }),
  ).rejects.toThrow();
  for (const change of [
    { factor_id: 'other' },
    { version: '2' },
    { data_version: 'updated' },
    { evaluation_id: 'other' },
    { access: { ...item.access, record_local: false } },
  ]) {
    detail = { ...item, ...change };
    await expect(webResearch.factorReport(selection)).rejects.toThrow();
  }
});

it('rejects repeated keys and rounded integers in v3 list entries even if their digests match', async () => {
  const source = entry();
  const valid = source.plan.canonical;
  expect((await readIndex([source]))[0].plan.canonical).toEqual(valid);
  for (const canonical of [
    valid.replace('{', '{"\\u0073eed":0,'),
    valid.replace('"seed":42', '"seed":42.0000000000000000001'),
    JSON.stringify(spec, null, 2),
  ]) {
    expect(canonical).not.toBe(valid);
    const digest = createHash('sha256').update(canonical).digest('hex');
    await expect(
      readIndex([{ ...source, plan: { ...source.plan, canonical, digest } }]),
    ).rejects.toThrow(InvalidStudyResponse);
  }
});

it.each([undefined, 1, 17, 4294967295])(
  'keeps embedded factor approval horizon %s independent of report horizons',
  async (horizon) => {
    const ref = {
      kind: 'factor_definition',
      id: 'synthetic-factor',
      version: '1',
      digest: 'sha256:' + '3'.repeat(64),
    };
    const state = mount(objectRefHref(ref));
    state.factors = [
      {
        factor_id: ref.id,
        version: ref.version,
        object_ref: ref,
        state: 'research',
        tradable: false,
        selectable_for_backtest: false,
        details: {
          kind: 'factor',
          history: [],
          data_version: 'synthetic',
          definition: '期限核验',
          availability_rule: 'session_close',
          warmup_sessions: '1',
          approval_horizon: horizon,
        },
      },
    ];
    expect(await screen.findByText('期限核验')).toBeVisible();
    expect(
      screen.getByText(
        horizon === undefined
          ? '1 个交易会话（旧版默认）'
          : horizon + ' 个交易会话',
      ),
    ).toBeVisible();
  },
);

it('rejects a mismatched embedded factor digest before choosing an evaluation', async () => {
  const ref = {
    kind: 'factor_definition',
    id: 'synthetic-factor',
    version: '1',
    digest: 'sha256:' + '3'.repeat(64),
  };
  const state = mount(objectRefHref(ref));
  state.factors = [
    {
      factor_id: ref.id,
      version: ref.version,
      object_ref: { ...ref, digest: 'sha256:' + '7'.repeat(64) },
      state: 'research',
      details: {
        kind: 'factor',
        history: [],
        data_version: 'synthetic',
        definition: '不应选中',
        availability_rule: 'session_close',
        warmup_sessions: '1',
      },
    },
  ];
  expect(await screen.findByText(/未找到链接中的因子版本/)).toBeVisible();
  expect(screen.queryByText('不应选中')).toBeNull();
});

it('reads the exact embedded evaluation without falling back to the latest report', async () => {
  const evaluation = {
    kind: 'study_run',
    id: 'synthetic-factor/example',
    version: '1',
    digest: 'sha256:' + '4'.repeat(64),
  };
  const item = {
    factor_id: 'synthetic-factor',
    version: '1',
    evaluation_id: 'example',
    data_version: 'synthetic',
    object_ref: evaluation,
    peer_factors: [],
    cost_bps: '0.0100',
    windows: [],
  };
  const selection = { id: item.factor_id, version: item.version, evaluation };
  const calls: string[] = [];
  vi.stubGlobal('fetch', async (request: Request) => {
    calls.push(new URL(request.url).pathname);
    return Response.json({ item });
  });
  expect((await webResearch.factorReport(selection))?.objectRef).toEqual(
    evaluation,
  );
  expect(calls).toEqual([
    '/api/v1/factors/synthetic-factor/evaluations/example',
  ]);
  await expect(
    webResearch.factorReport({
      ...selection,
      evaluation: { ...evaluation, digest: 'sha256:' + '9'.repeat(64) },
    }),
  ).rejects.toThrow();
});

it.each([null, 0, 1.5, 4294967296])(
  'rejects malformed embedded factor approval horizon %s',
  async (approval_horizon) => {
    vi.stubGlobal('fetch', async () =>
      Response.json({
        items: [
          {
            factor_id: 'synthetic-factor',
            version: '1',
            state: 'research',
            details: {
              kind: 'factor',
              history: [],
              data_version: 'example',
              definition: 'synthetic',
              availability_rule: 'session_close',
              approval_horizon,
            },
          },
        ],
      }),
    );
    await expect(webResearch.listFactors()).rejects.toThrow();
  },
);
