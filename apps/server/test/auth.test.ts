import { LIMITS, authUserSchema } from '@shoppulse/shared-types';
import { SignJWT } from 'jose';
import request, { type Response } from 'supertest';
import { afterAll, describe, expect, it } from 'vitest';

import { DEMO_ACCOUNTS } from '../prisma/seed.js';
import {
  INVALID_CREDENTIALS_MESSAGE,
  WRONG_AUDIENCE_MESSAGES,
  createAuthService,
} from '../src/modules/auth/auth.service.js';
import { REFRESH_COOKIES } from '../src/modules/auth/cookies.js';
import { signAccessToken } from '../src/modules/auth/tokens.js';
import { errorOf, issuesOf, loginBodyOf, meBodyOf } from './http.js';
import { ALLOWED_ORIGIN, TEST_JWT_SECRET, createTestApp, createTestDb, testEnv } from './setup.js';

const db = createTestDb('auth');
const app = createTestApp(db.prisma);

afterAll(async () => {
  await db.cleanup();
});

const { admin, customer } = DEMO_ACCOUNTS;

// ---------- Tiện ích ----------

function setCookies(res: Response): string[] {
  const header = res.headers['set-cookie'];
  if (header === undefined) return [];
  return Array.isArray(header) ? header : [header];
}

type Audience = keyof typeof REFRESH_COOKIES;
type Target = Parameters<typeof request>[0];

/** Dòng Set-Cookie của cookie refresh thuộc `audience` (nếu có). */
function refreshSetCookie(res: Response, audience: Audience): string | undefined {
  return setCookies(res).find((line) => line.startsWith(`${REFRESH_COOKIES[audience]}=`));
}

/** Giá trị gửi lại trong header Cookie, ví dụ `sp_refresh_admin=<token>`. */
function refreshCookie(res: Response, audience: Audience): string {
  const line = refreshSetCookie(res, audience);
  const pair = line?.split(';')[0];
  if (!pair || pair === `${REFRESH_COOKIES[audience]}=`) {
    throw new Error(`Response không có cookie refresh của ${audience}`);
  }
  return pair;
}

/** Đổi tên cookie nhưng giữ token: mô phỏng token bị đặt vào cookie của app kia. */
function moveCookie(pair: string, to: Audience): string {
  return `${REFRESH_COOKIES[to]}=${pair.slice(pair.indexOf('=') + 1)}`;
}

/** Cookie đã hết hiệu lực: server gửi lại với ngày hết hạn 1970. */
const CLEARED = /Expires=Thu, 01 Jan 1970/;

function login(target: Target, email: string, password: string, audience: Audience) {
  return request(target).post('/auth/login').send({ email, password, audience });
}

function refresh(target: Target, audience: Audience, cookie?: string) {
  const req = request(target).post('/auth/refresh');
  const withCookie = cookie === undefined ? req : req.set('Cookie', cookie);
  return withCookie.send({ audience });
}

function logout(target: Target, audience: Audience, cookie?: string) {
  const req = request(target).post('/auth/logout');
  const withCookie = cookie === undefined ? req : req.set('Cookie', cookie);
  return withCookie.send({ audience });
}

function me(target: Parameters<typeof request>[0], token?: string) {
  const req = request(target).get('/auth/me');
  return token === undefined ? req : req.set('Authorization', `Bearer ${token}`);
}

/** Đồng hồ giả: test tự đẩy thời gian, không sleep. */
function fakeClock(start: Date) {
  let current = start.getTime();
  return {
    clock: () => new Date(current),
    advance: (ms: number) => {
      current += ms;
    },
  };
}

// ---------- 1. Login đúng ----------

describe('POST /auth/login', () => {
  it('admin đăng nhập đúng → 200, accessToken, user admin, cookie httpOnly', async () => {
    const res = await login(app, admin.email, admin.password, 'admin');

    expect(res.status).toBe(200);
    expect(typeof loginBodyOf(res).accessToken).toBe('string');
    expect(loginBodyOf(res).accessToken.split('.')).toHaveLength(3);
    const user = authUserSchema.parse(loginBodyOf(res).user);
    expect(user).toMatchObject({ email: admin.email, role: 'admin', customerId: null });

    const cookie = refreshSetCookie(res, 'admin');
    expect(cookie).toBeDefined();
    expect(cookie).toMatch(/;\s*HttpOnly/i);
    expect(cookie).toMatch(/;\s*Path=\/auth/);
    expect(cookie).toMatch(new RegExp(`;\\s*Max-Age=${LIMITS.REFRESH_TOKEN_TTL_SEC}`));
    // Dev/test: SameSite=Lax, không Secure.
    expect(cookie).toMatch(/;\s*SameSite=Lax/i);
    expect(cookie).not.toMatch(/;\s*Secure/i);
  });

  it('khách đăng nhập đúng → 200, user customer có customerId', async () => {
    const res = await login(app, customer.email, customer.password, 'customer');

    expect(res.status).toBe(200);
    const user = authUserSchema.parse(loginBodyOf(res).user);
    expect(user.role).toBe('customer');
    expect(user.customerId).toEqual(expect.any(String));
    expect(refreshSetCookie(res, 'customer')).toMatch(/HttpOnly/i);
  });

  it('production: cookie có Secure và SameSite=None (frontend khác domain)', async () => {
    const prodApp = createTestApp(db.prisma, {
      env: testEnv({ NODE_ENV: 'production' }),
    });
    const res = await login(prodApp, admin.email, admin.password, 'admin');

    expect(res.status).toBe(200);
    const cookie = refreshSetCookie(res, 'admin');
    expect(cookie).toMatch(/;\s*Secure/i);
    expect(cookie).toMatch(/;\s*SameSite=None/i);
  });

  // ---------- 2. Sai email / sai mật khẩu ----------

  it('sai mật khẩu và email không tồn tại → cùng 401, cùng body', async () => {
    const wrongPassword = await login(app, admin.email, 'SaiMatKhau@1', 'admin');
    const unknownEmail = await login(app, 'khong-ton-tai@shoppulse.dev', 'SaiMatKhau@1', 'admin');

    expect(wrongPassword.status).toBe(401);
    expect(unknownEmail.status).toBe(401);
    expect(errorOf(wrongPassword)).toEqual({
      code: 'UNAUTHORIZED',
      message: INVALID_CREDENTIALS_MESSAGE,
    });
    expect(errorOf(unknownEmail)).toEqual(errorOf(wrongPassword));
    expect(unknownEmail.text).toBe(wrongPassword.text);
    expect(refreshSetCookie(wrongPassword, 'admin')).toBeUndefined();
  });

  // ---------- 3. Body sai ----------

  it('thiếu email → 400 VALIDATION kèm details', async () => {
    const res = await request(app).post('/auth/login').send({ password: 'x', audience: 'admin' });

    expect(res.status).toBe(400);
    expect(errorOf(res).code).toBe('VALIDATION');
    expect(issuesOf(res).map((issue) => issue.path)).toContain('email');
  });

  it('email sai định dạng → 400 VALIDATION', async () => {
    const res = await login(app, 'khong-phai-email', 'x', 'admin');

    expect(res.status).toBe(400);
    expect(errorOf(res).code).toBe('VALIDATION');
  });

  it('body không phải JSON object → 400 VALIDATION', async () => {
    const res = await request(app).post('/auth/login').send(['admin@shoppulse.dev']);

    expect(res.status).toBe(400);
    expect(errorOf(res).code).toBe('VALIDATION');
  });

  // ---------- 4. Email viết hoa ----------

  it('email viết hoa, có khoảng trắng vẫn đăng nhập được', async () => {
    const res = await login(app, '  ADMIN@shoppulse.dev ', admin.password, 'admin');

    expect(res.status).toBe(200);
    expect(loginBodyOf(res).user.email).toBe(admin.email);
  });
});

// ---------- 5. /auth/me ----------

describe('GET /auth/me', () => {
  it('có token → 200 { user }', async () => {
    const body = loginBodyOf(await login(app, customer.email, customer.password, 'customer'));
    const res = await me(app, body.accessToken);

    expect(res.status).toBe(200);
    expect(meBodyOf(res)).toEqual({ user: body.user });
  });

  it('không có token → 401 UNAUTHORIZED', async () => {
    const res = await me(app);

    expect(res.status).toBe(401);
    expect(errorOf(res).code).toBe('UNAUTHORIZED');
  });

  it.each([
    ['sai scheme', 'Basic abc'],
    ['thiếu token', 'Bearer'],
    ['token rác', 'Bearer khong.phai.jwt'],
  ])('header %s → 401', async (_label, header) => {
    const res = await request(app).get('/auth/me').set('Authorization', header);

    expect(res.status).toBe(401);
  });

  it('token ký bằng secret khác → 401', async () => {
    const body = loginBodyOf(await login(app, admin.email, admin.password, 'admin'));
    const forged = await signAccessToken(body.user, { secret: 'secret-khac-'.padEnd(40, 'z') });
    const res = await me(app, forged);

    expect(res.status).toBe(401);
  });

  it('token dùng thuật toán khác HS256 (alg none) → 401', async () => {
    const payload = { role: 'admin', customerId: null, email: admin.email };
    const header = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
    const claims = Buffer.from(
      JSON.stringify({ ...payload, sub: 'x', iat: 0, exp: 9_999_999_999 }),
    ).toString('base64url');
    const res = await me(app, `${header}.${claims}.`);

    expect(res.status).toBe(401);
  });

  it('token đúng chữ ký nhưng claims sai (role lạ) → 401', async () => {
    const token = await new SignJWT({ role: 'superadmin', customerId: null, email: admin.email })
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject('u1')
      .setIssuer('shoppulse')
      .setAudience('shoppulse-api')
      .setIssuedAt()
      .setExpirationTime('5m')
      .sign(new TextEncoder().encode(TEST_JWT_SECRET));
    const res = await me(app, token);

    expect(res.status).toBe(401);
  });

  it('token hết hạn → 401 (đồng hồ inject, không sleep)', async () => {
    const time = fakeClock(new Date('2026-12-10T03:00:00.000Z'));
    const timedApp = createTestApp(db.prisma, { clock: time.clock });
    const body = loginBodyOf(await login(timedApp, admin.email, admin.password, 'admin'));

    time.advance(LIMITS.ACCESS_TOKEN_TTL_SEC * 1000 - 1000);
    expect((await me(timedApp, body.accessToken)).status).toBe(200);

    time.advance(2000);
    const res = await me(timedApp, body.accessToken);
    expect(res.status).toBe(401);
    expect(errorOf(res).code).toBe('UNAUTHORIZED');
  });
});

// ---------- 6. Refresh xoay vòng ----------

describe('POST /auth/refresh', () => {
  it('cookie hợp lệ → 200, token mới, cookie mới; access token mới dùng được', async () => {
    const loginRes = await login(app, customer.email, customer.password, 'customer');
    const res = await refresh(app, 'customer', refreshCookie(loginRes, 'customer'));

    expect(res.status).toBe(200);
    expect(loginBodyOf(res).user).toEqual(loginBodyOf(loginRes).user);
    expect(refreshCookie(res, 'customer')).not.toBe(refreshCookie(loginRes, 'customer'));
    expect((await me(app, loginBodyOf(res).accessToken)).status).toBe(200);
  });

  // T23 test 8: cùng hành vi cho cookie của từng app.
  it.each([
    ['admin', admin],
    ['customer', customer],
  ] as const)(
    '%s: dùng lại cookie cũ → 401 và cookie mới cũng bị vô hiệu (thu hồi cả family)',
    async (audience, account) => {
      const loginRes = await login(app, account.email, account.password, audience);
      const oldCookie = refreshCookie(loginRes, audience);

      const rotated = await refresh(app, audience, oldCookie);
      expect(rotated.status).toBe(200);
      const newCookie = refreshCookie(rotated, audience);

      const reused = await refresh(app, audience, oldCookie);
      expect(reused.status).toBe(401);
      expect(errorOf(reused).code).toBe('UNAUTHORIZED');

      const afterReuse = await refresh(app, audience, newCookie);
      expect(afterReuse.status).toBe(401);
    },
  );

  it('thu hồi family không ảnh hưởng phiên đăng nhập khác của cùng user', async () => {
    const sessionA = await login(app, admin.email, admin.password, 'admin');
    const sessionB = await login(app, admin.email, admin.password, 'admin');
    const cookieA = refreshCookie(sessionA, 'admin');

    await refresh(app, 'admin', cookieA);
    await refresh(app, 'admin', cookieA); // dùng lại → thu hồi family A

    expect((await refresh(app, 'admin', refreshCookie(sessionB, 'admin'))).status).toBe(200);
  });

  it('không có cookie → 401', async () => {
    const res = await refresh(app, 'customer');

    expect(res.status).toBe(401);
  });

  it('cookie lạ → 401 và cookie bị xoá', async () => {
    const res = await refresh(app, 'customer', `${REFRESH_COOKIES.customer}=khong-ton-tai`);

    expect(res.status).toBe(401);
    expect(refreshSetCookie(res, 'customer')).toMatch(CLEARED);
  });

  it('refresh token hết hạn (sau 7 ngày) → 401', async () => {
    const time = fakeClock(new Date('2026-12-10T03:00:00.000Z'));
    const timedApp = createTestApp(db.prisma, { clock: time.clock });
    const loginRes = await login(timedApp, customer.email, customer.password, 'customer');

    time.advance(LIMITS.REFRESH_TOKEN_TTL_SEC * 1000 + 1000);
    expect((await refresh(timedApp, 'customer', refreshCookie(loginRes, 'customer'))).status).toBe(
      401,
    );
  });

  it('hai request refresh song song cùng cookie → đúng một 200, sau đó cả family bị thu hồi', async () => {
    const loginRes = await login(app, admin.email, admin.password, 'admin');
    const cookie = refreshCookie(loginRes, 'admin');

    const results = await Promise.all([
      refresh(app, 'admin', cookie),
      refresh(app, 'admin', cookie),
    ]);
    const statuses = results.map((r) => r.status).sort();
    expect(statuses).toEqual([200, 401]);

    // Bên thắng cũng mất phiên: đây là lý do frontend phải gộp refresh (D-104).
    const winner = results.find((r) => r.status === 200);
    if (!winner) throw new Error('Không có request nào thắng');
    expect((await refresh(app, 'admin', refreshCookie(winner, 'admin'))).status).toBe(401);
  });

  it('Origin không được phép → 403 và token không bị xoay', async () => {
    const loginRes = await login(app, customer.email, customer.password, 'customer');
    const cookie = refreshCookie(loginRes, 'customer');

    const blocked = await refresh(app, 'customer', cookie).set(
      'Origin',
      'https://trang-la.example',
    );
    expect(blocked.status).toBe(403);
    expect(errorOf(blocked).code).toBe('FORBIDDEN');

    const allowed = await refresh(app, 'customer', cookie).set('Origin', ALLOWED_ORIGIN);
    expect(allowed.status).toBe(200);
  });
});

// ---------- 7. Logout ----------

describe('POST /auth/logout', () => {
  it('logout → 204, cookie bị xoá; refresh sau đó → 401', async () => {
    const loginRes = await login(app, customer.email, customer.password, 'customer');
    const cookie = refreshCookie(loginRes, 'customer');

    const res = await logout(app, 'customer', cookie);
    expect(res.status).toBe(204);
    expect(refreshSetCookie(res, 'customer')).toMatch(CLEARED);

    expect((await refresh(app, 'customer', cookie)).status).toBe(401);
  });

  it('không có cookie vẫn 204', async () => {
    const res = await logout(app, 'customer');

    expect(res.status).toBe(204);
  });

  it('Origin không được phép → 403, phiên vẫn còn', async () => {
    const loginRes = await login(app, customer.email, customer.password, 'customer');
    const cookie = refreshCookie(loginRes, 'customer');

    const res = await logout(app, 'customer', cookie).set('Origin', 'https://trang-la.example');
    expect(res.status).toBe(403);
    expect((await refresh(app, 'customer', cookie)).status).toBe(200);
  });
});

// ---------- T23: đăng nhập theo audience, cookie refresh tách theo app ----------

/** Số refresh token của một user trong DB (mọi trạng thái). */
function tokenCount(email: string): Promise<number> {
  return db.prisma.refreshToken.count({ where: { user: { email } } });
}

describe('T23: đăng nhập theo audience', () => {
  it('(1) admin + audience admin → 200, cookie sp_refresh_admin, không có sp_refresh', async () => {
    const res = await login(app, admin.email, admin.password, 'admin');

    expect(res.status).toBe(200);
    expect(loginBodyOf(res).user.role).toBe('admin');
    const cookie = refreshSetCookie(res, 'admin');
    expect(cookie).toMatch(/;\s*HttpOnly/i);
    expect(cookie).toMatch(/;\s*Path=\/auth/);
    expect(refreshSetCookie(res, 'customer')).toBeUndefined();
    expect(setCookies(res)).toHaveLength(1);
  });

  it('(2) khách + audience customer → 200, cookie sp_refresh, không có sp_refresh_admin', async () => {
    const res = await login(app, customer.email, customer.password, 'customer');

    expect(res.status).toBe(200);
    expect(loginBodyOf(res).user.role).toBe('customer');
    expect(refreshSetCookie(res, 'customer')).toMatch(/;\s*HttpOnly/i);
    expect(refreshSetCookie(res, 'admin')).toBeUndefined();
    expect(setCookies(res)).toHaveLength(1);
  });

  it('production: sp_refresh_admin cũng Secure + SameSite=None (D-009)', async () => {
    const prodApp = createTestApp(db.prisma, { env: testEnv({ NODE_ENV: 'production' }) });
    const res = await login(prodApp, admin.email, admin.password, 'admin');

    const cookie = refreshSetCookie(res, 'admin');
    expect(cookie).toMatch(/;\s*Secure/i);
    expect(cookie).toMatch(/;\s*SameSite=None/i);
  });

  it.each([
    ['khách đăng nhập trang quản trị', customer, 'admin'],
    ['admin đăng nhập cổng khách hàng', admin, 'customer'],
  ] as const)(
    '(3) %s → 403 FORBIDDEN, không Set-Cookie, không tạo refresh token',
    async (_label, account, audience) => {
      const before = await tokenCount(account.email);

      const res = await login(app, account.email, account.password, audience);

      expect(res.status).toBe(403);
      expect(errorOf(res)).toEqual({
        code: 'FORBIDDEN',
        message: WRONG_AUDIENCE_MESSAGES[audience],
      });
      expect(res.headers['set-cookie']).toBeUndefined();
      expect(await tokenCount(account.email)).toBe(before);
    },
  );

  it('(3) 403 không xoá cookie đang có của app kia (không có Set-Cookie dù request gửi kèm cookie)', async () => {
    const customerCookie = refreshCookie(
      await login(app, customer.email, customer.password, 'customer'),
      'customer',
    );

    const res = await request(app)
      .post('/auth/login')
      .set('Cookie', customerCookie)
      .send({ email: customer.email, password: customer.password, audience: 'admin' });

    expect(res.status).toBe(403);
    expect(res.headers['set-cookie']).toBeUndefined();
    expect((await refresh(app, 'customer', customerCookie)).status).toBe(200);
  });

  it.each([
    ['khách, sai mật khẩu, audience admin', customer.email, 'admin'],
    ['admin, sai mật khẩu, audience customer', admin.email, 'customer'],
    ['email không tồn tại, audience customer', 'khong-ton-tai@shoppulse.dev', 'customer'],
  ] as const)('(4) %s → 401 giống hệt sai mật khẩu thường', async (_label, email, audience) => {
    const baseline = await login(app, admin.email, 'SaiMatKhau@1', 'admin');

    const res = await login(app, email, 'SaiMatKhau@1', audience);

    expect(res.status).toBe(401);
    expect(errorOf(res)).toEqual({ code: 'UNAUTHORIZED', message: INVALID_CREDENTIALS_MESSAGE });
    expect(res.text).toBe(baseline.text);
    expect(res.headers['set-cookie']).toBeUndefined();
  });
});

describe('T23: audience bắt buộc (5)', () => {
  it('login thiếu audience → 400 VALIDATION, chỉ ra field audience', async () => {
    const res = await request(app)
      .post('/auth/login')
      .send({ email: admin.email, password: admin.password });

    expect(res.status).toBe(400);
    expect(errorOf(res).code).toBe('VALIDATION');
    expect(issuesOf(res).map((issue) => issue.path)).toContain('audience');
    expect(res.headers['set-cookie']).toBeUndefined();
  });

  it.each(['/auth/refresh', '/auth/logout'])(
    '%s thiếu audience → 400 VALIDATION, cookie không bị đụng tới',
    async (path) => {
      const cookie = refreshCookie(
        await login(app, customer.email, customer.password, 'customer'),
        'customer',
      );

      const res = await request(app).post(path).set('Cookie', cookie).send({});

      expect(res.status).toBe(400);
      expect(errorOf(res).code).toBe('VALIDATION');
      expect(issuesOf(res).map((issue) => issue.path)).toContain('audience');
      expect(res.headers['set-cookie']).toBeUndefined();
      // Token không bị xoay hay thu hồi: vẫn refresh được đúng một lần với chính cookie đó.
      expect((await refresh(app, 'customer', cookie)).status).toBe(200);
    },
  );

  it.each(['/auth/refresh', '/auth/logout'])('%s audience lạ → 400 VALIDATION', async (path) => {
    const res = await request(app).post(path).send({ audience: 'staff' });

    expect(res.status).toBe(400);
    expect(errorOf(res).code).toBe('VALIDATION');
  });

  it.each(['/auth/refresh', '/auth/logout'])(
    '%s body text/plain (form của trang lạ, không qua preflight) → 400, phiên vẫn còn',
    async (path) => {
      const cookie = refreshCookie(
        await login(app, customer.email, customer.password, 'customer'),
        'customer',
      );

      const res = await request(app)
        .post(path)
        .set('Cookie', cookie)
        .set('Content-Type', 'text/plain')
        .send(JSON.stringify({ audience: 'customer' }));

      expect(res.status).toBe(400);
      expect((await refresh(app, 'customer', cookie)).status).toBe(200);
    },
  );
});

describe('T23: một trình duyệt, hai phiên độc lập', () => {
  /** Đăng nhập cả hai app; trả header Cookie mà trình duyệt sẽ gửi tới /auth. */
  async function loginBoth() {
    const adminCookie = refreshCookie(
      await login(app, admin.email, admin.password, 'admin'),
      'admin',
    );
    const customerCookie = refreshCookie(
      await login(app, customer.email, customer.password, 'customer'),
      'customer',
    );
    return { adminCookie, customerCookie, jar: `${adminCookie}; ${customerCookie}` };
  }

  const cookiesOf = { admin: 'adminCookie', customer: 'customerCookie' } as const;
  const other = { admin: 'customer', customer: 'admin' } as const;

  it.each(['admin', 'customer'] as const)(
    '(6) refresh %s (gửi cả hai cookie) chỉ xoay vòng cookie của chính app đó',
    async (audience) => {
      const cookies = await loginBoth();

      const res = await refresh(app, audience, cookies.jar);

      expect(res.status).toBe(200);
      expect(loginBodyOf(res).user.role).toBe(audience);
      expect(refreshCookie(res, audience)).not.toBe(cookies[cookiesOf[audience]]);
      expect(refreshSetCookie(res, other[audience])).toBeUndefined();
      // Cookie của app kia vẫn dùng được.
      const untouched = cookies[cookiesOf[other[audience]]];
      expect((await refresh(app, other[audience], untouched)).status).toBe(200);
    },
  );

  it.each(['admin', 'customer'] as const)(
    '(6) logout %s chỉ xoá cookie của chính app đó; app kia refresh vẫn 200',
    async (audience) => {
      const cookies = await loginBoth();

      const res = await logout(app, audience, cookies.jar);

      expect(res.status).toBe(204);
      expect(refreshSetCookie(res, audience)).toMatch(CLEARED);
      expect(refreshSetCookie(res, other[audience])).toBeUndefined();
      expect((await refresh(app, audience, cookies[cookiesOf[audience]])).status).toBe(401);
      expect((await refresh(app, other[audience], cookies.jar)).status).toBe(200);
    },
  );

  it.each([
    ['token admin trong sp_refresh, refresh customer', admin, 'admin', 'customer'],
    ['token khách trong sp_refresh_admin, refresh admin', customer, 'customer', 'admin'],
  ] as const)(
    '(7) %s → 401, xoá cookie đó, thu hồi cả family',
    async (_label, account, owner, audience) => {
      const loginRes = await login(app, account.email, account.password, owner);
      const ownCookie = refreshCookie(loginRes, owner);
      const familyId = (
        await db.prisma.refreshToken.findFirstOrThrow({
          where: { user: { email: account.email } },
          orderBy: { createdAt: 'desc' },
        })
      ).familyId;

      const res = await refresh(app, audience, moveCookie(ownCookie, audience));

      expect(res.status).toBe(401);
      expect(errorOf(res).code).toBe('UNAUTHORIZED');
      expect(refreshSetCookie(res, audience)).toMatch(CLEARED);
      expect(refreshSetCookie(res, owner)).toBeUndefined();
      const live = await db.prisma.refreshToken.count({ where: { familyId, revokedAt: null } });
      expect(live).toBe(0);
      // Ngay cả đúng cookie, đúng audience cũng không dùng lại được nữa.
      expect((await refresh(app, owner, ownCookie)).status).toBe(401);
    },
  );
});

// ---------- 8. Phân quyền ----------

// Route tạm /admin-only-ping của T03 đã xoá ở T04; kiểm tra phân quyền trên route admin thật.
describe('phân quyền: GET /orders (chỉ admin)', () => {
  it('admin → 200', async () => {
    const body = loginBodyOf(await login(app, admin.email, admin.password, 'admin'));
    const res = await request(app)
      .get('/orders')
      .set('Authorization', `Bearer ${body.accessToken}`);

    expect(res.status).toBe(200);
  });

  it('khách → 403 FORBIDDEN', async () => {
    const body = loginBodyOf(await login(app, customer.email, customer.password, 'customer'));
    const res = await request(app)
      .get('/orders')
      .set('Authorization', `Bearer ${body.accessToken}`);

    expect(res.status).toBe(403);
    expect(errorOf(res).code).toBe('FORBIDDEN');
  });

  it('không token → 401', async () => {
    const res = await request(app).get('/orders');

    expect(res.status).toBe(401);
  });
});

// ---------- 9. Rate limit ----------

describe('rate limit đăng nhập', () => {
  it('sai 6 lần liên tiếp → lần thứ 6 nhận 429 RATE_LIMITED', async () => {
    // Giới hạn mặc định (5/phút/IP) với store riêng của app này.
    const limitedApp = createTestApp(db.prisma, { loginRateLimit: undefined });

    for (let i = 1; i <= 5; i++) {
      const res = await login(limitedApp, admin.email, `Sai@${i}`, 'admin');
      expect(res.status, `lần ${i}`).toBe(401);
    }
    const sixth = await login(limitedApp, admin.email, 'Sai@6', 'admin');

    expect(sixth.status).toBe(429);
    expect(errorOf(sixth).code).toBe('RATE_LIMITED');
  });

  it('lần bị 403 vì sai vai trò vẫn được đếm: 5 lần 403 → lần thứ 6 nhận 429', async () => {
    const limitedApp = createTestApp(db.prisma, { loginRateLimit: undefined });

    for (let i = 1; i <= 5; i++) {
      const res = await login(limitedApp, customer.email, customer.password, 'admin');
      expect(res.status, `lần ${i}`).toBe(403);
    }
    const sixth = await login(limitedApp, customer.email, customer.password, 'admin');

    expect(sixth.status).toBe(429);
    expect(errorOf(sixth).code).toBe('RATE_LIMITED');
  });

  it('mỗi app có store riêng: app khác không bị ảnh hưởng', async () => {
    const res = await login(app, admin.email, admin.password, 'admin');

    expect(res.status).toBe(200);
  });
});

// ---------- CORS ----------

describe('CORS', () => {
  it('origin được phép → có Access-Control-Allow-Origin và credentials', async () => {
    const res = await request(app)
      .options('/auth/login')
      .set('Origin', ALLOWED_ORIGIN)
      .set('Access-Control-Request-Method', 'POST');

    expect(res.headers['access-control-allow-origin']).toBe(ALLOWED_ORIGIN);
    expect(res.headers['access-control-allow-credentials']).toBe('true');
  });

  it('origin lạ → không có Access-Control-Allow-Origin', async () => {
    const res = await request(app).get('/health').set('Origin', 'https://trang-la.example');

    expect(res.headers['access-control-allow-origin']).toBeUndefined();
  });

  // T23: refresh/logout có body JSON → trình duyệt gửi preflight trước request thật.
  describe.each(['/auth/refresh', '/auth/logout'])('preflight %s', (path) => {
    const preflight = (origin: string) =>
      request(app)
        .options(path)
        .set('Origin', origin)
        .set('Access-Control-Request-Method', 'POST')
        .set('Access-Control-Request-Headers', 'content-type');

    it('origin được phép → 204, cho phép POST, Content-Type và credentials', async () => {
      const res = await preflight(ALLOWED_ORIGIN);

      expect(res.status).toBe(204);
      expect(res.headers['access-control-allow-origin']).toBe(ALLOWED_ORIGIN);
      expect(res.headers['access-control-allow-credentials']).toBe('true');
      expect(String(res.headers['access-control-allow-methods']).split(',')).toContain('POST');
      expect(String(res.headers['access-control-allow-headers']).toLowerCase()).toContain(
        'content-type',
      );
    });

    it('origin lạ → không có header CORS (trình duyệt không gửi request thật)', async () => {
      const res = await preflight('https://trang-la.example');

      expect(res.headers['access-control-allow-origin']).toBeUndefined();
      expect(res.headers['access-control-allow-credentials']).toBeUndefined();
    });

    it('request thật từ origin được phép có header CORS để trình duyệt đọc response', async () => {
      const cookie = refreshCookie(
        await login(app, customer.email, customer.password, 'customer'),
        'customer',
      );
      const res = await request(app)
        .post(path)
        .set('Origin', ALLOWED_ORIGIN)
        .set('Cookie', cookie)
        .send({ audience: 'customer' });

      expect([200, 204]).toContain(res.status);
      expect(res.headers['access-control-allow-origin']).toBe(ALLOWED_ORIGIN);
      expect(res.headers['access-control-allow-credentials']).toBe('true');
    });

    it('origin lạ, body thiếu audience → vẫn 403 (D-018 kiểm tra trước validate)', async () => {
      const res = await request(app).post(path).set('Origin', 'https://trang-la.example').send({});

      expect(res.status).toBe(403);
      expect(errorOf(res).code).toBe('FORBIDDEN');
    });
  });
});

// ---------- Race ở tầng service ----------

describe('authService.refresh song song (race thật)', () => {
  it('hai lời gọi đọc token cùng lúc → chỉ một lời gọi xoay được, bên kia bị coi là dùng lại', async () => {
    // Gọi thẳng service: cả hai cùng đọc token khi nó còn hợp lệ rồi mới vào transaction,
    // nên chỉ điều kiện `revokedAt = null` trong updateMany phân định được bên thắng.
    const authService = createAuthService({ prisma: db.prisma, jwtSecret: TEST_JWT_SECRET });
    const session = await authService.login(admin.email, admin.password, 'admin');

    const results = await Promise.allSettled([
      authService.refresh(session.refreshToken, 'admin'),
      authService.refresh(session.refreshToken, 'admin'),
    ]);

    const fulfilled = results.filter((r) => r.status === 'fulfilled');
    const rejected = results.filter((r) => r.status === 'rejected');
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect(rejected[0]?.reason).toMatchObject({ status: 401, code: 'UNAUTHORIZED' });

    const winner = fulfilled[0];
    if (winner?.status !== 'fulfilled') throw new Error('Không có lời gọi nào thắng');
    await expect(authService.refresh(winner.value.refreshToken, 'admin')).rejects.toMatchObject({
      status: 401,
    });
  });
});
