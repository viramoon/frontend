import { useState } from 'react';
import {
  planStates,
  studySchemas,
  validStudyId,
  type StudyFilters,
} from '../../domain/research/studies';

function FilterGroup<T extends string | number>({
  label,
  items,
  current,
  choose,
}: {
  label: string;
  items: readonly [T, string][];
  current: T | undefined;
  choose: (value: T | undefined) => void;
}) {
  return (
    <div className="study-buttons" role="group" aria-label={label}>
      <strong>{label}</strong>
      {items.map(([key, title]) => (
        <button
          type="button"
          key={key}
          aria-pressed={current === key}
          onClick={() => choose(current === key ? undefined : key)}
        >
          {current === key ? '✓ ' : ''}
          {title}
        </button>
      ))}
    </div>
  );
}

const schemas = Object.entries(studySchemas) as [
  keyof typeof studySchemas,
  string,
][];
const states = Object.entries(planStates)
  .filter(([key]) => key !== 'UNKNOWN')
  .map(
    ([key, label]) =>
      [key, label + ' · ' + key] as [
        NonNullable<StudyFilters['state']>,
        string,
      ],
  );

export function StudyFilterControls({
  current,
  apply,
}: {
  current: StudyFilters;
  apply: (filters: StudyFilters) => void;
}) {
  const [open, show] = useState(false);
  const [draft, set] = useState(current);
  const id = draft.studyId?.trim();
  const invalid = !!id && !validStudyId(id);
  const active = [
    current.schema || '',
    current.state || '',
    current.studyId || '',
    current.limit ? '每页 ' + current.limit + ' 项' : '',
  ]
    .filter(Boolean)
    .join(' · ');
  return (
    <div className="study-block">
      <div className="study-buttons">
        <button type="button" aria-expanded={open} onClick={() => show(!open)}>
          筛选服务端列表
        </button>
        {active && (
          <>
            <span>当前筛选 · {active}</span>
            <button
              type="button"
              onClick={() => {
                set({});
                apply({});
                show(false);
              }}
            >
              清除服务端筛选
            </button>
          </>
        )}
      </div>
      {open && (
        <div className="study-block" role="group" aria-label="服务端筛选条件">
          <FilterGroup
            label="任务类型"
            items={schemas}
            current={draft.schema}
            choose={(schema) => set({ ...draft, schema })}
          />
          <FilterGroup
            label="登记或补数状态"
            items={states}
            current={draft.state}
            choose={(state) => set({ ...draft, state })}
          />
          <FilterGroup<number>
            label="每页条数"
            items={[
              [16, '16'],
              [32, '32'],
              [64, '64'],
            ]}
            current={draft.limit}
            choose={(limit) => set({ ...draft, limit })}
          />
          <label>
            课题编号
            <input
              type="search"
              autoComplete="off"
              maxLength={64}
              value={draft.studyId ?? ''}
              onChange={(event) =>
                set({ ...draft, studyId: event.target.value })
              }
              aria-invalid={invalid}
            />
          </label>
          {invalid && (
            <p role="alert">
              请核对课题编号。限小写字母、数字、下划线和短横线，不能包含账户标识。
            </p>
          )}
          <p className="study-small">
            按外层任务状态筛选。再次点击已选项可取消选择，未选项不限。
          </p>
          <div className="study-buttons">
            <button
              type="button"
              disabled={invalid}
              onClick={() => {
                const query = {
                  ...(draft.schema && { schema: draft.schema }),
                  ...(draft.state && { state: draft.state }),
                  ...(draft.limit && { limit: draft.limit }),
                  ...(id && { studyId: id }),
                };
                set(query);
                apply(query);
                show(false);
              }}
            >
              应用筛选
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
