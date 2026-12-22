'use client';

import { Profiler, useEffect, type ProfilerOnRenderCallback, type ReactNode } from 'react';

import { demoToolsAvailable } from '@/socket/config';

import { installPerfBridge } from './perfBridge';
import { renderStats } from './renderStats';

const onRender: ProfilerOnRenderCallback = (
  id,
  phase,
  actualDuration,
  baseDuration,
  startTime,
  commitTime,
) => {
  renderStats.record({ id, phase, actualDuration, baseDuration, startTime, commitTime });
};

/**
 * Đếm commit và `actualDuration` của cây con bằng `React.Profiler` (T21, D-124).
 *
 * - `demoToolsAvailable()` là hằng số theo bản build: `false` thì trả nguyên `children`, không có
 *   Profiler, không tốn gì.
 * - `true` thì **luôn** bọc `<Profiler>`; bật/tắt đo chỉ đổi việc lưu sample (`renderStats`). Thêm hay
 *   bỏ `<Profiler>` theo cờ runtime sẽ đổi hình dạng cây và làm React remount cây con giữa chừng.
 * - Bản production thường của React không gọi `onRender`; chỉ bản dev hoặc `next build --profile` mới
 *   đo. Sau mount mà chưa thấy commit nào của `id` → `profiler: 'inactive'` (HUD và script báo).
 */
export function RenderCounter({ id, children }: { id: string; children: ReactNode }) {
  const available = demoToolsAvailable();

  useEffect(() => {
    if (!available) return;
    installPerfBridge();
    renderStats.checkMounted(id);
  }, [available, id]);

  if (!available) return children;
  return (
    <Profiler id={id} onRender={onRender}>
      {children}
    </Profiler>
  );
}
