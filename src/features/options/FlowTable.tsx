import { memo, useCallback, useId, useState, type ReactNode } from 'react';
import { displayDataTime } from '../../components/TerminalStates';
import './flow.css';

export type FlowTableEntry = {
  id: string;
  time: string;
  contract: ReactNode;
  kind: string;
  direction: string;
  premium: string | null;
  estimated?: boolean;
  status: string;
  marks?: readonly string[];
  largePremium?: boolean;
  evidence: ReactNode;
  evidenceLabel?: string;
};

const columns = [
  ['time', '时间（UTC）'],
  ['contract', '合约'],
  ['kind', '类型 / 条件'],
  ['direction', '方向'],
  ['premium', '权利金（USD）'],
  ['status', '状态'],
];

export function FlowTable({
  label,
  entries,
}: {
  label: string;
  entries: readonly FlowTableEntry[];
}) {
  return <FlowTableView entries={entries} label={label} toEntry={showEntry} />;
}

const showEntry = (entry: FlowTableEntry) => entry;

type Identified = { id: string };

export function FlowTableView<T extends Identified>({
  label,
  entries,
  toEntry,
}: {
  label: string;
  entries: readonly T[];
  toEntry: (record: T) => FlowTableEntry;
}) {
  const [openId, setOpenId] = useState<string>();
  const toggle = useCallback((id: string) => {
    setOpenId((previous) => (previous === id ? undefined : id));
  }, []);

  return (
    <table className="option-flow-table" aria-label={label} role="table">
      <thead role="rowgroup">
        <tr role="row">
          {columns.map(([column, text]) => (
            <th
              key={column}
              className={`flow-cell-${column}`}
              scope="col"
              role="columnheader"
            >
              {text}
            </th>
          ))}
        </tr>
      </thead>
      <tbody role="rowgroup">
        {entries.map((record) => (
          <Row
            key={record.id}
            record={record}
            toEntry={toEntry}
            open={openId === record.id}
            onToggle={toggle}
          />
        ))}
      </tbody>
    </table>
  );
}

// Keep evidence and its accessible target attached to the publication as it
// moves down the table. Unchanged observations retain their object identity.
function TableRow<T extends Identified>({
  record,
  toEntry,
  open,
  onToggle,
}: {
  record: T;
  toEntry: (record: T) => FlowTableEntry;
  open: boolean;
  onToggle: (id: string) => void;
}) {
  const evidenceId = useId();
  const entry = toEntry(record);
  const time = displayDataTime(entry.time);
  const toggle = () => onToggle(record.id);
  return (
    <>
      <tr className="flow-entry" role="row" onClick={toggle}>
        <td className="flow-cell-time" role="cell">
          <time dateTime={entry.time} title={time}>
            {time.replace(/ UTC$/, '')}
          </time>
        </td>
        <td className="flow-cell-contract" role="cell">
          {entry.contract}
        </td>
        <td className="flow-cell-kind" role="cell">
          <span className={entry.estimated ? 'flow-signal' : undefined}>
            {entry.kind}
          </span>
          {entry.marks?.map((mark) => (
            <span className="flow-mark" key={mark}>
              {mark}
            </span>
          ))}
        </td>
        <td className="flow-cell-direction" role="cell">
          {entry.direction}
        </td>
        <td className="flow-cell-premium" role="cell">
          <span>{entry.premium ?? '—'}</span>{' '}
          {entry.estimated && <small>估计</small>}
          {entry.largePremium && <span className="flow-mark">大额权利金</span>}
        </td>
        <td className="flow-cell-status" role="cell">
          <span>{entry.status}</span>
          <button
            type="button"
            className="flow-evidence-button"
            aria-expanded={open}
            aria-controls={evidenceId}
            onClick={(event) => {
              event.stopPropagation();
              toggle();
            }}
          >
            证据 <span aria-hidden="true">{open ? '−' : '+'}</span>
          </button>
        </td>
      </tr>
      <tr
        className="flow-evidence-row"
        role="row"
        hidden={!open}
        id={evidenceId}
      >
        <td colSpan={columns.length} role="cell">
          {open && (
            <div
              role="region"
              aria-label={entry.evidenceLabel ?? `证据 · ${time}`}
            >
              {entry.evidence}
            </div>
          )}
        </td>
      </tr>
    </>
  );
}

const Row = memo(TableRow) as typeof TableRow;
