import { Fragment, type FormEvent, type ReactNode } from 'react';
import { openAdminSession } from '../../api/adminWeb';
import { useAdminProduct } from '../../hooks/useAdminProduct';
import type { Product } from '../../api/generated/types.gen';
import { OperationError } from '../../domain/operations';
import {
  OperationsReadState,
  useOperation,
} from '../../components/OperationsStates';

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

  if (access.isSuccess) {
    if (access.data)
      return <Fragment key={access.generation}>{children}</Fragment>;
    if (deniedFallback) return deniedFallback;
  }
  return (
    <section
      className="operations-page"
      aria-labelledby="notification-access-title"
    >
      <Heading id="notification-access-title">{title}</Heading>
      {access.offline ? (
        <p role="status">网络离线，恢复连接后将重新核对管理员会话。</p>
      ) : access.isPending || access.isError ? (
        <OperationsReadState
          failed={access.isError}
          retry={() => void access.refetch()}
        />
      ) : (
        <div className="operations-card">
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
        </div>
      )}
    </section>
  );
}
