import type { LibraryColumn } from '../../api/generated/types.gen';
import { missingCell } from '../../api/libraryWeb';
import { sessionDate } from '../../domain/sessionDate';

// The native select collapses whitespace in an option's text. Use the raw
// string as its explicit value and show otherwise indistinguishable labels.
function optionLabel(value: string) {
  return value.replace(/\s+|[␠⇥↵]/gu, (run, offset: number) => {
    if (run === ' ' && offset && offset + 1 < value.length) return run;
    return Array.from(run, (c) => {
      if (c === ' ') return '␠';
      if (c === '\t') return '⇥';
      if (c === '\n') return '↵';
      return (
        '⟨U+' +
        c.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0') +
        '⟩'
      );
    }).join('');
  });
}

// Even the notation for a space or a special menu entry can occur literally.
// Number the entire list on collision so a source label cannot imitate a
// disambiguated neighbor. Positions follow the original order within the list.
export function choiceLabels(
  values: readonly string[],
  group: '类别' | '指标' | '条目',
) {
  const labels = values.map(optionLabel);
  const duplicate = new Set(labels).size !== labels.length;
  return duplicate || (group === '类别' && labels.includes('全部'))
    ? labels.map((s, i) => group + ' ' + (i + 1) + ' · ' + s)
    : labels;
}

// Keep the original calendar day for text timestamps, including when the
// offset would put it on another UTC day. Never parse an arbitrary prefix.
const displayDate =
  /^(\d{4}-\d{2}-\d{2})(?:[T ](?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d+)?)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)?)?$/i;
export function observationDay(value: string, column?: LibraryColumn) {
  if (missingCell(value, column)) return;
  if (column && column.kind !== 'text' && column.kind !== 'date') return;
  const day = column?.kind === 'date' ? value : displayDate.exec(value)?.[1];
  return day && !day.startsWith('0000') && sessionDate(day) ? day : undefined;
}
