import { ROOMS } from '@shoppulse/shared-types';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';

import type { Prisma } from '../src/db/client.js';
import { orderProfit } from '../src/modules/orders/order-profit.js';
import { createOrdersService } from '../src/modules/orders/orders.service.js';
import { createTestDb, recordingPublisher, silentLogger } from './setup.js';

const db = createTestDb('orders-create');
const { publisher, events } = recordingPublisher();
const NOW = new Date('2026-12-14T03:00:00.000Z');
const orders = createOrdersService({
  prisma: db.prisma,
  publisher,
  clock: () => NOW,
  logger: silentLogger(),
});

afterAll(async () => {
  await db.cleanup();
});

beforeEach(() => {
  events.length = 0;
});

async function someCustomer(skip = 0) {
  return db.prisma.customer.findFirstOrThrow({ orderBy: { email: 'asc' }, skip });
}

/** Đặt lại một sản phẩm về stock/ngưỡng cho trước để test không phụ thuộc dữ liệu seed. */
async function productWith(stock: number, lowStockThreshold: number, skip = 0) {
  const product = await db.prisma.product.findFirstOrThrow({ orderBy: { sku: 'asc' }, skip });
  return db.prisma.product.update({
    where: { id: product.id },
    data: { stock, lowStockThreshold },
  });
}

const stockOf = async (id: string) =>
  (await db.prisma.product.findUniqueOrThrow({ where: { id } })).stock;

describe('createOrder', () => {
  it('trừ kho đúng, snapshot giá, profit = orderProfit, code kế tiếp, pending/version 1', async () => {
    const customer = await someCustomer();
    const a = await productWith(50, 5, 0);
    const b = await productWith(40, 5, 1);
    const { _max } = await db.prisma.order.aggregate({ _max: { number: true } });

    const { order, skippedProductIds } = await orders.createOrder({
      customerId: customer.id,
      items: [
        { productId: a.id, qty: 2 },
        { productId: b.id, qty: 3 },
      ],
    });

    expect(skippedProductIds).toEqual([]);
    expect(await stockOf(a.id)).toBe(48);
    expect(await stockOf(b.id)).toBe(37);
    expect(order).toMatchObject({
      code: `SP${String((_max.number ?? 0) + 1)}`,
      customerId: customer.id,
      status: 'pending',
      version: 1,
      createdAt: NOW.toISOString(),
      total: a.price * 2 + b.price * 3,
    });
    expect(
      order.items.map(({ productId, name, qty, price, cost }) => ({
        productId,
        name,
        qty,
        price,
        cost,
      })),
    ).toEqual([
      { productId: a.id, name: a.name, qty: 2, price: a.price, cost: a.cost },
      { productId: b.id, name: b.name, qty: 3, price: b.price, cost: b.cost },
    ]);
    const row = await db.prisma.order.findUniqueOrThrow({ where: { id: order.id } });
    expect(row.profit).toBe(orderProfit(order.items));
  });

  it('phát order:created tới admins và đúng khách sở hữu đơn, payload kèm customerName (D-035, D-108)', async () => {
    const customer = await someCustomer(1);
    const product = await productWith(30, 5, 2);

    const { order } = await orders.createOrder({
      customerId: customer.id,
      items: [{ productId: product.id, qty: 1 }],
    });

    expect(events).toEqual([
      {
        event: 'order:created',
        rooms: [ROOMS.admins, ROOMS.customer(customer.id)],
        payload: { ...order, customerName: customer.name },
      },
    ]);
  });

  it('sản phẩm thiếu hàng bị bỏ, đơn vẫn tạo với phần còn lại', async () => {
    const customer = await someCustomer();
    const enough = await productWith(10, 0, 3);
    const short = await productWith(1, 0, 4);

    const { order, skippedProductIds } = await orders.createOrder({
      customerId: customer.id,
      items: [
        { productId: short.id, qty: 2 },
        { productId: enough.id, qty: 1 },
      ],
    });

    expect(skippedProductIds).toEqual([short.id]);
    expect(order.items.map((item) => item.productId)).toEqual([enough.id]);
    expect(await stockOf(short.id)).toBe(1);
  });

  it('không sản phẩm nào đủ hàng → 409 CONFLICT, không tạo đơn, không phát gì', async () => {
    const customer = await someCustomer();
    const short = await productWith(0, 0, 5);
    const before = await db.prisma.order.count();

    await expect(
      orders.createOrder({ customerId: customer.id, items: [{ productId: short.id, qty: 1 }] }),
    ).rejects.toMatchObject({ status: 409, code: 'CONFLICT' });
    expect(await db.prisma.order.count()).toBe(before);
    expect(events).toEqual([]);
  });

  it('gộp dòng trùng sản phẩm; qty không hợp lệ → 400; khách không tồn tại → 404', async () => {
    const customer = await someCustomer();
    const product = await productWith(20, 0, 6);

    const { order } = await orders.createOrder({
      customerId: customer.id,
      items: [
        { productId: product.id, qty: 1 },
        { productId: product.id, qty: 2 },
      ],
    });
    expect(order.items).toHaveLength(1);
    expect(order.items[0]?.qty).toBe(3);
    expect(await stockOf(product.id)).toBe(17);

    await expect(
      orders.createOrder({ customerId: customer.id, items: [{ productId: product.id, qty: 0 }] }),
    ).rejects.toMatchObject({ status: 400, code: 'VALIDATION' });
    await expect(
      orders.createOrder({
        customerId: 'khong-ton-tai',
        items: [{ productId: product.id, qty: 1 }],
      }),
    ).rejects.toMatchObject({ status: 404 });
    expect(await stockOf(product.id)).toBe(17);
  });

  it('lỗi giữa transaction (sau khi đã trừ kho) → rollback: kho không đổi, không có đơn, không phát gì', async () => {
    const customer = await someCustomer();
    const product = await productWith(25, 5, 7);
    const ordersBefore = await db.prisma.order.count();

    // Bọc $transaction để `order.create` trong transaction ném lỗi, sau khi stock đã bị trừ.
    const original = db.prisma.$transaction.bind(db.prisma) as (
      fn: (tx: Prisma.TransactionClient) => Promise<unknown>,
    ) => Promise<unknown>;
    const failingCreate = (tx: Prisma.TransactionClient): Prisma.TransactionClient =>
      new Proxy(tx, {
        get(target, prop, receiver) {
          if (prop !== 'order') return Reflect.get(target, prop, receiver) as unknown;
          return new Proxy(target.order, {
            get(order, key, orderReceiver) {
              if (key === 'create')
                return () => Promise.reject(new Error('lỗi giả lập giữa chừng'));
              return Reflect.get(order, key, orderReceiver) as unknown;
            },
          });
        },
      });
    const spy = vi
      .spyOn(db.prisma, '$transaction')
      .mockImplementationOnce((fn: (tx: Prisma.TransactionClient) => Promise<unknown>) =>
        original((tx) => fn(failingCreate(tx))),
      );

    try {
      await expect(
        orders.createOrder({ customerId: customer.id, items: [{ productId: product.id, qty: 4 }] }),
      ).rejects.toThrow('lỗi giả lập giữa chừng');
    } finally {
      spy.mockRestore();
    }

    expect(await stockOf(product.id)).toBe(25);
    expect(await db.prisma.order.count()).toBe(ordersBefore);
    expect(events).toEqual([]);
  });
});

describe('createOrder – trùng số đơn', () => {
  it('lần đầu đọc phải số đơn cũ (như bị request khác chen) → trùng unique → thử lại và thành công', async () => {
    const customer = await someCustomer();
    const product = await productWith(30, 0, 11);
    const { _max } = await db.prisma.order.aggregate({ _max: { number: true } });
    const ordersBefore = await db.prisma.order.count();

    // Lần thử đầu: aggregate trong transaction trả max − 1, nên number mới trùng với đơn đã có.
    const original = db.prisma.$transaction.bind(db.prisma) as (
      fn: (tx: Prisma.TransactionClient) => Promise<unknown>,
    ) => Promise<unknown>;
    const staleMax = (tx: Prisma.TransactionClient): Prisma.TransactionClient =>
      new Proxy(tx, {
        get(target, prop, receiver) {
          if (prop !== 'order') return Reflect.get(target, prop, receiver) as unknown;
          return new Proxy(target.order, {
            get(order, key, orderReceiver) {
              if (key === 'aggregate') {
                return () => Promise.resolve({ _max: { number: (_max.number ?? 1) - 1 } });
              }
              return Reflect.get(order, key, orderReceiver) as unknown;
            },
          });
        },
      });
    const spy = vi
      .spyOn(db.prisma, '$transaction')
      .mockImplementationOnce((fn: (tx: Prisma.TransactionClient) => Promise<unknown>) =>
        original((tx) => fn(staleMax(tx))),
      );

    try {
      const { order } = await orders.createOrder({
        customerId: customer.id,
        items: [{ productId: product.id, qty: 2 }],
      });
      expect(order.code).toBe(`SP${String((_max.number ?? 0) + 1)}`);
      expect(spy).toHaveBeenCalledTimes(2); // trước mockRestore(), vì restore xoá số lần gọi
    } finally {
      spy.mockRestore();
    }
    expect(await db.prisma.order.count()).toBe(ordersBefore + 1);
    expect(await stockOf(product.id)).toBe(28); // lần thử lỗi đã rollback, chỉ trừ một lần
    expect(events.filter((e) => e.event === 'order:created')).toHaveLength(1);
  });
});

describe('inventory:low', () => {
  it('chỉ phát khi vượt qua ngưỡng (trước ≥ ngưỡng, sau < ngưỡng); lần sau không phát lại', async () => {
    const customer = await someCustomer();
    const product = await productWith(12, 10, 8);
    const buy = (qty: number) =>
      orders.createOrder({ customerId: customer.id, items: [{ productId: product.id, qty }] });
    const lowEvents = () => events.filter((e) => e.event === 'inventory:low');

    await buy(2); // 12 → 10: bằng ngưỡng, chưa dưới
    expect(lowEvents()).toEqual([]);

    await buy(1); // 10 → 9: vượt qua ngưỡng
    expect(lowEvents()).toEqual([
      {
        event: 'inventory:low',
        rooms: [ROOMS.admins],
        payload: { productId: product.id, stock: 9, threshold: 10 },
      },
    ]);

    await buy(3); // 9 → 6: đã dưới từ trước
    expect(lowEvents()).toHaveLength(1);
  });

  it('một đơn đi thẳng từ trên ngưỡng xuống dưới ngưỡng cũng tính là vượt qua', async () => {
    const customer = await someCustomer();
    const product = await productWith(20, 10, 9);

    await orders.createOrder({
      customerId: customer.id,
      items: [{ productId: product.id, qty: 15 }],
    });

    expect(events.filter((e) => e.event === 'inventory:low').map((e) => e.payload)).toEqual([
      { productId: product.id, stock: 5, threshold: 10 },
    ]);
  });

  it('ngưỡng 0 (không theo dõi) → không bao giờ phát', async () => {
    const customer = await someCustomer();
    const product = await productWith(3, 0, 10);

    await orders.createOrder({
      customerId: customer.id,
      items: [{ productId: product.id, qty: 3 }],
    });

    expect(events.filter((e) => e.event === 'inventory:low')).toEqual([]);
  });
});
