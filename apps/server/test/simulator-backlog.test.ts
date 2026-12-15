/**
 * Tồn đọng đơn mở ở normal (D-041): chạy simulator thật trên DB riêng với đồng hồ giả hàng giờ
 * giả lập. Service dùng cùng đồng hồ giả, nên `createdAt` của đơn theo thời gian giả lập.
 */
import type { OrderStatus } from '@shoppulse/shared-types';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createServices } from '../src/services.js';
import { createScenarios } from '../src/simulator/scenarios.js';
import { Simulator } from '../src/simulator/simulator.js';
import { createTestDb, recordingPublisher, silentLogger } from './setup.js';
import { createManualClock } from './simulator/manual-clock.js';

const MINUTE = 60_000;
const OPEN: OrderStatus[] = ['pending', 'confirmed', 'packing', 'shipping'];
const BACKLOG_LIMIT = 200;

const db = createTestDb('simulator-backlog');
// Bắt đầu sau mọi đơn seed, để đơn simulator tạo luôn mới hơn đơn seed.
const manual = createManualClock(21, Date.now());
const { publisher } = recordingPublisher();
const logger = silentLogger();
const services = createServices({
  prisma: db.prisma,
  publisher,
  clock: () => new Date(manual.now()),
  logger,
});
const simulator = new Simulator({
  scenarios: createScenarios({ prisma: db.prisma, services, random: manual.clock.random, logger }),
  publisher,
  clock: manual.clock,
  logger,
  initialMode: 'normal',
});

const openCount = () => db.prisma.order.count({ where: { status: { in: OPEN } } });
const runFor = (ms: number) => manual.advance(ms, () => simulator.idle());

beforeAll(async () => {
  // Normal không tự nạp kho: cho kho thật lớn để 3 giờ giả lập không dừng vì hết hàng.
  await db.prisma.product.updateMany({ data: { stock: 1_000_000 } });
  simulator.start();
});

afterAll(async () => {
  await simulator.stop();
  await db.cleanup();
});

describe('tồn đọng đơn mở ở normal (D-041)', () => {
  it('(a) chạy normal 2 giờ giả lập → số đơn mở ổn định dưới 200; (c) đơn mới cũng được chuyển', async () => {
    const ordersBefore = await db.prisma.order.count();
    const samples: number[] = [];
    for (let minute = 10; minute <= 120; minute += 10) {
      await runFor(10 * MINUTE);
      samples.push(await openCount());
    }
    const created = (await db.prisma.order.count()) - ordersBefore;

    // ~1 đơn / 5,5 giây trong 2 giờ: test chỉ có nghĩa khi simulator thực sự tạo đủ đơn.
    expect(created).toBeGreaterThan(1_100);
    expect(Math.max(...samples)).toBeLessThan(BACKLOG_LIMIT);
    // Ổn định, không tăng dần: trên 100 đơn mở thì k ≥ 3, tức ~1 lần chuyển/giây, nhanh hơn mức
    // cần (~0,18 đơn/giây × ~3,9 lần chuyển ≈ 0,71/giây), nên giờ thứ hai không thể vượt 150.
    // (Chạy thử 4 giờ với 5 seed: cân bằng quanh 75–100.)
    expect(Math.max(...samples.slice(6))).toBeLessThan(150);

    // (c) đơn tạo trong 10 phút gần nhất: có đơn đã rời pending.
    const recent = await db.prisma.order.findMany({
      where: { createdAt: { gte: new Date(manual.now() - 10 * MINUTE) } },
      select: { status: true },
    });
    expect(recent.length).toBeGreaterThan(50);
    expect(recent.filter((o) => o.status !== 'pending').length).toBeGreaterThan(0);
  }, 180_000);

  it('(b) sau một burst → số đơn mở giảm về dưới 200 trong 60 phút giả lập', async () => {
    simulator.setMode('burst');
    await runFor(30 * 1_000 + 100);
    expect(simulator.getMode()).toEqual({ mode: 'normal' });
    const afterBurst = await openCount();
    // Burst phải thật sự đẩy tồn đọng lên cao thì phần giảm mới có ý nghĩa.
    expect(afterBurst).toBeGreaterThan(500);

    let minutes = 0;
    let open = afterBurst;
    while (open >= BACKLOG_LIMIT && minutes < 60) {
      await runFor(MINUTE);
      minutes++;
      open = await openCount();
    }
    expect(open).toBeLessThan(BACKLOG_LIMIT);
    expect(minutes).toBeLessThanOrEqual(60);
  }, 180_000);
});
