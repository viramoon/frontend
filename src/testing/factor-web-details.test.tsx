import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { webResearch } from '../api/researchWeb';
import { type Factor } from '../domain/research/adapter';
import { factorSeries } from '../domain/research/factorSeries';
import { FactorScreener } from '../features/research/FactorScreener';

const selected: Factor = {
  id: 'alpha.demo',
  version: '1.0.0',
  title: '合成因子',
  definition: '合成排序',
  dataVersion: '1',
  availability: 'close',
  warmupSessions: 1,
  state: 'research',
};
const stamp = '2026-01-05T10:00:00Z';
const precise = '0.' + '1'.repeat(32);
const cursor = '1@alpha/demo@1.0.0@factor_definition';
function item(panel = false, universe?: string, size = 1) {
  return {
    rank: 1,
    title: panel ? '对照截面' : '示例定义',
    object_ref: {
      kind: panel ? 'factor_panel' : 'factor_definition',
      id: 'alpha/demo',
      version: selected.version,
      digest: 'sha256:' + (panel ? 'a' : 'b').repeat(64),
    },
    study_digest: 'c'.repeat(64),
    access: { display_allowed: true, revoked: false },
    review_state: 'candidate',
    tradable: false,
    rank_ic: '0.04',
    icir: '0.2',
    net_return: '-0.002',
    turnover: '0.1',
    dataset_window: {
      as_of: stamp,
      start: '2025-01-01',
      end: '2025-12-31',
      bar_frequency: '1d',
    },
    applicability_bounds: {
      asset_scope: ['demo'],
      horizon_bars: 7,
      universe_id: 'one',
    },
    universes: (universe ? [universe] : ['one', 'two']).map((id) => ({
      id,
      label: '合成池 ' + id,
      traded_value_currency: 'USD',
      rows: Array.from({ length: universe ? size : 0 }, (_, i) => ({
        instrument: (panel ? 'PANEL' : 'DEMO') + i,
        rank: i + 1,
        value: precise,
        freshness: 'fresh',
      })),
      histogram_bins: universe
        ? Array.from({ length: 32 }, (_, i) => ({
            lower: String(i),
            upper: String(i + 1),
            count: i === 0 ? 523 : 0,
          }))
        : undefined,
    })),
  };
}
function page(
  items: ReturnType<typeof item>[],
  next_cursor: string | null = null,
) {
  return Response.json({
    schema_version: 1,
    as_of: stamp,
    freshness: 'fresh',
    items,
    next_cursor,
  });
}
function setup(handler: (url: URL) => Response) {
  const calls: URL[] = [];
  vi.stubGlobal('fetch', async (request: Request) => {
    expect(request.method).toBe('GET');
    expect(request.cache).toBe('no-store');
    const url = new URL(request.url);
    calls.push(url);
    return handler(url);
  });
  return calls;
}
const clients: QueryClient[] = [];
function mount() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  clients.push(client);
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <FactorScreener
          adapter={webResearch}
          factors={[selected]}
          selected={selected}
          choose={vi.fn()}
        />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return client;
}
afterEach(() => {
  cleanup();
  clients.splice(0).forEach((client) => client.clear());
  vi.unstubAllGlobals();
});

it('keeps tied kinds through a short page and requests only the chosen published universe, never the catalog alias', async () => {
  const calls = setup((url) => {
    expect(url.pathname).toBe('/api/v1/factors/screener');
    const { searchParams: q } = url;
    const universe = q.get('universe') ?? undefined;
    return q.has('after')
      ? page([item(true, universe)])
      : page([item(false, universe)], cursor);
  });
  mount();
  const button = await screen.findByText('读取标的明细');
  expect(screen.getByText('对照截面')).toBeVisible();
  expect(screen.getByText('示例定义')).toBeVisible();
  expect(calls).toHaveLength(2);
  expect(calls[1].searchParams.get('after')).toBe(cursor);
  expect(screen.queryByText('此标的池的已发布截面没有排行记录。')).toBeNull();
  fireEvent.change(screen.getByLabelText('标的池'), {
    target: { value: 'two' },
  });
  fireEvent.click(button);
  expect(await screen.findByText(precise)).toBeVisible();
  expect(screen.queryByText('PANEL0')).toBeNull();
  expect(calls).toHaveLength(4);
  for (const [i, url] of calls.slice(2).entries()) {
    expect(Object.fromEntries(url.searchParams)).toEqual({
      factor_id: 'alpha/demo',
      version: '1.0.0',
      universe: 'two',
      limit: '100',
      ...(i ? { after: cursor } : {}),
    });
  }
  fireEvent.click(screen.getByText('全截面分布（筛选前）'));
  const bins = screen.getByRole('region', { name: '合成池 two全截面分布' });
  expect(bins).toHaveAttribute('data-sample-count', '523');
  expect(bins).toHaveAttribute('data-bin-count', '32');
  fireEvent.change(screen.getByLabelText('标的池'), {
    target: { value: 'one' },
  });
  expect(screen.queryByText(precise)).toBeNull();
  expect(screen.queryByText('全截面分布（筛选前）')).toBeNull();
  expect(calls).toHaveLength(4);
});

it.each(['digest', 'count', 'precision', 'denied'] as const)(
  'does not expose an invalid %s detail',
  async (mode) => {
    const calls = setup((url) => {
      if (!url.searchParams.has('universe')) return page([item()]);
      const detail = item(false, 'one', 512);
      if (mode === 'digest')
        detail.object_ref.digest = 'sha256:' + 'f'.repeat(64);
      if (mode === 'count') detail.universes[0].histogram_bins![0].count = 511;
      if (mode === 'precision') detail.universes[0].rows[511].value += '1';
      if (mode === 'denied') detail.access.revoked = true;
      return page([detail]);
    });
    const client = mount();
    fireEvent.click(await screen.findByText('读取标的明细'));
    const alert = await screen.findByRole('alert');
    expect(screen.queryByText(precise)).toBeNull();
    if (mode === 'denied') {
      expect(alert).toHaveTextContent('已撤下先前内容');
      expect(screen.queryByText('示例定义')).toBeNull();
      await waitFor(() =>
        expect(
          JSON.stringify(
            client
              .getQueryCache()
              .getAll()
              .map((q) => q.state.data),
          ),
        ).not.toContain('示例定义'),
      );
    } else {
      expect(alert).toHaveTextContent('无法核对该标的池');
      expect(screen.getByText('示例定义')).toBeVisible();
    }
    expect(calls).toHaveLength(2);
  },
);

it('keeps 512 distinct ranked values separate from the 523-observation distribution', async () => {
  setup((url) =>
    page([item(false, url.searchParams.get('universe') ?? undefined, 512)]),
  );
  const signal = new AbortController().signal;
  const summary = await webResearch.factorScreener!(selected, signal);
  const result = await webResearch.factorUniverse!(
    summary!.publication!,
    summary!.universes[0],
    signal,
  );
  expect(result?.rows).toHaveLength(512);
  expect(result?.rows.at(-1)?.value).toBe(precise);
  expect(result?.histogramBins?.[0].count).toBe(523);
});

it('reads 4 IC horizons and 5 quantiles per window without truncating the 34th fractional place or publishing holdout series', async () => {
  const dates = Array.from({ length: 1500 }, (_, i) =>
    new Date(Date.UTC(2020, 0, i + 1)).toISOString().slice(0, 10),
  );
  const ic = precise + '29';
  const axes = [2, 7, 13, 37];
  const groups = [1, 2, 3, 4, 5];
  const bounds = { start: dates[0], end: dates.at(-1), phase: 'validation' };
  const window = {
    window: bounds,
    ic: Object.fromEntries(axes.map((n) => [n, { count: 1500, mean: ic }])),
    rolling_ic_series: dates.flatMap((date) =>
      axes.map((horizon) => ({ date, horizon, ic })),
    ),
    quantile_equity_series: dates.flatMap((date) =>
      groups.map((quantile) => ({ date, quantile, equity: '1.000' })),
    ),
    quantiles: groups.map(() => ({ periods: 1500 })),
    benchmark: {},
    series_truncated: true,
  };
  const row = {
    factor_id: selected.id,
    version: selected.version,
    data_version: 'dev',
    evaluation_id: 'trial-a',
    peer_factors: [],
    cost_bps: '1',
    quantile_count: 5,
    windows: [window],
  };
  setup(() =>
    Response.json({ items: [row], next_cursor: 'continuation', as_of: stamp }),
  );
  const result = await webResearch.listFactorEvaluations!(selected);
  expect(result.nextCursor).toBe('continuation');
  const report = result.items[0].report!;
  const series = factorSeries(report.windows[0]);
  expect(series?.ic.axes).toEqual(axes.map((n) => [n, 1500]));
  expect(series?.equity.axes).toEqual(groups.map((n) => [n, 1500]));
  expect(series?.ic.rows[1499].values[37]).toBe(ic);
  bounds.phase = 'out_of_sample';
  await expect(webResearch.listFactorEvaluations!(selected)).rejects.toThrow();
});

it('opens a separately published ranking with no definition list, selecting a panel by its exact four fields', async () => {
  const calls = setup((url) => {
    const scope = url.searchParams.get('universe') ?? undefined;
    return page([item(false, scope), item(true, scope)]);
  });
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  clients.push(client);
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <FactorScreener
          adapter={webResearch}
          factors={[]}
          publication={null}
          choose={vi.fn()}
        />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  const picker = await screen.findByLabelText('已发布排行版本');
  expect(picker).toHaveValue('0');
  fireEvent.change(picker, { target: { value: '1' } });
  expect(await screen.findByLabelText('已发布排行版本')).toHaveValue('1');
  fireEvent.click(await screen.findByText('读取标的明细'));
  expect(await screen.findByText('PANEL0')).toBeVisible();
  expect(screen.queryByText('DEMO0')).toBeNull();
  expect(calls.filter((u) => u.searchParams.has('factor_id'))).toHaveLength(1);
  const stale = {
    ...item(true).object_ref,
    digest: 'sha256:' + 'd'.repeat(64),
  };
  expect(
    await webResearch.factorScreener!(stale, new AbortController().signal),
  ).toBeNull();
});

it.each(['catalog', 'evaluation'] as const)(
  'stops a cancelled %s read before the next private request',
  async (target) => {
    const cancelled = new AbortController();
    const calls = setup(() => {
      cancelled.abort();
      return Response.json({
        items: [
          {
            factor_id: selected.id,
            version: selected.version,
            evaluation_id: 'round',
            data_version: 'dev',
          },
        ],
        next_cursor: 'later',
      });
    });
    const result =
      target === 'catalog'
        ? webResearch.listFactors(cancelled.signal)
        : webResearch.factorReport(selected, cancelled.signal);
    await expect(result).rejects.toMatchObject({ name: 'AbortError' });
    expect(calls).toHaveLength(1);
  },
);
