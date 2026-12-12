import { useQuery } from '@tanstack/react-query';
import { useEffect } from 'react';
import { hasAdminProduct } from '../../api/adminWeb';
import { WebRequestError } from '../../api';
import {
  eventDateQuery,
  portfolioSymbols,
  readExternalCalendar,
  readRulesCalendar,
} from '../../api/calendarWeb';
import type { CalendarViewData } from '../../features/calendar/DecisionCalendar';
import {
  isRelevant,
  type CalendarEvent,
} from '../../features/calendar/calendarEvents';
import type { ChartTimeEvent } from '../../domain/market/chart';
import {
  watchlistGroups,
  type WebMarketControls,
} from '../../domain/market/marketData';

const clockInterval = 5 * 60_000;
const namedGroups = watchlistGroups
  .map(({ id }) => id)
  .filter((id) => id !== 'default');

export function useCalendarWatchlist(controls?: WebMarketControls) {
  const ready = controls?.catalog === 'ready';
  useEffect(() => {
    if (!ready) return;
    for (const group of namedGroups) void controls.readGroup?.(group);
  }, [controls, ready]);
  if (!ready) return [];

  const saved = new Set(controls.saved);
  for (const id of namedGroups) {
    const group = controls.group?.(id);
    if (group?.state === 'ready')
      for (const instrument of group.instruments) saved.add(instrument);
  }
  return [...saved];
}

export function chartEvents(
  events: readonly CalendarEvent[],
  instrument: string,
): ChartTimeEvent[] {
  return events
    .filter(
      (event) => event.impact === 'high' && isRelevant(event, [instrument]),
    )
    .map((event) => ({
      id: event.id,
      time: event.starts_at,
      label: event.title,
      pending: event.status === 'unverified',
    }));
}

export function useCalendarView(
  saved: readonly string[] | undefined,
  withHoldings = true,
  rangeStart?: string,
): CalendarViewData {
  const query = eventDateQuery(new Date(), rangeStart);
  const options = {
    refetchInterval: clockInterval,
    staleTime: clockInterval,
    retry: false,
  } as const;
  const rules = useQuery({
    ...options,
    queryKey: ['market-calendar', 'rules', query],
    queryFn: ({ signal }) => readRulesCalendar(signal, query),
  });
  const external = useQuery({
    ...options,
    queryKey: ['market-calendar', 'external'],
    queryFn: ({ signal }) => readExternalCalendar(signal),
  });
  const access = useQuery({
    ...options,
    enabled: withHoldings,
    queryKey: ['u4-access', 'portfolio'],
    queryFn: ({ signal }) => hasAdminProduct('portfolio', signal),
  });
  const positions = useQuery({
    ...options,
    enabled: withHoldings && access.isSuccess && access.data === true,
    queryKey: ['market-calendar', 'portfolio-symbols'],
    queryFn: ({ signal }) => portfolioSymbols(signal),
  });
  const events = new Map<string, CalendarEvent>();
  const from = Date.parse(query.from);
  const until = Date.parse(query.until);
  const denied = (error: unknown) =>
    error instanceof WebRequestError &&
    (error.status === 401 || error.status === 403);
  const ruleEvents = denied(rules.error) ? [] : (rules.data?.events ?? []);
  const externalData = denied(external.error) ? undefined : external.data;
  for (const event of [...ruleEvents, ...(externalData?.events ?? [])]) {
    const time = Date.parse(event.starts_at);
    const overlaps =
      event.ends_at == null ? time >= from : Date.parse(event.ends_at) > from;
    if (time < until && overlaps) events.set(event.id, event);
  }
  return {
    events: [...events.values()],
    watching: [
      ...(saved ?? []),
      ...(withHoldings &&
      access.isSuccess &&
      access.data === true &&
      positions.isSuccess
        ? positions.data
        : []),
    ],
    loading: rules.isPending && external.isPending,
    rulesUnavailable: rules.isError,
    externalBudgetExhausted: externalData?.budget_exhausted,
    fetchedAt: externalData?.fetched_at ?? undefined,
    external: external.isError
      ? externalData
        ? 'stale'
        : 'unavailable'
      : externalData?.status,
  };
}
