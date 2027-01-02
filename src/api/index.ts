import { QueryClient } from '@tanstack/react-query';
import type { ErrorDetail } from './generated/types.gen';
import type { Auth } from './generated/client';
import { client } from './generated/client.gen';
import {
  extractErrorTraceId,
  formatUserFacingError,
} from '../domain/userFacingErrors';

export {
  datasetsOptions,
  detailOptions,
  listOptions,
  sampleOptions,
  statusOptions,
} from './generated/@tanstack/react-query.gen';
export { byKey, submit } from './generated/sdk.gen';
export type {
  BacktestSummary,
  Dataset,
  Job,
  JobRequest,
  JobStatus,
  ResearchReport,
  SystemStatus,
} from './generated/types.gen';

export function bearerAuth(token: string) {
  return ({ type, scheme }: Auth) =>
    type === 'http' && scheme === 'bearer' ? token : undefined;
}

export class WebRequestError extends Error {
  constructor(
    readonly status: number | undefined,
    message: string,
    readonly code?: string,
    readonly detail?: Partial<ErrorDetail>,
    readonly traceId?: string,
  ) {
    super(message);
    this.name = 'WebRequestError';
  }
}

// The SDK and all generated query options share this client. The Vite proxy
// and production web server both expose the API on the page's own origin.
client.setConfig({ baseUrl: window.location.origin });
client.interceptors.error.use((error, response) => {
  if (!response) {
    if (error instanceof DOMException && error.name === 'AbortError')
      return error;
    return new WebRequestError(undefined, '网络连接异常，请检查网络后重试。');
  }
  const detail =
    typeof error === 'object' &&
    error !== null &&
    'error' in error &&
    typeof error.error === 'object' &&
    error.error !== null
      ? (error.error as Partial<ErrorDetail>)
      : undefined;
  const code = typeof detail?.code === 'string' ? detail.code : undefined;
  const headerTrace =
    response.headers?.get('x-request-id') ??
    response.headers?.get('x-trace-id') ??
    undefined;
  const traceId =
    extractErrorTraceId({
      traceId: headerTrace,
      ...(typeof error === 'object' && error !== null ? error : {}),
      detail,
    }) ?? undefined;
  const message = formatUserFacingError(
    { status: response.status, code, detail, traceId },
    { fallback: '操作未能完成，请刷新状态后重试。' },
  );
  return new WebRequestError(response.status, message, code, detail, traceId);
});

export const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: false, staleTime: 15_000 } },
});
