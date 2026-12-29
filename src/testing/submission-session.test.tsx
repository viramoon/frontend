import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeAll, expect, it, vi } from 'vitest';
import { queryClient } from '../api';
import { AppRoutes } from '../app/routes/AppRoutes';
import { pendingRunKey } from '../features/research/useRunSubmission';

const storage = pendingRunKey + '.web';
const record = {
  key: 'synthetic-delayed-run',
  request: {
    datasetId: 'synthetic-only',
    start: '2000-01-03',
    end: '2000-01-04',
    revision: { id: 'SYN.TEST', version: 'v1', contentSha256: 'a'.repeat(64) },
  },
};
const missing = () =>
  Response.json({ error: { code: 'job_not_found' } }, { status: 404 });
const lookupButton = { name: '查询原提交' };
const retryButton = { name: '用原参数重试' };
let client: QueryClient;

beforeAll(async () => {
  await import('../app/routes/BacktestRoute');
  await import('../features/research/RunWorkbench');
});
afterEach(() => {
  cleanup();
  client.clear();
  sessionStorage.removeItem(storage);
  vi.unstubAllGlobals();
});

it.each([
  'lookup missing',
  'lookup found',
  'post success',
  'post rejected',
  'post timeout',
])(
  'isolates a previous session’s delayed %s even on the same strategy route',
  async (stage) => {
    sessionStorage.setItem(storage, JSON.stringify(record));
    client = new QueryClient({
      defaultOptions: queryClient.getDefaultOptions(),
    });
    let csrf = 'synthetic-csrf-a';
    let resolve!: (response: Response) => void;
    const delayed = new Promise<Response>((finish) => {
      resolve = finish;
    });
    const posts: (string | null)[] = [];
    const details: string[] = [];
    const lookups: (string | null)[] = [];
    const writing = stage.startsWith('post');
    vi.stubGlobal('fetch', async (request: Request) => {
      const url = new URL(request.url);
      if (url.origin !== location.origin) throw Error('Unexpected service');
      switch (url.pathname) {
        case '/api/v1/me/capabilities':
          return Response.json({
            subject: 'admin',
            products: ['strategy_research', 'backtest_submission'],
            csrf_token: csrf,
          });
        case '/api/v1/backtests/by-key':
          lookups.push(request.headers.get('Idempotency-Key'));
          if (lookups.length === 2 && !writing) return delayed;
          return missing();
        case '/api/v1/backtests':
          if (request.method === 'GET') return Response.json({ items: [] });
          posts.push(request.headers.get('X-CSRF-Token'));
          if (writing) return delayed;
          return Response.json({ id: 42 }, { status: 202 });
        case '/api/v1/backtests/42':
          details.push(url.pathname);
          return missing();
        default:
          throw Error('Unexpected request');
      }
    });
    render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={['/backtests?view=strategy']}>
          <AppRoutes />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    fireEvent.click(await screen.findByRole('button', lookupButton));
    fireEvent.click(await screen.findByRole('button', retryButton));
    await waitFor(() =>
      expect(writing ? posts.length : lookups.length).toBe(writing ? 1 : 2),
    );
    csrf = 'synthetic-csrf-b';
    await act(async () => {
      await client.invalidateQueries({ queryKey: ['u4-access'] });
    });
    const canRecover = !(
      (await screen.findByRole('button', lookupButton)) as HTMLButtonElement
    ).disabled;
    await act(async () => {
      switch (stage) {
        case 'lookup missing':
          resolve(missing());
          break;
        case 'post rejected':
          resolve(
            Response.json({ error: { code: 'no_data' } }, { status: 422 }),
          );
          break;
        case 'post timeout':
          resolve(
            Response.json(
              { error: { code: 'finance_timeout' } },
              { status: 504 },
            ),
          );
          break;
        default:
          resolve(Response.json({ id: 42 }, { status: writing ? 202 : 200 }));
      }
      await delayed;
    });
    expect(posts).toEqual(writing ? ['synthetic-csrf-a'] : []);
    expect(details).toEqual([]);
    expect(lookups).toEqual([record.key, record.key]);
    expect(JSON.parse(sessionStorage.getItem(storage) ?? 'null')).toEqual(
      record,
    );
    expect(canRecover).toBe(true);
    expect(screen.queryByRole('button', retryButton)).toBeNull();
    fireEvent.click(screen.getByRole('button', lookupButton));
    expect(await screen.findByRole('button', retryButton)).toBeEnabled();
    expect(lookups).toEqual([record.key, record.key, record.key]);
    expect(posts).toEqual(writing ? ['synthetic-csrf-a'] : []);
  },
);
