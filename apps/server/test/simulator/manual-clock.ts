import { seededRandom, type SimulatorClock, type TimerId } from '../../src/simulator/clock.js';

type Timer = { at: number; order: number; fn: () => void };

/**
 * Đồng hồ thủ công cho simulator: `advance(ms)` chạy lần lượt các hẹn giờ đến hạn theo thời
 * điểm (cùng thời điểm thì theo thứ tự hẹn), và sau mỗi hẹn giờ chờ `settle()` (thường là
 * `simulator.idle()`) để lượt chạy async xong trước khi tua tiếp. Không có thời gian thật.
 */
export function createManualClock(seed: number, start = Date.parse('2026-12-14T03:00:00.000Z')) {
  let now = start;
  let order = 0;
  const timers = new Map<TimerId, Timer>();

  const clock: SimulatorClock = {
    now: () => now,
    setTimeout: (fn, ms) => {
      const id: TimerId = {};
      timers.set(id, { at: now + ms, order: order++, fn });
      return id;
    },
    clearTimeout: (id) => {
      timers.delete(id);
    },
    random: seededRandom(seed),
  };

  function nextDue(until: number): [TimerId, Timer] | undefined {
    let best: [TimerId, Timer] | undefined;
    for (const entry of timers) {
      const [, timer] = entry;
      if (timer.at > until) continue;
      if (
        !best ||
        timer.at < best[1].at ||
        (timer.at === best[1].at && timer.order < best[1].order)
      ) {
        best = entry;
      }
    }
    return best;
  }

  return {
    clock,
    now: () => now,
    pendingTimers: () => timers.size,
    async advance(ms: number, settle: () => Promise<void>): Promise<void> {
      const target = now + ms;
      for (let due = nextDue(target); due; due = nextDue(target)) {
        const [id, timer] = due;
        timers.delete(id);
        now = timer.at;
        timer.fn();
        await settle();
      }
      now = target;
    },
  };
}
