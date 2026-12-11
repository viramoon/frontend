import { useEffect, useMemo, useState } from 'react';
import { WebRequestError } from '../../api';
import { privateOptions } from '../../api/adminWeb';
import { optionsExposure } from '../../api/generated/sdk.gen';
import type { OptionExposureResponse } from '../../api/generated/types.gen';
import type { ChartPriceLevel } from '../../domain/market/chart';
import { bookDecimal } from '../../domain/market/orderBook';

const scenario = 'call_long_put_short';
const pollInterval = 30_000;
const readTimeout = 15_000;

type GexStatus =
  | 'loading'
  | 'denied'
  | 'empty'
  | 'pending'
  | 'failed'
  | 'partial'
  | 'stale';

type GexLevels =
  | { status: Exclude<GexStatus, 'stale'>; asOf?: string }
  | { status: 'stale'; asOf: string }
  | {
      status: 'ready';
      asOf: string;
      expiresAt: number;
      levels: readonly ChartPriceLevel[];
    };

export const gexStatusLabel = {
  loading: '正在读取 GEX 关键位…',
  denied: '当前会话无权查看 GEX 关键位',
  empty: '该标的暂无可用的 GEX 关键位',
  pending: '该标的 GEX 数据源尚未接入',
  failed: '无法读取该标的 GEX 关键位',
  partial: '敞口覆盖不完整，未绘制 GEX 关键位',
  stale: 'GEX 快照已陈旧，已移除关键位',
  ready: 'Call 正 / Put 负情景 · 独立 Call Wall / Put Wall 未提供',
} satisfies Record<GexStatus | 'ready', string>;

function price(value?: string | null) {
  return typeof value === 'string' &&
    /^(0|[1-9]\d*)(\.\d+)?$/.test(value) &&
    /[1-9]/.test(value) &&
    value.replace('.', '').length <= 28
    ? value
    : undefined;
}

export function projectGexLevels(
  instrument: string,
  { report, access }: OptionExposureResponse,
  now: number,
): GexLevels {
  if (!access.display_live) return { status: 'denied' };
  if (report.underlying_id !== instrument || report.scenario !== scenario)
    return { status: 'failed' };

  const { as_of: asOf, spot, timing, all } = report;
  const observedAt = Date.parse(spot?.observed_at);
  const valuation = Date.parse(asOf);
  const expiresAt = observedAt + timing.max_spot_age_seconds * 1000;
  if (
    !Number.isFinite(expiresAt) ||
    !(timing.max_spot_age_seconds >= 0) ||
    !(observedAt <= valuation && valuation <= now) ||
    !price(spot?.value)
  )
    return { status: 'failed' };
  if (now > expiresAt) return { status: 'stale', asOf };
  if (all.coverage.valid_contracts === 0) return { status: 'empty', asOf };
  if (all.coverage.partial || !all.coverage.universe_complete)
    return { status: 'partial', asOf };

  const levels: ChartPriceLevel[] = [];
  if (all.flip.status === 'crossings') {
    for (const [index, crossing] of all.flip.crossings.entries()) {
      const lower = price(crossing.lower_spot);
      const upper = price(crossing.upper_spot);
      if (!lower || !upper) continue;
      const lowerKey = bookDecimal(lower);
      const upperKey = bookDecimal(upper);
      if (lowerKey > upperKey) continue;
      const label =
        all.flip.crossings.length === 1
          ? 'Gamma Flip'
          : `Gamma Flip ${index + 1}`;
      if (lowerKey === upperKey) {
        levels.push({ label, price: lower, tone: 'neutral' });
      } else {
        levels.push(
          { label: `${label} 下界`, price: lower, tone: 'neutral' },
          { label: `${label} 上界`, price: upper, tone: 'neutral' },
        );
      }
    }
  }

  const positive = price(all.walls.largest_positive?.strike);
  const negative = price(all.walls.most_negative?.strike);
  if (positive)
    levels.push({ label: '最大正净 GEX wall', price: positive, tone: 'up' });
  if (negative)
    levels.push({ label: '最大负净 GEX wall', price: negative, tone: 'down' });
  return levels.length
    ? { status: 'ready', asOf, expiresAt, levels }
    : { status: 'empty', asOf };
}

function errorStatus(error: unknown): GexLevels {
  if (error instanceof WebRequestError) {
    if (error.status === 401 || error.status === 403)
      return { status: 'denied' };
    if (error.code === 'finance_contract_pending') return { status: 'pending' };
    if (error.status === 404 && error.code === 'market_read_not_found')
      return { status: 'empty' };
  }
  return { status: 'failed' };
}

export function useGexLevels(instrument?: string): GexLevels | undefined {
  const scope = useMemo(
    () => (instrument ? { instrument } : undefined),
    [instrument],
  );
  const [result, setResult] = useState<{
    scope: NonNullable<typeof scope>;
    value: GexLevels;
  }>();

  useEffect(() => {
    if (!scope) return;
    const controller = new AbortController();
    let refreshTimer: number | undefined;
    let staleTimer: number | undefined;

    async function refresh(current: NonNullable<typeof scope>) {
      let value: GexLevels;
      try {
        const { data } = await optionsExposure({
          ...privateOptions,
          signal: AbortSignal.any([
            controller.signal,
            AbortSignal.timeout(readTimeout),
          ]),
          query: { underlying_id: current.instrument, scenario },
        });
        value = projectGexLevels(current.instrument, data, Date.now());
      } catch (error) {
        value = errorStatus(error);
      }
      if (controller.signal.aborted) return;
      window.clearTimeout(staleTimer);
      setResult({ scope: current, value });
      if (value.status === 'ready') {
        const { asOf, expiresAt } = value;
        const delay = Math.min(expiresAt + 1 - Date.now(), 2_147_483_647);
        staleTimer = window.setTimeout(
          () => setResult({ scope: current, value: { status: 'stale', asOf } }),
          delay,
        );
      }
      if (value.status !== 'denied')
        refreshTimer = window.setTimeout(
          () => void refresh(current),
          pollInterval,
        );
    }

    void refresh(scope);
    return () => {
      controller.abort();
      window.clearTimeout(refreshTimer);
      window.clearTimeout(staleTimer);
    };
  }, [scope]);

  if (!scope) return;
  return result?.scope === scope ? result.value : { status: 'loading' };
}
