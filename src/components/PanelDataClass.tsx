import {
  detailRangeCoverage,
  type DetailDateRange,
} from '../domain/market/detailRange';
import type { ReactNode } from 'react';
import { DataState } from './TerminalStates';

type DataClassProps =
  | { kind: 'price-volume' }
  | { kind: 'detail'; availableFrom?: string };

export function DataClassLabel(props: DataClassProps) {
  return (
    <p className="terminal-data-class">
      {props.kind === 'price-volume' ? (
        '数据类别 · 价量历史'
      ) : (
        <>
          <span>数据类别 · 订单簿细节</span>
          {props.availableFrom ? (
            <>
              （自{' '}
              <time dateTime={props.availableFrom}>{props.availableFrom}</time>{' '}
              起）
            </>
          ) : (
            '（采集起点未知）'
          )}
        </>
      )}
    </p>
  );
}

export function DetailPanelData({
  availableFrom,
  range,
  children,
}: {
  availableFrom: string;
  range: DetailDateRange;
  children: ReactNode;
}) {
  const coverage = detailRangeCoverage(range, availableFrom);
  return (
    <>
      <DataClassLabel kind="detail" availableFrom={availableFrom} />
      {coverage === 'invalid' ? (
        <DataState
          kind="empty"
          title="请输入有效的细节区间，结束日期须晚于起始日期"
        />
      ) : coverage === 'before' ? (
        <DataState kind="empty" title="采集开始前无细节数据" />
      ) : (
        <>
          {coverage === 'partial' && (
            <DataState
              kind="empty"
              title="采集开始前无细节数据"
              detail="采集起点及以后的返回样本按所选区间显示。"
            />
          )}
          {children}
        </>
      )}
    </>
  );
}
