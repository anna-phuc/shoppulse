import type { KpiSnapshot } from '@shoppulse/shared-types';

import type { Logger } from '../lib/logger.js';

export const KPI_THROTTLE_MS = 1000;
export const KPI_INTERVAL_MS = 30_000;

export type KpiTickerOptions = {
  getSnapshot: () => Promise<KpiSnapshot>;
  emit: (snapshot: KpiSnapshot) => void;
  logger: Logger;
  /** Tối đa một tick mỗi khoảng này (mặc định 1 giây). */
  throttleMs?: number;
  /** Tick định kỳ (mặc định 30 giây). */
  intervalMs?: number;
  /**
   * Có ai nhận tick không (room `admins` có socket). Kiểm tra **trước khi** tính KPI để không
   * tốn truy vấn khi không có admin; admin vừa kết nối đã nhận snapshot riêng nên không mất gì.
   */
  hasAudience?: () => boolean;
};

/**
 * Phát `kpi:tick` sau thay đổi đơn và định kỳ, **tối đa một lần mỗi `throttleMs`**:
 * lần đầu phát ngay; trong thời gian chờ, mọi yêu cầu gộp thành đúng một tick ở cuối khoảng.
 * Tick định kỳ cũng đi qua cùng cơ chế nên giới hạn áp dụng cho mọi nguồn.
 */
export function createKpiTicker({
  getSnapshot,
  emit,
  logger,
  throttleMs = KPI_THROTTLE_MS,
  intervalMs = KPI_INTERVAL_MS,
  hasAudience = () => true,
}: KpiTickerOptions) {
  let cooldown: ReturnType<typeof setTimeout> | null = null;
  let pending = false;
  let interval: ReturnType<typeof setInterval> | null = null;
  let stopped = false;

  async function tick(): Promise<void> {
    try {
      const snapshot = await getSnapshot();
      if (!stopped) emit(snapshot);
    } catch (error) {
      logger.error('kpi:tick: không tính được KPI', error);
    }
  }

  function startCooldown(): void {
    cooldown = setTimeout(() => {
      cooldown = null;
      if (pending && !stopped) {
        pending = false;
        if (!hasAudience()) return;
        void tick();
        startCooldown();
      }
    }, throttleMs);
    cooldown.unref();
  }

  function trigger(): void {
    if (stopped) return;
    if (cooldown) {
      pending = true;
      return;
    }
    if (!hasAudience()) return;
    void tick();
    startCooldown();
  }

  return {
    /** Gọi sau mỗi thay đổi đơn. */
    trigger,

    start(): void {
      if (interval || stopped) return;
      interval = setInterval(trigger, intervalMs);
      interval.unref();
    },

    stop(): void {
      stopped = true;
      if (cooldown) clearTimeout(cooldown);
      if (interval) clearInterval(interval);
      cooldown = null;
      interval = null;
      pending = false;
    },
  };
}

export type KpiTicker = ReturnType<typeof createKpiTicker>;
