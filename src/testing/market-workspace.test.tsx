import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { AppRoutes } from '../app/routes/AppRoutes';
import { openNavigationGroup } from './navigation';

const initial = ['行情图表', '订单簿', '期权流水', '做市商 GEX'];
function panel(name: string) {
  const heading = screen.getByText(name, {
    selector: '.market-workspace-panel-head h2',
  });
  const region = heading.closest<HTMLElement>('.market-workspace-panel');
  if (!region) throw new Error('Workspace panel has no region');
  expect(region).toHaveAccessibleName(name);
  return region;
}

function layoutOrder() {
  return Array.from(
    document.querySelectorAll('.market-workspace-panel-head h2'),
    (heading) => heading.textContent,
  );
}

async function mount(path = '/workspace?market=replay') {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return act(async () =>
    render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={[path]}>
          <AppRoutes />
        </MemoryRouter>
      </QueryClientProvider>,
    ),
  );
}

beforeEach(async () => {
  localStorage.clear();
  await Promise.all([
    import('../app/routes/MarketWorkspaceRoute'),
    import('../app/routes/MarketReplay'),
    import('../app/routes/OptionsReplay'),
  ]);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it('composes the four replay panels and carries explicit replay through the market links', async () => {
  const http = vi.fn();
  vi.stubGlobal('fetch', http);
  await mount();

  expect(
    await screen.findByRole('heading', { name: '多面板工作台', level: 1 }),
  ).toBeVisible();
  await screen.findByRole('region', { name: '行情图表' });
  const navigation = await openNavigationGroup(userEvent.setup(), '态势与看盘');
  expect(layoutOrder()).toEqual(initial);
  expect(navigation.getByRole('link', { name: '多面板' })).toHaveAttribute(
    'aria-current',
    'page',
  );
  expect(navigation.getByRole('link', { name: '交易' })).toHaveAttribute(
    'href',
    '/trading?market=replay',
  );
  const risk = await openNavigationGroup(userEvent.setup(), '期权与组合风控');
  expect(risk.getByRole('link', { name: '期权敞口' })).toHaveAttribute(
    'href',
    '/options/exposure?market=replay',
  );
  expect(
    await within(panel('期权流水')).findByRole('heading', {
      name: '观察与核验记录',
    }),
  ).toBeVisible();
  expect(
    await within(panel('做市商 GEX')).findByRole('heading', {
      name: 'GEX 分布',
    }),
  ).toBeVisible();
  expect(http).not.toHaveBeenCalled();
});

it('shares the replay market selection and hides the book on a sequence gap', async () => {
  const http = vi.fn();
  vi.stubGlobal('fetch', http);
  await mount();

  await screen.findByRole('region', { name: '行情图表' });
  const chart = within(panel('行情图表'));
  fireEvent.click(chart.getByText('自选与搜索', { selector: 'summary' }));
  fireEvent.click(chart.getByRole('button', { name: /^AAPL\.XNAS/ }));
  expect(chart.getByRole('heading', { name: 'AAPL.XNAS' })).toBeVisible();
  const book = within(panel('订单簿'));
  expect(book.getByText('AAPL.XNAS · Nasdaq 场所深度')).toBeVisible();
  expect(book.getByRole('table', { name: '场所订单簿' })).toBeVisible();
  fireEvent.click(book.getByRole('button', { name: '回放盘口断序' }));
  expect(book.getByText(/盘口失同步/)).toBeVisible();
  expect(book.queryByRole('table', { name: '场所订单簿' })).toBeNull();
  expect(chart.getByRole('heading', { name: 'AAPL.XNAS' })).toBeVisible();
  expect(http).not.toHaveBeenCalled();
});

it('moves and widens a panel without losing its filters, then restores saved and default layouts', async () => {
  const user = userEvent.setup();
  const rendered = await mount();
  await screen.findByRole('region', { name: '期权流水' });
  const flow = within(panel('期权流水'));
  fireEvent.change(flow.getByLabelText('标的'), { target: { value: 'AAPL' } });

  const move = flow.getByRole('button', { name: '上移期权流水' });
  move.focus();
  await user.keyboard('{Enter}');
  expect(layoutOrder()).toEqual([
    '行情图表',
    '期权流水',
    '订单簿',
    '做市商 GEX',
  ]);
  expect(move).toHaveFocus();
  expect(flow.getByLabelText('标的')).toHaveValue('AAPL');
  const wide = flow.getByRole('button', { name: '期权流水通栏显示' });
  await user.click(wide);
  expect(wide).toHaveAttribute('aria-pressed', 'true');
  expect(panel('期权流水')).toHaveAttribute('data-wide', 'true');

  rendered.unmount();
  await mount();
  await screen.findByRole('region', { name: '行情图表' });
  expect(layoutOrder()).toEqual([
    '行情图表',
    '期权流水',
    '订单簿',
    '做市商 GEX',
  ]);
  expect(panel('期权流水')).toHaveAttribute('data-wide', 'true');
  await user.click(screen.getByRole('button', { name: '恢复默认布局' }));
  expect(layoutOrder()).toEqual(initial);
  expect(panel('期权流水')).toHaveAttribute('data-wide', 'false');
});

it('gates the entire live workspace behind a single existing permissions check', async () => {
  const http = vi.fn(async () =>
    Response.json({ subject: 'public', products: [] }),
  );
  vi.stubGlobal('fetch', http);
  await mount('/workspace');

  expect(await screen.findByText('此页面需要 web 管理员会话。')).toBeVisible();
  expect(layoutOrder()).toEqual([]);
  expect(http).toHaveBeenCalledTimes(1);
});
