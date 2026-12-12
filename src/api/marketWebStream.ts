import type { Event, MarketStreamCommand } from './generated/types.gen';
import {
  applyBookEvent,
  waitingForBook,
  type BookEvent,
  type BookState,
} from '../domain/market/orderBook';
import { bookEvent, matches, u64, type Track } from './marketWebModel';
import { streamNeedsCheck, streamRetry } from './streamRetry';

export function openMarketStream({
  track,
  initial,
  onBook,
  onSubscribed,
  onReset,
  onDenied,
  onUnavailable,
}: {
  track: Track;
  initial?: BookEvent;
  onBook: (
    event: BookEvent & { state: Extract<BookState, { kind: 'current' }> },
  ) => void;
  onSubscribed: () => void;
  onReset: () => void;
  onDenied: () => void;
  onUnavailable: () => void;
}) {
  const snapshot =
    track.indexed?.latestSnapshotPosition ?? track.snapshot?.position;
  const baseline = snapshot ? u64(snapshot) - 1n : 0n;
  const durable = u64(track.window.durable);
  // A delta needs a snapshot and continuity proof on the server's replay.
  if (track.indexed && (!snapshot || durable - baseline > 512n))
    return () => {};
  let after = durable - baseline <= 512n ? baseline : durable;
  let state = initial
    ? applyBookEvent(waitingForBook, initial)
    : waitingForBook;
  let stopped = false;
  let socket: WebSocket | undefined;
  let lastActivity = Date.now();
  let checking = false;
  const retry = streamRetry(connect, checkForeground);

  function stop() {
    stopped = true;
    retry.stop();
    socket?.close();
  }

  function reset() {
    stop();
    onReset();
  }

  function checkForeground() {
    if (!socket || checking || !streamNeedsCheck(lastActivity)) return;
    checking = true;
    // Wait for this connection to release its subscription slot before
    // reopening at the same checkpoint. Keep the already applied book.
    socket.close();
  }

  function connect() {
    const url = new URL('/api/v1/stream/market', window.location.origin);
    url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
    const connection = new WebSocket(url);
    let confirmed = false;
    socket = connection;
    lastActivity = Date.now();
    connection.onopen = () => {
      if (stopped || checking || socket !== connection) return;
      const command: MarketStreamCommand = {
        type: 'subscribe',
        ...track.partition,
        after: after.toString(),
      };
      connection.send(JSON.stringify(command));
    };
    connection.onclose = () => {
      if (stopped || socket !== connection) return;
      socket = undefined;
      if (track.indexed) after = baseline;
      if (checking) {
        checking = false;
        connect();
        return;
      }
      state = waitingForBook;
      onUnavailable();
      retry.schedule();
    };
    connection.onmessage = ({ data }) => {
      if (stopped || socket !== connection) return;
      try {
        if (typeof data !== 'string') throw new Error('Unexpected frame');
        const message = JSON.parse(data);
        if (message.type === 'checkpoint') {
          const checkpoint = u64(message.after);
          if (checkpoint < after) throw new Error('Regressed checkpoint');
          after = checkpoint;
          lastActivity = Date.now();
          retry.reset();
          if (!confirmed) {
            confirmed = true;
            onSubscribed();
          }
          return;
        }
        if (message.type === 'error') {
          stop();
          if (message.code === 'authorization_revoked') onDenied();
          else onUnavailable();
          return;
        }
        if (message.type === 'reset' || message.type === 'unsubscribed') {
          reset();
          return;
        }
        const event: Event = message;
        if (!matches(event, track))
          throw new Error('Unexpected market partition');
        const epoch = u64(event.epoch);
        const seq = u64(event.seq);
        const prior = state.kind === 'current' ? state : state.position;
        if (
          prior &&
          (epoch < prior.epoch || (epoch === prior.epoch && seq <= prior.seq))
        )
          return;
        const next = bookEvent(event, state);
        if (!next) return;
        state = applyBookEvent(state, next);
        if (state.kind === 'waiting') reset();
        else {
          lastActivity = Date.now();
          onBook({ ...next, state });
        }
      } catch {
        reset();
      }
    };
  }

  connect();
  return stop;
}
