import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  studyBytes,
  studyV4Bytes,
  studyV4EnvelopeBytes,
  studyFile,
  methods,
  computeModes,
  budgetModes,
  v4TaskTypes,
  v4ExecutionVenues,
  v4MatrixLayouts,
  v4ComputeDtypes,
  v4VerificationModes,
  v4Architectures,
  v4WeightsFormats,
  v4GpuTiers,
  freshV4Example,
  isV4CandidateText,
  specExpiresAt,
  utc,
  utcInput,
  utcSeconds,
  studyFields,
  eventStudyFields,
  type MatrixStudy,
  type V4GpuTier,
  type StudyRow,
  type StudyPlan,
  type AnyStudySpec,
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
  initial: AnyStudySpec;
  base?: AnyStudySpec;
  card?: LibraryCard;
  disabled: boolean;
  preview: (content: string) => Promise<StudyPlan | undefined>;
  register: (plan: StudyPlan) => void;
  close: () => void;
};

function parsePositiveInt(value: string) {
  if (!/^(0|[1-9]\d*)$/.test(value) || !Number.isSafeInteger(Number(value)))
    throw new Error();
  return Number(value);
}

function fromV4Form(
  form: HTMLFormElement,
  initial: MatrixStudy,
  rows: StudyRow[],
) {
  const data = new FormData(form);
  const text = (name: string) => String(data.get(name) ?? '').trim();
  const taskType = (text('task_type') ||
    initial.task_type) as keyof typeof v4TaskTypes;
  const template =
    taskType === initial.task_type
      ? initial
      : freshV4Example(rows, Date.now(), taskType);
  const layout = (text('matrix_layout') ||
    template.matrix_mode.layout) as keyof typeof v4MatrixLayouts;
  const blockShape: [number, number] =
    layout === 'symmetric_tiles' ? [8, 8] : template.matrix_mode.block_shape;
  const allowDownsize = data.has('allow_chunk_downsize');
  const minBlockShape: [number, number] = allowDownsize ? [8, 8] : blockShape;
  const tiers = v4GpuTiers.filter((tier) =>
    data.has(`tier_${tier}`),
  ) as V4GpuTier[];
  const compute = (text('compute') ||
    initial.compute) as MatrixStudy['compute'];
  const trials = parsePositiveInt(text('trials'));
  const batchSize = parsePositiveInt(text('batch_size'));
  const maxAttempts = Math.max(trials, parsePositiveInt(text('max_attempts')));
  const spec: MatrixStudy = {
    ...template,
    schema: 'research.v4',
    task_type: taskType,
    request_id: text('request_id') || `req_${taskType}`,
    research_id: text('research_id'),
    version: parsePositiveInt(text('version')),
    execution_venue: (text('execution_venue') ||
      initial.execution_venue) as keyof typeof v4ExecutionVenues,
    search_space: {
      ...template.search_space,
      method: (text('method') ||
        initial.search_space.method) as keyof typeof methods,
      seed: parsePositiveInt(text('seed')),
      trials,
      batch_size: batchSize,
      architecture_id:
        taskType === 'deep_learning_factor'
          ? text('architecture_id') || 'tcn_sequence_v1'
          : null,
      weights_format:
        taskType === 'deep_learning_factor'
          ? text('weights_format') || 'safetensors'
          : null,
    },
    budget: {
      ...template.budget,
      max_compute_units: text('max_compute_units') || '25.0000',
      max_wall_seconds: parsePositiveInt(text('max_wall_seconds')),
      max_attempts: maxAttempts,
      priority: parsePositiveInt(text('priority')),
      expires_at: utcSeconds(text('expires_at')),
    },
    matrix_mode: {
      ...template.matrix_mode,
      layout,
      block_shape: blockShape,
      max_parallel_shards: parsePositiveInt(text('max_parallel_shards')),
      compute_dtype: (text('compute_dtype') ||
        initial.matrix_mode.compute_dtype) as keyof typeof v4ComputeDtypes,
      verification_policy: {
        ...template.matrix_mode.verification_policy,
        mode: (text('verification_mode') ||
          initial.matrix_mode.verification_policy
            .mode) as keyof typeof v4VerificationModes,
      },
    },
    compute,
    cpu_fallback: compute === 'prefer_gpu' ? data.has('cpu_fallback') : false,
    gpu_policy: {
      estimated_vram_mb: parsePositiveInt(text('estimated_vram_mb')),
      preferred_tiers: tiers.length ? tiers : ['L4'],
      allow_chunk_downsize: allowDownsize,
      min_block_shape: minBlockShape,
    },
  };
  return JSON.stringify(spec);
}

function fromForm(
  form: HTMLFormElement,
  initial: AnyStudySpec,
  rows: StudyRow[],
) {
  if (initial.schema === 'research.v4') {
    return fromV4Form(form, initial, rows);
  }
  const data = new FormData(form);
  const text = (name: string) => String(data.get(name) ?? '').trim();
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
    version: parsePositiveInt(text('version')),
    snapshot: text('snapshot') || 'synthetic',
    method: text('method'),
    seed: parsePositiveInt(text('seed')),
    train: parsePositiveInt(text('train')),
    validation: parsePositiveInt(text('validation')),
    lookbacks: text('lookbacks')
      .split(/[,，]/)
      .map((n) => parsePositiveInt(n.trim())),
    cost_bps: text('cost_bps'),
    trials: parsePositiveInt(text('trials')),
    batch_size: parsePositiveInt(text('batch_size')),
    retries: parsePositiveInt(text('retries')),
    priority: parsePositiveInt(text('priority')),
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

function MatrixFormFields({ initial }: { initial: MatrixStudy }) {
  const [taskType, setTaskType] = useState<keyof typeof v4TaskTypes>(
    initial.task_type,
  );
  const [compute, setCompute] = useState<string>(initial.compute);
  const defaultLayout: keyof typeof v4MatrixLayouts =
    taskType === 'factor_correlation'
      ? 'symmetric_tiles'
      : taskType === 'deep_learning_factor'
        ? 'time_major'
        : taskType === 'factor_combination_search'
          ? 'asset_major'
          : 'panel_chunked';
  return (
    <div className="study-form-grid">
      <div className="study-wide">
        <h4>矩阵与 GPU 研究计划（research.v4）</h4>
        <p className="study-small">
          所有输入均锁定精确版本 ObjectRef，张量分片经固定种子 CPU
          抽检或误差界核验；深度学习权重仅允许 SafeTensors 或规范 JSON。
        </p>
      </div>
      <label>
        矩阵任务类型
        <select
          name="task_type"
          value={taskType}
          onChange={(e) =>
            setTaskType(e.target.value as keyof typeof v4TaskTypes)
          }
        >
          {Object.entries(v4TaskTypes).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
      </label>
      <label>
        执行场所
        <select name="execution_venue" defaultValue={initial.execution_venue}>
          {Object.entries(v4ExecutionVenues).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
      </label>
      <label>
        研究代号
        <input
          name="research_id"
          required
          maxLength={48}
          pattern="[a-z][a-z0-9\x2D]{0,47}"
          defaultValue={initial.research_id}
        />
      </label>
      <label>
        版本
        <input
          name="version"
          required
          type="number"
          min="1"
          max="1000000"
          defaultValue={initial.version}
        />
      </label>
      <label>
        请求代号
        <input
          name="request_id"
          required
          maxLength={64}
          defaultValue={initial.request_id}
        />
      </label>
      <label>
        到期时间（UTC）
        <input
          name="expires_at"
          required
          type="datetime-local"
          step="1"
          defaultValue={utcInput(initial.budget.expires_at)}
        />
      </label>
      <label>
        搜索方法
        <select name="method" defaultValue={initial.search_space.method}>
          {Object.entries(methods).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
      </label>
      <label>
        候选总数
        <input
          name="trials"
          type="number"
          required
          min={1}
          max={4096}
          defaultValue={initial.search_space.trials}
        />
      </label>
      <label>
        每轮候选数
        <input
          name="batch_size"
          type="number"
          required
          min={1}
          max={4096}
          defaultValue={initial.search_space.batch_size}
        />
      </label>
      <label>
        随机种子
        <input
          name="seed"
          type="number"
          required
          min={0}
          max={2147483647}
          defaultValue={initial.search_space.seed}
        />
      </label>
      {taskType === 'deep_learning_factor' && (
        <>
          <label>
            模型架构白名单
            <select
              name="architecture_id"
              defaultValue={
                initial.search_space.architecture_id ?? 'tcn_sequence_v1'
              }
            >
              {Object.entries(v4Architectures).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </label>
          <label>
            权重安全格式
            <select
              name="weights_format"
              defaultValue={
                initial.search_space.weights_format ?? 'safetensors'
              }
            >
              {Object.entries(v4WeightsFormats).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </label>
        </>
      )}
      <label>
        矩阵分片布局
        <select
          key={taskType}
          name="matrix_layout"
          defaultValue={defaultLayout}
        >
          {Object.entries(v4MatrixLayouts).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
      </label>
      <label>
        最大并行分片数
        <input
          name="max_parallel_shards"
          type="number"
          required
          min={1}
          max={256}
          defaultValue={initial.matrix_mode.max_parallel_shards}
        />
      </label>
      <label>
        张量计算精度
        <select
          name="compute_dtype"
          defaultValue={initial.matrix_mode.compute_dtype}
        >
          {Object.entries(v4ComputeDtypes).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
      </label>
      <label>
        等价性核验模式
        <select
          name="verification_mode"
          defaultValue={initial.matrix_mode.verification_policy.mode}
        >
          {Object.entries(v4VerificationModes).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
      </label>
      <label>
        计算要求
        <select
          name="compute"
          value={compute}
          onChange={(e) => setCompute(e.target.value)}
        >
          {Object.entries(computeModes).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
      </label>
      <label>
        预估显存（MiB）
        <input
          name="estimated_vram_mb"
          type="number"
          required
          min={256}
          max={1048576}
          defaultValue={initial.gpu_policy.estimated_vram_mb}
        />
      </label>
      <div className="study-wide">
        <span>首选 GPU 规格档位：</span>
        <div className="study-buttons">
          {v4GpuTiers.map((tier) => (
            <label key={tier} className="study-check">
              <input
                type="checkbox"
                name={`tier_${tier}`}
                defaultChecked={initial.gpu_policy.preferred_tiers.includes(
                  tier,
                )}
              />
              {tier}
            </label>
          ))}
        </div>
      </div>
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
      <label className="study-wide study-check">
        <input
          name="allow_chunk_downsize"
          type="checkbox"
          defaultChecked={initial.gpu_policy.allow_chunk_downsize}
        />
        显存受限时允许自动缩小分块尺寸（allow_chunk_downsize）
      </label>
      <label>
        算力预算上限（CU，十进制）
        <input
          name="max_compute_units"
          type="text"
          inputMode="decimal"
          required
          defaultValue={initial.budget.max_compute_units}
        />
      </label>
      <label>
        最长墙钟时间（秒）
        <input
          name="max_wall_seconds"
          type="number"
          required
          min={10}
          max={604800}
          defaultValue={initial.budget.max_wall_seconds}
        />
      </label>
      <label>
        总尝试上限
        <input
          name="max_attempts"
          type="number"
          required
          min={1}
          max={65535}
          defaultValue={initial.budget.max_attempts}
        />
      </label>
      <label>
        优先级
        <input
          name="priority"
          type="number"
          required
          min={0}
          max={9}
          defaultValue={initial.budget.priority}
        />
      </label>
    </div>
  );
}

function FormFields({ initial, card }: Pick<Props, 'initial' | 'card'>) {
  if (initial.schema === 'research.v4') {
    return <MatrixFormFields initial={initial} />;
  }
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
  const expiresAt = specExpiresAt(spec);
  const expired = Date.now() >= expiresAt * 1000;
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
            有效期至 {utc(expiresAt)}
            。登记后内容不可改写，需升版才能修改。登记不会授权交易。
          </p>
          {spec.schema !== 'research.v4' && spec.budget === 'exclusive' && (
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
    if (file.size > studyV4EnvelopeBytes) {
      setIssue(
        initial.schema === 'research.v4'
          ? '文件过大，research.v4 声明不超过 64 KiB。'
          : '文件过大，请使用不超过 16 KiB 的声明。',
      );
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
        const unwrapped = studyFile(content);
        if (file.size > studyBytes && !isV4CandidateText(unwrapped)) {
          setIssue('文件过大，请使用不超过 16 KiB 的声明。');
          return;
        }
        if (
          file.size > studyV4Bytes &&
          !content.trimStart().startsWith('{"content"')
        ) {
          setIssue('文件过大，research.v4 声明不超过 64 KiB。');
          return;
        }
        setText(unwrapped);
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
      content = raw
        ? studyFile(text)
        : fromForm(event.currentTarget, initial, rows);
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
          {base
            ? '从 v' + base.version + ' 新建版本'
            : initial.schema === 'research.v4'
              ? '新建矩阵与 GPU 研究计划'
              : '新建研究计划'}
        </h3>
        <button type="button" disabled={disabled || reading} onClick={close}>
          返回列表
        </button>
      </div>
      <p className="study-small">
        {card
          ? '仅可登记同一版本和口径的研究声明。'
          : initial.schema === 'research.v4'
            ? '矩阵与 GPU 计划（research.v4）使用锁定版本 ObjectRef 与分片核验策略。'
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
                  maxLength={studyV4EnvelopeBytes}
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                />
              </label>
              <p className="study-small">
                接受计划原文或仅含 content 的本地工具文档（日线/事件不超过 16
                KiB，research.v4 不超过 64
                KiB）。正文原样送检，保留重复字段供拒绝。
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
