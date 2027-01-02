import type { ReactNode } from 'react';
import { WebRequestError } from '../../../api';
import type { ProductPolicy } from '../../../api/generated/types.gen';
import { DataState, displayDataTime } from '../../../components/TerminalStates';
import { formatUserFacingError } from '../../../domain/userFacingErrors';

export const unknownReading = '未知';

export function ReadState({
  read,
  title,
}: {
  read: {
    isPending: boolean;
    isError: boolean;
    error: unknown;
    refetch: () => unknown;
  };
  title: string;
}) {
  if (read.isPending)
    return <DataState kind="loading" title={`正在读取${title}`} />;
  if (!read.isError) return null;
  const error = read.error instanceof WebRequestError ? read.error : undefined;
  if (error?.status === 401 || error?.status === 403)
    return <DataState kind="denied" title={`无权查看${title}`} />;

  const pending = error?.code === 'finance_contract_pending';
  const noData =
    error?.status === 404 && error.code === 'market_read_not_found';
  return (
    <div role={pending || noData ? 'status' : 'alert'}>
      <DataState
        kind="empty"
        title={
          noData
            ? `暂无${title}数据`
            : `${title}${pending ? '尚未启用' : '读取失败'}`
        }
        detail={
          pending
            ? '当前功能尚未在服务端启用。'
            : noData
              ? undefined
              : formatUserFacingError(read.error, {
                  fallback: '操作未能完成，请刷新状态后重试。',
                })
        }
      />
      <button
        type="button"
        className="refresh"
        onClick={() => void read.refetch()}
      >
        重新读取{title}
      </button>
    </div>
  );
}

export function Source({
  access,
  at,
}: {
  access: ProductPolicy;
  at?: string | null;
}) {
  return (
    <p className="option-note">
      来源 {access.source} / {access.product} · 许可 {access.license}
      {at && (
        <>
          {' '}
          · <time dateTime={at}>{displayDataTime(at)}</time>
        </>
      )}
    </p>
  );
}

export function Table({
  label,
  headers,
  children,
}: {
  label: string;
  headers: string[];
  children: ReactNode;
}) {
  return (
    <div
      className="result-table-wrap"
      role="region"
      aria-label={label}
      tabIndex={0}
    >
      <table className="result-table option-result-table">
        <thead>
          <tr>
            {headers.map((name) => (
              <th scope="col" key={name}>
                {name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}
