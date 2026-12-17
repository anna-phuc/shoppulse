/**
 * Chờ theo sự kiện, không theo thời gian (CLAUDE.md). Timeout ở đây chỉ để test lỗi fail nhanh
 * thay vì treo, không phải một phần của logic.
 *
 * Giữ tham chiếu tới timer THẬT lúc module nạp: test ack bật `vi.useFakeTimers()`, và timeout
 * an toàn vẫn phải chạy bằng đồng hồ thật.
 */
import type { Socket } from 'socket.io-client';

import type { RealtimeClient, ConnectionStatus } from '../../src';

const realSetTimeout = globalThis.setTimeout.bind(globalThis);
const realClearTimeout = globalThis.clearTimeout.bind(globalThis);

/** Thời gian chờ tối đa cho một điều kiện chắc chắn phải xảy ra. */
export const WAIT_MS = 3000;

export function withTimeout<T>(promise: Promise<T>, label: string, ms = WAIT_MS): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = realSetTimeout(() => {
      reject(new Error(`quá ${String(ms)}ms mà chưa thấy: ${label}`));
    }, ms);
    promise.then(
      (value) => {
        realClearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        realClearTimeout(timer);
        reject(error instanceof Error ? error : new Error(String(error)));
      },
    );
  });
}

/**
 * Ngủ bằng đồng hồ thật. CHỈ dùng cho "khoảng lặng": chứng minh một việc KHÔNG xảy ra trong
 * khoảng đủ cho vài lần reconnect (xem QUIET_WINDOW_MS ở client.ts). Đây là một phần của kịch
 * bản, không phải cách chờ sự kiện.
 */
export function sleepReal(ms: number): Promise<void> {
  return new Promise((resolve) => {
    realSetTimeout(resolve, ms);
  });
}

/** Chờ tới khi `client.status === status` (và `attempt` thoả `matchAttempt` nếu có). */
export function waitForStatus(
  client: RealtimeClient,
  status: ConnectionStatus,
  matchAttempt: (attempt: number) => boolean = () => true,
): Promise<void> {
  if (client.status === status && matchAttempt(client.attempt)) return Promise.resolve();
  let off: (() => void) | undefined;
  const reached = new Promise<void>((resolve) => {
    off = client.onStatusChange((next, attempt) => {
      if (next === status && matchAttempt(attempt)) resolve();
    });
  });
  return withTimeout(reached, `status ${status}`).finally(() => off?.());
}

/**
 * Chờ `connect_error` kế tiếp mà socket phía client nhận được. Gọi TRƯỚC hành động gây ra lỗi.
 * Handler của client gắn trước (trong constructor) nên khi promise này xong, client đã xử lý
 * xong lỗi đó.
 */
export function nextConnectError(socket: Socket): Promise<Error> {
  let listener: ((err: Error) => void) | undefined;
  const received = new Promise<Error>((resolve) => {
    listener = resolve;
    socket.once('connect_error', listener);
  });
  return withTimeout(received, 'client nhận connect_error').finally(() => {
    if (listener) socket.off('connect_error', listener);
  });
}

/**
 * Chạy hết chuỗi promise (microtask) đang chờ bằng cách chờ tới macrotask kế tiếp
 * (`setImmediate`, không bị fake). Không phải chờ theo thời gian: dùng để chắc một promise đã
 * resolve xong mọi `.then` của nó bên trong client.
 */
export function drainMicrotasks(): Promise<void> {
  return new Promise((resolve) => {
    setImmediate(resolve);
  });
}

export type StatusEntry = [ConnectionStatus, number];

/** Ghi lại mọi lần `onStatusChange` được gọi, theo thứ tự. */
export function recordStatuses(client: RealtimeClient): StatusEntry[] {
  const entries: StatusEntry[] = [];
  client.onStatusChange((status, attempt) => {
    entries.push([status, attempt]);
  });
  return entries;
}

/**
 * `true` nếu promise xong trước macrotask kế tiếp (`setImmediate`, không bị fake), tức là xong
 * "ngay" — không chờ timer hay I/O nào.
 */
export async function settlesImmediately(promise: Promise<unknown>): Promise<boolean> {
  let settled = false;
  promise.then(
    () => {
      settled = true;
    },
    () => {
      settled = true;
    },
  );
  await new Promise<void>((resolve) => {
    setImmediate(resolve);
  });
  return settled;
}

export type Deferred<T> = {
  promise: Promise<T>;
  resolve: (value: T) => void;
};

/** Promise do test tự resolve, để điều khiển thời điểm (ví dụ refresh đang chờ). */
export function deferred<T>(): Deferred<T> {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

/** Handler ghi lại các lần được gọi và cho phép chờ lần gọi thứ n. */
export type Probe<A> = {
  handler: (arg: A) => void;
  calls: A[];
  /** Chờ tới khi đã có ít nhất `n` lần gọi; trả về đối số của lần thứ n. */
  nthCall: (n: number) => Promise<A>;
};

export function createProbe<A>(label = 'probe'): Probe<A> {
  const calls: A[] = [];
  const waiters: Array<() => void> = [];
  const handler = (arg: A): void => {
    calls.push(arg);
    for (const wake of waiters.splice(0)) wake();
  };
  const nthCall = (n: number): Promise<A> => {
    const ready = new Promise<A>((resolve) => {
      // Xét theo SỐ LẦN gọi, không theo giá trị: probe kiểu `undefined` (callback không tham số)
      // cũng chờ được.
      const attempt = (): void => {
        if (calls.length >= n) resolve(calls[n - 1] as A);
        else waiters.push(attempt);
      };
      attempt();
    });
    return withTimeout(ready, `${label} được gọi lần ${String(n)}`);
  };
  return { handler, calls, nthCall };
}
