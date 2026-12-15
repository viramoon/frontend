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
import type {
  DateWindow,
  ResearchAdapter,
  RunRequest,
} from '../domain/research/adapter';
import { CloneRunSetup } from '../features/research/CloneRunSetup';
import { bundles } from '../features/research/fixtures/catalog';
import { monthlyReturns } from '../features/research/reviewMath';
import { useRunSubmission } from '../features/research/useRunSubmission';

const plan = bundles[0].plan;
const { id, version, contentSha256 } = plan.revision;
const source = { kind: 'registered', id, version };
const example = { start: '2000-02-01', end: '2000-03-01' };
const key = 'synthetic-window';
const dates = (start: string, end: string): DateWindow => ({ start, end });
let client: QueryClient | undefined;

function gateway(window: DateWindow) {
  const posted: { key: string | null; body: unknown }[] = [];
  const job = {
    id: 9,
    status: 'queued',
    request: {
      strategy: 'StrategyBundle',
      source,
      content_sha256: contentSha256,
      ...window,
    },
  };
  const fetch = vi.fn(async (request: Request) => {
    const url = new URL(request.url);
    if (url.origin !== location.origin) throw Error('Unexpected service');
    switch (url.pathname) {
      case '/api/v1/me/capabilities':
        return Response.json({
          subject: 'admin',
          products: ['backtest_submission'],
          csrf_token: 'synthetic-csrf',
        });
      case '/api/v1/backtests/9':
        return Response.json(job);
      case '/api/v1/backtests':
        if (request.method === 'GET') return Response.json({ items: [job] });
        posted.push({
          key: request.headers.get('Idempotency-Key'),
          body: await request.json(),
        });
        return Response.json({ id: 10 }, { status: 202 });
      default:
        throw Error('Unexpected request');
    }
  });
  vi.stubGlobal('fetch', fetch);
  return { posted, fetch };
}
afterEach(() => {
  cleanup();
  client?.clear();
  client = undefined;
  sessionStorage.clear();
  vi.unstubAllGlobals();
});

it.each([
  ['date fields', example, example],
  [
    'UTC instants',
    dates('2000-02-01T00:00:00Z', '2000-03-01T00:00:00Z'),
    example,
  ],
  [
    'leap-day offset',
    dates('2000-01-31T19:00:00-05:00', '2000-02-29T19:00:00-05:00'),
    example,
  ],
  [
    'half-hour zone',
    dates(
      '2000-02-01T05:30:00.000+05:30',
      '2000-03-01T00:00:00.000000000+00:00',
    ),
    example,
  ],
  [
    'first day',
    dates('1969-12-31T20:00:00-04:00', '1970-01-02T00:00:00Z'),
    dates('1970-01-01', '1970-01-02'),
  ],
  [
    'exclusive last boundary',
    dates('2100-12-31T00:00:00Z', '2101-01-01T08:00:00+08:00'),
    dates('2100-12-31', '2101-01-01'),
  ],
] as const)(
  'round-trips %s through the SDK list, detail, submission and same-key replay',
  async (_, input, expected) => {
    const { posted } = gateway(input);
    const job = await webResearch.run('9');
    expect(job?.request).toMatchObject(expected);
    expect((await webResearch.listRuns())[0].request).toMatchObject(expected);
    const request = job!.request;
    await webResearch.submit(request, key);
    await webResearch.submit({ ...request, ...input }, key);
    const expectedPost = {
      key,
      body: {
        strategy: 'StrategyBundle',
        source,
        start: expected.start + 'T00:00:00Z',
        end: expected.end + 'T00:00:00Z',
      },
    };
    expect(posted).toEqual([expectedPost, expectedPost]);
    expect(request).toMatchObject(expected);
  },
);

it.each([
  ['calendar overflow', '2000-02-30T00:00:00Z', '2000-03-04'],
  ['non-leap year', '2100-02-29', '2100-03-01'],
  ['missing zone', '2000-02-01T00:00:00', '2000-03-01'],
  ['non-midnight UTC', '2000-02-01T00:00:00-05:00', '2000-03-01'],
  ['nanosecond fraction', '2000-02-01T00:00:00.000000001Z', '2000-03-01'],
  ['invalid hour', '2000-02-01T24:00:00Z', '2000-03-01'],
  ['duplicate suffix', '2000-02-01T00:00:00ZT00:00:00Z', '2000-03-01'],
  ['malformed offset', '2000-02-01T00:00:00+24:00', '2000-03-01'],
  ['empty date', '', '2000-03-01'],
  ['equal UTC endpoints', '2000-01-31T19:00:00-05:00', '2000-02-01'],
  ['reversed window', '2000-02-02', '2000-02-01'],
  ['before supported range', '1969-12-31', '1970-01-01'],
  ['after supported range', '2100-12-31', '2101-01-02'],
])(
  'rejects %s before asking for credentials or submitting',
  async (_, start, end) => {
    const { fetch } = gateway(example);
    await expect(
      webResearch.submit(
        { start, end, revision: plan.revision, datasetId: plan.bars },
        key,
      ),
    ).rejects.toMatchObject({ code: 'invalid' });
    expect(fetch).not.toHaveBeenCalled();
    expect(
      monthlyReturns([{ session: '2000-02-29', value: '10' }], { start, end }),
    ).toEqual([]);
  },
);

it('uses the UTC half-open month boundaries for published returns', () => {
  const window = dates(
    '2000-01-31T19:00:00-05:00',
    '2000-03-31T19:00:00-05:00',
  );
  expect(
    monthlyReturns(
      [
        { session: '2000-02-29', value: '10' },
        { session: '2000-03-31', value: '11' },
      ],
      window,
    ),
  ).toEqual([
    { month: '2000-02', value: null, reason: '缺少可用的上月月末净值' },
    { month: '2000-03', value: '10.00000000' },
  ]);
});

async function clone(window: DateWindow) {
  const { posted } = gateway(window);
  const original = await webResearch.run('9');
  const adapter: ResearchAdapter = {
    ...webResearch,
    compile: async () => ({ kind: 'compiled', plan }),
  };
  const accepted = vi.fn();
  function Screen({ request }: { request: RunRequest }) {
    const submission = useRunSubmission(adapter, accepted);
    return (
      <CloneRunSetup
        request={request}
        submission={submission}
        adapter={adapter}
      />
    );
  }
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <Screen request={original!.request} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  fireEvent.click(screen.getByRole('button', { name: '复制参数并调整' }));
  return {
    posted,
    accepted,
    start: await screen.findByLabelText('开始日（UTC）'),
    end: screen.getByLabelText('结束日（UTC，不含）'),
    submit: screen.getByRole('button', { name: '提交配置回测' }),
  };
}
it('loads a real UTC request into date inputs, allows edits and only posts on confirmation', async () => {
  const { start, end, submit, posted, accepted } = await clone(
    dates('2000-01-31T19:00:00-05:00', '2000-03-01T00:00:00Z'),
  );
  expect(start).toHaveValue(example.start);
  expect(end).toHaveValue(example.end);
  expect(posted).toEqual([]);
  fireEvent.change(start, { target: { value: '2000-02-29' } });
  fireEvent.click(submit);
  await waitFor(() => expect(accepted).toHaveBeenCalledWith('10'));
  expect(posted).toHaveLength(1);
  expect(posted[0].body).toEqual({
    strategy: 'StrategyBundle',
    source,
    start: '2000-02-29T00:00:00Z',
    end: '2000-03-01T00:00:00Z',
  });
});
it('keeps invalid source dates visible as a problem until both endpoints are corrected', async () => {
  const { start, end, submit, posted } = await clone(
    dates('2000-02-30T00:00:00Z', '2000-03-01T00:00:00Z'),
  );
  expect(screen.getByRole('alert')).toHaveTextContent('原作业时间窗无效');
  expect(submit).toBeDisabled();
  fireEvent.submit(submit.closest('form')!);
  expect(posted).toEqual([]);
  fireEvent.change(start, { target: { value: example.start } });
  fireEvent.change(end, { target: { value: example.end } });
  expect(submit).toBeEnabled();
  expect(screen.queryByRole('alert')).toBeNull();
});
