import { useQuery } from '@tanstack/react-query';
import { type FormEvent, useState } from 'react';
import type {
  GapCause,
  GapRecovery,
  QualityCoverage,
  QualityGapsPage,
} from '../../api/generated/types.gen';
import type { FinanceGapsQuery, RecoveryAdapter } from '../../api/recoveryWeb';
import {
  OperationsReadState,
  UtcTime,
} from '../../components/OperationsStates';
import { SymbolBadge } from '../../components/SymbolBadge';
import { DriveWatermark } from './SystemDetails';

const causes: Record<GapCause, string> = {
  license_skip: '许可跳过',
  rotation: '订阅轮换',
  source_rate_limit: '源端限速',
  disconnected: '断连',
  source_gap: '源缺口',
  storage_unavailable: '存储不可用',
};

const outcomes: Record<GapRecovery, string> = {
  tick_backfilled: '逐笔已补齐',
  bar_backfilled: '仅 K 线补齐',
  book_restored_from_snapshot: '已从快照恢复当前盘口',
  history_unrecoverable: '历史缺口不可补',
};

function Watermarks({ item }: { item: QualityCoverage }) {
  const {
    source_latest: latest,
    local_durable,
    projected,
    remote_verified,
  } = item.watermarks ?? {};
  return (
    <section
      className="operations-card"
      aria-label={`${item.source} ${item.product} 水位`}
    >
      <h4>
        {item.source} · {item.product}
      </h4>
      <div className="operations-wal-pipeline" aria-hidden="true">
        {(
          [
            ['源端', Boolean(latest)],
            ['本机持久', Boolean(local_durable)],
            ['投影', Boolean(projected)],
            ['远端核验', Boolean(remote_verified)],
          ] as const
        ).map(([stage, ready]) => (
          <span
            key={stage}
            className="operations-wal-stage"
            data-ready={ready ? 'true' : 'false'}
          >
            {stage}
          </span>
        ))}
      </div>
      <dl className="operations-fields">
        <dt>许可</dt>
        <dd>{item.license}</dd>
        <dt>源最新位置</dt>
        <dd>{latest ? `epoch ${latest.epoch} / seq ${latest.seq}` : '未知'}</dd>
        <dt>源接收时间（ns）</dt>
        <dd>{latest?.receive_ts ?? '未知'}</dd>
        {latest && (
          <>
            <dt>源交易所时间（ns）</dt>
            <dd>{latest.exchange_ts}</dd>
            <dt>源最新通道 / 标的</dt>
            <dd>
              {latest.channel} ·{' '}
              <SymbolBadge instrument={latest.instrument_id} />
            </dd>
          </>
        )}
        <dt>本机持久位置</dt>
        <dd>{local_durable ?? '未知'}</dd>
        <dt>投影位置</dt>
        <dd>{projected ?? '未知'}</dd>
        <dt>远端已验证位置</dt>
        <dd>{remote_verified ?? '未知'}</dd>
      </dl>
    </section>
  );
}

function GapPage({ page }: { page: QualityGapsPage }) {
  if (page.state === 'unavailable') return <p>暂无采集质量观测。</p>;
  return (
    <>
      <p>
        快照观测 <UtcTime value={page.as_of ?? null} />
      </p>
      <div className="operations-grid">
        {page.coverage.map((item) => (
          <Watermarks item={item} key={`${item.source}/${item.product}`} />
        ))}
      </div>
      {page.items.length ? (
        <ul className="operations-list">
          {page.items.map((item, index) => (
            <li
              key={`${item.source}/${item.product}/${item.instrument_id}/${item.channel}/${item.from}/${index}`}
            >
              <strong>
                {item.source} · {item.product} ·{' '}
                <SymbolBadge instrument={item.instrument_id} /> · {item.channel}
              </strong>
              <div>
                <UtcTime value={item.from} /> 至 <UtcTime value={item.to} />
              </div>
              <div>
                {causes[item.cause]} ·{' '}
                {item.outcome ? outcomes[item.outcome] : '待恢复'}
                {item.count != null && <> · 计数 {item.count}</>}
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <p>该快照暂无缺口记录。</p>
      )}
    </>
  );
}

function FinanceGapsExplorer({
  readFinanceGaps,
  knownCoverage,
}: {
  readFinanceGaps: NonNullable<RecoveryAdapter['financeGaps']>;
  knownCoverage: readonly QualityCoverage[];
}) {
  const [open, setOpen] = useState(false);
  const defaultSource = knownCoverage[0]?.source ?? 'ibkr';
  const defaultProduct = knownCoverage[0]?.product ?? 'us_equities_l1';
  const [source, setSource] = useState(defaultSource);
  const [product, setProduct] = useState(defaultProduct);
  const [instrumentId, setInstrumentId] = useState('');
  const [channel, setChannel] = useState('');
  const [fromTs, setFromTs] = useState('');
  const [toTs, setToTs] = useState('');
  const [submitted, setSubmitted] = useState<FinanceGapsQuery | null>(null);

  const gapsQuery = useQuery({
    queryKey: ['u4', 'web', 'finance-gaps', submitted],
    queryFn: ({ signal }) => readFinanceGaps(submitted!, signal),
    enabled: open && submitted !== null,
    staleTime: 0,
    gcTime: 0,
    retry: false,
  });

  function submitSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!source.trim() || !product.trim()) return;
    setSubmitted({
      source: source.trim(),
      product: product.trim(),
      instrument_id: instrumentId.trim() || undefined,
      channel: channel.trim() || undefined,
      from_ts: fromTs.trim() || undefined,
      to_ts: toTs.trim() || undefined,
      offset: 0,
      limit: 20,
    });
  }

  return (
    <section
      className="operations-card operations-section"
      aria-labelledby="finance-gaps-heading"
    >
      <div className="operations-inline-actions">
        <h4 id="finance-gaps-heading">实时采集缺口检索</h4>
        <button
          type="button"
          className="refresh"
          aria-expanded={open}
          onClick={() => setOpen((prev) => !prev)}
        >
          {open ? '收起实时采集缺口检索' : '展开实时采集缺口检索'}
        </button>
      </div>
      {open && (
        <>
          {knownCoverage.length > 0 && (
            <div
              className="operations-actions"
              role="group"
              aria-label="已观测源与产品快捷填充"
            >
              {knownCoverage.map((item) => (
                <button
                  key={`${item.source}:${item.product}`}
                  type="button"
                  className="refresh"
                  onClick={() => {
                    setSource(item.source);
                    setProduct(item.product);
                  }}
                >
                  {item.source} / {item.product}
                </button>
              ))}
            </div>
          )}
          <form className="operations-actions" onSubmit={submitSearch}>
            <label>
              数据源 (source)
              <input
                aria-label="缺口数据源"
                value={source}
                onChange={(event) => setSource(event.currentTarget.value)}
                required
              />
            </label>
            <label>
              数据产品 (product)
              <input
                aria-label="缺口数据产品"
                value={product}
                onChange={(event) => setProduct(event.currentTarget.value)}
                required
              />
            </label>
            <label>
              标的过滤 (可选)
              <input
                aria-label="缺口标的过滤"
                placeholder="如 SPY.ARCA"
                value={instrumentId}
                onChange={(event) => setInstrumentId(event.currentTarget.value)}
              />
            </label>
            <label>
              通道过滤 (可选)
              <input
                aria-label="缺口通道过滤"
                placeholder="如 trades / quotes"
                value={channel}
                onChange={(event) => setChannel(event.currentTarget.value)}
              />
            </label>
            <label>
              起始纳秒 (from_ts 可选)
              <input
                aria-label="缺口起始纳秒"
                placeholder="U64 纳秒"
                value={fromTs}
                onChange={(event) => setFromTs(event.currentTarget.value)}
              />
            </label>
            <label>
              截止纳秒 (to_ts 可选)
              <input
                aria-label="缺口截止纳秒"
                placeholder="U64 纳秒"
                value={toTs}
                onChange={(event) => setToTs(event.currentTarget.value)}
              />
            </label>
            <button
              type="submit"
              className="refresh"
              disabled={
                !source.trim() || !product.trim() || gapsQuery.isFetching
              }
            >
              {gapsQuery.isFetching ? '检索中…' : '检索实时缺口'}
            </button>
          </form>

          {submitted && gapsQuery.isPending && (
            <p role="status">正在检索 Finance 实时采集缺口…</p>
          )}
          {submitted && gapsQuery.isError && (
            <OperationsReadState
              failed
              retry={() => void gapsQuery.refetch()}
            />
          )}
          {gapsQuery.isSuccess && (
            <>
              <p>
                观测时点 <UtcTime value={gapsQuery.data.as_of} /> · 许可{' '}
                <code>{gapsQuery.data.access.license}</code>
              </p>
              {gapsQuery.data.items.length > 0 ? (
                <ul className="operations-list">
                  {gapsQuery.data.items.map((item, idx) => (
                    <li
                      key={`${item.instrument_id}:${item.channel}:${item.from_ts}:${idx}`}
                    >
                      <strong>
                        <SymbolBadge instrument={item.instrument_id} /> ·{' '}
                        {item.channel}
                      </strong>
                      <div>
                        <code>{item.from_ts} ns</code> 至{' '}
                        <code>{item.to_ts} ns</code>
                      </div>
                      <div>
                        {causes[item.cause]} ·{' '}
                        {item.outcome ? outcomes[item.outcome] : '待恢复'}
                        {item.count != null && (
                          <>
                            {' '}
                            · 计数 <code>{item.count}</code>
                          </>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              ) : (
                <p>当前检索条件下暂无 Finance 实时缺口记录。</p>
              )}
              <div className="operations-actions">
                {(submitted?.offset ?? 0) > 0 && (
                  <button
                    type="button"
                    className="refresh"
                    onClick={() =>
                      submitted && setSubmitted({ ...submitted, offset: 0 })
                    }
                  >
                    回到首屏
                  </button>
                )}
                {gapsQuery.data.next_offset != null && (
                  <button
                    type="button"
                    className="refresh"
                    disabled={gapsQuery.isFetching}
                    onClick={() =>
                      submitted &&
                      setSubmitted({
                        ...submitted,
                        offset: gapsQuery.data.next_offset!,
                      })
                    }
                  >
                    下一页实时缺口
                  </button>
                )}
              </div>
            </>
          )}
        </>
      )}
    </section>
  );
}

function Quality({ adapter }: { adapter: RecoveryAdapter }) {
  const [page, setPage] = useState<{ offset: number; asOf: string | null }>({
    offset: 0,
    asOf: null,
  });
  const query = useQuery({
    queryKey: ['u4', 'web', 'quality', page.offset],
    queryFn: ({ signal }) => adapter.gaps(page.offset, signal),
    refetchInterval: page.offset === 0 ? 30_000 : false,
    staleTime: 0,
  });
  const data = query.isSuccess ? query.data : undefined;
  const changed = data && page.offset > 0 && (data.as_of ?? null) !== page.asOf;

  return (
    <section className="operations-section" aria-labelledby="quality-heading">
      <h3 id="quality-heading">采集水位与缺口</h3>
      {!data ? (
        <OperationsReadState
          failed={query.isError}
          retry={() => void query.refetch()}
        />
      ) : (
        <>
          {changed ? (
            <p role="status">采集快照已更新，请从首屏重新读取。</p>
          ) : (
            <GapPage page={data} />
          )}
          <div className="operations-actions">
            {page.offset > 0 && (
              <button
                className="refresh"
                type="button"
                onClick={() => setPage({ offset: 0, asOf: null })}
              >
                返回首屏
              </button>
            )}
            {!changed &&
              data.next_offset != null &&
              data.next_offset > page.offset && (
                <button
                  className="refresh"
                  type="button"
                  disabled={query.isFetching}
                  onClick={() =>
                    setPage({
                      offset: data.next_offset!,
                      asOf: data.as_of ?? null,
                    })
                  }
                >
                  下一页
                </button>
              )}
          </div>
          {adapter.financeGaps && (
            <FinanceGapsExplorer
              readFinanceGaps={adapter.financeGaps}
              knownCoverage={data.state === 'unavailable' ? [] : data.coverage}
            />
          )}
        </>
      )}
    </section>
  );
}

export function WebRecovery({ adapter }: { adapter: RecoveryAdapter }) {
  const backup = useQuery({
    queryKey: ['u4', 'web', 'backup'],
    queryFn: ({ signal }) => adapter.backup(signal),
    refetchInterval: 30_000,
    staleTime: 0,
  });

  return (
    <section className="operations-section" aria-labelledby="recovery-title">
      <h2 id="recovery-title">备份与采集质量</h2>
      {backup.isSuccess ? (
        <>
          <DriveWatermark backup={backup.data} />
          <button
            type="button"
            className="refresh"
            disabled={backup.isFetching}
            onClick={() => void backup.refetch()}
          >
            刷新备份状态
          </button>
        </>
      ) : (
        <OperationsReadState
          failed={backup.isError}
          retry={() => void backup.refetch()}
        />
      )}
      <Quality adapter={adapter} />
    </section>
  );
}
