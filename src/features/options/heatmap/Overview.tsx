import { priceCoverage } from '../../../domain/market/amounts';
import { useState } from 'react';
import type { OptionSession } from '../../../api/generated/types.gen';
import {
  clock,
  full,
  ratio,
  risk,
  peak,
  proportion,
  delta,
  stamp,
} from './model';

const names: Record<string, string> = {
  oi: '持仓量',
  minute: '分钟 Greeks',
  eod: '日终 Greeks',
  ordered: '当日顺序',
  strict: '历史严格',
  inclusive: '历史含同毫秒',
};
function Curve({ s }: { s: OptionSession }) {
  const [mark, setMark] = useState<number>();
  const points = s.curve;
  if (!points.length)
    return (
      <p className="hm-note">
        未生成曲线。需要同一估值时刻的现价、已公布 OI、Gamma、IV
        和适用的到期时钟。AM 结算系列不套用股票收盘模型。
      </p>
    );
  const limit = peak(points.map((v) => v.net));
  const a = points[0].spot,
    b = points[points.length - 1].spot;
  const x = (v: string) => 16 + proportion(delta(v, a), delta(b, a)) * 668;
  const y = (v: string) => 80 - proportion(v, limit) * 65;
  const selected = points[mark ?? -1] ?? points[Math.floor(points.length / 2)];
  return (
    <div className="hm-curve">
      <div className="hm-between">
        <b>冻结 IV · 假设现价变化</b>
        <span>
          标的 {selected.spot} 情景 GEX{' '}
          <strong>{full(selected.net, true)} 美元</strong>
        </span>
      </div>
      <svg
        role="img"
        aria-label="不同标的价下的 OI 情景 Gamma 敞口"
        viewBox="0 0 700 160"
        preserveAspectRatio="none"
      >
        {[15, 47.5, 80, 112.5, 145].map((t) => (
          <path
            key={t}
            d={'M 16 ' + t + ' H 684'}
            stroke={t === 80 ? 'var(--muted)' : 'var(--market-panel-border)'}
            strokeDasharray={t === 80 ? '' : '3 4'}
          />
        ))}
        {s.crossings.map((c) => (
          <rect
            key={c.lower_spot}
            x={x(c.lower_spot) - 1}
            y="5"
            width={Math.max(2, x(c.upper_spot) - x(c.lower_spot) + 2)}
            height="150"
            fill="var(--market-warning-ink)"
            opacity=".34"
          />
        ))}
        <polyline
          fill="none"
          stroke="var(--chart-line-primary)"
          strokeWidth="2"
          vectorEffect="non-scaling-stroke"
          points={points.map((p) => x(p.spot) + ',' + y(p.net)).join(' ')}
        />
        <path
          stroke="var(--muted)"
          strokeDasharray="3 3"
          d={'M' + x(selected.spot) + ' 5 V155'}
        />
        {points.map((p, i) => (
          <circle
            key={p.spot}
            onMouseEnter={() => setMark(i)}
            cx={x(p.spot)}
            cy={y(p.net)}
            r={selected === p ? 5 : 2.4}
            fill={
              p.net.startsWith('-') ? 'var(--color-down)' : 'var(--color-up)'
            }
          />
        ))}
      </svg>
      <input
        aria-label="检查情景节点"
        type="range"
        min={0}
        max={points.length - 1}
        value={points.indexOf(selected)}
        onChange={(e) => setMark(Number(e.target.value))}
      />
      <div className="hm-between">
        <small>{a}</small>
        <small>价格由低到高 · {points.length} 个节点</small>
        <small>{b}</small>
      </div>
      <p>
        翻转区间 <strong>{risk(s)}</strong>。Call 正、Put 负，固定各合约
        IV，利率与股息设为零。使用 {full(s.modelled)} / {full(s.positive_oi)}{' '}
        个正 OI 合约，网格可能遗漏更窄的穿越。
      </p>
    </div>
  );
}
export function Overview({
  s,
  root,
  zero,
  blocks,
}: {
  s: OptionSession;
  root: string;
  zero: boolean;
  blocks: () => void;
}) {
  return (
    <div className="hm-box hm-over">
      <div className="hm-between hm-source">
        <div className="hm-flex">
          <b>{root}</b>
          <span>{s.session_date}</span>
          <span className="hm-tag">
            {zero ? '仅矩阵筛选 0DTE' : '全部到期日'}
          </span>
          <small>下列汇总覆盖整条链</small>
        </div>
        <small>
          汇总于 {stamp(s.generated_ns)} ET{' '}
          {s.pending && (
            <strong className="hm-caution"> · 有新数据待汇总</strong>
          )}
        </small>
      </div>
      <div
        className="hm-coverage-strip"
        data-coverage={s.unpriced_contracts ? 'partial' : 'full'}
      >
        <span className="hm-coverage-dot" aria-hidden="true" />
        {(s.priced_contracts ?? 0) + (s.unpriced_contracts ?? 0) > 0 && (
          <span className="hm-coverage-meter" aria-hidden="true">
            <i
              style={{
                width: `${
                  Number(
                    (BigInt(s.priced_contracts ?? 0) * 10_000n) /
                      BigInt(
                        (s.priced_contracts ?? 0) + (s.unpriced_contracts ?? 0),
                      ),
                  ) / 100
                }%`,
              }}
            />
          </span>
        )}
        <small className={s.unpriced_contracts ? 'hm-caution' : 'hm-muted'}>
          {priceCoverage(
            s.priced_contracts?.toString(),
            s.unpriced_contracts?.toString(),
            null,
            'unknown_multiplier',
          )}{' '}
          · Greeks 估值不代表底层实时报价
        </small>
      </div>
      <div className="hm-stats">
        <div>
          <small>Greeks 估值参考价</small>
          <strong>{full(s.spot)}</strong>
          <small>
            {s.valuation_ms != null
              ? clock(s.valuation_ms) + ' ET'
              : '缺少同刻估值'}
          </small>
        </div>
        <div>
          <small>合约数</small>
          <strong>{full(s.contracts)}</strong>
          <small>可算 OI 敞口 {full(s.eligible)}</small>
        </div>
        <div>
          <small>可用成交</small>
          <strong>{full(s.trades)}</strong>
          <small>
            实收 {full(s.live)} · 补录 {full(s.recovered)}
          </small>
        </div>
        <div>
          <small>可判向占比</small>
          <strong className="hm-up">{ratio(s.signed, s.trades)}</strong>
          <small>盘口缺失或无效 {full(s.missing)}</small>
        </div>
        <button type="button" onClick={blocks}>
          <small>异常大单 ↗</small>
          <strong className="hm-gold">{full(s.unusual)}</strong>
          <small>去重后触发笔数</small>
        </button>
      </div>
      <details>
        <summary>
          Gamma Flip{' '}
          <b title={risk(s)}>
            {s.crossings.length > 2 ? s.crossings.length + ' 个区间' : risk(s)}
          </b>
          <small>查看曲线与采集覆盖</small>
        </summary>
        <div className="hm-split">
          <Curve s={s} />
          <div className="hm-detail">
            <b>计算与证据</b>
            <p>
              OI 对应 {s.business_date} 清算。乘数取每笔成交当时的合约规格
              。补录保留首次可用时间，不代表盘中已经知道。
            </p>
            <p>
              同毫秒 {full(s.same_ms)} · 不稳定 {full(s.unstable)} · 成交冲突{' '}
              {full(s.conflicts)} · 源冲突 {full(s.source_conflicts)} · 更正{' '}
              {full(s.corrections)} · 拒绝 {full(s.rejected)} · 中断{' '}
              {full(s.interruptions)}
            </p>
            <p>
              全市场无效消息 {full(s.stream_invalid)} · 连接
              {s.stream_open == null
                ? '未知'
                : s.stream_open
                  ? '尚未闭合'
                  : '已闭合'}
            </p>
            {s.sources.map((r) => (
              <div className="hm-between" key={r.kind}>
                <span>{names[r.kind]}</span>
                <small>
                  {r.ready}/{r.total} 完成 · {r.empty} 空 · {r.failed} 异常 ·{' '}
                  {r.paused} 暂停
                </small>
              </div>
            ))}
            {!s.sources.length && <small>尚无补录任务记录</small>}
            {s.released && (
              <p>原始记录已归档释放，汇总仅覆盖已投影或恢复的部分。</p>
            )}
          </div>
        </div>
      </details>
      {s.pending ||
      s.conflicts ||
      s.source_conflicts ||
      s.stream_invalid ||
      (s.live > 0 && s.interruptions == null) ||
      s.rejected ||
      s.interruptions ||
      s.sources.some((x) => x.failed || x.paused) ||
      !s.sources.length ? (
        <p className="hm-note hm-caution">
          存在待汇总、连接异常或数据缺口。请展开查看采集覆盖。
        </p>
      ) : null}
    </div>
  );
}
