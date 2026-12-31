import '@testing-library/jest-dom/vitest';
import { createHash, webcrypto } from 'node:crypto';
import { canonicalJson } from '../domain/research/studies';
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
import { MemoryRouter, useLocation } from 'react-router-dom';
import { afterEach, beforeAll, expect, it, vi } from 'vitest';
import { AppRoutes } from '../app/routes/AppRoutes';
import type { AccountStrategy } from '../domain/accountStrategies';
import {
  syntheticSubaccountDetails,
  syntheticSubaccountOverview,
} from '../features/portfolio/subaccountSyntheticData';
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
function LocationProbe() {
  const { pathname, search, state } = useLocation();
  return (
    <output aria-label="当前地址与历史状态">
      {JSON.stringify({ pathname, search, state })}
    </output>
  );
}
function mount({
  data = catalog(),
  admin = true,
  path = '/strategies?library=lab',
  failure = 0,
  wrong = false,
  remainingSignal = null as LabCatalog['strategies'][number]['active'],
  outcome = sample,
  execution = undefined as ((path: string) => Response) | undefined,
  catalogFailure = 0,
  feedback = undefined as ((url: URL) => Response) | undefined,
  studies = undefined as
    | ((url: URL) => Response | Promise<Response>)
    | undefined,
  approvals = undefined as ((writes: number) => AccountStrategy[]) | undefined,
  backtest = undefined as
    | ((draft: {
        strategy_id: string;
        config: LabConfig;
      }) => Response | Promise<Response>)
    | undefined,
  curve = undefined as ((url: URL) => Response) | undefined,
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
              products: approvals
                ? ['strategy_research', 'portfolio']
                : ['strategy_research'],
              csrf_token: token,
            }
          : { subject: 'anonymous', products: [] },
      );
    if (approvals && url.pathname.startsWith('/api/v1/accounts/')) {
      requests.push(req);
      if (req.method !== 'GET') throw Error('Unexpected account write');
      if (url.pathname === '/api/v1/accounts/subaccounts')
        return Response.json(syntheticSubaccountOverview);
      const detail = syntheticSubaccountDetails[url.pathname.split('/')[5]];
      return detail
        ? Response.json(detail)
        : Response.json({}, { status: 404 });
    }
    if (!url.pathname.startsWith(root))
      return Response.json({}, { status: 404 });
    requests.push(req);
    if (req.method === 'GET') {
      if (url.pathname === root + '/account-strategies' && approvals)
        return Response.json({
          schema: 'account-strategies.v1',
          strategies: approvals(writes.length),
          receipts: [],
        });
      if (url.pathname === root + '/feedback' && feedback) return feedback(url);
      if (url.pathname === root + '/studies' && studies) return studies(url);
      if (url.pathname === root + '/study-curve' && curve) return curve(url);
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
      return backtest
        ? backtest(body)
        : Response.json({
            ...outcome,
            config: body.config,
            version: wrong ? 'x' : '3',
          });
    if (url.pathname === root + '/deactivate') {
      data.strategies[0].active = remainingSignal;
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
        {approvals && <LocationProbe />}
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

function standalonePath() {
  const data = catalog();
  const equity_curve = Array.from({ length: 1500 }, (_, i) => ({
    date: new Date(Date.UTC(2019, 0, i + 1)).toISOString().slice(0, 10),
    total_return: i === 1499 ? '0.13' : '0',
    drawdown: '0',
    benchmark_return: i === 0 ? '0' : '0.12345678901234567890123456789012',
  }));
  data.dataset = {
    ...data.dataset!,
    rows: equity_curve.length,
    start: equity_curve[0].date,
    end: equity_curve[1499].date,
  };
  const metrics = { ...sample.metrics, max_drawdown: '0', p95_drawdown: '0' };
  return {
    data,
    outcome: {
      ...sample,
      metrics,
      training_periods: 1451,
      validation_periods: 48,
      validation_metrics: {
        ...metrics,
        sharpe: sample.validation_sharpe,
        trades: 1,
      },
      validation_start: equity_curve[1452].date,
      equity_curve,
    },
  };
}

it('keeps a standalone backtest tied to its result and exact full path until the draft changes', async () => {
  const scenario = standalonePath();
  const { writes } = mount(scenario);
  fireEvent.click(await screen.findByText('运行回测'));
  const path = await screen.findByRole('region', { name: '全期收益与回撤' });
  expect(path).toHaveAttribute('data-point-count', '1500');
  expect(path).toHaveAttribute(
    'data-validation-start',
    scenario.outcome.validation_start,
  );
  expect(path).toHaveAttribute('data-series-count', '3');
  fireEvent.click(within(path).getByRole('button', { name: '末页' }));
  const end = scenario.outcome.equity_curve[1499];
  const row = within(path).getByRole('row', { name: new RegExp(end.date) });
  expect(within(row).getByText('验证')).toBeVisible();
  expect(within(row).getByText(end.total_return)).toBeVisible();
  expect(within(row).getByText(end.benchmark_return)).toBeVisible();
  expect(writes.map((w) => w.path)).toEqual([root + '/backtest']);
  await waitFor(() => expect(screen.getByLabelText('入场阈值')).toBeEnabled());
  fireEvent.change(screen.getByLabelText('入场阈值'), {
    target: { value: '0.9' },
  });
  expect(screen.queryByRole('region', { name: '全期收益与回撤' })).toBeNull();
  expect(screen.queryByText('启用本地信号')).toBeNull();
  expect(writes).toHaveLength(1);
});

it('rejects a standalone path whose terminal return is for a different result', async () => {
  const scenario = standalonePath();
  scenario.outcome.equity_curve[1499].total_return =
    '0.13000000000000000000000000000001';
  const { writes } = mount(scenario);
  fireEvent.click(await screen.findByText('运行回测'));
  expect(await screen.findByText(/未能核实服务/)).toBeVisible();
  expect(screen.queryByRole('region', { name: '全期收益与回撤' })).toBeNull();
  expect(screen.queryByText('启用本地信号')).toBeNull();
  expect(writes.map((w) => w.path)).toEqual([root + '/backtest']);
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
it('deactivates the exact preview even if another selected run remains under the same version', async () => {
  const data = catalog();
  data.strategies[0].active = { config, run_id: sample.run_id };
  const other = {
    config: { ...config, stop_loss: '0.09' },
    run_id: 'a'.repeat(64),
  };
  const { writes } = mount({ data, remainingSignal: other });
  fireEvent.click(await screen.findByText('停用本地信号'));
  expect(screen.getByText(/将失去策略资格/)).toBeVisible();
  expect(screen.getByText(sample.run_id)).toBeVisible();
  fireEvent.click(screen.getByText('确认停用本地信号'));
  expect(await screen.findByText('已停用该版本的本地信号。')).toBeVisible();
  expect(screen.getByTitle(other.run_id)).toBeVisible();
  expect(writes).toHaveLength(1);
  expect(writes[0].body).toEqual({
    strategy_id: 'trend',
    version: '3',
    run_id: sample.run_id,
    confirm: true,
  });
});

const approvedRun = (digest: string): AccountStrategy => ({
  strategy_id: 'trend',
  strategy_version: '3',
  strategy_digest: digest,
  kind: 'lab',
  title: '波动突破',
  frequency: '1d',
  instrument: 'ALPHA.XNYS',
  inputs: ['ALPHA.XNYS', 'BETA.XNAS'],
  holding_bars: 4,
});
const earlier = approvedRun('a'.repeat(64));
const preview = approvedRun(sample.run_id);
function twoRuns() {
  const data = catalog();
  data.strategies[0].active = { config, run_id: sample.run_id };
  return data;
}

it('only requests the private account catalog when portfolio is granted as well as strategy research', async () => {
  const { requests } = mount({ data: twoRuns() });
  expect(await screen.findByText('停用本地信号')).toBeVisible();
  expect(screen.queryByLabelText('已选回测与账户绑定')).toBeNull();
  expect(requests.map((r) => new URL(r.url).pathname)).not.toContain(
    root + '/account-strategies',
  );
});

it('revokes a selected non-preview digest exactly while the other approved parameters remain', async () => {
  const data = twoRuns();
  const { writes, requests } = mount({
    data,
    remainingSignal: data.strategies[0].active,
    approvals: (writes) => (writes ? [preview] : [earlier, preview]),
  });
  fireEvent.click(await screen.findByText('停用此编号'));
  const dialog = within(screen.getByRole('group', { name: '确认停用' }));
  expect(dialog.getByText(earlier.strategy_digest)).toBeVisible();
  expect(dialog.queryByText(preview.strategy_digest)).toBeNull();
  expect(writes).toHaveLength(0);
  fireEvent.click(dialog.getByText('确认停用本地信号'));
  expect(await screen.findByText('已停用该版本的本地信号。')).toBeVisible();
  expect(writes).toHaveLength(1);
  expect(writes[0].path).toBe(root + '/deactivate');
  expect(writes[0].body).toEqual({
    strategy_id: 'trend',
    version: '3',
    run_id: earlier.strategy_digest,
    confirm: true,
  });
  expect(
    requests.filter(
      (r) => new URL(r.url).pathname === root + '/account-strategies',
    ),
  ).toHaveLength(3);
  expect(screen.getByTitle(preview.strategy_digest)).toBeVisible();
  expect(screen.queryByText('停用此编号')).toBeNull();
});

it('refuses to revoke a non-preview digest that disappeared during confirmation', async () => {
  let selected = [earlier, preview];
  const { writes } = mount({ data: twoRuns(), approvals: () => selected });
  fireEvent.click(await screen.findByText('停用此编号'));
  selected = [preview];
  fireEvent.click(screen.getByText('确认停用本地信号'));
  expect(
    await screen.findByText('该回测编号已不在审核目录中，请重新核对。'),
  ).toBeVisible();
  expect(screen.getByTitle(preview.strategy_digest)).toBeVisible();
  expect(writes).toHaveLength(0);
});

it.each([true, false])(
  'carries one exact digest to the account draft without writing, publishing it or substituting a sibling version (still approved %s)',
  async (valid) => {
    let selected = [
      earlier,
      preview,
      { ...earlier, strategy_version: '4' },
      { ...earlier, kind: 'minute' as const, strategy_digest: 'd'.repeat(64) },
    ];
    const { requests, writes } = mount({
      data: twoRuns(),
      approvals: () => selected,
    });
    const links = await screen.findAllByRole('button', {
      name: /去子账户准备绑定/,
    });
    expect(links).toHaveLength(2);
    if (!valid) selected = [preview];
    fireEvent.click(links[0]);
    const nav = screen.getByLabelText('当前地址与历史状态').textContent!;
    expect(JSON.parse(nav)).toEqual({
      pathname: '/portfolio',
      search: '?portfolio=subaccounts&tab=bind',
      state: { researchLink: expect.stringMatching(/^[a-f0-9-]{36}$/) },
    });
    const form = within(
      await screen.findByRole('region', { name: '策略与版本化风控绑定表单' }),
    );
    const selector = await form.findByLabelText('从已登记策略选择');
    expect(selector).toHaveValue(
      valid ? 'trend@v3#' + earlier.strategy_digest : '',
    );
    expect(form.getByLabelText('策略内容摘要')).toHaveValue(
      valid ? earlier.strategy_digest : '',
    );
    expect(form.getByLabelText('策略内容摘要')).toHaveAttribute('readonly');
    expect(form.getByRole('button', { name: '确认保存绑定' })).toBeDisabled();
    if (valid) {
      expect(form.getByText(/已从投研策略页预填候选策略/)).toBeVisible();
      fireEvent.change(selector, {
        target: { value: 'trend@v3#' + preview.strategy_digest },
      });
      expect(form.queryByText(/已从投研策略页预填候选策略/)).toBeNull();
      expect(form.getByLabelText('策略内容摘要')).toHaveValue(
        preview.strategy_digest,
      );
    } else {
      expect(form.getByText(/指定版本或摘要未获核验/)).toBeVisible();
      expect(form.getByRole('button', { name: /预检校验/ })).toBeDisabled();
    }
    for (const store of [window.localStorage, window.sessionStorage]) {
      expect(JSON.stringify(store)).not.toContain(earlier.strategy_digest);
      expect(JSON.stringify(store)).not.toContain(preview.strategy_digest);
    }
    expect(requests.every((req) => req.method === 'GET')).toBe(true);
    expect(writes).toHaveLength(0);
  },
);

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
  let record: object = armed;
  return (path: string) => {
    if (path.endsWith('/start')) throw Error('Unexpected legacy start');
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
it('does not start a ready historical window or write a binding from the research page', async () => {
  const { writes } = mount({ execution: () => Response.json(off) });
  fireEvent.click(await screen.findByRole('link', { name: /执行设置与回执/ }));
  expect(await screen.findByText('尚未启动')).toBeVisible();
  expect(screen.getByText('历史单窗绑定')).toBeVisible();
  expect(screen.queryByText('启动策略执行')).toBeNull();
  expect(screen.queryByText('确认启动执行')).toBeNull();
  expect(screen.queryByText('停止策略执行')).toBeNull();
  expect(writes).toHaveLength(0);
});
it('cancels and explicitly stops only the observed historical window, checking each rotated revision', async () => {
  let record = armed;
  const { writes, requests } = mount({
    execution: (path) => {
      if (path.endsWith('/stop'))
        record = {
          ...off,
          status: 'stopped',
          binding_revision: 'e'.repeat(64),
        };
      return Response.json(record);
    },
  });
  fireEvent.click(await screen.findByRole('link', { name: /执行设置与回执/ }));
  fireEvent.click(await screen.findByText('停止策略执行'));
  expect(writes).toHaveLength(0);
  fireEvent.click(screen.getByText('取消'));
  expect(writes).toHaveLength(0);
  expect(screen.getByText(/尚无执行回执/)).toBeVisible();
  expect(screen.getByText('已启动，等待调度')).toBeVisible();
  for (const [i, revision] of [
    armed.binding_revision,
    'f'.repeat(64),
  ].entries()) {
    if (i) {
      record = { ...armed, binding_revision: revision };
      fireEvent.click(screen.getByText('刷新执行状态'));
    }
    fireEvent.click(await screen.findByText('停止策略执行'));
    expect(writes).toHaveLength(i);
    fireEvent.click(screen.getByText('确认停止执行'));
    expect(await screen.findByText(/已确认停止/)).toBeVisible();
    expect(writes[i].body).toEqual({
      ...binding,
      binding_revision: revision,
      confirm: true,
    });
    expect(screen.queryByText('启动策略执行')).toBeNull();
  }
  expect(writes.map((w) => w.path)).toEqual([
    root + '/execution/stop',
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
          ? { ...armed, channel: 'paper', binding_revision: 'a'.repeat(64) }
          : armed,
      ),
  });
  fireEvent.click(await screen.findByText('停止策略执行'));
  changed = true;
  fireEvent.click(screen.getByText('确认停止执行'));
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
it('never automatically retries a rejected historical stop', async () => {
  const { writes } = mount({
    path: executionPath,
    execution: executionMock(),
    failure: 409,
  });
  fireEvent.click(await screen.findByText('停止策略执行'));
  fireEvent.click(screen.getByText('确认停止执行'));
  expect(await screen.findByText(/执行窗口已变化/)).toBeVisible();
  expect(screen.queryByText('never render server internals')).toBeNull();
  expect(writes).toHaveLength(1);
});
it('refuses to report success if the stop response has a different run', async () => {
  const { writes } = mount({
    path: executionPath,
    execution: (path) =>
      Response.json(
        path.endsWith('/stop') ? { ...off, run_id: 'f'.repeat(64) } : armed,
      ),
  });
  fireEvent.click(await screen.findByText('停止策略执行'));
  fireEvent.click(screen.getByText('确认停止执行'));
  expect(await screen.findByText(/未能核实执行状态/)).toBeVisible();
  expect(screen.queryByText(/已确认停止/)).toBeNull();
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
it.each([null, '0'])(
  'warns when there are training trades but no validation trades (raw Sharpe %s)',
  async (sharpe) => {
    const r = splitRun();
    r.validation_sharpe = null;
    r.validation_metrics = {
      sharpe,
      annual_return: '0',
      max_drawdown: '0',
      p95_drawdown: '0',
      total_return: '0',
      trades: 0,
    };
    mount({ outcome: r });
    fireEvent.click(await screen.findByText('运行回测'));
    expect(await screen.findByText(/验证段没有交易/)).toBeVisible();
    const results = within(
      screen.getByRole('region', { name: '全期与验证段回测指标' }),
    );
    const scores = results.getByRole('row', { name: /Sharpe/ });
    expect(within(scores).getAllByRole('cell')[1]).toHaveTextContent('—');
    expect(screen.queryByText('启用本地信号')).toBeNull();
  },
);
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

const studyScope = '7'.repeat(64);
const studyPath = '/strategies?library=lab&view=research';
it('does not resubmit a busy experiment or discard another approved result', async () => {
  const { writes } = mount({ failure: 429, approvals: () => [earlier] });
  expect(await screen.findByText(earlier.strategy_digest)).toBeVisible();
  fireEvent.click(screen.getByText('运行回测'));
  expect(await screen.findByText(/研究进程繁忙/)).toBeVisible();
  expect(screen.queryByText('确认启用本地信号')).toBeNull();
  expect(screen.getByText(earlier.strategy_digest)).toBeVisible();
  fireEvent.click(screen.getByText('刷新已选版本'));
  await waitFor(() =>
    expect(screen.getByText(earlier.strategy_digest)).toBeVisible(),
  );
  expect(writes.map((w) => w.path)).toEqual([root + '/backtest']);
});

it('ignores a late backtest after changing plans without clearing the new result or its approvals', async () => {
  const data = catalog();
  data.strategies.push({
    ...data.strategies[0],
    id: 'second',
    title: '第二方案',
  });
  const other = {
    ...earlier,
    strategy_id: 'second',
    strategy_digest: 'f'.repeat(64),
  };
  let release!: (response: Response) => void;
  const pending = new Promise<Response>((resolve) => {
    release = resolve;
  });
  const { writes, requests } = mount({
    data,
    approvals: () => [earlier, other],
    backtest: ({ strategy_id, config }) =>
      strategy_id === 'trend'
        ? pending
        : Response.json({
            ...sample,
            strategy_id,
            config,
            run_id: 'c'.repeat(64),
          }),
  });
  await screen.findByText(earlier.strategy_digest);
  fireEvent.click(screen.getByText('运行回测'));
  await waitFor(() => expect(writes).toHaveLength(1));
  const old = requests.find(
    (r) => new URL(r.url).pathname === root + '/backtest',
  )!;
  fireEvent.click(screen.getByRole('link', { name: /第二方案/ }));
  await screen.findByText(other.strategy_digest);
  expect(old.signal.aborted).toBe(true);
  fireEvent.click(screen.getByText('运行回测'));
  await screen.findByText('c'.repeat(64));
  const original = writes[0].body as { config: LabConfig };
  await act(async () => {
    release(Response.json({ ...sample, config: original.config }));
    await pending;
  });
  await waitFor(() => expect(screen.getByLabelText('入场阈值')).toBeEnabled());
  expect(screen.getByText('c'.repeat(64))).toBeInTheDocument();
  expect(screen.queryByText(sample.run_id)).toBeNull();
  expect(screen.getByText(other.strategy_digest)).toBeVisible();
  expect(screen.queryByText(earlier.strategy_digest)).toBeNull();
  expect(writes.map((w) => w.path)).toEqual([
    root + '/backtest',
    root + '/backtest',
  ]);
});

it('cancels an unfinished study read on unmount and never starts a deferred account read for a retired view', async () => {
  let finish!: (response: Response) => void;
  const pending = new Promise<Response>((resolve) => {
    finish = resolve;
  });
  const { requests, writes } = mount({
    data: { ...catalog(), scope: studyScope },
    studies: () => pending,
    approvals: () => [earlier],
  });
  await screen.findByText('运行回测');
  const read = requests.find(
    (req) => new URL(req.url).pathname === root + '/studies',
  );
  expect(read?.signal.aborted).toBe(false);
  cleanup();
  expect(read?.signal.aborted).toBe(true);
  await act(async () => {
    finish(Response.json(published()));
    await pending;
  });
  expect(
    requests.filter(
      (req) => new URL(req.url).pathname === root + '/account-strategies',
    ),
  ).toHaveLength(0);
  expect(writes).toHaveLength(0);
});

it('reserves a lab worker for an immediate backtest while study metadata is loading', async () => {
  let finish!: (response: Response) => void;
  const pending = new Promise<Response>((resolve) => {
    finish = resolve;
  });
  const { requests, writes } = mount({
    data: { ...catalog(), scope: studyScope },
    studies: () => pending,
    approvals: () => [earlier],
  });
  const reads = (path: string) =>
    requests.filter((r) => new URL(r.url).pathname === root + path);
  const backtest = await screen.findByText('运行回测');
  expect(reads('/studies')).toHaveLength(1);
  expect(reads('/account-strategies')).toHaveLength(0);
  expect(backtest).toBeEnabled();
  fireEvent.click(backtest);
  await waitFor(() =>
    expect(writes.map((w) => w.path)).toEqual([root + '/backtest']),
  );
  expect(reads('/account-strategies')).toHaveLength(0);
  finish(Response.json(published()));
  expect(await screen.findByText(earlier.strategy_digest)).toBeVisible();
  expect(reads('/account-strategies')).toHaveLength(1);
  expect(writes).toHaveLength(1);
});
function published() {
  const factor = { id: 'vol', version: '2' };
  const result = {
    ...sample,
    training_periods: 151,
    validation_periods: 48,
    validation_sharpe: '-0.7',
    validation_metrics: {
      ...sample.metrics,
      total_return: '-0.03420608',
      sharpe: '-0.7',
      trades: 2,
    },
  };
  const trial = {
    label: '单条件检验',
    primary_factor: factor,
    replayable: true,
    result,
    factors: [factor],
    horizon_days: 4,
    horizon_groups: sample.factors[0].quintiles.map((q, i) => ({
      ...q,
      count: i === 0 ? 9 : q.count,
    })),
    stops: 1,
    path_digest: '1'.repeat(64),
    curve: [
      { date: '2022-12-20', total_return: '0.03', drawdown: '0' },
      { date: '2022-12-21', total_return: '-0.03420608', drawdown: '0.06' },
    ],
    funnel: { periods: 48, passed_gates: 44, passed_score: 4, funded: 2 },
    segments: [
      {
        start: '2022-10-01',
        end: '2022-12-31',
        trades: 2,
        total_return: '-0.03420608',
      },
    ],
  };
  const block = {
    title: '窗口压力',
    kind: 'line',
    description: '合成对照',
    columns: [
      { name: '组别', unit: 'text' },
      { name: '原始', unit: 'percent' },
      { name: '加费', unit: 'percent' },
    ],
    rows: [
      ['一', '0.0123', ''],
      ['二', '-0.09', '-0.13'],
    ],
  };
  const feedback = {
    framework: {
      status: 'clear',
      observation: '已核对方法参数',
      impact: '',
      follow_up: '',
    },
    data: {
      status: 'issue',
      observation: '观察期偏短',
      impact: '对长周期解释受限',
      follow_up: '补充时期后复查',
    },
  };
  const round = {
    feedback,
    failure_count: 1,
    number: 1,
    digest: 'a'.repeat(64),
    scope: studyScope,
    parent: null as string | null,
    registered_at: '2023-02-01T00:00:00Z',
    venue: 'simulated_colab',
    hypothesis: '方向为正',
    expected: '验证期超过对照',
    method: '仅用过去观测',
    change: '',
    counterexample: '高成本不稳定',
    verdict: 'reject',
    finding: '未超过对照',
    next_step: '调整成本假设',
    data: {
      clock: 'public',
      domain: '测试',
      instrument: '示例',
      version: '1',
      frequency: '日线',
      digest: 'd'.repeat(64),
      fields: ['示例字段'],
      as_of: '2023-01-01T00:00:00Z',
      annual_periods: 252,
      start: '2022-01-01',
      end: '2022-12-31',
      validation_start: '2022-10-01',
      first_signal: '2022-09-30',
      first_settlement: '2022-10-01',
    },
    trials: [
      trial,
      {
        ...trial,
        label: '对照组合',
        result: { ...result, config: { ...config, threshold: '0.5' } },
      },
    ],
    models: [],
    exhibits: [block],
  };
  const study = {
    id: 'trend-study',
    title: '成本敏感性',
    question: '收益是否稳健？',
    documents: [{ id: 'report', version: '1' }],
    rounds: [
      round,
      {
        ...structuredClone(round),
        number: 2,
        parent: round.digest,
        digest: 'b'.repeat(64),
        change: '再检验',
        verdict: 'inconclusive',
        trials: [],
      },
    ],
  };
  return {
    schema: 'strategy-studies.v1',
    next_cursor: null as string | null,
    scope: studyScope,
    models: [],
    studies: [study],
  };
}
it('reads the independent archive without a catalog and hides it on access loss', async () => {
  let allowed = true;
  const { requests, writes } = mount({
    path: studyPath,
    catalogFailure: 503,
    studies: () =>
      allowed
        ? Response.json(published())
        : Response.json({ error: { code: 'forbidden' } }, { status: 403 }),
  });
  expect(await screen.findByText('收益是否稳健？')).toBeVisible();
  expect(screen.getByText(/版本目录暂不可用/)).toBeVisible();
  fireEvent.click(screen.getByText(/回看第 1 轮/));
  expect(await screen.findByText('高成本不稳定')).toBeVisible();
  expect(screen.getByText(/当前目录或样本绑定不可用/)).toBeVisible();
  expect(screen.queryByText(/当前样本与登记范围不一致/)).toBeNull();
  expect(screen.queryByText('载入参数并调试')).toBeNull();
  expect(screen.queryByText('运行回测')).toBeNull();
  expect(screen.queryByText('discard')).toBeNull();
  allowed = false;
  fireEvent.click(screen.getByText('刷新目录'));
  await waitFor(() => expect(screen.queryByText('高成本不稳定')).toBeNull());
  expect(
    requests.filter((r) => new URL(r.url).pathname === root + '/studies'),
  ).toHaveLength(2);
  expect(writes).toHaveLength(0);
});

it.each([401, 403])(
  'does not open the archive on a catalog access denial (%s)',
  async (catalogFailure) => {
    const { requests } = mount({
      path: studyPath,
      catalogFailure,
      studies: () => Response.json(published()),
    });
    expect(await screen.findByRole('alert')).toBeVisible();
    expect(screen.queryByText('收益是否稳健？')).toBeNull();
    expect(
      requests.every((r) => new URL(r.url).pathname !== root + '/studies'),
    ).toBe(true);
  },
);

it('distinguishes holding periods from forecast horizons even with identical strategy config', async () => {
  const ledger = published();
  const [one, two] = ledger.studies[0].rounds[0].trials;
  Object.assign(one, { holding_bars: 2, replayable: false });
  Object.assign(two, {
    holding_bars: 5,
    replayable: false,
    result: structuredClone(one.result),
  });
  mount({ path: studyPath, studies: () => Response.json(ledger) });
  fireEvent.click(await screen.findByText(/回看第 1 轮/));
  expect(await screen.findByText('持有期 5 → 2')).toBeVisible();
  expect(screen.queryByText(/两组的已记录参数相同/)).toBeNull();
  const group = within(screen.getByRole('navigation', { name: '试验组合' }));
  const selected = group.getByRole('link', { name: /1. 单条件检验/ });
  expect(selected).toHaveTextContent('持有 2 期');
  expect(selected).toHaveTextContent('前瞻 4 期');
  expect(selected).toHaveTextContent('−3.42%');
  expect(selected).toHaveTextContent('最大回撤');
  expect(selected).toHaveTextContent('成交 2');
  expect(selected).toHaveAttribute('aria-current', 'page');
  fireEvent.click(group.getByRole('link', { name: /2. 对照组合/ }));
  expect(await screen.findByText('持有期 2 → 5')).toBeVisible();
});

it('compares the time windows across factor versions without pairing their weights', async () => {
  const ledger = published();
  const round = ledger.studies[0].rounds[0];
  const one = round.trials[0];
  const two = structuredClone(one);
  round.trials[1] = two;
  Object.assign(one, { holding_bars: 3, replayable: false });
  Object.assign(two, { label: '不同版本', holding_bars: 1, replayable: false });
  two.factors[0].version = two.primary_factor.version = '3';
  two.result.config.weights = ['0.8'];
  two.horizon_days += 1;
  two.horizon_groups[0].count -= 1;
  mount({
    path: studyPath,
    catalogFailure: 503,
    studies: () => Response.json(ledger),
  });
  fireEvent.click(await screen.findByText(/回看第 1 轮/));
  expect(await screen.findByText('持有期 1 → 3')).toBeVisible();
  expect(screen.getByText('因子前瞻期 5 → 4')).toBeVisible();
  expect(screen.getByText('前瞻分组主因子 vol · v3 → vol · v2')).toBeVisible();
  expect(screen.getByText(/输入因子或顺序不同/)).toBeVisible();
  expect(screen.queryByText(/权重 0.8 →/)).toBeNull();
  expect(screen.getByText(/2 期未新开仓/)).toHaveTextContent('可能已持仓');
  expect(screen.getByText(/用训练段的可用因子值确定分界/)).toBeVisible();
});

it('does not describe retrospective observations as tradable at the event time', async () => {
  const ledger = published();
  Object.assign(ledger.studies[0].rounds[1].data, {
    clock: 'recorded',
    observations_only: true,
  });
  mount({
    path: studyPath,
    catalogFailure: 503,
    studies: () => Response.json(ledger),
  });
  expect(await screen.findByText(/事后补录或修订/)).toBeVisible();
  expect(screen.queryByText(/仅使用当时已入库/)).toBeNull();
});

it('distinguishes missing signals from short horizons and leaves zero trades unranked', async () => {
  const ledger = published();
  const study = ledger.studies[0];
  study.rounds.pop();
  const t = structuredClone(study.rounds[0].trials[0]);
  const empty = t.horizon_groups.map(({ bucket }) => ({
    bucket,
    count: 0,
    mean_return: null,
  }));
  Object.assign(t, {
    replayable: false,
    missing_signals: 48,
    missing_labels: 45,
    stops: 0,
    horizon_groups: empty,
    funnel: { periods: 48, passed_gates: 0, passed_score: 0, funded: 0 },
  });
  t.result.factors[0].quintiles = empty;
  Object.assign(t.result, { validation_sharpe: null });
  Object.assign(t.result.validation_metrics, {
    sharpe: '0',
    trades: 0,
    total_return: '0',
  });
  Object.assign(t.segments[0], { trades: 0, total_return: '0' });
  t.curve.forEach((point) =>
    Object.assign(point, { total_return: '0', drawdown: '0' }),
  );
  study.rounds[0].trials = [t];
  mount({ path: studyPath, studies: () => Response.json(ledger) });
  expect(await screen.findByText(/已到期的窗口均缺少可配对信号/)).toBeVisible();
  expect(screen.getByText(/验证期全部缺失信号/)).toBeVisible();
  expect(screen.queryByText(/没有完整的前瞻窗口/)).toBeNull();
  expect(
    screen.getByText('验证期夏普', { selector: 'dt' }).nextElementSibling,
  ).toHaveTextContent('—');
});

it('uses one signed scale, keeps exact values and distinguishes zero from absent coverage', async () => {
  const ledger = published();
  const study = ledger.studies[0];
  study.rounds.pop();
  const round = study.rounds[0];
  const values = [
    '-0.02000000000000000002',
    '0.01000000000000000001',
    '0',
    null,
  ];
  round.trials = values.map((total_return, i) => {
    const t = structuredClone(round.trials[0]);
    t.label = '合成方案' + (i + 1);
    Object.assign(t.result.validation_metrics, { total_return });
    if (i === 0) Object.assign(t, { missing_signals: 0 });
    return t;
  });
  mount({ path: studyPath, studies: () => Response.json(ledger) });
  const nav = await screen.findByRole('navigation', { name: '试验组合' });
  const links = within(nav).getAllByRole('link');
  expect(links).toHaveLength(4);
  expect(links[0].querySelector('[data-sign="-1"] > span')).toHaveStyle({
    width: '50%',
  });
  expect(links[1].querySelector('[data-sign="1"] > span')).toHaveStyle({
    width: '25%',
  });
  expect(links[2]).toHaveTextContent('验证收益 0.00%');
  expect(links[3]).toHaveTextContent('验证收益 —');
  expect(links[0]).toHaveTextContent('信号覆盖 48 / 48');
  expect(links[1]).toHaveTextContent('信号覆盖 —');
  expect(links[0]).toHaveAccessibleName(/合成方案1.*信号覆盖 48 \/ 48/);
  expect(links[2]).toHaveAccessibleName(/验证收益 0.00%/);
  expect(links[3]).toHaveAccessibleName(/验证收益 无读数.*信号覆盖 未记录/);
  expect(screen.getByText(/-0.02000000000000000002 \/ /)).toBeInTheDocument();
  expect(
    screen.getByRole('region', { name: '因子前瞻分组明细' }),
  ).toHaveAttribute('tabindex', '0');
});

it('opens historical rounds in both directions and requires an explicit scoped rerun', async () => {
  const ledger = published();
  const { writes } = mount({
    path: studyPath,
    data: { ...catalog(), scope: studyScope },
    studies: () => Response.json(ledger),
  });
  expect(await screen.findByText('收益是否稳健？')).toBeVisible();
  expect(screen.getByText(/本机模拟 Colab/)).toBeVisible();
  expect(screen.getByText(/没有已发布的策略回测/)).toBeVisible();
  fireEvent.click(screen.getByText(/回看第 1 轮/));
  expect(await screen.findByText('高成本不稳定')).toBeVisible();
  expect(screen.getByText(/跟进第 2 轮/)).toBeVisible();
  expect(screen.getByText('首次策略结算日')).toBeVisible();
  expect(screen.getByText('首个验证信号日')).toBeVisible();
  expect(screen.getByText('2022-09-30')).toBeVisible();
  expect(screen.getByRole('img', { name: '窗口压力' })).toBeVisible();
  expect(screen.getByRole('img', { name: '累计收益走势' })).toBeVisible();
  expect(screen.getByText(/因子前瞻/)).toBeVisible();
  fireEvent.click(screen.getByRole('link', { name: /2. 对照组合/ }));
  fireEvent.click(await screen.findByText('载入参数并调试'));
  expect(await screen.findByLabelText('入场阈值')).toHaveValue('0.5');
  expect(screen.queryByText('启用本地信号')).toBeNull();
  expect(writes).toHaveLength(0);
  fireEvent.click(screen.getByText('运行回测'));
  await waitFor(() => expect(writes).toHaveLength(1));
  expect(writes[0].body).toMatchObject({
    strategy_id: 'trend',
    version: '3',
    scope: studyScope,
    config: { threshold: '0.5' },
  });
  fireEvent.click(await screen.findByText(/返回试验对照/));
  expect(await screen.findByText('高成本不稳定')).toBeVisible();
});
it.each(['scope', 'custom', 'version'])(
  'keeps mismatched or custom evidence readable without transferring a draft (%s)',
  async (mode) => {
    const ledger = published(),
      round = ledger.studies[0].rounds[0];
    if (mode === 'scope') round.scope = '0'.repeat(64);
    if (mode === 'custom') round.trials[0].replayable = false;
    if (mode === 'version') round.trials[0].factors[0].version = '4';
    const { writes } = mount({
      path: studyPath + '&study=trend-study&round=' + round.digest,
      data: { ...catalog(), scope: studyScope },
      studies: () => Response.json(ledger),
    });
    expect(await screen.findByText('高成本不稳定')).toBeVisible();
    expect(screen.queryByText('载入参数并调试')).toBeNull();
    expect(writes).toHaveLength(0);
  },
);
it('fails closed on untrusted or malformed research results', async () => {
  const ledger = published();
  ledger.studies[0].rounds[1].exhibits[0].rows[0][1] = 'NaN';
  mount({
    path: studyPath,
    data: { ...catalog(), scope: studyScope },
    studies: () => Response.json(ledger),
  });
  expect(await screen.findByRole('alert')).toHaveTextContent('未能核实');
  expect(screen.queryByText('高成本不稳定')).toBeNull();
});

it('displays both reviews and only requested dates when a study is aborted', async () => {
  const ledger = published();
  const round = ledger.studies[0].rounds[1];
  round.verdict = 'aborted';
  round.exhibits = [];
  round.finding = '缺少必要样本';
  round.feedback.data.status = 'blocked';
  const { writes } = mount({
    path: studyPath,
    data: { ...catalog(), scope: studyScope },
    studies: () => Response.json(ledger),
  });
  expect(await screen.findByText('缺少必要样本')).toBeVisible();
  for (const text of [
    '已核对方法参数',
    '观察期偏短',
    '对长周期解释受限',
    '补充时期后复查',
    '本轮执行失败 1 次',
    '存在阻塞',
  ])
    expect(screen.getByText(text)).toBeVisible();
  expect(screen.getByText(/申请范围/)).toBeVisible();
  expect(screen.queryByText('验证切片')).toBeNull();
  expect(screen.queryByText('载入参数并调试')).toBeNull();
  expect(writes).toHaveLength(0);
});
it.each(['invalid', 'retained', 'missing', 'stale', 'valid'])(
  'merges only consistent pages of reviewed studies (%s)',
  async (mode) => {
    const latest = published();
    const prior = published();
    const earlier = prior.studies[0].rounds[0];
    latest.studies[0].rounds.shift();
    latest.next_cursor = '6'.repeat(64);
    prior.studies[0].rounds.pop();
    if (mode === 'invalid') earlier.feedback.data.follow_up = '';
    if (mode === 'retained') {
      earlier.feedback.data.status = 'blocked';
      earlier.verdict = 'retain';
    }
    if (mode === 'missing') earlier.feedback.framework.observation = '';
    const calls: string[] = [];
    const { writes } = mount({
      path: studyPath,
      data: { ...catalog(), scope: studyScope },
      studies: (url) => {
        calls.push(url.search);
        if (!url.search) return Response.json(latest);
        return mode === 'stale'
          ? Response.json(
              { error: { code: 'conflict', message: 'private' } },
              { status: 409 },
            )
          : Response.json(prior);
      },
    });
    fireEvent.click(await screen.findByText('加载更早的研究轮次'));
    if (mode === 'valid') {
      fireEvent.click(await screen.findByText(/回看第 1 轮/));
      expect(
        await screen.findByRole('link', { name: /1. 单条件检验/ }),
      ).toBeVisible();
      expect(screen.queryByText('加载更早的研究轮次')).toBeNull();
    } else {
      expect(await screen.findByRole('alert')).toHaveTextContent(
        mode === 'stale' ? '研究记录已更新' : '未能核实',
      );
      expect(screen.queryByText('private')).toBeNull();
      expect(screen.queryByText(/回看第 1 轮/)).toBeNull();
    }
    expect(calls).toEqual(['', '?cursor=' + latest.next_cursor]);
    expect(writes).toHaveLength(0);
  },
);
it('drops the private catalog on denied study access', async () => {
  const { writes } = mount({
    path: studyPath,
    data: { ...catalog(), scope: studyScope },
    studies: () =>
      Response.json(
        { error: { code: 'forbidden', message: 'private' } },
        { status: 403 },
      ),
  });
  expect(await screen.findByRole('alert')).toHaveTextContent('会话已失效');
  expect(screen.queryByText('private')).toBeNull();
  expect(screen.queryByText('版本目录')).toBeNull();
  expect(writes).toHaveLength(0);
});

it('distinguishes a pending review, zero and no observation and identifies model uses', async () => {
  const ledger = published();
  const round = ledger.studies[0].rounds[1];
  round.verdict = 'pending';
  round.feedback.framework = {
    status: 'pending',
    observation: '',
    impact: '',
    follow_up: '',
  };
  round.exhibits[0].rows[0][1] = '0';
  round.exhibits[0].kind = 'bar';
  const model = {
    id: 'sample-model',
    version: '1',
    digest: 'a'.repeat(64),
    architecture: '合成线性模型',
    venue: 'simulated_colab',
    validation_loss: '0.1000000000000000000001',
    loss_limit: '0.1',
    meets_threshold: false,
    strategy_id: 'trend',
    strategy_version: '3',
    trained_through: '2022-09-30',
    inputs: ['示例字段'],
    outputs: [
      {
        name: '风险预测',
        role: 'risk_cap',
        horizon: 5,
        unit: '比例',
        limit: '0.1',
      },
    ],
  };
  Object.assign(round, { models: [model] });
  mount({
    path: studyPath,
    data: { ...catalog(), scope: studyScope },
    studies: () => Response.json(ledger),
  });
  expect(await screen.findByText('待核查')).toBeVisible();
  expect(screen.getByText(/不能当作检查通过/)).toBeVisible();
  expect(screen.getByText(/合成线性模型/)).toBeVisible();
  expect(screen.getByText('未达到验证阈值')).toBeVisible();
  expect(screen.getByText('0.1000000000000000000001')).toBeVisible();
  expect(screen.getByText(/仅供研究/)).toBeVisible();
  fireEvent.click(screen.getByText('查看模型输入与输出用途'));
  expect(screen.getByText(/风险上限 · 5 期/)).toBeVisible();
  expect(screen.getByRole('img', { name: '窗口压力' })).toBeVisible();
  fireEvent.change(screen.getByLabelText('窗口压力读数'), {
    target: { value: '0' },
  });
  expect(screen.getByRole('button', { name: /原始 0.00%/ })).toBeVisible();
  expect(screen.getByRole('button', { name: /加费 —/ })).toBeVisible();
});
it('mounts a large evidence table on demand and retains its display on reopening', async () => {
  const ledger = published();
  const e = ledger.studies[0].rounds[1].exhibits[0];
  e.kind = 'table';
  e.rows = Array.from({ length: 120 }, (_, i) => [
    '组合 ' + (i + 1),
    '0.01234567890123456789',
    '',
  ]);
  mount({
    path: studyPath,
    catalogFailure: 503,
    studies: () => Response.json(ledger),
  });
  const disclosure = await screen.findByText('查看明细与原值 · 120 行');
  expect(screen.queryByText('组合 120')).toBeNull();
  fireEvent.click(disclosure);
  const region = await screen.findByRole('region', { name: '窗口压力明细' });
  expect(region).toHaveAttribute('tabindex', '0');
  expect(within(region).getByText('组合 120')).toBeVisible();
  const precision = screen.getByRole('checkbox', { name: '窗口压力显示原值' });
  fireEvent.click(precision);
  fireEvent.click(disclosure);
  expect(region).not.toBeVisible();
  fireEvent.click(disclosure);
  expect(precision).toBeChecked();
  expect(within(region).getAllByText(e.rows[0][1])).toHaveLength(120);
});

it('keeps evidence readable without losing exact values, zero or missingness', async () => {
  const ledger = published();
  const e = ledger.studies[0].rounds[1].exhibits[0];
  e.kind = 'table';
  e.columns[2].unit = 'decimal';
  e.rows = [
    ['一', '0.1234567890123456789', '0.98765450000001'],
    ['二', '', '-0.00000004'],
    ['三', '0', '0'],
    ['四', '-0.00011495', '1'],
  ];
  mount({
    path: studyPath,
    data: { ...catalog(), scope: studyScope },
    studies: () => Response.json(ledger),
  });
  const table = within(
    await screen.findByRole('region', { name: '窗口压力明细' }),
  );
  expect(table.getByText('12.35%')).toHaveAttribute('value', e.rows[0][1]);
  expect(table.getByText('0.987655')).toBeVisible();
  expect(table.getByText('>−0.000001')).toBeVisible();
  expect(table.getByText('0.00%')).toBeVisible();
  expect(table.getByText('—')).toBeVisible();
  expect(table.queryByText(e.rows[0][1])).toBeNull();
  const unit = screen.getByRole('combobox', { name: '窗口压力比例单位' });
  fireEvent.change(unit, { target: { value: 'bps' } });
  expect(table.getByText('1234.57 bp')).toHaveAttribute('value', e.rows[0][1]);
  expect(table.getByText('−1.15 bp')).toBeVisible();
  expect(table.getByText('0.987655')).toBeVisible();
  const toggle = screen.getByRole('checkbox', { name: '窗口压力显示原值' });
  fireEvent.click(toggle);
  expect(unit).toBeDisabled();
  expect(table.getByText(e.rows[0][1])).toBeVisible();
  expect(table.getByText(e.rows[1][2])).toBeVisible();
  expect(table.getAllByText('0')).toHaveLength(2);
  expect(table.getByText('—')).toBeVisible();
  fireEvent.click(toggle);
  expect(unit).toBeEnabled();
  expect(table.getByText('−1.15 bp')).toBeVisible();
  fireEvent.change(unit, { target: { value: 'percent' } });
  expect(table.getByText('12.35%')).toBeVisible();
});
it('rejects horizon counts that exceed the validation window', async () => {
  const ledger = published();
  ledger.studies[0].rounds[0].trials[0].horizon_days = 50;
  mount({
    path: studyPath,
    data: { ...catalog(), scope: studyScope },
    studies: () => Response.json(ledger),
  });
  expect(await screen.findByRole('alert')).toHaveTextContent('未能核实');
});

it.each([24, 25])('checks the full per-round exhibit limit (%s)', async (n) => {
  const ledger = published();
  const round = ledger.studies[0].rounds[1];
  round.exhibits = Array.from({ length: n }, (_, i) => ({
    ...round.exhibits[0],
    title: '合成证据 ' + (i + 1),
    kind: 'table',
  }));
  mount({
    path: studyPath,
    data: { ...catalog(), scope: studyScope },
    studies: () => Response.json(ledger),
  });
  if (n > 24) {
    expect(await screen.findByRole('alert')).toHaveTextContent('未能核实');
    expect(screen.queryByText('合成证据 1')).toBeNull();
  } else {
    fireEvent.click(await screen.findByText('直达 24 项证据'));
    expect(
      screen.getByRole('link', { name: '24. 合成证据 24' }),
    ).toHaveAttribute('href', '#lab-evidence-23');
    expect(screen.getByRole('heading', { name: '合成证据 24' })).toBeVisible();
  }
});

it('shows forecast-only risk roles without creating an executable strategy', async () => {
  const ledger = published();
  const round = ledger.studies[0].rounds[1];
  const output = {
    name: 'volatility',
    role: 'forecast',
    limit: null,
    horizon: 5,
    unit: 'fraction',
  };
  Object.assign(round, {
    trials: [],
    models: [
      {
        id: 'risk',
        version: '1',
        digest: '1'.repeat(64),
        architecture: 'mlp_tabular_v1',
        venue: 'local_worker',
        validation_loss: '0.01',
        loss_limit: '0.03',
        meets_threshold: true,
        strategy_id: null,
        strategy_version: null,
        trained_through: '2022-09-30',
        inputs: ['return_1'],
        outputs: [output],
        effects: [{ ...output, role: 'risk_cap', limit: '0.02' }],
      },
    ],
  });
  mount({
    path: studyPath,
    data: { ...catalog(), scope: studyScope },
    studies: () => Response.json(ledger),
  });
  fireEvent.click(await screen.findByText('查看模型输入与输出用途'));
  expect(screen.getByText(/尚未关联策略/)).toBeVisible();
  expect(screen.getByText(/研究对照 · 风险上限/)).toBeVisible();
  expect(screen.getByText(/预测波动率超过 0.02/)).toBeVisible();
  expect(
    screen.queryByRole('button', { name: /启用策略/ }),
  ).not.toBeInTheDocument();
});

const reviewsPath = '/strategies?library=lab&view=feedback';
function reviewReport() {
  return {
    schema: 'lab-feedback.v1',
    rounds: 1,
    records: 2,
    failures: 1,
    blocked: 0,
    clear: 2,
    resumed: 1,
    issue: 1,
    pending: 0,
    group_count: 2,
    transfer_count: 1,
    groups: [
      {
        id: 'b'.repeat(64),
        category: 'data',
        status: 'issue',
        priority: 3,
        occurrences: 1,
        studies: 1,
        refs: [{ kind: 'sdk', study: 'trend-study', round: 1, linked: true }],
        observation: '观察期偏短',
        impact: '对长周期解释受限',
        follow_up: '补充时期后复查',
        code: 'short.window',
        reproduce: '查看观察期',
        workaround: '缩短窗口',
      },
      {
        id: 'c'.repeat(64),
        category: 'framework',
        status: 'resumed',
        priority: 4,
        occurrences: 1,
        studies: 1,
        refs: [
          {
            kind: 'interruption',
            study: 'trend-study',
            round: 1,
            linked: false,
          },
        ],
        observation: '研究已暂停过',
        impact: '无法计算',
        follow_up: '检查进度',
        code: 'io.pause',
        reproduce: '',
        workaround: '',
      },
    ],
    transfers: [
      {
        request: 'd'.repeat(64),
        state: 'pending',
        code: 'missing',
        required: 3,
        verified: 1,
        expires_at: 4_000_000_000,
      },
    ],
  };
}
it('reports pending market sessions and filters interruption history without reading the catalog', async () => {
  const report = reviewReport();
  const { requests, writes } = mount({
    path: reviewsPath,
    catalogFailure: 503,
    feedback: () => Response.json(report),
  });
  expect(await screen.findByText('观察期偏短')).toBeVisible();
  expect(screen.getByText(/1 轮研究 · 2 条核查记录/)).toBeVisible();
  expect(screen.getByText('已登记待补交易日')).toBeVisible();
  expect(screen.getByRole('progressbar')).toHaveAttribute('value', '1');
  expect(screen.getByRole('progressbar')).toHaveAttribute('max', '3');
  expect(screen.getByText(/同轮研究已继续/)).toBeVisible();
  expect(screen.getByText(/第 1 轮 · 中断记录/).closest('a')).toBeNull();
  expect(requests.map((r) => new URL(r.url).pathname)).toEqual([
    root + '/feedback',
  ]);
  expect(requests[0].cache).toBe('no-store');
  fireEvent.change(screen.getByLabelText('反馈类别'), {
    target: { value: 'framework' },
  });
  expect(screen.queryByText('观察期偏短')).toBeNull();
  fireEvent.change(screen.getByLabelText('问题组状态'), {
    target: { value: 'blocked' },
  });
  expect(screen.getByText('没有符合筛选条件的问题。')).toBeVisible();
  fireEvent.click(screen.getByText('重置筛选'));
  fireEvent.change(screen.getByLabelText('搜索反馈'), {
    target: { value: 'short.window' },
  });
  expect(screen.getByText('缩短窗口')).toBeVisible();
  expect(screen.queryByText('研究已暂停过')).toBeNull();
  Object.assign(report.transfers[0], {
    state: 'ready',
    code: 'verified',
    verified: 3,
  });
  fireEvent.click(screen.getByText('刷新反馈'));
  expect(await screen.findByText(/研究端仍需复验/)).toBeVisible();
  expect(writes).toEqual([]);
});
it('opens the exact linked round and returns to feedback without exporting a journal', async () => {
  const { writes } = mount({
    path: reviewsPath,
    data: { ...catalog(), scope: studyScope },
    feedback: () => Response.json(reviewReport()),
    studies: () => Response.json(published()),
  });
  fireEvent.click(
    await screen.findByRole('link', { name: 'trend-study · 第 1 轮' }),
  );
  expect(await screen.findByText('高成本不稳定')).toBeVisible();
  expect(document.getElementById('lab-feedback')).toHaveFocus();
  fireEvent.click(screen.getByRole('link', { name: '查看全部研究反馈' }));
  expect(await screen.findByText('研究已暂停过')).toBeVisible();
  expect(writes).toEqual([]);
});
it.each(['0', '3', '01', '2&number=1', '2&round=' + 'b'.repeat(64)])(
  'does not fall through from an invalid feedback reference %s',
  async (number) => {
    mount({
      path: studyPath + '&study=trend-study&number=' + number,
      data: { ...catalog(), scope: studyScope },
      studies: () => Response.json(published()),
    });
    expect(
      await screen.findByText(/链接指向的研究、轮次或试验无法核对/),
    ).toBeVisible();
    expect(screen.queryByText('高成本不稳定')).toBeNull();
  },
);
it.each(['counts', 'link', 'ready', 'text', 'priority'])(
  'rejects inconsistent feedback %s',
  async (kind) => {
    const report = reviewReport();
    if (kind === 'counts') report.blocked = 1;
    if (kind === 'link') report.groups[1].refs[0].linked = true;
    if (kind === 'ready')
      Object.assign(report.transfers[0], { state: 'ready', code: 'verified' });
    if (kind === 'text')
      report.groups[1].observation = 'https://private.invalid';
    if (kind === 'priority') report.groups[0].priority = 2;
    mount({ path: reviewsPath, feedback: () => Response.json(report) });
    expect(await screen.findByText(/补采进度未能核验/)).toBeVisible();
    expect(screen.queryByText('观察期偏短')).toBeNull();
  },
);
it('hides cached feedback after losing read permission', async () => {
  let allowed = true;
  mount({
    path: reviewsPath,
    feedback: () =>
      allowed
        ? Response.json(reviewReport())
        : Response.json({ error: { code: 'forbidden' } }, { status: 403 }),
  });
  await screen.findByText('观察期偏短');
  allowed = false;
  fireEvent.click(screen.getByText('刷新反馈'));
  await waitFor(() => expect(screen.queryByText('观察期偏短')).toBeNull());
});
it('keeps the feedback route private', async () => {
  const { requests } = mount({
    path: reviewsPath,
    admin: false,
    feedback: () => Response.json(reviewReport()),
  });
  expect(await screen.findByText('此页面需要 web 管理员会话。')).toBeVisible();
  expect(requests).toEqual([]);
});

it('keeps an empty ledger distinct from reviewed success and marks stale progress for confirmation', async () => {
  const report = reviewReport();
  Object.assign(report, {
    rounds: 0,
    records: 0,
    clear: 0,
    issue: 0,
    resumed: 0,
    failures: 0,
    group_count: 0,
    groups: [],
  });
  report.transfers[0].expires_at = 1;
  mount({ path: reviewsPath, feedback: () => Response.json(report) });
  expect(await screen.findByText(/暂无反馈记录/)).toBeVisible();
  expect(screen.getByText('已到期，待确认')).toBeVisible();
  Object.assign(report, {
    rounds: 1,
    records: 1,
    clear: 2,
    transfers: [],
    transfer_count: 0,
  });
  fireEvent.click(screen.getByText('刷新反馈'));
  expect(await screen.findByText('已核查的记录均通过。')).toBeVisible();
  expect(screen.getByText('暂无纯数据请求记录。')).toBeVisible();
});
it('does not report a blocked market request as missing or ready', async () => {
  const report = reviewReport();
  Object.assign(report.transfers[0], { state: 'blocked', code: 'permission' });
  mount({ path: reviewsPath, feedback: () => Response.json(report) });
  expect(await screen.findByText('缺少有效的采集或开发许可')).toBeVisible();
  expect(screen.queryByText('已登记待补交易日')).toBeNull();
  expect(screen.queryByText('已发布')).toBeNull();
});

function splitHistory() {
  const latest = published();
  const prior = published();
  latest.studies[0].rounds.shift();
  latest.next_cursor = '6'.repeat(64);
  prior.studies[0].rounds.pop();
  latest.studies[0].rounds[0].trials = structuredClone(
    prior.studies[0].rounds[0].trials,
  );
  latest.studies[0].rounds[0].trials[1].label = '第二轮对照';
  return { latest, prior };
}

it('keeps the selected trial through a failed continuation and merges the earlier round on retry', async () => {
  const { latest, prior } = splitHistory();
  const calls: string[] = [];
  const { writes } = mount({
    path:
      studyPath +
      '&study=trend-study&round=' +
      latest.studies[0].rounds[0].digest +
      '&trial=2',
    data: { ...catalog(), scope: studyScope },
    studies: (url) => {
      calls.push(url.search);
      if (!url.search) return Response.json(latest);
      return calls.length === 2
        ? Response.json(
            { error: { code: 'unavailable', message: 'private' } },
            { status: 503 },
          )
        : Response.json(prior);
    },
  });
  const selected = await screen.findByRole('link', { name: /2. 第二轮对照/ });
  expect(selected).toHaveAttribute('aria-current', 'page');
  fireEvent.click(screen.getByText('加载更早的研究轮次'));
  expect(await screen.findByRole('alert')).toHaveTextContent(
    '当前仅显示已核对的轮次',
  );
  expect(screen.queryByText('private')).toBeNull();
  expect(selected).toBeVisible();
  fireEvent.click(screen.getByText('加载更早的研究轮次'));
  expect(await screen.findByText(/回看第 1 轮/)).toBeVisible();
  expect(screen.queryByRole('alert')).toBeNull();
  expect(selected).toHaveAttribute('aria-current', 'page');
  expect(selected).toBeVisible();
  expect(calls).toEqual([
    '',
    '?cursor=' + latest.next_cursor,
    '?cursor=' + latest.next_cursor,
  ]);
  expect(writes).toHaveLength(0);
});

it('resolves a digest and trial on the older page without falling back to the newer trial', async () => {
  const { latest, prior } = splitHistory();
  mount({
    path:
      studyPath +
      '&study=trend-study&round=' +
      prior.studies[0].rounds[0].digest +
      '&trial=2#lab-feedback',
    data: { ...catalog(), scope: studyScope },
    studies: (url) => Response.json(url.search ? prior : latest),
  });
  expect(await screen.findByText(/请继续加载更早的轮次/)).toBeVisible();
  expect(screen.queryByText(/第二轮对照/)).toBeNull();
  fireEvent.click(screen.getByText('加载更早的研究轮次'));
  expect(
    await screen.findByRole('link', { name: /2. 对照组合/ }),
  ).toHaveAttribute('aria-current', 'page');
  expect(document.getElementById('lab-feedback')).toHaveFocus();
  expect(screen.getByText(/跟进第 2 轮/)).toBeVisible();
});

it('refuses a visible parent at the wrong number across a page gap', async () => {
  const { latest, prior } = splitHistory();
  latest.studies[0].rounds[0].number = 3;
  mount({
    path: studyPath,
    studies: (url) => Response.json(url.search ? prior : latest),
  });
  fireEvent.click(await screen.findByText('加载更早的研究轮次'));
  expect(await screen.findByRole('alert')).toHaveTextContent(
    '当前仅显示已核对的轮次',
  );
  expect(screen.queryByText(/回看第 1 轮/)).toBeNull();
});

it.each(['parent', 'expired'])(
  'requires a fresh first page after a conflicting %s continuation',
  async (mode) => {
    const { latest, prior } = splitHistory();
    if (mode === 'parent') prior.studies[0].rounds[0].digest = 'c'.repeat(64);
    const calls: string[] = [];
    mount({
      path: studyPath,
      data: { ...catalog(), scope: studyScope },
      studies: (url) => {
        calls.push(url.search);
        if (!url.search) return Response.json(latest);
        return mode === 'parent'
          ? Response.json(prior)
          : Response.json(
              { error: { code: 'conflict', message: 'private' } },
              { status: 409 },
            );
      },
    });
    fireEvent.click(await screen.findByText('加载更早的研究轮次'));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      '当前仅显示已核对的轮次',
    );
    expect(screen.queryByText('加载更早的研究轮次')).toBeNull();
    expect(screen.queryByText(/回看第 1 轮/)).toBeNull();
    expect(screen.getByRole('link', { name: /2. 第二轮对照/ })).toBeVisible();
    fireEvent.click(screen.getByText('刷新目录'));
    expect(await screen.findByText('加载更早的研究轮次')).toBeEnabled();
    expect(calls).toEqual(['', '?cursor=' + latest.next_cursor, '']);
  },
);

it.each([401, 403])(
  'withdraws every previously loaded round on a %i continuation',
  async (status) => {
    const { latest } = splitHistory();
    mount({
      path: studyPath,
      data: { ...catalog(), scope: studyScope },
      studies: (url) =>
        url.search
          ? Response.json(
              { error: { code: 'forbidden', message: 'private' } },
              { status },
            )
          : Response.json(latest),
    });
    expect(
      await screen.findByRole('link', { name: /2. 第二轮对照/ }),
    ).toBeVisible();
    fireEvent.click(screen.getByText('加载更早的研究轮次'));
    expect(await screen.findByRole('alert')).toHaveTextContent('会话已失效');
    expect(screen.queryByText(/第二轮对照/)).toBeNull();
    expect(screen.queryByText('版本目录')).toBeNull();
  },
);

function embedded(kind: string, id: string, version: string, evidence: object) {
  const digest =
    'sha256:' +
    createHash('sha256')
      .update(canonicalJson(evidence) + '\n')
      .digest('hex');
  return { kind, id, version, digest };
}

it('uses embedded lab definitions without committing to readiness, ranking or the latest trial', async () => {
  vi.stubGlobal('crypto', webcrypto);
  const data = catalog();
  const f = data.factors[0];
  f.object_ref = embedded('factor_definition', f.id, f.version, { ...f });
  const s = data.strategies[0];
  const { id, version, title, summary, config, factor_ids } = s;
  s.object_ref = embedded('strategy_template', id, version, {
    id,
    version,
    title,
    summary,
    config,
    factor_ids,
  });
  const { writes } = mount({
    data,
    path: labHref('factor:vol@2', f.object_ref),
  });
  expect(await screen.findByText('vol(20)')).toBeVisible();
  const target = screen.getByRole('link', { name: /在因子工作台核对/ });
  expect(target.getAttribute('href')).toContain(
    encodeURIComponent(f.object_ref.digest),
  );
  const peer = within(
    screen.getByRole('navigation', { name: '关联版本' }),
  ).getByRole('link', { name: /波动突破/ });
  expect(peer.getAttribute('href')).toContain(
    encodeURIComponent(s.object_ref.digest),
  );
  fireEvent.click(peer);
  expect(await screen.findByLabelText('入场阈值')).toBeVisible();
  expect(writes).toEqual([]);
});

it('rejects an embedded lab definition with the right version and a different digest', async () => {
  vi.stubGlobal('crypto', webcrypto);
  const data = catalog();
  const f = data.factors[0];
  f.object_ref = embedded('factor_definition', f.id, f.version, { ...f });
  mount({
    data,
    path: labHref('factor:vol@2', {
      ...f.object_ref,
      digest: 'sha256:' + '1'.repeat(64),
    }),
  });
  expect(await screen.findByText(/未找到链接中的精确版本/)).toBeVisible();
  expect(screen.queryByText('vol(20)')).toBeNull();
});

it('pins embedded study headers when following a historical round, preserving the separate round digest', async () => {
  vi.stubGlobal('crypto', webcrypto);
  const data = published();
  const { id, title, question, documents } = data.studies[0];
  const ref = embedded('study_run', id, '1', {
    id,
    title,
    question,
    documents,
  });
  Object.assign(data.studies[0], { object_ref: ref });
  mount({
    path: studyPath,
    data: { ...catalog(), scope: studyScope },
    studies: () => Response.json(data),
  });
  const previous = await screen.findByRole('link', { name: /回看第 1 轮/ });
  const href = new URL(previous.getAttribute('href')!, location.origin);
  expect(href.searchParams.get('ref_digest')).toBe(ref.digest);
  expect(href.searchParams.get('round')).toBe(data.studies[0].rounds[0].digest);
  fireEvent.click(previous);
  expect(await screen.findByText('高成本不稳定')).toBeVisible();
});

it('rejects a missing embedded header on a later study page and keeps the verified earlier response', async () => {
  vi.stubGlobal('crypto', webcrypto);
  const { latest, prior } = splitHistory();
  const { id, title, question, documents } = latest.studies[0];
  Object.assign(latest.studies[0], {
    object_ref: embedded('study_run', id, '1', {
      id,
      title,
      question,
      documents,
    }),
  });
  mount({
    path: studyPath,
    data: { ...catalog(), scope: studyScope },
    studies: (url) => Response.json(url.search ? prior : latest),
  });
  fireEvent.click(await screen.findByText('加载更早的研究轮次'));
  expect(await screen.findByRole('alert')).toHaveTextContent(
    '当前仅显示已核对的轮次',
  );
  expect(screen.queryByText(/回看第 1 轮/)).toBeNull();
  expect(screen.getByRole('link', { name: /2. 第二轮对照/ })).toBeVisible();
});

it('never chooses a default catalog record for a duplicated embedded digest parameter', async () => {
  mount({
    path:
      labHref('factor:vol@2') +
      '&ref_kind=factor_definition&ref_id=vol&ref_version=2&ref_digest=x&ref_digest=y',
  });
  expect(await screen.findByText(/未找到链接中的精确版本/)).toBeVisible();
  expect(screen.queryByText('vol(20)')).toBeNull();
});

it('shows only the linked source coverage ticket with exact scope and partial verification', async () => {
  const report = reviewReport();
  const ticket = report.transfers[0];
  report.transfers.push({ ...ticket, request: 'e'.repeat(64) });
  report.transfer_count = 2;
  Object.assign(ticket, {
    frequency: '1m',
    start_date: '2026-01-05',
    end_date: '2026-01-07',
    instrument_count: 1,
    source_coverage: [
      {
        source: 'databento',
        state: 'partial',
        required: 3,
        verified: 1,
        code: 'missing',
      },
    ],
  });
  const { writes } = mount({
    path: reviewsPath + '&transfer=' + ticket.request,
    feedback: () => Response.json(report),
  });
  const table = within(
    await screen.findByRole('region', { name: '行情来源进度明细' }),
  );
  expect(table.getByText('Databento')).toBeVisible();
  expect(table.getByText('部分核验')).toBeVisible();
  expect(screen.getByText(/按原请求编号复验，避免重复申请/)).toBeVisible();
  expect(
    screen.getByText(/分钟线 · 2026-01-05 至 2026-01-07 · 1 个标的/),
  ).toBeVisible();
  expect(screen.queryByText(/eeeeeeeeee/)).toBeNull();
  expect(writes).toHaveLength(0);
});

it('does not substitute a different source coverage ticket for missing or repeated references', async () => {
  const report = reviewReport();
  const id = report.transfers[0].request;
  mount({
    path: reviewsPath + '&transfer=' + id + '&transfer=' + id,
    feedback: () => Response.json(report),
  });
  expect(await screen.findByText(/未找到这项补采请求/)).toBeVisible();
  expect(screen.queryByText('已登记待补交易日')).toBeNull();
  expect(screen.getByText('观察期偏短')).toBeVisible();
});

it.each([true, false])(
  'requires the full linked plan digest on the chosen study round (matching %s)',
  async (matching) => {
    vi.stubGlobal('crypto', webcrypto);
    const ledger = published();
    const round = ledger.studies[0].rounds[0];
    ledger.studies[0].rounds = [round];
    const plan = '2'.repeat(64);
    const transfer = 'd'.repeat(64);
    Object.assign(round, {
      plan_digests: [plan],
      transfer_requests: [transfer],
    });
    const record = { ...round };
    Reflect.deleteProperty(record, 'digest');
    round.digest = createHash('sha256')
      .update(canonicalJson(JSON.parse(JSON.stringify(record))) + '\n')
      .digest('hex');
    const { writes } = mount({
      path:
        studyPath +
        '&study=trend-study&number=1&plan_digest=' +
        (matching ? plan : '3'.repeat(64)),
      data: { ...catalog(), scope: studyScope },
      studies: () => Response.json(ledger),
      feedback: () => Response.json(reviewReport()),
    });
    if (matching) {
      const links = within(
        await screen.findByRole('navigation', { name: '计划与补采请求' }),
      );
      const link = links.getByRole('link', { name: /研究计划 1/ });
      expect(link).toHaveAttribute(
        'href',
        '/strategies?library=studies&plan_digest=' + plan,
      );
      expect(link).toHaveAttribute('aria-current', 'location');
      const ticket = links.getByRole('link', { name: /行情补采 1/ });
      expect(ticket).toHaveAttribute(
        'href',
        reviewsPath + '&transfer=' + transfer,
      );
      fireEvent.click(ticket);
      expect(await screen.findByText('已登记待补交易日')).toBeVisible();
    } else {
      expect(await screen.findByText(/试验无法核对/)).toBeVisible();
      expect(screen.queryByText('高成本不稳定')).toBeNull();
    }
    expect(writes).toHaveLength(0);
  },
);

function projectedHistory() {
  const ledger = published();
  const study = ledger.studies[0];
  const base = study.rounds[0].trials[0];
  const sha = (value: unknown) =>
    createHash('sha256')
      .update(canonicalJson(value) + '\n')
      .digest('hex');
  const dates = Array.from({ length: 1488 }, (_, i) =>
    new Date(Date.UTC(2018, 0, i + 1)).toISOString().slice(0, 10),
  );
  const training = 1000,
    validation = 487;
  const validation_start = dates[training + 1];
  const end = dates[dates.length - 1];
  const data = {
    ...study.rounds[0].data,
    start: dates[0],
    end,
    validation_start,
    first_signal: dates[training],
    first_settlement: validation_start,
  };
  const groups = (count: number) =>
    base.horizon_groups.map((q, i) => ({
      ...q,
      count: Math.floor(count / 5) + (i < count % 5 ? 1 : 0),
      mean_return: q.mean_return ?? '0.001',
    }));
  const { id, title, question, documents } = study;
  Object.assign(study, {
    object_ref: embedded('study_run', id, '1', {
      id,
      title,
      question,
      documents,
    }),
  });
  const details = new Map<string, object>();
  let parent: string | null = null;
  for (const r of study.rounds) {
    const trials = Array.from({ length: 11 }, (_, i) => {
      const strategy_id = 'synth-' + r.number + '-' + (i + 1);
      const total_return = '0.' + r.number + (i + 1);
      const points = dates.map((date, j) => ({
        date,
        total_return: j ? total_return : '0',
        drawdown: '0',
        benchmark_return: j ? '0.000003' : '0',
      }));
      // Preserve both endpoints, the last training settlement and the first
      // validation settlement, including in the shorter preview.
      const curve = points.filter(
        (_, j) =>
          j % 2 === 0 ||
          j < 66 + 2 * (i % 2) ||
          j === training + 1 ||
          j === points.length - 1,
      );
      return {
        ...base,
        replayable: false,
        label: '合成方案 ' + r.number + '-' + (i + 1),
        result: {
          ...base.result,
          strategy_id,
          run_id: sha(strategy_id),
          training_periods: training,
          validation_periods: validation,
          validation_start,
          metrics: {
            ...base.result.metrics,
            total_return,
            annual_return: '0.' + '7'.repeat(318),
          },
          factors: [
            { ...base.result.factors[0], quintiles: groups(validation) },
          ],
        },
        horizon_groups: groups(validation - base.horizon_days + 1),
        segments: [{ ...base.segments[0], start: validation_start, end }],
        funnel: { ...base.funnel, periods: validation },
        curve,
        curve_digest: sha(points),
      };
    });
    const original = { ...r, parent, data, trials };
    const { digest: previous, ...record } = original;
    const digest = sha(record);
    expect(digest).not.toBe(previous);
    Object.assign(r, {
      ...record,
      digest,
      trials: trials.map((t) => ({
        ...t,
        curve: t.curve.map(({ date, total_return, drawdown }) => ({
          date,
          total_return,
          drawdown,
        })),
      })),
    });
    Object.assign(r, { projection_digest: sha(r) });
    for (const [trial, entry] of trials.entries()) {
      const detail = {
        schema: 'strategy-curve.v1',
        study: id,
        number: r.number,
        digest,
        trial,
        original_points: dates.length,
        validation_start,
        curve_digest: entry.curve_digest,
        label: entry.label,
        curve: dates.map((date, j) => ({
          date,
          total_return: j ? entry.result.metrics.total_return : '0',
          drawdown: '0',
        })),
      };
      details.set(digest + '@' + trial, {
        ...detail,
        projection_digest: sha(detail),
      });
    }
    parent = digest;
  }
  return { ledger, details };
}

it('selects the highest round number on one ascending projected page and follows independent archived trials', async () => {
  vi.stubGlobal('crypto', webcrypto);
  const { ledger, details } = projectedHistory();
  const studies = vi.fn(() => Response.json(ledger));
  const curve = vi.fn((url: URL) => {
    const q = url.searchParams;
    return Response.json(details.get(q.get('digest') + '@' + q.get('trial')));
  });
  const { writes } = mount({
    path: studyPath,
    data: { ...catalog(), scope: studyScope },
    studies,
    curve,
  });
  expect(await screen.findByText('synth-2-1 · v3')).toBeVisible();
  expect(screen.getByText(/原始 1488 点，当前展示 779 点/)).toBeVisible();
  expect(screen.getByText(/当前许可仅允许显示策略路径/)).toBeVisible();
  expect(screen.queryByText('买入持有基准')).toBeNull();
  expect(screen.queryByText('加载更早的研究轮次')).toBeNull();
  expect(screen.queryByText('载入参数并调试')).toBeNull();

  fireEvent.click(screen.getByRole('link', { name: /回看第 1 轮/ }));
  const chosen = await screen.findByRole('link', {
    name: /10\. 合成方案 1-10/,
  });
  const href = new URL(chosen.getAttribute('href')!, location.origin);
  expect(href.searchParams.get('round')).toBe(
    ledger.studies[0].rounds[0].digest,
  );
  expect(href.searchParams.get('trial')).toBe('10');
  fireEvent.click(chosen);
  expect(await screen.findByText('synth-1-10 · v3')).toBeVisible();
  expect(screen.getByText(/原始 1488 点，当前展示 780 点/)).toBeVisible();
  expect(screen.queryByText('synth-2-1 · v3')).toBeNull();
  expect(screen.queryByText('买入持有基准')).toBeNull();
  expect(studies).toHaveBeenCalledTimes(1);
  expect(curve).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText('读取曲线明细'));
  expect(
    await screen.findByText(/原始 1488 点，当前展示 1488 点/),
  ).toBeVisible();
  expect(curve).toHaveBeenCalledTimes(1);
  expect(Object.fromEntries(curve.mock.calls[0][0].searchParams)).toEqual({
    study: 'trend-study',
    number: '1',
    digest: ledger.studies[0].rounds[0].digest,
    trial: '9',
  });
  expect(screen.queryByText('买入持有基准')).toBeNull();
  fireEvent.click(screen.getByRole('link', { name: /跟进第 2 轮/ }));
  expect(
    await screen.findByText(/原始 1488 点，当前展示 779 点/),
  ).toBeVisible();
  expect(screen.queryByText(/原始 1488 点，当前展示 1488 点/)).toBeNull();
  expect(curve).toHaveBeenCalledTimes(1);
  expect(writes).toEqual([]);
});

it('keeps the complete chosen comparison beside the keyboard-accessible validation table', async () => {
  const ledger = published();
  const trials = ledger.studies[0].rounds[0].trials;
  const prefix = '同一说明'.repeat(23);
  trials[1].label = prefix + '甲';
  const third = structuredClone(trials[1]);
  third.label = prefix + '乙';
  third.result.validation_sharpe = '-0.45';
  third.result.validation_metrics.sharpe = '-0.45';
  trials.push(third);
  const { writes } = mount({
    path: studyPath,
    studies: () => Response.json(ledger),
  });
  fireEvent.click(await screen.findByText(/回看第 1 轮/));
  const menu = await screen.findByRole('combobox', { name: '选择对照' });
  const table = screen.getByRole('region', { name: '验证期对照明细' });
  expect(table).toHaveAttribute('tabindex', '0');
  expect(
    screen.getByText('变化 = 当前第 1 组 − 对照第 2 组「' + prefix + '甲」'),
  ).toBeVisible();
  fireEvent.change(menu, { target: { value: '2' } });
  expect(
    screen.getByText('变化 = 当前第 1 组 − 对照第 3 组「' + prefix + '乙」'),
  ).toBeVisible();
  expect(within(table).getByRole('row', { name: /夏普/ })).toHaveTextContent(
    /0\.45.*0\.7.*0\.25/,
  );
  expect(writes).toEqual([]);
});

function feedbackPartitions() {
  return {
    ...reviewReport().transfers[0],
    coverage_unit: 'partition',
    start_date: '2025-07-03',
    end_date: '2025-12-24',
    frequency: 'mixed',
    instrument_count: 3,
    required: 4,
    verified: 2,
    source_coverage: [
      {
        source: 'databento',
        required: 1,
        verified: 1,
        state: 'ready',
        code: 'verified',
      },
      {
        source: 'ibkr_reference',
        required: 1,
        verified: 1,
        state: 'ready',
        code: 'verified',
      },
      {
        source: 'thetadata',
        required: 2,
        verified: 0,
        state: 'pending',
        code: 'missing',
      },
    ],
  };
}

it('shows three verified source subtotals without treating partitions as distinct trading days', async () => {
  const ticket = feedbackPartitions();
  const { writes } = mount({
    path: reviewsPath + '&transfer=' + ticket.request,
    feedback: () => Response.json({ ...reviewReport(), transfers: [ticket] }),
  });
  const table = within(
    await screen.findByRole('region', { name: '行情来源进度明细' }),
  );
  expect(screen.getByText(/2 \/ 4 个核验项/)).toBeVisible();
  expect(
    screen.getByText(/混合频率 · 2025-07-03 至 2025-12-24 · 3 个标的/),
  ).toBeVisible();
  expect(screen.getByText(/同一交易日/)).toBeVisible();
  expect(screen.queryByText(/个交易日/)).toBeNull();
  for (const name of ['Databento', 'IBKR 参考数据', 'ThetaData'])
    expect(table.getByText(name)).toBeVisible();
  expect(table.getByRole('columnheader', { name: '状态及说明' })).toBeVisible();
  expect(table.getAllByText('已就绪')).toHaveLength(2);
  expect(
    table.getByRole('row', { name: /ThetaData.*等待中.*尚待补齐/ }),
  ).toBeVisible();
  expect(table.getByText('等待中')).toBeVisible();
  expect(writes).toHaveLength(0);
});

it.each([
  ['1d', '日线', 'thetadata', 1],
  ['event', '事件', 'thetadata', 1],
  ['1m', '分钟线', 'databento', 2],
] as const)(
  'reads %s progress for one source, including two products or instruments',
  async (frequency, caption, source, count) => {
    const ticket = {
      ...feedbackPartitions(),
      frequency,
      instrument_count: count,
      required: 2,
      verified: 2,
      start_date: '2025-12-24',
      code: 'verified',
      state: 'ready',
      source_coverage: [
        { source, required: 2, verified: 2, code: 'verified', state: 'ready' },
      ],
    };
    mount({
      path: reviewsPath,
      feedback: () => Response.json({ ...reviewReport(), transfers: [ticket] }),
    });
    expect(await screen.findByText('已发布')).toBeVisible();
    expect(screen.getByText('2 / 2 个核验项')).toBeVisible();
    expect(
      screen.getByText(new RegExp(caption + ' · 2025-12-24')),
    ).toBeVisible();
    expect(screen.queryByText(/个交易日/)).toBeNull();
    expect(screen.getByRole('progressbar')).toHaveAttribute('value', '2');
  },
);

it.each([
  ['not_entitled', '订阅未覆盖所需历史或合约'],
  ['cancelled', '需求已取消'],
  ['retry_exhausted', '供应商重试次数已用尽'],
])(
  'keeps a %s source visible while independent work continues',
  async (code, reason) => {
    const ticket = feedbackPartitions();
    ticket.verified = 1;
    Object.assign(ticket.source_coverage[1], {
      verified: 0,
      state: 'blocked',
      code,
    });
    mount({
      path: reviewsPath,
      feedback: () => Response.json({ ...reviewReport(), transfers: [ticket] }),
    });
    const panel = within(
      await screen.findByRole('region', { name: '行情来源进度明细' }),
    );
    expect(panel.getByText(reason)).toBeVisible();
    expect(panel.getByText('等待中')).toBeVisible();
    expect(panel.getByText('受阻')).toBeVisible();
    expect(screen.getByText('1 / 4 个核验项')).toBeVisible();
    expect(screen.getByText(/仍有来源受阻/)).toBeVisible();
  },
);

it.each([
  'unit',
  'missing',
  'subtotals',
  'required',
  'duplicate',
  'unknown',
  'empty',
  'state',
  'aggregate',
  'frequency',
  'unlisted',
  'omittedCode',
  'instrumentCount',
  'tooMany',
  'unmatched',
  'invalidEvent',
])('hides invalid market partition progress (%s)', async (kind) => {
  const ticket = feedbackPartitions();
  const rows = ticket.source_coverage;
  if (kind === 'unit') ticket.coverage_unit = 'days';
  if (kind === 'missing') Reflect.deleteProperty(ticket, 'coverage_unit');
  if (kind === 'subtotals') ticket.verified = 1;
  if (kind === 'required') rows[2].required = 3;
  if (kind === 'duplicate') rows[1].source = 'databento';
  if (kind === 'unknown') rows[1].source = 'drive_macro';
  if (kind === 'unlisted') rows[1].source = 'PRIVATE';
  if (kind === 'empty') ticket.source_coverage = [];
  if (kind === 'state') rows[2].state = 'partial';
  if (kind === 'aggregate') ticket.code = 'syncing';
  if (kind === 'frequency') ticket.frequency = '2h';
  if (kind === 'omittedCode') Reflect.deleteProperty(rows[2], 'code');
  if (kind === 'instrumentCount') ticket.instrument_count = 2;
  if (kind === 'tooMany') ticket.instrument_count = 5;
  if (kind === 'unmatched') rows[1].code = 'missing';
  if (kind === 'invalidEvent') ticket.frequency = 'event';
  mount({
    path: reviewsPath,
    feedback: () => Response.json({ ...reviewReport(), transfers: [ticket] }),
  });
  expect(await screen.findByText(/补采进度未能核验/)).toBeVisible();
  expect(screen.queryByRole('progressbar')).toBeNull();
  expect(screen.queryByText('PRIVATE')).toBeNull();
});
