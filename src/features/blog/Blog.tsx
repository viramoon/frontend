import { useEffect, useState } from 'react';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { Link, useParams } from 'react-router-dom';
import { WebRequestError } from '../../api';
import {
  getBlogPostOptions,
  listBlogPostsInfiniteOptions,
} from '../../api/generated/@tanstack/react-query.gen';
import type { BlogPostSummary } from '../../api/generated/types.gen';
import { DataState, displayDataTime } from '../../components/TerminalStates';
import './blog.css';

const publicRead = { credentials: 'omit', cache: 'no-store' } as const;
const pageSize = 20;

function estimateReadMeta(text: string): { chars: number; minutes: number } {
  const chars = [...text.trim()].length;
  return { chars, minutes: Math.max(1, Math.ceil(chars / 420)) };
}

function Byline({
  post,
  charSource,
}: {
  post: BlogPostSummary;
  charSource?: string;
}) {
  const meta = charSource ? estimateReadMeta(charSource) : null;
  return (
    <p className="blog-byline">
      <span>{post.author}</span>
      <time dateTime={post.published_at}>
        {displayDataTime(post.published_at)}
      </time>
      {meta && meta.chars > 0 && (
        <span className="blog-read-meta" aria-hidden="true">
          {meta.chars} 字 · 约 {meta.minutes} 分钟
        </span>
      )}
    </p>
  );
}

function ReadFailure({ title, retry }: { title: string; retry: () => void }) {
  return (
    <div className="blog-feedback" role="alert">
      <p>{title}</p>
      <button type="button" className="refresh" onClick={retry}>
        重新读取
      </button>
    </div>
  );
}

export function Blog() {
  const list = useInfiniteQuery({
    ...listBlogPostsInfiniteOptions({
      ...publicRead,
      query: { limit: pageSize },
    }),
    initialPageParam: 0,
    getNextPageParam: ({ next_offset }) => next_offset ?? undefined,
    staleTime: 0,
    gcTime: 0,
  });
  const entries = list.data?.pages.flatMap((page) => page.items);
  // A newly published article can shift offsets between requests.
  const posts = entries && [
    ...new Map(entries.map((post) => [post.slug, post])).values(),
  ];

  return (
    <section className="blog-page" aria-labelledby="blog-title">
      <h1 id="blog-title">博客</h1>
      {list.isPending ? (
        <DataState kind="loading" title="正在读取文章列表" />
      ) : !posts || (list.isError && !list.isFetchNextPageError) ? (
        <ReadFailure
          title="暂时无法读取文章列表"
          retry={() => void list.refetch()}
        />
      ) : posts.length === 0 ? (
        <DataState kind="empty" title="暂无文章" />
      ) : (
        <>
          <ul className="blog-list" aria-label="文章列表">
            {posts.map((post) => (
              <li key={post.slug}>
                <article className="blog-card">
                  <h2>
                    <Link to={`/blog/${encodeURIComponent(post.slug)}`}>
                      {post.title}
                    </Link>
                  </h2>
                  <Byline post={post} charSource={post.summary} />
                  <p>{post.summary}</p>
                </article>
              </li>
            ))}
          </ul>
          {list.isFetchNextPageError ? (
            <ReadFailure
              title="暂时无法读取下一页文章"
              retry={() => void list.fetchNextPage()}
            />
          ) : list.hasNextPage ? (
            <button
              type="button"
              className="refresh blog-more"
              disabled={list.isFetching}
              onClick={() => void list.fetchNextPage()}
            >
              {list.isFetchingNextPage ? '正在读取下一页' : '加载更多文章'}
            </button>
          ) : null}
        </>
      )}
    </section>
  );
}

export function BlogPost() {
  const { slug = '' } = useParams();
  const [readPct, setReadPct] = useState(0);
  const read = useQuery({
    ...getBlogPostOptions({ ...publicRead, path: { slug } }),
    staleTime: 0,
    gcTime: 0,
  });
  const missing =
    read.error instanceof WebRequestError &&
    read.error.status === 404 &&
    read.error.code === 'blog_post_not_found';

  useEffect(() => {
    if (!read.data) return;
    const updateProgress = () => {
      const root = document.documentElement;
      const scrollable = root.scrollHeight - window.innerHeight;
      if (scrollable <= 0) {
        setReadPct(100);
        return;
      }
      setReadPct(
        Math.max(
          0,
          Math.min(100, Math.round((window.scrollY / scrollable) * 100)),
        ),
      );
    };
    updateProgress();
    window.addEventListener('scroll', updateProgress, { passive: true });
    window.addEventListener('resize', updateProgress);
    return () => {
      window.removeEventListener('scroll', updateProgress);
      window.removeEventListener('resize', updateProgress);
    };
  }, [read.data]);

  return (
    <section className="blog-page" aria-labelledby="blog-post-title">
      <Link className="blog-back" to="/blog">
        返回博客
      </Link>
      {read.isFetching || read.isPending ? (
        <>
          <h1 id="blog-post-title">文章</h1>
          <DataState kind="loading" title="正在读取文章" />
        </>
      ) : missing ? (
        <h1 id="blog-post-title">文章不存在</h1>
      ) : read.isError ? (
        <>
          <h1 id="blog-post-title">文章</h1>
          <ReadFailure
            title="暂时无法读取文章"
            retry={() => void read.refetch()}
          />
        </>
      ) : (
        <article className="blog-card blog-article">
          <div className="blog-progress-track" aria-hidden="true">
            <span style={{ width: `${readPct}%` }} />
          </div>
          <h1 id="blog-post-title">{read.data.title}</h1>
          <Byline post={read.data} charSource={read.data.body} />
          <div className="blog-body">{read.data.body}</div>
        </article>
      )}
    </section>
  );
}
