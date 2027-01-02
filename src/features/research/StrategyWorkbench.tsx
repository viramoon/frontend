import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useId, useRef, useState, type ReactNode } from 'react';
import { WebRequestError } from '../../api';
import { validationDiagnostic } from '../../api/researchWeb';
import { Link, useSearchParams } from 'react-router-dom';
import { DecisionSignalsDrawer } from '../../components/DecisionSignalsDrawer';
import { ObjectRefCapsule } from '../../components/EntityPopover';
import { ResearchLineageView } from '../../components/ResearchLineageView';
import { decimalBarPercent, maxDecimalMagnitude } from '../../domain/decimal';
import {
  researchHref,
  researchNetworkMode,
  type Compilation,
  type CompiledPlan,
  type ResearchAdapter,
  type Strategy,
} from '../../domain/research/adapter';
import {
  matchesObjectDigest,
  parseDependencyObjectRef,
  requestedObjectRef,
  subaccountPrepareBindHref,
  type ObjectRefView,
} from '../../domain/research/lineage';
import { formatUserFacingError } from '../../domain/userFacingErrors';
import { useDecisionSignals } from '../../hooks/useDecisionSignals';
import { useResearchLineage } from '../../hooks/useResearchLineage';
import { replayStrategyId } from './legacyStrategyLinks';
import { StrategyCandidates } from './StrategyCandidates';
import {
  checkYamlSize,
  InvalidYaml,
  locateYamlDiagnostic,
} from './yamlValidation';
import {
  FixtureNotice,
  LoadFailure,
  PendingSubmission,
} from './ResearchStates';
import type { RunSubmission } from './useRunSubmission';
import { RunSetup } from './RunSetup';
import { PaperStrategies } from './PaperStrategies';
import { StudyPlans } from './StudyPlans';
import './yaml-editor.css';

const versionKey = ({ id, version }: Strategy) => `${id}@${version}`;
const versionHref = (strategy: Strategy) =>
  `/strategies/${encodeURIComponent(strategy.id)}?version=${encodeURIComponent(strategy.version)}`;

function matchesStrategyRef(strategy: Strategy, ref?: ObjectRefView | null) {
  return (
    ref?.kind === 'strategy_template' &&
    strategy.id === ref.id &&
    strategy.version === ref.version &&
    (!ref.digest ||
      (strategy.kind === 'backtest' &&
        !!strategy.contentSha256 &&
        matchesObjectDigest(ref.digest, strategy.contentSha256)))
  );
}

function libraryHref(search: URLSearchParams, library?: 'paper' | 'studies') {
  const params = new URLSearchParams();
  if (library) params.set('library', library);
  for (const key of ['market', 'calendar']) {
    if (search.get(key) === 'replay') params.set(key, 'replay');
  }
  return params.size ? '/strategies?' + params.toString() : '/strategies';
}

function downloadHref(yaml: string) {
  return `data:application/yaml;charset=utf-8,${encodeURIComponent(yaml)}`;
}

function yamlContent(file: File): Promise<string> {
  checkYamlSize(file.size);
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () =>
      reject(
        new InvalidYaml({
          code: 'FILE_READ_FAILED',
          message: '无法读取文件，请重新选择。',
        }),
      );
    reader.onload = () => {
      try {
        resolve(
          new TextDecoder('utf-8', { fatal: true }).decode(
            reader.result as ArrayBuffer,
          ),
        );
      } catch {
        reject(
          new InvalidYaml({
            code: 'INVALID_UTF8',
            message: '请选择 UTF-8 编码的 YAML 文件。',
          }),
        );
      }
    };
    reader.readAsArrayBuffer(file);
  });
}

export function StrategyWorkbench({
  adapter,
  routeId,
  submission,
  missingVersion,
}: {
  adapter: ResearchAdapter;
  routeId?: string;
  missingVersion?: ReactNode;
  submission: RunSubmission;
}) {
  const [search] = useSearchParams();
  const version = search.get('version');
  const urlObjectRef = requestedObjectRef(search);
  const paper =
    !routeId &&
    adapter.source === 'web' &&
    adapter.paper &&
    search.get('library') === 'paper'
      ? adapter.paper
      : undefined;
  const studies =
    !routeId && adapter.source === 'web' && search.get('library') === 'studies'
      ? adapter.studies
      : undefined;
  const lineage = useResearchLineage({
    currentPage: 'strategies',
    category: studies ? 'studies' : 'strategies',
    enabled: adapter.source === 'web',
  });
  const decisionSignals = useDecisionSignals({
    replay: adapter.source !== 'web' || Boolean(studies),
  });
  const catalog = useQuery({
    enabled: !paper && !studies,
    networkMode: researchNetworkMode(adapter.source),
    gcTime: adapter.source === 'web' ? 0 : undefined,
    queryKey: ['research', adapter.source, 'strategies'],
    queryFn: () => adapter.listStrategies(),
  });
  const id = adapter.source === 'fixture' ? replayStrategyId(routeId) : routeId;
  const versions = (catalog.data ?? []).filter(
    (strategy) => strategy.id === id,
  );
  const selected =
    version === null
      ? versions[0]
      : versions.find((strategy) => strategy.version === version);

  if (missingVersion && catalog.isSuccess && !catalog.isFetching && !selected)
    return missingVersion;

  return (
    <section className="research-page">
      <header className="research-heading">
        <div>
          <h1>{routeId ? '策略详情' : '策略'}</h1>
          {routeId && (
            <p className="job-note">
              {id}
              {adapter.source === 'fixture' && ' · 合成策略目录'}
            </p>
          )}
          <FixtureNotice
            source={adapter.source}
            detail="内置 YAML 与回测作业用于预览研究工作流。"
          />
        </div>
        {routeId && (
          <div className="backtest-actions">
            {selected && selected.kind !== 'research_only' && (
              <Link
                to={subaccountPrepareBindHref({
                  strategyId: selected.id,
                  version: selected.version,
                  replay: adapter.source === 'fixture',
                })}
              >
                去子账户准备绑定 ↗
              </Link>
            )}
            <Link to={researchHref('/strategies', search)}>返回策略</Link>
          </div>
        )}
      </header>
      {!routeId &&
        adapter.source === 'web' &&
        (adapter.paper || adapter.studies) && (
          <nav className="research-nav paper-nav" aria-label="策略用途">
            <Link
              to={libraryHref(search)}
              aria-current={paper || studies ? undefined : 'page'}
            >
              日线回测
            </Link>
            {adapter.paper && (
              <Link
                to={libraryHref(search, 'paper')}
                aria-current={paper ? 'page' : undefined}
              >
                Paper 分钟
              </Link>
            )}
            {adapter.studies && (
              <Link
                to={libraryHref(search, 'studies')}
                aria-current={studies ? 'page' : undefined}
              >
                研究任务
              </Link>
            )}
          </nav>
        )}
      {studies ? (
        <>
          <StudyPlans library={studies} factors={adapter.listFactors} />
          {adapter.source === 'web' && <ResearchLineageView {...lineage} />}
        </>
      ) : paper ? (
        <>
          <PaperStrategies library={paper} />
          {adapter.source === 'web' && <ResearchLineageView {...lineage} />}
          {adapter.source === 'web' && (
            <DecisionSignalsDrawer {...decisionSignals} />
          )}
        </>
      ) : (
        <>
          {adapter.source === 'web' && <ResearchLineageView {...lineage} />}
          {adapter.source === 'web' && (
            <DecisionSignalsDrawer {...decisionSignals} />
          )}
          {catalog.isPending && <p role="status">正在读取策略目录…</p>}
          {catalog.isError && (
            <LoadFailure
              error={catalog.error}
              retry={() => void catalog.refetch()}
            >
              策略目录读取失败。
            </LoadFailure>
          )}
          {!catalog.isError &&
            catalog.data &&
            (routeId ? (
              selected ? (
                <>
                  {versions.length > 1 && (
                    <nav className="research-nav" aria-label="登记版本">
                      {versions.map((strategy) => (
                        <Link
                          key={versionKey(strategy)}
                          to={researchHref(versionHref(strategy), search)}
                          aria-current={
                            selected.version === strategy.version
                              ? 'page'
                              : undefined
                          }
                        >
                          {strategy.version}
                        </Link>
                      ))}
                    </nav>
                  )}
                  <StrategyCandidates
                    key={`candidates:${versionKey(selected)}`}
                    adapter={adapter}
                    strategy={selected}
                  />
                  {selected.kind === 'research_only' ? (
                    <section
                      className="backtest-panel research-stack"
                      aria-labelledby="research-only-heading"
                    >
                      <h2 id="research-only-heading">{selected.title}</h2>
                      <p>
                        <strong>研究专用 · 只读</strong>
                      </p>
                      <p>
                        <code>{versionKey(selected)}</code>
                      </p>
                      <p>{selected.definition}</p>
                      <p>{selected.conclusion}</p>
                    </section>
                  ) : (
                    <CompileForm
                      key={versionKey(selected)}
                      adapter={adapter}
                      registered={[selected]}
                      initial={selected}
                      submission={submission}
                    />
                  )}
                </>
              ) : (
                <p className="feedback">未找到该策略版本。</p>
              )
            ) : (
              <>
                <CompileForm
                  key={JSON.stringify({ urlObjectRef })}
                  adapter={adapter}
                  registered={catalog.data.filter(
                    (strategy) => strategy.kind === 'backtest',
                  )}
                  urlObjectRef={urlObjectRef}
                  submission={submission}
                />
                <section
                  className="backtest-panel"
                  aria-labelledby="strategy-catalog-heading"
                >
                  <h2 id="strategy-catalog-heading">策略目录</h2>
                  {!catalog.data.length && (
                    <p className="job-note">暂无登记的策略版本。</p>
                  )}
                  <ul className="research-catalog">
                    {catalog.data.map((strategy) => {
                      const focused = matchesStrategyRef(
                        strategy,
                        urlObjectRef,
                      );
                      return (
                        <li
                          key={versionKey(strategy)}
                          data-focused={focused || undefined}
                        >
                          <div>
                            <Link
                              to={researchHref(versionHref(strategy), search)}
                            >
                              {strategy.title}
                            </Link>
                            <code>{versionKey(strategy)}</code>
                          </div>
                          <div className="backtest-actions">
                            {strategy.kind !== 'research_only' && (
                              <Link
                                to={subaccountPrepareBindHref({
                                  strategyId: strategy.id,
                                  version: strategy.version,
                                  replay: adapter.source === 'fixture',
                                })}
                              >
                                去子账户准备绑定 ↗
                              </Link>
                            )}
                            <span className="job-status">
                              {strategy.kind === 'research_only'
                                ? '研究专用 · 只读'
                                : '配置回测'}
                            </span>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                </section>
              </>
            ))}
        </>
      )}
      {!routeId && adapter.source === 'fixture' && (
        <p className="research-example-link">
          <Link to={researchHref('/strategies/example', search)}>
            查看示例策略详情
          </Link>
        </p>
      )}
    </section>
  );
}

function CompileForm({
  adapter,
  registered,
  initial,
  urlObjectRef,
  submission,
}: {
  adapter: ResearchAdapter;
  registered: Strategy[];
  initial?: Strategy;
  urlObjectRef?: ObjectRefView | null;
  submission: RunSubmission;
}) {
  const [choice, setChoice] = useState('');
  const [file, setFile] = useState<File>();
  const [draft, setDraft] = useState('');
  const [fromEditor, setFromEditor] = useState(false);
  const [draggingFile, setDraggingFile] = useState(false);
  const [compiling, setCompiling] = useState(false);
  const [compiled, setCompilation] = useState<Compilation>();
  const [registeredPreview, setRegisteredPreview] = useState(false);
  const queryClient = useQueryClient();
  const [failed, setFailed] = useState('');
  const [upload, setUpload] = useState<string>();
  const [registerMessage, setRegisterMessage] = useState('');
  const uploadDescription = useId();
  const editorHelp = useId();
  const diagnosticsId = useId();
  const editor = useRef<HTMLTextAreaElement>(null);
  const strategy = choice
    ? registered.find((option) => versionKey(option) === choice)
    : urlObjectRef === undefined
      ? registered[0]
      : registered.find((option) => matchesStrategyRef(option, urlObjectRef));
  const stalePreview =
    registeredPreview &&
    compiled?.kind === 'compiled' &&
    (!strategy ||
      strategy.kind !== 'backtest' ||
      strategy.id !== compiled.plan.revision.id ||
      strategy.version !== compiled.plan.revision.version ||
      (!!strategy.contentSha256 &&
        strategy.contentSha256 !== compiled.plan.revision.contentSha256));
  const compilation = stalePreview ? undefined : compiled;
  const examples = adapter.source === 'fixture' ? adapter.examples : undefined;
  const fixtureFile = strategy && examples?.forVersion(strategy);
  const errorFile = examples?.invalidYaml;

  function reset() {
    setCompilation(undefined);
    setFromEditor(false);
    setFailed('');
    setUpload(undefined);
    setRegisterMessage('');
  }

  function selectFile(next?: File) {
    setFile(next);
    reset();
  }

  function changeDraft(content: string) {
    setDraft(content);
    reset();
  }

  async function compile(type: 'registered' | 'upload' | 'editor') {
    reset();
    setRegisteredPreview(type === 'registered');
    setFromEditor(type === 'editor');
    setCompiling(true);
    try {
      if (type === 'registered') {
        if (strategy) {
          const selection = { id: strategy.id, version: strategy.version };
          setCompilation(
            await adapter.compile({ kind: 'registered', selection }),
          );
        }
        return;
      }
      const content =
        type === 'editor' ? draft : file && (await yamlContent(file));
      if (content === undefined) return;
      if (type === 'editor')
        checkYamlSize(new TextEncoder().encode(content).length);
      const result = await adapter.compile({ kind: 'yaml', content });
      setCompilation(result);
      if (adapter.register && result.kind === 'compiled') setUpload(content);
    } catch (error) {
      if (error instanceof InvalidYaml) {
        setCompilation({ kind: 'invalid', diagnostics: [error.diagnostic] });
      } else {
        setFailed(
          error instanceof WebRequestError
            ? error.code === 'finance_contract_pending'
              ? '当前功能尚未在服务端启用。'
              : formatUserFacingError(error, {
                  fallback: '无法读取编译结果，请重试。',
                })
            : '无法读取编译结果，请重试。',
        );
      }
    } finally {
      setCompiling(false);
    }
  }

  const editorInvalid = fromEditor && compilation?.kind === 'invalid';

  async function registerUpload(plan: CompiledPlan) {
    if (!adapter.register || upload === undefined || compiling) return;
    setCompiling(true);
    setRegisterMessage('');
    try {
      const actual = await adapter.register(upload);
      const expected = plan.revision;
      if (
        actual.id !== expected.id ||
        actual.version !== expected.version ||
        actual.contentSha256 !== expected.contentSha256
      ) {
        reset();
        setFailed('登记结果与编译预览不一致，请重新校验。');
        return;
      }
      setUpload(undefined);
      setRegisterMessage('策略版本已登记。');
      void queryClient.invalidateQueries({
        queryKey: ['research', adapter.source, 'strategies'],
      });
    } catch (error) {
      const diagnostic = validationDiagnostic(error);
      if (diagnostic) {
        setCompilation({ kind: 'invalid', diagnostics: [diagnostic] });
        setUpload(undefined);
      } else {
        setRegisterMessage(
          error instanceof WebRequestError
            ? error.code === 'finance_contract_pending'
              ? '当前功能尚未在服务端启用。'
              : formatUserFacingError(error, {
                  fallback: '登记失败，请重试。',
                })
            : '登记失败，请重试。',
        );
      }
    } finally {
      setCompiling(false);
    }
  }

  const stepState = registerMessage
    ? 3
    : compilation?.kind === 'compiled'
      ? 2
      : 1;

  return (
    <div className="research-stack">
      <section
        className="backtest-panel research-stack"
        aria-labelledby="strategy-compile-heading"
      >
        <div className="panel-heading research-panel-heading">
          <h2 id="strategy-compile-heading">
            {initial?.title ?? '编译策略配置'}
          </h2>
          <span className="job-note" role="group" aria-label="策略提交流程进度">
            步骤 {stepState}/3 ·{' '}
            {stepState === 1
              ? '① 选择或编辑 YAML'
              : stepState === 2
                ? '② 已校验 SHA-256 预览'
                : '③ 已登记版本并可发起回测'}
          </span>
        </div>
        <fieldset className="research-source-grid" disabled={compiling}>
          <form
            className="research-form"
            onSubmit={(event) => {
              event.preventDefault();
              void compile('registered');
            }}
          >
            <label>
              登记版本
              <select
                value={strategy ? versionKey(strategy) : ''}
                onChange={(event) => {
                  setChoice(event.target.value);
                  reset();
                }}
              >
                {!strategy && urlObjectRef !== undefined && (
                  <option value="" disabled>
                    未找到链接中的版本，请重新选择
                  </option>
                )}
                {registered.map((option) => (
                  <option key={versionKey(option)} value={versionKey(option)}>
                    {option.title} · {option.version}
                  </option>
                ))}
              </select>
            </label>
            <div className="backtest-actions">
              <button type="submit" disabled={!strategy}>
                预览登记版本
              </button>
              {fixtureFile && (
                <a
                  download={fixtureFile.filename}
                  href={downloadHref(fixtureFile.yaml)}
                >
                  下载示例 YAML
                </a>
              )}
            </div>
          </form>
          {!initial && (
            <form
              className="research-form"
              onSubmit={(event) => {
                event.preventDefault();
                void compile('upload');
              }}
            >
              <label
                className="research-upload"
                data-dragging={draggingFile || undefined}
                onDragOver={(event) => {
                  if (!event.dataTransfer.types.includes('Files')) return;
                  event.preventDefault();
                  event.dataTransfer.dropEffect = compiling ? 'none' : 'copy';
                  if (!compiling) setDraggingFile(true);
                }}
                onDragLeave={(event) => {
                  if (
                    !(event.relatedTarget instanceof Node) ||
                    !event.currentTarget.contains(event.relatedTarget)
                  ) {
                    setDraggingFile(false);
                  }
                }}
                onDrop={(event) => {
                  event.preventDefault();
                  setDraggingFile(false);
                  const dropped = event.dataTransfer.files[0];
                  if (dropped && !compiling) selectFile(dropped);
                }}
              >
                <input
                  type="file"
                  accept=".yaml,.yml,application/yaml,text/yaml"
                  aria-label="上传 YAML"
                  aria-describedby={`${uploadDescription}-hint ${uploadDescription}-file`}
                  onChange={(event) => {
                    selectFile(event.currentTarget.files?.[0]);
                    event.currentTarget.value = '';
                  }}
                />
                <strong>点击选择或拖入 YAML 文件</strong>
                <span
                  className="research-upload-hint"
                  id={`${uploadDescription}-hint`}
                >
                  .yaml、.yml · UTF-8 · 最大 256 KiB
                </span>
                <span
                  id={`${uploadDescription}-file`}
                  role="status"
                  aria-live="polite"
                >
                  {file && `已选择 ${file.name}`}
                </span>
              </label>
              <div className="backtest-actions">
                <button type="submit" disabled={!file}>
                  校验并预览文件
                </button>
                {errorFile && (
                  <a
                    download={errorFile.filename}
                    href={downloadHref(errorFile.yaml)}
                  >
                    下载校验错误示例
                  </a>
                )}
              </div>
            </form>
          )}
        </fieldset>
        <details className="research-yaml-editor">
          <summary>在线编辑 YAML</summary>
          <form
            className="research-form"
            onSubmit={(event) => {
              event.preventDefault();
              if (draft.trim() && !compiling) void compile('editor');
            }}
          >
            <label>
              策略 YAML
              <textarea
                ref={editor}
                rows={10}
                spellCheck={false}
                disabled={compiling}
                value={draft}
                aria-invalid={editorInvalid || undefined}
                aria-describedby={
                  editorInvalid ? `${editorHelp} ${diagnosticsId}` : editorHelp
                }
                onChange={(event) => changeDraft(event.target.value)}
              />
            </label>
            <p id={editorHelp} className="job-note">
              粘贴或编辑 YAML，支持 UTF-8，最多 256 KiB。
            </p>
            <div className="backtest-actions">
              <button type="submit" disabled={compiling || !draft.trim()}>
                校验并预览编辑内容
              </button>
              {fixtureFile && (
                <button
                  type="button"
                  disabled={compiling}
                  onClick={() => changeDraft(fixtureFile.yaml)}
                >
                  载入示例 YAML
                </button>
              )}
            </div>
          </form>
        </details>
        {compiling && <p role="status">正在读取并校验 YAML 配置…</p>}
        {failed && (
          <p role="alert" className="job-message">
            {failed}
          </p>
        )}
        {compilation?.kind === 'invalid' && (
          <div id={diagnosticsId} role="alert" className="research-diagnostics">
            <h3>校验失败</h3>
            <ul>
              {compilation.diagnostics.map((error, index) => (
                <li key={`${error.code}-${index}`}>
                  <strong>
                    {error.location &&
                      `第 ${error.location.line} 行，第 ${error.location.column} 列 · `}
                    {error.code}
                  </strong>
                  {error.path !== undefined && (
                    <code>{error.path || '文档根节点'}</code>
                  )}
                  <p>{error.message}</p>
                  {editorInvalid && error.location && (
                    <button
                      type="button"
                      onClick={() => {
                        if (error.location)
                          locateYamlDiagnostic(editor.current, error.location);
                      }}
                      aria-label={`定位第 ${error.location.line} 行，第 ${error.location.column} 列`}
                    >
                      定位编辑位置
                    </button>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>
      {stalePreview && (
        <p role="alert">预览与当前登记版本不匹配，请重新核验。</p>
      )}
      {compilation?.kind === 'compiled' && (
        <>
          <PlanPreview
            plan={compilation.plan}
            replay={adapter.source === 'fixture'}
          />
          {upload !== undefined && (
            <div className="backtest-actions">
              <button
                type="button"
                disabled={compiling}
                onClick={() => void registerUpload(compilation.plan)}
              >
                登记已校验的版本
              </button>
            </div>
          )}
          {registerMessage && <p role="status">{registerMessage}</p>}
          {upload === undefined && (
            <RunSetup
              key={compilation.plan.revision.contentSha256}
              adapter={adapter}
              plan={compilation.plan}
              submission={submission}
            />
          )}
        </>
      )}
      {(submission.pending || submission.notice) && (
        <section className="backtest-panel" aria-label="作业恢复">
          <PendingSubmission submission={submission} />
        </section>
      )}
    </div>
  );
}

function StrategyPipelineDag({ plan }: { plan: CompiledPlan }) {
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [pinnedId, setPinnedId] = useState<string | null>(null);

  const nodes =
    plan.pipelineNodes && plan.pipelineNodes.length > 0
      ? plan.pipelineNodes
      : plan.dependencies
          .filter((dep) => dep.name !== '执行模型')
          .map((dep) => {
            const isFactor =
              dep.ref.startsWith('factor.') ||
              dep.ref.startsWith('factor/') ||
              dep.ref.startsWith('alpha/') ||
              dep.ref.startsWith('indicator.');
            return {
              stage: isFactor ? ('factor' as const) : ('module' as const),
              localId: dep.name,
              component: dep.ref,
              kind: dep.ref.split('.')[0] || (isFactor ? 'factor' : 'module'),
              dependsOn: [] as readonly string[],
              warmupSessions:
                typeof plan.warmupSessions === 'number' && isFactor
                  ? plan.warmupSessions
                  : 0,
              availableAt: 'session_close',
              output: null,
            };
          });

  if (nodes.length === 0) return null;
  const factorNodes = nodes.filter((n) => n.stage === 'factor');
  const moduleNodes = nodes.filter((n) => n.stage === 'module');
  const byId = new Map(nodes.map((n) => [n.localId, n]));
  const dependedBy = new Map<string, string[]>();
  for (const n of nodes) {
    for (const dep of n.dependsOn) {
      const list = dependedBy.get(dep) ?? [];
      list.push(n.localId);
      dependedBy.set(dep, list);
    }
  }

  const activeId = hoveredId ?? pinnedId;
  const related = new Set<string>();
  let inputsActive = false;
  let outputsActive = false;
  if (activeId && byId.has(activeId)) {
    related.add(activeId);
    const upQueue = [activeId];
    while (upQueue.length > 0) {
      const curr = upQueue.pop()!;
      const currNode = byId.get(curr);
      if (!currNode) continue;
      if (currNode.stage === 'factor' || currNode.dependsOn.length === 0) {
        inputsActive = true;
      }
      for (const parent of currNode.dependsOn) {
        if (!related.has(parent) && byId.has(parent)) {
          related.add(parent);
          upQueue.push(parent);
        }
      }
    }
    const downQueue = [activeId];
    while (downQueue.length > 0) {
      const curr = downQueue.pop()!;
      const children = dependedBy.get(curr) ?? [];
      if (children.length === 0) {
        outputsActive = true;
      }
      for (const child of children) {
        if (!related.has(child)) {
          related.add(child);
          downQueue.push(child);
        }
      }
    }
  }
  const hasAnyEdges = nodes.some((n) => n.dependsOn.length > 0);
  const togglePin = (id: string) =>
    setPinnedId((prev) => (prev === id ? null : id));

  return (
    <section
      className="strategy-pipeline-dag"
      aria-label="策略内部组件依赖流水线"
      onKeyDown={(event) => {
        if (event.key === 'Escape' && pinnedId !== null) {
          event.preventDefault();
          setPinnedId(null);
        }
      }}
    >
      <div className="strategy-dag-head">
        <h3>策略内部组件依赖与预热流水线</h3>
        <span className="job-note">
          因子/指标 {factorNodes.length} 项 → 信号/风控模块 {moduleNodes.length}{' '}
          项 → 组合配方 {plan.sleeves.length} 项
          {pinnedId && (
            <span className="strategy-dag-pin-pill">
              已锁定 {pinnedId} · Esc 解锁
            </span>
          )}
        </span>
      </div>
      <div className="strategy-dag-columns">
        <div className="strategy-dag-col">
          <div className="strategy-dag-col-title">1. 输入源与 PIT 股票池</div>
          <div
            className="strategy-dag-card"
            data-role="input"
            data-dag-active={inputsActive ? 'true' : undefined}
            data-dag-dimmed={
              activeId !== null && hasAnyEdges && !inputsActive
                ? 'true'
                : undefined
            }
          >
            <span className="strategy-dag-tag">行情源</span>
            <strong>{plan.inputSpec?.bars.timeframe ?? plan.calendar}</strong>
            <small>
              {plan.inputSpec
                ? `${plan.inputSpec.bars.priceBasis} · ${plan.inputSpec.bars.availableAt}`
                : `日历 ${plan.calendar}`}
            </small>
          </div>
          <div
            className="strategy-dag-card"
            data-role="input"
            data-dag-active={inputsActive ? 'true' : undefined}
            data-dag-dimmed={
              activeId !== null && hasAnyEdges && !inputsActive
                ? 'true'
                : undefined
            }
          >
            <span className="strategy-dag-tag">
              {plan.inputSpec?.universe.pointInTime
                ? 'PIT 防幸存者偏差池'
                : '标的池'}
            </span>
            <strong>{plan.inputSpec?.universe.asset ?? plan.currency}</strong>
            <small>
              预热门槛{' '}
              {typeof plan.warmupSessions === 'number'
                ? `${plan.warmupSessions} 会话`
                : '未指定'}
            </small>
          </div>
        </div>

        <div className="strategy-dag-col">
          <div className="strategy-dag-col-title">2. 因子计算与预热</div>
          {factorNodes.length === 0 ? (
            <p className="job-note">无独立因子节点</p>
          ) : (
            factorNodes.map((node) => {
              const isRelated = activeId !== null && related.has(node.localId);
              const isPinned = pinnedId === node.localId;
              return (
                <div
                  key={node.localId}
                  className="strategy-dag-card"
                  data-role="factor"
                  data-dag-active={isRelated ? 'true' : undefined}
                  data-dag-pinned={isPinned ? 'true' : undefined}
                  data-dag-dimmed={
                    activeId !== null && hasAnyEdges && !isRelated
                      ? 'true'
                      : undefined
                  }
                  tabIndex={0}
                  onMouseEnter={() => setHoveredId(node.localId)}
                  onMouseLeave={() => setHoveredId(null)}
                  onFocus={() => setHoveredId(node.localId)}
                  onBlur={() => setHoveredId(null)}
                  onClick={() => togglePin(node.localId)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' || event.key === ' ') {
                      event.preventDefault();
                      togglePin(node.localId);
                    }
                  }}
                >
                  <div className="strategy-dag-badges">
                    <span className="strategy-dag-tag">{node.kind}</span>
                    {node.warmupSessions > 0 && (
                      <span className="strategy-dag-warmup">
                        预热 {node.warmupSessions} 会话
                      </span>
                    )}
                  </div>
                  <strong>
                    <code>{node.localId}</code>
                  </strong>
                  <small>
                    {node.component.replace('@', ' · v')}
                    {node.output ? ` · 输出 ${node.output}` : ''}
                  </small>
                </div>
              );
            })
          )}
        </div>

        <div className="strategy-dag-col">
          <div className="strategy-dag-col-title">3. 信号与风控模块拓扑</div>
          {moduleNodes.length === 0 ? (
            <p className="job-note">无模块节点</p>
          ) : (
            moduleNodes.map((node) => {
              const isRelated = activeId !== null && related.has(node.localId);
              const isPinned = pinnedId === node.localId;
              return (
                <div
                  key={node.localId}
                  className="strategy-dag-card"
                  data-role="module"
                  data-dag-active={isRelated ? 'true' : undefined}
                  data-dag-pinned={isPinned ? 'true' : undefined}
                  data-dag-dimmed={
                    activeId !== null && hasAnyEdges && !isRelated
                      ? 'true'
                      : undefined
                  }
                  tabIndex={0}
                  onMouseEnter={() => setHoveredId(node.localId)}
                  onMouseLeave={() => setHoveredId(null)}
                  onFocus={() => setHoveredId(node.localId)}
                  onBlur={() => setHoveredId(null)}
                  onClick={() => togglePin(node.localId)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' || event.key === ' ') {
                      event.preventDefault();
                      togglePin(node.localId);
                    }
                  }}
                >
                  <div className="strategy-dag-badges">
                    <span className="strategy-dag-tag">{node.kind}</span>
                    {node.warmupSessions > 0 && (
                      <span className="strategy-dag-warmup">
                        预热 {node.warmupSessions}
                      </span>
                    )}
                  </div>
                  <strong>
                    <code>{node.localId}</code>
                  </strong>
                  <small>{node.component.replace('@', ' · v')}</small>
                  {node.dependsOn.length > 0 && (
                    <div className="strategy-dag-deps">
                      {node.dependsOn.map((dep) => (
                        <span key={dep} className="strategy-dag-dep-pill">
                          ← {dep}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>

        <div className="strategy-dag-col">
          <div className="strategy-dag-col-title">4. 组合 Sleeve 与执行</div>
          {plan.sleeves.map((sleeve) => (
            <div
              key={sleeve.recipe}
              className="strategy-dag-card"
              data-role="sleeve"
              data-dag-active={outputsActive ? 'true' : undefined}
              data-dag-dimmed={
                activeId !== null && hasAnyEdges && !outputsActive
                  ? 'true'
                  : undefined
              }
            >
              <span className="strategy-dag-tag">
                优先级 P{sleeve.priority}
              </span>
              <strong>Sleeve · {sleeve.recipe}</strong>
              <small>预算权重 {sleeve.budgetWeight}</small>
            </div>
          ))}
          <div
            className="strategy-dag-card"
            data-role="execution"
            data-dag-active={outputsActive ? 'true' : undefined}
            data-dag-dimmed={
              activeId !== null && hasAnyEdges && !outputsActive
                ? 'true'
                : undefined
            }
          >
            <span className="strategy-dag-tag">模拟成交</span>
            <strong>
              {(plan.executionModel ?? plan.engine).replace('@', ' · v')}
            </strong>
            <small>
              佣金 {plan.commissionBps} bp · 滑点 {plan.slippageBps} bp
            </small>
          </div>
        </div>
      </div>
    </section>
  );
}

function PlanPreview({
  plan,
  replay = false,
}: {
  plan: CompiledPlan;
  replay?: boolean;
}) {
  return (
    <section
      className="backtest-panel research-stack"
      aria-labelledby="plan-heading"
    >
      <div className="panel-heading research-panel-heading">
        <h2 id="plan-heading">编译预览</h2>
        <div className="backtest-actions">
          <Link
            to={subaccountPrepareBindHref({
              strategyId: plan.revision.id,
              version: plan.revision.version,
              digest: plan.revision.contentSha256,
              replay,
            })}
          >
            去子账户准备绑定 ↗
          </Link>
          <span className="job-status succeeded">校验通过 · 模拟回测</span>
        </div>
      </div>
      <p>
        <strong>{plan.title}</strong> ·{' '}
        <code>
          {plan.revision.id}@{plan.revision.version}
        </code>
      </p>
      <dl className="research-facts">
        <div>
          <dt>内容 SHA-256</dt>
          <dd>
            <code>{plan.revision.contentSha256}</code>
          </dd>
        </div>
        <div>
          <dt>计划版本</dt>
          <dd>
            <code>{plan.planVersion}</code>
          </dd>
        </div>
        <div>
          <dt>引擎</dt>
          <dd>
            <code>{plan.engine}</code>
          </dd>
        </div>
        <div>
          <dt>来源与股票池</dt>
          <dd>
            <code>{plan.bars}</code>
            <br />
            <code>{plan.universe}</code>
          </dd>
        </div>
        <div>
          <dt>日历与预热</dt>
          <dd>
            {plan.calendar} · {plan.warmupSessions} 个会话
          </dd>
        </div>
        <div>
          <dt>决策与成交时钟</dt>
          <dd>{plan.timing}</dd>
        </div>
        <div>
          <dt>初始资金</dt>
          <dd>
            {plan.cash} {plan.currency}
          </dd>
        </div>
        <div>
          <dt>手续费 / 滑点</dt>
          <dd>
            {plan.commissionBps} / {plan.slippageBps} bp
          </dd>
        </div>
      </dl>
      <StrategyPipelineDag plan={plan} />
      <div className="research-source-grid">
        <div>
          <h3>锁定组件</h3>
          <ul className="research-rows">
            {plan.dependencies.map(({ name, ref }) => {
              const parsedDep = parseDependencyObjectRef(ref);
              return (
                <li key={name}>
                  {name}{' '}
                  {parsedDep ? (
                    <ObjectRefCapsule
                      objectRef={parsedDep}
                      label={ref}
                      replay={replay}
                    />
                  ) : (
                    <code>{ref}</code>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
        <div>
          <h3>组合配方</h3>
          {plan.sleeves.length > 0 && (
            <div className="sleeve-budget-bar" aria-hidden="true">
              {(() => {
                const maxWeight = maxDecimalMagnitude(
                  plan.sleeves.map((s) => s.budgetWeight),
                );
                return plan.sleeves.map((s, idx) => (
                  <span
                    key={s.recipe}
                    data-sleeve-idx={idx % 4}
                    style={{
                      flexGrow: Math.max(
                        1,
                        Math.round(
                          decimalBarPercent(s.budgetWeight, maxWeight) * 10,
                        ),
                      ),
                    }}
                  />
                ));
              })()}
            </div>
          )}
          <ul className="research-rows">
            {plan.sleeves.map(({ recipe, budgetWeight, priority }) => (
              <li key={recipe}>
                <code>{recipe}</code> · 预算权重 {budgetWeight} · 优先级{' '}
                {priority}
              </li>
            ))}
          </ul>
        </div>
      </div>
      {(plan.conflictRules || plan.executionModel || plan.sourceSha256) && (
        <details className="result-provenance">
          <summary>执行模型与冲突裁决规则</summary>
          <dl className="research-facts">
            {plan.executionModel && (
              <div>
                <dt>执行模型标识</dt>
                <dd>
                  <code>{plan.executionModel}</code>
                </dd>
              </div>
            )}
            {plan.sourceSha256 && (
              <div>
                <dt>提交源码 SHA-256</dt>
                <dd>
                  <code>{plan.sourceSha256}</code>
                </dd>
              </div>
            )}
            {plan.conflictRules && (
              <>
                <div>
                  <dt>决策快照 / 优先级裁决</dt>
                  <dd>
                    <code>{plan.conflictRules.decisionSnapshot}</code> ·{' '}
                    <code>{plan.conflictRules.priority}</code>（同优先级{' '}
                    <code>{plan.conflictRules.equalPriority}</code>）
                  </dd>
                </div>
                <div>
                  <dt>重复意图 / 开平冲突</dt>
                  <dd>
                    <code>{plan.conflictRules.duplicateIntents}</code> ·{' '}
                    <code>{plan.conflictRules.onEntryExitCollision}</code> ·
                    同会话重入{' '}
                    {plan.conflictRules.sameSessionReentry ? '允许' : '禁止'}
                  </dd>
                </div>
                <div>
                  <dt>缺失输入 / 缺失成交价</dt>
                  <dd>
                    <code>{plan.conflictRules.missingInput}</code> ·{' '}
                    <code>{plan.conflictRules.onMissingExecutionPrice}</code>
                  </dd>
                </div>
                <div>
                  <dt>Sleeve 记账与阶段顺序</dt>
                  <dd>
                    <code>{plan.conflictRules.sleeveAccounting}</code> ·{' '}
                    {plan.conflictRules.phaseOrder.join(' → ') || '未指定'}
                  </dd>
                </div>
                <div>
                  <dt>调仓 / 约束 / 整手余数顺序</dt>
                  <dd>
                    调仓{' '}
                    {plan.conflictRules.positionChangeOrder.join(' → ') ||
                      '未指定'}{' '}
                    · 约束{' '}
                    {plan.conflictRules.targetConstraintsOrder.join(' → ') ||
                      '未指定'}{' '}
                    · 整手{' '}
                    {plan.conflictRules.wholeLotRemainderOrder.join(' → ') ||
                      '未指定'}
                  </dd>
                </div>
              </>
            )}
          </dl>
        </details>
      )}
    </section>
  );
}
