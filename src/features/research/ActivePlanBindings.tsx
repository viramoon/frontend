import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ReadingTable } from '../../components/ReadingTable';
import { planHref, utc } from '../../domain/research/studies';
import type { PlanBinding } from '../../domain/research/studyRuntime';

export function ActivePlanBindings({
  label,
  rows,
  validUntil,
}: {
  label: string;
  rows: readonly PlanBinding[];
  validUntil: number;
}) {
  const [now, setNow] = useState(Date.now);
  const active =
    now < validUntil ? rows.filter((r) => r.expires * 1000 > now) : [];
  const deadline = active.length
    ? Math.min(validUntil, ...active.map((r) => r.expires * 1000))
    : undefined;
  useEffect(() => {
    if (deadline === undefined) return;
    const update = () => setNow(Date.now());
    const timer = window.setTimeout(update, Math.max(0, deadline - Date.now()));
    window.addEventListener('pageshow', update);
    document.addEventListener('visibilitychange', update);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('pageshow', update);
      document.removeEventListener('visibilitychange', update);
    };
  }, [deadline]);
  if (!active.length) return null;
  return (
    <section
      aria-label={label}
      className="capacity-bindings-section"
      data-binding-count={active.length}
    >
      <div className="capacity-slot-grid">
        {active.map((r, idx) => {
          const remainMs = Math.max(0, r.expires * 1000 - now);
          const remainMin = Math.max(1, Math.ceil(remainMs / 60_000));
          const leasePct = Math.min(
            100,
            Math.max(4, Math.round((remainMs / 3_600_000) * 100)),
          );
          const expiringSoon = remainMs < 10 * 60_000;
          return (
            <div
              key={`${r.digest}-${r.tier}-${idx}`}
              className="capacity-slot-card"
              data-tier={r.tier}
            >
              <div className="capacity-slot-head">
                <span className="capacity-slot-tier">档位 {r.tier}</span>
                <span className="capacity-slot-shards">
                  活跃分片 · {r.shards}
                </span>
              </div>
              <Link
                className="capacity-slot-link"
                to={planHref(r.digest)}
                title={r.digest}
              >
                计划 {r.digest.slice(0, 12)}…{r.digest.slice(-6)}
              </Link>
              <div className="capacity-lease-meter" aria-hidden="true">
                <div className="capacity-lease-bar">
                  <span
                    data-tone={expiringSoon ? 'warn' : 'ok'}
                    style={{ width: `${leasePct}%` }}
                  />
                </div>
                <small data-tone={expiringSoon ? 'warn' : undefined}>
                  余约 {remainMin} 分钟
                </small>
              </div>
              <small className="capacity-slot-expiry">
                租约截至 {utc(r.expires)}
              </small>
            </div>
          );
        })}
      </div>
      <ReadingTable
        label={label + '明细'}
        rows={active}
        columns={[
          {
            title: '当前计划',
            read: (r) => (
              <Link to={planHref(r.digest)} title={r.digest}>
                {r.digest}
              </Link>
            ),
          },
          { title: '计算档位', read: (r) => r.tier },
          { title: '活跃分片', read: (r) => r.shards },
          { title: '租约截至（UTC）', read: (r) => utc(r.expires) },
        ]}
      />
    </section>
  );
}
