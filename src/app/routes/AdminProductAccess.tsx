import { Fragment, type FormEvent, type ReactNode } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { closeAdminSession, openAdminSession } from '../../api/adminWeb';
import { useAdminProduct } from '../../hooks/useAdminProduct';
import type { Product } from '../../api/generated/types.gen';
import { OperationError } from '../../domain/operations';
import {
  OperationsReadState,
  useOperation,
} from '../../components/OperationsStates';

function replayGuidanceHref(
  pathname: string,
  search: string,
  product: Product,
): string {
  const params = new URLSearchParams(search);
  if (product === 'restricted_market_data') {
    params.set('market', 'replay');
    return `${pathname}?${params.toString()}`;
  }
  if (product === 'portfolio') {
    params.set('portfolio', 'replay');
    return `${pathname}?${params.toString()}`;
  }
  if (
    product === 'strategy_research' &&
    /^\/(?:strategies|factors|backtests)(?:\/|$)/i.test(pathname) &&
    params.get('library') !== 'studies' &&
    params.get('library') !== 'paper' &&
    params.get('library') !== 'lab'
  ) {
    params.set('research', 'replay');
    return `${pathname}?${params.toString()}`;
  }
  return '/dashboard?market=replay';
}

export function AdminProductAccess({
  title,
  children,
  deniedFallback,
  product,
  heading: Heading = 'h1',
}: {
  title: string;
  children: ReactNode;
  deniedFallback?: ReactNode;
  product: Product;
  heading?: 'h1' | 'h2';
}) {
  const access = useAdminProduct(product);
  const location = useLocation();
  const { pending, error, message, run } = useOperation();

  function login(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const input = event.currentTarget.elements.namedItem(
      'token',
    ) as HTMLInputElement;
    const token = input.value.trim();
    input.value = '';
    void run(async () => {
      if (!token) throw new OperationError('invalid');
      await openAdminSession(token);
    }, '会话请求已完成，请核对权限。');
  }

  if (!access.signOut && access.isSuccess) {
    if (access.data)
      return (
        <Fragment key={access.generation}>
          {product === 'strategy_research' && (
            <div className="research-session">
              <button
                className="refresh"
                type="button"
                onClick={() => void closeAdminSession()}
              >
                退出管理员会话
              </button>
            </div>
          )}
          {children}
        </Fragment>
      );
    if (deniedFallback) return deniedFallback;
  }
  const onSystemPage = location.pathname === '/system';
  const replayHref = replayGuidanceHref(
    location.pathname,
    location.search,
    product,
  );
  return (
    <section
      className="operations-page"
      aria-labelledby="notification-access-title"
    >
      <Heading id="notification-access-title">{title}</Heading>
      {access.signOut === 'pending' ? (
        <p role="status">私有内容已隐藏，正在核对退出结果…</p>
      ) : access.signOut === 'failed' ? (
        <div className="operations-card">
          <p role="alert">
            已清除本页私有内容，无法确认服务端会话已退出。请恢复连接并重试。
          </p>
          <button
            className="refresh"
            type="button"
            disabled={access.offline}
            onClick={() => void closeAdminSession()}
          >
            重试退出
          </button>
        </div>
      ) : access.offline ? (
        <p role="status">网络离线，恢复连接后将重新核对管理员会话。</p>
      ) : !access.signOut && (access.isPending || access.isError) ? (
        <OperationsReadState
          failed={access.isError}
          retry={() => void access.refetch()}
        />
      ) : (
        <div className="operations-card">
          {access.signOut === 'closed' && (
            <p role="status">管理员会话已退出。</p>
          )}
          <p>此页面需要 web 管理员会话。</p>
          <form
            className="operations-actions"
            onSubmit={login}
            autoComplete="off"
          >
            <label>
              管理令牌
              <input
                type="password"
                name="token"
                autoComplete="new-password"
                required
                disabled={pending}
              />
            </label>
            <button type="submit" className="refresh" disabled={pending}>
              建立管理员会话
            </button>
          </form>
          {error && (
            <p className="operations-feedback" role="alert">
              {error}
            </p>
          )}
          <div role="status">{pending ? '正在建立会话…' : message}</div>
          <div className="operations-rule-links">
            {!onSystemPage && <Link to="/system">查看系统与源水位 ↗</Link>}
            <Link to={replayHref}>切合成回放预览 ↗</Link>
          </div>
        </div>
      )}
    </section>
  );
}
