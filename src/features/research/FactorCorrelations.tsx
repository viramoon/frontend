import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ReadingTable } from '../../components/ReadingTable';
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
        data-row-start={rowStart}
        data-column-start={columnStart}
        data-factor-count={factorCount}
      >
        <p>共 {factorCount} 个因子。只列出上三角的原始系数，缺值不补零。</p>
        <div role="group" aria-label="矩阵分块">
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
              read: (_: ObjectRefView, i: number) =>
                rowStart + i > columnStart + j ? (
                  '下三角'
                ) : (
                  <span data-row={rowStart + i} data-column={columnStart + j}>
                    {values[i].get(columnStart + j) ?? '未提供'}
                  </span>
                ),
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
