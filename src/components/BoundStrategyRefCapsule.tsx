import type { ComponentProps } from 'react';
import { StrategyRefCapsule } from './EntityPopover';
import { boundStrategyRef } from '../domain/research/lineage';
import { useAdminSession } from '../hooks/useAdminProduct';
import { usePaperBindings } from '../hooks/usePaperBindings';

export function BoundStrategyRefCapsule(
  props: ComponentProps<typeof StrategyRefCapsule>,
) {
  const session = useAdminSession();
  const catalog = usePaperBindings(
    !props.replay && Boolean(session?.products?.includes('strategy_research')),
  );
  const strategyRef = boundStrategyRef(props.strategyRef);
  const paper = catalog.data?.some(
    (item) =>
      item.id + '@' + item.version === strategyRef &&
      item.content_sha256 === props.digest?.replace(/^sha256:/i, ''),
  );
  return (
    <StrategyRefCapsule {...props} strategyRef={strategyRef} paper={paper} />
  );
}
