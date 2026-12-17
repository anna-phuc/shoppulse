# @shoppulse/realtime-client

Framework-free TypeScript client for ShopPulse realtime events over Socket.IO (D-105). Admin wraps it
in a Redux middleware, Customer in a React Context. One `RealtimeClient` owns one socket for its
whole life.

This README describes the behaviour pinned by the tests in `test/` and by `docs/DECISIONS.md`
(D-050, D-051, D-052), not how it is implemented.

## Receive path: reconnect → sync → flush

```text
 connection lost (network, server restart, browser `offline`, simulateOffline)
   │
   ▼
 reconnect with the CURRENT token (getToken())
   │
   ├─ server rejects it (UNAUTHORIZED at handshake, or `io server disconnect`)
   │     └─► refreshToken()
   │           true          → reconnect with the new token
   │           false / throw → onAuthFailed(), status `offline`, session stopped
   │           'unavailable' → status `offline`, NOT logged out; retried on `online` or connect()
   ▼
 connected
   │
   ├─ first connection of this session (after create, disconnect() or a failed refresh)
   │     └─► no sync:since
   │
   └─ any later connection, or tab visible again after being hidden for more than 30 s
         └─► emit sync:since { lastSeq }
               │   meanwhile: new live events are HELD; lastSeq does not move
               ▼
             ack
               ├─ { events }          → merge with held events, sort by seq, drop duplicates
               ├─ { resync: true }    → onResyncRequired(), then the held events
               ├─ error / ack timeout → onResyncRequired(), then the held events
               └─ connection lost     → keep held events, ask again on the next connection
                     │
                     ▼
 batcher: one flush per batchWindowMs; chat:* events flush the buffer immediately
   │
   ▼
 on() handlers, one call per event in seq order, then onBatch() callbacks with the whole batch
```

Live events go through the same path: an event with `seq <= lastSeq` is dropped as a duplicate,
otherwise `lastSeq` moves to its `seq` and the event enters the batcher (unless a sync is pending,
in which case it is held as shown above).

## Options

| Option               | Default                          | Meaning                                                                                                             |
| -------------------- | -------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| `url`                | required                         | Socket.IO server URL.                                                                                               |
| `getToken`           | required                         | Returns the latest access token; read on every handshake.                                                           |
| `refreshToken`       | required                         | Called when the server rejects the token. Returns `true \| false \| 'unavailable'` (see below).                     |
| `onAuthFailed`       | required                         | The session is over (refresh returned `false` or threw): log out.                                                   |
| `reconnection`       | 1 000 ms → 30 000 ms, jitter 0.5 | Socket.IO backoff (`delayMs`, `maxDelayMs`, `randomization`).                                                       |
| `ackTimeoutMs`       | `LIMITS.ACK_TIMEOUT_MS` (5 000)  | How long `emitWithAck` (and `sync:since`) waits for an ack.                                                         |
| `stableConnectionMs` | 5 000                            | A connection held this long resets the auth-failure counter (D-051).                                                |
| `onListenerError`    | `console.error`                  | Receives errors thrown by `onStatusChange`, `on`, `onBatch`, `onResyncRequired`, `onAuthFailed` and `refreshToken`. |
| `batchWindowMs`      | `LIMITS.BATCH_WINDOW_MS` (250)   | Batch window; `0` delivers every event immediately.                                                                 |
| `enableDemoTools`    | `false`                          | Allows `simulateOffline()` even when `NODE_ENV === 'production'`.                                                   |

`refreshToken` results (D-051):

- `true`: a new token is available; the client reconnects and the handshake reads it from `getToken()`.
- `false` (or the promise rejects, or `refreshToken` throws synchronously): the session is over →
  `onAuthFailed()`, status `offline`. The error itself is passed to `onListenerError`; it is never
  treated as `'unavailable'` (classifying network errors is the app wrapper's job). Two refresh
  rounds in a row without a stable connection end the same way.
- `'unavailable'`: no usable answer (network error, 5xx). Status `offline`, `onAuthFailed()` is
  **not** called and the round is not counted. The browser `online` event or `connect()` retries: the
  client connects with the token it has and refreshes again only if the server rejects it. Repeated
  `'unavailable'` never logs the user out.

## Usage

```ts
import { LIMITS } from '@shoppulse/shared-types';
import { RealtimeClient } from '@shoppulse/realtime-client';

const client = new RealtimeClient({
  url: process.env.NEXT_PUBLIC_SOCKET_URL!,
  getToken: () => auth.accessToken,
  refreshToken: refreshSession, // Promise<true | false | 'unavailable'>
  onAuthFailed: logout,
  batchWindowMs: LIMITS.BATCH_WINDOW_MS,
});

// Customer: one handler per event, payload type inferred from the event name.
const off = client.on('order:updated', ({ seq, payload: order }) => {
  updateOrder(order);
});

// Admin: one callback per flush, events in seq order.
client.onBatch((events) => {
  store.dispatch(socketActions.eventsReceived(events));
});

// sync:since could not fill the gap: reload from REST.
client.onResyncRequired(() => {
  store.dispatch(api.util.invalidateTags(['Order', 'Kpi']));
});

client.connect();

// Settings switch "Batch events" (T16) and the T21 measurement: the current buffer is flushed first.
client.setBatchWindow(enabled ? LIMITS.BATCH_WINDOW_MS : 0);

// Demo button (T16): drop the connection for 10 s, then reconnect and sync like a real outage.
// Returns false (and does nothing) when not connected, or in production without enableDemoTools.
const started = client.simulateOffline(10_000);

off();
client.disconnect();
```

`client.status` is `idle | connecting | connected | reconnecting | offline`; `client.lastSeq` is the
highest `seq` accepted into the batcher so far (`0` at the start of a session). It moves when an
event enters the batcher, before the window flushes it to handlers, and never while the event is
held during a sync.

## Network and lifecycle

- Browser `offline` closes the socket and sets status `offline` at once, without waiting for a ping
  timeout. `online` reconnects immediately (backoff reset) and runs `sync:since`. Handlers registered
  with `on()`/`onBatch()` and `lastSeq` survive this.
- `online` only reconnects if the client went `offline` because of the browser or a refresh
  `'unavailable'`. It does nothing after `disconnect()` or after `onAuthFailed()`; `offline` while
  `idle` changes nothing.
- `online` sets status `connecting` until the handshake is accepted. While the browser is still
  offline, a refresh that returns `true` does not reconnect; the next `online` does. If `online`
  arrives while a refresh is still pending, it opens no handshake (the current token is the old
  one): the refresh result decides (`true` → one handshake with the new token, `'unavailable'` →
  `offline` again, `false` → `onAuthFailed()`).
- The tab-visible sync only runs while `connected` and when no `sync:since` is already pending;
  otherwise the next reconnect (or the pending sync) covers it.
- `simulateOffline(ms)` drops the connection (status `reconnecting`) and reconnects after `ms`.
  `disconnect()` during that time cancels the reconnect. A browser `offline` during that time also
  cancels it; `online` then reconnects.
- Stopping (`disconnect()`, or a refresh that returns `false`) resets `lastSeq` to `0` and drops the
  pending batch and any held events, so the next session (possibly another user) never receives
  leftovers and its first connection does not send `sync:since`. A callback that calls
  `disconnect()` during a flush also ends that flush: the rest of the batch is not delivered.
- A callback that throws (`on`, `onBatch`, `onResyncRequired`, `onStatusChange`) is reported to
  `onListenerError`; the other callbacks, the rest of the batch and later batches still run. An
  `onAuthFailed` that throws is reported the same way; the client has already stopped (`offline`)
  and a later `connect()` works.
- The module never touches `window` at import time, so it can be imported during SSR. The
  `window` (`offline`/`online`) and `document` (`visibilitychange`) listeners are added by
  `connect()` only when running in a browser and removed on every stop path.

## Throttle window, not debounce

The batcher starts a window when the first event enters an empty buffer and flushes the whole buffer
when the window ends. Events arriving later do **not** push the flush back. Under a steady stream
(one event every 50 ms, window 250 ms) the UI updates every 250 ms. A debounce would wait for a
250 ms pause, so a busy stream (for example the simulator's burst mode) would update nothing until
the stream stops. `chat:*` events bypass the window: they flush the buffer, in order, together with
the chat event.

The batcher is exported on its own as `createBatcher({ windowMs, flush, immediate? })`, returning
`{ push, setWindowMs, clear }`. `setWindowMs` flushes the current buffer before applying the new
window; `clear()` drops the buffer and cancels the pending window without flushing (the client calls
it on every stop path).

## Why new events are held during sync

`sync:since` returns the events missed while disconnected, which are older than events that arrive
live right after reconnecting. Delivering live events first would apply newer data, then older data
on top of it. They would also advance `lastSeq`, so the older replayed events would then be dropped
as duplicates, and if the sync failed the next `sync:since` would start after the gap. Holding live
events until the sync answers, then merging both lists by `seq`, keeps one order for every consumer.
It also means a live event that was also in the sync result is delivered once, and ephemeral events
(`kpi:tick`, D-027), which are never replayed, are not lost.
