import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';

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
