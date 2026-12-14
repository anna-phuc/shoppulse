import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { DEMO_ACCOUNTS, SEED_COUNTS } from '../prisma/seed.js';
import { errorOf } from './http.js';
import { bodyAs, productBody, productsBody } from './schemas.js';
import { createTestApp, createTestDb, tokenFor } from './setup.js';

const db = createTestDb('products');
const app = createTestApp(db.prisma);
let adminToken = '';

beforeAll(async () => {
  adminToken = await tokenFor(db.prisma, DEMO_ACCOUNTS.admin.email);
});

afterAll(async () => {
  await db.cleanup();
});

const get = (path: string) => request(app).get(path).set('Authorization', `Bearer ${adminToken}`);
const patch = (id: string, body: object, token = adminToken) =>
  request(app).patch(`/products/${id}`).set('Authorization', `Bearer ${token}`).send(body);

const ratio = (p: { stock: number; lowStockThreshold: number }) =>
  p.lowStockThreshold === 0 ? Number.POSITIVE_INFINITY : p.stock / p.lowStockThreshold;

describe('GET /products', () => {
  it('trả đủ sản phẩm, sắp hết nhất lên đầu', async () => {
    const { items } = bodyAs(await get('/products').expect(200), productsBody);

    expect(items).toHaveLength(SEED_COUNTS.products);
    for (let i = 1; i < items.length; i++) {
      const prev = items[i - 1];
      const cur = items[i];
      if (!prev || !cur) throw new Error('thiếu phần tử');
      expect(ratio(cur)).toBeGreaterThanOrEqual(ratio(prev));
    }
  });

  it('lowStock=true chỉ trả sản phẩm có stock < ngưỡng', async () => {
    const { items } = bodyAs(await get('/products?lowStock=true').expect(200), productsBody);
    const expected = await db.prisma.product.findMany();

    expect(items.length).toBe(expected.filter((p) => p.stock < p.lowStockThreshold).length);
    expect(items.length).toBeGreaterThanOrEqual(SEED_COUNTS.lowStockProducts);
    expect(items.every((p) => p.stock < p.lowStockThreshold)).toBe(true);
  });

  it('lowStock=false trả tất cả', async () => {
    const { items } = bodyAs(await get('/products?lowStock=false').expect(200), productsBody);

    expect(items).toHaveLength(SEED_COUNTS.products);
  });

  it('lowStock=abc → 400', async () => {
    const res = await get('/products?lowStock=abc');

    expect(res.status).toBe(400);
    expect(errorOf(res).code).toBe('VALIDATION');
  });

  it('khách → 403', async () => {
    const token = await tokenFor(db.prisma, DEMO_ACCOUNTS.customer.email);
    const res = await request(app).get('/products').set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(403);
  });
});

describe('PATCH /products/:id', () => {
  it('đổi ngưỡng → 200, DB cập nhật, lowStock phản ánh ngưỡng mới', async () => {
    const product = await db.prisma.product.findFirstOrThrow({
      where: { stock: { gt: 0 } },
      orderBy: { sku: 'asc' },
    });
    const res = await patch(product.id, { lowStockThreshold: product.stock + 1 });

    expect(res.status).toBe(200);
    expect(bodyAs(res, productBody)).toMatchObject({
      id: product.id,
      lowStockThreshold: product.stock + 1,
    });
    const { items } = bodyAs(await get('/products?lowStock=true').expect(200), productsBody);
    expect(items.map((p) => p.id)).toContain(product.id);
  });

  it('ngưỡng 0 = không theo dõi → xếp cuối danh sách', async () => {
    const product = await db.prisma.product.findFirstOrThrow({ orderBy: { sku: 'desc' } });
    await patch(product.id, { lowStockThreshold: 0 }).expect(200);
    const { items } = bodyAs(await get('/products').expect(200), productsBody);

    expect(items.at(-1)?.id).toBe(product.id);
  });

  it.each([
    ['âm', { lowStockThreshold: -1 }],
    ['quá lớn', { lowStockThreshold: 1001 }],
    ['số thực', { lowStockThreshold: 1.5 }],
    ['field lạ', { lowStockThreshold: 5, price: 1 }],
    ['rỗng', {}],
  ])('body sai (%s) → 400', async (_label, body) => {
    const product = await db.prisma.product.findFirstOrThrow();
    const res = await patch(product.id, body);

    expect(res.status).toBe(400);
    expect(errorOf(res).code).toBe('VALIDATION');
  });

  it('không tồn tại → 404', async () => {
    const res = await patch('khong-ton-tai', { lowStockThreshold: 5 });

    expect(res.status).toBe(404);
    expect(errorOf(res).code).toBe('NOT_FOUND');
  });

  it('khách → 403', async () => {
    const product = await db.prisma.product.findFirstOrThrow();
    const token = await tokenFor(db.prisma, DEMO_ACCOUNTS.customer.email);
    const res = await patch(product.id, { lowStockThreshold: 5 }, token);

    expect(res.status).toBe(403);
  });
});
