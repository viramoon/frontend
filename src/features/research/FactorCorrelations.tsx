import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ReadingTable } from '../../components/ReadingTable';
import {
  compareDecimals,
  decimalBarPercent,
  decimalSign,
  formatStat,
} from '../../domain/decimal';
import type { ResearchAdapter } from '../../domain/research/adapter';
import type {
  CorrelationReader,
  MatrixWindow,
} from '../../domain/research/correlations';
import {
  formatObjectRefShort,
  objectRefHref,
  type ObjectRefView,
} from '../../domain/research/lineage';
import { useFactorCorrelations } from '../../hooks/useFactorCorrelations';
import { useViewportTiers } from '../../hooks/useViewportTiers';

const first = { rowStart: 0, columnStart: 0, limit: 32 };

function isHighCollinear(raw: string, diagonal: boolean): boolean {
  if (diagonal) return false;
  const unsigned = raw.startsWith('-') ? raw.slice(1) : raw;
  return (compareDecimals(unsigned, '0.7') ?? -1) >= 0;
}

function heatBackground(raw: string | undefined): string | undefined {
  if (raw === undefined) return undefined;
  const sign = decimalSign(raw);
  if (sign === null || sign === 0) return 'rgb(16 25 43 / 70%)';
  const pct = decimalBarPercent(raw, '1');
  const alpha = Math.round(14 + (pct / 100) * 58);
  if (sign < 0) return `rgb(90 200 226 / ${alpha}%)`;
  const high = isHighCollinear(raw, false);
  return high ? `rgb(232 125 136 / ${alpha}%)` : `rgb(214 181 110 / ${alpha}%)`;
}

function CorrelationHeatmap({
  rows,
  columns,
  rowStart,
  columnStart,
  values,
}: {
  rows: readonly ObjectRefView[];
  columns: readonly ObjectRefView[];
  rowStart: number;
  columnStart: number;
  values: readonly Map<number, string>[];
}) {
  const [hover, setHover] = useState<{ i: number; j: number } | null>(null);
  const inspected = hover
    ? {
        rowRef: rows[hover.i],
        colRef: columns[hover.j],
        rowIndex: rowStart + hover.i,
        colIndex: columnStart + hover.j,
        lower: rowStart + hover.i > columnStart + hover.j,
        raw: values[hover.i]?.get(columnStart + hover.j),
      }
    : null;
  return (
    <div className="corr-heatmap-panel" aria-hidden="true">
      <div className="corr-heatmap-head">
        <div className="corr-heatmap-legend">
          <span className="corr-legend-neg">−1.00 冰青负相关</span>
          <span className="corr-legend-bar" />
          <span className="corr-legend-pos">+1.00 始源金/珊瑚正相关</span>
          <span className="corr-legend-alert">|r| ≥ 0.70 共线性预警</span>
          <span className="corr-legend-lower">下三角斜纹留白</span>
        </div>
        <div className="corr-heatmap-inspect">
          {inspected ? (
            <>
              <span>
                #{inspected.rowIndex + 1} {inspected.rowRef.id} × #
                {inspected.colIndex + 1} {inspected.colRef.id}
              </span>
              <strong title={inspected.raw ?? undefined}>
                {inspected.lower
                  ? '下三角（不镜像）'
                  : inspected.raw !== undefined
                    ? `r = ${formatStat(inspected.raw, 4)}`
                    : '未提供'}
              </strong>
            </>
          ) : (
            <span>悬停上三角热力格查看 4 位统计值与行列十字联动</span>
          )}
        </div>
      </div>
      <div className="corr-heatmap-scroll" onMouseLeave={() => setHover(null)}>
        <div
          className="corr-heatmap-grid"
          style={{
            gridTemplateColumns: `minmax(5.5rem, 9rem) repeat(${columns.length}, minmax(2.65rem, 1fr))`,
          }}
        >
          <span className="corr-hm-corner">因子对</span>
          {columns.map((col, j) => (
            <span
              key={`c-${j}`}
              className="corr-hm-col-head"
              data-crosshair={hover?.j === j ? 'true' : undefined}
              title={`#${columnStart + j + 1} ${formatObjectRefShort(col)}`}
            >
              #{columnStart + j + 1}
            </span>
          ))}
          {rows.map((row, i) => (
            <div key={`r-${i}`} className="corr-hm-row-contents">
              <span
                className="corr-hm-row-head"
                data-crosshair={hover?.i === i ? 'true' : undefined}
                title={`#${rowStart + i + 1} ${formatObjectRefShort(row)}`}
              >
                #{rowStart + i + 1} {row.id}
              </span>
              {columns.map((col, j) => {
                const r = rowStart + i;
                const c = columnStart + j;
                const lower = r > c;
                const raw = lower ? undefined : values[i]?.get(c);
                const collinear =
                  !lower && raw !== undefined && isHighCollinear(raw, r === c);
                const crosshair = hover?.i === i || hover?.j === j;
                return (
                  <span
                    key={`cell-${i}-${j}`}
                    className="corr-hm-cell"
                    data-triangle={lower ? 'lower' : 'upper'}
                    data-missing={
                      !lower && raw === undefined ? 'true' : undefined
                    }
                    data-collinear={collinear ? 'true' : undefined}
                    data-crosshair={crosshair ? 'true' : undefined}
                    data-active={
                      hover?.i === i && hover?.j === j ? 'true' : undefined
                    }
                    style={
                      !lower && raw !== undefined
                        ? { backgroundColor: heatBackground(raw) }
                        : undefined
                    }
                    onMouseEnter={() => setHover({ i, j })}
                    title={
                      lower
                        ? '下三角（不镜像填充）'
                        : `${row.id} × ${col.id}：${raw ?? '未提供'}`
                    }
                  >
                    {lower ? '' : raw !== undefined ? formatStat(raw, 2) : '·'}
                  </span>
                );
              })}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export function FactorCorrelations({
  reference,
  read,
  source,
}: {
  reference: ObjectRefView;
  read: CorrelationReader;
  source: ResearchAdapter['source'];
}) {
  const viewport = useViewportTiers();
  const [window, select] = useState<MatrixWindow | null>(null);
  const { uri, grid, denied, missing, failed, retry } = useFactorCorrelations(
    reference,
    window,
    read,
    source,
  );
  if (!uri)
    return <p role="alert">相关性矩阵需要可核验的固定版本和完整摘要。</p>;
  const content = () => {
    if (denied) return <p role="alert">当前会话没有读取此矩阵的权限。</p>;
    if (!window)
      return (
        <button type="button" onClick={() => select(first)}>
          读取相关系数
        </button>
      );
    if (missing) return <p role="status">未找到该固定版本的相关性矩阵。</p>;
    if (failed)
      return (
        <p role="alert">
          相关性矩阵读取或核验失败。
          <button type="button" onClick={retry}>
            重试读取矩阵
          </button>
        </p>
      );
    if (!grid) return <p role="status">正在核对矩阵版本与因子轴…</p>;
    const { rows, columns, factorCount, values } = grid;
    const { rowStart, columnStart, limit } = window;
    const move = (row: number, column: number) =>
      select({ rowStart: row, columnStart: Math.max(row, column), limit });
    return (
      <div
        className="corr-matrix-shell"
        data-row-start={rowStart}
        data-column-start={columnStart}
        data-factor-count={factorCount}
      >
        <p>共 {factorCount} 个因子。只列出上三角的原始系数，缺值不补零。</p>
        <div role="group" aria-label="矩阵分块" className="corr-block-controls">
          <button
            type="button"
            disabled={!rowStart}
            onClick={() => move(rowStart - limit, columnStart)}
          >
            上一组行
          </button>
          <button
            type="button"
            disabled={rowStart + limit >= factorCount}
            onClick={() => move(rowStart + limit, columnStart)}
          >
            下一组行
          </button>
          <button
            type="button"
            disabled={columnStart <= rowStart}
            onClick={() => move(rowStart, columnStart - limit)}
          >
            上一组列
          </button>
          <button
            type="button"
            disabled={columnStart + limit >= factorCount}
            onClick={() => move(rowStart, columnStart + limit)}
          >
            下一组列
          </button>
          <button type="button" onClick={() => select(null)}>
            收起矩阵
          </button>
        </div>
        {!values.some((row) => row.size > 0) && (
          <p role="status">当前分块没有已发布的相关系数。</p>
        )}
        <CorrelationHeatmap
          rows={rows}
          columns={columns}
          rowStart={rowStart}
          columnStart={columnStart}
          values={values}
        />
        <ReadingTable<ObjectRefView>
          label="因子相关系数"
          caption={`第 ${rowStart + 1}–${rowStart + rows.length} 行，第 ${columnStart + 1}–${columnStart + columns.length} 列`}
          rows={rows}
          columns={[
            {
              title: '行因子',
              read: (ref, i) => (
                <Link
                  to={objectRefHref(ref, 'factors', {
                    replay: source === 'fixture',
                  })}
                >
                  {rowStart + i + 1}. {formatObjectRefShort(ref)}
                </Link>
              ),
            },
            ...columns.map((ref, j) => ({
              title: columnStart + j + 1 + '. ' + formatObjectRefShort(ref),
              read: (_: ObjectRefView, i: number) => {
                const r = rowStart + i;
                const c = columnStart + j;
                if (r > c) return '下三角';
                const raw = values[i].get(c);
                const sign = decimalSign(raw);
                const collinear =
                  raw !== undefined && isHighCollinear(raw, r === c);
                return (
                  <span
                    className="corr-cell-val"
                    data-row={r}
                    data-column={c}
                    data-corr-tone={
                      raw === undefined
                        ? 'missing'
                        : sign === 1
                          ? 'pos'
                          : sign === -1
                            ? 'neg'
                            : 'zero'
                    }
                    data-collinear={collinear ? 'true' : undefined}
                    style={
                      raw !== undefined
                        ? { backgroundColor: heatBackground(raw) }
                        : undefined
                    }
                  >
                    {raw ?? '未提供'}
                  </span>
                );
              },
            })),
          ]}
        />
      </div>
    );
  };
  return (
    <section
      {...viewport}
      className="backtest-panel research-stack"
      aria-label="相关性矩阵"
    >
      <h2>因子相关性矩阵</h2>
      <code>{uri}</code>
      {content()}
    </section>
  );
}
