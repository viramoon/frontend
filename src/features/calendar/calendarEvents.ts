import type { MarketEvent } from '../../api/generated/types.gen';

export type CalendarEvent = MarketEvent;

const hour = 3_600_000;

function ticker(instrument: string) {
  const symbol = instrument
    .toUpperCase()
    .replace(
      /\.(?:XNAS|XNYS|NYSE|ARCA|BATS|NASDAQ|CBOE|BINANCE|HYPERLIQUID|COINBASE|KRAKEN)$/,
      '',
    );
  if (isCrypto(instrument))
    return symbol.split('-')[0].replace(/(.+?)(?:USDT|USDC|USD)$/, '$1');
  return symbol;
}

function isCrypto(instrument: string) {
  return /(?:\.(?:BINANCE|HYPERLIQUID|COINBASE|KRAKEN)|-(?:USD|USDT|PERP))\b/i.test(
    instrument,
  );
}

export function isRelevant(
  event: CalendarEvent,
  instruments: readonly string[],
) {
  if (event.symbols.length) {
    const current = new Set(instruments.map(ticker));
    return event.symbols.some((symbol) => current.has(ticker(symbol)));
  }
  if (event.scope === 'global') return instruments.length > 0;
  if (
    event.scope === 'hyperliquid_perp' ||
    event.scope === 'binance_style_perp'
  )
    return instruments.some(isCrypto);
  if (
    ['us_equities', 'us_bonds', 'us_options', 'us_markets', 'vix'].includes(
      event.scope,
    )
  )
    return instruments.some((instrument) => !isCrypto(instrument));
  return false;
}

export function upcoming(
  events: readonly CalendarEvent[],
  instruments: readonly string[],
  now: number,
  window: 24 | 72,
) {
  return events
    .filter((event) => {
      const time = Date.parse(event.starts_at);
      return (
        event.impact === 'high' &&
        time >= now &&
        time <= now + window * hour &&
        isRelevant(event, instruments)
      );
    })
    .sort(
      (left, right) => Date.parse(left.starts_at) - Date.parse(right.starts_at),
    );
}

export function eventTime(value: string, timeZone?: string) {
  try {
    return new Intl.DateTimeFormat('zh-CN', {
      timeZone,
      timeZoneName: 'short',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).format(new Date(value));
  } catch {
    return value;
  }
}

export function countdown(start: string, now: number) {
  const minutes = Math.max(0, Math.ceil((Date.parse(start) - now) / 60_000));
  const hours = Math.floor(minutes / 60);
  return hours ? `${hours} 小时 ${minutes % 60} 分钟` : `${minutes} 分钟`;
}

export const impactLabel = { high: '高', medium: '中', low: '低' } as const;
export const statusLabel = {
  official: '公告来源',
  rule_derived: '规则推算',
  unverified: '待核对',
} as const;
