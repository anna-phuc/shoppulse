/**
 * `seedIfEmpty` (D-115): khởi động production chỉ seed khi DB trống, nên khởi động lại với cùng
 * volume không xoá dữ liệu và không làm mất phiên đăng nhập.
 */
import request, { type Response } from 'supertest';
import { afterAll, describe, expect, it } from 'vitest';

import { DEMO_ACCOUNTS, SEED_COUNTS, seed } from '../prisma/seed.js';
import type { PrismaClient } from '../src/db/client.js';
import { seedIfEmpty } from '../src/db/seed-if-empty.js';
import { verifyPassword } from '../src/modules/auth/password.js';
import { REFRESH_COOKIES } from '../src/modules/auth/cookies.js';
import { createTestApp, createTestDb, type TestDb } from './setup.js';

const NOW = new Date('2026-12-12T09:30:00.000Z');

const dbs: TestDb[] = [];
afterAll(async () => {
  await Promise.all(dbs.map((db) => db.cleanup()));
});

/** Bản sao DB mẫu (đã migrate + seed). */
function seededDb(name: string): TestDb {
  const db = createTestDb(name);
  dbs.push(db);
  return db;
}

/** DB đã migrate nhưng không có dữ liệu: xoá theo đúng thứ tự khoá ngoại như seed. */
async function emptyDb(name: string): Promise<TestDb> {
  const db = seededDb(name);
  const p = db.prisma;
  await p.message.deleteMany();
  await p.conversation.deleteMany();
  await p.orderItem.deleteMany();
  await p.order.deleteMany();
  await p.refreshToken.deleteMany();
  await p.user.deleteMany();
  await p.product.deleteMany();
  await p.customer.deleteMany();
  return db;
}

function setCookies(res: Response): string[] {
  const header = res.headers['set-cookie'];
  if (header === undefined) return [];
  return Array.isArray(header) ? header : [header];
}

function deps() {
  const messages: string[] = [];
  return {
    messages,
    deps: {
      seed: (prisma: PrismaClient) => seed(prisma, { now: NOW }),
      logger: { info: (message: string) => messages.push(message) },
    },
  };
}

async function counts(prisma: PrismaClient) {
  return {
    customers: await prisma.customer.count(),
    products: await prisma.product.count(),
    orders: await prisma.order.count(),
    users: await prisma.user.count(),
  };
}

describe('seedIfEmpty', () => {
  it('DB trống → seeded: đủ dữ liệu demo, tài khoản demo đăng nhập được', async () => {
    const { prisma } = await emptyDb('sie-empty');
    const { deps: d, messages } = deps();

    expect(await seedIfEmpty(prisma, d)).toBe('seeded');

    expect(await counts(prisma)).toEqual({
      customers: SEED_COUNTS.customers,
      products: SEED_COUNTS.products,
      orders: SEED_COUNTS.orders,
      users: 2,
    });
    const adminUser = await prisma.user.findUniqueOrThrow({
      where: { email: DEMO_ACCOUNTS.admin.email },
    });
    expect(await verifyPassword(DEMO_ACCOUNTS.admin.password, adminUser.passwordHash)).toBe(true);
    expect(messages.some((m) => m.startsWith('seed-if-empty: seeded'))).toBe(true);
  });

  it('chạy lần hai trên DB vừa seed → skipped, dữ liệu giữ nguyên', async () => {
    const { prisma } = await emptyDb('sie-twice');
    await seedIfEmpty(prisma, deps().deps);
    const before = await counts(prisma);

    const { deps: d, messages } = deps();
    expect(await seedIfEmpty(prisma, d)).toBe('skipped');

    expect(await counts(prisma)).toEqual(before);
    expect(messages.some((m) => m.startsWith('seed-if-empty: skipped'))).toBe(true);
  });

  it('DB đã có dữ liệu → skipped: đơn đã sửa còn nguyên, phiên đăng nhập trước đó vẫn refresh được', async () => {
    const { prisma } = seededDb('sie-existing');
    const app = createTestApp(prisma);
    const loginRes = await request(app).post('/auth/login').send({
      email: DEMO_ACCOUNTS.admin.email,
      password: DEMO_ACCOUNTS.admin.password,
      audience: 'admin',
    });
    expect(loginRes.status).toBe(200);
    const cookiePair = setCookies(loginRes)
      .find((line) => line.startsWith(`${REFRESH_COOKIES.admin}=`))
      ?.split(';')[0];
    expect(cookiePair).toBeDefined();

    const marked = await prisma.order.findFirstOrThrow({ orderBy: { number: 'asc' } });
    await prisma.order.update({ where: { id: marked.id }, data: { code: 'MARKER-T22A' } });
    const before = await counts(prisma);

    expect(await seedIfEmpty(prisma, deps().deps)).toBe('skipped');

    expect(await counts(prisma)).toEqual(before);
    expect((await prisma.order.findUniqueOrThrow({ where: { id: marked.id } })).code).toBe(
      'MARKER-T22A',
    );
    const refreshRes = await request(app)
      .post('/auth/refresh')
      .set('Cookie', cookiePair ?? '')
      .send({ audience: 'admin' });
    expect(refreshRes.status).toBe(200);
  });

  it('chỉ còn sản phẩm (không user, không đơn) → skipped, không seed đè', async () => {
    const source = seededDb('sie-source');
    const product = await source.prisma.product.findFirstOrThrow();
    const { prisma } = await emptyDb('sie-products-only');
    await prisma.product.create({
      data: {
        sku: product.sku,
        name: product.name,
        category: product.category,
        price: product.price,
        cost: product.cost,
        stock: product.stock,
        lowStockThreshold: product.lowStockThreshold,
      },
    });

    expect(await seedIfEmpty(prisma, deps().deps)).toBe('skipped');

    expect(await counts(prisma)).toEqual({ customers: 0, products: 1, orders: 0, users: 0 });
  });
});
