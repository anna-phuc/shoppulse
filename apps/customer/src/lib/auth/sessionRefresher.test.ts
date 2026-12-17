import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';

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
