import { marketReadSignal, privateOptions, privateRequest } from './adminWeb';
import {
  backupStatus,
  marketFinanceGaps,
  qualityGaps,
} from './generated/sdk.gen';
import type { MarketQualityPage, QualityGapsPage } from './generated/types.gen';
import { backupMaxAgeSeconds, type DriveBackup } from '../domain/operations';

export type FinanceGapsQuery = {
  source: string;
  product: string;
  channel?: string;
  instrument_id?: string;
  from_ts?: string;
  to_ts?: string;
  offset?: number;
  limit?: number;
};

export type RecoveryAdapter = {
  backup(signal?: AbortSignal): Promise<DriveBackup>;
  gaps(offset: number, signal?: AbortSignal): Promise<QualityGapsPage>;
  financeGaps?(
    query: FinanceGapsQuery,
    signal?: AbortSignal,
  ): Promise<MarketQualityPage>;
};

export const webRecovery: RecoveryAdapter = {
  backup: (signal) =>
    privateRequest(async () => {
      const { data } = await backupStatus({ ...privateOptions, signal });
      if (data.state === 'disabled') return { state: 'disabled' };
      if (data.state === 'unavailable') {
        return { state: 'unavailable', alert: data.alert };
      }
      const ageSeconds =
        data.age_seconds != null && data.age_seconds >= 0
          ? data.age_seconds
          : null;
      // web evaluates the precise duration before truncating age_seconds.
      // At 3600 whole seconds, alert identifies a fractional overrun unless
      // producer degradation could itself have caused the alert.
      const overdue =
        data.alert &&
        ageSeconds !== null &&
        (ageSeconds > backupMaxAgeSeconds ||
          (ageSeconds === backupMaxAgeSeconds && !data.degraded));
      return {
        state: data.degraded ? 'degraded' : 'verified',
        noVerifiedPoint: data.state === 'no_verified_point',
        ageSeconds,
        alert: data.alert,
        overdue,
        observedAt: data.observed_at ?? null,
        lastRecoverableAt: data.last_recoverable_at ?? null,
        lastRecoverablePoint: data.last_recoverable_point ?? null,
        lastFullAt: data.last_full_at ?? null,
        lastHourlyAt: data.last_hourly_at ?? null,
        lastDrill: data.last_isolated_restore
          ? {
              finishedAt: data.last_isolated_restore.restored_at,
              recoverableAt: data.last_isolated_restore.recoverable_at,
              point: data.last_isolated_restore.point,
            }
          : null,
        coverage: data.coverage
          ? {
              status: data.coverage.status,
              alert: data.coverage.alert,
              ageSeconds:
                data.coverage.age_seconds != null &&
                data.coverage.age_seconds >= 0
                  ? data.coverage.age_seconds
                  : null,
              hourlyChainLength: data.coverage.hourly_chain_length,
              currentFullAt: data.coverage.current_full_at ?? null,
              currentHourlyAt: data.coverage.current_hourly_at ?? null,
              currentRecoverableAt:
                data.coverage.current_recoverable_at ?? null,
              currentRecoverablePoint:
                data.coverage.current_recoverable_point ?? null,
            }
          : null,
        disasterRecovery: data.disaster_recovery
          ? {
              point: data.disaster_recovery.point,
              recoverableAt: data.disaster_recovery.recoverable_at,
              verifiedAt: data.disaster_recovery.verified_at,
              ageSeconds: data.disaster_recovery.age_seconds,
              chainRecords: data.disaster_recovery.chain_records,
              alert: data.disaster_recovery.alert,
            }
          : null,
      };
    }),
  gaps: (offset, signal) =>
    privateRequest(async () => {
      const { data } = await qualityGaps({
        ...privateOptions,
        signal,
        query: { offset, limit: 20 },
      });
      return data;
    }),
  financeGaps: (query, signal) =>
    privateRequest(async () => {
      const { data } = await marketFinanceGaps({
        ...privateOptions,
        signal: signal ? marketReadSignal(signal) : AbortSignal.timeout(15_000),
        query: {
          source: query.source.trim(),
          product: query.product.trim(),
          ...(query.channel?.trim() ? { channel: query.channel.trim() } : {}),
          ...(query.instrument_id?.trim()
            ? { instrument_id: query.instrument_id.trim() }
            : {}),
          ...(query.from_ts?.trim() ? { from_ts: query.from_ts.trim() } : {}),
          ...(query.to_ts?.trim() ? { to_ts: query.to_ts.trim() } : {}),
          ...(query.offset !== undefined ? { offset: query.offset } : {}),
          limit: query.limit ?? 20,
        },
      });
      return data;
    }),
};
