import type {
  DecisionSignalEntryView,
  DecisionSignalsReading,
} from '../domain/decisionSignals';
import { marketReadSignal, privateOptions } from './adminWeb';
import { signals } from './generated/sdk.gen';
import type { DecisionSignal } from './generated/types.gen';
import { WebRequestError } from './index';

function mapSignalItem(item: DecisionSignal): DecisionSignalEntryView {
  if (item.kind === 'sma_crossover') {
    const s = item.signal;
    return {
      kind: 'sma_crossover',
      instrumentId: String(s.instrument_id),
      targetShares: String(s.target_shares),
      decisionTs: String(s.decision_ts),
      exchangeTs: String(s.exchange_ts),
      firstAvailableTs: String(s.first_available_ts),
      replayOffset: String(s.replay_offset),
      epoch: String(s.epoch),
      seq: String(s.seq),
      source: String(s.source),
      product: String(s.product),
      channel: String(s.channel),
      license: String(s.license),
      cursor: String(s.cursor),
    };
  }
  const b = item.signal;
  return {
    kind: 'strategy_bundle',
    instrumentId: String(b.instrument_id),
    targetShares: String(b.target_shares),
    signalTs: String(b.signal_ts),
    replayOffset: String(b.replay_offset),
    session: String(b.session),
    recipe: String(b.recipe),
    reason: b.reason ?? null,
  };
}

export async function readDecisionSignals(
  query?: { after?: string; limit?: number },
  signal?: AbortSignal,
): Promise<DecisionSignalsReading> {
  const after = query?.after?.trim() || undefined;
  const limit = query?.limit ?? 20;
  try {
    const { data } = await signals({
      ...privateOptions,
      signal: signal ? marketReadSignal(signal) : AbortSignal.timeout(15_000),
      query: {
        limit,
        ...(after ? { after } : {}),
      },
    });
    return {
      state: 'published',
      page: {
        planSha256: data.plan_sha256,
        schemaVersion: data.schema_version,
        access: {
          license: data.access.license,
          recordLocal: data.access.record_local,
          deriveNonDisplay: data.access.derive_non_display,
          redistribute: data.access.redistribute,
        },
        items: data.items.map(mapSignalItem),
        nextCursor: data.next_cursor ?? null,
      },
    };
  } catch (error) {
    if (error instanceof WebRequestError) {
      if (error.status === 404 && error.code === 'decision_not_published') {
        return { state: 'unpublished' };
      }
      if (error.status === 400 && after) {
        return {
          state: 'cursor_expired',
          message:
            '当前信号游标与最新已发布计划不匹配（计划可能已轮换），请重置到首页读取最新信号包。',
        };
      }
    }
    throw error;
  }
}
