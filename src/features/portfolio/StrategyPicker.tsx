import {
  selectedStrategy,
  strategyIdentity,
  strategyKey,
  versionRef,
  type AccountStrategies,
  type AccountStrategy,
  type StrategyIdentity,
} from '../../domain/accountStrategies';
import { Indicator } from './AccountUI';
import './account-strategies.css';

const kinds = {
  lab: '实验室回测',
  declaration: '审核声明',
  minute: '分钟计划',
};

function StrategyDetails({ strategy }: { strategy: AccountStrategy }) {
  const { frequency, holding_bars, instrument } = strategy;
  const references = strategy.inputs.filter((s) => s !== instrument);
  return (
    <>
      <dl className="ac-detail-grid">
        <Indicator name={kinds[strategy.kind]} caption={versionRef(strategy)}>
          {strategy.title}
        </Indicator>
        <Indicator name="交易标的">{instrument}</Indicator>
        <Indicator name="参考输入">{references.join('、') || '无'}</Indicator>
        <Indicator name="决策频率">
          {frequency === '1m' ? '分钟' : '日线'}
        </Indicator>
        <Indicator name="持有期">
          {holding_bars === null
            ? '按策略动态决定'
            : holding_bars + (frequency === '1m' ? ' 根分钟线' : ' 根日线')}
        </Indicator>
      </dl>
      <p className="ac-muted">
        {strategy.kind === 'lab' ? '回测编号' : '策略摘要'}{' '}
        <code>{strategy.strategy_digest}</code>
      </p>
    </>
  );
}

export function StrategyPicker({
  catalog,
  value,
  onSelect,
  switching = false,
  paperVersion = false,
  disabled = false,
}: {
  catalog?: AccountStrategies;
  value?: StrategyIdentity;
  onSelect: (value?: StrategyIdentity) => void;
  switching?: boolean;
  paperVersion?: boolean;
  disabled?: boolean;
}) {
  const options = catalog?.strategies ?? [];
  const choice = selectedStrategy(catalog, value);
  // A legacy deep link may name a strategy but carries no approval. Display
  // its two labels for orientation only. Selection always requires the digest.
  const display = choice ?? (value?.strategy_digest === '' ? value : undefined);
  const label = switching ? '选择换绑策略' : '从已登记策略选择';
  return (
    <div className="ac-strategy">
      {catalog ? (
        <label className="ac-select">
          {label}
          <select
            aria-label={label}
            value={choice ? strategyKey(choice) : ''}
            disabled={disabled || options.length === 0}
            onChange={(event) => {
              if (disabled) return;
              const selected = options.find(
                (s) => strategyKey(s) === event.currentTarget.value,
              );
              onSelect(selected && strategyIdentity(selected));
            }}
          >
            <option value="">
              {options.length ? '请选择已审核的参数版本' : '暂无已审核候选'}
            </option>
            {options.map((s, i) => (
              <option value={strategyKey(s)} key={strategyKey(s)}>
                {i + 1}. {s.title} · {s.frequency} · {s.instrument} · 依赖{' '}
                {s.inputs.join('、')} · {versionRef(s)} ·{' '}
                {s.strategy_digest.slice(0, 12)}…{s.strategy_digest.slice(-8)}
              </option>
            ))}
          </select>
        </label>
      ) : (
        <p className="ac-muted">尚未核验账户策略，不能新增绑定或换绑。</p>
      )}
      {!switching && (
        <div className="ac-filters">
          <label>
            策略标识
            <input
              readOnly
              aria-label="策略标识"
              value={display?.strategy_id ?? ''}
            />
          </label>
          <label>
            策略版本
            <input
              readOnly
              aria-label="策略版本"
              value={display?.strategy_version ?? ''}
            />
          </label>
          <label>
            策略内容摘要
            <input
              readOnly
              aria-label="策略内容摘要"
              value={choice?.strategy_digest ?? ''}
            />
          </label>
        </div>
      )}
      {choice ? (
        <StrategyDetails strategy={choice} />
      ) : value && catalog && (!paperVersion || value.strategy_digest) ? (
        <p className="ac-alert" role="alert">
          指定版本或摘要未获核验，未选择其他版本。请重新核对审核记录。
        </p>
      ) : null}
    </div>
  );
}
