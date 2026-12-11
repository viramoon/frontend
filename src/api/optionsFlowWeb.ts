import { WebRequestError } from './index';
import { privateOptions } from './adminWeb';
import { optionsFlowSnapshot, optionsFlowSse } from './generated/sdk.gen';
import type {
  ErrorBody,
  OptionFlowObservation,
  OptionsFlowSnapshotData,
  ProductPolicy,
} from './generated/types.gen';
import { streamNeedsCheck, streamRetry } from './streamRetry';

type LiveObservation = {
  id: string;
  sequence?: bigint;
  access: ProductPolicy;
  observation: OptionFlowObservation;
};

export const optionFlowWindowSize = 100;

function prependObservation(
  rows: LiveObservation[],
  entry: LiveObservation & { sequence: bigint },
) {
  if (
    rows.some((row) => row.id === entry.id || row.sequence === entry.sequence)
  )
    return rows;
  if (rows.length < optionFlowWindowSize) return [entry, ...rows];

  // Snapshot rows predate every resumed event and have no sequence. Their
  // oldest entry is last. Pushed rows can arrive out of sequence on replay.
  let oldest: LiveObservation = entry;
  for (const row of rows) {
    if (
      row.sequence === undefined ||
      (oldest.sequence !== undefined && row.sequence < oldest.sequence)
    )
      oldest = row;
  }
  if (oldest === entry) return rows;
  return [entry, ...rows.filter((row) => row !== oldest)];
}

export type OptionFlowStatus =
  | 'connecting'
  | 'live'
  | 'reconnecting'
  | 'recovering'
  | 'pending'
  | 'denied'
  | 'unavailable';

export type OptionFlowView = {
  status: OptionFlowStatus;
  rows: LiveObservation[];
};

// The feed has no time filter. Request the producer's bounded retention window
// in full, independent of the browser clock and the W9 history search.
const snapshotWindow = {
  start: '1970-01-01T00:00:00Z',
  end: '9999-12-31T23:59:59Z',
};
const snapshotPath =
  '/api/v1/options/flow/snapshot' satisfies OptionsFlowSnapshotData['url'];

type FeedOutcome = 'closed' | 'reset' | 'pending' | 'refresh';

function isCursor(value: unknown): value is string {
  return typeof value === 'string' && /^[!-~]{1,512}$/.test(value);
}

function parseSequence(value: unknown) {
  if (typeof value !== 'string' || !/^(0|[1-9][0-9]{0,19})$/.test(value))
    return undefined;
  const seq = BigInt(value);
  return seq <= 18_446_744_073_709_551_615n ? seq : undefined;
}

function isDisplayable(policy?: ProductPolicy) {
  return (
    policy?.source === 'ibkr' &&
    policy.product === 'opra' &&
    policy.display_live === true &&
    typeof policy.license === 'string' &&
    policy.license.length > 0
  );
}

function isObservation(item: OptionFlowObservation | undefined, conId: number) {
  const clue = item?.clue;
  const event = clue?.observation;
  return (
    clue?.con_id === conId &&
    clue.status === 'pending_verification' &&
    typeof clue.observed_at === 'string' &&
    typeof clue.rule_version === 'string' &&
    typeof clue.multiplier === 'string' &&
    typeof item?.budget?.phase === 'string' &&
    (event?.kind === 'volume_increase'
      ? typeof event.evidence?.delta_contracts === 'string' &&
        (event.evidence.estimated_premium == null ||
          typeof event.evidence.estimated_premium === 'string')
      : event?.kind === 'quote_widening' &&
        typeof event.evidence?.spread === 'string' &&
        typeof event.evidence.typical_spread === 'string') &&
    (item?.coverage === null ||
      (item?.coverage?.con_id === conId &&
        isDisplayable(item.coverage.access) &&
        Array.isArray(item.coverage.covered) &&
        Array.isArray(item.coverage.uncovered) &&
        Array.isArray(item.coverage.unknown)))
  );
}

const fetchFeed: typeof fetch = async (input, init) => {
  const response = await fetch(input, init);
  if (!response.ok) {
    const body: ErrorBody | undefined = await response
      .json()
      .catch(() => undefined);
    throw new WebRequestError(
      response.status,
      'HTTP ' + response.status,
      body?.error?.code,
    );
  }
  const contentType = response.headers.get('content-type')?.split(';')[0];
  if (
    !response.body ||
    contentType?.trim().toLowerCase() !== 'text/event-stream'
  )
    throw new Error('Invalid option-flow response');

  // W16 validates LF/CRLF and rejects bare CR before forwarding a frame.
  // Remove CR bytes here because the generated SSE reader normalizes each
  // chunk separately, which would turn a split CRLF into two newlines.
  const stream = response.body.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        controller.enqueue(
          chunk.includes(13) ? chunk.filter((byte) => byte !== 13) : chunk,
        );
      },
    }),
    {
      signal:
        input instanceof Request ? input.signal : (init?.signal ?? undefined),
    },
  );
  return new Response(stream);
};

export function watchOptionFlow(
  conId: number,
  update: (view: OptionFlowView) => void,
) {
  const lifetime = new AbortController();
  const { signal } = lifetime;
  let cursor: string | undefined;
  let sequence: bigint | undefined;
  let rows: LiveObservation[] = [];
  let recovering = false;
  let active: { lastActivity: number; refresh(): void } | undefined;
  const retry = streamRetry(
    () => void run(),
    () => {
      if (active && streamNeedsCheck(active.lastActivity)) active.refresh();
    },
  );

  function publish(status: OptionFlowStatus) {
    if (!signal.aborted) update({ status, rows });
  }

  function schedule(status: OptionFlowStatus) {
    if (signal.aborted) return;
    publish(status);
    retry.schedule();
  }

  async function restore() {
    publish('recovering');
    const { data } = await optionsFlowSnapshot({
      ...privateOptions,
      signal,
      query: { con_id: conId, ...snapshotWindow },
    });
    const { snapshot } = data;
    if (
      !isCursor(data.cursor) ||
      snapshot.con_id !== conId ||
      snapshot.next_offset !== null ||
      !isDisplayable(snapshot.access) ||
      !Array.isArray(snapshot.items) ||
      snapshot.items.some((item) => !isObservation(item, conId))
    )
      throw new Error('Invalid option-flow snapshot');
    cursor = data.cursor;
    rows = snapshot.items
      .slice(-optionFlowWindowSize)
      .reverse()
      .map((observation, index) => ({
        id: `snapshot:${index}`,
        access: snapshot.access,
        observation,
      }));
    recovering = false;
    publish('connecting');
  }

  async function connect(): Promise<FeedOutcome> {
    const connection = new AbortController();
    const streamSignal = AbortSignal.any([signal, connection.signal]);
    let live = false;
    const attempt = {
      outcome: 'closed' as FeedOutcome,
      lastActivity: Date.now(),
      refresh() {
        if (connection.signal.aborted) return;
        attempt.outcome = 'refresh';
        connection.abort();
      },
    };
    active = attempt;
    let failure: unknown;
    const { stream } = await optionsFlowSse({
      ...privateOptions,
      signal: streamSignal,
      query: { con_id: conId },
      headers: { Accept: 'text/event-stream', 'Last-Event-ID': cursor },
      fetch: fetchFeed,
      // Retry outside the generator using only a cursor we have applied.
      sseMaxRetryAttempts: 1,
      onSseError: (error) => {
        failure = error;
      },
      onSseEvent: ({ event, id, data }) => {
        if (streamSignal.aborted) return;
        if (!event) {
          if (live && data === undefined) attempt.lastActivity = Date.now();
          return;
        }
        const frame = data as {
          schema_version?: string;
          con_id?: number;
          state?: string;
          snapshot?: string;
          seq?: string;
          access?: ProductPolicy;
          observation?: OptionFlowObservation;
        } | null;
        if (frame?.schema_version !== '1.0')
          throw new Error('Invalid option-flow version');

        if (event === 'status' && frame.con_id === conId && !live) {
          if (frame.state === 'disabled') {
            attempt.outcome = 'pending';
            connection.abort();
            return;
          }
          if (
            frame.state === 'live' &&
            isCursor(id) &&
            (!cursor || cursor === id)
          ) {
            live = true;
            cursor = id;
            attempt.lastActivity = Date.now();
            retry.reset();
            publish('live');
            return;
          }
        }
        if (
          event === 'reset_required' &&
          frame.con_id === conId &&
          frame.snapshot === snapshotPath
        ) {
          attempt.outcome = 'reset';
          connection.abort();
          return;
        }
        const nextSequence = parseSequence(frame.seq);
        if (
          event === 'observation' &&
          live &&
          isCursor(id) &&
          nextSequence !== undefined &&
          frame.access &&
          isDisplayable(frame.access) &&
          frame.observation &&
          isObservation(frame.observation, conId)
        ) {
          attempt.lastActivity = Date.now();
          if (id === cursor) return;
          const nextRows = prependObservation(rows, {
            id: 'event:' + id,
            sequence: nextSequence,
            access: frame.access,
            observation: frame.observation,
          });
          if (nextRows === rows) return;
          rows = nextRows;
          // A late observation can still be displayed without moving the
          // resume position backwards.
          if (sequence === undefined || nextSequence > sequence) {
            cursor = id;
            sequence = nextSequence;
          }
          publish('live');
          return;
        }
        throw new Error('Invalid option-flow frame');
      },
    });
    try {
      let next = await stream.next();
      while (!next.done && !streamSignal.aborted) next = await stream.next();
    } finally {
      connection.abort();
      await stream.return();
    }
    if (
      failure &&
      (attempt.outcome !== 'refresh' || failure instanceof WebRequestError)
    )
      throw failure;
    return attempt.outcome;
  }

  async function run() {
    const restoring = recovering;
    try {
      if (restoring) await restore();
      if (signal.aborted) return;
      const outcome = await connect().finally(() => {
        active = undefined;
      });
      if (signal.aborted) return;
      if (outcome === 'reset') {
        recovering = true;
        cursor = undefined;
        sequence = undefined;
        rows = [];
        if (restoring) schedule('recovering');
        else void run();
      } else if (outcome === 'pending') {
        retry.stop();
        rows = [];
        publish('pending');
      } else if (outcome === 'refresh') {
        publish('connecting');
        void run();
      } else {
        schedule('reconnecting');
      }
    } catch (error) {
      if (signal.aborted) return;
      if (error instanceof WebRequestError) {
        if (error.status === 401 || error.status === 403) {
          retry.stop();
          rows = [];
          publish('denied');
          return;
        }
        if (error.code === 'finance_contract_pending') {
          retry.stop();
          rows = [];
          publish('pending');
          return;
        }
      }
      schedule(
        !recovering && error instanceof TypeError
          ? 'reconnecting'
          : 'unavailable',
      );
    }
  }

  publish('connecting');
  void run();
  return () => {
    retry.stop();
    lifetime.abort();
  };
}
