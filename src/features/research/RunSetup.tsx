import { useQuery } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  researchHref,
  researchNetworkMode,
  type CompiledPlan,
  type ResearchAdapter,
  type RunRequest,
} from '../../domain/research/adapter';
import {
  firstRunDay,
  lastRunEnd,
  runWindow,
} from '../../domain/research/runWindow';
import { LoadFailure } from './ResearchStates';
import type { RunSubmission } from './useRunSubmission';

type SetupProps = {
  adapter: ResearchAdapter;
  plan: CompiledPlan;
  submission: RunSubmission;
  initial?: RunRequest;
};

export function RunSetup({ adapter, plan, submission, initial }: SetupProps) {
  return adapter.source === 'web' && adapter.register ? (
    <WebRunForm plan={plan} submission={submission} initial={initial} />
  ) : (
    <RunForm
      adapter={adapter}
      plan={plan}
      submission={submission}
      initial={initial}
    />
  );
}

function WebRunForm({
  plan,
  submission,
  initial,
}: Omit<SetupProps, 'adapter'>) {
  const original = initial && runWindow(initial);
  const [start, setStart] = useState(original?.start ?? '');
  const [end, setEnd] = useState(original?.end ?? '');
  const [search] = useSearchParams();
  const window = runWindow({ start, end });
  return (
    <section
      className="backtest-panel research-stack"
      aria-labelledby="launch-strategy-heading"
    >
      <h2 id="launch-strategy-heading">配置回测</h2>
      <p>
        日线来源 <code>{plan.bars}</code> · 点时股票池{' '}
        <code>{plan.universe}</code>
      </p>
      {initial && !original && !window && (
        <p role="alert">原作业时间窗无效，请重新选择 UTC 起止日期。</p>
      )}
      <form
        className="research-form"
        onSubmit={(event) => {
          event.preventDefault();
          if (window && !submission.busy && !submission.pending)
            void submission.create({
              revision: plan.revision,
              datasetId: plan.bars,
              ...window,
            });
        }}
      >
        <fieldset disabled={submission.busy || Boolean(submission.pending)}>
          <div className="research-source-grid">
            <label>
              开始日（UTC）
              <input
                type="date"
                required
                min={firstRunDay}
                max="2100-12-31"
                value={start}
                onChange={(event) => setStart(event.target.value)}
              />
            </label>
            <label>
              结束日（UTC，不含）
              <input
                type="date"
                required
                min={start || firstRunDay}
                max={lastRunEnd}
                value={end}
                onChange={(event) => setEnd(event.target.value)}
              />
            </label>
          </div>
          <div className="backtest-actions">
            <button
              type="submit"
              className="submit-backtest"
              disabled={!window}
            >
              提交配置回测
            </button>
            <Link to={researchHref('/backtests?view=strategy', search)}>
              打开配置作业列表
            </Link>
          </div>
        </fieldset>
      </form>
    </section>
  );
}

function RunForm({ adapter, plan, submission, initial }: SetupProps) {
  const [search] = useSearchParams();
  const datasets = useQuery({
    networkMode: researchNetworkMode(adapter.source),
    gcTime: adapter.source === 'web' ? 0 : undefined,
    queryKey: [
      'research',
      adapter.source,
      'datasets',
      plan.bars,
      plan.universe,
    ],
    queryFn: () =>
      adapter.listDatasets({ bars: plan.bars, universe: plan.universe }),
  });
  const [datasetId, setDatasetId] = useState(initial?.datasetId);
  const [chosenWindow, setWindowIndex] = useState<number>();
  const dataset = datasetId
    ? (datasets.data?.find(({ id }) => id === datasetId) ??
      (initial ? datasets.data?.[0] : undefined))
    : datasets.data?.[0];
  const copiedWindow =
    initial && dataset?.id === initial.datasetId
      ? dataset.windows.findIndex(
          ({ start, end }) => start === initial.start && end === initial.end,
        )
      : -1;
  const windowIndex = chosenWindow ?? (initial ? copiedWindow : 0);
  const window = dataset?.windows[windowIndex];

  function start(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!dataset || !window || submission.pending) return;
    void submission.create({
      revision: plan.revision,
      datasetId: dataset.id,
      ...window,
    });
  }

  return (
    <section
      className="backtest-panel research-stack"
      aria-labelledby="launch-strategy-heading"
    >
      <h2 id="launch-strategy-heading">配置回测</h2>
      {datasets.isPending && <p role="status">正在读取匹配的数据集…</p>}
      {datasets.isError && (
        <LoadFailure
          error={datasets.error}
          retry={() => void datasets.refetch()}
        >
          数据集读取失败。
        </LoadFailure>
      )}
      {datasets.data && !datasets.data.length && (
        <p>该策略版本暂无匹配的数据集。</p>
      )}
      {datasets.data && dataset && (
        <form className="research-form" onSubmit={start}>
          <fieldset disabled={submission.busy || Boolean(submission.pending)}>
            <div className="research-source-grid">
              <label>
                数据集
                <select
                  value={dataset.id}
                  onChange={(event) => {
                    setDatasetId(event.target.value);
                    setWindowIndex(initial ? -1 : 0);
                  }}
                >
                  {datasets.data.map(({ id, title }) => (
                    <option key={id} value={id}>
                      {title}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                时间窗（结束日不含）
                <select
                  value={windowIndex}
                  onChange={(event) =>
                    setWindowIndex(Number(event.target.value))
                  }
                >
                  {initial && (
                    <option value={-1} disabled>
                      选择可用时间窗
                    </option>
                  )}
                  {dataset.windows.map(({ start, end }, index) => (
                    <option key={`${start}/${end}`} value={index}>
                      {start} 至 {end}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            {initial && copiedWindow < 0 && chosenWindow === undefined && (
              <p>原数据集或时间窗当前不可用，请选择可用时间窗。</p>
            )}
            {!dataset.windows.length && <p>该数据集暂无可选时间窗。</p>}
            <div className="backtest-actions">
              <button
                type="submit"
                className="submit-backtest"
                disabled={!window}
              >
                {adapter.source === 'fixture' ? '运行示例回测' : '提交配置回测'}
              </button>
              <Link to={researchHref('/backtests?view=strategy', search)}>
                打开配置作业列表
              </Link>
            </div>
          </fieldset>
        </form>
      )}
    </section>
  );
}
