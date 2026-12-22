import { useEffect, useSyncExternalStore } from 'react';

import { demoToolsAvailable } from '@/socket/config';

import { renderStats } from './renderStats';

/**
 * Switch "Bộ đếm render" (card Hiệu năng, T21, D-124): bật đo và HUD. Lưu ở `sessionStorage` để F5
 * vẫn giữ trong tab đó (script đo F5 trước mỗi lượt), đóng tab là hết. Không lưu ở localStorage:
 * người xem bản demo không nên thấy HUD vì một lần bật cũ.
 */
export const PERF_TOGGLE_KEY = 'shoppulse.admin.perfHud';

export function readStoredPerfEnabled(): boolean {
  try {
    return window.sessionStorage.getItem(PERF_TOGGLE_KEY) === 'true';
  } catch {
    return false;
  }
}

export function setPerfEnabled(enabled: boolean): void {
  try {
    if (enabled) window.sessionStorage.setItem(PERF_TOGGLE_KEY, 'true');
    else window.sessionStorage.removeItem(PERF_TOGGLE_KEY);
  } catch {
    // Bộ nhớ bị chặn: vẫn bật/tắt trong phiên hiện tại.
  }
  renderStats.setEnabled(enabled);
}

/**
 * Ẩn HUD nhưng vẫn đo (`render-burst --no-hud`, so số commit có/không HUD, D-124). Không có UI: script
 * đặt khoá này trong `sessionStorage` của tab đo trước khi trang chạy.
 */
export const PERF_HUD_HIDDEN_KEY = 'shoppulse.admin.perfHud.hidden';

export function readStoredHudHidden(): boolean {
  try {
    return window.sessionStorage.getItem(PERF_HUD_HIDDEN_KEY) === 'true';
  } catch {
    return false;
  }
}

const getServerEnabled = () => false;

/** Đang bật đo không. Server và lần hydrate luôn là `false` (D-112). */
export function usePerfEnabled(): boolean {
  return useSyncExternalStore(renderStats.subscribe, renderStats.isEnabled, getServerEnabled);
}

/**
 * Đọc lựa chọn đã lưu **sau** mount (state ban đầu luôn tắt, như D-112), chỉ khi công cụ demo dùng
 * được. Gắn ở một chỗ có mặt trên mọi trang dashboard (`PerfHud` trong `AdminShell`).
 */
export function useRestorePerfToggle(): void {
  useEffect(() => {
    if (!demoToolsAvailable()) return;
    if (readStoredPerfEnabled()) renderStats.setEnabled(true);
  }, []);
}
