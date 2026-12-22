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

function mount(path: string, fixture = false) {
  const operations = fixture ? createOperationsFixture() : undefined;
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <AppRoutes operations={operations} marketReplay />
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
    ).toEqual(['行情交易', '量化研究', '系统运维']);
    for (const [name, paths] of [
      [
        '行情交易',
        [
          '/dashboard',
          '/trading',
          '/workspace',
          '/portfolio',
          '/options/flow',
          '/options/exposure',
          '/portfolio/risk',
        ],
      ],
      [
        '量化研究',
        [
          '/strategies',
          '/factors',
          '/backtests',
          '/review-journal',
          '/research-library',
        ],
      ],
      [
        '系统运维',
        [
          '/alerts',
          '/calendar',
          '/settings/integrations',
          '/settings/notifications',
          '/system',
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
    ['/options/flow', '期权流水', '行情交易', /^观察与核验记录$/, false],
    ['/options/exposure', '期权敞口', '行情交易', /^GEX 分布$/, false],
    ['/factors', '因子', '量化研究', /合成因子目录和评价报告/, false],
    ['/settings/integrations', '接口设置', '系统运维', /合成演示/, true],
    ['/alerts', '事件', '系统运维', /合成演示/, true],
    ['/settings/notifications', '通知设置', '系统运维', /合成演示/, true],
  ])(
    'opens %s with Tab and Enter and renders the destination content',
    async (path, label, groupName, expectedContent, operationsFixture) => {
      const http = vi.fn();
      vi.stubGlobal('fetch', http);
      const user = userEvent.setup();
      mount('/unmatched-start', operationsFixture);

      const nav = within(screen.getByRole('navigation', { name: '主导航' }));
      const groups = ['行情交易', '量化研究', '系统运维'].map((name) =>
        nav.getByRole('button', { name }),
      );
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

  it('carries both replay flags across navigation groups and the home link', async () => {
    const http = mockEmptyBlog();
    const user = userEvent.setup();
    mount('/unmatched-start?market=replay&research=replay&unrelated=value');

    for (const [group, name, path] of [
      ['量化研究', '策略', '/strategies'],
      ['行情交易', '期权敞口', '/options/exposure'],
      ['系统运维', '博客', '/blog'],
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
      });
    }
    const home = screen.getByRole('link', { name: 'Fertile 工作台首页' });
    expect(home).toHaveAttribute(
      'href',
      '/dashboard?market=replay&research=replay',
    );
    expect(await screen.findByText('暂无文章')).toBeVisible();
    expect(http).toHaveBeenCalledOnce();
  });

  it('applies a visible outline to a focused masthead link', async () => {
    mount('/unmatched-start');
    const nav = await openNavigationGroup(userEvent.setup(), '行情交易');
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
      ).toBe('#f4d5ed');
      expect(style.outlineColor).toBe('var(--accent)');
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
      expect(error).toHaveTextContent(`HTTP ${status}`);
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
});
