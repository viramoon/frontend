import { useState } from 'react';
import {
  labMetricDelta,
  metricText,
  parameterChanges,
  type LabConfig,
  type LabRun,
  type LabStrategy,
} from '../../domain/research/strategyLab';

export function ParameterComparison({
  strategy,
  current,
  prior,
  factors,
}: {
  strategy: LabStrategy;
  current: LabConfig;
  prior?: LabRun;
  factors: string[];
}) {
  const [expanded, toggle] = useState(false);
  const options = [
    { label: '原始配置', config: strategy.config },
    ...(strategy.best
      ? [{ label: '最高分参数', config: strategy.best.config }]
      : []),
    ...(strategy.active
      ? [{ label: '本地信号', config: strategy.active.config }]
      : []),
    ...(prior ? [{ label: '上次回测', config: prior.config }] : []),
  ];
  const [selected, pick] = useState('原始配置');
  const baseline = options.find((o) => o.label === selected) ?? options[0];
  const changes = parameterChanges(baseline.config, current, factors);
  return (
    <div className="lab-changes">
      <button
        type="button"
        aria-expanded={expanded}
        onClick={() => toggle(!expanded)}
      >
        参数差异 · 相对{baseline.label}变更 {changes.length} 项
        {expanded ? ' ▴' : ' ▾'}
      </button>
      {expanded && (
        <>
          <label>
            对照配置{' '}
            <select
              value={baseline.label}
              onChange={(e) => pick(e.currentTarget.value)}
            >
              {options.map((o) => (
                <option key={o.label}>{o.label}</option>
              ))}
            </select>
          </label>
          {changes.length === 0 ? (
            <p className="lab-muted">当前参数与对照一致。</p>
          ) : (
            <div
              className="lab-table-scroll"
              role="region"
              aria-label="参数差异明细"
              tabIndex={0}
            >
              <table>
                <thead>
                  <tr>
                    <th>参数</th>
                    <th>{baseline.label}</th>
                    <th>当前值</th>
                  </tr>
                </thead>
                <tbody>
                  {changes.map(({ name, before, after }, i) => (
                    <tr key={i}>
                      <th scope="row">{name}</th>
                      <td>{before}</td>
                      <td>{after}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </div>
  );
}
export function RunComparison({
  prior,
  current,
}: {
  prior: LabRun;
  current: LabRun;
}) {
  const rows: readonly {
    name: string;
    a: string;
    b: string;
    delta: ReturnType<typeof labMetricDelta>;
  }[] = [
    {
      name: '验证段 Sharpe',
      a: metricText(prior.validation_sharpe, false),
      b: metricText(current.validation_sharpe, false),
      delta: labMetricDelta(
        prior.validation_sharpe,
        current.validation_sharpe,
        'ratio',
      ),
    },
    ...(prior.validation_metrics && current.validation_metrics
      ? [
          {
            name: '验证段年化收益',
            a: metricText(prior.validation_metrics.annual_return),
            b: metricText(current.validation_metrics.annual_return),
            delta: labMetricDelta(
              prior.validation_metrics.annual_return,
              current.validation_metrics.annual_return,
              'percent',
            ),
          },
          {
            name: '验证段最大回撤',
            a: metricText(prior.validation_metrics.max_drawdown),
            b: metricText(current.validation_metrics.max_drawdown),
            delta: labMetricDelta(
              prior.validation_metrics.max_drawdown,
              current.validation_metrics.max_drawdown,
              'percent',
              true,
            ),
          },
          {
            name: '验证段交易笔数',
            a: String(prior.validation_metrics.trades),
            b: String(current.validation_metrics.trades),
            delta: labMetricDelta(
              prior.validation_metrics.trades,
              current.validation_metrics.trades,
              'int',
            ),
          },
        ]
      : []),
    {
      name: '全期 Sharpe',
      a: metricText(prior.metrics.sharpe, false),
      b: metricText(current.metrics.sharpe, false),
      delta: labMetricDelta(
        prior.metrics.sharpe,
        current.metrics.sharpe,
        'ratio',
      ),
    },
    {
      name: '全期年化收益',
      a: metricText(prior.metrics.annual_return),
      b: metricText(current.metrics.annual_return),
      delta: labMetricDelta(
        prior.metrics.annual_return,
        current.metrics.annual_return,
        'percent',
      ),
    },
    {
      name: '全期累计收益',
      a: metricText(prior.metrics.total_return),
      b: metricText(current.metrics.total_return),
      delta: labMetricDelta(
        prior.metrics.total_return,
        current.metrics.total_return,
        'percent',
      ),
    },
    {
      name: '最大回撤',
      a: metricText(prior.metrics.max_drawdown),
      b: metricText(current.metrics.max_drawdown),
      delta: labMetricDelta(
        prior.metrics.max_drawdown,
        current.metrics.max_drawdown,
        'percent',
        true,
      ),
    },
    {
      name: 'P95 回撤',
      a: metricText(prior.metrics.p95_drawdown),
      b: metricText(current.metrics.p95_drawdown),
      delta: labMetricDelta(
        prior.metrics.p95_drawdown,
        current.metrics.p95_drawdown,
        'percent',
        true,
      ),
    },
    {
      name: '全期交易笔数',
      a: String(prior.metrics.trades),
      b: String(current.metrics.trades),
      delta: labMetricDelta(
        prior.metrics.trades,
        current.metrics.trades,
        'int',
      ),
    },
  ];
  return (
    <details className="lab-changes" open>
      <summary>与上次回测对照</summary>
      <div className="lab-table-scroll">
        <table>
          <thead>
            <tr>
              <th>指标</th>
              <th title={prior.run_id}>上次 · {prior.run_id.slice(0, 6)}</th>
              <th title={current.run_id}>
                本次 · {current.run_id.slice(0, 6)}
              </th>
              <th>变化 (Δ)</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ name, a, b, delta }) => (
              <tr key={name}>
                <th scope="row">{name}</th>
                <td>{a}</td>
                <td>{b}</td>
                <td data-delta-tone={delta?.tone}>
                  {delta ? delta.text : '—'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}
