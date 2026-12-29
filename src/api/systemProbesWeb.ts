import {
  marketStatus,
  marketSubscriptionBudget,
  marketSubscriptions,
  ready,
} from './generated/sdk.gen';
import type {
  Health,
  MarketStatus,
  SubscriptionBudget,
  SubscriptionQuota,
} from './generated/types.gen';

export type ReadinessProbeView = {
  httpStatus: number;
  status: string;
  checks: Health['checks'];
};

export type SubscriptionLineProbeView = {
  webQuota: SubscriptionQuota;
  brokerBudget: SubscriptionBudget | null;
  brokerUnavailableReason: string | null;
};

export async function readSystemReadiness(
  signal?: AbortSignal,
): Promise<ReadinessProbeView> {
  let captured503: Response | undefined;
  const probeFetch: typeof fetch = async (input, init) => {
    const response = await fetch(input, init);
    if (response.status === 503) {
      captured503 = response.clone();
    }
    return response;
  };

  const result = await ready({
    throwOnError: false,
    cache: 'no-store',
    credentials: 'same-origin',
    signal: signal ?? AbortSignal.timeout(10_000),
    fetch: probeFetch,
  });

  if (result.data) {
    return {
      httpStatus: result.response?.status ?? 200,
      status: result.data.status,
      checks: Array.isArray(result.data.checks) ? result.data.checks : [],
    };
  }

  if (captured503) {
    try {
      const body = (await captured503.json()) as Partial<Health>;
      if (typeof body?.status === 'string' && Array.isArray(body.checks)) {
        return {
          httpStatus: 503,
          status: body.status,
          checks: body.checks,
        };
      }
    } catch {
      // Fall through to throw error if 503 body is not valid Health JSON.
    }
  }

  throw result.error instanceof Error
    ? result.error
    : new Error('无法读取服务就绪探针状态');
}

export async function readMarketStatusDetail(
  signal?: AbortSignal,
): Promise<MarketStatus> {
  const { data } = await marketStatus({
    throwOnError: true,
    cache: 'no-store',
    credentials: 'same-origin',
    signal: signal ?? AbortSignal.timeout(10_000),
  });
  return data;
}

export async function readSubscriptionLineBudget(
  signal?: AbortSignal,
): Promise<SubscriptionLineProbeView> {
  const reqSignal = signal ?? AbortSignal.timeout(10_000);
  const { data: subs } = await marketSubscriptions({
    throwOnError: true,
    cache: 'no-store',
    credentials: 'same-origin',
    signal: reqSignal,
  });
  const budgetRes = await marketSubscriptionBudget({
    throwOnError: false,
    cache: 'no-store',
    credentials: 'same-origin',
    signal: reqSignal,
  });
  if (budgetRes.data) {
    return {
      webQuota: subs.web,
      brokerBudget: budgetRes.data,
      brokerUnavailableReason: null,
    };
  }
  const status = budgetRes.response?.status;
  return {
    webQuota: subs.web,
    brokerBudget: null,
    brokerUnavailableReason:
      status === 401 || status === 403
        ? '当前会话未获授受限行情读取权限，无法核对券商线路预算。'
        : '上游券商线路预算暂不可读（仅展示 Web 进程槽位）。',
  };
}
