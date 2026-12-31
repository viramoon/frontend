import { useState } from 'react';
import type {
  PaperAsset,
  PaperAssignment,
  PaperBacktest,
  PaperResearch,
  PaperRevision,
} from '../../domain/research/paper';
import { validAssignment } from '../../domain/research/paperBinding';

const assets: Record<PaperAsset, string> = {
  stock: '股票',
  etf: 'ETF',
  index: '指数',
};
const partitions = {
  train: '训练',
  validation: '验证',
  out_of_sample: '样本外',
  stress: '压力测试',
};

function caption(r: PaperBacktest) {
  return (
    (r.kind === 'historical' ? '历史' : '合成') +
    ' · ' +
    partitions[r.partition] +
    ' · ' +
    r.id
  );
}

function roles(research: PaperResearch) {
  return [
    'target',
    ...Object.keys(research.inputs).filter((r) => r !== 'target'),
  ];
}

function roleTitle(role: string, asset: PaperAsset) {
  return (
    (role === 'target' ? '交易目标' : '只读参考') +
    ' · ' +
    role +
    ' · ' +
    assets[asset]
  );
}

function Backtest({
  run,
  research,
}: {
  run: PaperBacktest;
  research: PaperResearch;
}) {
  const m = run.metrics;
  const results = [
    ['分钟柱', String(m.bars)],
    ['成交笔数', String(m.fills)],
    ['初始资金', m.initialCashUsd + ' USD'],
    ['成交金额', m.turnoverUsd + ' USD'],
    ['费用', m.feesUsd + ' USD'],
    ['净收益', m.netReturnBps + ' bp'],
    ['最大回撤', m.maxDrawdownBps + ' bp'],
    ['夏普比率', m.sharpe ?? '未提供'],
    ['滑点', m.slippageBps === undefined ? '未提供' : m.slippageBps + ' bp'],
  ];
  return (
    <details className="paper-run">
      <summary>
        {caption(run)}
        <span>
          {run.start} 至 {run.end} · {run.instruments.target}
        </span>
      </summary>
      <dl className="paper-facts">
        {roles(research).map((role) => (
          <div key={role}>
            <dt>{roleTitle(role, research.inputs[role])}</dt>
            <dd>{run.instruments[role]}</dd>
          </div>
        ))}
      </dl>
      <dl className="paper-facts">
        {results.map(([key, value]) => (
          <div key={key}>
            <dt>{key}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      <div className="paper-digest">
        <span>数据 SHA-256</span>
        <code>{run.dataSha256}</code>
      </div>
    </details>
  );
}

export function ResearchEvidence({
  research,
  revision,
}: {
  research: PaperResearch;
  revision: PaperRevision;
}) {
  return (
    <section className="paper-evidence" aria-label="研究记录">
      <h4>模板角色</h4>
      <ul className="paper-roles">
        {roles(research).map((role) => (
          <li key={role}>{roleTitle(role, research.inputs[role])}</li>
        ))}
      </ul>
      <p className="job-note">开发标的</p>
      <p>{research.development.join(' · ') || '未提供'}</p>
      <div className="paper-digest">
        <span>规则 SHA-256</span>
        <code>{revision.template?.specSha256}</code>
      </div>
      <h4>回测记录 · {research.backtests.length}</h4>
      {research.backtests.length ? (
        <>
          <p className="job-note">
            每条记录含全部输入。数据类型和结果由发布者声明，合成测试仅用于验证流程。
          </p>
          {research.backtests.map((run) => (
            <Backtest key={run.id} run={run} research={research} />
          ))}
        </>
      ) : (
        <p className="job-note">未提供回测记录。任何组合均按未验证处理。</p>
      )}
    </section>
  );
}

type DraftProps = {
  research: PaperResearch;
  busy: boolean;
  onDownload: (values: PaperAssignment, backtestId: string | null) => void;
};

export function PaperBindingDraft({ research, busy, onDownload }: DraftProps) {
  const order = roles(research);
  const empty = () => Object.fromEntries(order.map((role) => [role, '']));
  const [values, setValues] = useState<PaperAssignment>(empty);
  const [selected, setSelected] = useState('');
  const [acknowledge, setAcknowledge] = useState(false);
  const run = research.backtests.find((item) => item.id === selected);
  const valid =
    !!research.indexRoots &&
    validAssignment(research.inputs, values, research.indexRoots);
  const exact =
    run && order.every((role) => values[role] === run.instruments[role]);
  const matched = exact && run.kind === 'historical';
  const ready = valid && (matched || acknowledge);
  return (
    <section aria-label="准备运行绑定" className="paper-binding">
      <h4>准备运行绑定</h4>
      <p className="job-note">
        建议复用已回测的完整组合。指数和比较证券只作参考，只有交易目标可以下单。
      </p>
      {Object.values(research.inputs).includes('index') && (
        <p className="job-note">
          支持的指数根为 {research.indexRoots?.join('、')}
          。含指数的请求仅供历史回放，不能用于账户审批。
        </p>
      )}
      <fieldset disabled={busy}>
        <label>
          复用回测组合
          <select
            autoComplete="off"
            value={selected}
            onChange={(event) => {
              const id = event.currentTarget.value;
              setSelected(id);
              setValues(
                research.backtests.find((r) => r.id === id)?.instruments ??
                  empty(),
              );
              setAcknowledge(false);
            }}
          >
            <option value="">自定义组合</option>
            {research.backtests.map((r) => (
              <option value={r.id} key={r.id}>
                {caption(r)} · {r.instruments.target}
              </option>
            ))}
          </select>
        </label>
        {order.map((role) => (
          <label key={role}>
            {roleTitle(role, research.inputs[role])}
            <input
              value={values[role]}
              spellCheck={false}
              autoComplete="off"
              autoCorrect="off"
              maxLength={24}
              placeholder={
                research.inputs[role] === 'index'
                  ? '指数代码.INDEX'
                  : '证券代码.主市场'
              }
              onChange={(event) => {
                setSelected('');
                setAcknowledge(false);
                setValues({
                  ...values,
                  [role]: event.currentTarget.value.toUpperCase().trim(),
                });
              }}
            />
          </label>
        ))}
        <p className="job-note" aria-live="polite">
          {!valid
            ? '填写全部角色，代码不可重复。股票和 ETF 须带主市场后缀，指数根仅可用于 .INDEX 参考。'
            : matched
              ? '已匹配历史回测的全部角色。'
              : exact
                ? '仅匹配合成测试。'
                : '自定义组合未关联历史回测。'}
        </p>
        {!matched && (
          <label className="paper-ack">
            <input
              type="checkbox"
              checked={acknowledge}
              disabled={!valid}
              onChange={(event) => setAcknowledge(event.currentTarget.checked)}
            />
            <span>我确认这组输入仅用于未验证的 Paper 试验</span>
          </label>
        )}
        <div className="backtest-actions">
          <button
            type="button"
            disabled={!ready || busy}
            onClick={() => {
              if (ready && !busy) onDownload(values, exact ? run.id : null);
            }}
          >
            下载绑定请求
          </button>
        </div>
      </fieldset>
      <p className="job-note">
        请求含私有配置。请在部署端核对合约、权限和计划摘要，另行审批。下载不会启动交易。
      </p>
    </section>
  );
}
