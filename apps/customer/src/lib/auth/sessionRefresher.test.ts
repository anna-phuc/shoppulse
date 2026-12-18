import { http, HttpResponse } from 'msw';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { API_URL } from '@/lib/config';
import { CUSTOMER, api, deferred, recordRequests, server, sessionBody } from '@/test/msw';

import { createSessionRefresher, refreshCall, type RefreshOutcome } from './sessionRefresher';

const refresher = () => createSessionRefresher(refreshCall(API_URL));

describe('refreshCall: phân loại kết quả (D-045)', () => {
  it('200 phiên khách → customer; body { audience: customer }', async () => {
    const requests = recordRequests();
    server.use(
      http.post(api('/auth/refresh'), async ({ request }) => {
        await requests.record(request);
        return HttpResponse.json(sessionBody('tok'));
      }),
    );
    expect(await refresher().refresh()).toEqual({
      kind: 'customer',
      session: { accessToken: 'tok', user: CUSTOMER },
    });
    expect(requests.list.map((entry) => entry.body)).toEqual([{ audience: 'customer' }]);
  });

  it.each<[string, () => Response, RefreshOutcome['kind']]>([
    ['401', () => HttpResponse.json({}, { status: 401 }), 'rejected'],
    [
      '200 nhưng phiên admin (phòng thủ)',
      () =>
        HttpResponse.json({
          accessToken: 't',
          user: { id: 'u_a', email: 'admin@shoppulse.dev', role: 'admin', customerId: null },
        }),
      'rejected',
    ],
    ['503', () => new HttpResponse(null, { status: 503 }), 'unavailable'],
    ['403 (origin)', () => HttpResponse.json({}, { status: 403 }), 'unavailable'],
    ['429', () => HttpResponse.json({}, { status: 429 }), 'unavailable'],
    ['body sai hợp đồng', () => HttpResponse.json({ token: 'x' }), 'unavailable'],
    ['không phải JSON', () => new HttpResponse('<html>', { status: 200 }), 'unavailable'],
    ['lỗi mạng', () => HttpResponse.error(), 'unavailable'],
  ])('%s → %s', async (_name, respond, kind) => {
    server.use(http.post(api('/auth/refresh'), respond));
    expect((await refresher().refresh()).kind).toBe(kind);
  });
});

describe('createSessionRefresher: mutex (D-104)', () => {
  it('nhiều lời gọi đồng thời → 1 request, cùng kết quả; xong thì lần sau gọi lại', async () => {
    let calls = 0;
    const respond = deferred();
    server.use(
      http.post(api('/auth/refresh'), async () => {
        calls += 1;
        await respond.promise;
        return HttpResponse.json(sessionBody(`tok-${calls}`));
      }),
    );
    const shared = refresher();
    const all = Promise.all([shared.refresh(), shared.refresh(), shared.refresh()]);
    respond.resolve();
    const results = await all;
    expect(calls).toBe(1);
    expect(new Set(results).size).toBe(1);

    await shared.refresh();
    expect(calls).toBe(2);
  });
});

/**
 * `navigator.locks` giả: một hàng đợi duy nhất, cấp lock theo thứ tự gọi, nhả khi callback xong.
 * Ghi tên lock được xin và các mốc `grant`/`release` vào `log` chung của test. jsdom không có Web Locks.
 */
function installFakeLocks(log: string[]) {
  const names: string[] = [];
  let tail: Promise<unknown> = Promise.resolve();
  const request = <T>(name: string, callback: (lock: null) => T | Promise<T>): Promise<T> => {
    names.push(name);
    const run = tail.then(async () => {
      log.push('grant');
      try {
        return await callback(null);
      } finally {
        log.push('release');
      }
    });
    tail = run.catch(() => undefined);
    return run;
  };
  Object.defineProperty(navigator, 'locks', { configurable: true, value: { request } });
  return { names };
}

/** Ghi `response` khi `fetch` thật (qua MSW) resolve, tức lúc response đã về tới trang. */
function logFetchResponses(log: string[]) {
  const realFetch = globalThis.fetch;
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const response = await realFetch(input, init);
    log.push('response');
    return response;
  });
}

describe('createSessionRefresher: refresh lần lượt giữa các tab bằng Web Locks (D-110)', () => {
  afterEach(() => {
    Reflect.deleteProperty(navigator, 'locks');
  });

  it('hai tab refresh cùng lúc → request thứ hai chỉ bắt đầu sau khi response thứ nhất đã về', async () => {
    const log: string[] = [];
    const locks = installFakeLocks(log);
    logFetchResponses(log);
    const firstReceived = deferred();
    const releaseFirst = deferred();
    let calls = 0;
    server.use(
      http.post(api('/auth/refresh'), async () => {
        calls += 1;
        const n = calls;
        log.push(`request:${n}`);
        if (n === 1) {
          firstReceived.resolve();
          await releaseFirst.promise;
        }
        return HttpResponse.json(sessionBody(`tok-${n}`));
      }),
    );

    // Hai refresher = hai tab (mỗi tab một AuthProvider); chung `navigator.locks` như chung origin.
    const tabA = refresher().refresh();
    const tabB = refresher().refresh();
    await firstReceived.promise;
    // Response đầu còn bị giữ: tab B vẫn chờ lock, server chưa nhận request thứ hai.
    expect(log).toEqual(['grant', 'request:1']);

    releaseFirst.resolve();
    expect(await tabA).toEqual({
      kind: 'customer',
      session: { accessToken: 'tok-1', user: CUSTOMER },
    });
    expect(await tabB).toEqual({
      kind: 'customer',
      session: { accessToken: 'tok-2', user: CUSTOMER },
    });
    expect(log).toEqual([
      'grant',
      'request:1',
      'response',
      'release',
      'grant',
      'request:2',
      'response',
      'release',
    ]);
    expect(locks.names).toEqual(['shoppulse.refresh.customer', 'shoppulse.refresh.customer']);
  });

  it('trong một tab: 2 lời gọi đồng thời → 1 lần xin lock, 1 request (mutex D-104 ngoài lock)', async () => {
    const locks = installFakeLocks([]);
    let calls = 0;
    server.use(
      http.post(api('/auth/refresh'), () => {
        calls += 1;
        return HttpResponse.json(sessionBody('tok'));
      }),
    );
    const shared = refresher();
    const [first, second] = await Promise.all([shared.refresh(), shared.refresh()]);
    expect(first).toBe(second);
    expect(first.kind).toBe('customer');
    expect(calls).toBe(1);
    expect(locks.names).toEqual(['shoppulse.refresh.customer']);
  });

  it('lỗi trong lock vẫn phân loại như cũ: 401 → rejected, lỗi mạng → unavailable', async () => {
    installFakeLocks([]);
    server.use(
      http.post(api('/auth/refresh'), () => HttpResponse.json({}, { status: 401 }), { once: true }),
      http.post(api('/auth/refresh'), () => HttpResponse.error()),
    );
    const shared = refresher();
    expect(await shared.refresh()).toEqual<RefreshOutcome>({ kind: 'rejected' });
    expect(await shared.refresh()).toEqual<RefreshOutcome>({ kind: 'unavailable' });
  });

  it('không có navigator.locks (jsdom, trình duyệt cũ) → vẫn refresh, không lock', async () => {
    expect('locks' in navigator).toBe(false);
    let calls = 0;
    server.use(
      http.post(api('/auth/refresh'), () => {
        calls += 1;
        return HttpResponse.json(sessionBody('tok'));
      }),
    );
    const shared = refresher();
    const [first, second] = await Promise.all([shared.refresh(), shared.refresh()]);
    expect(first).toEqual({ kind: 'customer', session: { accessToken: 'tok', user: CUSTOMER } });
    expect(second).toBe(first);
    expect(calls).toBe(1);
  });

  it('không lấy được lock (request reject trước khi chạy callback) → refresh không lock', async () => {
    Object.defineProperty(navigator, 'locks', {
      configurable: true,
      value: {
        request: () => Promise.reject(new DOMException('denied', 'SecurityError')),
      },
    });
    let calls = 0;
    server.use(
      http.post(api('/auth/refresh'), () => {
        calls += 1;
        return HttpResponse.json(sessionBody('tok'));
      }),
    );
    expect((await refresher().refresh()).kind).toBe('customer');
    expect(calls).toBe(1);
  });
});
