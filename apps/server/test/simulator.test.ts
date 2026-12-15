import { ROOMS } from '@shoppulse/shared-types';
import { describe, expect, it, vi } from 'vitest';

import type { Scenarios } from '../src/simulator/scenarios.js';
import { nextSimulatedStatus, statusBatchSize } from '../src/simulator/scenarios.js';
import { pickSome, realSimulatorClock, seededRandom } from '../src/simulator/clock.js';
import { SIMULATOR_TIMING, Simulator } from '../src/simulator/simulator.js';
import { recordingPublisher, silentLogger } from './setup.js';
import { createManualClock } from './simulator/manual-clock.js';

/** Scenario giả: đếm số lượt, luôn "có sự kiện". */
function fakeScenarios() {
  const calls = { order: 0, status: 0, chat: 0, restock: 0, batch: 0 };
  const scenarios: Scenarios = {
    createOrder: ({ restock }) => {
      calls.order++;
      if (restock) calls.restock++;
      return Promise.resolve(true);
    },
    advanceStatus: ({ batch }) => {
      calls.status++;
      if (batch) calls.batch++;
      return Promise.resolve(true);
    },
    sendCustomerMessage: () => {
      calls.chat++;
      return Promise.resolve(true);
    },
  };
  return { scenarios, calls };
}

function setup(mode: 'normal' | 'burst' | 'paused', seed = 1, scenarios = fakeScenarios()) {
  const manual = createManualClock(seed);
  const { publisher, events } = recordingPublisher();
  const logger = silentLogger();
  const simulator = new Simulator({
    scenarios: scenarios.scenarios,
    publisher,
    clock: manual.clock,
    logger,
    initialMode: mode,
  });
  const runFor = (ms: number) => manual.advance(ms, () => simulator.idle());
  return { simulator, manual, events, logger, calls: scenarios.calls, runFor };
}

describe('Simulator – normal', () => {
  it.each(Array.from({ length: 20 }, (_, i) => i + 1))(
    'seed %i: 60 giây có 8–20 đơn mới, 15–30 lượt đổi trạng thái (2–4 giây), tối đa 1 tin nhắn',
    async (seed) => {
      const { simulator, calls, runFor } = setup('normal', seed);
      simulator.start();
      await runFor(60_000);

      expect(calls.order).toBeGreaterThanOrEqual(8);
      expect(calls.order).toBeLessThanOrEqual(20);
      expect(calls.status).toBeGreaterThanOrEqual(15);
      expect(calls.status).toBeLessThanOrEqual(30);
      expect(calls.chat).toBeLessThanOrEqual(1);
      expect(calls.restock).toBe(0);
      expect(calls.batch).toBe(calls.status); // normal: mỗi lượt chuyển k đơn
      await simulator.stop();
    },
  );

  it('burst: đổi trạng thái không batch (mỗi nhịp 1 đơn, giữ 50 sự kiện/giây)', async () => {
    const { simulator, calls, runFor } = setup('paused');
    simulator.start();
    simulator.setMode('burst');
    await runFor(29_000);

    expect(calls.status).toBeGreaterThan(300);
    expect(calls.batch).toBe(0);
    await simulator.stop();
  });

  it('tin nhắn khách giả: 40–90 giây một tin', async () => {
    const { simulator, calls, runFor } = setup('normal', 3);
    simulator.start();
    await runFor(900_000); // 15 phút

    expect(calls.chat).toBeGreaterThanOrEqual(10); // 900/90
    expect(calls.chat).toBeLessThanOrEqual(22); // 900/40
    await simulator.stop();
  });
});

describe('Simulator – burst', () => {
  it('30 giây: ~1.500 lượt (50/giây, ~70% đơn mới) rồi tự về normal và phát simulator:mode', async () => {
    const { simulator, manual, calls, events, runFor } = setup('normal');
    simulator.start();
    const startedAt = manual.now();
    const state = simulator.setMode('burst');
    expect(state).toEqual({
      mode: 'burst',
      burstEndsAt: new Date(startedAt + SIMULATOR_TIMING.burst.durationMs).toISOString(),
    });

    await runFor(SIMULATOR_TIMING.burst.durationMs);
    const burstCalls = calls.order + calls.status;

    expect(burstCalls).toBeGreaterThanOrEqual(1_450);
    expect(burstCalls).toBeLessThanOrEqual(1_500);
    expect(calls.restock / burstCalls).toBeGreaterThan(0.6);
    expect(calls.restock / burstCalls).toBeLessThan(0.8);
    expect(simulator.getMode()).toEqual({ mode: 'normal' });
    expect(events.map((e) => [e.event, e.rooms, e.payload])).toEqual([
      ['simulator:mode', [ROOMS.admins], state],
      ['simulator:mode', [ROOMS.admins], { mode: 'normal' }],
    ]);

    // Đã về nhịp normal: 10 giây sau chỉ thêm vài lượt (tối đa 3 đơn mỗi ≥3 giây + 5 lượt đổi
    // trạng thái mỗi ≥2 giây).
    await runFor(10_000);
    expect(calls.order + calls.status - burstCalls).toBeLessThanOrEqual(8);
    await simulator.stop();
  });

  it('bật burst lần nữa khi đang burst → đặt lại 30 giây, phát lại simulator:mode', async () => {
    const { simulator, manual, events, runFor } = setup('burst');
    simulator.start();
    simulator.setMode('burst');
    await runFor(20_000);
    const second = simulator.setMode('burst');

    expect(second.burstEndsAt).toBe(new Date(manual.now() + 30_000).toISOString());
    await runFor(29_000);
    expect(simulator.getMode().mode).toBe('burst');
    await runFor(1_000);
    expect(simulator.getMode().mode).toBe('normal');
    expect(events.filter((e) => e.event === 'simulator:mode')).toHaveLength(3);
    await simulator.stop();
  });

  it('timer luôn chạy trễ 1 ms → vẫn ~50 nhịp/giây (hẹn theo mốc tuyệt đối, trễ không cộng dồn)', async () => {
    const manual = createManualClock(1);
    const late = {
      ...manual.clock,
      setTimeout: (fn: () => void, ms: number) => manual.clock.setTimeout(fn, ms + 1),
    };
    const { scenarios, calls } = fakeScenarios();
    const simulator = new Simulator({
      scenarios,
      publisher: { publish: () => undefined },
      clock: late,
      logger: silentLogger(),
      initialMode: 'paused',
    });
    simulator.start();
    simulator.setMode('burst');
    await manual.advance(30_000, () => simulator.idle());

    // Hẹn lại tương đối (20 ms + 1 ms trễ mỗi nhịp) chỉ được ~1.428 nhịp.
    expect(calls.order + calls.status).toBeGreaterThanOrEqual(1_490);
    await simulator.stop();
  });

  it('log mỗi giây có đủ 30 dòng, kể cả giây cuối khi burst kết thúc', async () => {
    const { simulator, logger, runFor } = setup('paused');
    simulator.start();
    simulator.setMode('burst');
    await runFor(31_000);

    const lines = logger.info.mock.calls
      .map(([line]) => line)
      .filter((line) => line.startsWith('simulator burst:'));
    expect(lines).toHaveLength(30);
    await simulator.stop();
  });

  it('lượt trước chưa xong → bỏ lượt (không dồn hàng đợi), log ghi số lượt bỏ', async () => {
    let release: () => void = () => undefined;
    const slow: Scenarios = {
      createOrder: () => new Promise<boolean>((resolve) => (release = () => resolve(true))),
      advanceStatus: () => new Promise<boolean>((resolve) => (release = () => resolve(true))),
      sendCustomerMessage: () => Promise.resolve(true),
    };
    const { simulator, manual, logger } = setup('burst', 1, {
      scenarios: slow,
      calls: { order: 0, status: 0, chat: 0, restock: 0, batch: 0 },
    });
    simulator.setMode('burst');
    simulator.start();

    // Không chờ lượt chạy xong. Log ở mốc 1.000 ms chạy trước nhịp cùng mốc (hẹn trước), nên
    // giây đầu có 49 nhịp (20–980 ms): nhịp đầu chạy, 48 nhịp bị bỏ.
    await manual.advance(1_000, () => Promise.resolve());
    expect(logger.info).toHaveBeenLastCalledWith(
      'simulator burst: 0 sự kiện/giây, bỏ 48 lượt vì lượt trước chưa xong',
    );
    release();
    await simulator.stop();
  });
});

describe('Simulator – paused, stop, setMode', () => {
  it('paused: 5 phút không có lượt nào, không có hẹn giờ nào', async () => {
    const { simulator, manual, calls, events, runFor } = setup('paused');
    simulator.start();
    await runFor(300_000);

    expect(calls).toEqual({ order: 0, status: 0, chat: 0, restock: 0, batch: 0 });
    expect(events).toEqual([]);
    expect(manual.pendingTimers()).toBe(0);
  });

  it('stop(): huỷ mọi hẹn giờ ở mọi chế độ; start lại thì chạy tiếp', async () => {
    const { simulator, manual, calls, runFor } = setup('normal');
    simulator.start();
    await runFor(5_000);
    expect(manual.pendingTimers()).toBeGreaterThan(0);

    await simulator.stop();
    expect(manual.pendingTimers()).toBe(0);
    simulator.setMode('burst');
    expect(manual.pendingTimers()).toBe(0); // chưa start thì đổi chế độ không hẹn giờ

    simulator.start();
    expect(manual.pendingTimers()).toBe(3); // burstTick, burstLog, burstEnd
    await simulator.stop();
    expect(manual.pendingTimers()).toBe(0);
    const before = calls.order + calls.status;
    await runFor(60_000);
    expect(calls.order + calls.status).toBe(before);
  });

  it('stop() chỉ resolve sau khi lượt đang ghi DB chạy xong', async () => {
    let finishOrder: () => void = () => undefined;
    let orderStarted = false;
    const scenarios: Scenarios = {
      createOrder: () => {
        orderStarted = true;
        return new Promise<boolean>((resolve) => {
          finishOrder = () => resolve(true);
        });
      },
      advanceStatus: () => Promise.resolve(true),
      sendCustomerMessage: () => Promise.resolve(true),
    };
    const manual = createManualClock(1);
    const simulator = new Simulator({
      scenarios,
      publisher: { publish: () => undefined },
      clock: manual.clock,
      logger: silentLogger(),
      initialMode: 'normal',
    });
    simulator.start();
    // Lượt tạo đơn đầu tiên đến hạn trong 3–8 giây; không chờ settle vì lượt này cố ý treo.
    await manual.advance(SIMULATOR_TIMING.normal.order[1], () => Promise.resolve());
    // Hàng đợi gọi task ở microtask sau: chờ điều kiện (không chờ thời gian cố định).
    await vi.waitFor(() => {
      expect(orderStarted).toBe(true);
    });

    let stopped = false;
    const stopping = simulator.stop().then(() => {
      stopped = true;
    });
    await Promise.resolve();
    await Promise.resolve();
    expect(stopped).toBe(false);

    finishOrder();
    await stopping;
    expect(stopped).toBe(true);
    expect(manual.pendingTimers()).toBe(0);
  });

  it('đồng hồ thật: sau stop(), mọi setTimeout simulator đã tạo đều đã chạy hoặc đã bị huỷ', async () => {
    const created = new Set<unknown>();
    const done = new Set<unknown>();
    const realSet = globalThis.setTimeout;
    const setSpy = vi.spyOn(globalThis, 'setTimeout').mockImplementation(((
      fn: () => void,
      ms?: number,
    ) => {
      const handle: unknown = realSet(() => {
        done.add(handle);
        fn();
      }, ms);
      created.add(handle);
      return handle;
    }) as typeof setTimeout);
    const clearSpy = vi.spyOn(globalThis, 'clearTimeout');
    try {
      const { scenarios } = fakeScenarios();
      const simulator = new Simulator({
        scenarios,
        publisher: { publish: () => undefined },
        clock: realSimulatorClock,
        logger: silentLogger(),
        initialMode: 'burst',
      });
      simulator.setMode('burst');
      simulator.start();
      // Chờ có thật một ack: vài nhịp burst đã chạy (đợi sự kiện, không đợi thời gian cố định).
      await vi.waitFor(() => expect(done.size).toBeGreaterThan(2), { interval: 5, timeout: 1_000 });
      await simulator.stop();

      for (const call of clearSpy.mock.calls) done.add(call[0]);
      expect([...created].filter((handle) => !done.has(handle))).toEqual([]);
    } finally {
      setSpy.mockRestore();
      clearSpy.mockRestore();
    }
  });

  it('setMode cùng chế độ (không phải burst) → không làm gì, không phát', () => {
    const { simulator, events } = setup('normal');
    expect(simulator.setMode('normal')).toEqual({ mode: 'normal' });
    expect(simulator.setMode('paused')).toEqual({ mode: 'paused' });
    expect(simulator.setMode('paused')).toEqual({ mode: 'paused' });

    expect(events.map((e) => e.payload)).toEqual([{ mode: 'paused' }]);
  });

  it('lượt chạy lỗi chỉ được log, simulator chạy tiếp', async () => {
    const scenarios = fakeScenarios();
    const failing = vi
      .fn<Scenarios['createOrder']>()
      .mockRejectedValueOnce(new Error('db down'))
      .mockResolvedValue(true);
    scenarios.scenarios.createOrder = failing;
    const { simulator, logger, runFor } = setup('normal', 2, scenarios);
    simulator.start();
    await runFor(60_000);

    expect(logger.error).toHaveBeenCalledWith('simulator: lượt chạy lỗi', expect.any(Error));
    expect(failing.mock.calls.length).toBeGreaterThan(1);
    await simulator.stop();
  });
});

describe('nextSimulatedStatus', () => {
  it('đi tiếp theo luồng chính; ~5% pending/confirmed bị huỷ; đơn kết thúc → null', () => {
    const random = seededRandom(42);
    const results = Array.from({ length: 10_000 }, () => nextSimulatedStatus('pending', random));
    const cancelled = results.filter((s) => s === 'cancelled').length / results.length;

    expect(new Set(results)).toEqual(new Set(['confirmed', 'cancelled']));
    expect(cancelled).toBeGreaterThan(0.04);
    expect(cancelled).toBeLessThan(0.06);
    expect(nextSimulatedStatus('packing', () => 0)).toBe('shipping');
    expect(nextSimulatedStatus('shipping', () => 0)).toBe('delivered');
    expect(nextSimulatedStatus('delivered', () => 0)).toBeNull();
    expect(nextSimulatedStatus('cancelled', () => 0)).toBeNull();
  });
});

describe('statusBatchSize và pickSome (D-041)', () => {
  it.each([
    [0, 1],
    [1, 1],
    [50, 1],
    [51, 2],
    [100, 2],
    [101, 3],
    [450, 9],
    [451, 10],
    [500, 10],
    [5_000, 10],
  ])('%i đơn mở → k = %i', (open, k) => {
    expect(statusBatchSize(open)).toBe(k);
  });

  it('pickSome: đúng số lượng, không trùng, ít hơn thì lấy hết', () => {
    const random = seededRandom(7);
    const items = Array.from({ length: 30 }, (_, i) => i);
    for (let i = 0; i < 50; i++) {
      const picked = pickSome(random, items, 10);
      expect(picked).toHaveLength(10);
      expect(new Set(picked).size).toBe(10);
    }
    expect(pickSome(random, [1, 2], 5).toSorted()).toEqual([1, 2]);
  });
});
