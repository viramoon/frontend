import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Track } from '../api/marketWebModel';
import { openMarketStream } from '../api/marketWebStream';
import { watchOptionFlow } from '../api/optionsFlowWeb';
import { streamRetry } from '../api/streamRetry';

// Fixed synthetic frames and a simulated clock exercise stream recovery.
const partition = {
  source: 'synthetic',
  product: 'test-equity',
  channel: 'book',
  instrument_id: 'SYNTH.XNAS',
};
const track: Track = {
  kind: 'book',
  partition,
  window: {
    policy: {
      ...partition,
      license: 'synthetic-display',
      display_live: true,
      record_local: true,
      derive_non_display: false,
      backup_personal_drive: false,
    },
    records: [],
    durable: '10',
    observedAt: '2026-01-01T00:00:00Z',
  },
};
const checkpoint = '9007199254740995';

class Socket {
  static opened: Socket[] = [];
  onopen?: () => void;
  onclose?: () => void;
  onmessage?: (event: { data: string }) => void;
  send = vi.fn<(body: string) => void>();
  close = vi.fn<() => void>();

  constructor() {
    Socket.opened.push(this);
  }

  frame(value: unknown) {
    this.onmessage?.({ data: JSON.stringify(value) });
  }
}

function market() {
  const onBook = vi.fn();
  const onUnavailable = vi.fn();
  const onReset = vi.fn();
  const onDenied = vi.fn();
  const stop = openMarketStream({
    track,
    initial: {
      kind: 'snapshot',
      epoch: 1n,
      seq: 1n,
      asOf: track.window.observedAt,
      bids: [],
      asks: [],
    },
    onBook,
    onUnavailable,
    onReset,
    onSubscribed: vi.fn(),
    onDenied,
  });
  stops.push(stop);
  return { stop, onBook, onUnavailable, onReset, onDenied };
}

function feed() {
  const encoder = new TextEncoder();
  let controller: ReadableStreamDefaultController<Uint8Array>;
  const input = new ReadableStream<Uint8Array>({
    start(value) {
      controller = value;
    },
  });
  return {
    response: new Response(input, {
      headers: { 'Content-Type': 'text/event-stream' },
    }),
    send(body: string) {
      controller.enqueue(encoder.encode(body));
    },
    close() {
      controller.close();
    },
  };
}

const cursor = 'synthetic+/applied=opaque';
const live = (id: string) =>
  `event: status\nid: ${id}\ndata: {"schema_version":"1.0","con_id":123,"state":"live"}\n\n`;
const observation = `event: observation\nid: ${cursor}\ndata: ${JSON.stringify({
  schema_version: '1.0',
  seq: '9007199254740993',
  access: {
    source: 'ibkr',
    product: 'opra',
    display_live: true,
    license: 'fixture.synthetic',
  },
  observation: {
    clue: {
      con_id: 123,
      generation: '1',
      cohort: {
        underlying_con_id: 1,
        expiry: '2026-02-20',
        session_segment: 0,
      },
      status: 'pending_verification',
      observed_at: '2026-01-01T00:00:00Z',
      rule_version: 'synthetic',
      multiplier: '100',
      observation: {
        kind: 'volume_increase',
        evidence: { delta_contracts: '9007199254740993' },
      },
    },
    budget: { phase: 'online' },
    coverage: null,
  },
})}\n\n`;

function options() {
  const feeds = [feed(), feed()];
  let count = 0;
  const fetch = vi.fn<(request: Request) => Promise<Response>>(
    async () => feeds[count++].response,
  );
  vi.stubGlobal('fetch', fetch);
  const update = vi.fn<Parameters<typeof watchOptionFlow>[1]>();
  stops.push(watchOptionFlow(123, update));
  return { feeds, fetch, update };
}

const stops: (() => void)[] = [];
let visibility: DocumentVisibilityState;

function show(state: DocumentVisibilityState) {
  visibility = state;
  document.dispatchEvent(new Event('visibilitychange'));
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(Math, 'random').mockReturnValue(0.5);
  visibility = 'visible';
  vi.spyOn(document, 'visibilityState', 'get').mockImplementation(
    () => visibility,
  );
  Socket.opened = [];
  vi.stubGlobal('WebSocket', Socket);
});

afterEach(() => {
  for (const stop of stops.splice(0)) stop();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('recovers after socket construction fails and cancels a pending send retry on stop', () => {
  vi.stubGlobal(
    'WebSocket',
    class {
      constructor() {
        throw new Error('synthetic transport unavailable');
      }
    },
  );
  const { stop, onUnavailable } = market();
  expect(onUnavailable).toHaveBeenCalledTimes(1);
  vi.stubGlobal('WebSocket', Socket);
  vi.advanceTimersByTime(500);
  const [first] = Socket.opened;
  first.send.mockImplementationOnce(() => {
    throw new Error('synthetic send failure');
  });
  first.onopen?.();
  expect(first.close).toHaveBeenCalledTimes(1);
  expect(onUnavailable).toHaveBeenCalledTimes(2);
  stop();
  vi.advanceTimersByTime(60_000);
  show('hidden');
  show('visible');
  expect(Socket.opened).toHaveLength(1);
});

it.each(['invalid_subscription', 'product_unavailable'])(
  'does not keep retrying %s',
  (code) => {
    const { onUnavailable } = market();
    Socket.opened[0].frame({ type: 'error', code });
    vi.advanceTimersByTime(60_000);
    expect(onUnavailable).toHaveBeenCalledTimes(1);
    expect(Socket.opened).toHaveLength(1);
  },
);

it.each(['finance_unavailable', 'subscription_quota_exceeded'])(
  'retries %s once from the last confirmed cursor and ignores the abandoned socket',
  (code) => {
    const { onUnavailable, onReset, onDenied } = market();
    const [first] = Socket.opened;
    first.frame({ type: 'checkpoint', after: checkpoint });
    first.frame({ type: 'error', code });
    expect(first.close).toHaveBeenCalledTimes(1);
    expect(onUnavailable).toHaveBeenCalledTimes(1);
    first.frame({ type: 'reset' });
    first.onclose?.();
    vi.advanceTimersByTime(499);
    expect(Socket.opened).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(Socket.opened).toHaveLength(2);
    const second = Socket.opened[1];
    second.onopen?.();
    expect(second.send).toHaveBeenCalledExactlyOnceWith(
      JSON.stringify({ type: 'subscribe', ...partition, after: checkpoint }),
    );
    second.frame({ type: 'error', code: 'authorization_revoked' });
    second.onclose?.();
    vi.advanceTimersByTime(60_000);
    expect(Socket.opened).toHaveLength(2);
    expect(onDenied).toHaveBeenCalledTimes(1);
    expect(onUnavailable).toHaveBeenCalledTimes(1);
    expect(onReset).not.toHaveBeenCalled();
  },
);

it('discards an invalid socket snapshot instead of selecting a false best level', () => {
  const { onReset, onBook } = market();
  const [socket] = Socket.opened;
  socket.frame({
    ...partition,
    venue: 'XNAS',
    schema_version: '1.0',
    license: 'synthetic-display',
    kind: 'snapshot',
    epoch: '1',
    seq: '2',
    receive_ts: '1767225600001000000',
    payload: {
      bids: [
        { price: '4.00', quantity: '2' },
        { price: '4.01', quantity: '3' },
      ],
      asks: [],
    },
  });
  expect(socket.close).toHaveBeenCalledTimes(1);
  expect(onBook).not.toHaveBeenCalled();
  expect(onReset).toHaveBeenCalledTimes(1);
});

it('allows an initial replay prefix but clears a subsequent sequence regression', () => {
  const { onReset, onBook } = market();
  const [socket] = Socket.opened;
  const message = {
    ...partition,
    venue: 'XNAS',
    schema_version: '1.0',
    license: 'synthetic-display',
    kind: 'delta',
    epoch: '1',
    receive_ts: '1767225600001000000',
    payload: { updates: [{ price: '1.00', quantity: '2', side: 'bid' }] },
  };
  socket.frame({ ...message, seq: '1' });
  expect(onReset).not.toHaveBeenCalled();
  socket.frame({ ...message, seq: '2' });
  expect(onBook).toHaveBeenCalledTimes(1);
  socket.frame({ ...message, seq: '1' });
  expect(onReset).toHaveBeenCalledTimes(1);
  expect(socket.close).toHaveBeenCalledTimes(1);
});

it('samples the full retry interval and maintains the 15-second exponential cap', () => {
  const reconnect = vi.fn();
  const timers = streamRetry(reconnect, vi.fn());
  stops.push(timers.stop);

  vi.mocked(Math.random).mockReturnValueOnce(0);
  timers.schedule();
  vi.advanceTimersByTime(0);
  expect(reconnect).toHaveBeenCalledTimes(1);

  for (const [index, cap] of [2000, 4000, 8000, 15_000, 15_000].entries()) {
    const elapsed = cap * 0.9;
    vi.mocked(Math.random).mockReturnValueOnce(0.9);
    timers.schedule();
    vi.advanceTimersByTime(elapsed - 1);
    expect(reconnect).toHaveBeenCalledTimes(index + 1);
    vi.advanceTimersByTime(1);
    expect(reconnect).toHaveBeenCalledTimes(index + 2);
  }

  timers.reset();
  timers.schedule();
  vi.advanceTimersByTime(499);
  expect(reconnect).toHaveBeenCalledTimes(6);
  vi.advanceTimersByTime(1);
  expect(reconnect).toHaveBeenCalledTimes(7);
});

it('slows an already queued market retry when hidden, then resumes the exact checkpoint on return', () => {
  const { stop, onUnavailable } = market();
  const [first] = Socket.opened;
  first.frame({ type: 'checkpoint', after: checkpoint });
  first.onclose?.();
  vi.advanceTimersByTime(100);
  show('hidden');
  vi.advanceTimersByTime(1800);
  expect(Socket.opened).toHaveLength(1);
  expect(onUnavailable).toHaveBeenCalledTimes(1);

  show('visible');
  const second = Socket.opened[1];
  second.onopen?.();
  expect(second.send).toHaveBeenCalledExactlyOnceWith(
    JSON.stringify({ type: 'subscribe', ...partition, after: checkpoint }),
  );
  document.dispatchEvent(new Event('visibilitychange'));
  stop();
  show('hidden');
  show('visible');
  vi.advanceTimersByTime(15_000);
  expect(Socket.opened).toHaveLength(2);
});

it('rechecks a quiet market connection and retains its validated book while resuming', () => {
  const { onBook, onReset, onUnavailable } = market();
  const [first] = Socket.opened;
  first.frame({ type: 'checkpoint', after: checkpoint });
  show('hidden');
  vi.advanceTimersByTime(29_999);
  show('visible');
  expect(first.close).not.toHaveBeenCalled();

  show('hidden');
  vi.advanceTimersByTime(1);
  show('visible');
  expect(first.close).toHaveBeenCalledTimes(1);
  expect(Socket.opened).toHaveLength(1);
  first.onclose?.();
  const second = Socket.opened[1];
  second.onopen?.();
  expect(second.send).toHaveBeenCalledExactlyOnceWith(
    JSON.stringify({ type: 'subscribe', ...partition, after: checkpoint }),
  );
  second.frame({ type: 'checkpoint', after: checkpoint });
  second.frame({
    ...partition,
    venue: 'XNAS',
    schema_version: '1.0',
    license: 'synthetic-display',
    kind: 'delta',
    epoch: '1',
    seq: '2',
    receive_ts: '1767225600001000000',
    payload: { updates: [] },
  });
  expect(onBook).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ kind: 'delta', seq: 2n }),
  );
  expect(onReset).not.toHaveBeenCalled();
  expect(onUnavailable).not.toHaveBeenCalled();
});

it('slows a failed option feed in the background and resumes as soon as it is visible', async () => {
  show('hidden');
  const { feeds, fetch, update } = options();
  await vi.advanceTimersByTimeAsync(0);
  feeds[0].send(live('synthetic-base') + observation);
  await vi.advanceTimersByTimeAsync(0);
  feeds[0].close();
  await vi.advanceTimersByTimeAsync(1999);
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(update).toHaveBeenLastCalledWith({
    status: 'reconnecting',
    rows: [expect.objectContaining({ id: `event:${cursor}` })],
  });

  show('visible');
  await vi.advanceTimersByTimeAsync(0);
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(fetch.mock.calls[1][0].headers.get('Last-Event-ID')).toBe(cursor);
  feeds[1].send(live(cursor));
  await vi.advanceTimersByTimeAsync(0);
  expect(update).toHaveBeenLastCalledWith({
    status: 'live',
    rows: [expect.objectContaining({ id: `event:${cursor}` })],
  });
});

it('uses verified option keepalives for freshness, then refreshes a quiet feed with its applied cursor', async () => {
  const { feeds, fetch, update } = options();
  await vi.advanceTimersByTimeAsync(0);
  feeds[0].send(live('synthetic-base') + observation);
  await vi.advanceTimersByTimeAsync(0);
  show('hidden');
  await vi.advanceTimersByTimeAsync(20_000);
  feeds[0].send(': keepalive\r\n\r\n');
  await vi.advanceTimersByTimeAsync(20_000);
  show('visible');
  await vi.advanceTimersByTimeAsync(0);
  expect(fetch).toHaveBeenCalledTimes(1);

  show('hidden');
  await vi.advanceTimersByTimeAsync(10_000);
  show('visible');
  await vi.advanceTimersByTimeAsync(0);
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(fetch.mock.calls[0][0].signal.aborted).toBe(true);
  expect(fetch.mock.calls[1][0].headers.get('Last-Event-ID')).toBe(cursor);
  expect(update).toHaveBeenLastCalledWith({
    status: 'connecting',
    rows: [expect.objectContaining({ id: `event:${cursor}` })],
  });
});

it('resumes an idle foreground option feed after three missed heartbeats and releases its timer', async () => {
  const { feeds, fetch, update } = options();
  await vi.advanceTimersByTimeAsync(0);
  feeds[0].send(live('base') + observation);
  await vi.advanceTimersByTimeAsync(20_000);
  feeds[0].send(': keepalive\n\n');
  await vi.advanceTimersByTimeAsync(44_999);
  expect(fetch).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(1);
  expect(fetch.mock.calls[0][0].signal.aborted).toBe(true);
  expect(update).toHaveBeenLastCalledWith({
    status: 'reconnecting',
    rows: [expect.objectContaining({ id: `event:${cursor}` })],
  });
  await vi.advanceTimersByTimeAsync(500);
  expect(fetch.mock.calls[1][0].headers.get('Last-Event-ID')).toBe(cursor);
  stops.pop()!();
  await vi.advanceTimersByTimeAsync(90_000);
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(vi.getTimerCount()).toBe(0);
});

it('does not advance the resume position past a conflicting publication', async () => {
  const { feeds, fetch, update } = options();
  await vi.advanceTimersByTimeAsync(0);
  feeds[0].send(live('base') + observation);
  await vi.advanceTimersByTimeAsync(0);
  const conflict = observation.replace(cursor, 'changed-id');
  const later = observation
    .replace(cursor, 'next')
    .replace('"seq":"9007199254740993"', '"seq":"9007199254740994"');
  feeds[0].send(conflict + later);
  await vi.advanceTimersByTimeAsync(0);
  expect(update).toHaveBeenLastCalledWith({
    status: 'unavailable',
    rows: [expect.objectContaining({ id: `event:${cursor}` })],
  });
  await vi.advanceTimersByTimeAsync(500);
  expect(fetch.mock.calls[1][0].headers.get('Last-Event-ID')).toBe(cursor);
});

it('aborts and retries a stalled recovery snapshot without reusing the old feed', async () => {
  const first = feed();
  const fetch = vi
    .fn<(request: Request) => Promise<Response>>()
    .mockResolvedValueOnce(first.response)
    .mockImplementation(
      (request) =>
        new Promise((_, reject) => {
          request.signal.addEventListener(
            'abort',
            () => reject(request.signal.reason),
            { once: true },
          );
        }),
    );
  vi.stubGlobal('fetch', fetch);
  const update = vi.fn<Parameters<typeof watchOptionFlow>[1]>();
  stops.push(watchOptionFlow(123, update));
  await vi.advanceTimersByTimeAsync(0);
  first.send(
    'event: reset_required\ndata: {"schema_version":"1.0","con_id":123,"reason":"cursor_unavailable","snapshot":"/api/v1/options/flow/snapshot"}\n\n',
  );
  await vi.advanceTimersByTimeAsync(0);
  expect(new URL(fetch.mock.calls[1][0].url).pathname).toBe(
    '/api/v1/options/flow/snapshot',
  );
  await vi.advanceTimersByTimeAsync(45_000);
  expect(fetch.mock.calls[1][0].signal.aborted).toBe(true);
  expect(update).toHaveBeenLastCalledWith({ status: 'unavailable', rows: [] });
  await vi.advanceTimersByTimeAsync(500);
  expect(fetch.mock.calls[2][0].url).toEqual(fetch.mock.calls[1][0].url);
});

it('clears restricted rows without waiting for an authorization error body to complete', async () => {
  const first = feed();
  const cancel = vi.fn();
  const denied = new Response(new ReadableStream({ cancel }), { status: 403 });
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(first.response)
    .mockResolvedValueOnce(denied);
  vi.stubGlobal('fetch', fetch);
  const update = vi.fn<Parameters<typeof watchOptionFlow>[1]>();
  stops.push(watchOptionFlow(123, update));
  await vi.advanceTimersByTimeAsync(0);
  first.send(live('base') + observation);
  await vi.advanceTimersByTimeAsync(0);
  first.close();
  await vi.advanceTimersByTimeAsync(500);
  expect(update).toHaveBeenLastCalledWith({ status: 'denied', rows: [] });
  expect(cancel).toHaveBeenCalledOnce();
  await vi.advanceTimersByTimeAsync(60_000);
  expect(fetch).toHaveBeenCalledTimes(2);
});

it('releases invalid successful response bodies before another option feed attempt', async () => {
  const cancel = vi.fn();
  const response = new Response(new ReadableStream({ cancel }), {
    headers: { 'Content-Type': 'text/html' },
  });
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response));
  const update = vi.fn<Parameters<typeof watchOptionFlow>[1]>();
  stops.push(watchOptionFlow(123, update));
  await vi.advanceTimersByTimeAsync(0);
  expect(update).toHaveBeenLastCalledWith({ status: 'unavailable', rows: [] });
  expect(cancel).toHaveBeenCalledOnce();
});

it.each([
  ['missing expiry', '"expiry":"2026-02-20"', '"expiry":null'],
  [
    'invalid generation',
    '"generation":"1"',
    '"generation":"18446744073709551616"',
  ],
  [
    'invalid evidence',
    '"delta_contracts":"9007199254740993"',
    '"delta_contracts":"1e2"',
  ],
  ['invalid time', '2026-01-01T00:00:00Z', 'not-a-time'],
  [
    'unsafe coverage',
    '"coverage":null',
    '"coverage":{"con_id":123,"covered":[],"uncovered":[null],"unknown":[],"access":{"source":"ibkr","product":"opra","display_live":true,"license":"synthetic"}}',
  ],
])('does not apply an observation with %s', async (_, original, invalid) => {
  const { feeds, fetch, update } = options();
  await vi.advanceTimersByTimeAsync(0);
  const bad = observation.replace(original, invalid);
  expect(bad).not.toBe(observation);
  feeds[0].send(live('base') + bad);
  await vi.advanceTimersByTimeAsync(0);
  expect(update).toHaveBeenLastCalledWith({ status: 'unavailable', rows: [] });
  await vi.advanceTimersByTimeAsync(500);
  expect(fetch.mock.calls[1][0].headers.get('Last-Event-ID')).toBe('base');
});

it('does not accept different evidence for a previously applied publication', async () => {
  const { feeds, fetch, update } = options();
  await vi.advanceTimersByTimeAsync(0);
  feeds[0].send(live('base') + observation);
  await vi.advanceTimersByTimeAsync(0);
  feeds[0].send(
    observation.replace(
      '"delta_contracts":"9007199254740993"',
      '"delta_contracts":"25"',
    ),
  );
  await vi.advanceTimersByTimeAsync(0);
  expect(update).toHaveBeenLastCalledWith({
    status: 'unavailable',
    rows: [expect.objectContaining({ id: `event:${cursor}` })],
  });
  await vi.advanceTimersByTimeAsync(500);
  expect(fetch.mock.calls[1][0].headers.get('Last-Event-ID')).toBe(cursor);
});

it('immediately withdraws live observations when display permission is revoked', async () => {
  const { feeds, fetch, update } = options();
  await vi.advanceTimersByTimeAsync(0);
  feeds[0].send(live('base') + observation);
  await vi.advanceTimersByTimeAsync(0);
  feeds[0].send(
    observation.replace('"display_live":true', '"display_live":false'),
  );
  await vi.advanceTimersByTimeAsync(0);
  expect(update).toHaveBeenLastCalledWith({ status: 'denied', rows: [] });
  expect(fetch.mock.calls[0][0].signal.aborted).toBe(true);
  await vi.advanceTimersByTimeAsync(60_000);
  expect(fetch).toHaveBeenCalledTimes(1);
});
