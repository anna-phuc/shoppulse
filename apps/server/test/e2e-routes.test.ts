/**
 * Endpoint chỉ dành cho E2E (T20, D-122): `POST /__e2e/orders` chỉ tồn tại khi `E2E=true`, và
 * `E2E=true` bị từ chối ở production. Env đi qua `parseEnv` thật, không dựng tay, để test cả đường
 * từ chuỗi biến môi trường tới route.
 */
import { orderSchema, ROOMS } from '@shoppulse/shared-types';
import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';

import { DEMO_ACCOUNTS } from '../prisma/seed.js';
import { DEFAULT_LOGIN_RATE_LIMIT } from '../src/app.js';
import { parseEnv, type Env } from '../src/config/env.js';
import { E2E_LOGIN_RATE_LIMIT, loginRateLimitFor } from '../src/e2e/login-rate-limit.js';
import { errorOf } from './http.js';
import {
  createTestApp,
  createTestDb,
  recordingPublisher,
  silentLogger,
  TEST_JWT_SECRET,
} from './setup.js';

const db = createTestDb('e2e-routes');
const { publisher, events } = recordingPublisher();

afterAll(async () => {
  await db.cleanup();
});

beforeEach(() => {
  events.length = 0;
});

const responseSchema = z.strictObject({ orders: z.array(orderSchema) });

function envWith(e2e: string | undefined): Env {
  const result = parseEnv({ NODE_ENV: 'test', JWT_SECRET: TEST_JWT_SECRET, E2E: e2e });
  if (!result.ok) throw new Error(result.errors.join('\n'));
  return result.env;
}

function appWith(e2e: string | undefined) {
  return createTestApp(db.prisma, { env: envWith(e2e), publisher, logger: silentLogger() });
}

const orderCount = () => db.prisma.order.count();

/** Khách thứ hai theo email: test không dùng khách đầu tiên để bắt lỗi "bỏ qua email". */
async function secondCustomer() {
  return db.prisma.customer.findFirstOrThrow({ orderBy: { email: 'asc' }, skip: 1 });
}

describe('POST /__e2e/orders khi KHÔNG bật E2E', () => {
  it.each([
    ['không đặt', undefined],
    ['"false"', 'false'],
    ['"1"', '1'],
    ['"TRUE"', 'TRUE'],
  ])('E2E %s → 404 như mọi route không tồn tại, không tạo đơn', async (_label, value) => {
    const before = await orderCount();

    const res = await request(appWith(value))
      .post('/__e2e/orders')
      .send({ customerEmail: DEMO_ACCOUNTS.customer.email });

    expect(res.status).toBe(404);
    expect(errorOf(res).code).toBe('NOT_FOUND');
    expect(await orderCount()).toBe(before);
    expect(events).toEqual([]);
  });
});

describe('POST /__e2e/orders khi E2E=true', () => {
  it('tạo count đơn pending đúng khách, qua createOrder: trừ kho, phát order:created tới admins và khách', async () => {
    const customer = await secondCustomer();
    const stockBefore = await db.prisma.product.aggregate({ _sum: { stock: true } });

    const res = await request(appWith('true'))
      .post('/__e2e/orders')
      .send({ customerEmail: customer.email.toUpperCase(), count: 3 });

    expect(res.status).toBe(201);
    const { orders } = responseSchema.parse(res.body);
    expect(orders).toHaveLength(3);
    for (const order of orders) {
      expect(order.customerId).toBe(customer.id);
      expect(order.status).toBe('pending');
      expect(order.version).toBe(1);
      expect(order.items).toHaveLength(1);
      expect(order.items[0]?.qty).toBe(1);
    }
    expect(new Set(orders.map((order) => order.code)).size).toBe(3);

    const stockAfter = await db.prisma.product.aggregate({ _sum: { stock: true } });
    expect((stockBefore._sum.stock ?? 0) - (stockAfter._sum.stock ?? 0)).toBe(3);

    const created = events.filter((event) => event.event === 'order:created');
    expect(created.map((event) => event.rooms)).toEqual(
      orders.map(() => [ROOMS.admins, ROOMS.customer(customer.id)]),
    );
    expect(created.map((event) => (event.payload as { id: string }).id)).toEqual(
      orders.map((order) => order.id),
    );
    expect(created[0]?.payload).toMatchObject({ customerName: customer.name });
  });

  it('count mặc định 1', async () => {
    const res = await request(appWith('true'))
      .post('/__e2e/orders')
      .send({ customerEmail: DEMO_ACCOUNTS.customer.email });

    expect(res.status).toBe(201);
    expect(responseSchema.parse(res.body).orders).toHaveLength(1);
  });

  it('email không có trong DB → 404, không tạo đơn', async () => {
    const before = await orderCount();

    const res = await request(appWith('true'))
      .post('/__e2e/orders')
      .send({ customerEmail: 'khong-co@example.com' });

    expect(res.status).toBe(404);
    expect(errorOf(res).code).toBe('NOT_FOUND');
    expect(await orderCount()).toBe(before);
  });

  it.each([
    ['count 0', { count: 0 }],
    ['count 11', { count: 11 }],
    ['count không nguyên', { count: 1.5 }],
    ['key lạ', { customerId: 'c_1' }],
  ])('%s → 400 VALIDATION, không tạo đơn', async (_label, extra) => {
    const before = await orderCount();

    const res = await request(appWith('true'))
      .post('/__e2e/orders')
      .send({ customerEmail: DEMO_ACCOUNTS.customer.email, ...extra });

    expect(res.status).toBe(400);
    expect(errorOf(res).code).toBe('VALIDATION');
    expect(await orderCount()).toBe(before);
  });
});

describe('cờ E2E trong env', () => {
  it('production + E2E=true → lỗi nêu tên biến (không khởi động)', () => {
    const result = parseEnv({
      NODE_ENV: 'production',
      DATABASE_URL: 'file:/data/shoppulse.db',
      JWT_SECRET: TEST_JWT_SECRET,
      ALLOWED_ORIGINS: 'https://shoppulse-admin.vercel.app',
      E2E: 'true',
    });

    expect(result.ok).toBe(false);
    expect(!result.ok && result.errors).toEqual(['E2E: không được bật khi NODE_ENV=production']);
  });

  it('production không đặt E2E vẫn hợp lệ; E2E chỉ là true hoặc không có', () => {
    const result = parseEnv({
      NODE_ENV: 'production',
      DATABASE_URL: 'file:/data/shoppulse.db',
      JWT_SECRET: TEST_JWT_SECRET,
      ALLOWED_ORIGINS: 'https://shoppulse-admin.vercel.app',
      E2E: 'false',
    });

    expect(result.ok && result.env.E2E).toBeUndefined();
    expect(envWith('true').E2E).toBe(true);
  });
});

describe('giới hạn đăng nhập theo cờ E2E', () => {
  it('chỉ nới khi bật E2E; không bật → mặc định của app (5 lần/phút)', () => {
    expect(loginRateLimitFor(envWith('true'))).toEqual(E2E_LOGIN_RATE_LIMIT);
    expect(loginRateLimitFor(envWith(undefined))).toBeUndefined();
    expect(loginRateLimitFor(envWith('1'))).toBeUndefined();
    expect(DEFAULT_LOGIN_RATE_LIMIT).toEqual({ limit: 5, windowMs: 60_000 });
  });

  it('không bật E2E: app dùng giới hạn mặc định → lần đăng nhập thứ 6 bị 429', async () => {
    const app = createTestApp(db.prisma, {
      env: envWith(undefined),
      loginRateLimit: loginRateLimitFor(envWith(undefined)),
    });
    const statuses: number[] = [];
    for (let i = 0; i < 6; i++) {
      const res = await request(app)
        .post('/auth/login')
        .send({ email: DEMO_ACCOUNTS.admin.email, password: 'Sai@12345', audience: 'admin' });
      statuses.push(res.status);
    }

    expect(statuses).toEqual([401, 401, 401, 401, 401, 429]);
  });

  it('bật E2E: 10 lần đăng nhập liên tiếp không bị 429', async () => {
    const app = createTestApp(db.prisma, {
      env: envWith('true'),
      loginRateLimit: loginRateLimitFor(envWith('true')),
    });
    for (let i = 0; i < 10; i++) {
      const res = await request(app)
        .post('/auth/login')
        .send({ email: DEMO_ACCOUNTS.admin.email, password: 'Sai@12345', audience: 'admin' });
      expect(res.status, `lần ${String(i + 1)}`).toBe(401);
    }
  });
});
