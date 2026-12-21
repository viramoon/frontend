import { useEffect, useState } from 'react';
import type {
  OptionFlowObservation,
  OptionFlowObservationPage,
  OptionFlowVerificationPage,
  ProductPolicy,
  VerifiedTrade,
} from '../../../api/generated/types.gen';
import {
  optionFlowWindowSize,
  watchOptionFlow,
  type OptionFlowStatus,
  type OptionFlowView,
} from '../../../api/optionsFlowWeb';
import { DataState, displayDataTime } from '../../../components/TerminalStates';
import { decimalKeys } from '../decimal';
import { FlowTable, FlowTableView, type FlowTableEntry } from '../FlowTable';
import { Source, unknownReading } from './ReadComponents';

const liveStatus: Record<OptionFlowStatus, string> = {
  connecting: '正在连接观察流',
  live: '正在接收实时观察',
  reconnecting: '观察流已断开，正在续传 · 已确认观察保留',
  recovering: '观察流已重置，正在读取恢复快照',
  retryingSnapshot: '实时观察上游不可用，正在重试恢复快照',
  snapshotRestored: '上次实时观察上游不可用，快照已恢复，正在确认实时连接',
  pending: '实时观察待接入',
  denied: '无权查看实时观察',
  unavailable: '实时观察上游不可用，等待重试',
};

function liveEntry({
  id,
  observation,
  access,
}: OptionFlowView['rows'][number]) {
  return observationTableEntry(id, observation, access);
}

export function LiveFlow({ conId }: { conId: number }) {
  const [view, setView] = useState<OptionFlowView>({
    status: 'connecting',
    rows: [],
  });
  useEffect(() => watchOptionFlow(conId, setView), [conId]);
  return (
    <section aria-labelledby="live-observations">
      <h3 id="live-observations">实时观察 · 合约 {conId}</h3>
      <p
        role={
          view.status === 'unavailable' ||
          view.status === 'retryingSnapshot' ||
          view.status === 'denied'
            ? 'alert'
            : 'status'
        }
      >
        {view.status === 'live' && (
          <span className="terminal-live-dot" aria-hidden="true" />
        )}
        {liveStatus[view.status]}
      </p>
      {view.status === 'live' && view.rows.length === 0 && (
        <DataState kind="empty" title="暂无实时观察线索" />
      )}
      {view.rows.length === optionFlowWindowSize && (
        <p>
          当前显示最近 {optionFlowWindowSize} 条观察。更早的观察可按 UTC
          时间区间查询。
        </p>
      )}
      {view.rows.length > 0 && (
        <FlowTableView
          label="实时观察流水"
          entries={view.rows}
          toEntry={liveEntry}
        />
      )}
    </section>
  );
}

export function ObservationRows({ page }: { page: OptionFlowObservationPage }) {
  return (
    <>
      {page.items.length === 0 ? (
        <DataState kind="empty" title="所选区间暂无观察线索" />
      ) : (
        <FlowTable
          label="观察流水"
          entries={page.items.map((item, index) => {
            const { clue } = item;
            return observationTableEntry(
              `${clue.generation}/${clue.observed_at}/${clue.observation.kind}/${index}`,
              item,
            );
          })}
        />
      )}
      <Source access={page.access} at={page.as_of} />
    </>
  );
}

function observationTableEntry(
  id: string,
  item: OptionFlowObservation,
  access?: ProductPolicy,
): FlowTableEntry {
  const { clue } = item;
  const evidence = clue.observation;
  const volume = evidence.kind === 'volume_increase';
  return {
    id,
    time: clue.observed_at,
    contract: (
      <span className="flow-contract-number">
        ConId {clue.con_id}
        <br /> <time dateTime={clue.cohort.expiry}>{clue.cohort.expiry}</time>
      </span>
    ),
    kind: volume ? '累计放量' : '报价异动',
    direction: '方向未知',
    premium: volume ? (evidence.evidence.estimated_premium ?? null) : null,
    estimated: true,
    status: '待历史核验',
    evidence: <ObservationEvidence item={item} access={access} />,
  };
}

function ObservationEvidence({
  item: { clue, coverage, budget },
  access,
}: {
  item: OptionFlowObservation;
  access?: ProductPolicy;
}) {
  return (
    <>
      {access && <Source access={access} />}
      <p>
        观察代次 {clue.generation} · 观察时间{' '}
        <time dateTime={clue.observed_at}>
          {displayDataTime(clue.observed_at)}
        </time>{' '}
        · 置信度未知
      </p>
      <p>
        规则 {clue.rule_version} · 乘数 {clue.multiplier} · 调度状态{' '}
        {budget.phase}
      </p>
      {clue.observation.kind === 'volume_increase' ? (
        <p>
          实测累计量差 {clue.observation.evidence.delta_contracts} ·
          估计权利金额{' '}
          {clue.observation.evidence.estimated_premium ?? unknownReading} ·
          单笔规模未知
        </p>
      ) : (
        <p>
          实测价差 {clue.observation.evidence.spread} · 典型价差{' '}
          {clue.observation.evidence.typical_spread}
        </p>
      )}
      <CoverageEvidence coverage={coverage} />
    </>
  );
}

function CoverageEvidence({
  coverage,
}: {
  coverage: OptionFlowObservation['coverage'];
}) {
  if (!coverage) return <p>订阅覆盖未知</p>;
  return (
    <>
      <p>
        订阅区间 {coverage.covered.length} · 未订阅 {coverage.uncovered.length}{' '}
        · 覆盖未知 {coverage.unknown.length}
      </p>
      {coverage.uncovered.length > 0 && (
        <ul aria-label="未订阅时间段">
          {coverage.uncovered.map(({ start, end }) => (
            <li key={`${start}/${end}`}>
              {displayDataTime(start)} 至 {displayDataTime(end)}（不含末端）
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

const verificationStatuses = {
  active: '已核验',
  pending_verification: '待历史核验',
  superseded: '已被替换',
  cancelled: '已取消',
  applied_cancellation: '取消已应用',
  unresolved_amendment: '更正待解析',
  non_trade_marker: '非成交标记',
} satisfies Record<VerifiedTrade['status'], string>;

const verificationDirections = {
  estimated_buy: '推测主动买',
  estimated_sell: '推测主动卖',
  unknown: '方向未知',
} satisfies Record<VerifiedTrade['inference']['direction'], string>;

const verificationConditions = {
  regular: '普通成交',
  complex_leg: '明确多腿',
  provider_sweep: '成交条件',
  provider_block: '成交条件',
  correction: '更正',
  cancellation: '取消',
} as const;

function reachesThreshold(
  value: string | null,
  threshold: string | null | undefined,
) {
  if (value === null || threshold == null) return false;
  const [amount, floor] = decimalKeys([value, threshold]);
  return amount >= floor;
}

export function VerificationRows({
  page,
}: {
  page: OptionFlowVerificationPage;
}) {
  return (
    <>
      <p>
        已核验 {page.counts.verified} · 方向未知 {page.counts.unknown} ·
        不可用区间 {page.counts.unavailable_intervals} · 待核验区间{' '}
        {page.counts.pending_intervals}
      </p>
      {page.trades.length === 0 ? (
        <DataState kind="empty" title="所选区间暂无核验成交" />
      ) : (
        <FlowTable
          label="核验流水"
          entries={page.trades.map((entry) =>
            verificationTableEntry(
              entry,
              page.con_id,
              page.observation_coverage,
            ),
          )}
        />
      )}
      <Source access={page.access} at={page.verified_at} />
      {page.trades.length === 0 && (
        <CoverageEvidence coverage={page.observation_coverage} />
      )}
      {page.issues.length > 0 && (
        <ul aria-label="核验缺口">
          {page.issues.map((issue, index) => (
            <li key={`${issue.start}/${issue.kind}/${index}`}>
              {displayDataTime(issue.start)} 至 {displayDataTime(issue.end)} ·{' '}
              {issue.kind} · {issue.reason}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

function verificationTableEntry(
  entry: VerifiedTrade,
  conId: number,
  coverage: OptionFlowVerificationPage['observation_coverage'],
): FlowTableEntry {
  const { trade, status, inference, condition, suspected_scale } = entry;
  const mapped =
    condition.meaning.status === 'mapped'
      ? condition.meaning.condition
      : undefined;
  const canceled = status === 'cancelled' || status === 'applied_cancellation';
  const premium = canceled ? null : (entry.premium ?? null);
  const marks: string[] = [];
  if (mapped === 'provider_sweep') marks.push('sweep 条件');
  if (mapped === 'provider_block') marks.push('block 条件');
  else if (
    status === 'active' &&
    reachesThreshold(
      trade.row.quantity,
      suspected_scale.block_contracts_threshold,
    )
  )
    marks.push('疑似 block');
  return {
    id: `${trade.batch.requested_start}/${trade.batch.page}/${trade.row.occurred_at}/${trade.occurrence}`,
    time: trade.row.occurred_at,
    contract: <span className="flow-contract-number">ConId {conId}</span>,
    kind: mapped ? verificationConditions[mapped] : '未映射或缺失',
    direction: verificationDirections[inference.direction],
    premium,
    status: verificationStatuses[status],
    marks,
    largePremium:
      status === 'active' &&
      reachesThreshold(
        premium,
        suspected_scale.institution_scale_premium_threshold,
      ),
    evidence: <VerificationEvidence entry={entry} coverage={coverage} />,
  };
}

function VerificationEvidence({
  entry,
  coverage,
}: {
  entry: VerifiedTrade;
  coverage: OptionFlowVerificationPage['observation_coverage'];
}) {
  const {
    trade,
    status,
    inference,
    condition,
    premium,
    link,
    suspected_scale,
  } = entry;
  return (
    <>
      <p>
        记录定位 · 第 {trade.batch.page} 页 · 同秒第 {trade.occurrence} 笔
      </p>
      <p>
        成交时间 {displayDataTime(trade.row.occurred_at)} · 成交{' '}
        {trade.row.price} × {trade.row.quantity} · 记录状态 {status}
      </p>
      <p>
        场所 {trade.row.exchange} · 取得时间{' '}
        {displayDataTime(trade.batch.obtained_at)} · 原报权利金额{' '}
        {premium ?? unknownReading}
      </p>
      <p>
        方向 {inference.direction} · 置信度 {inference.confidence} ·{' '}
        {inference.reason} · 规则 {inference.rule_version}
      </p>
      <CoverageEvidence coverage={coverage} />
      <p>
        原始条件 {trade.row.special_conditions || '无'} · 映射{' '}
        {condition.mapping_version} ·{' '}
        {condition.meaning.status === 'mapped'
          ? condition.meaning.condition
          : condition.meaning.status}
      </p>
      {inference.quote && (
        <p>
          报价证据 {inference.quote.quote.row.bid ?? unknownReading} /{' '}
          {inference.quote.quote.row.ask ?? unknownReading} ·{' '}
          {inference.quote.age_ms} ms
        </p>
      )}
      {link && (
        <p>
          成交关联 {link.action.kind} ·{' '}
          {link.action.kind === 'original'
            ? link.action.native_id
            : `关联 ${link.action.target_native_id} · 修订 ${link.action.revision}`}
        </p>
      )}
      <p>
        规模判定 {suspected_scale.block_contracts_threshold ?? unknownReading}
        （大宗合约阈值） /{' '}
        {suspected_scale.institution_scale_premium_threshold ?? unknownReading}
        （机构规模金额阈值）
      </p>
    </>
  );
}
