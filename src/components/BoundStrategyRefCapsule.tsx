import type { ComponentProps } from 'react';
import { StrategyRefCapsule } from './EntityPopover';
import {
  versionRef,
  type AccountStrategies,
} from '../domain/accountStrategies';
import { boundStrategyRef } from '../domain/research/lineage';
import { useAdminSession } from '../hooks/useAdminProduct';
import { usePaperBindings } from '../hooks/usePaperBindings';

export function BoundStrategyRefCapsule({
  catalog,
  ...props
}: ComponentProps<typeof StrategyRefCapsule> & {
  catalog?: AccountStrategies;
}) {
  const session = useAdminSession();
  const enabled =
    !props.replay && Boolean(session?.products?.includes('strategy_research'));
  const documents = usePaperBindings(enabled);
  const strategyRef = boundStrategyRef(props.strategyRef);
  // Only an approved execution identity establishes the plan digest. A
  // version-matched document supplies the independent historical link.
  const approved = catalog?.strategies.find(
    (item) =>
      versionRef(item) === props.strategyRef &&
      item.strategy_digest === props.digest?.replace(/^sha256:/i, ''),
  );
  const paper = approved?.kind === 'minute';
  const revision =
    paper && documents.isSuccess
      ? documents.data.find(
          (doc) =>
            doc.id === approved.strategy_id &&
            doc.version === approved.strategy_version,
        )
      : undefined;
  return (
    <StrategyRefCapsule
      {...props}
      strategyRef={strategyRef}
      paper={paper}
      digest={paper ? revision?.content_sha256 : props.digest}
      approvedPlanDigest={paper ? approved.strategy_digest : undefined}
    />
  );
}
