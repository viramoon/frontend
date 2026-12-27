import {
  adminMutationHeaders,
  adminWriteSignal,
  privateOptions,
} from './adminWeb';
import {
  byKey,
  cancel,
  detail,
  list,
  submit,
  workerStatus,
} from './generated/sdk.gen';
import type { Job, SubmitRequest, WorkerStatus } from './generated/types.gen';
import { bearerAuth } from './index';

export type WebJob = Omit<Job, 'id'> & { id: string };
type WebPage = { items: WebJob[]; next_cursor?: string | null };

export function isJobId(id: string) {
  return /^[1-9][0-9]{0,18}$/.test(id) && BigInt(id) <= 9223372036854775807n;
}

function parseJobResponse<T>(body: unknown): T {
  if (typeof body !== 'string') throw new Error('Expected web job JSON');
  return JSON.parse(
    body,
    function (
      this: Record<string, unknown>,
      key,
      value,
      context?: { source: string },
    ) {
      const jobId =
        key === 'id' && ('request' in this || Object.keys(this).length === 1);
      const cursor = key === 'next_cursor' && 'items' in this;
      if ((!jobId && !cursor) || typeof value !== 'number') return value;
      const text =
        context?.source ?? (Number.isSafeInteger(value) ? String(value) : '');
      if (!isJobId(text)) throw new Error('Invalid web job ID or cursor');
      return text;
    },
  );
}

const http = { ...privateOptions, parseAs: 'text' } as const;
type Auth = Parameters<typeof submit>[0]['auth'];

export async function readBacktestPage(
  cursor?: string,
  signal?: AbortSignal,
  administrator = false,
) {
  const { data } = await list({
    ...http,
    credentials: administrator ? 'same-origin' : 'omit',
    signal,
    query: { limit: 20, include_summary: false },
    // The OpenAPI int64 is a JS number in the SDK. Forward the wire value verbatim.
    querySerializer: ({ limit, include_summary }) =>
      new URLSearchParams({
        limit: String(limit),
        include_summary: String(include_summary),
        ...(cursor ? { cursor } : {}),
      }).toString(),
  });
  return parseJobResponse<WebPage>(data);
}

export async function readBacktestJob(
  id: string,
  signal?: AbortSignal,
  administrator = false,
) {
  if (!isJobId(id)) throw new Error('Invalid web job ID');
  const { data } = await detail({
    ...http,
    credentials: administrator ? 'same-origin' : 'omit',
    signal,
    // Path parameters are serialized as text by the generated client.
    path: { id: id as unknown as number },
  });
  return parseJobResponse<WebJob>(data);
}

function acceptedJob(body: unknown) {
  const result = parseJobResponse<{ id: string }>(body);
  if (typeof result?.id !== 'string' || !isJobId(result.id))
    throw new Error('Invalid accepted job ID');
  return result;
}

export async function submitBacktest(
  body: SubmitRequest,
  key: string,
  headers?: { Origin: string; 'X-CSRF-Token': string },
  auth?: Auth,
) {
  const { data } = await submit({
    ...http,
    body,
    auth,
    headers: { ...headers, 'Idempotency-Key': key },
    signal: AbortSignal.timeout(10_000),
  });
  return acceptedJob(data);
}

export async function lookupBacktest(key: string, auth?: Auth) {
  const { data } = await byKey({
    ...http,
    auth,
    headers: { 'Idempotency-Key': key },
    signal: AbortSignal.timeout(10_000),
  });
  return acceptedJob(data);
}

export async function readBacktestWorkerStatus(options?: {
  bearerToken?: string;
  signal?: AbortSignal;
}): Promise<WorkerStatus> {
  const token = options?.bearerToken?.trim();
  const { data } = await workerStatus({
    ...privateOptions,
    ...(token ? { credentials: 'omit' as const, auth: bearerAuth(token) } : {}),
    signal: options?.signal ?? AbortSignal.timeout(10_000),
  });
  return data;
}

export async function cancelBacktestJob(
  id: string,
  options?: { bearerToken?: string; signal?: AbortSignal },
): Promise<WebJob> {
  if (!isJobId(id)) throw new Error('Invalid web job ID');
  const token = options?.bearerToken?.trim();
  const signal = AbortSignal.any([
    adminWriteSignal(),
    AbortSignal.timeout(10_000),
    ...(options?.signal ? [options.signal] : []),
  ]);
  const headers = token
    ? undefined
    : await adminMutationHeaders('backtest_submission', signal);
  const target = {
    ...http,
    ...(token ? { credentials: 'omit' as const, auth: bearerAuth(token) } : {}),
    path: { id: id as unknown as number },
    signal,
  };
  // Every explicit confirmation rechecks the same job, including after a
  // previous cancellation timed out. A successful read can resolve the
  // unknown outcome without another POST.
  const current = parseJobResponse<WebJob>((await detail(target)).data);
  signal.throwIfAborted();
  if (current.id !== id) throw new Error('作业编号与请求不符，请刷新后核实。');
  if (current.status === 'failed' && current.error === 'job_cancelled')
    return current;
  if (current.status !== 'queued' && current.status !== 'running')
    throw new Error('作业已结束，请刷新后核实状态。');
  const { data } = await cancel({ ...target, headers });
  const updated = parseJobResponse<WebJob>(data);
  if (
    updated.id !== id ||
    updated.status !== 'failed' ||
    updated.error !== 'job_cancelled'
  )
    throw new Error('无法确认取消结果，请回读核实作业状态。');
  return updated;
}
