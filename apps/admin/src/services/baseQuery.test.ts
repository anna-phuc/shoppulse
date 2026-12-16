import { http, HttpResponse } from 'msw';
import { describe, expect, it, vi } from 'vitest';

import { sessionEnded, tokenRefreshed } from '@/features/auth/authSlice';
import { makeStore } from '@/store';
import { api as apiUrl, deferred, server } from '@/test/msw';
import { ADMIN, CUSTOMER, anonymous, authenticated } from '@/test/render';

import { api } from './api';

/** Endpoint chỉ có trong test để thử baseQuery qua RTK Query thật. */
const testApi = api.injectEndpoints({
  endpoints: (build) => ({
    ping: build.query<{ n: number }, number>({ query: (n) => `/test/ping?n=${String(n)}` }),
  }),
});

const refreshOk = (accessToken = 'new') => HttpResponse.json({ accessToken, user: ADMIN });
const unauthorized = () =>
  HttpResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Token hết hạn' } }, { status: 401 });
const nOf = (request: Request) => Number(new URL(request.url).searchParams.get('n'));

/** ping: token `new` → 200, token khác → 401. */
function pingAcceptingOnly(token: string, on401?: (request: Request) => Promise<void> | void) {
  return http.get(apiUrl('/test/ping'), async ({ request }) => {
    if (request.headers.get('Authorization') === `Bearer ${token}`) {
      return HttpResponse.json({ n: nOf(request) });
    }
    await on401?.(request);
    return unauthorized();
  });
}

describe('baseQueryWithReauth', () => {
  it('(3) 3 request cùng nhận 401 → chỉ 1 lần /auth/refresh, cả 3 thử lại thành công', async () => {
    let refreshCalls = 0;
    let unauthorizedServed = 0;
    const allThree401 = deferred();
    server.use(
      pingAcceptingOnly('new', () => {
        unauthorizedServed++;
        if (unauthorizedServed === 3) allThree401.resolve();
      }),
      http.post(apiUrl('/auth/refresh'), async () => {
        refreshCalls++;
        // Giữ refresh tới khi server đã trả 401 cho cả 3 request: cả 3 đều phải chờ chung
        // promise này (không phải đi đường tắt "token đã đổi").
        await allThree401.promise;
        return refreshOk('new');
      }),
    );
    const store = makeStore({ auth: authenticated('old') });

    const results = await Promise.all(
      [1, 2, 3].map((n) => store.dispatch(testApi.endpoints.ping.initiate(n))),
    );

    expect(refreshCalls).toBe(1);
    expect(results.map((r) => r.data)).toEqual([{ n: 1 }, { n: 2 }, { n: 3 }]);
    expect(store.getState().auth.accessToken).toBe('new');
  });

  it('401 đến sau khi request khác đã refresh xong (token đã đổi) → thử lại ngay, không refresh nữa', async () => {
    let refreshCalls = 0;
    const store = makeStore({ auth: authenticated('old') });
    server.use(
      pingAcceptingOnly('new', () => {
        // Trước khi trả 401 cho request gửi bằng token cũ, một request khác đã refresh xong.
        store.dispatch(tokenRefreshed({ accessToken: 'new', user: ADMIN }));
      }),
      http.post(apiUrl('/auth/refresh'), () => {
        refreshCalls++;
        return refreshOk();
      }),
    );

    const result = await store.dispatch(testApi.endpoints.ping.initiate(7));

    expect(result.data).toEqual({ n: 7 });
    expect(refreshCalls).toBe(0);
  });

  it('phiên đã kết thúc trong lúc chờ (token null) → trả 401, không refresh, không thử lại', async () => {
    let refreshCalls = 0;
    let pings = 0;
    const store = makeStore({ auth: authenticated('old') });
    server.use(
      pingAcceptingOnly('new', () => {
        pings++;
        store.dispatch(sessionEnded());
      }),
      http.post(apiUrl('/auth/refresh'), () => {
        refreshCalls++;
        return refreshOk();
      }),
    );

    const result = await store.dispatch(testApi.endpoints.ping.initiate(1));

    // Phiên kết thúc → listener resetApiState huỷ cả query đang chạy (AbortError), nên chỉ cần là lỗi.
    expect(result.isError).toBe(true);
    expect(refreshCalls).toBe(0);
    expect(pings).toBe(1);
  });

  it('refresh xong mà vẫn 401 → trả lỗi, không lặp refresh', async () => {
    let refreshCalls = 0;
    let pings = 0;
    server.use(
      pingAcceptingOnly('không-bao-giờ', () => {
        pings++;
      }),
      http.post(apiUrl('/auth/refresh'), () => {
        refreshCalls++;
        return refreshOk('new');
      }),
    );
    const store = makeStore({ auth: authenticated('old') });

    const result = await store.dispatch(testApi.endpoints.ping.initiate(1));

    expect(result.error).toMatchObject({ status: 401 });
    expect(refreshCalls).toBe(1);
    expect(pings).toBe(2);
  });

  it('401 của chính route auth (sai mật khẩu) không kích hoạt refresh', async () => {
    let refreshCalls = 0;
    server.use(
      http.post(apiUrl('/auth/login'), () => unauthorized()),
      http.post(apiUrl('/auth/refresh'), () => {
        refreshCalls++;
        return refreshOk();
      }),
    );
    const { authApi } = await import('@/features/auth/authApi');
    const store = makeStore({ auth: authenticated('old') });

    const result = await store.dispatch(
      authApi.endpoints.login.initiate({ email: 'admin@shoppulse.dev', password: 'sai' }),
    );

    expect(result.error).toMatchObject({ status: 401 });
    expect(refreshCalls).toBe(0);
  });

  it('gắn Authorization từ store và gửi cookie (credentials: include)', async () => {
    // MSW dựng lại Request nên handler không thấy `credentials`; kiểm tra Request mà code đưa cho fetch.
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    server.use(http.get(apiUrl('/test/ping'), () => HttpResponse.json({ n: 1 })));
    const store = makeStore({ auth: authenticated('tok-123') });

    try {
      await store.dispatch(testApi.endpoints.ping.initiate(1));
      const [input] = fetchSpy.mock.calls[0] ?? [];
      expect(input).toBeInstanceOf(Request);
      const request = input as Request;
      expect(request.headers.get('Authorization')).toBe('Bearer tok-123');
      expect(request.credentials).toBe('include');
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it.each([
    ['401', () => unauthorized()],
    [
      'phiên khách (cookie dùng chung)',
      () => HttpResponse.json({ accessToken: 'k', user: CUSTOMER }),
    ],
  ])(
    'server từ chối refresh (%s) → kết thúc phiên, xoá cache dữ liệu server',
    async (_label, refreshResponse) => {
      const store = makeStore({ auth: authenticated('old') });
      server.use(http.get(apiUrl('/test/ping'), () => HttpResponse.json({ n: 1 })));
      await store.dispatch(testApi.endpoints.ping.initiate(1));
      expect(testApi.endpoints.ping.select(1)(store.getState()).data).toEqual({ n: 1 });

      server.use(pingAcceptingOnly('new'), http.post(apiUrl('/auth/refresh'), refreshResponse));
      const result = await store.dispatch(testApi.endpoints.ping.initiate(2));

      // resetApiState huỷ cả query vừa nhận 401 (AbortError), nên chỉ cần là lỗi.
      expect(result.isError).toBe(true);
      expect(store.getState().auth).toEqual(anonymous);
      expect(testApi.endpoints.ping.select(1)(store.getState()).data).toBeUndefined();
    },
  );

  it.each([
    [
      '500',
      () => HttpResponse.json({ error: { code: 'INTERNAL', message: 'Lỗi' } }, { status: 500 }),
    ],
    ['502 trang HTML của proxy', () => HttpResponse.text('<html>502</html>', { status: 502 })],
    ['503', () => new HttpResponse(null, { status: 503 })],
    [
      '403 origin',
      () => HttpResponse.json({ error: { code: 'FORBIDDEN', message: 'Origin' } }, { status: 403 }),
    ],
    ['429', () => new HttpResponse(null, { status: 429 })],
    ['body sai hợp đồng', () => HttpResponse.json({ token: 'x' })],
    ['lỗi mạng', () => HttpResponse.error()],
  ])(
    'không làm mới được (%s) → KHÔNG đăng xuất, giữ cache; request này lỗi, request sau refresh lại',
    async (_label, refreshResponse) => {
      const store = makeStore({ auth: authenticated('old') });
      server.use(http.get(apiUrl('/test/ping'), () => HttpResponse.json({ n: 1 })));
      await store.dispatch(testApi.endpoints.ping.initiate(1));

      let refreshCalls = 0;
      server.use(
        pingAcceptingOnly('new'),
        http.post(apiUrl('/auth/refresh'), () => {
          refreshCalls++;
          return refreshResponse();
        }),
      );
      const failed = await store.dispatch(testApi.endpoints.ping.initiate(2));

      expect(failed.error).toMatchObject({ status: 401 });
      expect(store.getState().auth).toEqual(authenticated('old'));
      expect(testApi.endpoints.ping.select(1)(store.getState()).data).toEqual({ n: 1 });

      // Server hoạt động lại: request kế tiếp refresh (lần mới, không dùng lại promise cũ) và thành công.
      server.use(
        http.post(apiUrl('/auth/refresh'), () => {
          refreshCalls++;
          return refreshOk('new');
        }),
      );
      const recovered = await store.dispatch(testApi.endpoints.ping.initiate(3));

      expect(recovered.data).toEqual({ n: 3 });
      expect(refreshCalls).toBe(2);
      expect(store.getState().auth).toEqual(authenticated('new'));
    },
  );
});
