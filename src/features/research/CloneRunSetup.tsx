import { useQuery } from '@tanstack/react-query';
import { useId, useState } from 'react';
import {
  researchNetworkMode,
  type ResearchAdapter,
  type RunRequest,
} from '../../domain/research/adapter';
import { LoadFailure } from './ResearchStates';
import { RunSetup } from './RunSetup';
import type { RunSubmission } from './useRunSubmission';

export function CloneRunSetup({
  adapter,
  request,
  submission,
}: {
  adapter: ResearchAdapter;
  request: RunRequest;
  submission: RunSubmission;
}) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const { id, version, contentSha256 } = request.revision;
  const compiled = useQuery({
    enabled: open,
    queryKey: [
      'research',
      adapter.source,
      'run-clone-plan',
      id,
      version,
      contentSha256,
    ],
    queryFn: () =>
      adapter.compile({ kind: 'registered', selection: { id, version } }),
    networkMode: researchNetworkMode(adapter.source),
    gcTime: adapter.source === 'web' ? 0 : undefined,
  });
  const plan =
    compiled.isSuccess && compiled.data.kind === 'compiled'
      ? compiled.data.plan
      : undefined;
  const revisionMatches =
    plan &&
    plan.revision.id === id &&
    plan.revision.version === version &&
    plan.revision.contentSha256 === contentSha256;

  return (
    <div className="research-stack">
      <div className="backtest-actions">
        <button
          type="button"
          aria-controls={panelId}
          aria-expanded={open}
          onClick={() => setOpen((value) => !value)}
        >
          {open ? '收起复制参数' : '复制参数并调整'}
        </button>
      </div>
      <div id={panelId} hidden={!open}>
        {open && (
          <div className="research-stack">
            <p className="job-note">
              调整后可手动提交新作业。策略配置仍使用原登记版本。
            </p>
            {compiled.isPending && (
              <p role="status">
                {compiled.isPaused
                  ? '离线，等候校验原策略版本。'
                  : '正在校验原策略版本…'}
              </p>
            )}
            {compiled.isError && (
              <LoadFailure
                error={compiled.error}
                retry={() => void compiled.refetch()}
              >
                原策略版本校验失败。
              </LoadFailure>
            )}
            {compiled.isSuccess && compiled.data.kind === 'invalid' && (
              <div role="alert" className="research-diagnostics">
                <p>原策略版本无法通过校验。</p>
                <ul>
                  {compiled.data.diagnostics.map(({ code, message }, index) => (
                    <li key={`${code}-${index}`}>
                      {code} · {message}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {plan && !revisionMatches && (
              <p role="alert" className="job-message">
                当前策略内容与原作业版本不一致，无法复制此作业。
              </p>
            )}
            {plan && revisionMatches && (
              <RunSetup
                adapter={adapter}
                plan={plan}
                initial={request}
                submission={submission}
              />
            )}
          </div>
        )}
      </div>
    </div>
  );
}
