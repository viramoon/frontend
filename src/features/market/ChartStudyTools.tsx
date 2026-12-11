import { useEffect, useId, useState, type FormEvent } from 'react';
import {
  chartStudyKey,
  chartStudySelection,
  chartPresets,
  countChartStudies,
  customChartStudy,
  maxChartStudies,
  type ChartStudy,
  type StudyDefinition,
} from '../../domain/market/chartStudies';
import type { MarketDataAdapter } from '../../domain/market/marketData';

type ReadCatalog = NonNullable<MarketDataAdapter['readIndicatorCatalog']>;

const paneLabels = {
  price: '价格叠加',
  volume: '成交量叠加',
  separate: '独立副图',
} as const;

const parameterLabels: Readonly<Record<string, string>> = {
  period: '周期',
  fast_period: '快线周期',
  slow_period: '慢线周期',
  signal_period: '信号线周期',
  lookback: '回看周期',
  k_period: 'K 周期',
  d_period: 'D 周期',
};

export function ChartStudyTools({
  readCatalog,
  presets,
  selected,
  onChange,
}: {
  readCatalog: ReadCatalog;
  presets: boolean;
  selected: readonly ChartStudy[];
  onChange: (studies: readonly ChartStudy[]) => void;
}) {
  const [open, setOpen] = useState(false);
  const [retry, setRetry] = useState(0);
  const [catalog, setCatalog] = useState<{
    read: ReadCatalog;
    retry: number;
    definitions?: readonly StudyDefinition[];
  }>();
  const [definitionId, setDefinitionId] = useState('');
  const [message, setMessage] = useState('');
  const toolsId = useId();
  const current =
    catalog?.read === readCatalog && catalog.retry === retry
      ? catalog
      : undefined;

  useEffect(() => {
    if (!open || current) return;
    const controller = new AbortController();
    void readCatalog(controller.signal).then(
      (definitions) => {
        if (!controller.signal.aborted)
          setCatalog({ read: readCatalog, retry, definitions });
      },
      () => {
        if (!controller.signal.aborted)
          setCatalog({ read: readCatalog, retry });
      },
    );
    return () => controller.abort();
  }, [open, readCatalog, retry, current]);
  const definitions = current?.definitions;
  const definition = definitions?.find(({ id }) => id === definitionId);

  function addStudy(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!definition) return;
    const form = new FormData(event.currentTarget);
    const params: Record<string, string | number> = {};
    for (const { name, rule } of definition.parameters) {
      if (rule.type === 'text_literal') {
        params[name] = rule.value;
        continue;
      }
      const value = form.get(name);
      const period = Number(value);
      if (
        typeof value !== 'string' ||
        value.trim() === '' ||
        !Number.isSafeInteger(period) ||
        period < rule.min ||
        period > rule.max
      ) {
        setMessage(
          `${parameterLabels[name] ?? name}须为 ${rule.min} 到 ${rule.max} 的整数`,
        );
        return;
      }
      params[name] = period;
    }
    const fast = params.fast_period;
    const slow = params.slow_period;
    if (typeof fast === 'number' && typeof slow === 'number' && fast >= slow) {
      setMessage('快线周期须小于慢线周期');
      return;
    }

    const request = chartStudySelection(presets, selected);
    const key = chartStudyKey(definition.id, params);
    const shown = request === true ? chartPresets : request || [];
    if (
      shown.some(({ use, params }) => chartStudyKey(use, params) === key) ||
      selected.some(({ id }) => id === key)
    ) {
      setMessage('该指标和参数已在图表中');
      return;
    }
    const next = [
      ...selected,
      customChartStudy(definition, params, selected.length),
    ];
    if (
      countChartStudies(chartStudySelection(presets, next)) > maxChartStudies
    ) {
      setMessage(`图表最多同时读取 ${maxChartStudies} 个指标`);
      return;
    }
    onChange(next);
    setMessage('');
  }

  return (
    <div className="market-study-tools">
      <button
        type="button"
        className="market-study-action"
        aria-expanded={open}
        aria-controls={toolsId}
        onClick={() => setOpen((value) => !value)}
      >
        指标工具箱
      </button>
      <div id={toolsId} hidden={!open}>
        {open && !current && <p role="status">正在读取指标目录…</p>}
        {open && current && !definitions && (
          <p role="status">
            无法读取指标目录{' '}
            <button
              type="button"
              onClick={() => setRetry((value) => value + 1)}
            >
              重试
            </button>
          </p>
        )}
        {definitions && definitions.length === 0 && (
          <p role="status">暂无可用技术指标</p>
        )}
        {!!definitions?.length && (
          <label className="market-field-label">
            技术指标
            <select
              value={definition?.id ?? ''}
              onChange={(event) => {
                setDefinitionId(event.target.value);
                setMessage('');
              }}
            >
              <option value="">选择指标</option>
              {Object.entries(paneLabels).map(([pane, paneLabel]) => {
                const options = definitions.filter(
                  (item) => item.pane === pane,
                );
                return (
                  options.length > 0 && (
                    <optgroup key={pane} label={paneLabel}>
                      {options.map(({ id, label }) => (
                        <option key={id} value={id}>
                          {label}
                        </option>
                      ))}
                    </optgroup>
                  )
                );
              })}
            </select>
          </label>
        )}
        {definition && (
          <>
            <p className="market-study-description">{definition.description}</p>
            <form
              key={definition.id}
              className="market-study-form"
              onSubmit={addStudy}
            >
              {definition.parameters.map(({ name, rule }) =>
                rule.type === 'period' ? (
                  <label key={name} className="market-field-label">
                    {parameterLabels[name] ?? name}
                    <input
                      type="number"
                      name={name}
                      defaultValue={definition.defaults[name]}
                      min={rule.min}
                      max={rule.max}
                      step={1}
                      required
                    />
                  </label>
                ) : null,
              )}
              <button type="submit" className="market-study-action">
                添加指标
              </button>
            </form>
          </>
        )}
        {message && <p role="status">{message}</p>}
      </div>
      {selected.length > 0 && (
        <ul className="market-study-list" aria-label="自定义指标">
          {selected.map(({ id, label }) => (
            <li key={id}>
              <span>{label}</span>
              <button
                type="button"
                className="market-study-action"
                aria-label={`移除 ${label}`}
                onClick={() => {
                  onChange(selected.filter((study) => study.id !== id));
                  setMessage('');
                }}
              >
                移除
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
