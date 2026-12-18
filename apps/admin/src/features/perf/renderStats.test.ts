import { describe, expect, it, vi } from 'vitest';

import { createRenderStats, summarize, type RenderSample } from './renderStats';

const sample = (overrides: Partial<RenderSample> = {}): RenderSample => ({
  id: 'orders-table',
  phase: 'update',
  actualDuration: 2,
  baseDuration: 3,
  startTime: 100,
  commitTime: 102,
  ...overrides,
});

describe('summarize', () => {
  it('đếm commit theo id và phase, cộng/max actualDuration, đếm commit quá 16 ms', () => {
    const byId = summarize([
      sample({ phase: 'mount', actualDuration: 20 }),
      sample({ actualDuration: 4 }),
      sample({ phase: 'nested-update', actualDuration: 16 }),
      sample({ id: 'overview', actualDuration: 1.5 }),
    ]);
    expect(byId['orders-table']).toEqual({
      commits: 3,
      mounts: 1,
      updates: 1,
      nestedUpdates: 1,
      totalActualMs: 40,
      maxActualMs: 20,
      // 16 ms đúng bằng một frame không tính là quá.
      over16ms: 1,
    });
    expect(byId.overview?.commits).toBe(1);
    expect(byId.overview?.totalActualMs).toBe(1.5);
  });

  it('không có sample → không có id nào', () => {
    expect(summarize([])).toEqual({});
  });
});

describe('createRenderStats', () => {
  it('chỉ lưu sample khi đang bật đo', () => {
    const stats = createRenderStats();
    stats.record(sample());
    expect(stats.sampleCount()).toBe(0);

    stats.setEnabled(true);
    stats.record(sample());
    stats.record(sample({ actualDuration: 5 }));
    expect(stats.sampleCount()).toBe(2);
    const snapshot = stats.snapshot();
    expect(snapshot.enabled).toBe(true);
    expect(snapshot.byId['orders-table']?.commits).toBe(2);
    expect(snapshot.byId['orders-table']?.totalActualMs).toBe(7);
    expect(snapshot.samples).toHaveLength(2);
  });

  it('reset xoá sample và ghi mốc thời gian, vẫn đang bật đo', () => {
    let now = 1_000;
    const stats = createRenderStats(() => now);
    stats.setEnabled(true);
    stats.record(sample());
    now = 2_500;
    stats.reset();
    expect(stats.snapshot()).toMatchObject({
      enabled: true,
      resetAt: 2_500,
      byId: {},
      samples: [],
    });
    stats.record(sample());
    expect(stats.sampleCount()).toBe(1);
  });

  it('snapshot trả bản sao: sửa mảng sample của snapshot không đổi bộ đếm', () => {
    const stats = createRenderStats();
    stats.setEnabled(true);
    stats.record(sample());
    stats.snapshot().samples.push(sample());
    expect(stats.sampleCount()).toBe(1);
  });

  it('Profiler: có commit (kể cả khi đang tắt đo) → active; mount mà chưa có commit → inactive', () => {
    const active = createRenderStats();
    active.record(sample({ id: 'overview' }));
    active.checkMounted('overview');
    expect(active.profilerStatus()).toBe('active');

    const inactive = createRenderStats();
    expect(inactive.profilerStatus()).toBe('unknown');
    inactive.checkMounted('overview');
    expect(inactive.profilerStatus()).toBe('inactive');
  });

  it('báo subscriber khi bật/tắt, đặt lại, đổi trạng thái Profiler; KHÔNG báo theo từng sample', () => {
    const stats = createRenderStats();
    const listener = vi.fn();
    const unsubscribe = stats.subscribe(listener);

    stats.setEnabled(true);
    expect(listener).toHaveBeenCalledTimes(1);
    stats.setEnabled(true); // không đổi → không báo
    expect(listener).toHaveBeenCalledTimes(1);

    stats.record(sample()); // lần đầu thấy commit → Profiler active
    expect(listener).toHaveBeenCalledTimes(2);
    stats.record(sample());
    stats.record(sample());
    expect(listener).toHaveBeenCalledTimes(2);

    stats.reset();
    expect(listener).toHaveBeenCalledTimes(3);

    unsubscribe();
    stats.setEnabled(false);
    expect(listener).toHaveBeenCalledTimes(3);
  });
});
