import { memo, useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { requestStatus } from '../../api/adminWeb';
import {
  checkedCurve,
  curveRequest,
  CurvePermissionChanged,
  type CurveReader,
  type CurveSelection,
} from '../../api/labCurveEvidence';
import { SeriesReadings } from '../../components/ResearchReadings';
import { OperationError } from '../../domain/operations';
import { originalPoints } from '../../domain/research/labCurves';
import type { LabPoint } from '../../domain/research/strategyLab';
import { useAdminSession } from '../../hooks/useAdminProduct';
import './lab-curves.css';

export const EquityCurveReadings = memo(function EquityCurveReadings({
  points,
  validationStart,
  original,
}: {
  points: readonly LabPoint[];
  validationStart: string;
  original: number | null;
}) {
  const hasBenchmark = points.some((p) => p.benchmark_return !== undefined);
  const series: {
    title: string;
    read: (point: LabPoint) => string | undefined;
  }[] = [
    { title: '累计收益', read: (p: LabPoint) => p.total_return },
    { title: '回撤深度', read: (p: LabPoint) => p.drawdown },
  ];
  if (hasBenchmark) {
    series.push({ title: '买入持有基准', read: (p) => p.benchmark_return });
  }
  return (
    <>
      <h3>全期路径</h3>
      <p>
        收益与回撤按小数显示。{original !== null && <>原始 {original} 点，</>}
        当前展示 {points.length} 点。
      </p>
      <div className="lab-curve-legend" aria-hidden="true">
        <span className="lab-curve-pill" data-segment="train">
          <i className="lab-curve-swatch" />
          训练期（样本内分界前）
        </span>
        <span className="lab-curve-pill" data-segment="oos">
          <i className="lab-curve-swatch" />
          样本外验证走廊（自 {validationStart} 起）
        </span>
        <span
          className="lab-curve-pill"
          data-segment={hasBenchmark ? 'benchmark' : 'strategy-only'}
        >
          {hasBenchmark && <i className="lab-curve-swatch" />}
          {hasBenchmark ? '叠加买入持有基准' : '仅策略净值与回撤'}
        </span>
      </div>
      <SeriesReadings
        title="全期收益与回撤"
        rows={points}
        zeroLine
        axis={{
          title: points[0]?.at ? '时间（UTC）' : '交易日',
          read: (p) => p.at ?? p.date,
        }}
        series={series}
        validationStart={validationStart}
        truncated={original !== null && original > points.length}
      />
    </>
  );
});

type CurveProps = {
  selection: CurveSelection;
  read?: CurveReader;
  onAccessChange: (expired: boolean) => void;
};

export function StudyCurve(props: CurveProps) {
  const session = useAdminSession();
  if (
    session &&
    (session.offline ||
      session.failed ||
      session.signOut ||
      !session.products?.includes('strategy_research'))
  )
    return <p role="alert">当前会话无法展示研究曲线。</p>;
  const { study, round, index } = props.selection;
  const identity = JSON.stringify([
    session?.generation,
    study,
    round.number,
    round.digest,
    round.projection_digest,
    index,
    round.trials[index].curve_digest,
  ]);
  return <SelectedCurve key={identity} {...props} identity={identity} />;
}

function SelectedCurve({
  selection,
  identity,
  read,
  onAccessChange,
}: CurveProps & { identity: string }) {
  const [requested, request] = useState(false);
  const { round, index } = selection;
  const preview = round.trials[index];
  const current = curveRequest(selection);
  const query = useQuery({
    queryKey: ['research', 'web', 'strategy-lab', 'study-curve', identity],
    enabled: requested && !!current && !!read,
    queryFn: async ({ signal }) => {
      if (!current || !read) throw new Error('无法核对试验引用。');
      const evidence = await read(current, signal);
      signal.throwIfAborted();
      const curve = await checkedCurve(selection, evidence);
      signal.throwIfAborted();
      return curve;
    },
    retry: false,
    gcTime: 0,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
  const status = requestStatus(query.error);
  const expired =
    status === 401 ||
    status === 403 ||
    (query.error instanceof OperationError && query.error.code === 'forbidden');
  // A stale round or a withdrawn input can invalidate a visible benchmark
  // before the next ledger read. Discard it while checking the projection.
  const changed =
    query.error instanceof CurvePermissionChanged ||
    ((status === 409 || status === 422) &&
      preview.curve.some((p) => p.benchmark_return !== undefined));
  useEffect(() => {
    if (expired || changed) onAccessChange(expired);
  }, [expired, changed, onAccessChange]);
  if (expired || changed)
    return <p role="alert">曲线许可已改变，正在重新核对研究记录。</p>;
  const detailed = requested && query.isSuccess && query.isFetchedAfterMount;
  return (
    <>
      {round.projection_digest && (
        <p>当前许可仅允许显示策略路径，未展示逐点基准。</p>
      )}
      <EquityCurveReadings
        points={detailed ? query.data : preview.curve}
        original={originalPoints(preview.result)}
        validationStart={
          round.data.validation_start_at ?? round.data.validation_start
        }
      />
      {!detailed &&
        (current && read ? (
          <>
            {query.isError && (
              <p role="status">无法核对更多曲线明细，保留已核对的预览。</p>
            )}
            <button
              type="button"
              disabled={query.isFetching}
              onClick={() => (requested ? void query.refetch() : request(true))}
            >
              {query.isFetching
                ? '正在核对曲线…'
                : requested
                  ? '重试读取曲线明细'
                  : '读取曲线明细'}
            </button>
          </>
        ) : (
          preview.curve_digest && <p>本次仅提供已发布的预览。</p>
        ))}
      <details>
        <summary>曲线摘要</summary>
        {preview.curve_digest && (
          <>
            <small>原始曲线</small>
            <code>{preview.curve_digest}</code>
          </>
        )}
        <small>归档轮次</small>
        <code>{round.digest}</code>
        {round.projection_digest && (
          <>
            <small>可见轮次</small>
            <code>{round.projection_digest}</code>
          </>
        )}
      </details>
    </>
  );
}
