import { EquityCurveReadings } from './LabCurves';
import { originalPoints } from '../../domain/research/labCurves';
import { useViewportTiers } from '../../hooks/useViewportTiers';
import { Link } from 'react-router-dom';
import {
  barWidths,
  labHref,
  labMetricDelta,
  metricText,
  positiveScore,
  sameValue,
  type LabRun,
} from '../../domain/research/strategyLab';

import { RunComparison } from './LabComparison';
export type FactorNames = Map<
  string,
  { title: string; ref: string; gateOnly: boolean }
>;
function Percent({ value }: { value: string | null }) {
  return (
    <data value={value ?? ''} title={value ?? '无可用样本'}>
      {metricText(value)}
    </data>
  );
}
export function LabResults({
  run,
  names,
  prior,
  showCurve = true,
}: {
  run: LabRun;
  names: FactorNames;
  prior?: LabRun;
  showCurve?: boolean;
}) {
  const m = run.metrics;
  const v = run.validation_metrics && {
    ...run.validation_metrics,
    sharpe: run.validation_sharpe,
  };
  const sharpeGen = v
    ? labMetricDelta(m.sharpe, v.sharpe, 'ratio', false)
    : null;
  const annualGen = v
    ? labMetricDelta(m.annual_return, v.annual_return, 'percent', false)
    : null;
  const ddGen = v
    ? labMetricDelta(m.max_drawdown, v.max_drawdown, 'percent', true)
    : null;
  return (
    <>
      <div className="lab-heading">
        <h2>回测表现</h2>
        <span className="lab-muted">
          {run.training_periods && v
            ? '训练 ' +
              run.training_periods +
              ' 期 · 验证 ' +
              run.validation_periods +
              ' 期'
            : '开发样本'}
        </span>
      </div>
      {showCurve && run.equity_curve && run.validation_start && (
        <EquityCurveReadings
          points={run.equity_curve}
          original={originalPoints(run)}
          validationStart={run.validation_start}
        />
      )}
      {v ? (
        <>
          {(sharpeGen || annualGen || ddGen) && (
            <div className="lab-generalization-strip" aria-hidden="true">
              <small>样本外泛化差 (验证 − 全期)</small>
              {sharpeGen && (
                <span data-tone={sharpeGen.tone}>
                  Sharpe Δ {sharpeGen.text}
                </span>
              )}
              {annualGen && (
                <span data-tone={annualGen.tone}>年化 Δ {annualGen.text}</span>
              )}
              {ddGen && <span data-tone={ddGen.tone}>回撤 Δ {ddGen.text}</span>}
            </div>
          )}
          <div
            className="lab-table-scroll"
            role="region"
            aria-label="全期与验证段回测指标"
            tabIndex={0}
          >
            <table className="lab-periods">
              <thead>
                <tr>
                  <th>指标</th>
                  <th>全期</th>
                  <th>验证段</th>
                </tr>
              </thead>
              <tbody>
                {(
                  [
                    ['Sharpe', 'sharpe'],
                    ['年化收益', 'annual_return'],
                    ['累计收益', 'total_return'],
                    ['最大回撤', 'max_drawdown'],
                    ['P95 回撤', 'p95_drawdown'],
                    ['交易笔数', 'trades'],
                  ] as const
                ).map(([name, field]) => (
                  <tr key={field}>
                    <th scope="row">{name}</th>
                    {[m, v].map((metrics, index) => (
                      <td key={index}>
                        {field === 'trades' ? (
                          metrics.trades
                        ) : field === 'sharpe' ? (
                          <data
                            value={metrics.sharpe ?? ''}
                            title={metrics.sharpe ?? ''}
                          >
                            {metricText(metrics.sharpe, false)}
                          </data>
                        ) : (
                          <Percent value={metrics[field]} />
                        )}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      ) : (
        <>
          <dl className="lab-metrics">
            <div>
              <dt>全期 Sharpe</dt>
              <dd title={m.sharpe ?? ''}>{metricText(m.sharpe, false)}</dd>
            </div>
            <div>
              <dt>年化收益</dt>
              <dd>
                <Percent value={m.annual_return} />
              </dd>
            </div>
            <div>
              <dt>最大回撤</dt>
              <dd>
                <Percent value={m.max_drawdown} />
              </dd>
            </div>
            <div>
              <dt>全期交易笔数</dt>
              <dd>{m.trades}</dd>
            </div>
            <div>
              <dt>累计收益</dt>
              <dd>
                <Percent value={m.total_return} />
              </dd>
            </div>
            <div>
              <dt>P95 回撤</dt>
              <dd>
                <Percent value={m.p95_drawdown} />
              </dd>
            </div>
          </dl>
          <div className="lab-validation">
            <strong>验证段 Sharpe</strong>
            <span className="lab-muted">末段 30%</span>
            <data
              value={run.validation_sharpe ?? ''}
              title={run.validation_sharpe ?? '无可用结果'}
            >
              {metricText(run.validation_sharpe, false)}
            </data>
          </div>
        </>
      )}
      {m.trades === 0 ? (
        <p className="lab-disabled">
          全期没有交易，验证段也没有交易。请核对门槛、仓位和入场条件。
        </p>
      ) : v?.trades === 0 ? (
        <p className="lab-disabled">
          验证段没有交易。全期成交均来自训练段，此次结果不参与参数排名。
        </p>
      ) : run.validation_sharpe === null ? (
        <p className="lab-disabled">
          验证段 Sharpe 不可用。
          {v
            ? '验证段有交易，请检查有效收益样本和波动。'
            : '可能没有交易，或收益波动不足。服务未提供验证段交易笔数。'}
        </p>
      ) : !positiveScore(run.validation_sharpe) ? (
        <p className="lab-disabled">
          验证段 Sharpe 未超过零。即使排名最高，也不代表获得正收益。
        </p>
      ) : null}
      <p className="lab-muted">
        全期包括训练段和验证段。验证段参与参数比较，未作为独立留出测试。破折号表示指标不可用。
      </p>
      {prior && <RunComparison prior={prior} current={run} />}
      <FactorGuide />
      {run.factors.map((f) => (
        <FactorTable key={f.id} factor={f} entry={names.get(f.id)} />
      ))}
    </>
  );
}
export function FactorGuide() {
  return (
    <>
      <h3>因子五段收益</h3>
      <p className="lab-muted">
        用训练段的可用因子值确定分界。验证段按当期因子值分组，统计标的次期开盘到收盘的原始收益，未计入门槛、仓位、止损或成本。
        P95 指仅在 Q5 持有、其余时段空仓时，回撤深度的第 95 百分位。
      </p>
    </>
  );
}
export function FactorTable({
  factor: f,
  entry,
  gateOnly = entry?.gateOnly,
}: {
  factor: LabRun['factors'][number];
  entry: { title: string; ref: string; gateOnly: boolean } | undefined;
  gateOnly?: boolean;
}) {
  const viewport = useViewportTiers();
  const cuts = f.cutpoints;
  const total = f.quintiles.reduce((sum, q) => sum + q.count, 0);
  const sparse = f.quintiles.filter((q) => q.count <= 1);
  const widths = barWidths(f.quintiles.map((q) => q.mean_return));
  return (
    <figure {...viewport} className="lab-distribution" key={f.id}>
      <figcaption className="lab-heading">
        {entry ? (
          <Link to={labHref(entry.ref)}>{entry.title} ↗</Link>
        ) : (
          <strong>{f.id}</strong>
        )}
        <span>
          P95 回撤 <Percent value={f.p95_drawdown} />
        </span>
      </figcaption>
      {gateOnly && (
        <p className="lab-muted">
          此前提因子仅决定是否通过筛选，计分权重为零。离散取值可能使分界重合，最高状态也可能落在中间档。
        </p>
      )}
      {f.quintiles[4].count === 0 && (
        <p className="lab-sparse">Q5 没有样本，无法计算该因子的 P95 回撤。</p>
      )}
      <div className="lab-heading">
        <small>验证样本 · {total} 期</small>
        <small>各档样本数占比</small>
      </div>
      {!!total && (
        <div className="lab-samples" aria-hidden="true">
          {f.quintiles.map(
            (q) =>
              q.count > 0 && (
                <span
                  key={q.bucket}
                  style={{ flexGrow: q.count }}
                  title={'Q' + q.bucket + ' · ' + q.count + ' 期'}
                >
                  {q.count * 10 >= total ? 'Q' + q.bucket : ''}
                </span>
              ),
          )}
        </div>
      )}
      {sparse.length > 0 && (
        <p className="lab-sparse">
          {sparse
            .map((q) => 'Q' + q.bucket + ' 仅 ' + q.count + ' 期')
            .join('，')}
          。样本不足以判断稳定性。
        </p>
      )}
      {cuts && (
        <details className="lab-cuts">
          <summary>
            训练段分界值
            {cuts.some((v, i) => i > 0 && sameValue(v, cuts[i - 1]))
              ? ' · 存在重合边界'
              : ''}
          </summary>
          <dl>
            {cuts.map((value, i) => (
              <div key={i}>
                <dt>P{(i + 1) * 20}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
        </details>
      )}
      <table>
        {cuts && (
          <caption>按 P20、P40、P60、P80 划分，等于边界的值归入左侧。</caption>
        )}
        <thead>
          <tr>
            <th>分组</th>
            <th>平均收益</th>
            <th>样本数</th>
          </tr>
        </thead>
        <tbody>
          {f.quintiles.map((q, i) => (
            <tr key={q.bucket}>
              <th scope="row">
                Q{q.bucket}
                {q.count === 0 ? (
                  <small>空档</small>
                ) : q.count === 1 ? (
                  <small>单样本</small>
                ) : null}
              </th>
              <td>
                <div className="lab-return">
                  <span className="lab-track" aria-hidden="true">
                    <i
                      className={
                        q.mean_return?.startsWith('-') ? 'loss' : 'gain'
                      }
                      style={{ width: 'calc(' + widths[i] + ' / 2)' }}
                    />
                  </span>
                  <Percent value={q.mean_return} />
                </div>
                {cuts && (
                  <span className="lab-band">
                    {'(' +
                      (cuts[i - 1] ?? '−∞') +
                      ', ' +
                      (cuts[i] !== undefined ? cuts[i] + ']' : '+∞)')}
                  </span>
                )}
              </td>
              <td>{q.count}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}
