import { useState } from 'react';
import {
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
  const rows = [
    [
      '验证段 Sharpe',
      metricText(prior.validation_sharpe, false),
      metricText(current.validation_sharpe, false),
    ],
    ...(prior.validation_metrics && current.validation_metrics
      ? [
          [
            '验证段年化收益',
            metricText(prior.validation_metrics.annual_return),
            metricText(current.validation_metrics.annual_return),
          ],
          [
            '验证段最大回撤',
            metricText(prior.validation_metrics.max_drawdown),
            metricText(current.validation_metrics.max_drawdown),
          ],
          [
            '验证段交易笔数',
            String(prior.validation_metrics.trades),
            String(current.validation_metrics.trades),
          ],
        ]
      : []),
    [
      '全期 Sharpe',
      metricText(prior.metrics.sharpe, false),
      metricText(current.metrics.sharpe, false),
    ],
    [
      '全期年化收益',
      metricText(prior.metrics.annual_return),
      metricText(current.metrics.annual_return),
    ],
    [
      '全期累计收益',
      metricText(prior.metrics.total_return),
      metricText(current.metrics.total_return),
    ],
    [
      '最大回撤',
      metricText(prior.metrics.max_drawdown),
      metricText(current.metrics.max_drawdown),
    ],
    [
      'P95 回撤',
      metricText(prior.metrics.p95_drawdown),
      metricText(current.metrics.p95_drawdown),
    ],
    [
      '全期交易笔数',
      String(prior.metrics.trades),
      String(current.metrics.trades),
    ],
  ];
  return (
    <details className="lab-changes" open>
      <summary>与上次回测对照</summary>
      <table>
        <thead>
          <tr>
            <th>指标</th>
            <th title={prior.run_id}>上次 · {prior.run_id.slice(0, 6)}</th>
            <th title={current.run_id}>本次 · {current.run_id.slice(0, 6)}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(([name, a, b]) => (
            <tr key={name}>
              <th scope="row">{name}</th>
              <td>{a}</td>
              <td>{b}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </details>
  );
}
