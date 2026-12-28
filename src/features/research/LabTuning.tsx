import { useState } from 'react';
import {
  decimalInput,
  labModes,
  labSizes,
  metricText,
  type LabConfig,
} from '../../domain/research/strategyLab';

type EditorProps = {
  config: LabConfig;
  factors: string[];
  gateIndices: number[];
  edit: (config: LabConfig) => void;
};
function Field({
  label,
  value,
  change,
  ratio = false,
  locked = false,
}: {
  label: string;
  value: string;
  change: (value: string) => void;
  ratio?: boolean;
  locked?: boolean;
}) {
  return (
    <label>
      {label}
      <span className="lab-value">
        <input
          aria-label={label}
          type="text"
          inputMode="decimal"
          autoComplete="off"
          spellCheck={false}
          value={value}
          readOnly={locked}
          maxLength={36}
          aria-invalid={!decimalInput(value)}
          onChange={(e) => change(e.currentTarget.value)}
        />
        {ratio && decimalInput(value) && <small>{metricText(value)}</small>}
      </span>
    </label>
  );
}
function replace<T>(rows: T[], index: number, value: T) {
  return rows.map((item, i) => (i === index ? value : item));
}
function Network({ config, factors, edit }: EditorProps) {
  const net = config.neural;
  const [selected, select] = useState(0);
  const n = net.weights.length;
  const index = Math.min(selected, n - 1);
  const patch = (change: Partial<LabConfig['neural']>) =>
    edit({ ...config, neural: { ...net, ...change } });
  function add() {
    patch({
      weights: [...net.weights, factors.map(() => '0')],
      bias: [...net.bias, '0'],
      output: [...net.output, '0'],
    });
    select(n);
  }
  function remove() {
    const keep = (_: unknown, i: number) => i !== index;
    patch({
      weights: net.weights.filter(keep),
      bias: net.bias.filter(keep),
      output: net.output.filter(keep),
    });
    select(Math.max(0, index - 1));
  }
  return (
    <>
      <div className="lab-fields">
        <label>
          激活函数
          <select
            value={net.activation}
            onChange={(e) =>
              patch({ activation: e.target.value as typeof net.activation })
            }
          >
            <option value="tanh">tanh</option>
            <option value="relu">ReLU</option>
          </select>
        </label>
        <Field
          label="输出偏置"
          value={net.output_bias}
          change={(output_bias) => patch({ output_bias })}
        />
      </div>
      <div className="lab-node">
        <select
          aria-label="隐藏层节点"
          value={index}
          onChange={(e) => select(e.target.selectedIndex)}
        >
          {net.weights.map((_, i) => (
            <option key={i} value={i}>
              节点 {i + 1} / {n}
            </option>
          ))}
        </select>
        <button type="button" disabled={n >= 64} onClick={add}>
          新增
        </button>
        <button type="button" disabled={n <= 1} onClick={remove}>
          移除
        </button>
      </div>
      <div className="lab-fields">
        {factors.map((name, i) => (
          <Field
            key={i}
            label={name + ' 输入权重'}
            value={net.weights[index][i]}
            change={(v) =>
              patch({
                weights: replace(
                  net.weights,
                  index,
                  replace(net.weights[index], i, v),
                ),
              })
            }
          />
        ))}
        <Field
          label="节点偏置"
          value={net.bias[index]}
          change={(v) => patch({ bias: replace(net.bias, index, v) })}
        />
        <Field
          label="输出权重"
          value={net.output[index]}
          change={(v) => patch({ output: replace(net.output, index, v) })}
        />
      </div>
    </>
  );
}
export function LabTuning(props: EditorProps) {
  const { config: c, factors, edit, gateIndices } = props;
  const set = (key: keyof LabConfig) => (value: string) =>
    edit({ ...c, [key]: value });
  return (
    <>
      <h3>信号组合</h3>
      <div className="lab-switch" role="group" aria-label="组合方式">
        {Object.entries(labModes).map(([mode, label]) => (
          <button
            key={mode}
            type="button"
            disabled={gateIndices.length > 0 && mode !== 'sequential'}
            aria-pressed={c.mode === mode}
            onClick={() => set('mode')(mode)}
          >
            {label}
          </button>
        ))}
      </div>
      <p className="lab-muted">
        {c.mode === 'sequential'
          ? '按顺序核对每个因子的门槛，全部通过后计算加权和。'
          : c.mode === 'linear'
            ? '将各因子值乘以对应权重后求和。'
            : '编辑单隐藏层的输入权重、偏置和线性输出。'}
      </p>
      {gateIndices.length > 0 && (
        <p className="lab-muted">
          {gateIndices.map((i) => factors[i]).join('、')}{' '}
          仅作前提条件，使用顺序筛选，计分权重锁定为 0。
        </p>
      )}
      {c.mode === 'neural' ? (
        <Network {...props} />
      ) : (
        <div
          className={
            'lab-fields' + (c.mode === 'sequential' ? ' lab-pairs' : '')
          }
        >
          {factors.map((name, i) => (
            <div className="lab-coefficients" key={i}>
              <Field
                label={name + ' 权重'}
                locked={gateIndices.includes(i)}
                value={c.weights[i]}
                change={(v) =>
                  edit({ ...c, weights: replace(c.weights, i, v) })
                }
              />
              {c.mode === 'sequential' && (
                <Field
                  label={name + ' 门槛 ≥'}
                  value={c.gates[i]}
                  change={(v) => edit({ ...c, gates: replace(c.gates, i, v) })}
                />
              )}
            </div>
          ))}
        </div>
      )}
      <Field label="入场阈值" value={c.threshold} change={set('threshold')} />
      <p className="lab-muted">收盘得分高于阈值，下一期开盘模拟入场。</p>
      <h3>资金与风控</h3>
      <div className="lab-fields">
        <label>
          仓位方式
          <select
            value={c.sizing}
            onChange={(e) => set('sizing')(e.target.value)}
          >
            {Object.entries(labSizes).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        {c.sizing === 'fixed_amount' && (
          <Field label="单次金额" value={c.amount} change={set('amount')} />
        )}
        {c.sizing === 'fixed_percent' && (
          <Field
            label="仓位比例"
            value={c.percent}
            change={set('percent')}
            ratio
          />
        )}
        <Field
          label="初始资金"
          value={c.initial_cash}
          change={set('initial_cash')}
        />
        <Field
          label="止损比例"
          value={c.stop_loss}
          change={set('stop_loss')}
          ratio
        />
        <Field
          label="单边成本（bp）"
          value={c.cost_bps}
          change={set('cost_bps')}
        />
      </div>
      {c.sizing.endsWith('kelly') && (
        <p className="lab-muted">
          凯利仓位需至少 5 笔有盈有亏的观察样本，验证段沿用冻结比例。
        </p>
      )}
      <p className="lab-muted">
        比例用小数填写，0.05 表示 5%。止损填 0 关闭，买卖分别计费。
      </p>
    </>
  );
}
