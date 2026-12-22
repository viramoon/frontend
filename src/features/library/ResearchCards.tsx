import type {
  LibrarySource,
  LibraryCard,
  ResearchLibrary,
} from '../../api/generated/types.gen';
import { reference, unavailable } from '../../api/studyCards';
import { useStudyLink } from '../../hooks/useStudyLink';
import {
  isTemplate,
  scopeKeys,
  templates,
} from '../../domain/research/studyEvents';
import { eventStudyFields } from '../../domain/research/studies';
export const roles = {
  body: '正文',
  data: '原表',
  guide: '导读',
  view: '重复视图',
};
const kinds = {
  date: '日期',
  decimal: '小数',
  text: '文字',
  identifier: '编号',
  percent: '百分数',
};
export function Source({
  source: s,
  url,
}: {
  source: LibrarySource;
  url: string;
}) {
  const place =
    s.role === 'body'
      ? '文档标签 ' + new URL(url).searchParams.get('tab')
      : '页签 ' + new URL(url).hash.slice(1);
  return (
    <details className="lib-origin">
      <summary>
        {roles[s.role]} · {place} · {s.locator} · 修订 {s.revision}
      </summary>
      <p>
        可见截止（UTC 纳秒） <code>{s.cutoff_ns}</code>
      </p>
      <p>
        来源摘要 <code>{s.digest}</code>
      </p>
      <p>
        原件导出摘要 <code>{s.export_sha256}</code>
      </p>
      {!!s.columns.length && (
        <>
          <p>
            区域末尾的 @ 指向表头行，0
            表示按原列字母读取。导读、重复视图和空行均不代表独立样本。
          </p>
          <dl className="lib-fields">
            {s.columns.map((c) => (
              <div key={c.name}>
                <dt>
                  {c.name} · {kinds[c.kind]}
                </dt>
                <dd>
                  原列「{c.label}」 · {c.unit}
                  {c.zone ? ' · ' + c.zone : ''}
                </dd>
                <dd>
                  缺失标记{' '}
                  {c.missing.length
                    ? c.missing.map((v) => JSON.stringify(v)).join('、')
                    : '未定义'}
                </dd>
              </div>
            ))}
          </dl>
        </>
      )}
    </details>
  );
}
function List({ items }: { items: string[] }) {
  return (
    <ul>
      {items.map((item, i) => (
        <li key={i}>{item}</li>
      ))}
    </ul>
  );
}
export function ResearchCard({
  card: c,
  library,
  open,
  active,
}: {
  card: LibraryCard;
  library: ResearchLibrary;
  open: (id: string) => void;
  active: string;
}) {
  const { follow } = useStudyLink();
  const card = reference(c);
  const simulation = unavailable(library, c, true),
    actual = unavailable(library, c, false);
  const names = [...library.documents, ...library.tables];
  const status =
    c.status === 'historical'
      ? '历史记录'
      : c.status === 'refuted'
        ? '已有反证'
        : '待数据';
  const scope = c.study_scope;
  return (
    <section className="lib-card" aria-label={'研究卡 ' + c.research_id}>
      <header className="lib-overline">
        <span>
          研究卡 · {c.research_id} · v{c.version}
        </span>
        <strong>{status}</strong>
      </header>
      <h3>
        {isTemplate(c.template)
          ? templates[c.template]
          : '当前版本不支持该模板'}
      </h3>
      <p>{c.hypothesis}</p>
      <div className="lib-links">
        {[...c.documents, ...c.tables].map((id) => {
          const s = library.sources?.find((x) => x.entry_id === id);
          return (
            <button
              key={id}
              type="button"
              aria-current={id === active ? 'page' : undefined}
              onClick={() => open(id)}
            >
              {s && roles[s.role]} · {names.find((x) => x.id === id)?.title} ·{' '}
              {s?.locator}
            </button>
          );
        })}
      </div>
      <dl className="lib-fields">
        <div>
          <dt>历史基准</dt>
          <dd>{c.baseline}</dd>
        </div>
        <div>
          <dt>成本（基点）</dt>
          <dd>{c.cost_bps}</dd>
        </div>
        <div>
          <dt>反例</dt>
          <dd>
            <List items={c.counterexamples} />
          </dd>
        </div>
        <div>
          <dt>数据缺口</dt>
          <dd>
            {c.data_gaps.length ? <List items={c.data_gaps} /> : '未列出'}
          </dd>
        </div>
      </dl>
      <details>
        <summary>公式、切分与核准映射</summary>
        <dl className="lib-fields">
          {[
            ['历史公式（只读）', c.formula],
            ['交易日历', c.calendar],
            ['样本切分', c.cutoffs],
            ['冻结条件', c.freeze_rule],
            ['模板', c.template],
            ['截止时点（UTC 纳秒）', c.as_of_ns],
            ['研究卡摘要', c.card_digest],
          ].map(([k, v]) => (
            <div key={k}>
              <dt>{k}</dt>
              <dd>{v}</dd>
            </div>
          ))}
        </dl>
        {scope ? (
          <dl className="lib-fields">
            {scopeKeys.map((k) => (
              <div key={k}>
                <dt>{eventStudyFields[k]}</dt>
                <dd>{scope[k]}</dd>
              </div>
            ))}
          </dl>
        ) : (
          <p>旧卡未提供核准映射，说明文字仅供查阅。</p>
        )}
      </details>
      <p className="lib-note">
        历史记录与合成模拟均不能证明独立复算或人工审核通过。
        {!library.stale_reason &&
          (actual || '真实研究仍需另行批准、编译输入快照。')}
        {!library.stale_reason && simulation !== actual && simulation}
      </p>
      <div className="lib-links">
        <button
          type="button"
          onClick={() => follow({ page: 'plan', card, mode: 'open' })}
        >
          查看关联计划与报告
        </button>
        {!simulation && (
          <button
            type="button"
            onClick={() => follow({ page: 'plan', card, mode: 'simulation' })}
          >
            预填合成模拟
          </button>
        )}
        {!actual && (
          <button
            className="lib-primary"
            type="button"
            onClick={() => follow({ page: 'plan', card, mode: 'snapshot' })}
          >
            预填真实研究计划
          </button>
        )}
      </div>
    </section>
  );
}
