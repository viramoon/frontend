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
import { afterEach, it, expect, vi } from 'vitest';
import { openAdminSession, closeAdminSession } from '../api/adminWeb';
import { AdminSession } from '../app/routes/AdminSession';
import { AdminProductAccess } from '../app/routes/AdminProductAccess';
import { Entry } from '../app/routes/Audience';
import { SessionCapsule } from '../app/routes/SessionCapsule';

const anonymous = { subject: 'anonymous', products: ['system'] };
const csrf = 'synthetic-current-session';
const admin = {
  subject: 'admin',
  products: ['strategy_research'],
  csrf_token: csrf,
};
const input = 'synthetic-login-input';
const created = () =>
  Response.json({ csrf_token: csrf, expires_in: 300 }, { status: 201 });
const deepLink = '/strategies?library=lab&tab=studies';

afterEach(() => {
  cleanup();
  document.querySelector('meta[name="fertile-guest-board"]')?.remove();
  vi.unstubAllGlobals();
});

async function submit(
  target: 'entry' | 'capsule' | 'product',
  confirm: () => Response | Promise<Response>,
  create: () => Response | Promise<Response> = created,
  afterLogout = false,
) {
  const requests: Request[] = [];
  let submitted = false;
  let existing = afterLogout;
  vi.stubGlobal('fetch', async (req: Request) => {
    const path = new URL(req.url).pathname;
    if (path === '/public/board' && req.method === 'GET')
      return Response.json({
        accounts: [],
        strategies: [],
        kol: [],
        events: [],
      });
    requests.push(req);
    if (path === '/api/v1/admin/session' && req.method === 'DELETE') {
      existing = false;
      return new Response(null, { status: 204 });
    }
    if (path === '/api/v1/admin/session' && req.method === 'POST') {
      submitted = true;
      return create();
    }
    if (path === '/api/v1/me/capabilities' && req.method === 'GET')
      return submitted
        ? confirm()
        : Response.json(existing ? admin : anonymous);
    throw Error('Unexpected route');
  });
  if (target === 'entry') {
    const meta = document.createElement('meta');
    meta.name = 'fertile-guest-board';
    meta.content = 'v1';
    document.head.append(meta);
  }
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const view = render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[deepLink]}>
        {target === 'entry' ? (
          <Entry />
        ) : (
          <AdminSession>
            {target === 'capsule' ? (
              <SessionCapsule replay={false} />
            ) : (
              <AdminProductAccess product="strategy_research" title="研究">
                <span>私有研究记录</span>
              </AdminProductAccess>
            )}
          </AdminSession>
        )}
      </MemoryRouter>
    </QueryClientProvider>,
  );
  if (afterLogout) {
    await screen.findByText('私有研究记录');
    await act(async () => {
      await closeAdminSession();
    });
    await screen.findByText('管理员会话已退出。');
    requests.length = 0;
  }
  if (target === 'entry')
    fireEvent.click(await screen.findByRole('button', { name: '管理' }));
  if (target === 'capsule') {
    fireEvent.click(screen.getByRole('button', { name: /会话与权限/ }));
    await screen.findByText('访客');
  }
  const field = await screen.findByLabelText(
    /^(生产机管理密钥|管理令牌|管理员令牌)$/,
  );
  fireEvent.change(field, { target: { value: input } });
  fireEvent.submit(field.closest('form')!);
  return { client, requests, view };
}

it.each(['entry', 'capsule', 'product'] as const)(
  'keeps %s signed out when the cookie is not retained after 201',
  async (target) => {
    const { requests, client, view } = await submit(target, () =>
      Response.json(anonymous),
    );
    expect(await screen.findByText(/HTTPS.*Cookie/)).toBeVisible();
    expect(screen.queryByText(/会话已建立|私有研究记录/)).toBeNull();
    expect(
      screen.getByLabelText(/^(生产机管理密钥|管理令牌|管理员令牌)$/),
    ).toHaveValue('');
    expect(
      requests.map((req) => [req.method, new URL(req.url).pathname]),
    ).toEqual([
      ['GET', '/api/v1/me/capabilities'],
      ['POST', '/api/v1/admin/session'],
      ['GET', '/api/v1/me/capabilities'],
    ]);
    expect(requests[2].credentials).toBe('same-origin');
    expect(requests[2].cache).toBe('no-store');
    expect(requests[2].headers.has('Authorization')).toBe(false);
    for (const secret of [input, csrf]) {
      expect(view.container.innerHTML).not.toContain(secret);
      expect(JSON.stringify(client.getQueriesData({}))).not.toContain(secret);
    }
  },
);

it.each([
  ['failed check', () => Response.json({}, { status: 503 })],
  [
    'different session',
    () => Response.json({ ...admin, csrf_token: 'previous' }),
  ],
  ['missing token', () => Response.json({ ...admin, csrf_token: null })],
  ['invalid grants', () => Response.json({ ...admin, products: null })],
  ['malformed product', () => Response.json({ ...admin, products: [null] })],
] as const)('does not open the research view on %s', async (_, confirm) => {
  const { requests } = await submit('product', confirm);
  expect(await screen.findByText(/暂时无法确认本次登录/)).toBeVisible();
  expect(screen.queryByText('私有研究记录')).toBeNull();
  expect(requests.filter((r) => r.method === 'POST')).toHaveLength(1);
});

it('distinguishes a confirmed login without the research grant from a missing cookie', async () => {
  await submit('product', () =>
    Response.json({ ...admin, products: ['system'] }),
  );
  expect(await screen.findByText(/当前会话没有此页所需权限/)).toBeVisible();
  expect(screen.queryByText(/私有研究记录|HTTPS/)).toBeNull();
});

it('lets a matching login open the granted product with one confirmation', async () => {
  const { requests } = await submit('product', () => Response.json(admin));
  expect(await screen.findByText('私有研究记录')).toBeVisible();
  expect(requests.map((req) => req.method)).toEqual(['GET', 'POST', 'GET']);
});

it('keeps an interrupted confirmation out of a later page', async () => {
  let finish!: (response: Response) => void;
  const pending = new Promise<Response>((resolve) => {
    finish = resolve;
  });
  const { view, requests } = await submit('entry', () => pending);
  await waitFor(() => expect(requests).toHaveLength(3));
  view.unmount();
  expect(requests[2].signal.aborted).toBe(true);
  await act(async () => finish(Response.json(admin)));
});

it('does not suggest Cookie changes for a refused login', async () => {
  await submit(
    'entry',
    () => Response.json(anonymous),
    () => Response.json({}, { status: 401 }),
  );
  expect(await screen.findByText(/管理会话未建立，请核对密钥/)).toBeVisible();
  expect(screen.queryByText(/HTTPS/)).toBeNull();
});

it('recovers a failed product check by reading grants without a second login', async () => {
  let available = false;
  const { requests } = await submit('product', () =>
    available ? Response.json(admin) : Response.json({}, { status: 503 }),
  );
  expect(await screen.findByText(/暂时无法确认本次登录/)).toBeVisible();
  available = true;
  fireEvent.click(screen.getByRole('button', { name: '重新读取' }));
  expect(await screen.findByText('私有研究记录')).toBeVisible();
  expect(requests.map((r) => r.method)).toEqual(['GET', 'POST', 'GET', 'GET']);
});

it('does not assume a rejected credential when the exchange response was lost', async () => {
  await submit(
    'entry',
    () => Response.json(anonymous),
    () => {
      throw new TypeError('offline');
    },
  );
  expect(await screen.findByText(/暂时无法确认本次登录/)).toBeVisible();
  expect(screen.queryByText(/核对密钥|HTTPS/)).toBeNull();
});

it('does not treat a matching administrator without any grants as a workspace login', async () => {
  await submit('entry', () => Response.json({ ...admin, products: [] }));
  expect(await screen.findByText(/当前会话没有此页所需权限/)).toBeVisible();
});

it.each(['logout', 'another login'])(
  'ignores the original confirmation after %s',
  async (action) => {
    let finish!: (response: Response) => void;
    const firstCheck = new Promise<Response>((resolve) => {
      finish = resolve;
    });
    let checks = 0;
    vi.stubGlobal('fetch', async (req: Request) => {
      if (req.method === 'POST') return created();
      if (++checks === 1) return firstCheck;
      return Response.json(action === 'logout' ? anonymous : admin);
    });
    const signIn = () =>
      openAdminSession(input, 'entry', new AbortController().signal);
    const first = signIn();
    await waitFor(() => expect(checks).toBe(1));
    if (action === 'logout') await closeAdminSession();
    else expect(await signIn()).toBe('confirmed');
    finish(Response.json(admin));
    expect(await first).toBe('cancelled');
  },
);

it.each(['entry', 'capsule', 'product'] as const)(
  'shares the in-flight confirmation when %s checks permissions again',
  async (target) => {
    let release!: (response: Response) => void;
    const pending = new Promise<Response>((resolve) => {
      release = resolve;
    });
    const different = { ...admin, csrf_token: 'synthetic-other-session' };
    let checks = 0;
    const { requests } = await submit(
      target,
      () => (++checks === 1 ? pending : Response.json(different)),
      created,
      target === 'product',
    );
    await waitFor(() => expect(checks).toBe(1));
    if (target === 'entry') fireEvent.focus(window);
    if (target === 'capsule') {
      const toggle = screen.getByRole('button', { name: /会话与权限/ });
      fireEvent.click(toggle);
      fireEvent.click(toggle);
    }
    await act(async () => {
      release(Response.json(different));
    });
    expect(requests.filter((r) => r.method === 'POST')).toHaveLength(1);
    expect(checks).toBe(1);
    expect(await screen.findByText(/暂时无法确认本次登录/)).toBeVisible();
    expect(screen.queryByText('私有研究记录')).toBeNull();
  },
);

it('does not let focus start a second check during a pending exchange', async () => {
  let release!: (response: Response) => void;
  const post = new Promise<Response>((resolve) => {
    release = resolve;
  });
  const { requests } = await submit(
    'entry',
    () => Response.json(anonymous),
    () => post,
  );
  await waitFor(() => expect(requests).toHaveLength(2));
  fireEvent.focus(window);
  expect(requests.map((r) => r.method)).toEqual(['GET', 'POST']);
  await act(async () => {
    release(created());
  });
  expect(await screen.findByText(/HTTPS.*Cookie/)).toBeVisible();
  expect(requests.map((r) => r.method)).toEqual(['GET', 'POST', 'GET']);
});

it('shares the confirmed product grants when signing back in after logout', async () => {
  const { requests } = await submit(
    'product',
    () => Response.json(admin),
    created,
    true,
  );
  expect(await screen.findByText('私有研究记录')).toBeVisible();
  expect(requests.map((r) => r.method)).toEqual(['POST', 'GET']);
});

it('recovers from a lost exchange after logout and allows a fresh attempt', async () => {
  let retried = false;
  const { requests } = await submit(
    'product',
    () => Response.json(retried ? admin : anonymous),
    () => {
      if (!retried) throw new TypeError('offline');
      return created();
    },
    true,
  );
  expect(await screen.findByText(/暂时无法确认本次登录/)).toBeVisible();
  expect(requests.map((r) => r.method)).toEqual(['POST', 'GET']);
  expect(screen.queryByText('私有研究记录')).toBeNull();
  retried = true;
  const field = screen.getByLabelText('管理令牌');
  fireEvent.change(field, { target: { value: input } });
  fireEvent.submit(field.closest('form')!);
  expect(await screen.findByText('私有研究记录')).toBeVisible();
  expect(requests.map((r) => r.method)).toEqual(['POST', 'GET', 'POST', 'GET']);
});
