import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import {
  AnalysisChart,
  AnalysisChartCredits,
} from '../../components/AnalysisChart';
import { ObjectRefCapsule } from '../../components/EntityPopover';
import { ResearchLineageView } from '../../components/ResearchLineageView';
import {
  researchNetworkMode,
  type Factor,
  type FactorReport,
  type ResearchAdapter,
} from '../../domain/research/adapter';
import { requestedObjectRef } from '../../domain/research/lineage';
import { useResearchLineage } from '../../hooks/useResearchLineage';
import { FixtureNotice, LoadFailure } from './ResearchStates';
import { FactorScreener, FactorVersion, factorKey } from './FactorScreener';
import { useStudyLink } from '../../hooks/useStudyLink';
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

export function FactorCatalog({ adapter }: { adapter: ResearchAdapter }) {
  const { target, follow, lost } = useStudyLink();
  const { state } = useLocation();
  const [choice, setChoice] = useState('');
  const [search] = useSearchParams();
  const urlObjectRef = requestedObjectRef(search);
  const lineage = useResearchLineage({
    currentPage: 'factors',
    category: 'factors',
    enabled: adapter.source === 'web',
  });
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
  const link =
    target?.page === 'factor' && adapter.source === 'web' && !choice
      ? target
      : undefined;
  const linkState =
    link || (lost && !choice) ? { researchLink: state?.researchLink } : null;
  const urlMatchedFactor =
    urlObjectRef?.kind === 'factor_definition'
      ? catalog.data?.find(
          (factor) =>
            factor.id === urlObjectRef.id &&
            factor.version === urlObjectRef.version,
        )
      : undefined;
  const selected = link
    ? catalog.data?.find(
        (f) =>
          factorKey(f) === link.factor && f.studyReports?.includes(link.report),
      )
    : choice
      ? catalog.data?.find((factor) => factorKey(factor) === choice)
      : lost
        ? undefined
        : urlObjectRef !== undefined
          ? urlMatchedFactor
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
          state={linkState}
          aria-current={screening ? undefined : 'page'}
        >
          定义与评价
        </Link>
        <Link
          to={{ search: screeningSearch.toString() }}
          state={linkState}
          aria-current={screening ? 'page' : undefined}
        >
          筛选与排行
        </Link>
      </nav>
      {adapter.source === 'web' && <ResearchLineageView {...lineage} />}
      {catalog.isPending && <p role="status">正在读取因子目录…</p>}
      {catalog.isError && (
        <LoadFailure error={catalog.error} retry={() => void catalog.refetch()}>
          因子目录读取失败。
        </LoadFailure>
      )}
      {catalog.data?.length === 0 && <p className="feedback">暂无因子版本。</p>}
      {(choice || link || lost || urlObjectRef !== undefined) &&
        catalog.isSuccess &&
        !selected && (
          <div className="backtest-panel research-stack">
            <p role="alert">
              {choice
                ? '所选因子版本已不可用。'
                : link || lost
                  ? '未找到同一因子版本与已批准报告。'
                  : '未找到链接中的因子版本。'}
              {catalog.data.length > 0 && '请重新选择因子版本。'}
            </p>
            {!screening && (
              <FactorVersion factors={catalog.data} choose={setChoice} />
            )}
          </div>
        )}
      {adapter.source === 'web' &&
        catalog.isSuccess &&
        selected &&
        !!selected.studyReports?.length && (
          <section
            className="backtest-panel research-stack"
            aria-label="因子审核记录"
          >
            <h2>因子审核记录</h2>
            <p>
              {factorKey(selected)} · {stateLabel[selected.state]} ·
              人工审核引用仅关联已复核的日线报告，仍须独立评价。
            </p>
            {selected.studyReports.map((report) => (
              <div key={report} className="study-factor">
                <code>study:{report}</code>
                <button
                  className="refresh"
                  type="button"
                  onClick={() => follow({ page: 'report', report })}
                >
                  核对日线报告
                </button>
              </div>
            ))}
          </section>
        )}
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
            <FactorVersion
              factors={catalog.data}
              selected={selected}
              choose={setChoice}
            />
            <p className="research-entity-row">
              <ObjectRefCapsule
                objectRef={{
                  kind: 'factor_definition',
                  id: selected.id,
                  version: selected.version,
                  digest:
                    urlObjectRef?.id === selected.id &&
                    urlObjectRef.version === selected.version
                      ? urlObjectRef.digest
                      : '',
                }}
                label={factorKey(selected)}
                replay={adapter.source === 'fixture'}
                onInspectLineage={
                  adapter.source === 'web'
                    ? (ref) => {
                        lineage.onSelectRef(ref);
                        if (!lineage.open) lineage.onToggle(true);
                      }
                    : undefined
                }
              />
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
  const studyDataVersion = factor.studyReports?.length
    ? factor.dataVersion
    : undefined;
  const report = useQuery({
    networkMode: researchNetworkMode(adapter.source),
    gcTime: adapter.source === 'web' ? 0 : undefined,
    queryKey: [
      'research',
      adapter.source,
      'factor-report',
      factor.id,
      factor.version,
      studyDataVersion,
    ],
    queryFn: () =>
      adapter.factorReport({
        id: factor.id,
        version: factor.version,
        studyDataVersion,
      }),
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
