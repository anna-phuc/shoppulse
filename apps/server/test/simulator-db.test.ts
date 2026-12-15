import {
  ROOMS,
  canTransition,
  orderStatusSchema,
  type Order,
  type OrderStatus,
} from '@shoppulse/shared-types';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { systemClock } from '../src/lib/clock.js';
import { HttpError } from '../src/lib/errors.js';
import { createServices } from '../src/services.js';
import { seededRandom } from '../src/simulator/clock.js';
import { RESTOCK_TO, createScenarios } from '../src/simulator/scenarios.js';
import { SIMULATOR_TIMING, Simulator } from '../src/simulator/simulator.js';
import { createTestDb, recordingPublisher, silentLogger } from './setup.js';
import { createManualClock } from './simulator/manual-clock.js';

/** Mỗi describe một DB riêng vì simulator ghi thật (đơn, tồn kho). */
function world(name: string, seed: number) {
  const db = createTestDb(`simulator-${name}`);
  const { publisher, events } = recordingPublisher();
  const logger = silentLogger();
  const services = createServices({ prisma: db.prisma, publisher, clock: systemClock, logger });
  const scenarios = createScenarios({
    prisma: db.prisma,
    services,
    random: seededRandom(seed),
    logger,
  });
  return { db, events, logger, services, scenarios };
}

const count = (events: ReadonlyArray<{ event: string }>, name: string) =>
  events.filter((e) => e.event === name).length;

// ---------- 3. Không bao giờ âm kho sau 1.000 đơn ----------

describe('1.000 lượt tạo đơn ở normal (không nạp lại kho)', () => {
  const w = world('stock', 11);
  afterAll(() => w.db.cleanup());

  it('không sản phẩm nào âm kho; kho giảm đúng bằng tổng số lượng đã bán', async () => {
    const before = new Map(
      (await w.db.prisma.product.findMany()).map((p) => [p.id, p.stock] as const),
    );
    const ordersBefore = await w.db.prisma.order.count();
    const { _max } = await w.db.prisma.order.aggregate({ _max: { number: true } });
    const lastNumberBefore = _max.number ?? 0;

    let created = 0;
    for (let i = 0; i < 1_000; i++) {
      if (await w.scenarios.createOrder({ restock: false })) created++;
    }

    const products = await w.db.prisma.product.findMany();
    expect(products.filter((p) => p.stock < 0)).toEqual([]);
    const sold = await w.db.prisma.orderItem.groupBy({
      by: ['productId'],
      where: { order: { number: { gt: lastNumberBefore } } },
      _sum: { qty: true },
    });
    const soldById = new Map(sold.map((s) => [s.productId, s._sum.qty ?? 0] as const));
    for (const product of products) {
      expect(product.stock).toBe((before.get(product.id) ?? 0) - (soldById.get(product.id) ?? 0));
    }
    expect(await w.db.prisma.order.count()).toBe(ordersBefore + created);
    expect(count(w.events, 'order:created')).toBe(created);
    expect(created).toBeGreaterThan(500); // kho seed đủ cho phần lớn số lượt
  }, 60_000);
});

// ---------- 4. normal: 60 giây ----------

describe.each([1, 2, 3])('normal 60 giây giả lập (seed %i)', (seed) => {
  const w = world(`normal-${String(seed)}`, seed);
  afterAll(() => w.db.cleanup());

  it('8–20 đơn mới; mọi chuyển trạng thái hợp lệ theo canTransition', async () => {
    const statusById = new Map<string, OrderStatus>(
      (await w.db.prisma.order.findMany({ select: { id: true, status: true } })).map((o) => [
        o.id,
        orderStatusSchema.parse(o.status),
      ]),
    );
    const manual = createManualClock(seed);
    const simulator = new Simulator({
      scenarios: w.scenarios,
      publisher: { publish: () => undefined },
      clock: manual.clock,
      logger: w.logger,
      initialMode: 'normal',
    });
    simulator.start();
    await manual.advance(60_000, () => simulator.idle());
    await simulator.stop();

    const created = count(w.events, 'order:created');
    expect(created).toBeGreaterThanOrEqual(8);
    expect(created).toBeLessThanOrEqual(20);

    const transitions: Array<[OrderStatus, OrderStatus]> = [];
    for (const { event, payload } of w.events) {
      const order = payload as Order;
      if (event === 'order:created') statusById.set(order.id, order.status);
      if (event === 'order:updated') {
        const from = statusById.get(order.id);
        expect(from).toBeDefined();
        transitions.push([from ?? order.status, order.status]);
        statusById.set(order.id, order.status);
      }
    }
    expect(transitions.length).toBeGreaterThanOrEqual(6);
    for (const [from, to] of transitions) expect(canTransition(from, to)).toBe(true);
    expect(manual.pendingTimers()).toBe(0);
  }, 30_000);
});

// ---------- 5. burst ----------

describe('burst 30 giây giả lập', () => {
  const w = world('burst', 5);
  afterAll(() => w.db.cleanup());

  it('~1.500 sự kiện (~70% đơn mới) rồi tự về normal; không âm kho, có nạp lại kho', async () => {
    const manual = createManualClock(5);
    const modes: unknown[] = [];
    const simulator = new Simulator({
      scenarios: w.scenarios,
      publisher: { publish: (_event, _rooms, payload) => modes.push(payload) },
      clock: manual.clock,
      logger: w.logger,
      initialMode: 'paused',
    });
    simulator.start();
    simulator.setMode('burst');
    await manual.advance(SIMULATOR_TIMING.burst.durationMs, () => simulator.idle());

    const created = count(w.events, 'order:created');
    const updated = count(w.events, 'order:updated');
    expect(created + updated).toBeGreaterThanOrEqual(1_400);
    expect(created + updated).toBeLessThanOrEqual(1_500);
    expect(created / (created + updated)).toBeGreaterThan(0.6);
    expect(created / (created + updated)).toBeLessThan(0.8);
    expect(simulator.getMode()).toEqual({ mode: 'normal' });
    expect(modes.at(-1)).toEqual({ mode: 'normal' });

    const products = await w.db.prisma.product.findMany();
    expect(products.filter((p) => p.stock < 0)).toEqual([]);
    expect(w.logger.info).toHaveBeenCalledWith(expect.stringContaining(`→ ${String(RESTOCK_TO)}`));
    await simulator.stop();
    expect(manual.pendingTimers()).toBe(0);
  }, 60_000);
});

// ---------- 6. paused ----------

describe('paused', () => {
  const w = world('paused', 6);
  afterAll(() => w.db.cleanup());
  beforeEach(() => {
    w.events.length = 0;
  });

  it('5 phút giả lập: không sự kiện nào, không đơn nào, không hẹn giờ nào', async () => {
    const ordersBefore = await w.db.prisma.order.count();
    const manual = createManualClock(6);
    const simulator = new Simulator({
      scenarios: w.scenarios,
      publisher: { publish: () => undefined },
      clock: manual.clock,
      logger: w.logger,
      initialMode: 'paused',
    });
    simulator.start();
    await manual.advance(300_000, () => simulator.idle());

    expect(w.events).toEqual([]);
    expect(await w.db.prisma.order.count()).toBe(ordersBefore);
    expect(manual.pendingTimers()).toBe(0);
  });
});

// ---------- Ưu tiên đơn cũ ----------

describe('đổi trạng thái ưu tiên đơn cũ', () => {
  const w = world('oldest', 8);
  afterAll(() => w.db.cleanup());

  it('mỗi lượt chỉ chọn trong 10 đơn chưa kết thúc cũ nhất, đi tiếp đúng một bước', async () => {
    for (let i = 0; i < 30; i++) {
      const oldest = await w.db.prisma.order.findMany({
        where: { status: { in: ['pending', 'confirmed', 'packing', 'shipping'] } },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        take: 10,
        select: { id: true, status: true },
      });
      w.events.length = 0;
      expect(await w.scenarios.advanceStatus()).toBe(true);

      const [updated] = w.events.map((e) => e.payload as Order);
      const before = oldest.find((o) => o.id === updated?.id);
      expect(before).toBeDefined();
      expect(
        canTransition(orderStatusSchema.parse(before?.status), updated?.status ?? 'pending'),
      ).toBe(true);
    }
  });
});

// ---------- Nạp lại kho và đụng độ ----------

describe('products.restock', () => {
  const w = world('restock', 4);
  afterAll(() => w.db.cleanup());

  it('chỉ nạp khi kho đang thấp hơn mức đích; kho đủ thì không ghi đè', async () => {
    const [low, high] = await w.db.prisma.product.findMany({ orderBy: { sku: 'asc' }, take: 2 });
    if (!low || !high) throw new Error('seed thiếu sản phẩm');
    await w.db.prisma.product.update({ where: { id: low.id }, data: { stock: 3 } });
    await w.db.prisma.product.update({ where: { id: high.id }, data: { stock: 250 } });

    w.events.length = 0;
    expect(await w.services.products.restock(low.id, RESTOCK_TO)).toBe(true);
    expect(await w.services.products.restock(high.id, RESTOCK_TO)).toBe(false);

    // Chỉ lần nạp thật mới phát product:updated, payload có stock mới (D-040).
    expect(w.events).toEqual([
      {
        event: 'product:updated',
        rooms: [ROOMS.admins],
        payload: expect.objectContaining({ id: low.id, stock: RESTOCK_TO }) as unknown,
      },
    ]);

    const stockOf = async (id: string) =>
      (await w.db.prisma.product.findUniqueOrThrow({ where: { id } })).stock;
    expect(await stockOf(low.id)).toBe(RESTOCK_TO);
    expect(await stockOf(high.id)).toBe(250);
  });
});

describe('đụng độ với admin', () => {
  const w = world('race', 6);
  afterAll(() => w.db.cleanup());

  it.each([
    ['409 CONFLICT', new HttpError(409, 'CONFLICT', 'đã đổi')],
    ['422 INVALID_TRANSITION', new HttpError(422, 'INVALID_TRANSITION', 'không hợp lệ')],
  ])('updateStatus ném %s → advanceStatus bỏ lượt (false), không ném', async (_label, error) => {
    const spy = vi.spyOn(w.services.orders, 'updateStatus').mockRejectedValueOnce(error);
    try {
      await expect(w.scenarios.advanceStatus()).resolves.toBe(false);
      expect(spy).toHaveBeenCalledTimes(1);
    } finally {
      spy.mockRestore();
    }
  });

  it('lỗi khác (không phải đụng độ) → ném ra để simulator log', async () => {
    const spy = vi
      .spyOn(w.services.orders, 'updateStatus')
      .mockRejectedValueOnce(new Error('DB hỏng'));
    try {
      await expect(w.scenarios.advanceStatus()).rejects.toThrow('DB hỏng');
    } finally {
      spy.mockRestore();
    }
  });
});

// ---------- Tin nhắn khách giả ----------

describe('tin nhắn khách giả', () => {
  const w = world('chat', 7);
  afterAll(() => w.db.cleanup());

  it('đi qua chat.service: tin của khách, không có clientId, phát chat:message', async () => {
    expect(await w.scenarios.sendCustomerMessage()).toBe(true);

    const message = await w.db.prisma.message.findFirstOrThrow({ orderBy: { createdAt: 'desc' } });
    expect(message).toMatchObject({ sender: 'customer', clientId: null });
    expect(message.text).not.toContain('{code}');
    expect(count(w.events, 'chat:message')).toBe(1);
  });
});
