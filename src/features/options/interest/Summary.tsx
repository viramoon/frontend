import { refreshPolicy } from './refresh';
import { useQuery } from '@tanstack/react-query';
import { useContext } from 'react';
import { Link } from 'react-router-dom';
import {
  marketReadSignal,
  privateOptions,
  requestStatus,
} from '../../../api/adminWeb';
import { optionsExposure } from '../../../api/generated/sdk.gen';
import type {
  InterestDay,
  InterestWindow,
  OptionExposureResponse,
} from '../../../api/generated/types.gen';
import { SymbolActionsContext } from '../../../components/symbolActions';
import { fixedDecimal, formatCurrency } from '../../../domain/decimal';
import {
  complete,
  direction,
  eastern,
  formatCount,
  matchedRate,
  ratio,
  total,
  type GammaReading,
} from './model';
import type { StrikeAnalysis } from './strikes';

export function Coverage({ day, title }: { day: InterestDay; title: string }) {
  const last = day.points.at(-1);
  return (
    <div className="oi-coverage">
      <strong>
        {title} {day.session_date}
      </strong>
      <span>{last ? eastern(last.observed_at) + ' ET' : '无读数'}</span>
      <span className={complete(day) ? '' : 'oi-warning'}>
        {last?.observed_contracts ?? 0}/{day.candidate_contracts} 份合约
        {day.truncated
          ? ' · 已截断'
          : !day.discovery_complete
            ? ' · 发现未完成'
            : !complete(day)
              ? ' · 局部覆盖'
              : ' · 覆盖完整'}
      </span>
      <span>OI 业务日 {day.business_date ?? '未确认'}</span>
    </div>
  );
}

export function Summary({ window }: { window: InterestWindow }) {
  const { current, previous, latest_change: delta } = window;
  const last = current.points.at(-1);
  const old = previous?.points.at(-1);
  const change = total(delta);
  const rate = matchedRate(window);
  const pc = ratio(current);
  const callsBig =
    last?.calls && /^\d+$/.test(last.calls) ? BigInt(last.calls) : 0n;
  const putsBig =
    last?.puts && /^\d+$/.test(last.puts) ? BigInt(last.puts) : 0n;
  const totalBig = callsBig + putsBig;
  const hasSplit = totalBig > 0n;
  const callsGrow = hasSplit
    ? Math.max(callsBig > 0n ? 1 : 0, Number((callsBig * 1000n) / totalBig))
    : 0;
  const putsGrow = hasSplit
    ? Math.max(putsBig > 0n ? 1 : 0, Number((putsBig * 1000n) / totalBig))
    : 0;
  return (
    <section className="oi-summary" aria-label="持仓量概览">
      <div>
        <span>已观测 OI · 张</span>
        <strong>{formatCount(total(last))}</strong>
        <small>对比日 {formatCount(total(old))}</small>
      </div>
      <div>
        <span>Call 持仓</span>
        <strong>{formatCount(last?.calls)}</strong>
        <small>
          同合约{' '}
          <b className={direction(delta?.calls)}>
            {formatCount(delta?.calls, true)}
          </b>
        </small>
      </div>
      <div>
        <span>Put 持仓</span>
        <strong>{formatCount(last?.puts)}</strong>
        <small>
          同合约{' '}
          <b className={direction(delta?.puts)}>
            {formatCount(delta?.puts, true)}
          </b>
        </small>
      </div>
      <div>
        <span>最新同合约变化</span>
        <strong className={direction(change)}>
          {formatCount(change, true)}
          {rate && <span className="oi-change-rate"> {rate}</span>}
        </strong>
        <small>
          {delta
            ? '两日末次读数 · ' + delta.matched_contracts + ' 份可比'
            : '没有可比合约'}
        </small>
      </div>
      <div>
        <span className="oi-pc-head">
          Put / Call
          {hasSplit && (
            <span className="oi-split-bar" aria-hidden="true">
              {callsGrow > 0 && (
                <i data-leg="call" style={{ flexGrow: callsGrow }} />
              )}
              {putsGrow > 0 && (
                <i data-leg="put" style={{ flexGrow: putsGrow }} />
              )}
            </span>
          )}
        </span>
        <strong>{pc ?? '—'}</strong>
        <small>
          {pc
            ? '按观察日持仓量'
            : !complete(current)
              ? '等待完整覆盖'
              : '两侧须有读数且 Call 非零'}
        </small>
      </div>
    </section>
  );
}

export function gammaKey(instrument: string, date: string) {
  return ['options-web', 'interest-gamma', instrument, date] as const;
}

function LiveGamma({
  instrument,
  day,
  auto,
}: {
  instrument: string;
  day: string;
  auto: boolean;
}) {
  const read = useQuery<OptionExposureResponse>({
    queryKey: gammaKey(instrument, day),
    ...refreshPolicy(auto),
    queryFn: async ({ signal }) =>
      (
        await optionsExposure({
          ...privateOptions,
          signal: marketReadSignal(signal),
          query: { underlying_id: instrument, scenario: 'absolute' },
        })
      ).data,
  });
  const report = read.isError || read.isPaused ? undefined : read.data?.report;
  if (read.isPending) return <p className="oi-hint">读取今日 Gamma 敞口…</p>;
  if (
    !report ||
    report.session_date !== day ||
    report.underlying_id !== instrument ||
    report.scenario !== 'absolute'
  ) {
    const status = requestStatus(read.error);
    const denied = status === 401 || status === 403;
    return (
      <p className="oi-hint">
        {denied
          ? '无权查看 Gamma 敞口。'
          : status === 429
            ? 'Gamma 读取已限流。'
            : '没有同标的、同观察日的 Gamma 估值。'}
        {!denied && (
          <button
            type="button"
            className="oi-link"
            onClick={() => void read.refetch()}
          >
            重试估值
          </button>
        )}
      </p>
    );
  }
  const view = report.zero_dte;
  const lost = view.coverage.exclusions;
  const age = Date.parse(report.as_of) - Date.parse(report.spot.observed_at);
  const stale =
    lost.stale_spot > 0 ||
    !Number.isFinite(age) ||
    age < 0 ||
    age > report.timing.max_spot_age_seconds * 1000;
  const reasons = [
    lost.missing_gamma && '缺 Gamma ' + lost.missing_gamma,
    lost.missing_open_interest && '缺 OI ' + lost.missing_open_interest,
    lost.stale_gamma && 'Gamma 超龄 ' + lost.stale_gamma,
    lost.spot_gamma_skew && '采样时间差过大 ' + lost.spot_gamma_skew,
  ]
    .filter(Boolean)
    .join(' · ');
  return (
    <Gamma
      data={{
        spot: stale ? null : report.spot.value,
        spotAt: report.spot.observed_at,
        exclusions: reasons,
        absolute: stale ? null : view.totals.absolute,
        wall: stale ? null : view.walls.largest_absolute?.strike,
        valid: view.coverage.valid_contracts,
        candidates: view.coverage.candidate_contracts,
        partial: view.coverage.partial,
        asOf: report.as_of,
        model: report.model_version,
      }}
    />
  );
}

function Gamma({ data }: { data: GammaReading }) {
  const validAbsolute =
    data.absolute != null &&
    fixedDecimal(data.absolute.trim().replace(/^\+/, '')) !== null;
  return (
    <>
      <div className="oi-focus-numbers">
        <div>
          <span>现货 · 采样 {eastern(data.spotAt)} ET</span>
          {data.spot == null ? (
            <span className="oi-warning">现货超龄或时间无效，已隐藏估值。</span>
          ) : (
            <strong>{data.spot}</strong>
          )}
        </div>
        <div>
          <span>绝对 Gamma 敞口 (USD Δ / 1%)</span>
          <strong>{data.absolute ?? '—'}</strong>
          {validAbsolute && (
            <small className="oi-human-hint" aria-hidden="true">
              ≈ {formatCurrency(data.absolute, 'USD')}
            </small>
          )}
        </div>
        <div>
          <span>Gamma 最大行权价</span>
          <strong>{data.wall ?? '—'}</strong>
        </div>
      </div>
      <p className="oi-hint">
        估值快照 {eastern(data.asOf)} ET · {data.valid}/{data.candidates} 份
        {data.partial ? ' · 局部覆盖' : ''} · {data.model}
        {data.model === 'gex-v1-ibkr-model-gamma-10dp'
          ? '（模型 Gamma 取十位小数）'
          : ''}
      </p>
      {data.exclusions && <p className="oi-warning">{data.exclusions}</p>}
    </>
  );
}

function peak(values: string[]) {
  if (!values.length) return '—';
  return values.length === 1
    ? values[0]
    : values[0] + ' 等 ' + values.length + ' 档';
}

export function ZeroDte({
  analysis,
  instrument,
  day,
  replay,
  fixture,
  auto,
  online,
  today,
  frozen,
  expired,
}: {
  analysis: StrikeAnalysis;
  instrument?: string | null;
  day: string;
  replay: boolean;
  fixture?: GammaReading;
  auto: boolean;
  online: boolean;
  today: boolean;
  frozen: boolean;
  expired: boolean;
}) {
  const actions = useContext(SymbolActionsContext);
  return (
    <section
      id="oi-zero"
      className="option-panel oi-focus"
      aria-label="0DTE 专注面板"
    >
      <div className="oi-row">
        <h2>
          0DTE{' '}
          <small>
            {today ? (frozen ? '快照日到期' : '今日到期') : '到期日回看'}
          </small>
        </h2>
        {actions && instrument && today && !frozen && (
          <Link to={actions.href('exposure', instrument, { replay })}>
            完整敞口 ↗
          </Link>
        )}
      </div>
      <div className="oi-focus-numbers">
        <div>
          <span>Call 持仓峰值行权价</span>
          <strong className="oi-side call">{peak(analysis.call)}</strong>
        </div>
        <div>
          <span>Put 持仓峰值行权价</span>
          <strong className="oi-side put">{peak(analysis.put)}</strong>
        </div>
      </div>
      {!today ? (
        <p className="oi-hint">历史观察日仅显示当日持仓量，未套用今日估值。</p>
      ) : expired ? (
        <p className="oi-hint">请先刷新持仓量，再核对当日估值。</p>
      ) : !online ? (
        <p className="oi-hint">采集恢复后再更新今日估值。</p>
      ) : fixture ? (
        <Gamma data={fixture} />
      ) : !replay && instrument ? (
        <LiveGamma instrument={instrument} day={day} auto={auto} />
      ) : (
        <p className="oi-hint">暂无已确认的估值数据。</p>
      )}
    </section>
  );
}
