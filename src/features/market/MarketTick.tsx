import { useState } from 'react';
import { bookDecimal } from '../../domain/market/orderBook';

export function MarketTick({
  value,
  suffix,
  className,
  flash = true,
  as: Text = 'span',
}: {
  value: string;
  suffix?: string;
  className?: string;
  flash?: boolean;
  as?: 'span' | 'strong';
}) {
  const [tick, setTick] = useState<{
    value: string;
    direction?: 'up' | 'down';
  }>({ value });
  if (tick.value !== value) {
    const difference = bookDecimal(value) - bookDecimal(tick.value);
    const direction = difference > 0n ? 'up' : 'down';
    setTick({
      value,
      direction: flash && difference !== 0n ? direction : undefined,
    });
  }
  return (
    <Text
      key={value}
      className={className}
      data-market-tick={flash ? tick.direction : undefined}
    >
      {value}
      {suffix}
    </Text>
  );
}
