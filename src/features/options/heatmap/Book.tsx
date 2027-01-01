import { useState, type FormEvent, type KeyboardEvent } from 'react';
import { compareDecimals } from '../../../domain/decimal';
import { useSnapshotExpired } from '../../../hooks/useSnapshotExpired';
import type { OptionHeatmap } from '../../../api/generated/types.gen';
import {
  matrix,
  amount,
  peak,
  full,
  compact,
  metrics,
  closest,
  directional,
  proportion,
  centerOk,
  type Side,
  type Tile,
  type Metric,
  type Leg,
  type Selection,
  type Select,
  type Coordinate,
} from './model';
import { data, ReadState, useMatrix, type Mode } from './reads';
import { Overview } from './Overview';
import type { LinkToOi, LinkToCoverage } from './Heatmap';
import { useTapeSelection } from './Tape';
import { ContractPanel } from './ContractPanel';

type Props = {
  selected: Selection;
  select: Select;
  mode: Mode;
  interest: LinkToOi;
  coverage?: LinkToCoverage;
};
type Page = { strike_offset?: number; expiry_offset?: number; center?: string };
const sideNames = { both: '双边', C: 'Call', P: 'Put' };
function Pager({
  offset,
  count,
  size,
  go,
  label,
}: {
  offset: number;
  count: number;
  size: number;
  go: (v: number) => void;
  label: string;
}) {
  return (
    <div className="hm-chips hm-page" role="group" aria-label={label + '分页'}>
      <button
        type="button"
        title={'上一组' + label}
        aria-label={'上一组' + label}
        disabled={offset === 0}
        onClick={() => go(Math.max(0, offset - size))}
      >
        ‹
      </button>
      <span>
        {label} {offset < count ? offset + 1 : count}–
        {Math.min(count, offset + size)} / {count}
      </span>
      <button
        type="button"
        title={'下一组' + label}
        aria-label={'下一组' + label}
        disabled={offset + size >= count}
        onClick={() => go(offset + size)}
      >
        ›
      </button>
    </div>
  );
}
function Center({ go }: { go: (v: string) => void }) {
  const [invalid, setInvalid] = useState(false);
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const value = String(
      new FormData(e.currentTarget).get('center') ?? '',
    ).trim();
    if (!centerOk(value)) {
      setInvalid(true);
      return;
    }
    setInvalid(false);
    go(value);
  }
  return (
    <form onSubmit={submit} className="hm-chips">
      <input
        aria-label="定位行权价"
        name="center"
        placeholder="行权价"
        inputMode="decimal"
        maxLength={13}
        aria-invalid={invalid}
        onChange={() => setInvalid(false)}
      />
      <button type="submit">定位</button>
      {invalid && <span role="alert">请输入正数，最多三位小数。</span>}
    </form>
  );
}
function move(
  e: KeyboardEvent<HTMLButtonElement>,
  i: number,
  j: number,
  total: number,
  width: number,
) {
  const keys: Record<string, [number, number]> = {
    ArrowUp: [i - 1, j],
    ArrowDown: [i + 1, j],
    ArrowLeft: [i, j - 1],
    ArrowRight: [i, j + 1],
    Home: [i, 0],
    End: [i, width - 1],
  };
  if (!Object.hasOwn(keys, e.key)) return;
  const [r, c] = keys[e.key];
  e.preventDefault();
  if (r >= 0 && r < total && c >= 0 && c < width)
    e.currentTarget
      .closest('table')
      ?.querySelector<HTMLButtonElement>('[data-pos="' + r + '-' + c + '"]')
      ?.focus();
}
function color(scale: number, diverging: boolean) {
  const ink = diverging
    ? scale < 0
      ? 'var(--color-down)'
      : 'var(--color-up)'
    : 'var(--chart-line-primary)';
  if (scale === 0)
    return { backgroundColor: 'var(--surface-recessed)', color: 'var(--ink)' };
  const weight = 7 + Math.sqrt(Math.abs(scale)) * 81;
  // At relative luminance 0.18, black and white both contrast by
  // at least 4.5:1. Each sRGB ramp reaches this point independently.
  const crossover = !diverging ? 60 : scale < 0 ? 59 : 54.3;
  return {
    backgroundColor:
      'color-mix(in srgb, ' +
      ink +
      ' ' +
      weight +
      '%, var(--surface-recessed))',
    color: weight >= crossover ? '#000' : '#fff',
  };
}
type MatrixProps = {
  page: OptionHeatmap;
  metric: Metric;
  side: Side;
  zero: boolean;
  active: Tile;
  rows: Tile[][];
  choose: (c: Tile, s: Side) => void;
};
function Matrix({
  page,
  metric,
  side,
  zero,
  active,
  rows,
  choose,
}: MatrixProps) {
  const [hoverCell, setHoverCell] = useState<{
    strike: string;
    expiry: string;
    side: Side;
    value: string | null;
  } | null>(null);
  const tiles = rows.flat();
  const maximum = peak(tiles.map((t) => amount(t, metric, side)));
  const sign = directional(metric);
  const spot = page.report?.spot;
  const atm = spot ? closest(page.strikes, spot) : null;
  const offsetATM =
    spot &&
    ((compareDecimals(spot, page.strikes[0]) === 1 && page.strike_offset > 0) ||
      (compareDecimals(spot, page.strikes[page.strikes.length - 1]) === -1 &&
        page.strike_offset + page.strikes.length < page.strike_count));
  const selected = rows.findIndex((row) => row[0].strike === active.strike);
  const visible = selected >= 0 && page.expiries.includes(active.expiry);
  const focus = page.expiries.includes(active.expiry)
    ? active.expiry
    : page.expiries[0];
  const columns = zero
    ? (['C', 'both', 'P'] as const).map((x) => ({ side: x, expiry: focus }))
    : page.expiries.map((expiry) => ({ side, expiry }));
  const ceiling = zero
    ? peak(
        tiles.flatMap((t) => columns.map((col) => amount(t, metric, col.side))),
      )
    : maximum;
  const fallbackValue = amount(active, metric, side);
  const readout = hoverCell ?? {
    strike: active.strike,
    expiry: active.expiry,
    side,
    value: fallbackValue,
  };
  return (
    <>
      <div className="hm-between hm-legend">
        <span>
          {zero
            ? '最后交易日 ' + page.session_date + ' · 到期 ' + focus
            : '行权价 × 到期日'}{' '}
          · {metrics[metric][1]}
        </span>
        <div className="hm-flex">
          <small>{sign ? '−' + compact(ceiling) : '0'}</small>
          <i className={sign ? 'hm-palette hm-div' : 'hm-palette'} />
          <small>
            {sign ? '+' : ''}
            {compact(ceiling)}
          </small>
          <small>— 缺失</small>
        </div>
      </div>
      <div
        className="hm-hover-readout"
        aria-hidden="true"
        data-hovered={hoverCell ? 'true' : undefined}
      >
        <span>
          {hoverCell ? '检视' : '当前'} · 行权价 <b>{readout.strike}</b> × 到期{' '}
          <b>{readout.expiry}</b> · {sideNames[readout.side]}
        </span>
        <strong>
          {metrics[metric][0]}{' '}
          {readout.value == null ? '缺失' : full(readout.value, sign)}
        </strong>
      </div>
      <div
        className="hm-scroll hm-matrix"
        tabIndex={0}
        role="region"
        aria-label="可横向滚动的期权矩阵"
      >
        <table aria-label={metrics[metric][0] + '热力图'}>
          <thead>
            <tr>
              <th scope="col">行权价</th>
              {columns.map((col) => (
                <th
                  scope="col"
                  key={col.expiry + col.side}
                  className={col.expiry === focus && !zero ? 'hm-col' : ''}
                >
                  {zero ? (
                    sideNames[col.side]
                  ) : (
                    <>
                      <span>{col.expiry.slice(5)}</span>
                      <small>
                        {col.expiry.slice(0, 4)}
                        {page.cells.some(
                          (c) =>
                            c.expiry === col.expiry &&
                            (c.native_id
                              ? c.verified_last_trade
                              : c.last_trade) === page.session_date,
                        )
                          ? ' · 0DTE'
                          : ''}
                      </small>
                    </>
                  )}
                </th>
              ))}
            </tr>
          </thead>
          <tbody onMouseLeave={() => setHoverCell(null)}>
            {rows.map((row, i) => {
              const k = row[0].strike,
                isAtm = k === atm && !offsetATM;
              return (
                <tr
                  key={k}
                  className={
                    isAtm ? 'hm-atm' : i === selected ? 'hm-line-active' : ''
                  }
                >
                  <th scope="row">
                    {isAtm && (
                      <span
                        role="img"
                        title="最接近参考价"
                        aria-label="最接近参考价"
                      >
                        ◆{' '}
                      </span>
                    )}
                    {k}
                  </th>
                  {columns.map((col, j) => {
                    const t = row.find((x) => x.expiry === col.expiry)!;
                    const v = amount(t, metric, col.side);
                    const z = proportion(v, ceiling);
                    const pressed =
                      active.expiry === t.expiry &&
                      active.strike === t.strike &&
                      (!zero || col.side === side);
                    const label = [
                      k,
                      col.expiry,
                      sideNames[col.side],
                      metrics[metric][0],
                      v == null ? '缺失' : full(v, sign),
                    ].join(' ');
                    return (
                      <td key={col.expiry + col.side}>
                        <button
                          data-pos={i + '-' + j}
                          type="button"
                          aria-label={label}
                          aria-pressed={pressed}
                          tabIndex={
                            pressed || (!visible && i === 0 && j === 0) ? 0 : -1
                          }
                          className={v == null ? 'hm-void' : ''}
                          title={label}
                          style={v == null ? undefined : color(z, sign)}
                          onMouseEnter={() =>
                            setHoverCell({
                              strike: k,
                              expiry: col.expiry,
                              side: col.side,
                              value: v ?? null,
                            })
                          }
                          onFocus={() =>
                            setHoverCell({
                              strike: k,
                              expiry: col.expiry,
                              side: col.side,
                              value: v ?? null,
                            })
                          }
                          onClick={() => choose(t, col.side)}
                          onKeyDown={(e) =>
                            move(e, i, j, rows.length, columns.length)
                          }
                        >
                          {compact(v, sign)}
                        </button>
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="hm-note hm-help">
        {spot && !offsetATM ? '◆ 最接近参考价的行权价。' : ''}{' '}
        方向键移动，回车选中。K、M、B
        分别表示千、百万、十亿。色阶按本页绝对峰值缩放。
      </div>
    </>
  );
}

export function Book({ selected, select, mode, interest, coverage }: Props) {
  const zero = selected.view === 'zero';
  const [metric, setMetric] = useState<Metric>(zero ? 'volume' : 'oi');
  const [side, setSide] = useState<Side>('both');
  const [anchor, setAnchor] = useState<Coordinate>();
  const [leg, setLeg] = useState<Leg>();
  const tape = useTapeSelection();
  const [params, setParams] = useState<Page>({});
  const read = useMatrix(
    {
      root: selected.root,
      session_date: selected.day,
      zero_dte: zero,
      ...params,
    },
    mode,
  );
  const page = data(read);
  const expired = useSnapshotExpired(
    !mode.replay && page && mode.auto ? read.dataUpdatedAt : undefined,
    45000,
  );
  const rows = page ? matrix(page) : [];
  const center =
    page && closest(page.strikes, params.center ?? page.report?.spot);
  const near = rows.find((r) => r[0]?.strike === center);
  const exists = (t: Tile) => (side === 'both' ? t.C || t.P : t[side]);
  const anchored =
    anchor &&
    rows
      .flat()
      .find((t) => t.strike === anchor.strike && t.expiry === anchor.expiry);
  const detached = anchor && !anchored;
  // If the current window has moved, keep the exact trade query and
  // selection while dropping values that no longer belong to this page.
  const active: Tile | undefined =
    anchored ??
    anchor ??
    near?.find(exists) ??
    near?.find((t) => t.C || t.P) ??
    rows.flat().find(exists) ??
    rows[0]?.[0];
  const right = leg ?? (side === 'both' ? (active?.C ? 'C' : 'P') : side);
  function pin() {
    if (active && !anchor) {
      setAnchor({ expiry: active.expiry, strike: active.strike });
      setLeg(right);
    }
  }
  function setRight(r: Leg) {
    if (right !== r) tape.reset();
    setLeg(r);
  }
  function choose(t: Tile, s: Side) {
    const same = active?.expiry === t.expiry && active.strike === t.strike;
    const r = s === 'both' ? (same ? right : t.C ? 'C' : 'P') : s;
    if (!same || right !== r) tape.reset();
    setLeg(r);
    setSide(s);
    setAnchor({ expiry: t.expiry, strike: t.strike });
  }
  function reset(page: Page) {
    setParams(page);
    setAnchor(undefined);
    setLeg(undefined);
    tape.reset();
  }
  return (
    <>
      <ReadState read={read} label="合约矩阵" />
      {expired && (
        <p role="status" className="hm-caution">
          当前读数较旧，等待刷新。
        </p>
      )}
      {page?.report && (
        <Overview
          s={page.report}
          zero={zero}
          root={page.root}
          blocks={() => select({ ...selected, view: 'blocks' })}
        />
      )}
      {page && (
        <div className="hm-box">
          <div className="hm-between hm-tools">
            <div className="hm-flex">
              <label>
                指标{' '}
                <select
                  aria-label="热力图指标"
                  value={metric}
                  onChange={(e) => setMetric(e.target.value as Metric)}
                >
                  {(Object.keys(metrics) as Metric[]).map((m) => (
                    <option key={m} value={m}>
                      {metrics[m][0]}
                    </option>
                  ))}
                </select>
              </label>
              <div className="hm-chips" role="group" aria-label="合约方向">
                {(['both', 'C', 'P'] as const).map((s) => (
                  <button
                    type="button"
                    key={s}
                    aria-pressed={side === s}
                    onClick={() => {
                      if (active) choose(active, s);
                      else setSide(s);
                    }}
                  >
                    {sideNames[s]}
                  </button>
                ))}
              </div>
              <Center
                go={(center) =>
                  reset({ expiry_offset: params.expiry_offset, center })
                }
              />
              <button type="button" onClick={() => reset({})}>
                回到平值
              </button>
            </div>
            <div className="hm-flex">
              {zero && active && page.expiries.length > 1 && (
                <label>
                  到期日
                  <select
                    value={active.expiry}
                    onChange={(e) =>
                      choose(
                        rows
                          .flat()
                          .find(
                            (t) =>
                              t.expiry === e.target.value &&
                              t.strike === active.strike,
                          ) ?? {
                          expiry: e.target.value,
                          strike: active.strike,
                        },
                        side,
                      )
                    }
                  >
                    {page.expiries.map((d) => (
                      <option key={d}>{d}</option>
                    ))}
                  </select>
                </label>
              )}
              {(!zero || page.expiry_count > 8) && (
                <Pager
                  offset={page.expiry_offset}
                  count={page.expiry_count}
                  size={8}
                  label="到期"
                  go={(expiry_offset) =>
                    reset({
                      expiry_offset,
                      center: anchor?.strike ?? params.center,
                    })
                  }
                />
              )}
              <Pager
                offset={page.strike_offset}
                count={page.strike_count}
                size={21}
                label="行权价"
                go={(strike_offset) =>
                  reset({ expiry_offset: params.expiry_offset, strike_offset })
                }
              />
            </div>
          </div>
          <p className="hm-note hm-method">
            {metrics[metric][2]}
            {side === 'both' ? ' 双边合计要求两侧均有数据。' : ''}
            {zero ? ' 0DTE 按最后可交易日筛选，AM 结算可能早于到期日。' : ''}
          </p>
          {detached && anchor && (
            <div role="status" className="hm-note hm-flex hm-caution">
              已选合约 {anchor.expiry} · {anchor.strike}{' '}
              已移出当前矩阵，保留原合约逐笔记录。
              <button
                type="button"
                onClick={() =>
                  setParams({
                    expiry_offset: params.expiry_offset,
                    center: anchor.strike,
                  })
                }
              >
                定位原行权价
              </button>
              <button type="button" onClick={() => reset({})}>
                取消固定
              </button>
            </div>
          )}
          {page.report && active ? (
            <div className="hm-layout">
              <div>
                {!!rows[0]?.length && (
                  <Matrix
                    {...{ page, metric, side, zero, active, rows }}
                    choose={choose}
                  />
                )}
              </div>
              <ContractPanel
                pin={pin}
                key={active.strike + '|' + active.expiry + '|' + side}
                {...{
                  selected,
                  active,
                  side,
                  mode,
                  interest,
                  coverage,
                  metric,
                  right,
                  setRight,
                  tape,
                }}
                report={page.report}
              />
            </div>
          ) : (
            <div className="hm-empty">
              <h2>
                {zero ? '当天没有可展示的 0DTE 合约' : '当天没有可展示的合约'}
              </h2>
              <p>请核对期权根与交易日，或检查 OI、Greeks 和逐笔回补覆盖。</p>
              <div className="hm-flex">
                {zero && (
                  <button
                    type="button"
                    onClick={() => select({ ...selected, view: 'chain' })}
                  >
                    查看完整链
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => select({ ...selected, view: 'audit' })}
                >
                  查看采集核验
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </>
  );
}
