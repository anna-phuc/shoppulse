import { describe, expect, it } from 'vitest';

import { parseLighthouseArgs, parseRenderBurstArgs, runOrder } from './args.ts';

describe('parseRenderBurstArgs', () => {
  it('mặc định: 5 lượt, CPU 4×, pageSize 20, cả 2 trang, 10 giây, headless', () => {
    expect(parseRenderBurstArgs([])).toEqual({
      runs: 5,
      cpu: 4,
      pageSize: 20,
      pages: ['orders', 'overview'],
      durationMs: 10_000,
      headed: false,
      reducedMotion: false,
      baselineRuns: 2,
      hud: true,
    });
  });

  it('nhận tham số', () => {
    expect(
      parseRenderBurstArgs([
        '--runs',
        '3',
        '--cpu=1',
        '--page-size',
        '100',
        '--pages',
        'orders',
        '--headed',
        '--baseline-runs',
        '0',
        '--no-hud',
      ]),
    ).toMatchObject({
      runs: 3,
      cpu: 1,
      pageSize: 100,
      pages: ['orders'],
      headed: true,
      baselineRuns: 0,
      hud: false,
    });
  });

  it('giá trị sai → lỗi rõ ràng', () => {
    expect(() => parseRenderBurstArgs(['--runs', '0'])).toThrow(/--runs/);
    expect(() => parseRenderBurstArgs(['--cpu', '2.5'])).toThrow(/--cpu/);
    expect(() => parseRenderBurstArgs(['--page-size', '30'])).toThrow(/--page-size/);
    expect(() => parseRenderBurstArgs(['--pages', 'inbox'])).toThrow(/--pages/);
    expect(() => parseRenderBurstArgs(['--baseline-runs', '-1'])).toThrow(/--baseline-runs/);
    expect(() => parseRenderBurstArgs(['--khong-co'])).toThrow();
  });
});

describe('parseLighthouseArgs', () => {
  it('mặc định 5 lượt; 0 lượt bị từ chối', () => {
    expect(parseLighthouseArgs([])).toEqual({ runs: 5 });
    expect(() => parseLighthouseArgs(['--runs', '0'])).toThrow(/--runs/);
  });
});

describe('runOrder', () => {
  it('mỗi điều kiện 1 lượt khởi động, rồi ABBA; mỗi điều kiện đúng `runs` lượt', () => {
    const order = runOrder(3);
    expect(order).toEqual([
      { batch: 'on', warmup: true },
      { batch: 'off', warmup: true },
      { batch: 'on', warmup: false },
      { batch: 'off', warmup: false },
      { batch: 'off', warmup: false },
      { batch: 'on', warmup: false },
      { batch: 'on', warmup: false },
      { batch: 'off', warmup: false },
    ]);
  });

  it('số lượt chẵn: thứ tự trung bình của hai điều kiện bằng nhau (cân bằng độ trôi tuyến tính)', () => {
    const measured = runOrder(4)
      .map((step, index) => ({ ...step, index }))
      .filter((step) => !step.warmup);
    const meanIndex = (batch: 'on' | 'off') => {
      const steps = measured.filter((step) => step.batch === batch);
      expect(steps).toHaveLength(4);
      return steps.reduce((sum, step) => sum + step.index, 0) / steps.length;
    };
    expect(meanIndex('on')).toBe(meanIndex('off'));
  });
});
