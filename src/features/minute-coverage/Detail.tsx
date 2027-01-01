import type {
  CoverageDay,
  MinuteCoverage,
  PartitionReceiptDrilldown,
} from '../../api/generated/types.gen';
import {
  asOf,
  clock,
  minuteLabel,
  priorEvening,
  coverageMinute,
  shift,
  dayStateLabel,
  formatDueMs,
  gap,
  group,
  hint,
  isSettledSparse,
  labels,
  minuteStatus,
  reasons,
  segments,
} from './model';
import { Strip } from './Grid';

type Props = {
  data: MinuteCoverage;
  day: CoverageDay;
  minute: number;
  move: (minute: number) => void;
  loading: boolean;
  drilldown?: PartitionReceiptDrilldown | null;
  onInspectReceipt?: () => void;
  receiptPending?: boolean;
};

export function Detail({
  data,
  day,
  minute,
  move,
  loading,
  drilldown,
  onInspectReceipt,
  receiptPending,
}: Props) {
  const width = day.minutes.length;
  const option = data.asset === 'option';
  const mini = data.access.product === 'equs.mini';
  const start = day.start_minute;
  const end = start + width;
  const extended = data.asset === 'future' && start === 0;
  const label = (minute: number) => minuteLabel(minute, extended);
  const code = day.minutes[minute - start];
  const bar =
    code === 'o' ? undefined : data.bars.find((b) => b.minute === minute);
  const sparse = isSettledSparse(day) || drilldown?.settled_sparse === true;
  const ranges = segments(day).filter(
    (s) => gap(s.code) && !(sparse && s.code === 'n'),
  );
  const status = dayStateLabel(day);
  const reason = day.reason ? reasons[day.reason] : '';
  const receipt = drilldown ?? day.receipt ?? null;
  const nextRetry = formatDueMs(receipt?.due_ms);
  const sparseDetail =
    drilldown?.settled_sparse_detail ?? day.receipt?.settled_sparse_detail;
  const fields = bar
    ? [
        ['开', bar.open],
        ['高', bar.high],
        ['低', bar.low],
        ['收', bar.close],
        ...(bar.volume !== null && bar.volume !== undefined
          ? [[option ? '成交量（张）' : '成交量', bar.volume]]
          : []),
        ...(bar.trades ? [['笔数', bar.trades]] : []),
      ]
    : [];
  return (
    <aside className="mc-panel mc-detail" aria-label="分钟明细">
      <div className="mc-subhead">
        <h2>{day.session_date}</h2>
        <span>{status}</span>
      </div>
      {reason && <p className="mc-cause">当日状态 · {reason}</p>}
      {(receipt || onInspectReceipt) && (
        <section className="mc-receipt" aria-label="分区回执明细">
          <div className="mc-subhead">
            <h3>分区回执与重试状态</h3>
            {onInspectReceipt && !receipt && (
              <button
                type="button"
                disabled={receiptPending}
                onClick={onInspectReceipt}
              >
                {receiptPending ? '读取中…' : '核对分区回执'}
              </button>
            )}
          </div>
          {receipt ? (
            <dl className="mc-receipt-dl">
              <div>
                <dt>缺口与复核口径</dt>
                <dd>
                  {sparse
                    ? '已复核无成交稀疏日（非待重试缺口）'
                    : day.state === 'blocked'
                      ? '阻断缺口'
                      : day.state === 'retry'
                        ? '待重试缺口'
                        : status}
                </dd>
              </div>
              {sparseDetail && (
                <div>
                  <dt>稀疏日复核明细</dt>
                  <dd>
                    实测 {sparseDetail.observed_minutes} /{' '}
                    {day.last_trade_at ? '原账时段' : '应采'}{' '}
                    {sparseDetail.expected_minutes} 分钟 ·{' '}
                    {sparseDetail.confirmations} 次确认
                  </dd>
                </div>
              )}
              <div>
                <dt>分区键（partition_key）</dt>
                <dd>
                  <code>{receipt.partition_key ?? '未分配'}</code>
                </dd>
              </div>
              <div>
                <dt>回执摘要（receipt_sha256）</dt>
                <dd>
                  <code>{receipt.receipt_sha256 ?? '未生成'}</code>
                </dd>
              </div>
              <div>
                <dt>双副本归档（history-drive）</dt>
                <dd>
                  {receipt.archive_replicas_verified
                    ? '双副本已校验'
                    : '双副本未校验'}
                </dd>
              </div>
              {!mini && (
                <div>
                  <dt>Drive 研究快照</dt>
                  <dd>
                    {receipt.research_snapshot_published
                      ? '研究快照已发布'
                      : '研究快照未发布'}
                  </dd>
                </div>
              )}
              <div>
                <dt>{mini ? '下次重试' : '尝试次数 / 下次重试'}</dt>
                <dd>
                  {!mini && <>已尝试 {receipt.attempt_count} 次 · </>}
                  {nextRetry ?? (mini ? '未记录' : '无待重试计划')}
                </dd>
              </div>
              <div>
                <dt>失败或积压原因</dt>
                <dd>
                  {receipt.failure_cause
                    ? (reasons[receipt.failure_cause] ?? receipt.failure_cause)
                    : '无异常'}
                </dd>
              </div>
            </dl>
          ) : (
            <p className="mc-note">
              点击「核对分区回执」读取当日双副本归档校验、快照发布与重试回执。
            </p>
          )}
        </section>
      )}
      {width > 0 ? (
        <div className="mc-inspect">
          {extended && (
            <p className="mc-note">
              纽约日期{' '}
              {minute < priorEvening
                ? shift(day.session_date, -1)
                : day.session_date}{' '}
              · 交易时段从前日 18:00 开始
              {day.last_trade_at && (
                <span>
                  {' '}
                  · 最后交易时刻 {asOf(day.last_trade_at)}
                  {day.last_trade_at.match(/\.\d+/)?.[0]}（纽约时间） · UTC{' '}
                  <time dateTime={day.last_trade_at}>{day.last_trade_at}</time>
                </span>
              )}
            </p>
          )}
          <div className="mc-subhead">
            <strong>
              {label(minute)}–{label(minute + 1)}
            </strong>
            <span>
              <i className={'mc-dot mc-' + group(code)} />
              {minuteStatus(day, code)}
            </span>
          </div>
          <div className="mc-scale">
            <Strip day={day} minute={minute} width={width} />
            <input
              type="range"
              aria-label="选择纽约分钟"
              aria-valuetext={label(minute) + ' ' + minuteStatus(day, code)}
              step={1}
              min={start}
              max={end - 1}
              value={minute}
              onChange={(e) => move(Number(e.currentTarget.value))}
            />
          </div>
          <div className="mc-step">
            <button
              type="button"
              disabled={minute <= start}
              onClick={() => move(minute - 1)}
              aria-label="前一分钟"
            >
              −1 分
            </button>
            <input
              aria-label="定位分钟"
              type="time"
              step={60}
              min={clock(start, extended)}
              max={clock(end - 1, extended)}
              value={clock(minute, extended)}
              onChange={(e) => {
                const value = coverageMinute(
                  e.currentTarget.valueAsNumber / 60000,
                  extended,
                );
                if (Number.isInteger(value) && value >= start && value < end)
                  move(value);
              }}
            />
            <button
              type="button"
              disabled={minute >= end - 1}
              onClick={() => move(minute + 1)}
              aria-label="后一分钟"
            >
              +1 分
            </button>
          </div>
          {bar ? (
            <dl className="mc-ohlc">
              {fields.map(([name, value]) => (
                <div key={name}>
                  <dt>{name}</dt>
                  <dd>{value}</dd>
                </div>
              ))}
            </dl>
          ) : (
            loading && <p role="status">正在读取分钟明细…</p>
          )}
          <p className="mc-note">{hint(day, code, option, mini)}</p>
        </div>
      ) : (
        <p className="mc-note">{hint(day, '', option, mini)}</p>
      )}
      <div className="mc-subhead">
        <h3>连续缺口</h3>
        <span>
          {ranges.length} 段 · {ranges.reduce((n, v) => n + v.end - v.start, 0)}{' '}
          分钟
        </span>
      </div>
      {ranges.length ? (
        <ol className="mc-ranges">
          {ranges.map((s) => (
            <li key={s.start}>
              <button
                type="button"
                onClick={() => move(s.start)}
                aria-pressed={minute >= s.start && minute < s.end}
              >
                <span>
                  <i className={'mc-dot mc-' + group(s.code)} />
                  {label(s.start)}–{label(s.end)}
                </span>
                <span>{labels[s.code]}</span>
                <b>{s.end - s.start} 分</b>
              </button>
            </li>
          ))}
        </ol>
      ) : (
        <p className="mc-note">
          {!width
            ? '当日没有适用的分钟窗口。'
            : /[as]/.test(day.minutes)
              ? '本页没有归档或种子明细，无法判断逐分钟缺口。'
              : /^f+o*$/.test(day.minutes)
                ? '所选交易日尚无已收完的分钟。'
                : '已过时段没有发现缺口。'}
        </p>
      )}
      <p className="mc-note">
        缺口仅指本地没有取得柱或明确零量记录的已过分钟，不能直接认定为漏采。点选一段可定位到起点。
      </p>
    </aside>
  );
}
