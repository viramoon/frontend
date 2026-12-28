import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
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
import {
  barWidths,
  parameterChanges,
  positiveScore,
  labHref,
  metricText,
  type LabCatalog,
  type LabConfig,
  type LabRun,
} from '../domain/research/strategyLab';

const root = '/api/v1/strategy-lab';
const config: LabConfig = {
  mode: 'linear',
  weights: ['0.4000000000000001'],
  threshold: '0',
  gates: ['0'],
  neural: {
    weights: [['1']],
    bias: ['0'],
    output: ['1'],
    output_bias: '0',
    activation: 'tanh',
  },
  sizing: 'fixed_percent',
  amount: '1000',
  percent: '0.1',
  stop_loss: '0.05',
  initial_cash: '100000',
  cost_bps: '5',
};
function catalog(): LabCatalog {
  return {
    schema: 'strategy-lab.v1',
    can_activate: true,
    dataset: {
      id: 'dev',
      version: '1',
      rows: 200,
      annual_periods: 252,
      start: '2022-01-01',
      end: '2022-12-31',
    },
    documents: [
      {
        id: 'report',
        version: '1',
        title: '波动观察',
        summary: '合成研究',
        body: '低波动组与高波动组',
        url: 'https://docs.google.com/document/d/demo',
      },
    ],
    factors: [
      {
        id: 'vol',
        version: '2',
        title: '波动幅度',
        summary: '波动度量',
        formula: 'vol(20)',
      },
    ],
    strategies: [
      {
        id: 'trend',
        version: '3',
        title: '波动突破',
        summary: '规则摘要',
        factor_ids: ['vol'],
        config,
        best: {
          run_id: 'a'.repeat(64),
          validation_sharpe: '0.25',
          config: { ...config, threshold: '0.3' },
        },
        active: null,
        ready: true,
      },
    ],
    links: [
      {
        from: 'document:report@1',
        to: 'factor:vol@2',
        relation: 'proposes',
        anchor: '第二段',
      },
      { from: 'strategy:trend@3', to: 'factor:vol@2', relation: 'uses' },
    ],
  };
}
const sample: LabRun = {
  strategy_id: 'trend',
  version: '3',
  run_id: 'b'.repeat(64),
  config,
  metrics: {
    sharpe: '1.31',
    annual_return: '0.1023',
    max_drawdown: '0.17',
    p95_drawdown: '0.045',
    total_return: '0.13',
    trades: 31,
  },
  factors: [
    {
      id: 'vol',
      p95_drawdown: '0.075',
      quintiles: ['-0.0012', null, '0', '0.001', '0.003'].map(
        (mean_return, i) => ({
          bucket: i + 1,
          count: mean_return === null ? 0 : 12,
          mean_return,
        }),
      ),
    },
  ],
  validation_sharpe: '0.8',
};
const queries: QueryClient[] = [];
function mount({
  data = catalog(),
  admin = true,
  path = '/strategies?library=lab',
  failure = 0,
  wrong = false,
  outcome = sample,
  execution = undefined as ((path: string) => Response) | undefined,
  catalogFailure = 0,
} = {}) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  queries.push(client);
  const requests: Request[] = [];
  const writes: { headers: Headers; path: string; body: unknown }[] = [];
  let token = 'synthetic';
  vi.stubGlobal('fetch', async (req: Request) => {
    const url = new URL(req.url);
    if (url.pathname === '/api/v1/me/capabilities')
      return Response.json(
        admin
          ? {
              subject: 'admin',
              products: ['strategy_research'],
              csrf_token: token,
            }
          : { subject: 'anonymous', products: [] },
      );
    if (!url.pathname.startsWith(root))
      return Response.json({}, { status: 404 });
    requests.push(req);
    if (req.method === 'GET') {
      if (url.pathname === root + '/execution' && execution)
        return execution(url.pathname);
      if (catalogFailure)
        return Response.json(
          { error: { code: 'unavailable', message: 'discard' } },
          { status: catalogFailure },
        );
      return Response.json(data);
    }
    const body = await req.clone().json();
    writes.push({ headers: req.headers, path: url.pathname, body });
    if (failure)
      return Response.json(
        { error: { code: 'error', message: 'never render server internals' } },
        { status: failure },
      );
    if (url.pathname.startsWith(root + '/execution/') && execution)
      return execution(url.pathname);
    if (url.pathname === root + '/backtest')
      return Response.json({
        ...outcome,
        config: body.config,
        version: wrong ? 'x' : '3',
      });
    if (url.pathname === root + '/deactivate') {
      data.strategies[0].active = null;
      return Response.json({
        strategy_id: 'trend',
        version: '3',
        run_id: body.run_id,
        status: 'inactive',
      });
    }
    if (url.pathname === root + '/activate') {
      data.strategies[0].active = { run_id: body.run_id, config };
      return Response.json({
        strategy_id: 'trend',
        version: '3',
        run_id: body.run_id,
        status: 'active',
      });
    }
    throw Error('Unexpected write');
  });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <AppRoutes />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return {
    requests,
    writes,
    client,
    replace: () => {
      token = 'rotated';
    },
  };
}
beforeAll(async () => {
  await import('../features/research/StrategyLab');
});
afterEach(() => {
  cleanup();
  queries.splice(0).forEach((c) => c.clear());
  vi.unstubAllGlobals();
});
it('does not request the private graph for guests', async () => {
  const { requests } = mount({ admin: false });
  expect(await screen.findByText('此页面需要 web 管理员会话。')).toBeVisible();
  expect(screen.queryByText('波动突破')).toBeNull();
  expect(requests).toHaveLength(0);
});
it('opens the exact version in either direction and keeps document text private', async () => {
  const { requests, writes } = mount({ path: labHref('document:report@1') });
  expect(await screen.findByText('低波动组与高波动组')).toBeVisible();
  const connections = () =>
    within(screen.getByRole('navigation', { name: '关联版本' }));
  fireEvent.click(connections().getByRole('link', { name: /波动幅度/ }));
  expect(await screen.findByText('vol(20)')).toBeVisible();
  expect(connections().getByText('第二段')).toBeVisible();
  fireEvent.click(connections().getByRole('link', { name: /波动突破/ }));
  expect(await screen.findByLabelText('入场阈值')).toHaveValue('0.3');
  expect(writes).toHaveLength(0);
  expect(
    requests.every(
      (r) =>
        r.cache === 'no-store' &&
        r.credentials === 'same-origin' &&
        new URL(r.url).search === '',
    ),
  ).toBe(true);
});
it('refuses stale deep links without selecting another version', async () => {
  mount({ path: labHref('strategy:trend@1') });
  expect(await screen.findByText(/未找到链接中的精确版本/)).toBeVisible();
  expect(screen.queryByText('运行回测')).toBeNull();
});
it('sends exact decimal strings, validates and displays five groups, separately confirms a specific run', async () => {
  const { writes } = mount();
  const threshold = await screen.findByLabelText('入场阈值');
  const test = screen.getByRole('button', { name: '运行回测' });
  expect(threshold).toHaveValue('0.3');
  fireEvent.click(screen.getByText('原始参数'));
  expect(threshold).toHaveValue('0');
  fireEvent.click(screen.getByText('顺序筛选'));
  fireEvent.change(screen.getByLabelText('波动幅度 门槛 ≥'), {
    target: { value: '1e10' },
  });
  expect(test).toBeDisabled();
  fireEvent.change(screen.getByLabelText('波动幅度 门槛 ≥'), {
    target: { value: '-0.0000000000000001' },
  });
  fireEvent.change(screen.getByLabelText('仓位方式'), {
    target: { value: 'half_kelly' },
  });
  fireEvent.click(test);
  expect(await screen.findByText('10.23%')).toBeVisible();
  for (const text of [
    '1.31',
    '17.00%',
    '4.50%',
    '7.50%',
    '−0.12%',
    '0.30%',
    '—',
  ])
    expect(screen.getByText(text)).toBeVisible();
  expect(screen.getAllByRole('rowheader')).toHaveLength(5);
  expect(writes[0].body).toEqual({
    strategy_id: 'trend',
    version: '3',
    config: {
      ...config,
      mode: 'sequential',
      sizing: 'half_kelly',
      gates: ['-0.0000000000000001'],
    },
  });
  const enable = await screen.findByText('启用本地信号');
  await waitFor(() => expect(enable).toBeEnabled());
  fireEvent.click(enable);
  fireEvent.click(screen.getByText('取消'));
  expect(writes).toHaveLength(1);
  fireEvent.click(screen.getByText('启用本地信号'));
  fireEvent.click(screen.getByText('确认启用本地信号'));
  expect(await screen.findByText('本地信号已启用当前回测版本')).toBeVisible();
  expect(writes.map((r) => r.path)).toEqual([
    root + '/backtest',
    root + '/activate',
  ]);
  expect(writes[1].body).toEqual({
    strategy_id: 'trend',
    version: '3',
    run_id: sample.run_id,
    confirm: true,
  });
  for (const { headers } of writes) {
    expect(headers.get('Origin')).toBe(location.origin);
    expect(headers.get('X-CSRF-Token')).toBe('synthetic');
    expect(headers.get('Idempotency-Key')).toMatch(/^[0-9a-f-]{36}$/);
  }
  expect(writes[0].headers.get('Idempotency-Key')).not.toBe(
    writes[1].headers.get('Idempotency-Key'),
  );
});
it('edits hidden units and clears old results after edits without activation permission', async () => {
  const data = catalog();
  data.can_activate = false;
  const { writes } = mount({ data });
  fireEvent.click(await screen.findByText('神经网络'));
  fireEvent.click(screen.getByText('新增'));
  fireEvent.change(screen.getByLabelText('节点偏置'), {
    target: { value: '0.018' },
  });
  fireEvent.click(screen.getByText('运行回测'));
  expect(await screen.findByText(/当前服务未授权/)).toBeVisible();
  expect(screen.queryByText('启用本地信号')).toBeNull();
  expect(writes[0].body).toMatchObject({
    config: { mode: 'neural', neural: { bias: ['0', '0.018'] } },
  });
  await waitFor(() => expect(screen.getByLabelText('节点偏置')).toBeEnabled());
  fireEvent.change(screen.getByLabelText('节点偏置'), {
    target: { value: '-0.45' },
  });
  expect(screen.queryByText('10.23%')).toBeNull();
});
it('shows missing data without making a backtest request', async () => {
  const data = catalog();
  data.dataset = null;
  data.strategies[0].ready = false;
  const { writes } = mount({ data });
  expect(await screen.findByText(/尚未配置研究数据集/)).toBeVisible();
  expect(screen.getByText('运行回测')).toBeDisabled();
  expect(writes).toHaveLength(0);
});
it('rejects a mismatched run and never offers activation', async () => {
  mount({ wrong: true });
  fireEvent.click(await screen.findByText('运行回测'));
  expect(await screen.findByText(/未能核实服务/)).toBeVisible();
  expect(screen.queryByText('启用本地信号')).toBeNull();
});
it('protects a write from a changed session during the preflight check', async () => {
  const { replace, writes } = mount();
  const go = await screen.findByText('运行回测');
  replace();
  fireEvent.click(go);
  await waitFor(() => expect(screen.getByText('运行回测')).toBeEnabled());
  expect(writes).toHaveLength(0);
});
it('clears the private view and cache on a rejected write', async () => {
  const { client } = mount({ failure: 403 });
  fireEvent.click(await screen.findByText('运行回测'));
  expect(await screen.findByText(/会话已失效/)).toBeVisible();
  expect(screen.queryByText('波动突破')).toBeNull();
  expect(
    client.getQueryData(['research', 'web', 'strategy-lab']),
  ).toBeUndefined();
  expect(screen.queryByText('never render server internals')).toBeNull();
});
it('rounds only the presentation and keeps negative bars proportional', () => {
  expect(metricText('0.01235')).toBe('1.24%');
  expect(metricText('123456789012345.6789')).toBe('12345678901234567.89%');
  expect(barWidths(['-0.1', '0.20', null])).toEqual(['50%', '100%', '0%']);
});

it('confirms the exact active run before stopping local signals without new data', async () => {
  const data = catalog();
  data.dataset = null;
  data.strategies[0].ready = false;
  data.strategies[0].active = { config, run_id: sample.run_id };
  const { writes } = mount({ data });
  fireEvent.click(await screen.findByText('停用本地信号'));
  expect(writes).toHaveLength(0);
  fireEvent.click(screen.getByText('确认停用本地信号'));
  expect(await screen.findByText('已停用该版本的本地信号。')).toBeVisible();
  expect(writes[0].path).toBe(root + '/deactivate');
  expect(writes[0].body).toEqual({
    strategy_id: 'trend',
    version: '3',
    run_id: sample.run_id,
    confirm: true,
  });
});
it('permits a gate-only factor only as a zero-weight prerequisite', async () => {
  const data = catalog();
  data.factors[0].id = 'example-gate';
  data.factors[0].gate_only = true;
  data.factors[0].title = '模拟前提条件';
  data.strategies[0].factor_ids = [data.factors[0].id];
  data.strategies[0].best = null;
  data.strategies[0].config = { ...config, mode: 'sequential', weights: ['0'] };
  data.links = [];
  mount({ data });
  expect(await screen.findByText('线性加权')).toBeDisabled();
  expect(screen.getByText('神经网络')).toBeDisabled();
  expect(screen.getByLabelText('模拟前提条件 权重')).toHaveAttribute(
    'readonly',
  );
  expect(screen.getByLabelText('模拟前提条件 门槛 ≥')).toBeEnabled();
});

it('keeps the latest evaluation for the exact factor version in this workspace', async () => {
  const data = catalog();
  data.factors.push({ ...data.factors[0], version: '3', formula: 'vol(40)' });
  const { writes } = mount({ data });
  fireEvent.change(await screen.findByLabelText('入场阈值'), {
    target: { value: '-0.5' },
  });
  fireEvent.click(screen.getByText('运行回测'));
  const factor = await screen.findByRole('link', { name: '波动幅度 ↗' });
  await waitFor(() => expect(screen.getByText('运行回测')).toBeEnabled());
  fireEvent.click(factor);
  expect(await screen.findByText('vol(20)')).toBeVisible();
  expect(screen.getAllByRole('rowheader')).toHaveLength(5);
  expect(screen.getByText('7.50%')).toBeVisible();
  const directory = within(
    screen.getByRole('navigation', { name: '版本目录' }),
  );
  fireEvent.click(directory.getByRole('link', { name: /v3/ }));
  expect(await screen.findByText('vol(40)')).toBeVisible();
  expect(screen.queryByText('7.50%')).toBeNull();
  fireEvent.click(directory.getByRole('link', { name: /v2/ }));
  fireEvent.click(await screen.findByRole('link', { name: '波动突破 v3' }));
  expect(await screen.findByLabelText('入场阈值')).toHaveValue('-0.5');
  expect(screen.getByText('10.23%')).toBeVisible();
  expect(writes).toHaveLength(1);
});
it('blocks activation without a usable validation Sharpe', async () => {
  const { writes } = mount({ outcome: { ...sample, validation_sharpe: null } });
  fireEvent.click(await screen.findByText('运行回测'));
  expect(await screen.findByText(/验证段缺少有效/)).toBeVisible();
  expect(screen.queryByText('启用本地信号')).toBeNull();
  expect(writes).toHaveLength(1);
});
it('explains why an unbound strategy cannot use an existing dataset', async () => {
  const data = catalog();
  data.strategies[0].ready = false;
  data.strategies[0].best = null;
  const { writes } = mount({ data });
  expect(await screen.findByText(/此版本尚未获准/)).toBeVisible();
  expect(screen.getByText('运行回测')).toBeDisabled();
  expect(writes).toHaveLength(0);
});

it('renders right-closed intervals with ties in the lower bucket and explicit empty groups', async () => {
  const outcome = structuredClone(sample);
  outcome.factors[0].cutpoints = [
    '-0.0000000000000001',
    '-0.0000000000000001',
    '0',
    '1240.41',
  ];
  mount({ outcome });
  fireEvent.click(await screen.findByText('运行回测'));
  await screen.findByText(/按 P20/);
  expect(screen.getByText('(−∞, -0.0000000000000001]')).toBeVisible();
  expect(
    screen.getByText('(-0.0000000000000001, -0.0000000000000001]'),
  ).toBeVisible();
  expect(screen.getByText('(-0.0000000000000001, 0]')).toBeVisible();
  expect(screen.getByText('(0, 1240.41]')).toBeVisible();
  expect(screen.getByText('(1240.41, +∞)')).toBeVisible();
  expect(screen.getByText('空档')).toBeVisible();
  fireEvent.click(screen.getByRole('link', { name: '波动幅度 ↗' }));
  expect(await screen.findByText('(0, 1240.41]')).toBeVisible();
});
it.each([
  { cuts: ['1', '2', '3'] },
  { cuts: ['1', '2', '3', 'nan'] },
  { cuts: ['0', '1.0000000000000002', '1.0000000000000001', '3'] },
])('rejects malformed percentile cutpoints $cuts', async ({ cuts }) => {
  const outcome = structuredClone(sample);
  outcome.factors[0].cutpoints = cuts;
  mount({ outcome });
  fireEvent.click(await screen.findByText('运行回测'));
  expect(await screen.findByText(/未能核实服务/)).toBeVisible();
  expect(screen.queryByText('启用本地信号')).toBeNull();
});

// Hand-authored test records. No external service, account or trading data is used.
const executionPath = '/strategies?library=lab&view=execution';
const binding = {
  channel: 'simulate',
  strategy_id: 'trend',
  version: '3',
  run_id: sample.run_id,
  binding_revision: 'c'.repeat(64),
};
const off = {
  ...binding,
  status: 'inactive',
  ready: true,
  enabled: false,
  last_receipt: null,
};
const armed = {
  ...off,
  enabled: true,
  status: 'armed',
  binding_revision: 'd'.repeat(64),
};
const syntheticReceipt = {
  date: '2000-01-01',
  phase: 'entry',
  status: 'simulated',
  at_ns: '946684800123456789',
};
function executionMock() {
  let record: object = off;
  return (path: string) => {
    if (path.endsWith('/start')) record = armed;
    if (path.endsWith('/stop'))
      record = { ...off, status: 'stopped', binding_revision: 'e'.repeat(64) };
    return Response.json(record);
  };
}
it('does not request catalog or execution state on a guest execution deep link', async () => {
  const { requests } = mount({ admin: false, path: executionPath });
  expect(await screen.findByText('此页面需要 web 管理员会话。')).toBeVisible();
  expect(requests).toHaveLength(0);
});
it('reads an unbound host without suggesting the signal has traded', async () => {
  const data = catalog();
  data.strategies[0].active = { config, run_id: sample.run_id };
  const { writes } = mount({
    data,
    path: executionPath,
    execution: () =>
      Response.json({
        ready: false,
        enabled: false,
        status: 'unbound',
        channel: null,
        run_id: null,
        binding_revision: null,
        strategy_id: null,
        version: null,
        last_receipt: null,
      }),
  });
  expect(await screen.findByText('尚未绑定')).toBeVisible();
  expect(screen.getByText(/尚无执行回执/)).toBeVisible();
  expect(screen.queryByText('启动策略执行')).toBeNull();
  expect(writes).toHaveLength(0);
});
it('explicitly starts and stops only the observed binding, checking the rotated revision after each action', async () => {
  const { writes, requests } = mount({ execution: executionMock() });
  fireEvent.click(await screen.findByRole('link', { name: /执行设置与回执/ }));
  fireEvent.click(await screen.findByText('启动策略执行'));
  expect(writes).toHaveLength(0);
  fireEvent.click(screen.getByText('取消'));
  expect(writes).toHaveLength(0);
  fireEvent.click(screen.getByText('启动策略执行'));
  fireEvent.click(screen.getByText('确认启动执行'));
  expect(await screen.findByText(/启动已确认/)).toBeVisible();
  expect(screen.getByText(/尚无执行回执/)).toBeVisible();
  expect(screen.getByText('已启动，等待调度')).toBeVisible();
  expect(writes[0].body).toEqual({ ...binding, confirm: true });
  fireEvent.click(screen.getByText('停止策略执行'));
  expect(writes).toHaveLength(1);
  fireEvent.click(screen.getByText('确认停止执行'));
  expect(await screen.findByText(/已确认停止/)).toBeVisible();
  expect(writes[1].body).toEqual({
    ...binding,
    binding_revision: armed.binding_revision,
    confirm: true,
  });
  expect(writes.map((w) => w.path)).toEqual([
    root + '/execution/start',
    root + '/execution/stop',
  ]);
  for (const { headers } of writes) {
    expect(headers.get('Origin')).toBe(location.origin);
    expect(headers.get('X-CSRF-Token')).toBe('synthetic');
    expect(headers.get('Idempotency-Key')).toMatch(/^[0-9a-f-]{36}$/);
  }
  expect(writes[0].headers.get('Idempotency-Key')).not.toBe(
    writes[1].headers.get('Idempotency-Key'),
  );
  expect(
    requests.every(
      (req) => req.cache === 'no-store' && req.credentials === 'same-origin',
    ),
  ).toBe(true);
});
it('refuses an outdated revision or a changed host channel on the second confirmation', async () => {
  let changed = false;
  const { writes } = mount({
    path: executionPath,
    execution: () =>
      Response.json(
        changed
          ? { ...off, channel: 'paper', binding_revision: 'a'.repeat(64) }
          : off,
      ),
  });
  fireEvent.click(await screen.findByText('启动策略执行'));
  changed = true;
  fireEvent.click(screen.getByText('确认启动执行'));
  expect(await screen.findByText(/本次未提交/)).toBeVisible();
  expect(await screen.findByText('模拟账户')).toBeVisible();
  expect(writes).toHaveLength(0);
});
it('does not change the separately bound job from a different backtest', async () => {
  const { writes } = mount({
    execution: () => Response.json({ ...off, run_id: 'a'.repeat(64) }),
  });
  fireEvent.click(await screen.findByText('运行回测'));
  fireEvent.click(
    await screen.findByRole('link', { name: /核对策略执行与回执/ }),
  );
  expect(await screen.findByText(/主机绑定不一致/)).toBeVisible();
  expect(screen.queryByText('启动策略执行')).toBeNull();
  fireEvent.click(screen.getByRole('link', { name: /返回研究目录/ }));
  expect(await screen.findByText('10.23%')).toBeVisible();
  expect(writes.map((w) => w.path)).toEqual([root + '/backtest']);
});
it('keeps stop available for a bound job with missing catalog and revoked readiness', async () => {
  const { writes } = mount({
    path: executionPath,
    catalogFailure: 503,
    execution: () =>
      Response.json({ ...armed, ready: false, channel: 'paper' }),
  });
  expect(await screen.findByText('模拟账户')).toBeVisible();
  expect(screen.getByText('停止策略执行')).toBeEnabled();
  expect(writes).toHaveLength(0);
});
it('renders a simulated result independently of the enabled switch, down to the original timestamp', async () => {
  const { writes } = mount({
    path: executionPath,
    execution: () =>
      Response.json({
        ...off,
        ready: false,
        status: 'executed',
        last_receipt: syntheticReceipt,
      }),
  });
  expect(await screen.findByText('已模拟')).toBeVisible();
  expect(screen.getByText('2000-01-01 00:00:00.123')).toHaveAttribute(
    'title',
    syntheticReceipt.at_ns,
  );
  expect(screen.getByText('入场')).toBeVisible();
  expect(screen.getByText('执行开关已关')).toBeVisible();
  expect(screen.queryByText('启动策略执行')).toBeNull();
  expect(writes).toHaveLength(0);
});
it('requires manual reconciliation if stopping with exposure and never issues a liquidation request', async () => {
  let stopped = false;
  const { writes } = mount({
    path: executionPath,
    execution: (path) => {
      if (path.endsWith('/stop')) stopped = true;
      const last_receipt = { ...syntheticReceipt, status: 'filled' };
      return Response.json({
        ...off,
        channel: 'paper',
        last_receipt,
        enabled: !stopped,
        ready: !stopped,
        status: stopped ? 'reconcile_required' : 'executed',
        binding_revision: stopped ? 'f'.repeat(64) : armed.binding_revision,
      });
    },
  });
  fireEvent.click(await screen.findByText('停止策略执行'));
  fireEvent.click(screen.getByText('确认停止执行'));
  expect(await screen.findByText('需要人工对账')).toBeVisible();
  expect(screen.queryByText('启动策略执行')).toBeNull();
  expect(writes.map((w) => w.path)).toEqual([root + '/execution/stop']);
});
it.each([
  { channel: 'live' },
  { binding_revision: 'not-a-digest' },
  { status: 'armed', enabled: false },
  { status: 'executed', last_receipt: null },
  { last_receipt: { ...syntheticReceipt, status: 'filled' } },
  { last_receipt: { ...syntheticReceipt, date: '2000-02-31' } },
])('rejects invalid or unsupported execution data %o', async (bad) => {
  const { writes } = mount({
    path: executionPath,
    execution: () => Response.json({ ...off, ...bad }),
  });
  expect(await screen.findByText(/未能核实执行状态/)).toBeVisible();
  expect(screen.queryByText('启动策略执行')).toBeNull();
  expect(writes).toHaveLength(0);
});
it('never automatically retries a rejected start operation', async () => {
  const { writes } = mount({
    path: executionPath,
    execution: executionMock(),
    failure: 409,
  });
  fireEvent.click(await screen.findByText('启动策略执行'));
  fireEvent.click(screen.getByText('确认启动执行'));
  expect(await screen.findByText(/执行窗口已变化/)).toBeVisible();
  expect(screen.queryByText('never render server internals')).toBeNull();
  expect(writes).toHaveLength(1);
});
it('refuses to report success if the start response has a different run', async () => {
  const { writes } = mount({
    path: executionPath,
    execution: (path) =>
      Response.json(
        path.endsWith('/start') ? { ...armed, run_id: 'f'.repeat(64) } : off,
      ),
  });
  fireEvent.click(await screen.findByText('启动策略执行'));
  fireEvent.click(screen.getByText('确认启动执行'));
  expect(await screen.findByText(/未能核实执行状态/)).toBeVisible();
  expect(screen.queryByText(/启动已确认/)).toBeNull();
  expect(writes).toHaveLength(1);
});
function splitRun(): LabRun {
  const r = structuredClone(sample);
  r.training_periods = 139;
  r.validation_periods = 60;
  r.validation_metrics = {
    ...sample.metrics,
    sharpe: '0.8',
    annual_return: '-0.0441',
    trades: 6,
  };
  r.factors[0].quintiles.forEach((q) => {
    if (q.count) q.count = 15;
  });
  return r;
}
it('shows full history and validation separately and counts empty groups without inventing returns', async () => {
  const r = splitRun();
  r.factors[0].quintiles[0].count = 1;
  r.factors[0].quintiles[4].count = 29;
  mount({ outcome: r });
  fireEvent.click(await screen.findByText('运行回测'));
  expect(await screen.findByText('训练 139 期 · 验证 60 期')).toBeVisible();
  const table = within(screen.getByText('验证段').closest('table')!);
  expect(table.getByText('10.23%')).toBeVisible();
  expect(table.getByText('−4.41%')).toBeVisible();
  expect(table.getByText('31')).toBeVisible();
  expect(table.getByText('6')).toBeVisible();
  expect(screen.getByText('单样本')).toBeVisible();
  expect(screen.getByText('空档')).toBeVisible();
  expect(screen.getByText(/样本不足以判断/)).toBeVisible();
});
it('warns when there are training trades but no validation trades', async () => {
  const r = splitRun();
  r.validation_sharpe = null;
  r.validation_metrics = {
    sharpe: null,
    annual_return: '0',
    max_drawdown: '0',
    p95_drawdown: '0',
    total_return: '0',
    trades: 0,
  };
  mount({ outcome: r });
  fireEvent.click(await screen.findByText('运行回测'));
  expect(await screen.findByText(/验证段没有交易/)).toBeVisible();
  expect(screen.queryByText('启用本地信号')).toBeNull();
});
it('rejects inconsistent validation sample and trade counts', async () => {
  const r = splitRun();
  r.validation_metrics!.trades = 61;
  mount({ outcome: r });
  fireEvent.click(await screen.findByText('运行回测'));
  expect(await screen.findByText(/未能核实服务/)).toBeVisible();
  expect(screen.queryByText('启用本地信号')).toBeNull();
});
it.each(['0', '-0.0000000000000001', '-1.45'])(
  'keeps the original values when the highest available score is %s',
  async (score) => {
    const data = catalog();
    data.strategies[0].best!.validation_sharpe = score;
    mount({ data });
    expect(await screen.findByLabelText('入场阈值')).toHaveValue('0');
    expect(screen.getByText(/验证段最高 Sharpe 未超过零/)).toBeVisible();
    fireEvent.click(screen.getByText('查看最高分参数'));
    expect(screen.getByLabelText('入场阈值')).toHaveValue('0.3');
  },
);
it('compares decimal text without losing sub-ULP parameter differences, including network nodes', () => {
  expect(positiveScore('0.00000000000000000000001')).toBe(true);
  const a = { ...config, initial_cash: '9007199254740993' };
  const b = {
    ...a,
    initial_cash: '9007199254740992',
    threshold: '-0.0000',
    weights: ['0.4'],
    neural: { ...config.neural, bias: ['0.0000000000000001'] },
  };
  expect(parameterChanges(a, b, ['测试'])).toEqual([
    { name: '初始资金', before: a.initial_cash, after: b.initial_cash },
    { name: '测试 权重', before: config.weights[0], after: '0.4' },
    { name: '节点 1 · 偏置', before: '0', after: b.neural.bias[0] },
  ]);
});
it('compares two successful runs, including changed settings and the comparison cost rule', async () => {
  const outcome = splitRun();
  const { writes } = mount({ outcome });
  fireEvent.click(await screen.findByText('运行回测'));
  await screen.findByText('10.23%');
  await waitFor(() => expect(screen.getByText('运行回测')).toBeEnabled());
  fireEvent.change(screen.getByLabelText('单边成本（bp）'), {
    target: { value: '5.0000000000000001' },
  });
  expect(screen.getByText(/本次回测不参与默认参数排名/)).toBeVisible();
  fireEvent.click(screen.getByText(/参数差异 ·/));
  fireEvent.change(screen.getByLabelText('对照配置'), {
    target: { value: '上次回测' },
  });
  expect(screen.getByText('5.0000000000000001')).toBeVisible();
  outcome.run_id = 'e'.repeat(64);
  outcome.metrics.annual_return = '0.001';
  fireEvent.click(screen.getByText('运行回测'));
  expect(await screen.findByText('与上次回测对照')).toBeVisible();
  const comparison = within(
    screen.getByText('与上次回测对照').closest('details')!,
  );
  expect(comparison.getByText('10.23%')).toBeVisible();
  expect(comparison.getByText('0.10%')).toBeVisible();
  expect(writes.map((w) => w.path)).toEqual([
    root + '/backtest',
    root + '/backtest',
  ]);
});
it('explains repeated cutpoints and an empty upper bucket for a gate-only factor', async () => {
  const r = splitRun();
  const data = catalog();
  data.strategies[0].best = null;
  data.strategies[0].config = { ...config, mode: 'sequential', weights: ['0'] };
  data.factors[0].gate_only = true;
  r.factors[0].cutpoints = ['-1', '-1', '1', '1'];
  r.factors[0].p95_drawdown = null;
  r.factors[0].quintiles = [30, 0, 30, 0, 0].map((count, k) => ({
    bucket: k + 1,
    count,
    mean_return: count ? '0.03' : null,
  }));
  mount({ outcome: r, data });
  fireEvent.click(await screen.findByText('运行回测'));
  expect(await screen.findByText(/Q5 没有样本/)).toBeVisible();
  expect(screen.getByText(/计分权重为零/)).toBeVisible();
  expect(screen.getByText(/存在重合边界/)).toBeVisible();
  expect(screen.getAllByText('空档')).toHaveLength(3);
});
it('follows both directions of each strategy, document and factor link without a write', async () => {
  const data = catalog();
  data.links.push({
    from: 'document:report@1',
    to: 'strategy:trend@3',
    relation: 'explains',
  });
  const { writes } = mount({ data });
  await screen.findByText('运行回测');
  const go = async (name: RegExp, title: string) => {
    const links = within(screen.getByRole('navigation', { name: '关联版本' }));
    fireEvent.click(links.getByRole('link', { name }));
    expect(await screen.findByRole('heading', { name: title })).toBeVisible();
  };
  await go(/波动观察/, '波动观察');
  await go(/波动幅度/, '波动幅度');
  await go(/波动突破/, '波动突破');
  await go(/波动幅度/, '波动幅度');
  await go(/波动观察/, '波动观察');
  await go(/波动突破/, '波动突破');
  expect(writes).toHaveLength(0);
});
it.each([true, false])(
  'clears old runs after an explicit reload and keeps matching user edits, same dataset = %s',
  async (same) => {
    const data = catalog();
    const { writes } = mount({ data });
    fireEvent.change(await screen.findByLabelText('入场阈值'), {
      target: { value: '-0.375' },
    });
    fireEvent.click(screen.getByText('运行回测'));
    await screen.findByText('10.23%');
    await waitFor(() => expect(screen.getByText('刷新目录')).toBeEnabled());
    fireEvent.click(screen.getByText('启用本地信号'));
    expect(screen.getByText('确认启用本地信号')).toBeVisible();
    if (!same) data.dataset!.version = '2';
    fireEvent.click(screen.getByText('刷新目录'));
    await screen.findByText(/已刷新目录并清除/);
    expect(screen.getByLabelText('入场阈值')).toHaveValue('-0.375');
    expect(screen.queryByText('10.23%')).toBeNull();
    expect(screen.queryByText('确认启用本地信号')).toBeNull();
    expect(screen.queryByText('上次回测')).toBeNull();
    fireEvent.change(screen.getByLabelText('入场阈值'), {
      target: { value: '-0.55' },
    });
    fireEvent.click(screen.getByText('刷新目录'));
    await waitFor(() => expect(screen.getByText('刷新目录')).toBeEnabled());
    expect(screen.getByLabelText('入场阈值')).toHaveValue('-0.55');
    expect(writes).toHaveLength(1);
  },
);
