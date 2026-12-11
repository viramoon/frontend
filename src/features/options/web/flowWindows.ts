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

export function readFlowWindow({ start, end }: FlowWindow) {
  const from = new Date(start + 'Z');
  const until = new Date(end + 'Z');
  if (from < until)
    return { start: from.toISOString(), end: until.toISOString() };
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
    name: '上一日（UTC）· 核验',
    window: (now: number): FlowWindow => {
      const end = Math.floor(now / day) * day;
      return { start: utcInput(end - day), end: utcInput(end), verified: true };
    },
  },
];
