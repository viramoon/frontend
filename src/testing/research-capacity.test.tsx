import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { ResearchCapacityPanel } from '../features/research/ResearchCapacityPanel';

function snapshot() {
  return {
    state: 'current',
    observed_at: new Date().toISOString(),
    dispatcher: {
      status: 'running',
      active_colab_sessions: 1,
      max_colab_sessions: 3,
      remaining_daily_cu: '87.5000000000000001',
      low_cu_alert: false,
      available_tiers: ['L4', 'A100'],
      reaped_orphans: 2,
      online_research_nodes: 1,
    },
    nodes: [
      {
        node_id: 'synthetic-node',
        state: 'ready_idle',
        gpu_tier: 'L4',
        gpu_model: 'NVIDIA L4',
        vram_mb: 24576,
        free_vram_mb: 20480,
        verification_mode: 'hardware_verified',
        verified_at: new Date().toISOString(),
      },
    ],
  };
}

function mount(...responses: Response[]) {
  const calls: string[] = [];
  vi.stubGlobal('fetch', async (request: Request) => {
    calls.push(request.method + ' ' + request.url);
    return responses.shift() ?? Response.json({}, { status: 500 });
  });
  const client = new QueryClient();
  render(
    <QueryClientProvider client={client}>
      <ResearchCapacityPanel />
    </QueryClientProvider>,
  );
  return calls;
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it.each([401, 403, 503])(
  'removes prior readings on a %i refresh',
  async (status) => {
    const calls = mount(
      Response.json(snapshot()),
      Response.json({ error: 'private error' }, { status }),
    );
    expect(await screen.findByText('synthetic-node')).toBeVisible();
    expect(screen.getByText('87.5000000000000001')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: '刷新算力' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      status === 503 ? '读取失败' : '无权读取',
    );
    expect(
      screen.queryByText(/synthetic-node|L4|运行中|87\.5|private error/),
    ).toBeNull();
    expect(calls).toEqual(
      Array(2).fill('GET ' + location.origin + '/api/v1/research/capacity'),
    );
  },
);

it('shows policy tiers separately from any actual GPU inventory', async () => {
  const empty = snapshot();
  empty.dispatcher.available_tiers = [];
  empty.nodes = [];
  mount(Response.json(snapshot()), Response.json(empty));
  const tiers = await screen.findByText('策略允许申请的 GPU 档位');
  expect(tiers.nextElementSibling).toHaveTextContent('L4 / A100');
  expect(screen.getByText(/Colab 实时库存未知/)).toBeVisible();
  expect(screen.getByText('空闲就绪')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: '刷新算力' }));
  expect(await screen.findByText('未列出可申请档位')).toBeVisible();
  expect(screen.getByText(/快照未附节点明细/)).toBeVisible();
  expect(screen.queryByText(/可用 GPU 档位|没有已登记/)).toBeNull();
});

it('keeps a node-only snapshot without inventing a Colab limit or a grant', async () => {
  const nodeOnly = {
    ...snapshot(),
    dispatcher: {
      status: 'unconfigured',
      active_colab_sessions: 0,
      max_colab_sessions: 0,
      available_tiers: [],
      low_cu_alert: false,
      reaped_orphans: 0,
      online_research_nodes: 1,
    },
  };
  mount(Response.json(nodeOnly));
  expect(await screen.findByText('synthetic-node')).toBeVisible();
  expect(screen.getByText(/调度器未配置或未提供快照/)).toBeVisible();
  expect(screen.queryByText(/0 \/ 0|登记算力池|剩余日算力/)).toBeNull();
});

it.each([
  ['stale', new Date().toISOString(), '算力快照已过期'],
  ['current', new Date(Date.now() - 301000).toISOString(), '算力快照已过期'],
  ['current', '2099-01-01T00:00:00Z', '观测时间缺失或异常'],
  ['current', null, '观测时间缺失或异常'],
  ['current', 'bad time', '观测时间缺失或异常'],
] as const)(
  'downgrades %s with observation %s',
  async (state, observed_at, warning) => {
    mount(Response.json({ ...snapshot(), state, observed_at }));
    expect(await screen.findByRole('alert')).toHaveTextContent(warning);
    expect(screen.getByText('synthetic-node')).toBeVisible();
    expect(screen.queryByText(/空闲就绪|MiB 可用|运行中/)).toBeNull();
    expect(screen.getByText('87.5000000000000001')).toBeVisible();
    expect(screen.getByText('上次记录的在线节点')).toBeVisible();
    expect(screen.getByText('上次记录的 GPU 档位')).toBeVisible();
  },
);
