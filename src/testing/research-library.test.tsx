import '@testing-library/jest-dom/vitest';
import { webcrypto } from 'node:crypto';
import { driveEntry, driveSpec, reading } from './studyFixture';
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
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeAll, expect, it, vi } from 'vitest';
import { AppRoutes } from '../app/routes/AppRoutes';
import type { ResearchLibrary } from '../api/generated/types.gen';

const endpoint = '/api/v1/research/library';
const key = ['research', 'web', 'library'];
let client: QueryClient;
let granted = true;
const demo: ResearchLibrary = {
  version: 1,
  as_of: '2025-01-25',
  published_at: '2025-01-26T04:30:00Z',
  documents: [
    {
      id: 'sample',
      kind: 'strategy',
      title: '合成研究',
      source_url: 'https://docs.google.com/document/d/example/edit',
      sections: [
        {
          heading: '范围',
          body: '第一行\n<b>原样显示</b>',
          table: [
            ['组名', '样本数'],
            ['甲组', '400'],
          ],
        },
      ],
    },
  ],
  tables: [
    {
      id: 'records',
      kind: 'kol',
      title: '逐笔样例',
      description: '仅供测试',
      source_url: 'https://docs.google.com/spreadsheets/d/sample/edit#gid=4',
      category_column: '分类',
      date_column: '观察日',
      columns: [
        '观察日',
        '分类',
        '标的',
        '胜率',
        '结算',
        '基准胜率',
        '原始编号',
        '原话',
        '出处',
      ],
      rows: Array.from({ length: 20 }, (_, i) => [
        '2025-01-' + String(i + 1).padStart(2, '0'),
        i % 2 === 0 ? '红组' : '蓝组',
        'SIM-' + i,
        50 + i + '.0%',
        '123.4500',
        '50.0%',
        '90071992547409930' + i,
        '<em>证据</em>',
        i === 19 ? 'javascript:alert(0)' : 'https://example.com/record',
      ]),
    },
  ],
};

function mount(
  path: string,
  reply: () => Response = () => Response.json(demo),
  tasks: unknown[] = [],
) {
  granted = true;
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const fetch = vi.fn(async (request: Request) => {
    const url = new URL(request.url);
    if (url.origin !== location.origin) throw Error('External request');
    if (url.pathname === '/api/v1/me/capabilities')
      return Response.json(
        granted
          ? { subject: 'admin', products: ['strategy_research'] }
          : { subject: 'anonymous', products: [] },
      );
    if (url.pathname === endpoint && url.search === '') return reply();
    if (url.pathname === '/api/v1/research/plans' && request.method === 'GET')
      return Response.json({ items: tasks });
    return new Response(null, { status: 404 });
  });
  vi.stubGlobal('fetch', fetch);
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <AppRoutes />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return fetch;
}
beforeAll(async () => {
  // The card backlink exercises both lazy routes. Compile them before
  // timing the DOM queries, keeping all reads and navigation in the test.
  await Promise.all([
    import('../features/library/ResearchLibraryPage'),
    import('../app/routes/ResearchRoutes'),
  ]);
});
afterEach(() => {
  cleanup();
  client.clear();
  vi.unstubAllGlobals();
});

it('reads plain sections and an exact row without persistent storage or external requests', async () => {
  const fetch = mount('/research-library');
  await screen.findByRole('heading', { name: '合成研究' });
  expect(screen.getByText('<b>原样显示</b>')).toBeVisible();
  expect(screen.getByText('400')).toBeVisible();
  const request = fetch.mock.calls
    .map(([item]) => item)
    .find((req) => req.url.endsWith(endpoint));
  expect(request?.credentials).toBe('same-origin');
  expect(request?.cache).toBe('no-store');
  const nav = within(screen.getByRole('navigation', { name: '资料目录' }));
  fireEvent.click(nav.getByRole('button', { name: /逐笔样例/ }));
  expect(screen.getByRole('link', { name: '打开原表' })).toHaveAttribute(
    'href',
    demo.tables[0].source_url,
  );
  fireEvent.click(screen.getByRole('button', { name: '展开第 1 条' }));
  expect(screen.getByText('9007199254740993019')).toBeVisible();
  expect(screen.getByText('<em>证据</em>')).toBeVisible();
  expect(screen.getByText('javascript:alert(0)').closest('a')).toBeNull();
  expect(screen.getAllByText('123.4500').length).toBeGreaterThan(1);
  fireEvent.click(screen.getByRole('button', { name: '下一页' }));
  expect(screen.queryByText('9007199254740993019')).toBeNull();
  expect(screen.getByText('SIM-0')).toBeVisible();
  expect(localStorage.getItem('records')).toBeNull();
});

it('filters on hidden fields, resets pagination and plots a single dated series', async () => {
  mount('/research-library?view=records');
  await screen.findByRole('heading', { name: '逐笔样例' });
  expect(screen.queryByRole('slider')).toBeNull();
  fireEvent.change(screen.getByLabelText('分类'), {
    target: { value: '红组' },
  });
  expect(screen.getByRole('slider')).toHaveAttribute(
    'aria-valuetext',
    '2025-01-19 68.0%',
  );
  fireEvent.change(screen.getByRole('slider'), { target: { value: '1' } });
  expect(screen.getByRole('slider')).toHaveAttribute(
    'aria-valuetext',
    '2025-01-03 52.0%',
  );
  fireEvent.change(screen.getByLabelText('观察日起'), {
    target: { value: '2025-01-13' },
  });
  fireEvent.change(screen.getByLabelText('观察日止'), {
    target: { value: '2025-01-10' },
  });
  expect(screen.getByText('开始日期应早于或等于结束日期。')).toBeVisible();
  fireEvent.change(screen.getByLabelText('观察日止'), {
    target: { value: '2025-01-15' },
  });
  expect(screen.getByText('2 / 20 条记录')).toBeVisible();
  fireEvent.change(screen.getByRole('searchbox'), {
    target: { value: 'sim-14 证据' },
  });
  expect(screen.getByText('1 / 20 条记录')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: '重置' }));
  expect(screen.getByText('20 / 20 条记录')).toBeVisible();
});

it('removes content and cached data on access loss, even with a replay link', async () => {
  mount('/research-library?research=replay');
  await screen.findByRole('heading', { name: '合成研究' });
  granted = false;
  await act(async () => {
    await client.invalidateQueries({ queryKey: ['u4-access'] });
  });
  await screen.findByText('此页面需要 web 管理员会话。');
  expect(screen.queryByText('合成研究')).toBeNull();
  await waitFor(() => expect(client.getQueryData(key)).toBeUndefined());
});

it('distinguishes unconfigured, empty and malformed snapshots and retries without showing stale content', async () => {
  let response = () =>
    Response.json({ error: { code: 'library_unconfigured' } }, { status: 503 });
  mount('/research-library', () => response());
  await screen.findByText(/研究资料库尚未配置/);
  const retry = () =>
    fireEvent.click(screen.getByRole('button', { name: '重新读取' }));
  response = () => Response.json({ ...demo, documents: [], tables: [] });
  retry();
  await screen.findByText(/还没有可供阅读的文档/);
  response = () => Response.json(demo);
  retry();
  await screen.findByRole('heading', { name: '合成研究' });
  response = () =>
    Response.json({
      ...demo,
      tables: [
        { ...demo.tables[0], source_url: 'https://other.example.test/' },
      ],
    });
  retry();
  await screen.findByText(/暂时无法读取研究资料/);
  expect(screen.queryByText('合成研究')).toBeNull();
});

it.each([true, false])(
  'keeps cards read-only for study_ready=%s and never aliases a Drive task to an event report',
  async (ready) => {
    vi.stubGlobal('crypto', webcrypto);
    const data = reading();
    data.cards[0].study_ready = ready;
    const task = driveEntry('DISCOVERED', 'none', '0/0/0', {
      ...driveSpec,
      task_id: data.cards[0].research_id,
    });
    const fetch = mount('/research-library', () => Response.json(data), [task]);
    const card = await screen.findByRole('region', {
      name: '研究卡 ' + data.cards[0].research_id,
    });
    const link = screen.getByRole('button', {
      name: '查看关联计划与报告',
    });
    expect(card).toContainElement(link);
    expect(link).toBeVisible();
    expect(screen.queryByText(/预填|登记此版本/)).toBeNull();
    fireEvent.click(link);
    expect(
      await screen.findByText('此研究卡尚无同版计划或报告。'),
    ).toBeVisible();
    expect(screen.queryByLabelText('任务详情')).toBeNull();
    expect(screen.queryByLabelText('计划编辑')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '查看全部任务' }));
    expect(screen.getByRole('article', { name: '任务详情' })).toBeVisible();
    const requests = fetch.mock.calls.map(([r]) => r);
    expect(requests.filter((r) => r.method !== 'GET')).toHaveLength(0);
    expect(
      requests.filter((r) => r.url.endsWith('/api/v1/research/plans')),
    ).toHaveLength(1);
    expect(requests.every((r) => !new URL(r.url).search)).toBe(true);
    expect(sessionStorage.length + localStorage.length).toBe(0);
  },
);
