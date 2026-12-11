import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Link, MemoryRouter, useParams } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { AppRoutes } from '../app/routes/AppRoutes';

let blogUnavailable = false;
const routeError = new Error('synthetic route render failure');

vi.mock('../features/blog/Blog', () => ({
  Blog() {
    if (blogUnavailable) throw routeError;
    return <h1>博客已恢复</h1>;
  },
  BlogPost() {
    const { slug } = useParams();
    if (slug === 'broken') throw routeError;
    return <h1>可读文章</h1>;
  },
}));

function mount(path: string) {
  render(
    <MemoryRouter initialEntries={[path]}>
      <AppRoutes />
      <Link to="/blog/readable">打开另一篇文章</Link>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  const reportError = console.error;
  vi.spyOn(console, 'error').mockImplementation((...args) => {
    if (!args.includes(routeError)) reportError(...args);
  });
});

afterEach(() => {
  cleanup();
  blogUnavailable = false;
});

it('isolates a business route render error and retries within the existing shell', async () => {
  blogUnavailable = true;
  mount('/blog');
  const main = screen.getByRole('main');
  const navigation = screen.getByRole('navigation', { name: '主导航' });
  const skipLink = screen.getByRole('link', { name: '跳至主要内容' });

  const card = await within(main).findByRole('region', { name: '页面错误' });
  expect(within(card).getByRole('alert')).toHaveTextContent(
    '此页面暂时无法显示',
  );
  expect(card).not.toHaveTextContent(routeError.message);
  expect(navigation).toBeVisible();
  expect(skipLink).toHaveAttribute('href', '#workspace');

  blogUnavailable = false;
  await userEvent.click(
    within(card).getByRole('button', { name: '重试此页面' }),
  );
  expect(
    await within(main).findByRole('heading', { name: '博客已恢复' }),
  ).toBeVisible();
  expect(card).not.toBeInTheDocument();
  expect(screen.getByRole('navigation', { name: '主导航' })).toBe(navigation);
  expect(screen.getByRole('link', { name: '跳至主要内容' })).toBe(skipLink);
});

it('dismisses a failed page when navigating to another URL in the same route', async () => {
  mount('/blog/broken');
  expect(await screen.findByRole('region', { name: '页面错误' })).toBeVisible();

  await userEvent.click(screen.getByRole('link', { name: '打开另一篇文章' }));
  expect(
    await screen.findByRole('heading', { name: '可读文章' }),
  ).toBeVisible();
  expect(
    screen.queryByRole('region', { name: '页面错误' }),
  ).not.toBeInTheDocument();
});
