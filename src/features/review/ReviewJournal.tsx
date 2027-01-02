import { useEffect, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { SymbolBadge } from '../../components/SymbolBadge';
import { extractReplayParams } from '../../domain/market/symbolNavigation';
import {
  parseDependencyObjectRef,
  objectRefHref,
} from '../../domain/research/lineage';
import { formatUserFacingError } from '../../domain/userFacingErrors';
import './review-journal.css';

function replayHref(path: string, search: string) {
  const active = extractReplayParams(search);
  if (!active.size) return path;
  const [beforeHash, hash] = path.split('#', 2);
  const [pathname, query] = beforeHash.split('?', 2);
  const params = new URLSearchParams(query);
  for (const [key, value] of active) params.set(key, value);
  return `${pathname}?${params}${hash !== undefined ? `#${hash}` : ''}`;
}

const prefix = 'fertile.review-journal.v1.';
const referenceLabels = {
  market: '行情快照',
  run: '回测 Run ID',
  job: '历史回测作业 ID',
  object: '研究对象引用',
  fill: '模拟成交引用',
} as const;
type Reference = {
  kind: keyof typeof referenceLabels;
  value: string;
  asOf?: string;
};
type Entry = {
  id: string;
  title: string;
  note: string;
  createdAt: string;
  reference?: Reference;
};

type PrefillDraft = {
  kind: Reference['kind'] | '';
  reference: string;
  title: string;
  asOf: string;
};

function parsePrefillSearch(search: URLSearchParams): PrefillDraft {
  const rawKind = search.get('kind')?.trim() ?? '';
  let kind: Reference['kind'] | '' =
    rawKind === 'market' ||
    rawKind === 'run' ||
    rawKind === 'job' ||
    rawKind === 'object' ||
    rawKind === 'fill'
      ? rawKind
      : '';
  let reference = search.get('reference')?.trim() ?? '';
  if (!kind) {
    if (search.get('run')?.trim()) {
      kind = 'run';
      reference = search.get('run')!.trim();
    } else if (search.get('fill')?.trim()) {
      kind = 'fill';
      reference = search.get('fill')!.trim();
    } else if (search.get('instrument')?.trim()) {
      kind = 'market';
      reference = search.get('instrument')!.trim();
    }
  } else if (!reference) {
    reference =
      (kind === 'run'
        ? search.get('run')
        : kind === 'fill'
          ? search.get('fill')
          : search.get('instrument')
      )?.trim() ?? '';
  }
  const title = search.get('title')?.trim() ?? '';
  const asOf = search.get('asOf')?.trim() ?? '';
  return { kind, reference, title, asOf };
}

function reads(): Entry[] {
  const entries: Entry[] = [];
  for (let index = 0; index < localStorage.length; index += 1) {
    const key = localStorage.key(index);
    if (!key?.startsWith(prefix)) continue;
    try {
      const entry = JSON.parse(
        localStorage.getItem(key) ?? 'null',
      ) as Entry | null;
      if (
        entry &&
        typeof entry.id === 'string' &&
        typeof entry.title === 'string' &&
        typeof entry.note === 'string' &&
        typeof entry.createdAt === 'string'
      )
        entries.push(entry);
    } catch {
      // An unreadable record must not hide the other entries.
    }
  }
  return entries.sort(
    (left, right) =>
      right.createdAt.localeCompare(left.createdAt) ||
      left.id.localeCompare(right.id),
  );
}

function initialState() {
  try {
    return { entries: reads(), error: '' };
  } catch {
    return { entries: [] as Entry[], error: '浏览器无法访问本地日志。' };
  }
}

function referenceFor(values: FormData) {
  const kind = values.get('kind') as Reference['kind'] | '';
  if (!kind) return;
  const value = String(values.get('reference') ?? '').trim();
  if (!value || !Object.hasOwn(referenceLabels, kind))
    throw new Error('请输入有效的关联引用。');
  if (
    kind === 'object' &&
    (!/^[a-z0-9_]+:/i.test(value) || !parseDependencyObjectRef(value))
  )
    throw new Error('请输入完整的研究对象引用。');
  if (kind === 'job' && !/^[1-9]\d*$/.test(value))
    throw new Error('请输入有效的历史作业号。');
  if (kind !== 'market') return { kind, value };
  const date = new Date(String(values.get('asOf') ?? ''));
  if (!Number.isFinite(date.getTime())) throw new Error('请输入行情快照时间。');
  return { kind, value, asOf: date.toISOString() };
}

function ReferenceView({
  reference,
  search,
}: {
  reference: Reference;
  search: URLSearchParams;
}) {
  const { kind, value, asOf } = reference;
  if (!Object.hasOwn(referenceLabels, kind) || typeof value !== 'string')
    return null;
  const object = kind === 'object' ? parseDependencyObjectRef(value) : null;
  const baseHref = object
    ? objectRefHref(object)
    : kind === 'run' || kind === 'job'
      ? `/backtests?${kind}=${encodeURIComponent(value)}`
      : undefined;
  const href = baseHref ? replayHref(baseHref, search.toString()) : undefined;
  return (
    <p className="review-reference">
      {referenceLabels[kind]} ·{' '}
      {href ? (
        <Link to={href}>{value}</Link>
      ) : kind === 'market' ? (
        <SymbolBadge
          instrument={value}
          replay={search.get('market') === 'replay'}
        />
      ) : (
        <code>{value}</code>
      )}
      {kind === 'market' && asOf && (
        <>
          {' '}
          ·{' '}
          <time dateTime={asOf}>
            {asOf.replace('T', ' ').replace(/Z$/, ' UTC')}
          </time>
        </>
      )}
    </p>
  );
}

export function ReviewJournal() {
  const [search] = useSearchParams();
  const initialPrefill = parsePrefillSearch(search);
  const [state, setState] = useState(initialState);
  const [kind, setKind] = useState<Reference['kind'] | ''>(
    () => initialPrefill.kind,
  );
  const [titleDraft, setTitleDraft] = useState(() => initialPrefill.title);
  const [referenceDraft, setReferenceDraft] = useState(
    () => initialPrefill.reference,
  );
  const [asOfDraft, setAsOfDraft] = useState(() => initialPrefill.asOf);
  const [message, setMessage] = useState('');
  const [entryQuery, setEntryQuery] = useState('');
  const [kindFilter, setKindFilter] = useState<
    'all' | Reference['kind'] | 'none'
  >('all');

  useEffect(() => {
    function onStorage(event: StorageEvent) {
      if (!event.key || event.key.startsWith(prefix)) setState(initialState());
    }
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    const title = String(values.get('title') ?? '').trim();
    const note = String(values.get('note') ?? '').trim();
    setMessage('');
    if (!title || !note) {
      setState((current) => ({ ...current, error: '请输入标题和复盘内容。' }));
      return;
    }
    let reference: Reference | undefined;
    try {
      reference = referenceFor(values);
    } catch (error) {
      setState((current) => ({
        ...current,
        error: formatUserFacingError(error, {
          fallback: '关联引用无效。',
          includeTraceId: false,
        }),
      }));
      return;
    }
    try {
      const id = Array.from(
        crypto.getRandomValues(new Uint32Array(4)),
        (part) => part.toString(16).padStart(8, '0'),
      ).join('');
      const entry = {
        id,
        createdAt: new Date().toISOString(),
        title,
        note,
        reference,
      };
      localStorage.setItem(prefix + entry.id, JSON.stringify(entry));
    } catch {
      setState((current) => ({
        ...current,
        error: '保存失败，请检查浏览器存储空间。',
      }));
      return;
    }
    setState(initialState());
    form.reset();
    setKind('');
    setTitleDraft('');
    setReferenceDraft('');
    setAsOfDraft('');
    setMessage('已保存复盘。');
  }

  const normalizedQuery = entryQuery.trim().toLowerCase();
  const filteredEntries = state.entries.filter((entry) => {
    if (kindFilter === 'none') {
      if (entry.reference) return false;
    } else if (kindFilter !== 'all') {
      if (entry.reference?.kind !== kindFilter) return false;
    }
    if (!normalizedQuery) return true;
    const haystack = [entry.title, entry.note, entry.reference?.value ?? '']
      .join(' ')
      .toLowerCase();
    return haystack.includes(normalizedQuery);
  });

  return (
    <section className="review-journal" aria-labelledby="review-title">
      <header className="page-heading">
        <div>
          <h1 id="review-title">复盘日志</h1>
          <p>记录保存在当前浏览器，可关联已有行情、回测或模拟成交。</p>
        </div>
      </header>
      <form aria-label="新增复盘" className="review-form" onSubmit={save}>
        <label>
          标题
          <input
            name="title"
            required
            maxLength={120}
            value={titleDraft}
            onChange={(event) => setTitleDraft(event.currentTarget.value)}
          />
        </label>
        <label>
          复盘内容
          <textarea name="note" required maxLength={5000} rows={4} />
        </label>
        <div className="review-fields">
          <label>
            关联类型
            <select
              name="kind"
              value={kind}
              onChange={(event) => {
                const nextKind = event.currentTarget.value as typeof kind;
                setKind(nextKind);
                const fallback =
                  nextKind === 'market'
                    ? (search.get('instrument')?.trim() ?? '')
                    : nextKind === 'run'
                      ? (search.get('run')?.trim() ?? '')
                      : nextKind === 'fill'
                        ? (search.get('fill')?.trim() ?? '')
                        : '';
                setReferenceDraft(fallback);
              }}
            >
              <option value="">无关联</option>
              {Object.entries(referenceLabels).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          {kind && (
            <label key={kind}>
              {kind === 'market' ? '标的 ID' : referenceLabels[kind]}
              <input
                name="reference"
                required
                maxLength={kind === 'object' ? 1024 : 160}
                value={referenceDraft}
                onChange={(event) =>
                  setReferenceDraft(event.currentTarget.value)
                }
              />
            </label>
          )}
          {kind === 'market' && (
            <label>
              快照时间（本地）
              <input
                type="datetime-local"
                name="asOf"
                required
                value={asOfDraft}
                onChange={(event) => setAsOfDraft(event.currentTarget.value)}
              />
            </label>
          )}
        </div>
        <button className="refresh" type="submit">
          保存复盘
        </button>
        {state.error && <p role="alert">{state.error}</p>}
        {message && <p role="status">{message}</p>}
      </form>
      <section
        className="review-entries"
        aria-labelledby="review-entries-title"
      >
        <div className="review-entries-head">
          <h2 id="review-entries-title">已保存的复盘</h2>
          {state.entries.length > 0 && (
            <span className="review-entries-count">
              {filteredEntries.length} / {state.entries.length} 条
            </span>
          )}
        </div>
        {state.entries.length > 0 && (
          <div className="review-filter-bar">
            <div className="review-category-bar" aria-hidden="true">
              {(
                ['market', 'run', 'job', 'object', 'fill', 'none'] as const
              ).map((cat) => {
                const count = state.entries.filter((e) =>
                  cat === 'none' ? !e.reference : e.reference?.kind === cat,
                ).length;
                return count > 0 ? (
                  <span key={cat} data-cat={cat} style={{ flexGrow: count }} />
                ) : null;
              })}
            </div>
            <input
              type="search"
              className="review-filter-search"
              aria-label="检索已保存复盘"
              placeholder="检索标题、正文或关联引用"
              value={entryQuery}
              onChange={(event) => setEntryQuery(event.currentTarget.value)}
            />
            <div
              className="review-filter-pills"
              role="group"
              aria-label="按引用类型筛选复盘"
            >
              {(
                [
                  ['all', '全部'],
                  ['market', '行情'],
                  ['run', '回测 Run'],
                  ['job', '历史作业'],
                  ['object', '研究对象'],
                  ['fill', '模拟成交'],
                  ['none', '无关联'],
                ] as const
              ).map(([value, label]) => {
                const count =
                  value === 'all'
                    ? state.entries.length
                    : state.entries.filter((e) =>
                        value === 'none'
                          ? !e.reference
                          : e.reference?.kind === value,
                      ).length;
                return (
                  <button
                    key={value}
                    type="button"
                    aria-label={label}
                    aria-pressed={kindFilter === value}
                    onClick={() => setKindFilter(value)}
                  >
                    <span>{label}</span>
                    {count > 0 && (
                      <small className="review-pill-count" aria-hidden="true">
                        {count}
                      </small>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        )}
        {state.entries.length === 0 && !state.error && <p>暂无复盘记录。</p>}
        {state.entries.length > 0 && filteredEntries.length === 0 && (
          <p className="job-note">没有符合当前筛选条件的复盘记录。</p>
        )}
        {filteredEntries.map((entry) => (
          <article key={entry.id} className="review-entry">
            <header>
              <h3>{entry.title}</h3>
              <time dateTime={entry.createdAt}>
                {new Date(entry.createdAt).toLocaleString()}
              </time>
            </header>
            <p className="review-note">{entry.note}</p>
            {entry.reference && (
              <ReferenceView reference={entry.reference} search={search} />
            )}
          </article>
        ))}
      </section>
    </section>
  );
}
