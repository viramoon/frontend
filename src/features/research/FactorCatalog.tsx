import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  AnalysisChart,
  AnalysisChartCredits,
} from '../../components/AnalysisChart';
import {
  researchNetworkMode,
  type Factor,
  type FactorReport,
  type ResearchAdapter,
} from '../../domain/research/adapter';
import { FixtureNotice, LoadFailure } from './ResearchStates';
import { FactorScreener } from './FactorScreener';
import { decimalDifference } from './reviewMath';
import './research.css';

const stateLabel = {
  research_only: '研究专用 · 只读',
  research: '研究中',
  out_of_sample_validation: '样本外验证',
  observe_only: '仅观察',
  backtest_selectable: '可用于配置回测',
};
const phaseLabel = {
  train: '训练',
  validation: '验证',
  out_of_sample: '样本外',
};
const digits = (value: string | null) => value ?? '不可用';
const factorKey = ({ id, version }: Factor) => `${id}@${version}`;

export function FactorCatalog({ adapter }: { adapter: ResearchAdapter }) {
  const [choice, setChoice] = useState('');
  const [search] = useSearchParams();
  const screening = search.get('view') === 'screener';
  const evaluationSearch = new URLSearchParams(search);
  evaluationSearch.delete('view');
  const screeningSearch = new URLSearchParams(search);
  screeningSearch.set('view', 'screener');
  const catalog = useQuery({
    networkMode: researchNetworkMode(adapter.source),
    gcTime: adapter.source === 'web' ? 0 : undefined,
    queryKey: ['research', adapter.source, 'factors'],
    queryFn: () => adapter.listFactors(),
  });
  const selected = choice
    ? catalog.data?.find((factor) => factorKey(factor) === choice)
    : catalog.data?.[0];

  return (
    <section className="research-page">
      <header className="research-heading">
        <div>
          <h1>因子</h1>
          <FixtureNotice
            source={adapter.source}
            detail="可在合成因子目录和评价报告中查看指标与数据覆盖示例。"
          />
        </div>
      </header>
      <nav className="research-nav factor-nav" aria-label="因子视图">
        <Link
          to={{ search: evaluationSearch.toString() }}
          aria-current={screening ? undefined : 'page'}
        >
          定义与评价
        </Link>
        <Link
          to={{ search: screeningSearch.toString() }}
          aria-current={screening ? 'page' : undefined}
        >
          筛选与排行
        </Link>
      </nav>
      {catalog.isPending && <p role="status">正在读取因子目录…</p>}
      {catalog.isError && (
        <LoadFailure error={catalog.error} retry={() => void catalog.refetch()}>
          因子目录读取失败。
        </LoadFailure>
      )}
      {catalog.data?.length === 0 && <p className="feedback">暂无因子版本。</p>}
      {screening ? (
        !catalog.isError &&
        catalog.data && (
          <FactorScreener
            adapter={adapter}
            factors={catalog.data}
            selected={selected}
            choose={setChoice}
          />
        )
      ) : !catalog.isError && catalog.data && selected ? (
        <>
          <section
            className="backtest-panel research-stack"
            aria-labelledby="factor-definition"
          >
            <div className="panel-heading research-panel-heading">
              <h2 id="factor-definition">因子定义</h2>
              <span className="job-status">{stateLabel[selected.state]}</span>
            </div>
            <div className="research-form">
              <label>
                因子版本
                <select
                  value={factorKey(selected)}
                  onChange={(event) => setChoice(event.target.value)}
                >
                  {catalog.data.map((factor) => (
                    <option key={factorKey(factor)} value={factorKey(factor)}>
                      {factor.title} · {factor.version}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <p>
              <code>{factorKey(selected)}</code>
            </p>
            <p>{selected.definition}</p>
            <dl className="research-facts">
              <div>
                <dt>数据版本</dt>
                <dd>
                  <code>{selected.dataVersion}</code>
                </dd>
              </div>
              <div>
                <dt>点时可用规则</dt>
                <dd>{selected.availability}</dd>
              </div>
              <div>
                <dt>预热</dt>
                <dd>
                  {selected.warmupSessions === null
                    ? '未提供'
                    : `${selected.warmupSessions} 个会话`}
                </dd>
              </div>
            </dl>
          </section>
          <Evaluation adapter={adapter} factor={selected} />
        </>
      ) : null}
    </section>
  );
}

function Evaluation({
  adapter,
  factor,
}: {
  adapter: ResearchAdapter;
  factor: Factor;
}) {
  const report = useQuery({
    networkMode: researchNetworkMode(adapter.source),
    gcTime: adapter.source === 'web' ? 0 : undefined,
    queryKey: [
      'research',
      adapter.source,
      'factor-report',
      factor.id,
      factor.version,
    ],
    queryFn: () =>
      adapter.factorReport({ id: factor.id, version: factor.version }),
  });
  return (
    <section
      className="backtest-panel research-stack"
      aria-labelledby="factor-evaluation"
    >
      <h2 id="factor-evaluation">因子评价</h2>
      {report.isPending && <p role="status">正在读取评价报告…</p>}
      {report.isError && (
        <LoadFailure error={report.error} retry={() => void report.refetch()}>
          评价报告读取失败。
        </LoadFailure>
      )}
      {report.data === null && <p className="job-note">该版本暂无评价报告。</p>}
      {!report.isError && report.data && (
        <>
          <p className="job-note">
            成本 {report.data.costBps} bp · 覆盖率、收益和换手均以比率展示。
          </p>
          {report.data.windows.map((window) => (
            <EvaluationWindow
              key={`${window.phase}/${window.start}/${window.end}`}
              window={window}
            />
          ))}
          {report.data.windows.some(({ decay }) =>
            decay.some(({ rankIc }) => rankIc !== null),
          ) && <AnalysisChartCredits />}
        </>
      )}
    </section>
  );
}

function EvaluationWindow({
  window,
}: {
  window: FactorReport['windows'][number];
}) {
  return (
    <div className="research-window">
      <div className="panel-heading">
        <div>
          <h3>{phaseLabel[window.phase]}</h3>
          <p className="job-note">
            {window.start} 至 {window.end}
          </p>
        </div>
        <p>
          覆盖率 <strong>{digits(window.coverage)}</strong>
          {window.scored !== undefined &&
            ` · ${window.scored} / ${window.eligible}`}
          {window.factorCoverage !== undefined &&
            ` · 因子覆盖率 ${digits(window.factorCoverage)}`}
        </p>
      </div>
      <AnalysisChart
        title={`${phaseLabel[window.phase]} Rank IC 衰减`}
        tone="positive"
        points={[...window.decay]
          .sort((left, right) => left.sessions - right.sessions)
          .map(({ sessions, rankIc }) => ({
            label: `${sessions} 会话`,
            horizon: sessions,
            value: rankIc,
          }))}
      />
      <div className="research-source-grid">
        <div
          className="result-table-wrap"
          role="region"
          aria-label={`${phaseLabel[window.phase]} IC 衰减表`}
          tabIndex={0}
        >
          <table className="result-table analysis-readouts">
            <caption>IC 衰减</caption>
            <thead>
              <tr>
                <th scope="col">期限</th>
                <th scope="col">Rank IC</th>
                <th scope="col">ICIR</th>
                <th scope="col">观测期数</th>
              </tr>
            </thead>
            <tbody>
              {window.decay.map((point) => (
                <tr key={point.sessions}>
                  <th scope="row">{point.sessions} 会话</th>
                  <td>{digits(point.rankIc)}</td>
                  <td>{digits(point.icir)}</td>
                  <td>{point.observations}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div
          className="result-table-wrap"
          role="region"
          aria-label={`${phaseLabel[window.phase]} 分位组合表`}
          tabIndex={0}
        >
          <table className="result-table">
            <caption>分位组合与等权基准</caption>
            <thead>
              <tr>
                <th scope="col">组合</th>
                <th scope="col">费前收益</th>
                <th scope="col">费后收益</th>
                <th scope="col">相对基准（百分点）</th>
                <th scope="col">换手</th>
              </tr>
            </thead>
            <tbody>
              {window.quantiles.map((bucket) => (
                <tr key={bucket.name}>
                  <th scope="row">{bucket.name}</th>
                  <td>{digits(bucket.grossReturn)}</td>
                  <td>{digits(bucket.netReturn)}</td>
                  <td>
                    <code>
                      {digits(
                        bucket.netReturn === null ||
                          window.benchmarkNetReturn === null
                          ? null
                          : decimalDifference(
                              bucket.netReturn,
                              window.benchmarkNetReturn,
                              2,
                            ),
                      )}
                    </code>
                  </td>
                  <td>{digits(bucket.turnover)}</td>
                </tr>
              ))}
              <tr>
                <th scope="row">等权基准</th>
                <td>—</td>
                <td>{digits(window.benchmarkNetReturn)}</td>
                <td>—</td>
                <td>—</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
