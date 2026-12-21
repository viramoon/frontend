import { replaceEqualDeep } from '@tanstack/react-query';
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
// F16 sends a keepalive every 15 s. Match the W16 upstream idle deadline.
const feedIdleMs = 45_000;

function insertObservation(
  rows: LiveObservation[],
  entry: LiveObservation & { sequence: bigint },
) {
  const existing = rows.find(
    (row) => row.id === entry.id || row.sequence === entry.sequence,
  );
  if (existing) {
    // A replay is harmless only when both identifiers and its evidence agree.
    if (replaceEqualDeep(existing, entry) !== existing)
      throw new Error('Inconsistent option-flow publication');
    return rows;
  }
  // Snapshot rows predate every resumed event and have no sequence.
  const older = rows.findIndex(
    (row) => row.sequence === undefined || row.sequence < entry.sequence,
  );
  const position = older === -1 ? rows.length : older;
  if (position === optionFlowWindowSize) return rows;
  return [
    ...rows.slice(0, position),
    entry,
    ...rows.slice(position, optionFlowWindowSize - 1),
  ];
}

type SnapshotPhase = 'recovering' | 'retryingSnapshot';

export type OptionFlowStatus =
  | 'connecting'
  | 'live'
  | 'reconnecting'
  | SnapshotPhase
  | 'snapshotRestored'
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

class DisplayDenied extends Error {}

function checkDisplay(policy?: ProductPolicy) {
  if (policy?.display_live === false) throw new DisplayDenied();
  return (
    policy?.source === 'ibkr' &&
    policy.product === 'opra' &&
    policy.display_live === true &&
    typeof policy.license === 'string' &&
    policy.license.length > 0
  );
}

function validDate(value: unknown) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value))
    return false;
  const date = new Date(value);
  return (
    Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value
  );
}

function validTime(value: unknown) {
  return (
    typeof value === 'string' &&
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(
      value,
    ) &&
    validDate(value.slice(0, 10)) &&
    Number.isFinite(Date.parse(value))
  );
}

function validIntervals(intervals: unknown) {
  return (
    Array.isArray(intervals) &&
    intervals.every(
      (interval) => validTime(interval?.start) && validTime(interval?.end),
    )
  );
}

function decimalText(value: unknown) {
  return (
    typeof value === 'string' &&
    /^-?(?:0|[1-9]\d*)(?:\.\d+)?$/.test(value) &&
    value.replace(/[-.]/g, '').length <= 28
  );
}

// Check the fields rendered by both the row and its expandable evidence
// before publishing the observation or acknowledging its cursor.
function isObservation(item: OptionFlowObservation | undefined, conId: number) {
  const clue = item?.clue;
  const event = clue?.observation;
  return (
    clue?.con_id === conId &&
    clue.status === 'pending_verification' &&
    validTime(clue.observed_at) &&
    validDate(clue.cohort?.expiry) &&
    parseSequence(clue.generation) !== undefined &&
    typeof clue.rule_version === 'string' &&
    decimalText(clue.multiplier) &&
    typeof item?.budget?.phase === 'string' &&
    (event?.kind === 'volume_increase'
      ? decimalText(event.evidence?.delta_contracts) &&
        (event.evidence.estimated_premium == null ||
          decimalText(event.evidence.estimated_premium))
      : event?.kind === 'quote_widening' &&
        decimalText(event.evidence?.spread) &&
        decimalText(event.evidence.typical_spread)) &&
    (item?.coverage === null ||
      (item?.coverage?.con_id === conId &&
        checkDisplay(item.coverage.access) &&
        validIntervals(item.coverage.covered) &&
        validIntervals(item.coverage.uncovered) &&
        validIntervals(item.coverage.unknown)))
  );
}

const fetchAuthorized: typeof fetch = async (input, init) => {
  const response = await privateOptions.fetch(input, init);
  if (response.status !== 401 && response.status !== 403) return response;
  // Revoke display rights on receipt of the status, even if the peer never
  // finishes its error body. Preserve the status for the generated REST client.
  void response.body?.cancel().catch(() => {});
  return new Response(null, { status: response.status });
};

const fetchFeed: typeof fetch = async (input, init) => {
  const response = await fetchAuthorized(input, init);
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
  ) {
    void response.body?.cancel().catch(() => {});
    throw new Error('Invalid option-flow response');
  }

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
  let recovery: SnapshotPhase | undefined;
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

  async function restore(phase: SnapshotPhase) {
    publish(phase);
    const deadline = new AbortController();
    const timer = setTimeout(() => deadline.abort(), feedIdleMs);
    const { data } = await optionsFlowSnapshot({
      ...privateOptions,
      fetch: fetchAuthorized,
      signal: AbortSignal.any([signal, deadline.signal]),
      query: { con_id: conId, ...snapshotWindow },
    }).finally(() => clearTimeout(timer));
    const { snapshot } = data;
    if (
      !isCursor(data.cursor) ||
      snapshot.con_id !== conId ||
      Date.parse(snapshot.start) !== Date.parse(snapshotWindow.start) ||
      Date.parse(snapshot.end) !== Date.parse(snapshotWindow.end) ||
      snapshot.next_offset !== null ||
      !checkDisplay(snapshot.access) ||
      !Array.isArray(snapshot.items) ||
      snapshot.items.some((item) => !isObservation(item, conId))
    )
      throw new Error('Invalid option-flow snapshot');
    cursor = data.cursor;
    rows = snapshot.items
      .slice(-optionFlowWindowSize)
      .reverse()
      .map((observation, index) => ({
        id: `snapshot:${data.cursor}:${index}`,
        access: snapshot.access,
        observation,
      }));
    recovery = undefined;
    // A validated snapshot is usable, but only an acknowledged cursor confirms a live feed.
    publish(phase === 'retryingSnapshot' ? 'snapshotRestored' : 'connecting');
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
    // A TCP connection can remain open indefinitely after a proxy stops
    // forwarding bytes. Use one timer per attempt, not one timer per frame.
    let idle = false;
    function checkActivity() {
      const elapsed = Date.now() - attempt.lastActivity;
      if (elapsed >= 0 && elapsed < feedIdleMs) {
        timer = setTimeout(checkActivity, feedIdleMs - elapsed);
      } else {
        idle = true;
        connection.abort();
      }
    }
    let timer = setTimeout(checkActivity, feedIdleMs);
    let failure: unknown;
    try {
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
            checkDisplay(frame.access) &&
            frame.observation &&
            isObservation(frame.observation, conId)
          ) {
            attempt.lastActivity = Date.now();
            // A status or recovery snapshot can establish a starting cursor
            // before the first live sequence is known.
            if (id === cursor && sequence === undefined) return;
            const nextRows = insertObservation(rows, {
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
        await stream.return();
      }
    } finally {
      clearTimeout(timer);
      connection.abort();
    }
    if (idle) return 'closed';
    if (
      failure &&
      (attempt.outcome !== 'refresh' || failure instanceof WebRequestError)
    )
      throw failure;
    return attempt.outcome;
  }

  async function run() {
    const restoring = recovery;
    try {
      if (restoring) await restore(restoring);
      if (signal.aborted) return;
      const outcome = await connect().finally(() => {
        active = undefined;
      });
      if (signal.aborted) return;
      if (outcome === 'reset') {
        recovery = 'recovering';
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
      if (
        error instanceof DisplayDenied ||
        (error instanceof WebRequestError &&
          (error.status === 401 || error.status === 403))
      ) {
        retry.stop();
        rows = [];
        publish('denied');
        return;
      }
      if (
        error instanceof WebRequestError &&
        error.code === 'finance_contract_pending'
      ) {
        retry.stop();
        rows = [];
        publish('pending');
        return;
      }
      // A zero-delay retry can start before React renders the previous failure.
      // The warning remains valid until a replacement snapshot passes validation.
      if (recovery) recovery = 'retryingSnapshot';
      schedule(
        !recovery && error instanceof TypeError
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
