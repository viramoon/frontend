export type FlowWindow = {
  start: string;
  end: string;
  verified: boolean;
};

export const emptyFlowWindow: FlowWindow = {
  start: '',
  end: '',
  verified: false,
};

const easternDay = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York',
});

export function readFlowWindow({ start, end, verified }: FlowWindow) {
  if (
    ![start, end].every((value) =>
      /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.0{1,3})?)?$/.test(value),
    )
  )
    return;
  const from = Date.parse(start + 'Z');
  const until = Date.parse(end + 'Z');
  if (!(from < until)) return;
  const range = {
    start: new Date(from).toISOString(),
    end: new Date(until).toISOString(),
  };
  if (!range.start.startsWith(start) || !range.end.startsWith(end)) return;
  // The exclusive upper bound may be midnight of the next Eastern date.
  if (
    verified &&
    (from < 0 || easternDay.format(from) !== easternDay.format(until - 1000))
  )
    return;
  return range;
}

const minute = 60_000;
const day = 24 * 60 * minute;

const utcInput = (timestamp: number) =>
  new Date(timestamp).toISOString().slice(0, 16);

export const flowPresets = [
  {
    name: '近 24 小时 · 观察',
    window: (now: number): FlowWindow => {
      const end = Math.floor(now / minute) * minute;
      return {
        start: utcInput(end - day),
        end: utcInput(end),
        verified: false,
      };
    },
  },
  {
    name: '近 1 小时 · 观察',
    window: (now: number): FlowWindow => {
      const end = Math.floor(now / minute) * minute;
      return {
        start: utcInput(end - 60 * minute),
        end: utcInput(end),
        verified: false,
      };
    },
  },
  {
    name: '上一日（UTC）· 观察',
    window: (now: number): FlowWindow => {
      const end = Math.floor(now / day) * day;
      return {
        start: utcInput(end - day),
        end: utcInput(end),
        verified: false,
      };
    },
  },
];
