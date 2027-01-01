import { Link } from 'react-router-dom';
import { objectRefHref } from '../../domain/research/lineage';
import { StudyCurve } from './LabCurves';
import {
  readStudyCurve,
  type CurveSelection,
} from '../../api/labCurveEvidence';
import { LabDiagnostics } from './LabDiagnostics';
import { useViewportTiers } from '../../hooks/useViewportTiers';
import { type ReactNode, useCallback, useId, useState } from 'react';
import type { Exhibit, Model, Trial } from '../../api/labStudiesWeb';
import {
  decimalBarPercent,
  decimalSign,
  maxDecimalMagnitude,
} from '../../domain/decimal';
import {
  basisPointsText,
  metricText,
  pathPlot,
} from '../../domain/research/strategyLab';

type Unit = Exhibit['columns'][number]['unit'];

// Round the decimal text itself. Very small values keep their direction.
function compactDecimal(v: string) {
  const [whole, fraction = ''] = v.replace(/^-/, '').split('.');
  if (fraction.length <= 6) return v;
  const negative = v.startsWith('-');
  const digits =
    BigInt(whole + fraction.slice(0, 6)) + (fraction[6] >= '5' ? 1n : 0n);
  if (!digits && /[1-9]/.test(fraction))
    return negative ? '>−0.000001' : '<0.000001';
  const rounded = digits.toString().padStart(7, '0');
  const decimals = rounded.slice(-6).replace(/0+$/, '');
  return (
    (negative && digits ? '−' : '') +
    rounded.slice(0, -6) +
    (decimals ? '.' + decimals : '')
  );
}
function reading(v: string, unit: Unit) {
  if (!v) return '—';
  if (unit === 'percent') return metricText(v);
  if (unit === 'bps') return compactDecimal(v) + ' bp';
  if (unit === 'decimal') return compactDecimal(v);
  if (unit === 'text' && /^[a-f0-9]{64}$/.test(v))
    return v.slice(0, 8) + '…' + v.slice(-6);
  return v;
}

// Keep every original decimal in the table. SVG coordinates are calculated
// from integer-scaled text. Missing cells interrupt the line.
function Trace({
  labels,
  values,
  name,
  unit,
}: {
  labels: string[];
  values: string[];
  name: string;
  unit: Unit;
}) {
  const viewport = useViewportTiers();
  const [cursor, move] = useState<number>();
  const i = Math.min(cursor ?? values.length - 1, values.length - 1);
  if (!values.some(Boolean))
    return <p className="lab-muted">{name} · 没有可用观测</p>;
  const { points, zero, lower, upper } = pathPlot(values);
  const draw = points
    .map((p, k) =>
      values[k] ? (k && values[k - 1] ? 'L' : 'M') + p.x + ' ' + p.y : '',
    )
    .join(' ');
  return (
    <figure
      {...viewport}
      className="ledger-trace"
      data-point-count={values.length}
    >
      <figcaption className="lab-heading">
        <strong>{name}</strong>
        <span>
          {labels[i] || '—'} ·{' '}
          <data value={values[i]} title={values[i]}>
            {reading(values[i], unit)}
          </data>
        </span>
      </figcaption>
      <small>
        纵轴 {reading(lower, unit)} 至 {reading(upper, unit)} · 横线为零
      </small>
      <svg
        aria-label={name + '走势'}
        role="img"
        viewBox="0 0 600 120"
        preserveAspectRatio="none"
      >
        <line x1="0" x2="600" y1={zero} y2={zero} className="trace-zero" />
        <path
          d={draw}
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          vectorEffect="non-scaling-stroke"
        />
        {points.map(
          (p, k) =>
            values[k] &&
            values.length <= 10 && (
              <circle key={k} cx={p.x} cy={p.y} r="1.7" fill="currentColor" />
            ),
        )}
        <line
          x1={points[i].x}
          x2={points[i].x}
          y1="0"
          y2="120"
          stroke="currentColor"
          strokeDasharray="4 4"
        />
        {values[i] && (
          <circle cx={points[i].x} cy={points[i].y} r="5" fill="currentColor" />
        )}
      </svg>
      {values.length > 1 && (
        <input
          aria-label={name + '读数'}
          type="range"
          min="0"
          max={values.length - 1}
          value={i}
          aria-valuetext={labels[i] + ' ' + reading(values[i], unit)}
          onChange={(e) => move(e.currentTarget.valueAsNumber)}
        />
      )}
      <div className="lab-heading">
        <small>{labels[0]}</small>
        <small>{labels.at(-1)}</small>
      </div>
    </figure>
  );
}

export function LedgerTableScroll({
  name,
  className,
  children,
}: {
  name: string;
  className: string;
  children: ReactNode;
}) {
  const [overflow, setOverflow] = useState(false);
  const hint = useId();
  const observe = useCallback((region: HTMLDivElement | null) => {
    if (!region || typeof ResizeObserver !== 'function') return;
    const observer = new ResizeObserver(() =>
      setOverflow(
        region.clientWidth > 0 && region.scrollWidth > region.clientWidth + 1,
      ),
    );
    // The table may grow without its container changing size, e.g. on
    // switching to original precision or opening a collapsed exhibit.
    observer.observe(region);
    if (region.firstElementChild) observer.observe(region.firstElementChild);
    return () => observer.disconnect();
  }, []);
  return (
    <>
      {overflow && (
        <small id={hint}>左右滑动查看其余列，或聚焦表格后按左右方向键。</small>
      )}
      <div
        ref={observe}
        className={className}
        tabIndex={0}
        role="region"
        aria-label={name}
        aria-describedby={overflow ? hint : undefined}
      >
        {children}
      </div>
    </>
  );
}

function EvidenceTable({
  columns,
  rows,
  title,
}: Pick<Exhibit, 'columns' | 'rows' | 'title'>) {
  const [exact, setExact] = useState(false);
  const [unit, setUnit] = useState('percent');
  const hasRatio = columns.some((c) => c.unit === 'percent');
  const canExpand = rows.some((row) =>
    row.some((v, j) => v && reading(v, columns[j].unit) !== v),
  );
  const renderValue = (value: string, u: Unit) => {
    if (!value) return '—';
    if (exact) return value;
    return u === 'percent' && unit === 'bps'
      ? basisPointsText(value)
      : reading(value, u);
  };
  return (
    <>
      {canExpand && (
        <div className="ledger-display">
          {hasRatio && (
            <select
              aria-label={title + '比例单位'}
              value={unit}
              onChange={(e) => setUnit(e.currentTarget.value)}
              disabled={exact}
            >
              <option value="percent">百分比 %</option>
              <option value="bps">基点 bp</option>
            </select>
          )}
          <label className="ledger-precision">
            <input
              type="checkbox"
              checked={exact}
              onChange={(e) => setExact(e.target.checked)}
              aria-label={title + '显示原值'}
            />
            显示原值
            {exact && hasRatio && '（比例按小数显示）'}
          </label>
        </div>
      )}
      <LedgerTableScroll
        name={title + '明细'}
        className={
          'ledger-table ledger-evidence-table' + (exact ? ' ledger-exact' : '')
        }
      >
        <table>
          <thead>
            <tr>
              {columns.map((c, i) => (
                <th key={i} scope="col">
                  {c.name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, i) => (
              <tr key={i}>
                {row.map((v, j) => {
                  const u = columns[j].unit,
                    shown = renderValue(v, u);
                  return (
                    <td key={j}>
                      <data
                        title={v}
                        value={v}
                        className={
                          u !== 'text' && shown.length <= 20
                            ? 'ledger-number'
                            : undefined
                        }
                      >
                        {shown}
                      </data>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </LedgerTableScroll>
    </>
  );
}
function EvidenceNote({
  title,
  description,
}: Pick<Exhibit, 'title' | 'description'>) {
  const id = useId();
  const [expanded, setExpanded] = useState(false);
  const [lines, setLines] = useState(0);
  const measure = useCallback((text: HTMLParagraphElement | null) => {
    if (!text || typeof ResizeObserver !== 'function') return;
    // Measure the complete paragraph, never its clipped parent. Font and
    // viewport changes can wrap the same description into more or fewer lines.
    const observer = new ResizeObserver(() => {
      const line = Number.parseFloat(getComputedStyle(text).lineHeight);
      if (line > 0) setLines(Math.round(text.clientHeight / line));
    });
    observer.observe(text);
    return () => observer.disconnect();
  }, []);
  const long = lines > 8;
  const action = expanded
    ? '收起说明 · 共 ' + lines + ' 行'
    : '展开完整说明 · 预览 8 / ' + lines + ' 行';
  return (
    <div className="ledger-note">
      {long && (
        <button
          type="button"
          aria-controls={id}
          aria-expanded={expanded}
          aria-label={action + '，' + title}
          onClick={() => setExpanded(!expanded)}
        >
          {action}
        </button>
      )}
      <div
        id={id}
        className={long && !expanded ? 'ledger-note-preview' : undefined}
      >
        <p ref={measure}>{description}</p>
      </div>
    </div>
  );
}

export function Evidence({
  block: e,
  index,
}: {
  block: Exhibit;
  index: number;
}) {
  const chart = e.kind === 'line' || e.kind === 'bar';
  const expanded = e.kind === 'table' && e.rows.length <= 10;
  const [opened, setOpened] = useState(expanded);
  return (
    <section
      className="lab-panel ledger-evidence"
      id={'lab-evidence-' + index}
      tabIndex={-1}
    >
      <div className="lab-heading">
        <h3>{e.title}</h3>
        <small>
          {e.rows.length} 行 · {e.columns.length} 列
        </small>
      </div>
      {e.description && (
        <EvidenceNote
          key={e.description}
          title={e.title}
          description={e.description}
        />
      )}
      {e.rows.some((row) => row.includes('')) && (
        <small>长横线表示缺失，0 表示实际读数为零。</small>
      )}
      {e.kind === 'metrics' && (
        <dl className="ledger-kpis">
          {e.columns.map((c, i) => (
            <div key={i}>
              <dt>{c.name}</dt>
              <dd title={e.rows[0][i]}>{reading(e.rows[0][i], c.unit)}</dd>
            </div>
          ))}
        </dl>
      )}
      {chart && <Series block={e} />}
      <details
        open={expanded}
        onToggle={(event) => {
          if (event.currentTarget.open) setOpened(true);
        }}
      >
        <summary>查看明细与原值 · {e.rows.length} 行</summary>
        {(expanded || opened) && <EvidenceTable {...e} />}
      </details>
    </section>
  );
}
export function ValidationPath({
  trial: t,
  selection,
  onAccessChange,
}: {
  trial: Trial;
  selection: CurveSelection;
  onAccessChange: (expired: boolean) => void;
}) {
  const segments = selection.round.trials[selection.index].segments;
  const dates = t.curve.map((p) => p.date);
  return (
    <section className="lab-panel">
      {t.result.validation_start ? (
        <StudyCurve
          read={readStudyCurve}
          selection={selection}
          onAccessChange={onAccessChange}
        />
      ) : (
        <>
          <div className="lab-heading">
            <h3>验证期路径</h3>
            <small>{dates.length} 个观测点 · 零线为基准</small>
          </div>
          {dates.length ? (
            <>
              <div className="ledger-grid">
                <Trace
                  labels={dates}
                  values={t.curve.map((p) => p.total_return)}
                  name="累计收益"
                  unit="percent"
                />
                <Trace
                  labels={dates}
                  values={t.curve.map((p) => p.drawdown)}
                  name="回撤深度"
                  unit="percent"
                />
              </div>
              <p className="lab-muted">
                滑动刻度查看对应日期。以验证期起点为基准，长区间仅展示抽样点。
              </p>
              <details>
                <summary>路径原值与摘要</summary>
                <code>{t.path_digest}</code>
                <EvidenceTable
                  title="验证路径"
                  columns={[
                    { name: '交易日', unit: 'date' },
                    { name: '累计收益', unit: 'percent' },
                    { name: '回撤', unit: 'percent' },
                  ]}
                  rows={t.curve.map((p) => [
                    p.date,
                    p.total_return,
                    p.drawdown,
                  ])}
                />
              </details>
            </>
          ) : (
            <p>没有有效路径观测。</p>
          )}
        </>
      )}
      <h3>分段稳定性</h3>
      <p className="lab-muted">
        按时间拆分验证期。各段列出区间收益和交易次数，便于检查收益是否集中在一小段。各段收益不能直接相加。
      </p>
      {t.segments.length ? (
        (() => {
          const segPeak = maxDecimalMagnitude(
            segments.map((s) => s.total_return),
          );
          return (
            <div className="ledger-segments">
              {segments.map((s) => {
                const sign = decimalSign(s.total_return);
                const halfWidth =
                  decimalBarPercent(s.total_return, segPeak) / 2;
                return (
                  <div key={s.start_at ?? s.start}>
                    <small>
                      {s.start_at ?? s.start} 至 {s.end_at ?? s.end}
                    </small>
                    <strong title={s.total_return}>
                      {metricText(s.total_return)}
                    </strong>
                    <span
                      className="ledger-zero"
                      data-sign={sign ?? 'missing'}
                      aria-hidden="true"
                    >
                      {sign !== null && sign !== 0 && (
                        <span style={{ width: `${halfWidth}%` }} />
                      )}
                    </span>
                    <span>{s.trades} 笔交易</span>
                  </div>
                );
              })}
            </div>
          );
        })()
      ) : (
        <p>暂无分段结果。</p>
      )}
    </section>
  );
}

const role = {
  forecast: '研究预测',
  score: '计分',
  feature: '输入特征',
  risk_cap: '风险上限',
  risk_filter: '风险筛选',
};
const venues = {
  local_worker: '本地计算',
  simulated_colab: '本机模拟 Colab · 未在云端验收',
  hosted_colab: '托管 Colab',
};

function outputUse(o: Model['outputs'][number]) {
  if (o.role === 'forecast') return '供研究使用，本轮未直接调整策略。';
  if (o.role === 'feature') return '仅作为因子输入。';
  if (o.limit === null) return '未提供系数或限值。';
  if (o.role === 'score')
    return '系数 ' + o.limit + '，预测值乘以系数后加入手动得分。';
  if (o.role === 'risk_cap')
    return (
      '预测波动率超过 ' + o.limit + ' 时，仓位乘以上限与预测波动率的比值。'
    );
  return '预测回撤超过 ' + o.limit + ' 时否决信号。';
}
export function ModelSummary({
  models,
  current = false,
}: {
  models: Model[];
  current?: boolean;
}) {
  if (!models.length) return null;
  return (
    <section className="lab-panel">
      <h3>{current ? '当前绑定模型' : '本轮模型快照'}</h3>
      {models.map((m, i) => {
        const lossScale = maxDecimalMagnitude([
          m.validation_loss,
          m.loss_limit,
        ]);
        const lossPct = decimalBarPercent(m.validation_loss, lossScale);
        const limitPct = decimalBarPercent(m.loss_limit, lossScale);
        return (
          <div className="ledger-review" key={i}>
            <div className="lab-heading">
              <strong>
                {m.id} · v{m.version} {m.architecture}
              </strong>
              <span
                className={
                  'ledger-verdict ' +
                  (m.meets_threshold ? 'ledger-clear' : 'ledger-blocked')
                }
              >
                {m.meets_threshold ? '达到验证阈值' : '未达到验证阈值'}
              </span>
            </div>
            <p>
              验证期 Huber 损失{' '}
              <data value={m.validation_loss}>{m.validation_loss}</data> · 上限{' '}
              <data value={m.loss_limit}>{m.loss_limit}</data>
            </p>
            {lossScale !== '0' && (
              <div className="model-loss-gauge" aria-hidden="true">
                <span
                  className="model-loss-fill"
                  data-pass={m.meets_threshold ? 'true' : 'false'}
                  style={{ width: `${lossPct}%` }}
                />
                <i
                  className="model-loss-limit"
                  style={{ left: `${limitPct}%` }}
                />
              </div>
            )}
            <small>
              {venues[m.venue]} ·{' '}
              {m.strategy_id === null ||
              !m.meets_threshold ||
              m.venue === 'simulated_colab'
                ? '仅供研究'
                : '达标不代表已获执行授权'}
            </small>
            <details>
              <summary>查看模型输入与输出用途</summary>
              {m.object_ref && (
                <Link to={objectRefHref(m.object_ref)}>
                  按摘要核对模型血缘 ↗
                </Link>
              )}
              <p>
                训练与选模截至 {m.trained_through} ·{' '}
                {m.strategy_id === null
                  ? '尚未关联策略'
                  : m.strategy_id + ' · v' + m.strategy_version}
              </p>
              <p>输入 {m.inputs.join('、') || '未披露'}</p>
              {m.outputs.map((o, k) => (
                <p key={k}>
                  <strong>{o.name}</strong> {role[o.role]} · {o.horizon} 期 ·{' '}
                  {o.unit || '未标单位'}
                  <br />
                  {m.effects?.some((e) => e.name === o.name)
                    ? '仅用于本轮对照。'
                    : outputUse(o)}
                </p>
              ))}
              {m.effects?.map((e) => (
                <p key={e.name}>
                  <strong>研究对照 · {role[e.role]}</strong> {outputUse(e)}
                </p>
              ))}
              <small>模型摘要</small>
              <code>{m.digest}</code>
            </details>
            <LabDiagnostics model={m} />
          </div>
        );
      })}
      <p className="lab-muted">
        Huber
        损失衡量预测误差，值越小越好。预测期表示输出面向未来多少期。手工神经网络参数不代表已训练模型，也不会授予执行权限。
      </p>
    </section>
  );
}

const colors = [
  'var(--accent-soft)',
  'var(--gold-bright)',
  'var(--color-up)',
  'var(--color-down)',
  '#8fb8ee',
  '#c7a6e8',
  '#e7bc74',
  '#76c8e5',
  '#b8c794',
];
function Series({ block: e }: { block: Exhibit }) {
  const viewport = useViewportTiers();
  const [hidden, toggle] = useState<number[]>([]);
  const [cursor, move] = useState<number>();
  const n = e.rows.length,
    i = Math.min(cursor ?? n - 1, n - 1);
  const all = e.columns.slice(1).map((c, k) => ({
    ...c,
    color: colors[k],
    k,
    data: e.rows.map((r) => r[k + 1]),
  }));
  const shown = all.filter((s) => !hidden.includes(s.k));
  const { points, zero, lower, upper } = pathPlot(
    shown.flatMap((s) => s.data),
    n,
  );
  const bars = e.kind === 'bar';
  const width = Math.min(26, 410 / n / shown.length);
  const x = (j: number) => (bars ? ((j + 0.5) * 600) / n : points[j].x);
  return (
    <figure
      {...viewport}
      className="ledger-trace ledger-multi"
      data-point-count={n}
    >
      <figcaption>
        <small>
          {e.columns[0].name} {e.rows[i][0] || '—'} · 选择图例可隐藏或恢复序列
        </small>
        <div className="ledger-nav">
          {all.map((s) => {
            const visible = !hidden.includes(s.k);
            return (
              <button
                key={s.k}
                type="button"
                aria-pressed={visible}
                disabled={visible && shown.length === 1}
                onClick={() =>
                  toggle(
                    visible
                      ? [...hidden, s.k]
                      : hidden.filter((v) => v !== s.k),
                  )
                }
              >
                <span style={{ color: s.color }}>●</span> {s.name}{' '}
                {reading(s.data[i], s.unit)}
              </button>
            );
          })}
        </div>
        {shown.some((s) => s.data.some(Boolean)) && (
          <small>
            共用纵轴 {reading(lower, shown[0].unit)} 至{' '}
            {reading(upper, shown[0].unit)} · 横线为零
          </small>
        )}
      </figcaption>
      {shown.some((s) => s.data.some(Boolean)) ? (
        <svg
          role="img"
          aria-label={e.title}
          viewBox="0 0 600 120"
          preserveAspectRatio="none"
        >
          <line x1="0" x2="600" y1={zero} y2={zero} className="trace-zero" />
          {shown.map((s, k) => {
            const pts = points.slice(n * k, n * (k + 1));
            const path = pts
              .map((p, j) =>
                s.data[j]
                  ? (j && s.data[j - 1] ? 'L' : 'M') + p.x + ' ' + p.y
                  : '',
              )
              .join(' ');
            return (
              <g
                key={s.k}
                stroke={s.color}
                fill={s.color}
                transform={
                  bars
                    ? 'translate(' +
                      (k - (shown.length - 1) / 2) * width +
                      ' 0)'
                    : undefined
                }
              >
                {!bars && (
                  <path
                    d={path}
                    fill="none"
                    strokeWidth="2"
                    vectorEffect="non-scaling-stroke"
                  />
                )}
                {pts.map(
                  (p, j) =>
                    s.data[j] &&
                    (bars ? (
                      <line
                        key={j}
                        x1={x(j)}
                        x2={x(j)}
                        y1={zero}
                        y2={p.y}
                        strokeWidth={width}
                      />
                    ) : (
                      (j === i ||
                        n <= 10 ||
                        (!s.data[j - 1] && !s.data[j + 1])) && (
                        <circle
                          key={j}
                          cx={p.x}
                          cy={p.y}
                          r={j === i ? '3' : '1'}
                        />
                      )
                    )),
                )}
              </g>
            );
          })}
          <line
            x1={x(i)}
            x2={x(i)}
            y1="0"
            y2="120"
            stroke="currentColor"
            strokeDasharray="4 4"
          />
        </svg>
      ) : (
        <p>所选序列暂无有效读数。</p>
      )}
      {n > 1 && (
        <input
          type="range"
          min="0"
          max={n - 1}
          value={i}
          aria-label={e.title + '读数'}
          aria-valuetext={e.rows[i][0]}
          onChange={(ev) => move(ev.currentTarget.valueAsNumber)}
        />
      )}
      <div className="lab-heading">
        <small>{e.rows[0][0]}</small>
        <small>{e.rows[n - 1][0]}</small>
      </div>
    </figure>
  );
}
