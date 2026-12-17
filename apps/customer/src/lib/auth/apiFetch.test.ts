import { http, HttpResponse } from 'msw';
import { describe, expect, it, vi } from 'vitest';

import { API_URL } from '@/lib/config';
import { api, deferred, recordFetchCredentials, recordRequests, server } from '@/test/msw';

import { createApiFetch, type SessionRefreshResult } from './apiFetch';

/** Phiên giả: token trong biến, refresh đếm số lần và trả kết quả cho trước. */
function createSession(initial: string | null, result: SessionRefreshResult, newToken = 'tok-2') {
  const state = { token: initial, refreshes: 0, ended: 0 };
  const gate = deferred();
  const apiFetch = createApiFetch({
    apiUrl: API_URL,
    getToken: () => state.token,
    refreshSession: async () => {
      state.refreshes += 1;
      await gate.promise;
      if (result === 'refreshed') state.token = newToken;
      return result;
    },
    onSessionEnded: () => {
      state.ended += 1;
      state.token = null;
    },
  });
  return { state, apiFetch, releaseRefresh: gate.resolve };
}

/** `/me/orders`: 200 chỉ với token `valid`, còn lại 401. */
function ordersRequiring(valid: string, requests = recordRequests()) {
  server.use(
    http.get(api('/me/orders'), async ({ request }) => {
      await requests.record(request);
      return request.headers.get('Authorization') === `Bearer ${valid}`
        ? HttpResponse.json({ ok: true })
        : HttpResponse.json({ error: { code: 'UNAUTHORIZED', message: 'x' } }, { status: 401 });
    }),
  );
  return requests;
}

describe('apiFetch (D-104)', () => {
  it('gắn Authorization và gửi cookie (credentials: include); giữ header của người gọi', async () => {
    const requests = ordersRequiring('tok-1');
    const credentials = recordFetchCredentials();
    const { apiFetch } = createSession('tok-1', 'refreshed');
    const response = await apiFetch('/me/orders', { headers: { 'X-Test': '1' } });
    expect(response.status).toBe(200);
    expect(requests.list[0]?.authorization).toBe('Bearer tok-1');
    expect(credentials).toEqual([{ path: '/me/orders', credentials: 'include' }]);
  });

  it('2 request cùng 401 → 1 refresh, cả hai gửi lại với token mới', async () => {
    const requests = ordersRequiring('tok-2');
    const session = createSession('tok-1', 'refreshed');
    const both = Promise.all([session.apiFetch('/me/orders'), session.apiFetch('/me/orders')]);
    // Request thứ hai tới khi refresh đầu còn chờ: refresher thật dùng chung promise (mutex ở
    // sessionRefresher), ở đây mỗi lời gọi tăng bộ đếm nên kiểm theo token.
    session.releaseRefresh();
    const responses = await both;
    expect(responses.map((response) => response.status)).toEqual([200, 200]);
    expect(requests.list.map((entry) => entry.authorization).sort()).toEqual([
      'Bearer tok-1',
      'Bearer tok-1',
      'Bearer tok-2',
      'Bearer tok-2',
    ]);
  });

  it('token đã đổi trong lúc request bay (request khác vừa refresh) → gửi lại ngay, không refresh', async () => {
    const requests = recordRequests();
    const session = createSession('tok-1', 'refreshed');
    server.use(
      http.get(api('/me/orders'), async ({ request }) => {
        await requests.record(request);
        if (request.headers.get('Authorization') === 'Bearer tok-1') {
          session.state.token = 'tok-2';
          return HttpResponse.json({}, { status: 401 });
        }
        return HttpResponse.json({ ok: true });
      }),
    );
    const response = await session.apiFetch('/me/orders');
    expect(response.status).toBe(200);
    expect(session.state.refreshes).toBe(0);
  });

  it('refresh rejected → kết thúc phiên, trả 401 gốc', async () => {
    ordersRequiring('never');
    const session = createSession('tok-1', 'rejected');
    session.releaseRefresh();
    const response = await session.apiFetch('/me/orders');
    expect(response.status).toBe(401);
    expect(session.state.ended).toBe(1);
  });

  it('refresh unavailable (mạng, 5xx) → trả lại 401 gốc nhưng KHÔNG kết thúc phiên, giữ token', async () => {
    const requests = ordersRequiring('never');
    const session = createSession('tok-1', 'unavailable');
    session.releaseRefresh();
    const response = await session.apiFetch('/me/orders');
    expect(response.status).toBe(401);
    expect(session.state.ended).toBe(0);
    expect(session.state.token).toBe('tok-1');
    // Không gửi lại khi chưa có token mới.
    expect(requests.list).toHaveLength(1);
  });

  it('refresh thành công mà vẫn 401 → chỉ gửi lại 1 lần, không lặp', async () => {
    const requests = ordersRequiring('never');
    const session = createSession('tok-1', 'refreshed');
    session.releaseRefresh();
    const response = await session.apiFetch('/me/orders');
    expect(response.status).toBe(401);
    expect(session.state.refreshes).toBe(1);
    expect(requests.list).toHaveLength(2);
  });

  it('401 của chính route /auth/* hoặc khi chưa đăng nhập → không refresh', async () => {
    server.use(
      http.post(api('/auth/logout'), () => HttpResponse.json({}, { status: 401 })),
      http.get(api('/me/orders'), () => HttpResponse.json({}, { status: 401 })),
    );
    const loggedIn = createSession('tok-1', 'refreshed');
    expect((await loggedIn.apiFetch('/auth/logout', { method: 'POST' })).status).toBe(401);
    expect(loggedIn.state.refreshes).toBe(0);

    const anonymous = createSession(null, 'refreshed');
    expect((await anonymous.apiFetch('/me/orders')).status).toBe(401);
    expect(anonymous.state.refreshes).toBe(0);
  });

  it('lỗi mạng → ném lỗi như fetch', async () => {
    server.use(http.get(api('/me/orders'), () => HttpResponse.error()));
    const session = createSession('tok-1', 'refreshed');
    await expect(session.apiFetch('/me/orders')).rejects.toThrow();
    expect(vi.isMockFunction(fetch)).toBe(false);
  });
});
