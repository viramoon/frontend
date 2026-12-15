import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { Backtests } from '../features/backtest/Backtests';
import { RunSetup } from '../features/research/RunSetup';
import { PendingSubmission } from '../features/research/ResearchStates';
import { bundles } from '../features/research/fixtures/catalog';
import {
  act,
  cleanup,
  renderHook,
  waitFor,
  fireEvent,
  render,
  screen,
} from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type { JobRequest } from '../api';
import { webResearch } from '../api/researchWeb';
import { useSubmission } from '../features/backtest/useSubmission';
import {
  pendingRunKey,
  useRunSubmission,
} from '../features/research/useRunSubmission';

const historicalRequest: JobRequest = {
  strategy: 'SmaCrossover',
  instrument: 'SYN.TEST',
  start: '2000-01-01T00:00:00Z',
  end: '2000-03-01T00:00:00Z',
  params: { fast_period: 5, slow_period: 20, shares: 10 },
};
const configuredRequest = {
  revision: {
    id: 'synthetic.one',
    version: '1.0.0',
    contentSha256: 'a'.repeat(64),
  },
  datasetId: 'synthetic-bars',
  start: '2000-01-01',
  end: '2000-03-01',
};
const token = 'temporary-submission-secret';
const fail = (status: number, code: string) =>
  Response.json({ error: { code } }, { status });
const missing = () => fail(404, 'job_not_found');
const unknown = () => fail(504, 'finance_timeout');
const refused = () => fail(422, 'no_data');
const success = () =>
  new Response('{"id":9007199254740999}', {
    status: 202,
    headers: { 'Content-Type': 'application/json' },
  });

function deferred() {
  let resolve!: (response: Response) => void;
  const pending = new Promise<Response>((finish) => {
    resolve = finish;
  });
  return { resolve, pending };
}

type Reply = () => Response | Promise<Response>;
function gateway(post: Reply, lookup: Reply) {
  const calls: { method: string; key: string | null; body: string }[] = [];
  vi.stubGlobal('fetch', async (request: Request) => {
    const url = new URL(request.url);
    if (url.origin !== location.origin) throw Error('Unexpected service');
    if (url.pathname === '/api/v1/me/capabilities')
      return Response.json({
        subject: 'admin',
        products: ['strategy_research', 'backtest_submission'],
        csrf_token: 'synthetic-csrf',
      });
    if (url.pathname === '/api/v1/backtests/datasets')
      return Response.json({
        items: [
          {
            instrument: historicalRequest.instrument,
            first_session: '2000-01-01',
            last_session: '2000-03-01',
            source: 'synthetic',
            data_kind: 'fixture',
          },
        ],
      });
    if (url.pathname === '/api/v1/backtests' && request.method === 'GET')
      return Response.json({ items: [] });
    const { method } = request;
    const key = request.headers.get('Idempotency-Key');
    calls.push({ method, key, body: await request.text() });
    if (method === 'POST' && url.pathname === '/api/v1/backtests')
      return post();
    if (method === 'GET' && url.pathname === '/api/v1/backtests/by-key')
      return lookup();
    throw Error('Unexpected request');
  });
  return calls;
}

afterEach(() => {
  cleanup();
  sessionStorage.clear();
  vi.unstubAllGlobals();
});

for (const kind of ['historical', 'configured'] as const) {
  const historical = kind === 'historical';
  const storage = historical
    ? 'fertile.pending-backtest'
    : pendingRunKey + '.web';
  const saved = () => JSON.parse(sessionStorage.getItem(storage) ?? 'null');
  function mount(accepted = vi.fn()) {
    return renderHook(
      (view: string) => {
        if (historical) {
          const state = useSubmission(accepted, view);
          return {
            ...state,
            missing: state.absent,
            create: () => state.create(historicalRequest, token),
            recover: (retry = false) => state.recover(token, retry),
          };
        }
        const state = useRunSubmission(webResearch, accepted, view);
        return {
          ...state,
          create: () => state.create(configuredRequest),
          recover: (retry = false) => state.recover(retry),
        };
      },
      { initialProps: 'initial' },
    );
  }

  it.each([
    ['accepted', success],
    ['rejected', refused],
    ['unknown', unknown],
  ] as const)(
    kind +
      ' ignores a late %s response after another view confirms A and starts B',
    async (_, reply) => {
      const a = deferred(),
        b = deferred();
      let writes = 0;
      const calls = gateway(
        () => (++writes === 1 ? a.pending : b.pending),
        success,
      );
      const acceptedOld = vi.fn(),
        acceptedNew = vi.fn();
      const old = mount(acceptedOld);
      let first: Promise<void> | undefined;
      await act(async () => {
        first = old.result.current.create();
      });
      await waitFor(() => expect(writes).toBe(1));
      const oldKey = saved().key;
      old.unmount();
      const next = mount(acceptedNew);
      await act(async () => {
        await next.result.current.recover();
      });
      expect(acceptedNew).toHaveBeenCalledWith('9007199254740999');
      let second: Promise<void> | undefined;
      await act(async () => {
        second = next.result.current.create();
      });
      await waitFor(() => expect(writes).toBe(2));
      const newItem = saved();
      expect(newItem.key).not.toBe(oldKey);
      await act(async () => {
        a.resolve(reply());
        await first;
      });
      expect(acceptedOld).not.toHaveBeenCalled();
      expect(saved()).toEqual(newItem);
      expect(calls.map((c) => c.method)).toEqual(['POST', 'GET', 'POST']);
      await act(async () => {
        b.resolve(success());
        await second;
      });
      expect(saved()).toBeNull();
    },
  );

  it(
    kind +
      ' does not leave a newly visited route on a late response and restores the original key',
    async () => {
      const response = deferred();
      const calls = gateway(() => response.pending, success);
      const accepted = vi.fn();
      const view = mount(accepted);
      let pending: Promise<void> | undefined;
      await act(async () => {
        pending = view.result.current.create();
      });
      await waitFor(() => expect(calls).toHaveLength(1));
      const original = saved();
      view.rerender('another');
      await act(async () => {
        response.resolve(success());
        await pending;
      });
      expect(accepted).not.toHaveBeenCalled();
      expect(saved()).toEqual(original);
      expect(view.result.current.busy).toBe(false);
      await act(async () => {
        await view.result.current.recover();
      });
      expect(accepted).toHaveBeenCalledWith('9007199254740999');
    },
  );

  it(
    kind +
      ' retains a different pending key on stale lookup and never retries it with the old credentials',
    async () => {
      const delayed = deferred();
      let reads = 0;
      const calls = gateway(unknown, () =>
        ++reads === 1 ? missing() : delayed.pending,
      );
      const view = mount();
      await act(async () => {
        await view.result.current.create();
      });
      let retry: Promise<void> | undefined;
      await act(async () => {
        retry = view.result.current.recover(true);
      });
      await waitFor(() => expect(reads).toBe(2));
      const replacement = { ...saved(), key: 'another-job-key' };
      sessionStorage.setItem(storage, JSON.stringify(replacement));
      await act(async () => {
        delayed.resolve(missing());
        await retry;
      });
      expect(calls.filter((c) => c.method === 'POST')).toHaveLength(1);
      expect(saved()).toEqual(replacement);
      expect(view.result.current.pending?.key).toBe(replacement.key);
    },
  );

  it(
    kind +
      ' prevents another mounted form overwriting an outstanding key and coalesces simultaneous retries',
    async () => {
      const held = deferred();
      let writes = 0;
      const calls = gateway(
        () => (++writes === 1 ? unknown() : held.pending),
        missing,
      );
      const first = mount(),
        second = mount();
      await act(async () => {
        await first.result.current.create();
      });
      const original = saved();
      let other: Promise<void> | undefined;
      await act(async () => {
        other = second.result.current.create();
      });
      expect(writes).toBe(1);
      await other;
      expect(second.result.current.pending?.key).toBe(original.key);
      await act(async () => {
        await second.result.current.recover();
      });
      let a: Promise<void> | undefined, b: Promise<void> | undefined;
      await act(async () => {
        a = first.result.current.recover(true);
        b = second.result.current.recover(true);
      });
      await waitFor(() => expect(writes).toBe(2));
      await act(async () => {
        held.resolve(success());
        await Promise.all([a, b]);
      });
      const posts = calls.filter((c) => c.method === 'POST');
      expect(posts).toHaveLength(2);
      expect(posts[0]).toEqual(posts[1]);
      expect(new Set(calls.map((c) => c.key))).toEqual(new Set([original.key]));
    },
  );

  it.each([401, 403, 404, 409, 413, 422, 429])(
    kind + ' allows editing after an explicit initial HTTP %i refusal',
    async (status) => {
      const calls = gateway(
        () => fail(status, 'finance_request_rejected'),
        missing,
      );
      const view = mount();
      await act(async () => {
        await view.result.current.create();
      });
      expect(view.result.current.notice).not.toBe('');
      expect(view.result.current.pending).toBeNull();
      expect(saved()).toBeNull();
      expect(calls.map((c) => c.method)).toEqual(['POST']);
    },
  );

  it.each([
    ['timeout', unknown],
    ['misleading business code', () => fail(502, 'no_data')],
    ['upstream unavailable', () => fail(503, 'finance_contract_pending')],
    ['missing id', () => Response.json({}, { status: 202 })],
    ['invalid id', () => Response.json({ id: '0' }, { status: 202 })],
    [
      'interrupted request',
      () => {
        throw new TypeError('offline');
      },
    ],
  ] as const)(
    kind + ' preserves the key on an uncertain %s and an unrelated 404',
    async (_, reply) => {
      const calls = gateway(reply, () => fail(404, 'route_not_found'));
      const accepted = vi.fn();
      const view = mount(accepted);
      await act(async () => {
        await view.result.current.create();
      });
      expect(accepted).not.toHaveBeenCalled();
      expect(view.result.current.pending?.key).toBeTruthy();
      expect(view.result.current.missing).toBe(false);
      expect(saved().key).toBe(calls[0].key);
      expect(JSON.stringify(saved())).not.toContain(token);
      expect(JSON.stringify(saved())).not.toContain('synthetic-csrf');
      expect(calls.map((c) => c.method)).toEqual(['POST', 'GET']);
    },
  );

  it.each(['missing', 'found', 'unavailable'] as const)(
    kind +
      ' checks a rejected retry against the initial key before release (%s)',
    async (outcome) => {
      let writes = 0,
        reads = 0;
      const calls = gateway(
        () => (++writes === 1 ? unknown() : refused()),
        () => {
          if (++reads !== 3 || outcome === 'missing') return missing();
          return outcome === 'found'
            ? success()
            : fail(503, 'finance_unavailable');
        },
      );
      const accepted = vi.fn();
      const view = mount(accepted);
      await act(async () => {
        await view.result.current.create();
      });
      const key = saved().key;
      expect(view.result.current.missing).toBe(true);
      await act(async () => {
        await view.result.current.recover(true);
      });
      expect(calls.map((c) => c.method)).toEqual([
        'POST',
        'GET',
        'GET',
        'POST',
        'GET',
      ]);
      expect(new Set(calls.map((c) => c.key))).toEqual(new Set([key]));
      expect(calls[0].body).toBe(calls[3].body);
      expect(view.result.current.missing).toBe(false);
      if (outcome === 'found')
        expect(accepted).toHaveBeenCalledWith('9007199254740999');
      else expect(accepted).not.toHaveBeenCalled();
      if (outcome === 'unavailable') {
        expect(saved().key).toBe(key);
        view.unmount();
        const next = mount();
        await act(async () => {
          await next.result.current.recover();
        });
        expect(next.result.current.pending).toBeNull();
        expect(writes).toBe(2);
      } else expect(view.result.current.pending).toBeNull();
      expect(saved()).toBeNull();
    },
  );

  it(
    kind +
      ' does not retry automatically or clear a key for a malformed lookup result',
    async () => {
      const calls = gateway(unknown, () => Response.json({}));
      const accepted = vi.fn();
      const view = mount(accepted);
      await act(async () => {
        await view.result.current.create();
      });
      expect(accepted).not.toHaveBeenCalled();
      expect(view.result.current.missing).toBe(false);
      expect(view.result.current.pending?.key).toBe(calls[0].key);
      expect(saved().key).toBe(calls[0].key);
      expect(calls).toHaveLength(2);
    },
  );
  it(
    kind + ' does not accept the ID of another request after a key conflict',
    async () => {
      let writes = 0;
      let reads = 0;
      const calls = gateway(
        () => (++writes === 1 ? unknown() : fail(409, 'key_conflict')),
        () => (++reads === 3 ? success() : missing()),
      );
      const accepted = vi.fn();
      const view = mount(accepted);
      await act(async () => {
        await view.result.current.create();
      });
      await act(async () => {
        await view.result.current.recover(true);
      });
      expect(calls.map((c) => c.method)).toEqual([
        'POST',
        'GET',
        'GET',
        'POST',
      ]);
      expect(accepted).not.toHaveBeenCalled();
      expect(view.result.current.notice).toContain('已关联其他参数');
      expect(saved()).toBeNull();
    },
  );

  it(
    kind + ' preserves unreadable storage instead of generating a new key',
    async () => {
      sessionStorage.setItem(storage, 'incomplete');
      const calls = gateway(success, missing);
      const view = mount();
      await act(async () => {
        await view.result.current.create();
      });
      expect(calls).toEqual([]);
      expect(sessionStorage.getItem(storage)).toBe('incomplete');
      expect(view.result.current.notice).toContain('会话存储');
    },
  );

  it(kind + ' retains the key if removal fails after acceptance', async () => {
    const calls = gateway(success, success);
    const view = mount();
    const remove = vi
      .spyOn(Storage.prototype, 'removeItem')
      .mockImplementationOnce(() => {
        throw Error('storage disabled');
      });
    try {
      await act(async () => {
        await view.result.current.create();
      });
      expect(saved().key).toBe(calls[0].key);
      expect(view.result.current.notice).toContain('会话存储');
      await act(async () => {
        await view.result.current.recover();
      });
      expect(saved()).toBeNull();
      expect(calls.map((c) => c.method)).toEqual(['POST', 'GET']);
    } finally {
      remove.mockRestore();
    }
  });

  it(
    kind +
      ' unlocks the actual form after a confirmed refusal and leaves resubmission to the user',
    async () => {
      let writes = 0;
      const calls = gateway(
        () => (++writes === 1 ? unknown() : refused()),
        missing,
      );
      function Configuration() {
        const submission = useRunSubmission(webResearch, vi.fn());
        return (
          <>
            <PendingSubmission submission={submission} />
            <RunSetup
              adapter={webResearch}
              plan={bundles[0].plan}
              submission={submission}
              initial={configuredRequest}
            />
          </>
        );
      }
      const client = new QueryClient({
        defaultOptions: { queries: { retry: false } },
      });
      const form = render(
        <QueryClientProvider client={client}>
          <MemoryRouter initialEntries={['/backtests?instrument=SYN.TEST']}>
            {historical ? <Backtests /> : <Configuration />}
          </MemoryRouter>
        </QueryClientProvider>,
      );
      try {
        if (historical)
          fireEvent.change(await screen.findByLabelText('回测提交令牌'), {
            target: { value: token },
          });
        const name = historical ? '提交回测' : '提交配置回测';
        const input = screen.getByLabelText(
          historical ? '起始日期' : '开始日（UTC）',
        );
        fireEvent.click(screen.getByRole('button', { name }));
        const retry = await screen.findByRole('button', {
          name: '用原参数重试',
        });
        expect(input).toBeDisabled();
        fireEvent.click(retry);
        expect(await screen.findByRole('button', { name })).toBeEnabled();
        expect(input).toBeEnabled();
        fireEvent.change(input, { target: { value: '2000-01-02' } });
        expect(input).toHaveValue('2000-01-02');
        expect(saved()).toBeNull();
        expect(writes).toBe(2);
        expect(new Set(calls.map((c) => c.key)).size).toBe(1);
      } finally {
        form.unmount();
        client.clear();
      }
    },
  );
}
