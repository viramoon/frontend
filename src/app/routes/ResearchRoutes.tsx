import { useParams, useSearchParams } from 'react-router-dom';
import { StrategyWorkbench } from '../../features/research/StrategyWorkbench';
import type { ResearchAdapter } from '../../domain/research/adapter';
import { isLegacyStrategyLink } from '../../features/research/legacyStrategyLinks';
import '../../features/research/research.css';
import type { RunSubmission } from '../../features/research/useRunSubmission';
import { AdminProductAccess } from './AdminProductAccess';
import { ResearchReplayRedirect } from './ResearchReplayRedirect';

type ResearchProps = { adapter: ResearchAdapter; submission: RunSubmission };

export function StrategyDetail({
  adapter,
  submission,
  guarded,
}: ResearchProps & { guarded: boolean }) {
  const { id } = useParams();
  const [search] = useSearchParams();
  const fallback =
    guarded && id && isLegacyStrategyLink(id, search.get('version')) ? (
      <ResearchReplayRedirect />
    ) : undefined;
  const workbench = (
    <StrategyWorkbench
      key={id}
      adapter={adapter}
      routeId={id}
      submission={submission}
      missingVersion={fallback}
    />
  );
  return guarded ? (
    <AdminProductAccess
      title="策略详情"
      product="strategy_research"
      deniedFallback={fallback}
    >
      {workbench}
    </AdminProductAccess>
  ) : (
    workbench
  );
}

export { StrategyWorkbench };
