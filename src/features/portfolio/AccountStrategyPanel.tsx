import {
  boundStrategy,
  currentReceipt,
  executionReason,
  nanoTime,
  receiptStatuses,
  selectedStrategy,
  strategyIdentity,
  strategyKey,
  versionRef,
  type AccountStrategies,
  type AccountStrategy,
  type AccountStrategyReceipt,
  type StrategyIdentity,
} from '../../domain/accountStrategies';
import {
  ENVIRONMENT_LABELS,
  executionModeLabel,
  type DomainEntityAccount,
  type DomainVirtualSubAccount,
} from '../../domain/subaccountAttribution';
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
  disabled = false,
}: {
  catalog?: AccountStrategies;
  value?: StrategyIdentity;
  onSelect: (value?: StrategyIdentity) => void;
  switching?: boolean;
  disabled?: boolean;
}) {
  const options = catalog?.strategies ?? [];
  const choice = selectedStrategy(catalog, value);
  const label = switching ? '选择换绑策略' : '选择绑定策略';
  return (
    <div className="ac-strategy">
      <label className="ac-select">
        {label}
        <select
          aria-label={label}
          value={choice ? strategyKey(choice) : ''}
          disabled={disabled || options.length === 0}
          onChange={(event) => {
            const selected = options.find(
              (s) => strategyKey(s) === event.currentTarget.value,
            );
            onSelect(selected && strategyIdentity(selected));
          }}
        >
          <option value="">
            {!catalog
              ? '无法核验候选'
              : options.length
                ? '请选择已审核的参数版本'
                : '暂无已审核候选'}
          </option>
          {options.map((s, i) => (
            <option value={strategyKey(s)} key={strategyKey(s)}>
              {i + 1}. {s.title} · {s.instrument} · {versionRef(s)} ·{' '}
              {s.strategy_digest.slice(0, 12)}…{s.strategy_digest.slice(-8)}
            </option>
          ))}
        </select>
      </label>
      {choice ? (
        <StrategyDetails strategy={choice} />
      ) : value && catalog ? (
        <p className="ac-alert" role="alert">
          指定版本或摘要未获核验，未选择其他版本。请重新核对审核记录。
        </p>
      ) : null}
    </div>
  );
}

function Time({ ns }: { ns: string }) {
  const iso = nanoTime(ns);
  return (
    <time dateTime={iso} title={ns}>
      {iso.replace('T', ' ')}
    </time>
  );
}

function Receipt({
  receipt,
  now,
}: {
  receipt: AccountStrategyReceipt;
  now: number;
}) {
  const age = BigInt(now) * 1_000_000n - BigInt(receipt.at_ns);
  const attention =
    receipt.status === 'blocked' || receipt.status === 'reconcile_required';
  return (
    <div className="ac-strategy">
      <div className="ac-row">
        <h4>最近运行回执 · {receiptStatuses[receipt.status]}</h4>
        <span className="ac-muted">
          UTC <Time ns={receipt.at_ns} />
        </span>
      </div>
      {age < 0n ? (
        <p className="ac-alert">回执晚于本机时钟，请核对时间。</p>
      ) : age > 300_000_000_000n ? (
        <p className="ac-alert">回执已超过 5 分钟，仅供历史核对。</p>
      ) : null}
      {receipt.reason ? (
        <p className={attention ? 'ac-alert' : 'ac-muted'}>
          {executionReason(receipt.reason)} · <code>{receipt.reason}</code>
        </p>
      ) : attention ? (
        <p className="ac-alert">原因未知，请核对主机记录。</p>
      ) : null}
      <dl className="ac-detail-grid">
        <Indicator name="回执标的">{receipt.instrument ?? '未解析'}</Indicator>
        <Indicator name="实际输入">
          {receipt.inputs.join('、') || '未知'}
        </Indicator>
        <Indicator name="当时持仓 / 目标（股）">
          {receipt.held ?? '未知'} / {receipt.target ?? '未知'}
        </Indicator>
        <Indicator name="止损价">{receipt.stop_price ?? '未提供'}</Indicator>
        <Indicator name="信号时间 · UTC">
          {receipt.signal_ns ? <Time ns={receipt.signal_ns} /> : '未提供'}
        </Indicator>
      </dl>
      <p className="ac-muted">
        回执仅记录当时的运行结果。当前许可请查主机，实际持仓和成交请查账户账本。
      </p>
    </div>
  );
}

export function AccountStrategyPanel({
  catalog,
  error,
  refreshing,
  refresh,
  entity,
  sub,
  now = Date.now(),
}: {
  catalog?: AccountStrategies;
  error?: string;
  refreshing: boolean;
  refresh: () => void;
  entity: DomainEntityAccount;
  sub?: DomainVirtualSubAccount;
  now?: number;
}) {
  const current = error ? undefined : catalog;
  const strategy = sub && boundStrategy(current, sub);
  const receipt = sub && currentReceipt(current, entity, sub);
  return (
    <section
      className="ac-precheck-card ac-strategy"
      aria-label="账户绑定与运行回执"
    >
      <div className="ac-row">
        <h4>
          {ENVIRONMENT_LABELS[entity.environment]} · {entity.account_id}
          {sub && ' / ' + sub.sub_account_id}
        </h4>
        <button type="button" onClick={refresh} disabled={refreshing}>
          {refreshing ? '正在核验…' : '刷新策略与回执'}
        </button>
      </div>
      <p>
        实体开关 ·{' '}
        {executionModeLabel(entity.execution_mode, entity.execution_enabled)}
        {sub &&
          '　子账户开关 · ' +
            executionModeLabel(sub.execution_mode, sub.execution_enabled)}
      </p>
      {(!entity.execution_enabled || !sub?.execution_enabled) && sub && (
        <p className="ac-muted">实体或子账户委托开关未开，当前不发新单。</p>
      )}
      {sub?.strategy_version_ref && (
        <p>
          账本绑定 <code>{sub.strategy_version_ref}</code> · 修订{' '}
          {sub.binding_revision} · {sub.switch_state}
          {!strategy && sub.strategy_digest && (
            <>
              {' '}
              · <code>{sub.strategy_digest}</code>
            </>
          )}
        </p>
      )}
      {sub?.pending_strategy_ref && (
        <p>
          待交接版本 <code>{sub.pending_strategy_ref}</code> ·{' '}
          <code>{sub.pending_strategy_digest ?? '摘要待核实'}</code>
        </p>
      )}
      {error ? (
        <p className="ac-alert" role="alert">
          {error}
        </p>
      ) : !current ? (
        <p role="status">正在核对策略与运行回执…</p>
      ) : (
        <>
          {current.strategies.length === 0 && <p>暂无已审核的账户策略。</p>}
          {!sub ? (
            <p className="ac-muted">请选择虚拟子账户核对策略与运行回执。</p>
          ) : !sub.strategy_version_ref ? (
            <p>尚未绑定策略。</p>
          ) : strategy ? (
            <StrategyDetails strategy={strategy} />
          ) : (
            <p className="ac-alert">
              当前绑定不在已审核目录中，不能开启委托。请核对版本、参数和撤销记录。
            </p>
          )}
          {receipt ? (
            <Receipt receipt={receipt} now={now} />
          ) : sub?.strategy_version_ref ? (
            <p className="ac-muted">尚无匹配此账户和绑定修订的运行回执。</p>
          ) : null}
        </>
      )}
      <p className="ac-muted">
        绑定不改变采集范围。Paper 与 Live
        使用同一策略目录，主机分别核验账户、行情、合约、路由和风险许可。
      </p>
    </section>
  );
}
