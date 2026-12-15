import { useLayoutEffect, useRef, useState } from 'react';
import { WebRequestError } from '../api';
import { OperationError } from '../domain/operations';

export type PendingJob<Request> = {
  key: string;
  request: Request;
  rejected?: true;
};

type Options<Request, Credential> = {
  storageKey: string;
  view?: string;
  signal?: AbortSignal;
  valid: (request: Request) => boolean;
  submit: (
    request: Request,
    key: string,
    credential: Credential,
  ) => Promise<{ id: string }>;
  byKey: (key: string, credential: Credential) => Promise<string | null>;
  accepted: (id: string) => void;
  lookupError: (error: unknown) => string;
  confirmed?: (id: string) => string;
};

// Distinct views may look up the same job. Only one can be sending that
// storage entry, including the fresh lookup required before a manual retry.
const submitting = new Set<string>();
const storageFailure =
  '无法读取或保存待确认的提交。请检查会话存储，核对原作业后再试。';

function refusal(error: unknown) {
  if (error instanceof OperationError) {
    if (error.code === 'forbidden') return '此会话未获配置回测提交权限。';
    if (error.code === 'invalid') return '参数有误，请检查回测设置。';
  }
  if (!(error instanceof WebRequestError)) return;
  // Only the documented client errors reject a POST. The same error code
  // in a gateway failure says nothing about upstream acceptance.
  switch (error.status) {
    case 401:
      return '令牌或会话无效。请重新验证。';
    case 403:
      return '当前凭据无权提交回测。';
    case 404:
      return '请求的回测资源不存在，请核对输入。';
    case 409:
      return '该提交凭据已关联其他参数。';
    case 413:
      return '提交内容超过大小限制。';
    case 422:
      return error.code === 'no_data'
        ? '所选标的在该日期范围没有数据。'
        : '参数有误，请检查回测设置。';
    case 429:
      return '请求受限，请稍等再重试。';
  }
}

export function usePendingJob<Request, Credential>({
  storageKey,
  view,
  signal,
  valid,
  submit,
  byKey,
  accepted,
  lookupError,
  confirmed,
}: Options<Request, Credential>) {
  type Job = PendingJob<Request>;
  function read(): Job | null | undefined {
    try {
      const raw = sessionStorage.getItem(storageKey);
      if (raw === null) return null;
      const job: Job = JSON.parse(raw);
      if (
        typeof job.key === 'string' &&
        /^[!-~]{1,128}$/.test(job.key) &&
        valid(job.request) &&
        (job.rejected === undefined || job.rejected === true)
      )
        return job;
    } catch {
      // An unreadable entry is not an empty slot. Never overwrite it.
    }
  }

  const [pending, setPending] = useState<Job | null>(null);
  const [missing, setMissing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const owner = useRef<{
    busy: boolean;
    view?: string;
    signal?: AbortSignal;
    storageKey: string;
  } | null>(null);
  useLayoutEffect(() => {
    owner.current = { busy: false, view, signal, storageKey };
    const current = read();
    setPending(current ?? null);
    setNotice(current === undefined ? storageFailure : '');
    setMissing(false);
    setBusy(false);
    return () => {
      owner.current = null;
    };
  }, [storageKey, view, signal]);

  async function perform(
    credential: Credential,
    request?: Request,
    retry = false,
  ) {
    const session = owner.current;
    if (
      !session ||
      session.busy ||
      signal?.aborted ||
      session.signal !== signal ||
      session.view !== view ||
      session.storageKey !== storageKey
    )
      return;

    function owns(item: Job | null) {
      // A cookie can rotate while a by-key read is outstanding, even on
      // the same URL. Never send a retry with a replacement credential.
      if (signal?.aborted || owner.current !== session) return false;
      const current = read();
      if (current === undefined) {
        setNotice(storageFailure);
        setMissing(false);
        return false;
      }
      if (JSON.stringify(current) === JSON.stringify(item)) return true;
      setPending(current);
      setMissing(false);
      setNotice(
        current
          ? '请先核对待确认的作业。'
          : '原提交已在其他页面处理，请核对作业列表。',
      );
      return false;
    }

    function finish(item: Job, message: string, id?: string) {
      if (!owns(item)) return;
      try {
        sessionStorage.removeItem(storageKey);
      } catch {
        setNotice(storageFailure);
        return;
      }
      setPending(null);
      setMissing(false);
      setNotice(message);
      if (id) accepted(id);
    }

    async function lookup(item: Job, rejected?: string) {
      let id: string | null;
      try {
        id = await byKey(item.key, credential);
      } catch (error) {
        if (owns(item)) setNotice(lookupError(error));
        return false;
      }
      if (!owns(item)) return false;
      if (id !== null) {
        finish(item, confirmed?.(id) ?? '', id);
        return false;
      }
      if (item.rejected) {
        finish(
          item,
          rejected ?? '原提交已被拒绝，未查到对应作业。请核对参数后重新提交。',
        );
        return false;
      }
      setMissing(true);
      setNotice('暂未查到原提交。可用原参数和原幂等键重试。');
      return true;
    }

    async function post(item: Job, first: boolean) {
      setMissing(false);
      let id: string;
      try {
        ({ id } = await submit(item.request, item.key, credential));
      } catch (error) {
        if (!owns(item)) return;
        const rejected = refusal(error);
        // A conflicting key belongs to different parameters. Its job ID
        // must never be reported as acceptance of this request.
        if (
          rejected &&
          (first || (error instanceof WebRequestError && error.status === 409))
        ) {
          finish(item, rejected);
          return;
        }
        if (
          rejected &&
          (error instanceof WebRequestError ||
            (error instanceof OperationError && error.code === 'invalid'))
        ) {
          // The first attempt may have succeeded. Persist the retry refusal
          // until a successful lookup resolves that ambiguity, even on reload.
          item = { ...item, rejected: true };
          try {
            sessionStorage.setItem(storageKey, JSON.stringify(item));
          } catch {
            setNotice(storageFailure);
            return;
          }
          setPending(item);
        }
        setNotice(
          rejected
            ? '本次重试未受理，正在核对原提交。'
            : '未收到提交结果，正在查询原提交。',
        );
        await lookup(item, rejected);
        return;
      }
      finish(item, confirmed?.(id) ?? '', id);
    }

    const first = request !== undefined;
    if (!owns(first ? null : pending)) return;
    let item = pending;
    if (first) {
      try {
        item = { key: crypto.randomUUID(), request };
        sessionStorage.setItem(storageKey, JSON.stringify(item));
      } catch {
        setNotice(storageFailure);
        return;
      }
      setPending(item);
    }
    if (!item) return;
    const write = first || (retry && missing);
    const identity = storageKey + ':' + item.key;
    if (write && submitting.has(identity)) {
      setMissing(false);
      setNotice('原提交仍在处理中，请稍后查询。');
      return;
    }
    if (write) submitting.add(identity);
    session.busy = true;
    setBusy(true);
    setMissing(false);
    try {
      if (first) await post(item, true);
      else if ((await lookup(item)) && write && owns(item))
        await post(item, false);
    } finally {
      if (write) submitting.delete(identity);
      if (owner.current === session) {
        session.busy = false;
        setBusy(false);
      }
    }
  }

  return {
    pending,
    missing,
    busy,
    notice,
    create: (request: Request, credential: Credential) =>
      perform(credential, request),
    recover: (credential: Credential, retry = false) =>
      perform(credential, undefined, retry),
  };
}
