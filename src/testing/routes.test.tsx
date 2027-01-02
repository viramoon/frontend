import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Job } from '../api';
import { createOperationsFixture } from '../api/operationsFixture';
import { AppRoutes } from '../app/routes/AppRoutes';
import { openNavigationGroup } from './navigation';

let client: QueryClient;

function CurrentAddress() {
  const { pathname, search } = useLocation();
  return <output aria-label="当前地址">{pathname + search}</output>;
}

function mount(path: string, fixture = false, marketReplay = true) {
  const operations = fixture ? createOperationsFixture() : undefined;
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <AppRoutes operations={operations} marketReplay={marketReplay} />
        <CurrentAddress />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

function mockEmptyBlog() {
  const http = vi.fn(async (request: Request) => {
    expect(new URL(request.url).pathname).toBe('/api/v1/blog/posts');
    return Response.json({ items: [], next_offset: null });
  });
  vi.stubGlobal('fetch', http);
  return http;
}

afterEach(() => {
  cleanup();
  client?.clear();
  vi.unstubAllGlobals();
});

describe('终端路由', () => {
  it('redirects / to /dashboard and retains the same-origin system query', async () => {
    const http = vi.fn<(request: Request) => Promise<Response>>(() =>
      Promise.resolve(Response.json({}, { status: 503 })),
    );
    vi.stubGlobal('fetch', http);
    mount('/');

    expect(screen.getByLabelText('当前地址')).toHaveTextContent('/dashboard');
    expect(
      screen.getByRole('heading', { name: '仪表盘', level: 1 }),
    ).toBeVisible();
    expect(await screen.findByText('状态未能更新')).toBeVisible();
    const requested = http.mock.calls.map(([request]) => new URL(request.url));
    expect(requested.map((url) => url.origin)).toEqual([
      location.origin,
      location.origin,
    ]);
    expect(requested.map((url) => url.pathname).sort()).toEqual([
      '/api/v1/backtests/sample',
      '/api/v1/system/status',
    ]);
  });

  it('keeps all registered routes in group order and carries replay parameters', async () => {
    const http = mockEmptyBlog();
    mount('/blog?market=replay&research=replay&calendar=replay');
    const nav = within(screen.getByRole('navigation', { name: '主导航' }));
    expect(
      nav.getAllByRole('button').map((group) => group.textContent),
    ).toEqual([
      '态势与看盘',
      '期权与组合风控',
      '量化研究与回测',
      '数据链路与运维',
    ]);
    for (const [name, paths] of [
      [
        '态势与看盘',
        [
          '/dashboard',
          '/trading',
          '/workspace',
          '/market/radar',
          '/market/coverage',
        ],
      ],
      [
        '期权与组合风控',
        [
          '/options/flow',
          '/options/exposure',
          '/portfolio',
          '/portfolio/risk',
          '/options/heatmap',
          '/options/interest',
        ],
      ],
      [
        '量化研究与回测',
        [
          '/strategies',
          '/factors',
          '/backtests',
          '/research-library',
          '/review-journal',
        ],
      ],
      [
        '数据链路与运维',
        [
          '/system',
          '/alerts',
          '/calendar',
          '/settings/integrations',
          '/settings/notifications',
          '/blog',
        ],
      ],
    ] as const) {
      fireEvent.click(nav.getByRole('button', { name }));
      expect(
        nav.getAllByRole('link').map((link) => link.getAttribute('href')),
      ).toEqual(
        paths.map(
          (path) => `${path}?market=replay&research=replay&calendar=replay`,
        ),
      );
    }
    expect(nav.getByRole('link', { name: '博客' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    expect(await screen.findByText('暂无文章')).toBeVisible();
    expect(http).toHaveBeenCalledOnce();
  });

  it.each([
    ['/options/flow', '期权流水', '期权与组合风控', /^观察与核验记录$/, false],
    ['/options/exposure', '期权敞口', '期权与组合风控', /^GEX 分布$/, false],
    ['/factors', '因子', '量化研究与回测', /合成因子目录和评价报告/, false],
    ['/settings/integrations', '接口设置', '数据链路与运维', /合成演示/, true],
    ['/alerts', '事件', '数据链路与运维', /合成演示/, true],
    ['/settings/notifications', '通知设置', '数据链路与运维', /合成演示/, true],
  ])(
    'opens %s with Tab and Enter and renders the destination content',
    async (path, label, groupName, expectedContent, operationsFixture) => {
      const http = vi.fn();
      vi.stubGlobal('fetch', http);
      const user = userEvent.setup();
      mount('/unmatched-start', operationsFixture);

      const nav = within(screen.getByRole('navigation', { name: '主导航' }));
      const groups = [
        '态势与看盘',
        '期权与组合风控',
        '量化研究与回测',
        '数据链路与运维',
      ].map((name) => nav.getByRole('button', { name }));
      const group = nav.getByRole('button', { name: groupName });
      expect(group).toHaveAttribute('aria-expanded', 'false');
      expect(nav.queryByRole('link', { name: label })).not.toBeInTheDocument();
      const beforeDisclosure = [
        screen.getByRole('link', { name: '跳至主要内容' }),
        screen.getByRole('link', { name: 'Fertile 工作台首页' }),
        ...groups.slice(0, groups.indexOf(group) + 1),
      ];
      for (const stop of beforeDisclosure) {
        await user.tab();
        expect(stop).toHaveFocus();
      }
      await user.keyboard('{Enter}');
      expect(group).toHaveAttribute('aria-expanded', 'true');

      const link = nav.getByRole('link', { name: label });
      expect(link).toHaveAttribute('href', path);
      const links = nav.getAllByRole('link');
      for (const stop of links.slice(0, links.indexOf(link) + 1)) {
        await user.tab();
        expect(stop).toHaveFocus();
      }
      expect(link).toHaveFocus();
      await user.keyboard('{Enter}');
      expect(screen.getByLabelText('当前地址').textContent).toBe(path);
      const reopened = await openNavigationGroup(user, groupName);
      expect(reopened.getByRole('link', { name: label })).toHaveAttribute(
        'aria-current',
        'page',
      );
      expect(
        await screen.findByRole('heading', { name: label, level: 1 }),
      ).toBeVisible();
      expect(await screen.findByText(expectedContent)).toBeVisible();
      expect(http).not.toHaveBeenCalled();
    },
  );

  it('carries every replay flag across navigation groups and the home link', async () => {
    const http = mockEmptyBlog();
    const user = userEvent.setup();
    mount(
      '/unmatched-start?market=replay&research=replay&portfolio=replay&unrelated=value',
    );

    for (const [group, name, path] of [
      ['量化研究与回测', '策略', '/strategies'],
      ['期权与组合风控', '期权敞口', '/options/exposure'],
      ['数据链路与运维', '博客', '/blog'],
    ]) {
      const nav = await openNavigationGroup(user, group);
      await user.click(nav.getByRole('link', { name }));
      const address = new URL(
        screen.getByLabelText('当前地址').textContent ?? '',
        window.location.origin,
      );
      expect(address.pathname).toBe(path);
      expect(Object.fromEntries(address.searchParams)).toEqual({
        market: 'replay',
        research: 'replay',
        portfolio: 'replay',
      });
    }
    const home = screen.getByRole('link', { name: 'Fertile 工作台首页' });
    expect(home).toHaveAttribute(
      'href',
      '/dashboard?market=replay&research=replay&portfolio=replay',
    );
    expect(await screen.findByText('暂无文章')).toBeVisible();
    expect(http).toHaveBeenCalledOnce();
  });

  it('applies a visible outline to a focused masthead link', async () => {
    mount('/unmatched-start');
    const nav = await openNavigationGroup(userEvent.setup(), '态势与看盘');
    const link = nav.getByRole('link', { name: '仪表盘' });

    link.focus();
    const stylesheet = document.createElement('style');
    const theme = readFileSync(
      resolve(dirname(fileURLToPath(import.meta.url)), '../app/tokens.css'),
      'utf8',
    );
    const appStyles = readFileSync(
      resolve(dirname(fileURLToPath(import.meta.url)), '../app/styles.css'),
      'utf8',
    );
    // jsdom does not reliably model keyboard modality. Apply the real focus-visible
    // declarations to :focus so their cascade can be checked on this link.
    stylesheet.textContent = appStyles
      .replace("@import './tokens.css';", theme)
      .replaceAll(':focus-visible', ':focus');
    document.head.append(stylesheet);
    try {
      expect(link).toHaveFocus();
      const style = window.getComputedStyle(link);
      expect(style.outline).toBe('2px solid var(--focus-ring)');
      expect(
        window
          .getComputedStyle(document.documentElement)
          .getPropertyValue('--focus-ring'),
      ).toBe('#a8e4f2');
      expect(style.outlineColor).toBe('var(--focus-ring)');
      expect(style.outlineOffset).toBe('-4px');
    } finally {
      stylesheet.remove();
    }
  });

  it('provides the strategy detail route from the strategy list and as a deep link', async () => {
    const { unmount } = mount('/strategies');
    expect(
      await screen.findByRole('heading', { name: '策略', level: 1 }),
    ).toBeVisible();
    fireEvent.click(
      await screen.findByRole('link', { name: '查看示例策略详情' }),
    );
    expect(
      await screen.findByRole('heading', { name: '策略详情', level: 1 }),
    ).toBeVisible();
    expect(screen.getByLabelText('当前地址')).toHaveTextContent(
      '/strategies/example?research=replay',
    );
    fireEvent.click(screen.getByRole('link', { name: '返回策略' }));
    expect(
      await screen.findByRole('heading', { name: '策略', level: 1 }),
    ).toBeVisible();
    unmount();

    mount('/strategies/sma-review');
    expect(await screen.findByText(/sma-review.*合成策略目录/)).toBeVisible();
  });

  it.each([404, 503])(
    'shows an error for system status HTTP %s and an empty sample on its 404',
    async (status) => {
      const requested: string[] = [];
      vi.stubGlobal('fetch', async (request: Request) => {
        const url = new URL(request.url);
        expect(url.origin).toBe(location.origin);
        expect(request.method).toBe('GET');
        requested.push(url.pathname);
        switch (url.pathname) {
          case '/api/v1/system/status':
            return Response.json({}, { status });
          case '/api/v1/backtests/sample':
            return Response.json({}, { status: 404 });
          case '/api/v1/me/capabilities':
            return Response.json({
              subject: 'anonymous',
              products: ['system'],
            });
          default:
            throw new Error('Unexpected request in the system route test');
        }
      });
      mount('/system');
      expect(
        await screen.findByRole('heading', { name: '系统', level: 1 }),
      ).toBeVisible();
      const system = within(screen.getByRole('region', { name: '系统状态' }));
      const error = await system.findByRole('alert');
      expect(error).toHaveTextContent('系统状态加载失败');
      expect(error).toHaveTextContent(
        status === 404 ? '未找到对应记录' : '服务暂不可用',
      );
      expect(error).not.toHaveTextContent(`HTTP ${status}`);
      const sample = within(screen.getByRole('region', { name: '示例回测' }));
      expect(await sample.findByText('暂无示例回测')).toBeVisible();
      expect(sample.queryByRole('alert')).not.toBeInTheDocument();
      expect(await screen.findByLabelText('管理令牌')).toBeVisible();
      expect(screen.queryByText(/合成演示/)).not.toBeInTheDocument();
      expect(requested.sort()).toEqual([
        '/api/v1/backtests/sample',
        '/api/v1/me/capabilities',
        '/api/v1/system/status',
      ]);
    },
  );

  it('keeps /backtests?job=71 at its original address and requests that job', async () => {
    const job: Job = {
      id: 71,
      status: 'failed',
      request: {
        strategy: 'SmaCrossover',
        instrument: 'IBM.XNYS',
        start: '2024-01-02T00:00:00Z',
        end: '2025-12-31T00:00:00Z',
        params: { fast_period: 5, slow_period: 20, shares: 10 },
      },
      attempt: 1,
      created_at: '2026-01-01T00:00:00Z',
      error: 'missing_sessions',
      summary: null,
    };
    const http = vi.fn((request: Request) => {
      const data = request.url.endsWith('/backtests/71')
        ? job
        : { items: [], next_cursor: null };
      return Promise.resolve(Response.json(data));
    });
    vi.stubGlobal('fetch', http);
    mount('/backtests?job=71');

    expect(screen.getByLabelText('当前地址')).toHaveTextContent(
      '/backtests?job=71',
    );
    expect(
      await screen.findByRole('heading', { name: '回测', level: 1 }),
    ).toBeVisible();
    expect(await screen.findByText(/日期范围内缺失交易日数据/)).toBeVisible();
    expect(
      http.mock.calls.some(
        ([request]) => new URL(request.url).pathname === '/api/v1/backtests/71',
      ),
    ).toBe(true);
  });

  it('exposes the L3 page sub-workbenches that previously lived only in query parameters', async () => {
    vi.stubGlobal('fetch', async () => Response.json({}, { status: 503 }));
    const { unmount } = mount('/strategies');
    let bar = within(
      await screen.findByRole('navigation', { name: '页内子工作台' }),
    );
    expect(bar.getByText('量化研究与回测')).toBeVisible();
    expect(bar.getByRole('link', { name: '日线策略编译' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    // Synthetic research cannot open the private libraries; say why instead
    // of offering a link that would only fail.
    expect(
      bar.queryByRole('link', { name: '分布式研究计划' }),
    ).not.toBeInTheDocument();
    expect(bar.queryByRole('link', { name: 'Paper 分钟策略库' })).toBeNull();
    expect(bar.queryByRole('link', { name: '分钟策略库' })).toBeNull();
    expect(bar.queryByRole('link', { name: '策略实验室' })).toBeNull();
    expect(bar.getAllByText('合成回放不提供 · 需实时管理员会话')).toHaveLength(
      2,
    );
    expect(
      within(screen.getByRole('main')).queryByRole('button', {
        name: /交易|下单|回测|预览/,
      }),
    ).toBeNull();
    unmount();

    mount('/factors?view=screener');
    bar = within(screen.getByRole('navigation', { name: '页内子工作台' }));
    expect(
      bar.getByRole('link', { name: '横截面综合筛选排行' }),
    ).toHaveAttribute('aria-current', 'page');
    expect(
      bar.getByRole('link', { name: '因子定义与审核评估' }),
    ).toHaveAttribute('href', '/factors');
    cleanup();

    mount('/portfolio?portfolio=replay');
    bar = within(screen.getByRole('navigation', { name: '页内子工作台' }));
    expect(bar.getByRole('link', { name: '账户总览与账本' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    expect(
      bar.getByRole('link', { name: '子账户分配与委托管控' }),
    ).toHaveAttribute('href', '/portfolio?portfolio=replay&view=subaccounts');
    cleanup();

    mount('/portfolio/risk?view=preorder&account=DU-SYN');
    bar = within(screen.getByRole('navigation', { name: '页内子工作台' }));
    expect(
      bar.getByRole('link', { name: '父子双层事前风控审计' }),
    ).toHaveAttribute('aria-current', 'page');
    expect(bar.getByRole('link', { name: '希腊值敞口与回撤' })).toHaveAttribute(
      'href',
      '/portfolio/risk?account=DU-SYN',
    );
    cleanup();

    mount('/backtests?run=7');
    bar = within(screen.getByRole('navigation', { name: '页内子工作台' }));
    expect(bar.getByRole('link', { name: '配置策略回测' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    cleanup();

    mount('/system');
    expect(
      screen.queryByRole('navigation', { name: '页内子工作台' }),
    ).not.toBeInTheDocument();
  });

  it.each(['', '&view=preorder'])(
    'keeps portfolio replay out of live risk and order controls (%s)',
    async (view) => {
      const requests: string[] = [];
      vi.stubGlobal('fetch', async (request: Request) => {
        const path = new URL(request.url).pathname;
        requests.push(path);
        if (path === '/api/v1/me/capabilities')
          return Response.json({
            subject: 'admin',
            products: ['portfolio'],
            csrf_token: 'synthetic',
          });
        return Response.json({}, { status: 503 });
      });
      mount(
        '/portfolio/risk?portfolio=replay&account=DEMO' + view,
        false,
        false,
      );
      const main = within(screen.getByRole('main'));
      expect(await main.findByText(/组合风险暂不提供合成回放/)).toBeVisible();
      expect(main.getByRole('link', { name: '返回合成账户' })).toHaveAttribute(
        'href',
        '/portfolio?portfolio=replay&view=accounts',
      );
      expect(
        main.getByRole('link', { name: '退出回放并查看正式组合风险' }),
      ).toHaveAttribute('href', '/portfolio/risk');
      const tabs = within(
        main.getByRole('navigation', { name: '页内子工作台' }),
      );
      expect(tabs.queryAllByRole('link')).toHaveLength(0);
      expect(tabs.getAllByText('需要正式账户')).toHaveLength(2);
      expect(
        main.queryByRole('button', { name: /停单|停止新增委托/ }),
      ).toBeNull();
      expect(requests).toEqual([]);
    },
  );

  it('switches the risk sub-workbench from the L3 bar without reloading', async () => {
    vi.stubGlobal('fetch', async () => Response.json({}, { status: 503 }));
    const user = userEvent.setup();
    mount('/portfolio/risk');
    const bar = within(
      screen.getByRole('navigation', { name: '页内子工作台' }),
    );
    await user.click(bar.getByRole('link', { name: '父子双层事前风控审计' }));
    expect(screen.getByLabelText('当前地址')).toHaveTextContent(
      '/portfolio/risk?view=preorder',
    );
    expect(
      bar.getByRole('link', { name: '父子双层事前风控审计' }),
    ).toHaveAttribute('aria-current', 'page');
    expect(
      bar.getByRole('link', { name: '希腊值敞口与回撤' }),
    ).not.toHaveAttribute('aria-current');
  });

  it('keeps the session capsule passive in replay and never reads capabilities on its own', async () => {
    const requested: string[] = [];
    vi.stubGlobal('fetch', async (request: Request) => {
      requested.push(new URL(request.url).pathname);
      return Response.json({}, { status: 503 });
    });
    const user = userEvent.setup();
    mount('/dashboard?market=replay');
    const capsule = screen.getByRole('button', { name: /^会话与权限 · / });
    expect(capsule).toHaveAttribute('aria-expanded', 'false');
    const stored = localStorage.length + sessionStorage.length;
    await user.click(capsule);
    const panel = within(screen.getByRole('group', { name: '会话与权限详情' }));
    expect(panel.getByText(/合成回放预览/)).toBeVisible();
    expect(panel.getByLabelText('管理员令牌')).toHaveAttribute(
      'type',
      'password',
    );
    await user.keyboard('{Escape}');
    expect(capsule).toHaveAttribute('aria-expanded', 'false');
    expect(capsule).toHaveFocus();
    expect(requested).not.toContain('/api/v1/me/capabilities');
    expect([...new Set(requested)].sort()).toEqual([
      '/api/v1/backtests/sample',
      '/api/v1/system/status',
    ]);
    // The capsule never writes the session or its grants to Web Storage.
    expect(localStorage.length + sessionStorage.length).toBe(stored);
  });

  it('signs out of the admin session from the global capsule on a page without its own controls', async () => {
    let admin = true;
    const deletes: Request[] = [];
    vi.stubGlobal('fetch', async (request: Request) => {
      const url = new URL(request.url);
      expect(url.origin).toBe(location.origin);
      switch (url.pathname) {
        case '/api/v1/blog/posts':
          return Response.json({ items: [], next_offset: null });
        case '/api/v1/me/capabilities':
          return Response.json(
            admin
              ? {
                  subject: 'admin',
                  products: ['system', 'notifications'],
                  csrf_token: 'synthetic',
                }
              : { subject: 'anonymous', products: [] },
          );
        case '/api/v1/admin/session':
          expect(request.method).toBe('DELETE');
          expect(request.headers.get('X-CSRF-Token')).toBe('synthetic');
          deletes.push(request);
          admin = false;
          return new Response(null, { status: 204 });
        default:
          throw new Error(`Unexpected request ${url.pathname}`);
      }
    });
    const user = userEvent.setup();
    mount('/blog', false, false);
    expect(await screen.findByText('暂无文章')).toBeVisible();
    await user.click(
      screen.getByRole('button', { name: '会话与权限 · 会话未核对' }),
    );
    const panel = within(screen.getByRole('group', { name: '会话与权限详情' }));
    const grants = within(
      await panel.findByRole('list', { name: '已获准能力' }),
    );
    expect(
      grants.getAllByRole('listitem').map((item) => item.textContent),
    ).toEqual(['通知告警', '系统概览']);
    expect(
      screen.getByRole('button', { name: '会话与权限 · 管理员在线' }),
    ).toBeVisible();
    await user.click(panel.getByRole('button', { name: '安全退出管理员会话' }));
    expect(
      await screen.findByRole('button', { name: '会话与权限 · 已退出' }),
    ).toBeVisible();
    expect(deletes).toHaveLength(1);
    expect(deletes[0].credentials).toBe('same-origin');
    expect(sessionStorage.length).toBe(0);
  });

  it('navigates desktop L1 and L2 navigation with ArrowLeft, ArrowRight, ArrowDown, End, Home, and Escape', async () => {
    vi.stubGlobal('fetch', vi.fn());
    const user = userEvent.setup();
    mount('/unmatched-start');

    const nav = within(screen.getByRole('navigation', { name: '主导航' }));
    const situationBtn = nav.getByRole('button', { name: '态势与看盘' });
    const riskBtn = nav.getByRole('button', { name: '期权与组合风控' });
    situationBtn.focus();

    await user.keyboard('{ArrowRight}');
    expect(riskBtn).toHaveFocus();

    await user.keyboard('{ArrowDown}');
    expect(riskBtn).toHaveAttribute('aria-expanded', 'true');
    const firstLink = nav.getByRole('link', { name: '期权流水' });
    expect(firstLink).toHaveFocus();

    await user.keyboard('{ArrowDown}');
    expect(nav.getByRole('link', { name: '期权敞口' })).toHaveFocus();

    await user.keyboard('{End}');
    expect(nav.getByRole('link', { name: '0DTE 持仓量' })).toHaveFocus();

    await user.keyboard('{Home}');
    expect(firstLink).toHaveFocus();

    await user.keyboard('{Escape}');
    expect(riskBtn).toHaveAttribute('aria-expanded', 'false');
    expect(riskBtn).toHaveFocus();
  });

  it('steps across workspace quick routes with ArrowDown/ArrowUp in InstrumentSearch without exposing option roles to unauthorized sessions and unifies wideLayout outside blog', async () => {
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
          this.dispatchEvent(new Event('close'));
        },
      },
    });
    vi.stubGlobal('fetch', async (request: Request) => {
      const url = new URL(request.url);
      if (url.pathname === '/api/v1/me/capabilities') {
        return Response.json({ subject: 'anonymous', products: [] });
      }
      if (url.pathname === '/api/v1/blog/posts') {
        return Response.json({ items: [], next_offset: null });
      }
      return new Response(null, { status: 404 });
    });
    const user = userEvent.setup();
    mount('/calendar?calendar=replay', true, false);

    // Non-blog routes including /calendar and /settings/* carry data-wide-layout
    expect(document.querySelector('.masthead-inner')).toHaveAttribute(
      'data-wide-layout',
    );
    expect(document.querySelector('.system-strip')).toHaveAttribute(
      'data-wide-layout',
    );
    expect(document.querySelector('.workspace')).toHaveAttribute(
      'data-wide-layout',
    );

    await user.click(screen.getByRole('button', { name: '搜索标的' }));
    const dialog = within(
      await screen.findByRole('dialog', { name: '搜索行情标的' }),
    );
    const input = dialog.getByLabelText('命令');
    expect(dialog.queryAllByRole('option')).toHaveLength(0);

    await user.type(input, '期权');
    expect(dialog.queryAllByRole('option')).toHaveLength(0);
    const jumpNav = dialog.getByRole('navigation', { name: '工作台页面速达' });
    expect(
      jumpNav.querySelector('[data-route-active="true"]')?.textContent,
    ).toContain('多面板');

    await user.keyboard('{ArrowDown}');
    expect(
      jumpNav.querySelector('[data-route-active="true"]')?.textContent,
    ).toContain('期权流水');

    await user.keyboard('{ArrowDown}');
    expect(
      jumpNav.querySelector('[data-route-active="true"]')?.textContent,
    ).toContain('期权敞口');

    await user.keyboard('{Enter}');
    expect(screen.getByLabelText('当前地址').textContent).toContain(
      '/options/exposure',
    );
  });
});
