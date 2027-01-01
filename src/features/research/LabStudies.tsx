import { planHref } from '../../domain/research/studies';
import {
  matchesReference,
  requestedObjectRef,
  setObjectRef,
} from '../../domain/research/lineage';
import {
  labWindow,
  type CurveTrial,
  type CurveRound,
} from '../../domain/research/labCurves';
import { useViewportTiers } from '../../hooks/useViewportTiers';
import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import type {
  Ledger,
  Study,
  Round,
  Trial,
  Reference,
} from '../../api/labStudiesWeb';
import {
  compareDecimals,
  decimalBarPercent,
  decimalSign,
  formatStat,
  maxDecimalMagnitude,
  signedDecimalDelta,
} from '../../domain/decimal';
import {
  labHref,
  labMetricDelta,
  labRef,
  labModes,
  labSizes,
  metricText,
  parameterChanges,
  type LabCatalog,
  type LabStrategy,
} from '../../domain/research/strategyLab';
import { LabResults, type FactorNames } from './LabResults';
import {
  Evidence,
  LedgerTableScroll,
  ModelSummary,
  ValidationPath,
} from './LabEvidence';
import './lab-studies.css';

const verdict = {
  pending: '待评议',
  retain: '保留假设',
  reject: '未通过',
  revise: '需要修订',
  inconclusive: '证据不足',
  aborted: '已中止',
};
const venues = {
  local_worker: '本地计算',
  simulated_colab: '本机模拟 Colab · 未在云端验收',
  hosted_colab: '托管 Colab',
};
const strategyRef = (t: Trial) =>
  labRef('strategy', { id: t.result.strategy_id, version: t.result.version });
const ident = (r: Reference) => r.id + ' · v' + r.version;
const same = (a: Reference, b: Reference) =>
  a.id === b.id && a.version === b.version;
const stamp = (s: string) => s.replace('T', ' ').replace(/Z$/, ' UTC');
export function studiesHref(s?: Study, r?: Round, i?: number) {
  const params = new URLSearchParams({ library: 'lab', view: 'research' });
  if (s) params.set('study', s.id);
  if (s?.object_ref) setObjectRef(params, s.object_ref);
  if (r) params.set('round', r.digest);
  if (i !== undefined) params.set('trial', String(i + 1));
  return '/strategies?' + params;
}

export function RelatedStudies({
  ledger,
  object,
  catalog,
}: {
  ledger: Ledger;
  object: string;
  catalog: LabCatalog;
}) {
  const links = ledger.studies.flatMap((s) => {
    if (s.documents.some((d) => labRef('document', d) === object))
      return [{ title: s.title, context: '研究依据', url: studiesHref(s) }];
    return s.rounds.flatMap((r) => {
      const i = r.trials.findIndex(
        (t) =>
          t.replayable &&
          (strategyRef(t) === object ||
            t.factors.some((f) => labRef('factor', f) === object)),
      );
      return i < 0
        ? []
        : [
            {
              title: s.title,
              context: '第 ' + r.number + ' 轮 · ' + verdict[r.verdict],
              url: studiesHref(s, r, i),
            },
          ];
    });
  });
  const models =
    ledger.scope && ledger.scope === catalog.scope
      ? ledger.models.filter(
          (m) =>
            m.strategy_id !== null &&
            m.strategy_version !== null &&
            labRef('strategy', {
              id: m.strategy_id,
              version: m.strategy_version,
            }) === object,
        )
      : [];
  return (
    <>
      {links.length > 0 && (
        <nav aria-label="关联研究" className="lab-links">
          {links.map((l) => (
            <Link key={l.url} to={l.url}>
              <small>研究记录 · {l.context}</small>
              <strong>{l.title} ↗</strong>
            </Link>
          ))}
        </nav>
      )}
      <ModelSummary models={models} current />
    </>
  );
}

function resolve(c: LabCatalog | undefined, t: Trial) {
  const key = strategyRef(t);
  const names: FactorNames = new Map();
  if (!c || !t.replayable) return { names };
  const strategy = c.strategies.find((s) => labRef('strategy', s) === key);
  for (const f of t.factors) {
    const item = c.factors.find((v) => same(f, v));
    if (!item) continue;
    names.set(f.id, {
      title: item.title + ' · v' + f.version,
      ref: labRef('factor', f),
      gateOnly: item.gate_only === true,
    });
  }
  const valid =
    strategy &&
    strategy.factor_ids.length === t.factors.length &&
    strategy.factor_ids.every((id, i) => {
      const factor = names.get(id);
      if (!factor || id !== t.factors[i].id) return false;
      const refs = c.links.filter(
        (l) =>
          l.from === key &&
          l.relation === 'uses' &&
          l.to.startsWith('factor:' + id + '@'),
      );
      return refs.length
        ? refs.every((l) => l.to === factor.ref)
        : c.factors.filter((v) => v.id === id).length === 1;
    });
  return { names, strategy: valid ? strategy : undefined };
}

type LoadTrial = (
  s: LabStrategy,
  t: Trial,
  names: FactorNames,
  back: string,
) => void;

function SignedBar({ value, scale }: { value: string | null; scale: string }) {
  const sign = decimalSign(value);
  return (
    <span
      aria-hidden="true"
      className="ledger-zero"
      data-sign={sign ?? 'missing'}
    >
      {sign !== null && sign !== 0 && (
        <span style={{ width: `${decimalBarPercent(value, scale) / 2}%` }} />
      )}
    </span>
  );
}

function TrialOverview({
  study,
  round,
  selected,
}: {
  study: Study;
  round: Round;
  selected: number;
}) {
  const scale = maxDecimalMagnitude(
    round.trials.map((t) => t.result.validation_metrics.total_return),
  );
  const unit = round.data.frequency === '1m' ? '根分钟线' : '期';
  return (
    <nav
      id="lab-trials"
      tabIndex={-1}
      aria-label="试验组合"
      className="ledger-nav ledger-trials"
    >
      <div className="lab-heading">
        <h3>同轮验证期对照</h3>
        <small>
          收益以中线为零，左负右正，条长按本轮最大绝对收益缩放。选择方案核对明细。
        </small>
      </div>
      {round.trials.map((t, i) => {
        const m = t.result.validation_metrics;
        const name = `${i + 1}. ${t.label}`;
        const mode = labModes[t.result.config.mode];
        const holding =
          t.holding_bars === undefined ? null : `${t.holding_bars} ${unit}`;
        const horizon = `${t.horizon_days} ${unit}`;
        const gain = metricText(m.total_return);
        const drawdown = metricText(m.max_drawdown);
        const coverage =
          t.missing_signals === undefined
            ? null
            : t.funnel.periods - t.missing_signals + ' / ' + t.funnel.periods;
        return (
          <Link
            key={i}
            to={studiesHref(study, round, i)}
            aria-current={i === selected ? 'page' : undefined}
            aria-label={[
              name,
              mode,
              `最多持有 ${holding ?? '未记录'}`,
              `前瞻 ${horizon}`,
              `验证收益 ${m.total_return === null ? '无读数' : gain}`,
              `最大回撤 ${m.max_drawdown === null ? '无读数' : drawdown}`,
              `成交 ${m.trades}`,
              `信号覆盖 ${coverage ?? '未记录'}`,
            ].join('，')}
          >
            <span>
              <strong>{name}</strong>
              <small>
                {mode} · 最多持有 {holding ?? '—'} · 前瞻 {horizon}
              </small>
            </span>
            <span>
              <strong>验证收益 {gain}</strong>
              <SignedBar value={m.total_return} scale={scale} />
            </span>
            <span>
              <span>
                最大回撤 {drawdown} · 成交 {m.trades}
              </span>
              <small>信号覆盖 {coverage ?? '—'}</small>
            </span>
          </Link>
        );
      })}
    </nav>
  );
}

function TrialCompare({
  round: r,
  index,
  catalog: c,
}: {
  round: Round;
  index: number;
  catalog?: LabCatalog;
}) {
  const [base, setBase] = useState(index === 0 ? 1 : 0);
  const t = r.trials[index],
    a = t.result,
    b = r.trials[base];
  const conf = a.config;
  const factorNames = t.factors.map((f) => ident(f));
  const aligned =
    b &&
    b.factors.length === t.factors.length &&
    t.factors.every((f, i) => same(f, b.factors[i]));
  const changes = b
    ? parameterChanges(b.result.config, conf, aligned ? factorNames : [])
    : [];
  if (b) {
    for (const [name, before, after] of [
      ['持有期', b.holding_bars, t.holding_bars],
      ['因子前瞻期', b.horizon_days, t.horizon_days],
      ['前瞻分组主因子', ident(b.primary_factor), ident(t.primary_factor)],
    ] as const) {
      if (before !== after)
        changes.push({
          name,
          before: String(before ?? '未记录'),
          after: String(after ?? '未记录'),
        });
    }
  }
  const label = (trial: Trial) =>
    trial.label + ' · ' + labModes[trial.result.config.mode];
  return (
    <section className="lab-panel">
      <h3>参数与对照</h3>
      <div className="ledger-grid">
        <div>
          <small>组合与仓位</small>
          <p>
            {labModes[conf.mode]} · {labSizes[conf.sizing]}
            {conf.sizing === 'fixed_percent'
              ? ' ' + metricText(conf.percent)
              : conf.sizing === 'fixed_amount'
                ? ' ' + conf.amount
                : ''}
          </p>
        </div>
        <div>
          <small>阈值与成本</small>
          <p>
            入场 {conf.threshold} · 止损 {metricText(conf.stop_loss)} · 单边{' '}
            {conf.cost_bps} bp
          </p>
        </div>
      </div>
      <p className="lab-muted">
        初始资金 {conf.initial_cash}。
        {conf.mode === 'neural' ? '手工神经网络，参数由实验指定。' : ''}
        不同策略的交易成本、资金与因子可能不同。
      </p>
      <div className="ledger-table">
        <table>
          <thead>
            <tr>
              <th>输入因子与版本</th>
              <th>权重</th>
              <th>筛选门槛</th>
            </tr>
          </thead>
          <tbody>
            {t.factors.map((f, i) => {
              const found = t.replayable && c?.factors.find((v) => same(v, f));
              return (
                <tr key={i}>
                  <th scope="row">
                    {found ? (
                      <Link to={labHref(labRef('factor', f), found.object_ref)}>
                        {found.title} · v{found.version} ↗
                      </Link>
                    ) : (
                      ident(f)
                    )}
                  </th>
                  <td>{conf.mode === 'neural' ? '按节点' : conf.weights[i]}</td>
                  <td>
                    {conf.mode === 'sequential' ? conf.gates[i] : '未使用'}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {b ? (
        <>
          <label className="ledger-compare">
            选择对照{' '}
            <select
              value={base}
              onChange={(e) => setBase(Number(e.target.value))}
            >
              {r.trials.map(
                (v, i) =>
                  i !== index && (
                    <option key={i} value={i}>
                      {i + 1}. {label(v)}
                    </option>
                  ),
              )}
            </select>
          </label>
          <small>
            变化 = 当前第 {index + 1} 组 − 对照第 {base + 1} 组「{b.label}」
          </small>
          <LedgerTableScroll name="验证期对照明细" className="lab-table-scroll">
            <table className="lab-periods">
              <thead>
                <tr>
                  <th>验证期</th>
                  <th>对照</th>
                  <th>当前</th>
                  <th>变化 (Δ)</th>
                </tr>
              </thead>
              <tbody>
                {(
                  [
                    ['累计收益', 'total_return', 'percent', false],
                    ['夏普', 'sharpe', 'ratio', false],
                    ['最大回撤', 'max_drawdown', 'percent', true],
                    ['成交笔数', 'trades', 'int', false],
                  ] as const
                ).map(([title, key, kind, lowerIsBetter]) => {
                  const value = (run: Trial['result']) =>
                    key === 'sharpe'
                      ? run.validation_sharpe
                      : run.validation_metrics[key];
                  const before = value(b.result);
                  const after = value(a);
                  const delta = labMetricDelta(
                    before,
                    after,
                    kind,
                    lowerIsBetter,
                  );
                  return (
                    <tr key={key}>
                      <th scope="row">{title}</th>
                      {[before, after].map((v, i) => (
                        <td key={i}>
                          {typeof v === 'number'
                            ? v
                            : metricText(v, key !== 'sharpe')}
                        </td>
                      ))}
                      <td data-delta-tone={delta?.tone}>
                        {delta ? delta.text : '—'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </LedgerTableScroll>
          {!aligned && (
            <p>
              输入因子或顺序不同，不逐项比较因子权重与门槛。对照输入为{' '}
              {b.factors.map(ident).join('、')}。
            </p>
          )}
          {changes.length ? (
            <details open={changes.length <= 5}>
              <summary>参数变化 · {changes.length} 项</summary>
              {changes.map((d, i) => (
                <p key={i}>
                  {d.name} {d.before} → {d.after}
                </p>
              ))}
            </details>
          ) : aligned ? (
            <p>两组的已记录参数相同。</p>
          ) : null}
        </>
      ) : (
        <p className="lab-muted">本轮只有一组试验，暂无同样本对照。</p>
      )}
    </section>
  );
}

function TrialView({
  round: r,
  study: s,
  index,
  catalog: c,
  scope,
  load,
  onAccessChange,
}: {
  onAccessChange: StudyPage['onAccessChange'];
  round: Round;
  study: Study;
  index: number;
  catalog?: LabCatalog;
  scope: Ledger['scope'];
  load?: LoadTrial;
}) {
  const t = r.trials[index];
  const { holding_bars, missing_signals, missing_labels }: CurveTrial = t;
  const minute = r.data.frequency === '1m';
  const { names, strategy } = resolve(c, t);
  const ready =
    strategy?.ready && c?.dataset && scope === r.scope && scope === c.scope;
  const f = t.funnel,
    run = t.result,
    m = run.validation_metrics;
  const msg = !t.replayable
    ? '定制研究或未获准复跑。仅保留本轮证据。'
    : !scope || !c?.scope
      ? '当前目录或样本绑定不可用，仅展示历史记录。'
      : scope !== r.scope || scope !== c.scope
        ? '当前样本与登记范围不一致。历史结果可读，请勿跨样本复跑。'
        : !strategy
          ? '目录缺少对应策略或精确因子版本，仅展示历史记录。'
          : '当前开发样本或策略尚未就绪。';
  return (
    <>
      <section className="lab-panel ledger-summary">
        <div className="lab-heading">
          <h3>{t.label}</h3>
          {strategy ? (
            <Link to={labHref(strategyRef(t), strategy.object_ref)}>
              {strategy.title} · v{strategy.version} ↗
            </Link>
          ) : (
            <span>
              {run.strategy_id} · v{run.version}
            </span>
          )}
        </div>
        <dl className="ledger-kpis">
          {[
            ['验证期收益', metricText(m.total_return)],
            ['验证期夏普', metricText(run.validation_sharpe, false)],
            ['最大回撤', metricText(m.max_drawdown)],
            ['成交 / 止损', m.trades + ' / ' + t.stops],
          ].map(([l, v]) => (
            <div key={l}>
              <dt>{l}</dt>
              <dd>{v}</dd>
            </div>
          ))}
        </dl>
        {ready && strategy && load ? (
          <div className="lab-heading">
            <button
              className="lab-primary"
              type="button"
              onClick={() => load(strategy, t, names, studiesHref(s, r, index))}
            >
              载入参数并调试
            </button>
            <small>需要手动运行新回测，不会启用信号或执行。</small>
          </div>
        ) : (
          <p className="lab-disabled">{msg}</p>
        )}
        <details>
          <summary>核对运行与样本摘要</summary>
          <small>验证期收益 / 最大回撤（原始比率）</small>
          <code>
            {m.total_return ?? '—'} / {m.max_drawdown ?? '—'}
          </code>
          <small>运行</small>
          <code>{run.run_id}</code>
          <small>样本绑定</small>
          <code>{r.scope}</code>
          <small>数据</small>
          <code>{r.data.digest}</code>
        </details>
      </section>
      <ValidationPath
        trial={t}
        selection={{ study: s.id, round: r, index }}
        onAccessChange={onAccessChange}
      />
      <section className="lab-panel">
        <h3>验证期筛选过程</h3>
        {holding_bars !== undefined && (
          <p>
            最多持有 {holding_bars} {minute ? '根分钟线' : '期'}
            ，触发止损时可提前退出。
          </p>
        )}
        {missing_signals !== undefined && <p>缺失信号 {missing_signals} 期</p>}
        <p className="lab-muted">
          从左到右逐层筛选，先核对前提，再检查分数，最后按仓位和资金条件建仓。0
          表示没有符合条件的观测，长横线表示没有读数。
        </p>
        <ol className="ledger-flow">
          {(
            [
              ['验证总期数', f.periods],
              ['通过前提', f.passed_gates],
              ['通过评分', f.passed_score],
              ['实际建仓', f.funded],
            ] as const
          ).map(([l, v], stageIdx) => {
            const pct =
              f.periods > 0
                ? Math.min(100, Math.round((v * 100) / f.periods))
                : 0;
            return (
              <li key={l} data-funnel-stage={stageIdx}>
                <small>{l}</small>
                <strong>{v}</strong>
                {f.periods > 0 && (
                  <span className="ledger-funnel-bar" aria-hidden="true">
                    <i style={{ width: `${pct}%` }} />
                  </span>
                )}
              </li>
            );
          })}
        </ol>
        <p className="lab-muted">
          {missing_signals === f.periods && f.periods > 0
            ? '验证期全部缺失信号。'
            : f.passed_gates === 0
              ? '所有观测均被前提条件排除。'
              : f.passed_score === 0
                ? '没有观测满足评分条件。'
                : f.funded === 0
                  ? '有符合条件的信号，未形成有效仓位。'
                  : f.passed_score === f.funded
                    ? '通过评分的时点均已新开仓。'
                    : '通过评分后有 ' +
                      (f.passed_score - f.funded) +
                      ' 期未新开仓。' +
                      (holding_bars && holding_bars > 1
                        ? '可能已持仓或剩余窗口不足，还需核对逐期记录。'
                        : '')}
          止损触发 {t.stops} 次。
        </p>
      </section>
      <TrialCompare round={r} index={index} catalog={c} />
      <section className="lab-panel">
        <h3>
          因子前瞻 · {t.horizon_days} {minute ? '根分钟线' : '日'}
        </h3>
        <p>{ident(t.primary_factor)} 按训练期边界分组</p>
        <p className="lab-muted">
          {minute ? (
            <>下一根分钟线开盘到第 {t.horizon_days} 根分钟线收盘</>
          ) : (
            <>次日开盘到第 {t.horizon_days} 日收盘</>
          )}
          的标的原始收益。窗口可重叠，只用于描述信号，不能视为策略收益。没有完整窗口时不计入。
        </p>
        {missing_labels !== undefined && <p>缺失标签 {missing_labels} 期</p>}
        <div
          className="lab-table-scroll"
          tabIndex={0}
          role="region"
          aria-label="因子前瞻分组明细"
        >
          <table className="lab-periods">
            <thead>
              <tr>
                <th>分组</th>
                <th>有效窗口</th>
                <th>平均收益</th>
              </tr>
            </thead>
            <tbody>
              {(() => {
                const horizonScale = maxDecimalMagnitude(
                  t.horizon_groups.map((item) => item.mean_return ?? null),
                );
                return t.horizon_groups.map((q) => (
                  <tr key={q.bucket}>
                    <th>Q{q.bucket}</th>
                    <td>{q.count}</td>
                    <td
                      className="ledger-horizon-cell"
                      title={q.mean_return ?? ''}
                    >
                      <span>{metricText(q.mean_return ?? null)}</span>
                      <SignedBar
                        value={q.mean_return ?? null}
                        scale={horizonScale}
                      />
                    </td>
                  </tr>
                ));
              })()}
            </tbody>
          </table>
        </div>
        {t.horizon_groups.every((q) => !q.count) && (
          <p>
            {missing_labels
              ? '已到期的窗口均缺少可配对信号，方向未知。'
              : '没有完整的前瞻窗口，方向未知。'}
          </p>
        )}
      </section>
      <section className="lab-panel">
        <LabResults run={run} names={names} showCurve={false} />
      </section>
    </>
  );
}

const reviewLabels = {
  pending: '待核查',
  clear: '已核查，未发现问题',
  issue: '发现问题',
  blocked: '存在阻塞',
};
function Review({ round: r }: { round: Round }) {
  const section = useRef<HTMLElement>(null);
  const { hash } = useLocation();
  useEffect(() => {
    if (hash !== '#lab-feedback') return;
    section.current?.focus({ preventScroll: true });
    section.current?.scrollIntoView?.({ block: 'start' });
  }, [hash, r.digest]);
  return (
    <section
      className="lab-panel"
      id="lab-feedback"
      tabIndex={-1}
      ref={section}
    >
      <div className="lab-heading">
        <h3>框架与数据反馈</h3>
        <Link to="/strategies?library=lab&view=feedback">查看全部研究反馈</Link>
        <small>本轮执行失败 {r.failure_count} 次</small>
      </div>
      <p className="lab-muted">
        执行失败次数统计本轮重试或中止前的失败。待核查表示尚无意见，不能当作检查通过。
      </p>
      <div className="ledger-grid">
        {(['framework', 'data'] as const).map((key) => {
          const note = r.feedback[key];
          return (
            <div className="ledger-review" key={key}>
              <h4>{key === 'framework' ? '研究框架' : '研究数据'}</h4>
              <strong className={'ledger-verdict ledger-' + note.status}>
                {reviewLabels[note.status]}
              </strong>
              {note.status === 'pending' ? (
                <p>尚未提交核查意见。</p>
              ) : (
                <>
                  <p>{note.observation}</p>
                  {note.impact && (
                    <div>
                      <small>影响</small>
                      <p>{note.impact}</p>
                    </div>
                  )}
                  {note.follow_up && (
                    <div>
                      <small>后续处理</small>
                      <p>{note.follow_up}</p>
                    </div>
                  )}
                </>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}

function bestRoundSharpe(round: Round): string | null {
  let best: string | null = null;
  for (const trial of round.trials) {
    const sharpe = trial.result.validation_sharpe ?? null;
    if (sharpe === null) continue;
    if (best === null || (compareDecimals(sharpe, best) ?? 0) > 0) {
      best = sharpe;
    }
  }
  return best;
}

function isCausalLineageLinked(
  byDigest: ReadonlyMap<string, Round>,
  focusDigest: string | null,
  candidateDigest: string,
): boolean {
  if (!focusDigest || focusDigest === candidateDigest) return false;
  const reaches = (start: string, target: string) => {
    const visited = new Set<string>();
    let cur = byDigest.get(start);
    while (cur?.parent && !visited.has(cur.parent)) {
      if (cur.parent === target) return true;
      visited.add(cur.parent);
      cur = byDigest.get(cur.parent);
    }
    return false;
  };
  return (
    reaches(focusDigest, candidateDigest) ||
    reaches(candidateDigest, focusDigest)
  );
}

function RoundProgressionTrack({
  study,
  rounds,
  activeRound,
}: {
  study: Study;
  rounds: readonly Round[];
  activeRound?: Round;
}) {
  const viewport = useViewportTiers();
  const [hoveredDigest, setHoveredDigest] = useState<string | null>(null);
  if (rounds.length < 2) return null;
  const chronological = [...rounds].sort((a, b) => a.number - b.number);
  const byDigest = new Map(chronological.map((item) => [item.digest, item]));
  const sharpes = chronological.map(bestRoundSharpe);
  const sharpeByDigest = new Map(
    chronological.map((item, idx) => [item.digest, sharpes[idx]]),
  );
  const maxSharpe = maxDecimalMagnitude(sharpes);

  return (
    <section
      {...viewport}
      className="lab-panel ledger-progression"
      aria-label="多轮假设演进轨迹"
    >
      <div className="lab-heading">
        <h3>多轮假设演进与验证夏普轨迹</h3>
        <small>
          中线为零，左负右正。每轮取有成交的最高验证夏普，样本可能重叠。悬停可追溯父子轮因果链。
        </small>
      </div>
      <div
        className="ledger-progression-grid"
        onMouseLeave={() => setHoveredDigest(null)}
      >
        {chronological.map((item, idx) => {
          const parentRound = item.parent ? byDigest.get(item.parent) : null;
          const sharpe = sharpes[idx];
          const parentSharpe = parentRound
            ? (sharpeByDigest.get(parentRound.digest) ?? null)
            : null;
          const sharpeDelta =
            sharpe !== null && parentSharpe !== null
              ? signedDecimalDelta(sharpe, parentSharpe)
              : null;
          const selected = activeRound?.digest === item.digest;
          const lineageLinked = isCausalLineageLinked(
            byDigest,
            hoveredDigest,
            item.digest,
          );
          return (
            <Link
              key={item.digest}
              to={studiesHref(study, item)}
              className="ledger-progression-card"
              aria-current={selected ? 'location' : undefined}
              data-selected={selected ? 'true' : undefined}
              data-lineage-linked={lineageLinked ? 'true' : undefined}
              data-verdict={item.verdict}
              onMouseEnter={() => setHoveredDigest(item.digest)}
              onFocus={() => setHoveredDigest(item.digest)}
              onBlur={() =>
                setHoveredDigest((prev) => (prev === item.digest ? null : prev))
              }
            >
              <div className="ledger-progression-head">
                <strong>R{item.number}</strong>
                {parentRound && <small>承接 R{parentRound.number}</small>}
              </div>
              <span className="ledger-progression-status">
                {verdict[item.verdict]}
                {item.trials.length > 0 && ` · ${item.trials.length} 组`}
              </span>
              {sharpe !== null ? (
                <div className="ledger-progression-metric">
                  <div className="ledger-progression-metric-row">
                    <small>
                      最高验证夏普 <code>{metricText(sharpe, false)}</code>
                    </small>
                    {sharpeDelta && parentRound && (
                      <span
                        className="ledger-progression-delta"
                        data-sign={sharpeDelta.sign}
                        title={`较父轮 R${parentRound.number} 夏普变化 ${sharpeDelta.text}`}
                      >
                        Δ {formatStat(sharpeDelta.text, 2, { signed: true })}
                      </span>
                    )}
                  </div>
                  <SignedBar value={sharpe} scale={maxSharpe} />
                </div>
              ) : (
                <small className="lab-muted">无策略夏普读数</small>
              )}
            </Link>
          );
        })}
      </div>
    </section>
  );
}

function studySummary(study: Study) {
  const trials = study.rounds.reduce((n, r) => n + r.trials.length, 0);
  const parts = [study.rounds.length + ' 轮'];
  if (trials) parts.push(trials + ' 组策略试验');
  if (study.rounds.some((r) => r.models.length)) parts.push('含模型研究');
  return parts.join(' · ');
}

export type StudyPage = {
  onAccessChange: (expired: boolean) => void;
  hasNext: boolean;
  busy: boolean;
  more: () => void;
};
export function StudyReader({
  ledger,
  catalog,
  load,
  page,
  pageError,
}: {
  ledger: Ledger;
  pageError?: string;
  catalog?: LabCatalog;
  load?: LoadTrial;
  page: StudyPage;
}) {
  const [p] = useSearchParams();
  const [filter, find] = useState('');
  const ref = requestedObjectRef(p);
  const s =
    ref !== undefined
      ? ledger.studies.find(
          (item) =>
            (!p.has('study') || item.id === p.get('study')) &&
            matchesReference(ref, item.object_ref),
        )
      : p.has('study')
        ? ledger.studies.find((s) => s.id === p.get('study'))
        : ledger.studies[0];
  const rounds = s?.rounds.slice().sort((a, b) => b.number - a.number) ?? [];
  const r = p.has('round')
    ? rounds.find((r) => r.digest === p.get('round'))
    : p.has('number')
      ? rounds.find((r) => String(r.number) === p.get('number'))
      : rounds[0];
  const sample = r && labWindow(r.data, r.verdict === 'aborted');
  const links: CurveRound | undefined = r;
  const plan = p.get('plan_digest');
  const pos = Number(p.get('trial') ?? '1') - 1;
  const valid =
    (!p.has('number') || (p.has('study') && !p.has('round'))) &&
    (plan === null ||
      (p.has('study') &&
        (p.has('number') || p.has('round')) &&
        !!links?.plan_digests?.includes(plan))) &&
    ['study', 'round', 'trial', 'number', 'plan_digest'].every(
      (k) => p.getAll(k).length <= 1,
    ) &&
    (!p.has('trial') ||
      (p.get('trial') === String(pos + 1) &&
        !!r?.trials[pos] &&
        p.has('round'))) &&
    (!p.has('round') || p.has('study'));
  const prior = rounds.find((a) => a.digest === r?.parent);
  const children = rounds.filter((a) => a.parent === r?.digest);
  const found = ledger.studies.filter((s) =>
    (s.title + s.question + s.id)
      .toLowerCase()
      .includes(filter.trim().toLowerCase()),
  );
  return (
    <div className="lab-layout ledger">
      <aside className="lab-directory" aria-label="研究目录">
        <div className="lab-heading">
          <h2>研究问题</h2>
          <small>{ledger.studies.length} 项</small>
        </div>
        <input
          type="search"
          aria-label="筛选研究"
          placeholder="搜索标题、问题或编号"
          value={filter}
          onChange={(e) => find(e.target.value)}
        />
        <nav className="lab-list" aria-label="研究问题列表">
          {found.map((a) => (
            <Link
              key={a.id}
              aria-current={a === s ? 'page' : undefined}
              to={studiesHref(a)}
            >
              <strong>{a.title}</strong>
              <span>{studySummary(a)}</span>
            </Link>
          ))}
          {!found.length && (
            <p>{filter ? '没有匹配的研究' : '尚无已登记的研究。'}</p>
          )}
        </nav>
        {pageError && <p role="alert">{pageError} 当前仅显示已核对的轮次。</p>}
        {page.hasNext && (
          <button type="button" disabled={page.busy} onClick={page.more}>
            {page.busy ? '正在读取…' : '加载更早的研究轮次'}
          </button>
        )}
      </aside>
      {!s || !valid || (!r && (p.has('round') || p.has('number'))) ? (
        <p role="status" className="lab-panel">
          {p.has('study') || ref !== undefined || !valid
            ? page.hasNext
              ? '已加载的记录中没有这项研究，请继续加载更早的轮次。'
              : '链接指向的研究、轮次或试验无法核对，请从研究目录重选。'
            : '研究记录为空。登记后可在此核对研究过程。'}
        </p>
      ) : (
        <article className="lab-detail" key={s.id}>
          <header>
            <div className="lab-heading">
              <span className="lab-kicker">研究记录 / {s.id}</span>
              {r && (
                <strong className={'ledger-verdict ledger-' + r.verdict}>
                  {verdict[r.verdict]}
                </strong>
              )}
            </div>
            <h2>{s.title}</h2>
            <p>{s.question}</p>
          </header>
          <nav aria-label="研究轮次" className="ledger-nav">
            {rounds.map((a) => (
              <Link
                key={a.digest}
                to={studiesHref(s, a)}
                aria-current={a === r ? 'step' : undefined}
              >
                第 {a.number} 轮 · {verdict[a.verdict]}
              </Link>
            ))}
          </nav>
          <RoundProgressionTrack study={s} rounds={rounds} activeRound={r} />
          {!r ? (
            <p>本问题已登记，等待研究轮次。</p>
          ) : (
            <section className="lab-detail" key={r.digest}>
              <nav
                className="ledger-nav ledger-shortcuts"
                aria-label="本轮内容"
              >
                <a href="#lab-feedback">查看反馈</a>
                {!!r.trials.length && (
                  <a href="#lab-trials">比较 {r.trials.length} 组试验</a>
                )}
                {!!r.exhibits?.length && (
                  <details>
                    <summary>直达 {r.exhibits.length} 项证据</summary>
                    <div className="ledger-nav">
                      {r.exhibits.map((e, i) => (
                        <a key={i} href={'#lab-evidence-' + i}>
                          {i + 1}. {e.title}
                        </a>
                      ))}
                    </div>
                  </details>
                )}
              </nav>
              {(!!links?.plan_digests?.length ||
                !!links?.transfer_requests?.length) && (
                <nav className="ledger-nav" aria-label="计划与补采请求">
                  {links.plan_digests?.map((digest, index) => (
                    <Link
                      key={'plan-' + digest}
                      to={planHref(digest)}
                      title={digest}
                      aria-current={plan === digest ? 'location' : undefined}
                    >
                      研究计划 {index + 1} · {digest.slice(0, 12)} ↗
                    </Link>
                  ))}
                  {links.transfer_requests?.map((request, index) => (
                    <Link
                      key={'transfer-' + request}
                      to={
                        '/strategies?' +
                        new URLSearchParams({
                          library: 'lab',
                          view: 'feedback',
                          transfer: request,
                        })
                      }
                      title={request}
                    >
                      行情补采 {index + 1} · {request.slice(0, 12)} ↗
                    </Link>
                  ))}
                </nav>
              )}
              {!!links?.plan_digests?.length && (
                <details className="lab-muted">
                  <summary>核对计划摘要 · 计划需单独发布</summary>
                  <p>
                    本机模拟或只接收轮次时，计划列表可能没有对应记录。链接按完整摘要查找，不会发起计算。
                  </p>
                  {links.plan_digests.map((digest) => (
                    <p key={digest}>
                      <code>{digest}</code>
                    </p>
                  ))}
                </details>
              )}
              <div className="lab-panel">
                <div className="lab-heading">
                  <h3>第 {r.number} 轮 · 预注册与检验</h3>
                  <small>{venues[r.venue]}</small>
                </div>
                <ol className="ledger-flow">
                  {['提出问题', '登记假设', '检验证据', '复核结论'].map(
                    (label, i) => (
                      <li key={label}>
                        <small>0{i + 1}</small>
                        <span>{label}</span>
                      </li>
                    ),
                  )}
                </ol>
                <div className="ledger-grid">
                  <div>
                    <small>假设</small>
                    <p>{r.hypothesis || '未填写'}</p>
                  </div>
                  <div>
                    <small>预注册预期</small>
                    <p>{r.expected || '未填写'}</p>
                  </div>
                </div>
                <small>
                  本机登记于 {stamp(r.registered_at)}
                  。登记时间无法证明此前未查看过样本。
                </small>
                <div>
                  <small>方法与推导</small>
                  <p>{r.method || '暂无推导说明'}</p>
                </div>
                {r.change && <p>本轮调整 {r.change}</p>}
                {prior && (
                  <Link to={studiesHref(s, prior)}>
                    ← 回看第 {prior.number} 轮 · {verdict[prior.verdict]}
                  </Link>
                )}
                {r.parent && !prior && (
                  <p>
                    {page.hasNext
                      ? '上一轮尚未加载，请在研究目录中加载更早的轮次。'
                      : '上一轮不在当前发布范围。'}
                  </p>
                )}
              </div>
              <section className="lab-panel">
                <h3>样本与可见时间</h3>
                {sample?.observationsOnly && (
                  <p>本轮仅观察附表，没有试验与成交。</p>
                )}
                <p>
                  {r.data.domain} · {r.data.instrument} · {r.data.frequency} · v
                  {r.data.version}
                </p>
                {r.verdict === 'aborted' ? (
                  <p>
                    申请范围 {sample?.start} 至 {sample?.end}
                    。研究中止，未形成验证结果。
                  </p>
                ) : (
                  <div className="ledger-grid">
                    <div>
                      <small>完整样本</small>
                      <p>
                        {sample?.start} 至 {sample?.end}
                      </p>
                    </div>
                    <div>
                      <small>
                        {r.data.first_settlement
                          ? '策略结算区间'
                          : r.data.first_signal
                            ? '预测信号区间'
                            : '验证切片'}
                      </small>
                      <p>
                        {sample?.validation} 至 {sample?.end}
                      </p>
                    </div>
                    {r.data.first_signal && (
                      <div>
                        <small>首个验证信号日</small>
                        <p>{r.data.first_signal}</p>
                      </div>
                    )}
                    {r.data.first_settlement && (
                      <div>
                        <small>首次策略结算日</small>
                        <p>{r.data.first_settlement}</p>
                      </div>
                    )}
                    {r.data.first_target && (
                      <div>
                        <small>首个预测到期日</small>
                        <p>{r.data.first_target}</p>
                      </div>
                    )}
                  </div>
                )}
                <p>
                  数据截至 {stamp(r.data.as_of)} · 每年 {r.data.annual_periods}{' '}
                  期
                </p>
                <p className="lab-muted">
                  {sample?.observationsOnly
                    ? '本轮按事件时间对齐，可能包含事后补录或修订的信息。仅供观察，不能据此判断当时可交易。'
                    : r.data.clock === 'public'
                      ? '按公开时间回放，可能采用假设的可见时点，不能证明当时已入库。'
                      : '按实际记录时间回放，仅使用当时已入库的信息。'}
                </p>
                <small>输入字段 {r.data.fields.join('、') || '未提供'}</small>
                {s.documents.map((d) => {
                  const doc = catalog?.documents.find((v) => same(v, d));
                  return doc ? (
                    <Link key={ident(d)} to={labHref(labRef('document', doc))}>
                      研究依据 · {doc.title} v{doc.version} ↗
                    </Link>
                  ) : (
                    <small key={ident(d)}>
                      来源未在当前目录发布 · {ident(d)}
                    </small>
                  );
                })}
                <details>
                  <summary>版本记录</summary>
                  <small>研究轮次</small>
                  <code>{r.digest}</code>
                  <small>数据摘要</small>
                  <code>{r.data.digest}</code>
                </details>
              </section>
              <section className="lab-panel ledger-verification">
                <h3>
                  {r.verdict === 'aborted'
                    ? '中止原因与后续处理'
                    : '结论与反例'}
                </h3>
                <p>{r.finding || '尚未形成结论'}</p>
                <div>
                  <small>失败条件或反例</small>
                  <p>
                    {r.counterexample || '暂无记录，不能据此推定没有反例。'}
                  </p>
                </div>
                <div>
                  <small>下一步</small>
                  <p>{r.next_step || '待提出下一轮研究问题'}</p>
                </div>
                {children.map((a) => (
                  <Link key={a.digest} to={studiesHref(s, a)}>
                    跟进第 {a.number} 轮 · {a.change || verdict[a.verdict]} →
                  </Link>
                ))}
              </section>
              <Review round={r} />
              <ModelSummary models={r.models} />
              {r.exhibits?.map((e, i) => (
                <Evidence block={e} key={i} index={i} />
              ))}
              {r.trials.length ? (
                <>
                  <TrialOverview study={s} round={r} selected={pos} />
                  <TrialView
                    key={pos}
                    round={r}
                    study={s}
                    index={pos}
                    catalog={catalog}
                    scope={ledger.scope}
                    onAccessChange={page.onAccessChange}
                    load={load}
                  />
                </>
              ) : (
                r.verdict !== 'aborted' && (
                  <p className="lab-muted">
                    本轮没有已发布的策略回测，独立证据可单独核对。
                  </p>
                )
              )}
            </section>
          )}
        </article>
      )}
    </div>
  );
}
