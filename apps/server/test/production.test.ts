/**
 * Cấu hình chỉ có ở production (T22A):
 * - `trust proxy` theo `TRUST_PROXY_HOPS` → rate limit đăng nhập đếm theo IP thật (D-114);
 * - cookie refresh có `Partitioned` (CHIPS) cả lúc đặt lẫn lúc xoá (D-114).
 * Kiểm kết quả qua status và header, không spy cấu hình Express.
 */
import request, { type Response } from 'supertest';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DEMO_ACCOUNTS } from '../prisma/seed.js';
import type { Env } from '../src/config/env.js';
import { REFRESH_COOKIES } from '../src/modules/auth/cookies.js';
import { createTestApp, createTestDb, testEnv } from './setup.js';

const db = createTestDb('production');

afterAll(async () => {
  await db.cleanup();
});

const { admin } = DEMO_ACCOUNTS;
const ADMIN_COOKIE = REFRESH_COOKIES.admin;
/** Cookie đã hết hiệu lực: server gửi lại với ngày hết hạn 1970. */
const CLEARED = /Expires=Thu, 01 Jan 1970/;

type Target = Parameters<typeof request>[0];

/** App với giới hạn đăng nhập mặc định (5 lần/phút/IP) và store riêng. */
function appWith(env: Partial<Env>): Target {
  return createTestApp(db.prisma, { env: testEnv(env), loginRateLimit: undefined });
}

function wrongLogin(target: Target, forwardedFor?: string) {
  const req = request(target).post('/auth/login');
  const withHeader = forwardedFor === undefined ? req : req.set('X-Forwarded-For', forwardedFor);
  return withHeader.send({ email: admin.email, password: 'Sai@12345', audience: 'admin' });
}

/** Gọi 5 lần sai từ cùng `forwardedFor`, mỗi lần phải là 401 (chưa chạm giới hạn). */
async function useUpLimit(target: Target, forwardedFor: string): Promise<void> {
  for (let i = 1; i <= 5; i++) {
    const res = await wrongLogin(target, forwardedFor);
    expect(res.status, `lần ${i} từ ${forwardedFor}`).toBe(401);
  }
}

function setCookies(res: Response): string[] {
  const header = res.headers['set-cookie'];
  if (header === undefined) return [];
  return Array.isArray(header) ? header : [header];
}

function refreshSetCookie(res: Response): string | undefined {
  return setCookies(res).find((line) => line.startsWith(`${ADMIN_COOKIE}=`));
}

// ---------- trust proxy + rate limit ----------

describe('production: rate limit đăng nhập theo IP thật sau proxy (TRUST_PROXY_HOPS = 1)', () => {
  it('cùng IP client → lần thứ 6 nhận 429', async () => {
    const app = appWith({ NODE_ENV: 'production' });
    await useUpLimit(app, '203.0.113.1');

    expect((await wrongLogin(app, '203.0.113.1')).status).toBe(429);
  });

  it('IP client khác → bucket riêng, không bị 429 vì người khác', async () => {
    const app = appWith({ NODE_ENV: 'production' });
    await useUpLimit(app, '203.0.113.1');

    expect((await wrongLogin(app, '203.0.113.2')).status).toBe(401);
  });

  it('client tự chèn IP giả bên trái X-Forwarded-For → vẫn bị đếm theo IP proxy ghi vào', async () => {
    const app = appWith({ NODE_ENV: 'production' });
    await useUpLimit(app, '203.0.113.1');

    const spoofed = await wrongLogin(app, '198.51.100.7, 203.0.113.1');

    expect(spoofed.status).toBe(429);
  });

  it('TRUST_PROXY_HOPS = 2 (CDN + edge): đếm theo IP client, không theo IP của CDN', async () => {
    const app = appWith({ NODE_ENV: 'production', TRUST_PROXY_HOPS: 2 });
    await useUpLimit(app, '203.0.113.1, 10.0.0.1');

    // Cùng client đi qua node CDN khác vẫn chung bucket; client khác qua cùng node CDN thì không.
    expect((await wrongLogin(app, '203.0.113.1, 10.0.0.2')).status).toBe(429);
    expect((await wrongLogin(app, '203.0.113.2, 10.0.0.1')).status).toBe(401);
  });
});

describe('ngoài production: không tin X-Forwarded-For', () => {
  beforeEach(() => {
    // express-rate-limit báo ERR_ERL_UNEXPECTED_X_FORWARDED_FOR qua console.error khi thấy header
    // này mà app không bật trust proxy: đó đúng là tình huống test dựng ra, chỉ giữ output gọn.
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('đổi X-Forwarded-For không lách được giới hạn: lần thứ 6 vẫn 429', async () => {
    const app = appWith({ NODE_ENV: 'development' });
    for (let i = 1; i <= 5; i++) {
      const res = await wrongLogin(app, `203.0.113.${i}`);
      expect(res.status, `lần ${i}`).toBe(401);
    }

    expect((await wrongLogin(app, '203.0.113.99')).status).toBe(429);
  });
});

// ---------- Cookie Partitioned (CHIPS) ----------

describe('cookie refresh ở production có Partitioned (CHIPS)', () => {
  const prodApp = createTestApp(db.prisma, { env: testEnv({ NODE_ENV: 'production' }) });

  it('đăng nhập → Set-Cookie có Partitioned, Secure, SameSite=None, HttpOnly', async () => {
    const res = await request(prodApp)
      .post('/auth/login')
      .send({ email: admin.email, password: admin.password, audience: 'admin' });

    expect(res.status).toBe(200);
    const cookie = refreshSetCookie(res);
    expect(cookie).toMatch(/;\s*Partitioned/i);
    expect(cookie).toMatch(/;\s*Secure/i);
    expect(cookie).toMatch(/;\s*SameSite=None/i);
    expect(cookie).toMatch(/;\s*HttpOnly/i);
  });

  it('refresh 401 → cookie bị xoá kèm Partitioned (xoá đúng ngăn đã đặt)', async () => {
    const res = await request(prodApp)
      .post('/auth/refresh')
      .set('Cookie', `${ADMIN_COOKIE}=token-khong-ton-tai`)
      .send({ audience: 'admin' });

    expect(res.status).toBe(401);
    const cookie = refreshSetCookie(res);
    expect(cookie).toMatch(CLEARED);
    expect(cookie).toMatch(/;\s*Partitioned/i);
  });

  it('logout → cookie bị xoá kèm Partitioned', async () => {
    const res = await request(prodApp).post('/auth/logout').send({ audience: 'admin' });

    expect(res.status).toBe(204);
    const cookie = refreshSetCookie(res);
    expect(cookie).toMatch(CLEARED);
    expect(cookie).toMatch(/;\s*Partitioned/i);
  });
});

describe('cookie refresh ngoài production không có Partitioned', () => {
  const devApp = createTestApp(db.prisma, { env: testEnv({ NODE_ENV: 'development' }) });

  it('đăng nhập và xoá cookie đều không có Partitioned', async () => {
    const loginRes = await request(devApp)
      .post('/auth/login')
      .send({ email: admin.email, password: admin.password, audience: 'admin' });
    const logoutRes = await request(devApp).post('/auth/logout').send({ audience: 'admin' });

    expect(loginRes.status).toBe(200);
    expect(refreshSetCookie(loginRes)).not.toMatch(/Partitioned/i);
    expect(logoutRes.status).toBe(204);
    expect(refreshSetCookie(logoutRes)).toMatch(CLEARED);
    expect(refreshSetCookie(logoutRes)).not.toMatch(/Partitioned/i);
  });
});
