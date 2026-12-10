import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { AppRoutes } from '../app/routes/AppRoutes';

const api = '/api/v1/blog/posts';
const post = {
  slug: 'synthetic-post',
  title: '合成文章标题',
  summary: '合成摘要',
  author: '合成作者',
  published_at: '2026-01-02T03:04:05Z',
};

const failure = (status: number, code: string) =>
  Response.json({ error: { code } }, { status });

function mount(
  path: string,
  handle: (url: URL) => Response | Promise<Response>,
) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const http = vi.fn(async (request: Request) => {
    const url = new URL(request.url);
    expect(url.origin).toBe(location.origin);
    expect(request.method).toBe('GET');
    expect(request.credentials).toBe('omit');
    expect(request.cache).toBe('no-store');
    expect(request.headers.has('Authorization')).toBe(false);
    return handle(url);
  });
  vi.stubGlobal('fetch', http);
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <AppRoutes />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return http;
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it('opens a public article with the keyboard, preserves literal markup and returns to the list', async () => {
  const body = '合成内容第一行\n\n<strong>普通文本</strong>\n合成内容最后一行';
  let release!: () => void;
  const ready = new Promise<void>((resolve) => {
    release = resolve;
  });
  const http = mount('/blog', async (url) => {
    if (url.pathname === api) {
      await ready;
      return Response.json({ items: [post], next_offset: null });
    }
    expect(url.pathname).toBe(`${api}/${post.slug}`);
    return Response.json({ ...post, body });
  });
  const user = userEvent.setup();
  expect(await screen.findByText('正在读取文章列表')).toBeVisible();
  release();
  const link = await screen.findByRole('link', { name: post.title });
  const list = screen.getByRole('list', { name: '文章列表' });
  expect(within(list).getByText(post.author)).toBeVisible();
  expect(within(list).getByText(post.summary)).toBeVisible();
  expect(within(list).getByText('2026-01-02 03:04:05 UTC')).toHaveAttribute(
    'datetime',
    post.published_at,
  );
  expect(link).toHaveAttribute('href', `/blog/${post.slug}`);
  link.focus();
  await user.keyboard('{Enter}');
  expect(
    await screen.findByRole('heading', { level: 1, name: post.title }),
  ).toBeVisible();
  const article = screen.getByRole('article');
  expect(article.querySelector('.blog-body')?.textContent).toBe(body);
  expect(article.querySelector('.blog-body strong')).toBeNull();
  const back = screen.getByRole('link', { name: '返回博客' });
  back.focus();
  await user.keyboard('{Enter}');
  expect(await screen.findByRole('link', { name: post.title })).toBeVisible();
  expect(
    http.mock.calls.map(([request]) => new URL(request.url).pathname),
  ).toEqual([api, `${api}/${post.slug}`, api]);
});

it('paginates by the next offset and retains successfully read entries during retry', async () => {
  let secondPageReads = 0;
  const second = {
    ...post,
    slug: 'synthetic-second-post',
    title: '合成第二篇文章',
  };
  const http = mount('/blog', (url) => {
    expect(url.pathname).toBe(api);
    expect(url.searchParams.get('limit')).toBe('20');
    if (url.searchParams.get('offset') === '0') {
      return Response.json({ items: [post], next_offset: 31 });
    }
    expect(url.searchParams.get('offset')).toBe('31');
    if (++secondPageReads === 1) return failure(503, 'blog_unavailable');
    return Response.json({ items: [post, second], next_offset: null });
  });
  const user = userEvent.setup();
  await user.click(await screen.findByRole('button', { name: '加载更多文章' }));
  expect(await screen.findByRole('alert')).toHaveTextContent(
    '暂时无法读取下一页文章',
  );
  expect(screen.getByRole('link', { name: post.title })).toBeVisible();
  await user.click(screen.getByRole('button', { name: '重新读取' }));
  expect(await screen.findByRole('link', { name: second.title })).toBeVisible();
  expect(
    within(screen.getByRole('list', { name: '文章列表' }))
      .getAllByRole('link')
      .map((link) => link.textContent),
  ).toEqual([post.title, second.title]);
  expect(screen.queryByRole('button', { name: '加载更多文章' })).toBeNull();
  expect(http).toHaveBeenCalledTimes(3);
});

it('distinguishes an unavailable list from a successful empty page', async () => {
  let reads = 0;
  mount('/blog', (url) => {
    expect(url.pathname).toBe(api);
    return ++reads === 1
      ? failure(503, 'blog_unavailable')
      : Response.json({ items: [], next_offset: null });
  });
  const user = userEvent.setup();
  expect(await screen.findByRole('alert')).toHaveTextContent(
    '暂时无法读取文章列表',
  );
  expect(screen.queryByText('暂无文章')).toBeNull();
  await user.click(screen.getByRole('button', { name: '重新读取' }));
  expect(await screen.findByText('暂无文章')).toBeVisible();
  expect(screen.queryByRole('alert')).toBeNull();
});

it('supports direct detail links and identifies an unavailable public article', async () => {
  let release!: () => void;
  const ready = new Promise<void>((resolve) => {
    release = resolve;
  });
  const http = mount(
    '/blog/synthetic-missing?market=replay&research=replay&calendar=replay',
    async (url) => {
      expect(url.pathname).toBe(`${api}/synthetic-missing`);
      await ready;
      return failure(404, 'blog_post_not_found');
    },
  );
  expect(await screen.findByText('正在读取文章')).toBeVisible();
  expect(screen.queryByRole('button', { name: '搜索标的' })).toBeNull();
  release();
  expect(
    await screen.findByRole('heading', { name: '文章不存在' }),
  ).toBeVisible();
  expect(screen.getByRole('link', { name: '返回博客' })).toHaveAttribute(
    'href',
    '/blog',
  );
  expect(screen.queryByRole('article')).toBeNull();
  expect(http).toHaveBeenCalledOnce();
});

it('retries an unexpected detail error and preserves a multiline plain text body', async () => {
  let reads = 0;
  mount(`/blog/${post.slug}`, (url) => {
    expect(url.pathname).toBe(`${api}/${post.slug}`);
    return ++reads === 1
      ? failure(404, 'unexpected_route')
      : Response.json({ ...post, body: '合成正文\n下一行' });
  });
  const user = userEvent.setup();
  expect(await screen.findByRole('alert')).toHaveTextContent(
    '暂时无法读取文章',
  );
  expect(screen.queryByRole('heading', { name: '文章不存在' })).toBeNull();
  await user.click(screen.getByRole('button', { name: '重新读取' }));
  expect(await screen.findByRole('article')).toBeVisible();
  expect(
    screen.getByRole('article').querySelector('.blog-body')?.textContent,
  ).toBe('合成正文\n下一行');
});

it('does not reuse a previously read body when the article is withdrawn', async () => {
  let detailReads = 0;
  const originalBody = '仍公开时的合成正文';
  mount('/blog', (url) => {
    if (url.pathname === api) {
      return Response.json({ items: [post], next_offset: null });
    }
    expect(url.pathname).toBe(`${api}/${post.slug}`);
    return ++detailReads === 1
      ? Response.json({ ...post, body: originalBody })
      : failure(404, 'blog_post_not_found');
  });
  const user = userEvent.setup();
  await user.click(await screen.findByRole('link', { name: post.title }));
  expect(await screen.findByText(originalBody)).toBeVisible();
  await user.click(screen.getByRole('link', { name: '返回博客' }));
  await user.click(await screen.findByRole('link', { name: post.title }));
  expect(screen.queryByText(originalBody)).toBeNull();
  expect(
    await screen.findByRole('heading', { name: '文章不存在' }),
  ).toBeVisible();
  expect(detailReads).toBe(2);
});
