import { ROOMS, type SimulatorMode, type SimulatorModeState } from '@shoppulse/shared-types';

import type { Logger } from '../lib/logger.js';
import type { Publisher } from '../realtime/publisher.js';
import { randomInt, type SimulatorClock, type TimerId } from './clock.js';
import type { Scenarios } from './scenarios.js';

/** Nhịp của từng chế độ (ms). Xuất ra để test tính kỳ vọng từ cùng một nguồn. */
export const SIMULATOR_TIMING = {
  normal: {
    order: [3_000, 8_000],
    /** Mỗi lượt chuyển k đơn theo số đơn mở (D-041). */
    status: [2_000, 4_000],
    chat: [40_000, 90_000],
  },
  burst: {
    /** 50 sự kiện/giây. */
    tickMs: 20,
    durationMs: 30_000,
    /** ~70% đơn mới, ~30% đổi trạng thái. */
    orderShare: 0.7,
    logEveryMs: 1_000,
  },
} as const;

/** Trễ quá số nhịp này thì bắt nhịp lại thay vì chạy bù. */
const MAX_TICK_LAG = 5;

type TimerName = 'order' | 'status' | 'chat' | 'burstTick' | 'burstEnd' | 'burstLog';
type Task = () => Promise<boolean>;

export type SimulatorDeps = {
  scenarios: Scenarios;
  publisher: Publisher;
  clock: SimulatorClock;
  logger: Logger;
  initialMode: SimulatorMode;
};

/**
 * Order simulator (T06). Mọi lượt chạy **tuần tự** qua một hàng đợi, nên hai lượt không bao giờ
 * cùng ghi DB (số đơn, tồn kho). `start()` mới bắt đầu hẹn giờ; trước đó chỉ giữ chế độ.
 * - normal: đơn mới mỗi 3–8 s, đổi trạng thái mỗi 5–10 s, tin nhắn khách mỗi 40–90 s.
 * - burst: mỗi 20 ms một lượt (lượt trước chưa xong thì bỏ, không dồn), 30 s rồi về normal.
 * - paused: không hẹn giờ nào.
 */
export class Simulator {
  private mode: SimulatorMode;
  private burstEndsAt: number | null = null;
  private started = false;
  private readonly timers = new Map<TimerName, TimerId>();
  private queue: Promise<void> = Promise.resolve();
  private running = 0;
  private burstStats = { events: 0, skipped: 0 };

  constructor(private readonly deps: SimulatorDeps) {
    this.mode = deps.initialMode;
  }

  getMode(): SimulatorModeState {
    return this.burstEndsAt === null
      ? { mode: this.mode }
      : { mode: this.mode, burstEndsAt: new Date(this.burstEndsAt).toISOString() };
  }

  start(): void {
    if (this.started) return;
    this.started = true;
    this.deps.logger.info(`simulator: bắt đầu ở chế độ ${this.mode}`);
    this.schedule();
  }

  /** Huỷ mọi hẹn giờ và chờ lượt đang chạy xong; sau đó không còn timer nào. */
  async stop(): Promise<void> {
    this.started = false;
    this.clearTimers();
    await this.idle();
  }

  /**
   * Đổi chế độ. `burst` luôn đặt lại 30 giây (kể cả đang burst). Trạng thái đổi thì phát
   * `simulator:mode` tới `admins` (lưu vào event log, D-036). Trả trạng thái mới.
   */
  setMode(mode: SimulatorMode): SimulatorModeState {
    const burstEndsAt =
      mode === 'burst' ? this.deps.clock.now() + SIMULATOR_TIMING.burst.durationMs : null;
    if (mode === this.mode && burstEndsAt === this.burstEndsAt) return this.getMode();

    this.mode = mode;
    this.burstEndsAt = burstEndsAt;
    const state = this.getMode();
    this.deps.logger.info(
      `simulator: chuyển sang ${mode}${state.burstEndsAt ? ` tới ${state.burstEndsAt}` : ''}`,
    );
    this.deps.publisher.publish('simulator:mode', [ROOMS.admins], state);
    if (this.started) {
      this.clearTimers();
      this.schedule();
    }
    return state;
  }

  /** Resolve khi hàng đợi trống (test dùng sau mỗi lần tua đồng hồ). */
  async idle(): Promise<void> {
    let current: Promise<void>;
    do {
      current = this.queue;
      await current;
    } while (current !== this.queue);
  }

  private schedule(): void {
    if (this.mode === 'normal') {
      const { order, status, chat } = SIMULATOR_TIMING.normal;
      this.repeat('order', order, () => this.deps.scenarios.createOrder({ restock: false }));
      this.repeat('status', status, () => this.deps.scenarios.advanceStatus({ batch: true }));
      this.repeat('chat', chat, () => this.deps.scenarios.sendCustomerMessage());
    } else if (this.mode === 'burst') {
      this.scheduleBurst();
    }
  }

  private scheduleBurst(): void {
    const { tickMs, orderShare, logEveryMs } = SIMULATOR_TIMING.burst;
    const { clock } = this.deps;
    const endsAt = this.burstEndsAt ?? clock.now();
    this.burstStats = { events: 0, skipped: 0 };

    // Hẹn theo mốc tuyệt đối (bắt đầu + n × 20 ms) thay vì "20 ms sau nhịp trước", để độ trễ của
    // timer không cộng dồn (hẹn lại tương đối chỉ đạt ~47 nhịp/giây khi chạy thật).
    let nextTickAt = clock.now() + tickMs;
    const armTick = () => {
      // Trễ quá xa (máy bị treo): bắt nhịp lại từ bây giờ, không chạy bù hàng loạt.
      if (nextTickAt < clock.now() - MAX_TICK_LAG * tickMs) nextTickAt = clock.now() + tickMs;
      this.set('burstTick', Math.max(0, nextTickAt - clock.now()), tick);
    };
    const tick = () => {
      nextTickAt += tickMs;
      armTick();
      if (this.running > 0) {
        this.burstStats.skipped++;
        return;
      }
      const createsOrder = clock.random() < orderShare;
      this.enqueue(async () => {
        const happened = createsOrder
          ? await this.deps.scenarios.createOrder({ restock: true })
          : await this.deps.scenarios.advanceStatus({ batch: false });
        if (happened) this.burstStats.events++;
        return happened;
      });
    };
    const flushLog = () => {
      const { events, skipped } = this.burstStats;
      this.deps.logger.info(
        `simulator burst: ${String(events)} sự kiện/giây${skipped > 0 ? `, bỏ ${String(skipped)} lượt vì lượt trước chưa xong` : ''}`,
      );
      this.burstStats = { events: 0, skipped: 0 };
    };
    const log = () => {
      this.set('burstLog', logEveryMs, log);
      flushLog();
    };

    armTick();
    this.set('burstLog', logEveryMs, log);
    this.set('burstEnd', Math.max(0, endsAt - clock.now()), () => {
      // Giây cuối: chờ lượt đang chạy xong rồi log, vì hẹn giờ log bị huỷ khi đổi chế độ.
      void this.idle().then(flushLog);
      this.setMode('normal');
    });
  }

  /** Hẹn lặp lại với khoảng ngẫu nhiên trong [min, max]; mỗi lần đến hạn đưa task vào hàng đợi. */
  private repeat(name: TimerName, [min, max]: readonly [number, number], task: Task): void {
    this.set(name, randomInt(this.deps.clock.random, min, max), () => {
      this.repeat(name, [min, max], task);
      this.enqueue(task);
    });
  }

  private set(name: TimerName, ms: number, fn: () => void): void {
    this.timers.set(
      name,
      this.deps.clock.setTimeout(() => {
        this.timers.delete(name);
        if (this.started) fn();
      }, ms),
    );
  }

  private clearTimers(): void {
    for (const id of this.timers.values()) this.deps.clock.clearTimeout(id);
    this.timers.clear();
  }

  /** Lỗi của một lượt chỉ được log; simulator chạy tiếp. */
  private enqueue(task: Task): void {
    this.running++;
    this.queue = this.queue
      .then(task)
      .then(
        () => undefined,
        (error: unknown) => {
          this.deps.logger.error('simulator: lượt chạy lỗi', error);
        },
      )
      .finally(() => {
        this.running--;
      });
  }
}
