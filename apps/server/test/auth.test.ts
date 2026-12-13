import { LIMITS, authUserSchema } from '@shoppulse/shared-types';
import { SignJWT } from 'jose';
import request, { type Response } from 'supertest';
import { afterAll, describe, expect, it } from 'vitest';

import { DEMO_ACCOUNTS } from '../prisma/seed.js';
import {
  INVALID_CREDENTIALS_MESSAGE,
  createAuthService,
} from '../src/modules/auth/auth.service.js';
import { REFRESH_COOKIE } from '../src/modules/auth/cookies.js';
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

/** Dòng Set-Cookie của sp_refresh (nếu có). */
function refreshSetCookie(res: Response): string | undefined {
  return setCookies(res).find((line) => line.startsWith(`${REFRESH_COOKIE}=`));
}

/** Giá trị gửi lại trong header Cookie: `sp_refresh=<token>`. */
function refreshCookie(res: Response): string {
  const line = refreshSetCookie(res);
  const pair = line?.split(';')[0];
  if (!pair || pair === `${REFRESH_COOKIE}=`) throw new Error('Response không có cookie refresh');
  return pair;
}

function login(target: Parameters<typeof request>[0], email: string, password: string) {
  return request(target).post('/auth/login').send({ email, password });
}

function refresh(target: Parameters<typeof request>[0], cookie?: string) {
  const req = request(target).post('/auth/refresh');
  return cookie === undefined ? req : req.set('Cookie', cookie);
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
    const res = await login(app, admin.email, admin.password);

    expect(res.status).toBe(200);
    expect(typeof loginBodyOf(res).accessToken).toBe('string');
    expect(loginBodyOf(res).accessToken.split('.')).toHaveLength(3);
    const user = authUserSchema.parse(loginBodyOf(res).user);
    expect(user).toMatchObject({ email: admin.email, role: 'admin', customerId: null });

    const cookie = refreshSetCookie(res);
    expect(cookie).toBeDefined();
    expect(cookie).toMatch(/;\s*HttpOnly/i);
    expect(cookie).toMatch(/;\s*Path=\/auth/);
    expect(cookie).toMatch(new RegExp(`;\\s*Max-Age=${LIMITS.REFRESH_TOKEN_TTL_SEC}`));
    // Dev/test: SameSite=Lax, không Secure.
    expect(cookie).toMatch(/;\s*SameSite=Lax/i);
    expect(cookie).not.toMatch(/;\s*Secure/i);
  });

  it('khách đăng nhập đúng → 200, user customer có customerId', async () => {
    const res = await login(app, customer.email, customer.password);

    expect(res.status).toBe(200);
    const user = authUserSchema.parse(loginBodyOf(res).user);
    expect(user.role).toBe('customer');
    expect(user.customerId).toEqual(expect.any(String));
    expect(refreshSetCookie(res)).toMatch(/HttpOnly/i);
  });

  it('production: cookie có Secure và SameSite=None (frontend khác domain)', async () => {
    const prodApp = createTestApp(db.prisma, {
      env: testEnv({ NODE_ENV: 'production' }),
    });
    const res = await login(prodApp, admin.email, admin.password);

    expect(res.status).toBe(200);
    const cookie = refreshSetCookie(res);
    expect(cookie).toMatch(/;\s*Secure/i);
    expect(cookie).toMatch(/;\s*SameSite=None/i);
  });

  // ---------- 2. Sai email / sai mật khẩu ----------

  it('sai mật khẩu và email không tồn tại → cùng 401, cùng body', async () => {
    const wrongPassword = await login(app, admin.email, 'SaiMatKhau@1');
    const unknownEmail = await login(app, 'khong-ton-tai@shoppulse.dev', 'SaiMatKhau@1');

    expect(wrongPassword.status).toBe(401);
    expect(unknownEmail.status).toBe(401);
    expect(errorOf(wrongPassword)).toEqual({
      code: 'UNAUTHORIZED',
      message: INVALID_CREDENTIALS_MESSAGE,
    });
    expect(errorOf(unknownEmail)).toEqual(errorOf(wrongPassword));
    expect(unknownEmail.text).toBe(wrongPassword.text);
    expect(refreshSetCookie(wrongPassword)).toBeUndefined();
  });

  // ---------- 3. Body sai ----------

  it('thiếu email → 400 VALIDATION kèm details', async () => {
    const res = await request(app).post('/auth/login').send({ password: 'x' });

    expect(res.status).toBe(400);
    expect(errorOf(res).code).toBe('VALIDATION');
    expect(issuesOf(res).map((issue) => issue.path)).toContain('email');
  });

  it('email sai định dạng → 400 VALIDATION', async () => {
    const res = await login(app, 'khong-phai-email', 'x');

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
    const res = await login(app, '  ADMIN@shoppulse.dev ', admin.password);

    expect(res.status).toBe(200);
    expect(loginBodyOf(res).user.email).toBe(admin.email);
  });
});

// ---------- 5. /auth/me ----------

describe('GET /auth/me', () => {
  it('có token → 200 { user }', async () => {
    const body = loginBodyOf(await login(app, customer.email, customer.password));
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
    const body = loginBodyOf(await login(app, admin.email, admin.password));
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
    const body = loginBodyOf(await login(timedApp, admin.email, admin.password));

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
    const loginRes = await login(app, customer.email, customer.password);
    const res = await refresh(app, refreshCookie(loginRes));

    expect(res.status).toBe(200);
    expect(loginBodyOf(res).user).toEqual(loginBodyOf(loginRes).user);
    expect(refreshCookie(res)).not.toBe(refreshCookie(loginRes));
    expect((await me(app, loginBodyOf(res).accessToken)).status).toBe(200);
  });

  it('dùng lại cookie cũ → 401 và cookie mới cũng bị vô hiệu (thu hồi cả family)', async () => {
    const loginRes = await login(app, admin.email, admin.password);
    const oldCookie = refreshCookie(loginRes);

    const rotated = await refresh(app, oldCookie);
    expect(rotated.status).toBe(200);
    const newCookie = refreshCookie(rotated);

    const reused = await refresh(app, oldCookie);
    expect(reused.status).toBe(401);
    expect(errorOf(reused).code).toBe('UNAUTHORIZED');

    const afterReuse = await refresh(app, newCookie);
    expect(afterReuse.status).toBe(401);
  });

  it('thu hồi family không ảnh hưởng phiên đăng nhập khác của cùng user', async () => {
    const sessionA = await login(app, admin.email, admin.password);
    const sessionB = await login(app, admin.email, admin.password);
    const cookieA = refreshCookie(sessionA);

    await refresh(app, cookieA);
    await refresh(app, cookieA); // dùng lại → thu hồi family A

    expect((await refresh(app, refreshCookie(sessionB))).status).toBe(200);
  });

  it('không có cookie → 401', async () => {
    const res = await refresh(app);

    expect(res.status).toBe(401);
  });

  it('cookie lạ → 401 và cookie bị xoá', async () => {
    const res = await refresh(app, `${REFRESH_COOKIE}=khong-ton-tai`);

    expect(res.status).toBe(401);
    expect(refreshSetCookie(res)).toMatch(/Expires=Thu, 01 Jan 1970/);
  });

  it('refresh token hết hạn (sau 7 ngày) → 401', async () => {
    const time = fakeClock(new Date('2026-12-10T03:00:00.000Z'));
    const timedApp = createTestApp(db.prisma, { clock: time.clock });
    const loginRes = await login(timedApp, customer.email, customer.password);

    time.advance(LIMITS.REFRESH_TOKEN_TTL_SEC * 1000 + 1000);
    expect((await refresh(timedApp, refreshCookie(loginRes))).status).toBe(401);
  });

  it('hai request refresh song song cùng cookie → đúng một 200, sau đó cả family bị thu hồi', async () => {
    const loginRes = await login(app, admin.email, admin.password);
    const cookie = refreshCookie(loginRes);

    const results = await Promise.all([refresh(app, cookie), refresh(app, cookie)]);
    const statuses = results.map((r) => r.status).sort();
    expect(statuses).toEqual([200, 401]);

    // Bên thắng cũng mất phiên: đây là lý do frontend phải gộp refresh (D-104).
    const winner = results.find((r) => r.status === 200);
    if (!winner) throw new Error('Không có request nào thắng');
    expect((await refresh(app, refreshCookie(winner))).status).toBe(401);
  });

  it('Origin không được phép → 403 và token không bị xoay', async () => {
    const loginRes = await login(app, customer.email, customer.password);
    const cookie = refreshCookie(loginRes);

    const blocked = await refresh(app, cookie).set('Origin', 'https://trang-la.example');
    expect(blocked.status).toBe(403);
    expect(errorOf(blocked).code).toBe('FORBIDDEN');

    const allowed = await refresh(app, cookie).set('Origin', ALLOWED_ORIGIN);
    expect(allowed.status).toBe(200);
  });
});

// ---------- 7. Logout ----------

describe('POST /auth/logout', () => {
  it('logout → 204, cookie bị xoá; refresh sau đó → 401', async () => {
    const loginRes = await login(app, customer.email, customer.password);
    const cookie = refreshCookie(loginRes);

    const res = await request(app).post('/auth/logout').set('Cookie', cookie);
    expect(res.status).toBe(204);
    expect(refreshSetCookie(res)).toMatch(/Expires=Thu, 01 Jan 1970/);

    expect((await refresh(app, cookie)).status).toBe(401);
  });

  it('không có cookie vẫn 204', async () => {
    const res = await request(app).post('/auth/logout');

    expect(res.status).toBe(204);
  });

  it('Origin không được phép → 403, phiên vẫn còn', async () => {
    const loginRes = await login(app, customer.email, customer.password);
    const cookie = refreshCookie(loginRes);

    const res = await request(app)
      .post('/auth/logout')
      .set('Cookie', cookie)
      .set('Origin', 'https://trang-la.example');
    expect(res.status).toBe(403);
    expect((await refresh(app, cookie)).status).toBe(200);
  });
});

// ---------- 8. Phân quyền ----------

// Route tạm /admin-only-ping của T03 đã xoá ở T04; kiểm tra phân quyền trên route admin thật.
describe('phân quyền: GET /orders (chỉ admin)', () => {
  it('admin → 200', async () => {
    const body = loginBodyOf(await login(app, admin.email, admin.password));
    const res = await request(app)
      .get('/orders')
      .set('Authorization', `Bearer ${body.accessToken}`);

    expect(res.status).toBe(200);
  });

  it('khách → 403 FORBIDDEN', async () => {
    const body = loginBodyOf(await login(app, customer.email, customer.password));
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
      const res = await login(limitedApp, admin.email, `Sai@${i}`);
      expect(res.status, `lần ${i}`).toBe(401);
    }
    const sixth = await login(limitedApp, admin.email, 'Sai@6');

    expect(sixth.status).toBe(429);
    expect(errorOf(sixth).code).toBe('RATE_LIMITED');
  });

  it('mỗi app có store riêng: app khác không bị ảnh hưởng', async () => {
    const res = await login(app, admin.email, admin.password);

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
});

// ---------- Race ở tầng service ----------

describe('authService.refresh song song (race thật)', () => {
  it('hai lời gọi đọc token cùng lúc → chỉ một lời gọi xoay được, bên kia bị coi là dùng lại', async () => {
    // Gọi thẳng service: cả hai cùng đọc token khi nó còn hợp lệ rồi mới vào transaction,
    // nên chỉ điều kiện `revokedAt = null` trong updateMany phân định được bên thắng.
    const authService = createAuthService({ prisma: db.prisma, jwtSecret: TEST_JWT_SECRET });
    const session = await authService.login(admin.email, admin.password);

    const results = await Promise.allSettled([
      authService.refresh(session.refreshToken),
      authService.refresh(session.refreshToken),
    ]);

    const fulfilled = results.filter((r) => r.status === 'fulfilled');
    const rejected = results.filter((r) => r.status === 'rejected');
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect(rejected[0]?.reason).toMatchObject({ status: 401, code: 'UNAUTHORIZED' });

    const winner = fulfilled[0];
    if (winner?.status !== 'fulfilled') throw new Error('Không có lời gọi nào thắng');
    await expect(authService.refresh(winner.value.refreshToken)).rejects.toMatchObject({
      status: 401,
    });
  });
});
