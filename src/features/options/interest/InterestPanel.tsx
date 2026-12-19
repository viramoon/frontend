import { Link } from 'react-router-dom';
import { useSnapshotExpired } from '../../../hooks/useSnapshotExpired';
import { refreshPolicy } from './refresh';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import {
  marketReadSignal,
  privateOptions,
  requestStatus,
} from '../../../api/adminWeb';
import { optionsOpenInterest } from '../../../api/generated/sdk.gen';
import type { InterestWindow } from '../../../api/generated/types.gen';
import { DataBadges, DataState } from '../../../components/TerminalStates';
import { ReadState, Source } from '../web/ReadComponents';
import { Contracts } from './Contracts';
import { Filters } from './Filters';
import { Coverage, gammaKey, Summary, ZeroDte } from './Summary';
import { Timeline } from './Timeline';
import { eastern, type InterestReading, type Selection } from './model';
import { strikes } from './strikes';
import '../options.css';
import './interest.css';

const phases = {
  starting: '正在启动',
  online: '采集在线',
  reconnecting: '采集重连中',
  stopped: '采集已停止',
};

function Availability({
  window,
  known,
}: {
  window: InterestWindow;
  known: boolean;
}) {
  const { current, previous, retained_from, market_date, available_dates } =
    window;
  const prior = previous?.session_date;
  const outside =
    current.session_date < retained_from ||
    Boolean(prior && prior < retained_from);
  const noReads = !current.points.length;
  const noComparison = !previous?.points.length;
  return (
    <div className="oi-availability">
      {(!known || noReads) && (
        <DataState
          kind="empty"
          title={!known ? '底层标的尚未确认' : '观察日暂无持仓量读数'}
          detail={
            !known
              ? '请选择采集列表中已确认的标的。'
              : outside
                ? '请求日期超出当前内存窗口。'
                : current.candidate_contracts
                  ? '已发现合约，等待符合条件的实时 OI 回报。'
                  : '当日没有发现该到期日的合约。可选择其他到期日或有读数的观察日。'
          }
        />
      )}
      {!noReads && noComparison && (
        <p className="oi-warning">
          {prior ? '所选对比日没有读数。' : '尚无更早的同到期日读数。'}
          单日数据仍可查看，变化留空。
        </p>
      )}
      {outside && (
        <p className="oi-warning">
          当前保留范围 {retained_from} 至 {market_date}
          （ET）。超出部分无法恢复。
        </p>
      )}
      {!!available_dates.length &&
        !noReads &&
        !noComparison &&
        !window.latest_change && (
          <p className="oi-warning">
            两日没有身份一致且均有读数的合约，无法计算变化。
          </p>
        )}
    </div>
  );
}

function WindowView({
  reading,
  query,
  select,
  replay,
  auto,
  expired,
}: {
  reading: InterestReading;
  query: Selection;
  select: (next: Selection) => void;
  replay: boolean;
  auto: boolean;
  expired: boolean;
}) {
  const frozen = !replay && (!auto || expired);
  const { window, access, fixtureGamma } = reading;
  const { phase, market_date, current, expiry, previous, underlying_con_id } =
    window;
  const selected = window.underlyings.find(
    (row) => row.con_id === underlying_con_id,
  );
  const analysis = useMemo(() => strikes(window.contracts), [window.contracts]);
  const zeroDte = current.session_date === expiry;
  const today = market_date === current.session_date;
  const selectionKey = [
    underlying_con_id,
    expiry,
    current.session_date,
    previous?.session_date,
  ].join('-');
  const hasPoints = Boolean(current.points.length || previous?.points.length);
  return (
    <>
      {hasPoints && (
        <nav aria-label="持仓量面板跳转" className="oi-jump">
          <a href="#oi-axis">时间轴 ↓</a>
          {zeroDte && <a href="#oi-zero">0DTE ↓</a>}
          {window.contracts.length > 0 && <a href="#oi-detail">合约明细 ↓</a>}
        </nav>
      )}
      <Filters
        key={selectionKey + JSON.stringify(query)}
        window={window}
        query={query}
        select={select}
      />
      <div className="oi-status">
        <strong>
          {selected?.symbol ?? query.symbol ?? '待确认'}{' '}
          <span>{expiry} 到期</span>
        </strong>
        {!replay && (
          <span
            className={
              'oi-phase ' + (phase === 'online' && !frozen ? 'online' : '')
            }
          >
            {frozen && '快照时'}
            {phases[phase]}
          </span>
        )}
        <span>快照 {eastern(window.as_of, true)} ET</span>
        {!today && <span>历史观察日</span>}
      </div>
      {frozen && (
        <p role="status" className="oi-warning">
          {!auto && '自动刷新已暂停。'}
          {expired && '上次接收已超过 60 秒，已隐藏估值。'}
          采集状态和到期日以快照时刻为准。
        </p>
      )}
      {phase !== 'online' && (
        <p role="status" className="oi-warning">
          采集未在线，仅显示本次进程已收到的读数。
        </p>
      )}
      <Availability window={window} known={Boolean(selected)} />
      <Summary window={window} />
      <div className="oi-coverages">
        <Coverage day={current} title="观察日" />
        {previous && <Coverage day={previous} title="对比日" />}
      </div>
      <div className={zeroDte ? 'oi-main focus' : 'oi-main'}>
        {hasPoints && <Timeline key={selectionKey} window={window} />}
        {zeroDte && (
          <ZeroDte
            analysis={analysis}
            instrument={selected?.instrument_id}
            day={current.session_date}
            replay={replay}
            fixture={fixtureGamma}
            auto={auto}
            today={today}
            frozen={frozen}
            expired={expired}
            online={replay || phase === 'online'}
          />
        )}
      </div>
      <p className="oi-hint oi-method">
        OI
        是未平仓合约数。曲线按美东接收时间汇总各合约当日最近值，覆盖增加也会改变合计。盘中读数可能整日不变，不能据此推断开平仓或成交量。
      </p>
      {window.contracts.length > 0 && (
        <Contracts
          key={selectionKey}
          analysis={analysis}
          instrument={selected?.instrument_id}
          replay={replay}
        />
      )}
      <footer className="oi-foot">
        <p>
          {replay ? '合成回放，仅用于演示。' : '仅供授权展示。'}
          按美东日期滚动保留 7 天（自 {window.retained_from}{' '}
          起），仅在进程内存中，重启清空。采集启动于{' '}
          {eastern(window.started_at, true)} ET。
        </p>
        {access && <Source access={access} at={window.as_of} />}
      </footer>
    </>
  );
}

export function InterestPanel({
  query,
  replay,
  select,
  radarHref,
  heatmapHref,
}: {
  query: Selection;
  radarHref?: string;
  heatmapHref?: (symbol?: string, day?: string) => string;
  replay: boolean;
  select: (next: Selection) => void;
}) {
  const client = useQueryClient();
  const [auto, setAuto] = useState(true);
  const read = useQuery<InterestReading>({
    queryKey: ['options-web', 'interest', replay ? 'replay' : 'live', query],
    ...refreshPolicy(!replay && auto),
    networkMode: replay ? 'always' : 'online',
    queryFn: async ({ signal }): Promise<InterestReading> => {
      if (replay)
        return (await import('./fixture')).replayInterest(query, signal);
      return (
        await optionsOpenInterest({
          ...privateOptions,
          signal: marketReadSignal(signal),
          query,
        })
      ).data;
    },
  });
  const data = read.isError || read.isPaused ? undefined : read.data;
  const current = data?.window;
  const selectedSymbol =
    current?.underlyings.find((row) => row.con_id === current.underlying_con_id)
      ?.symbol ?? query.symbol;
  const expired = useSnapshotExpired(
    !replay && data ? read.dataUpdatedAt : undefined,
    60_000,
  );
  const status = requestStatus(read.error);
  const denied = status === 401 || status === 403;
  function refresh() {
    void read.refetch();
    const w = data?.window;
    const instrument = w?.underlyings.find(
      (row) => row.con_id === w.underlying_con_id,
    )?.instrument_id;
    if (!replay && w && instrument)
      void client.refetchQueries({
        queryKey: gammaKey(instrument, w.current.session_date),
        type: 'active',
      });
  }
  return (
    <section
      className="options-terminal oi-terminal"
      data-fixture-seed={replay ? data?.fixtureSeed : undefined}
      aria-labelledby="oi-title"
    >
      <header className="oi-row oi-title">
        <h1 id="oi-title">
          期权持仓量 <small>Open Interest</small>
        </h1>
        {replay ? (
          <DataBadges fixture replay />
        ) : (
          !denied && (
            <div className="oi-actions">
              <label>
                <input
                  type="checkbox"
                  checked={auto}
                  onChange={(e) => {
                    setAuto(e.target.checked);
                    if (e.target.checked && expired) void read.refetch();
                  }}
                />
                每 30 秒刷新
              </label>
              <button
                type="button"
                className="oi-reset"
                onClick={refresh}
                disabled={read.isFetching}
              >
                {read.isFetching ? '读取中…' : '刷新'}
              </button>
            </div>
          )
        )}
      </header>
      {radarHref && !denied && (
        <div className="oi-row">
          <small>IBKR OPRA · 按接收时刻记录</small>
          {heatmapHref &&
            (selectedSymbol || query.underlying_con_id == null) && (
              <Link
                to={heatmapHref(
                  selectedSymbol,
                  current?.current.session_date ?? query.session_date,
                )}
              >
                按到期日与行权价查看热力图 ↗
              </Link>
            )}
          <Link to={radarHref}>ThetaData 两日公布值 ↗</Link>
        </div>
      )}
      <ReadState read={read} title="持仓量" />
      {read.isError && !denied && (
        <div className="oi-row">
          <p role="status" className="oi-warning">
            {status === 429
              ? '读取已限流，自动刷新已暂停，请稍后重试。'
              : status === 503
                ? '采集器尚未就绪，请检查授权和行情订阅服务。'
                : status === 400 || replay
                  ? '请检查到期日、观察日和对比日。观察日不得晚于美东今日。'
                  : ''}
          </p>
          <button type="button" className="oi-reset" onClick={() => select({})}>
            回到今日 0DTE
          </button>
        </div>
      )}
      {data && (
        <WindowView
          reading={data}
          expired={expired}
          query={query}
          select={select}
          replay={replay}
          auto={auto}
        />
      )}
    </section>
  );
}
