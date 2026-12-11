import { useState } from 'react';
import { flowPresets, readFlowWindow, type FlowWindow } from './flowWindows';

const storageKey = 'fertile.options.flow-presets.v1';
const nameLimit = 40;
const presetLimit = 16;
const localDateTime = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;

type SavedPreset = { name: string; window: FlowWindow };

function isSavedPreset(value: unknown): value is SavedPreset {
  if (
    !value ||
    typeof value !== 'object' ||
    !('name' in value) ||
    !('window' in value)
  )
    return false;
  const { name, window } = value;
  if (typeof name !== 'string' || !name.trim() || name.length > nameLimit)
    return false;
  if (!window || typeof window !== 'object') return false;
  const { start, end, verified } = window as Partial<FlowWindow>;
  return (
    typeof verified === 'boolean' &&
    typeof start === 'string' &&
    typeof end === 'string' &&
    localDateTime.test(start) &&
    localDateTime.test(end) &&
    Boolean(readFlowWindow({ start, end, verified }))
  );
}

function readPresets(): SavedPreset[] {
  try {
    const raw: unknown = JSON.parse(
      window.localStorage.getItem(storageKey) ?? '[]',
    );
    if (!Array.isArray(raw)) return [];
    const presets = new Map<string, SavedPreset>();
    for (const value of raw.slice(0, presetLimit)) {
      if (!isSavedPreset(value)) continue;
      const { start, end, verified } = value.window;
      presets.set(value.name, {
        name: value.name,
        window: { start, end, verified },
      });
    }
    return [...presets.values()];
  } catch {
    return [];
  }
}

export function FlowPresets({
  filters,
  onApply,
}: {
  filters: FlowWindow;
  onApply: (filters: FlowWindow) => void;
}) {
  const [saved, setSaved] = useState(readPresets);
  const [name, setName] = useState('');
  const [message, setMessage] = useState('');
  function write(next: SavedPreset[], success: string) {
    try {
      window.localStorage.setItem(storageKey, JSON.stringify(next));
      setSaved(next);
      setMessage(success);
    } catch {
      setMessage('当前浏览器无法保存流水预设。');
    }
  }

  function save() {
    const label = name.trim();
    if (!label || label.length > nameLimit || !readFlowWindow(filters)) {
      setMessage('请填写预设名称和递增的 UTC 时间区间。');
      return;
    }
    if (flowPresets.some(({ name }) => name === label)) {
      setMessage('请使用不同于内置预设的名称。');
      return;
    }
    const next = saved.filter((preset) => preset.name !== label);
    if (next.length >= presetLimit) {
      setMessage('请先删除一个预设。');
      return;
    }
    write([...next, { name: label, window: filters }], '已保存流水预设。');
  }

  return (
    <section className="option-flow-presets" aria-label="流水预设">
      <div className="option-flow-preset-buttons">
        {flowPresets.map((preset) => (
          <button
            key={preset.name}
            type="button"
            onClick={() => onApply(preset.window(Date.now()))}
          >
            {preset.name}
          </button>
        ))}
        {saved.map((preset) => (
          <button
            key={preset.name}
            type="button"
            onClick={() => onApply(preset.window)}
          >
            {preset.name}
          </button>
        ))}
      </div>
      <p className="option-note">
        预设沿用现有合约和 UTC 查询区间。历史核验仅返回已发布的同一区间报告。
        当前流水接口没有 0DTE、权利金、主动方向或置信度筛选。
      </p>
      <details className="option-flow-preset-management">
        <summary>管理自定义预设</summary>
        <form
          className="option-flow-preset-buttons"
          onSubmit={(event) => {
            event.preventDefault();
            save();
          }}
        >
          <label className="option-field">
            预设名称
            <input
              value={name}
              onChange={(event) => setName(event.target.value)}
              maxLength={nameLimit}
              required
            />
          </label>
          <button type="submit" className="refresh">
            保存当前筛选
          </button>
        </form>
        {saved.length > 0 && (
          <div className="option-flow-preset-buttons">
            {saved.map((preset) => (
              <button
                key={preset.name}
                type="button"
                onClick={() =>
                  write(
                    saved.filter(({ name }) => name !== preset.name),
                    '已删除流水预设。',
                  )
                }
              >
                删除 {preset.name}
              </button>
            ))}
          </div>
        )}
        <p className="option-note">
          此浏览器只保存模式和时间区间，预设使用时沿用当前合约。
        </p>
        {message && <p role="status">{message}</p>}
      </details>
    </section>
  );
}
