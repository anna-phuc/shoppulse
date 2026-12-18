import { renderStats, type RenderSnapshot } from './renderStats';

/**
 * Cửa cho script đo (`scripts/perf/src/render-burst.ts`) đọc số bằng `page.evaluate`, không phải
 * bấm UI. Chỉ gắn khi `demoToolsAvailable()` (người gọi kiểm). Không có hàm bật đo: script bật bằng
 * switch "Bộ đếm render" như người dùng, để đi đúng đường thật.
 */
export type PerfBridge = {
  reset: () => void;
  snapshot: () => RenderSnapshot;
  isEnabled: () => boolean;
};

declare global {
  interface Window {
    __SHOPPULSE_PERF__?: PerfBridge;
  }
}

export function installPerfBridge(): void {
  if (window.__SHOPPULSE_PERF__) return;
  window.__SHOPPULSE_PERF__ = {
    reset: () => {
      renderStats.reset();
    },
    snapshot: () => renderStats.snapshot(),
    isEnabled: () => renderStats.isEnabled(),
  };
}
