import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  studyBytes,
  studyFile,
  methods,
  computeModes,
  budgetModes,
  utc,
  utcInput,
  utcSeconds,
  studyFields,
  eventStudyFields,
  type StudyRow,
  type StudyPlan,
  type StudySpec,
} from '../../domain/research/studies';
import { Fields } from './StudyEvidence';
import {
  baselines,
  compatibleBaselines,
  templates,
} from '../../domain/research/studyEvents';
import type { LibraryCard } from '../../api/generated/types.gen';

type Props = {
  rows: StudyRow[];
  initial: StudySpec;
  base?: StudySpec;
  card?: LibraryCard;
  disabled: boolean;
  preview: (content: string) => Promise<StudyPlan | undefined>;
  register: (plan: StudyPlan) => void;
  close: () => void;
};

function fromForm(form: HTMLFormElement, initial: StudySpec) {
  const data = new FormData(form);
  const text = (name: string) => String(data.get(name) ?? '').trim();
  function integer(value: string) {
    if (!/^(0|[1-9]\d*)$/.test(value) || !Number.isSafeInteger(Number(value)))
      throw new Error();
    return Number(value);
  }
  const expiry = utcSeconds(text('expires_at'));
  // Cost stays a decimal string. Only fixed integer counts enter Number().
  const study =
    initial.schema === 'research.v3'
      ? {
          ...initial,
          baseline: text('baseline') || initial.baseline,
          category: text('category') || initial.category,
        }
      : { schema: 'research.v2', template: 'daily-ridge-v1' };
  return JSON.stringify({
    ...study,
    research_id: text('research_id'),
    version: integer(text('version')),
    snapshot: text('snapshot') || 'synthetic',
    method: text('method'),
    seed: integer(text('seed')),
    train: integer(text('train')),
    validation: integer(text('validation')),
    lookbacks: text('lookbacks')
      .split(/[,，]/)
      .map((n) => integer(n.trim())),
    cost_bps: text('cost_bps'),
    trials: integer(text('trials')),
    batch_size: integer(text('batch_size')),
    retries: integer(text('retries')),
    priority: integer(text('priority')),
    budget: text('budget'),
    compute: text('compute'),
    cpu_fallback: data.has('cpu_fallback'),
    expires_at: expiry,
  });
}

const counts = [
  ['seed', 0, 2147483647],
  ['train', 5, 12000],
  ['validation', 3, 12000],
  ['trials', 1, 12],
  ['batch_size', 1, 12],
  ['retries', 0, 4],
  ['priority', 0, 9],
] as const;

function FormFields({ initial, card }: Pick<Props, 'initial' | 'card'>) {
  const event = initial.schema === 'research.v3';
  const [compute, setCompute] = useState<string>(initial.compute);
  const [synthetic, setSynthetic] = useState(initial.snapshot === 'synthetic');
  return (
    <div className="study-form-grid">
      {event && (
        <>
          <div className="study-wide">
            <h4>
              {templates[initial.template]} ·{' '}
              {synthetic ? '合成模拟' : '真实研究'}
            </h4>
            <p>{card?.hypothesis}</p>
            <p className="study-small">
              研究卡摘要 <code>{initial.card_digest}</code>
            </p>
            <p>
              截止 {initial.as_of_ns} UTC 纳秒 · {initial.source_id} ·{' '}
              {initial.instrument}
            </p>
            <p>
              事件窗口 {initial.window_ns} 纳秒 · 延迟 {initial.latency_ns} 纳秒
              · {initial.visibility} · {initial.verification}
            </p>
            <p className="study-small">
              {synthetic
                ? '使用合成输入，仅验证流程，不复算原表。'
                : '只接收独立审核并编译的快照摘要。许可需覆盖计划有效期。'}
            </p>
          </div>
          {card?.study_scope ? (
            <p className="study-wide">
              已核准映射 · {initial.category} · {initial.baseline}
            </p>
          ) : (
            <>
              <label>
                合成配对基准
                <select name="baseline" required defaultValue="">
                  <option value="" disabled>
                    请选择相容基准
                  </option>
                  {Object.entries(baselines)
                    .filter(([k]) =>
                      compatibleBaselines(
                        initial.template,
                        card?.baseline ?? '',
                      ).includes(k),
                    )
                    .map(([k, v]) => (
                      <option key={k} value={k}>
                        {v} · {k}
                      </option>
                    ))}
                </select>
              </label>
              {initial.template === 'event-surprise-v1' && (
                <label>
                  合成事件类别
                  <select name="category" defaultValue={initial.category}>
                    <option value="macro">宏观</option>
                    <option value="earnings">财报</option>
                  </select>
                </label>
              )}
            </>
          )}
        </>
      )}
      <label>
        研究代号
        <input
          name="research_id"
          readOnly={event}
          required
          maxLength={48}
          pattern="[a-z][a-z0-9\x2D]{0,47}"
          title="以小写字母开头，可包含小写字母、数字和连字符"
          defaultValue={initial.research_id}
        />
      </label>
      <label>
        版本
        <input
          name="version"
          readOnly={event}
          required
          type="number"
          min="1"
          max="1000000"
          defaultValue={initial.version}
        />
      </label>
      {!event && (
        <label>
          输入来源
          <select
            value={synthetic ? 'synthetic' : 'snapshot'}
            onChange={(e) => setSynthetic(e.target.value === 'synthetic')}
          >
            <option value="synthetic">合成数据</option>
            <option value="snapshot">已批准的快照</option>
          </select>
        </label>
      )}
      <label>
        到期时间（UTC）
        <input
          name="expires_at"
          required
          type="datetime-local"
          step="1"
          defaultValue={utcInput(initial.expires_at)}
        />
      </label>
      {!synthetic && (
        <label className="study-wide">
          快照摘要
          <input
            name="snapshot"
            required
            maxLength={64}
            pattern="[a-f0-9]{64}"
            placeholder="已批准快照的 64 位小写十六进制摘要"
            defaultValue={
              initial.snapshot === 'synthetic' ? '' : initial.snapshot
            }
          />
        </label>
      )}
      <label>
        搜索方法
        <select name="method" defaultValue={initial.method}>
          {Object.entries(methods).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
      </label>
      <label>
        成本（基点）
        <input
          name="cost_bps"
          readOnly={event}
          required
          type="text"
          maxLength={21}
          inputMode="decimal"
          defaultValue={initial.cost_bps}
        />
      </label>
      <label className="study-wide">
        {event
          ? '候选滚动窗口（有效配对数，从小到大，用逗号分隔）'
          : '候选窗口（从小到大，用逗号分隔）'}
        <input
          name="lookbacks"
          required
          defaultValue={initial.lookbacks.join(', ')}
          maxLength={96}
        />
      </label>
      {counts.map(([field, min, max]) => (
        <label key={field}>
          {(event ? eventStudyFields : studyFields)[field]}
          <input
            name={field}
            readOnly={
              !!card?.study_scope &&
              (field === 'train' || field === 'validation')
            }
            type="number"
            required
            min={min}
            max={max}
            defaultValue={initial[field]}
          />
        </label>
      ))}
      <label>
        计算要求
        <select
          name="compute"
          value={compute}
          onChange={(e) => setCompute(e.target.value)}
        >
          {Object.entries(computeModes)
            .filter(([k]) => !event || k === 'cpu' || k === 'data_local')
            .map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
        </select>
      </label>
      {compute === 'prefer_gpu' && (
        <label className="study-wide study-check">
          <input
            name="cpu_fallback"
            type="checkbox"
            defaultChecked={initial.cpu_fallback}
          />
          允许等价性已验证的 CPU 回退
        </label>
      )}
      <label className="study-wide">
        预算约束
        <select name="budget" defaultValue={initial.budget}>
          {Object.entries(budgetModes).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
      </label>
      <p className="study-small study-wide">
        {event
          ? '事件计划 research.v3 按 UTC 决策日期切分训练和验证，同一日期只计一次。滚动窗口按有效且不重叠的配对计数。声明要求 train ≥ max(lookbacks) + 3。合成输入的训练和验证合计至多 117 个 UTC 决策日期。'
          : '日线计划 research.v2 的训练期至少比最大窗口多 3 个交易日。合成数据的训练和验证合计至多 117 个交易日。'}
        候选总数不得超过窗口数。预算含一次最终复算。
      </p>
    </div>
  );
}

function Comparison({
  plan,
  rows,
  base,
  disabled,
  register,
}: Pick<Props, 'rows' | 'disabled' | 'register' | 'base'> & {
  plan: StudyPlan;
}) {
  const spec = plan.spec;
  const [reviewed, setReviewed] = useState(false);
  const versions = rows.filter(
    (x) => x.plan.spec.research_id === spec.research_id,
  );
  const same = versions.find((x) => x.plan.spec.version === spec.version);
  const previous =
    same?.plan.spec ??
    (base?.research_id === spec.research_id ? base : undefined) ??
    versions.sort((a, b) => b.plan.spec.version - a.plan.spec.version)[0]?.plan
      .spec;
  const expired = Date.now() >= spec.expires_at * 1000;
  return (
    <section className="study-block" aria-label="已校验的预览">
      <div className="study-heading">
        <h4>
          校验通过 · {spec.research_id} v{spec.version}
        </h4>
        <span className="study-pill">
          {plan.rounds} 轮 · 最多 {plan.max_attempts} 次尝试
        </span>
      </div>
      <p className="study-small">
        计划摘要 <code>{plan.digest}</code>
      </p>
      {previous ? (
        <p>与已登记的 v{previous.version} 比较，划线标出原值。</p>
      ) : (
        <p>首次登记该代号，暂无历史版本。</p>
      )}
      <Fields previous={previous} spec={spec} />
      {plan.original && (
        <details>
          <summary>送检原文</summary>
          <pre>{plan.original}</pre>
        </details>
      )}
      <details>
        <summary>规范 JSON</summary>
        <pre>{plan.canonical}</pre>
      </details>
      {same ? (
        <p
          className="study-callout"
          data-warn={same.plan.digest !== plan.digest || undefined}
          role="status"
        >
          {same.plan.digest === plan.digest
            ? '该内容已登记，无需重复提交。'
            : '版本冲突。此代号和版本已绑定其他内容，请使用新版本。'}
        </p>
      ) : expired ? (
        <p role="alert">预览已过期，请更新到期时间后重新校验。</p>
      ) : (
        <>
          <p>
            有效期至 {utc(spec.expires_at)}
            。登记后内容不可改写，需升版才能修改。登记不会授权交易。
          </p>
          {spec.budget === 'exclusive' && (
            <p className="study-callout" data-warn>
              仅靠文件同步无法证明排他，缺少所有权证明时将阻塞。
            </p>
          )}
          {spec.schema === 'research.v3' && (
            <label className="study-check">
              <input
                type="checkbox"
                checked={reviewed}
                disabled={disabled}
                onChange={(e) => setReviewed(e.target.checked)}
              />
              本人已核对研究卡、时点、费用、切分与输入授权
            </label>
          )}
          <button
            type="button"
            className="submit-backtest"
            disabled={disabled || (spec.schema === 'research.v3' && !reviewed)}
            onClick={() => register(plan)}
          >
            确认登记此版本
          </button>
        </>
      )}
    </section>
  );
}

export function StudyEditor({
  initial,
  card,
  rows,
  disabled,
  base,
  preview,
  register,
  close,
}: Props) {
  const [raw, setRaw] = useState(false);
  const [text, setText] = useState('');
  const [view, setView] = useState<StudyPlan>();
  const [issue, setIssue] = useState('');
  const [reading, setReading] = useState(false);
  const fileRead = useRef<FileReader | null>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const result = useRef<HTMLDivElement>(null);
  useEffect(() => {
    title.current?.focus();
    return () => {
      fileRead.current?.abort();
    };
  }, []);
  useEffect(() => {
    if (view) result.current?.focus();
  }, [view]);
  function reset() {
    setView(undefined);
    setIssue('');
  }
  function importFile(file?: File) {
    if (!file) return;
    reset();
    setText('');
    if (file.size > studyBytes) {
      setIssue('文件过大，请使用不超过 16 KiB 的声明。');
      return;
    }
    setReading(true);
    const reader = new FileReader();
    fileRead.current = reader;
    reader.onerror = () => {
      setReading(false);
      setIssue('读取失败，请重新选择 JSON 文件。');
    };
    reader.onload = () => {
      setReading(false);
      try {
        const content = new TextDecoder('utf-8', { fatal: true }).decode(
          reader.result as ArrayBuffer,
        );
        setText(studyFile(content));
      } catch {
        setIssue('文件编码或文档格式有误，请使用 UTF-8 JSON。');
      }
    };
    reader.readAsArrayBuffer(file);
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (disabled || reading) return;
    reset();
    let content: string;
    try {
      content = raw ? studyFile(text) : fromForm(event.currentTarget, initial);
    } catch {
      setIssue('请检查候选窗口、整数、UTC 时间或 JSON 外层格式。');
      return;
    }
    const approved = await preview(content);
    if (approved) setView(approved);
  }
  return (
    <section className="study-content backtest-panel" aria-label="计划编辑">
      <div className="study-heading">
        <h3 tabIndex={-1} ref={title}>
          {base ? '从 v' + base.version + ' 新建版本' : '新建研究计划'}
        </h3>
        <button type="button" disabled={disabled || reading} onClick={close}>
          返回列表
        </button>
      </div>
      <p className="study-small">
        {card
          ? '仅可登记同一版本和口径的研究声明。'
          : '日线模板可直接填写，事件计划请从同版研究卡预填。'}
        请使用匿名代号，勿填入凭据、位置、账户或脚本。
      </p>
      <div className="study-buttons">
        <button
          type="button"
          disabled={disabled || reading}
          aria-pressed={!raw}
          onClick={() => {
            if (raw) {
              reset();
              setRaw(false);
            }
          }}
        >
          表单创建
        </button>
        <button
          type="button"
          disabled={disabled || reading}
          aria-pressed={raw}
          onClick={() => {
            if (!raw) {
              reset();
              setRaw(true);
            }
          }}
        >
          导入 JSON
        </button>
      </div>
      <form onSubmit={submit} autoComplete="off" onChangeCapture={reset}>
        <fieldset disabled={disabled || reading} className="study-fields">
          <fieldset disabled={raw} hidden={raw}>
            <FormFields initial={initial} card={card} />
          </fieldset>
          {raw && (
            <div className="study-input">
              <label>
                选择 JSON 文件
                <input
                  type="file"
                  accept=".json,application/json"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = '';
                    importFile(file);
                  }}
                />
              </label>
              <label>
                计划原文
                <textarea
                  required
                  rows={10}
                  spellCheck={false}
                  maxLength={studyBytes}
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                />
              </label>
              <p className="study-small">
                接受计划原文或仅含 content
                的本地工具文档。正文原样送检，保留重复字段供拒绝。
              </p>
            </div>
          )}
          <button type="submit" className="submit-backtest">
            校验并预览
          </button>
        </fieldset>
      </form>
      {reading && <p role="status">正在读取文件…</p>}
      {issue && <p role="alert">{issue}</p>}
      {view && (
        <div tabIndex={-1} ref={result}>
          <Comparison
            plan={view}
            rows={rows}
            base={base}
            disabled={disabled}
            register={register}
          />
        </div>
      )}
    </section>
  );
}
