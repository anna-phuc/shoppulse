import { http, HttpResponse } from 'msw';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { api, deferred, server } from '@/test/msw';
import { ADMIN, CUSTOMER } from '@/test/render';

import { createSessionRefresher, type RefreshOutcome } from './sessionRefresher';

const refreshWith = (resolver: () => Response) => {
  server.use(http.post(api('/auth/refresh'), resolver));
  return createSessionRefresher().refresh();
};

describe('createSessionRefresher – phân loại kết quả (D-045)', () => {
  it('phiên admin → admin', async () => {
    expect(await refreshWith(() => HttpResponse.json({ accessToken: 't', user: ADMIN }))).toEqual({
      kind: 'admin',
      session: { accessToken: 't', user: ADMIN },
    });
  });

  it.each<[string, () => Response]>([
    [
      '401 (cookie không có / hết hạn / bị thu hồi)',
      () => HttpResponse.json({ error: { code: 'UNAUTHORIZED', message: 'x' } }, { status: 401 }),
    ],
    [
      '401 vì token không thuộc tài khoản admin (D-049)',
      () => HttpResponse.json({ error: { code: 'UNAUTHORIZED', message: 'x' } }, { status: 401 }),
    ],
    [
      'phòng thủ: 200 nhưng phiên khách (server vi phạm hợp đồng)',
      () => HttpResponse.json({ accessToken: 'k', user: CUSTOMER }),
    ],
  ])('%s → rejected', async (_label, resolver) => {
    expect(await refreshWith(resolver)).toEqual<RefreshOutcome>({ kind: 'rejected' });
  });

  it.each<[string, () => Response]>([
    ['500', () => new HttpResponse(null, { status: 500 })],
    ['502 HTML', () => HttpResponse.text('<html>502</html>', { status: 502 })],
    ['503', () => new HttpResponse(null, { status: 503 })],
    [
      '403 origin',
      () => HttpResponse.json({ error: { code: 'FORBIDDEN', message: 'x' } }, { status: 403 }),
    ],
    ['429', () => new HttpResponse(null, { status: 429 })],
    ['200 body sai hợp đồng', () => HttpResponse.json({ token: 'x' })],
    ['200 không phải JSON', () => HttpResponse.text('ok')],
    ['lỗi mạng', () => HttpResponse.error()],
  ])('%s → unavailable', async (_label, resolver) => {
    expect(await refreshWith(resolver)).toEqual<RefreshOutcome>({ kind: 'unavailable' });
  });

  // credentials: 'include' đã có test riêng trong session.test.tsx (MSW ở Node không giữ field này).
  it('(9) gửi body JSON { audience: "admin" } kèm Content-Type', async () => {
    let seen: { body: unknown; contentType: string | null } | null = null;
    server.use(
      http.post(api('/auth/refresh'), async ({ request }) => {
        seen = {
          body: await request.json(),
          contentType: request.headers.get('content-type'),
        };
        return HttpResponse.json({ accessToken: 't', user: ADMIN });
      }),
    );

    expect((await createSessionRefresher().refresh()).kind).toBe('admin');
    expect(seen).toEqual({
      body: { audience: 'admin' },
      contentType: 'application/json',
    });
  });

  it('lần unavailable không bị giữ lại: lời gọi sau gửi request mới', async () => {
    let calls = 0;
    server.use(
      http.post(api('/auth/refresh'), () => {
        calls++;
        return calls === 1
          ? new HttpResponse(null, { status: 503 })
          : HttpResponse.json({ accessToken: 't', user: ADMIN });
      }),
    );
    const refresher = createSessionRefresher();
    expect((await refresher.refresh()).kind).toBe('unavailable');
    expect((await refresher.refresh()).kind).toBe('admin');
    expect(calls).toBe(2);
  });

  it('gọi đồng thời → một request, cùng kết quả', async () => {
    let calls = 0;
    const release = deferred();
    server.use(
      http.post(api('/auth/refresh'), async () => {
        calls++;
        await release.promise;
        return new HttpResponse(null, { status: 503 });
      }),
    );
    const refresher = createSessionRefresher();
    const all = Promise.all([refresher.refresh(), refresher.refresh(), refresher.refresh()]);
    release.resolve();
    expect((await all).map((o) => o.kind)).toEqual(['unavailable', 'unavailable', 'unavailable']);
    expect(calls).toBe(1);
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

describe('createSessionRefresher – refresh lần lượt giữa các tab bằng Web Locks (D-110)', () => {
  afterEach(() => {
    Reflect.deleteProperty(navigator, 'locks');
    vi.restoreAllMocks();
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
        calls++;
        const n = calls;
        log.push(`request:${n}`);
        if (n === 1) {
          firstReceived.resolve();
          await releaseFirst.promise;
        }
        return HttpResponse.json({ accessToken: `t${n}`, user: ADMIN });
      }),
    );

    // Hai refresher = hai tab (mỗi tab một store); chung `navigator.locks` như chung origin.
    const tabA = createSessionRefresher().refresh();
    const tabB = createSessionRefresher().refresh();
    await firstReceived.promise;
    // Response đầu còn bị giữ: tab B vẫn chờ lock, server chưa nhận request thứ hai.
    expect(log).toEqual(['grant', 'request:1']);

    releaseFirst.resolve();
    expect(await tabA).toEqual({ kind: 'admin', session: { accessToken: 't1', user: ADMIN } });
    expect(await tabB).toEqual({ kind: 'admin', session: { accessToken: 't2', user: ADMIN } });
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
    expect(locks.names).toEqual(['shoppulse.refresh.admin', 'shoppulse.refresh.admin']);
  });

  it('trong một tab: 2 lời gọi đồng thời → 1 lần xin lock, 1 request (mutex D-104 ngoài lock)', async () => {
    const log: string[] = [];
    const locks = installFakeLocks(log);
    let calls = 0;
    server.use(
      http.post(api('/auth/refresh'), () => {
        calls++;
        return HttpResponse.json({ accessToken: 't', user: ADMIN });
      }),
    );
    const refresher = createSessionRefresher();
    const [first, second] = await Promise.all([refresher.refresh(), refresher.refresh()]);
    expect(first).toBe(second);
    expect(first.kind).toBe('admin');
    expect(calls).toBe(1);
    expect(locks.names).toEqual(['shoppulse.refresh.admin']);
  });

  it('lỗi trong lock vẫn phân loại như cũ: 401 → rejected, lỗi mạng → unavailable', async () => {
    installFakeLocks([]);
    server.use(
      http.post(api('/auth/refresh'), () => HttpResponse.json({}, { status: 401 }), { once: true }),
      http.post(api('/auth/refresh'), () => HttpResponse.error()),
    );
    const refresher = createSessionRefresher();
    expect(await refresher.refresh()).toEqual<RefreshOutcome>({ kind: 'rejected' });
    expect(await refresher.refresh()).toEqual<RefreshOutcome>({ kind: 'unavailable' });
  });

  it('không có navigator.locks (jsdom, trình duyệt cũ) → vẫn refresh, không lock', async () => {
    expect('locks' in navigator).toBe(false);
    let calls = 0;
    server.use(
      http.post(api('/auth/refresh'), () => {
        calls++;
        return HttpResponse.json({ accessToken: 't', user: ADMIN });
      }),
    );
    const refresher = createSessionRefresher();
    const [first, second] = await Promise.all([refresher.refresh(), refresher.refresh()]);
    expect(first).toEqual({ kind: 'admin', session: { accessToken: 't', user: ADMIN } });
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
        calls++;
        return HttpResponse.json({ accessToken: 't', user: ADMIN });
      }),
    );
    expect((await createSessionRefresher().refresh()).kind).toBe('admin');
    expect(calls).toBe(1);
  });
});
