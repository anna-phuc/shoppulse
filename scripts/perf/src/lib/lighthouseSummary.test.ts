import { describe, expect, it } from 'vitest';

import { checkRun, summarizePage, type LhrLike } from './lighthouseSummary.ts';

type RunInput = {
  url?: string;
  perf?: number | null;
  a11y?: number;
  bp?: number;
  fcp?: number;
  tti?: number;
  lcp?: number;
  benchmark?: number;
};

/** LHR rút gọn: chỉ các trường công cụ đọc. */
function lhr({
  url = 'http://localhost:3400/admin',
  perf = 0.8,
  a11y = 0.95,
  bp = 0.96,
  fcp = 1000,
  tti = 3000,
  lcp = 2000,
  benchmark,
}: RunInput = {}): LhrLike {
  return {
    finalDisplayedUrl: url,
    ...(benchmark === undefined ? {} : { environment: { benchmarkIndex: benchmark } }),
    categories: {
      performance: { score: perf },
      accessibility: { score: a11y },
      'best-practices': { score: bp },
    },
    audits: {
      'first-contentful-paint': { numericValue: fcp },
      interactive: { numericValue: tti },
      'largest-contentful-paint': { numericValue: lcp },
      'total-blocking-time': { numericValue: 150 },
      'cumulative-layout-shift': { numericValue: 0.01 },
      'speed-index': { numericValue: 1800 },
    },
  };
}

describe('checkRun', () => {
  it('đúng trang và đủ điểm → hợp lệ', () => {
    expect(checkRun(lhr(), '/admin')).toEqual({ ok: true });
  });

  it('trang cần đăng nhập mà kết thúc ở trang đăng nhập → lượt hỏng (mất phiên)', () => {
    const admin = checkRun(
      lhr({ url: 'http://localhost:3400/admin/login?next=%2Fadmin' }),
      '/admin',
    );
    expect(admin).toEqual({
      ok: false,
      reason: expect.stringMatching(/trang đăng nhập/) as string,
    });
    const customer = checkRun(
      lhr({ url: 'http://localhost:3401/login?next=%2Forders' }),
      '/orders',
    );
    expect(customer.ok).toBe(false);
  });

  it('đo chính trang đăng nhập thì trang đăng nhập là hợp lệ', () => {
    expect(checkRun(lhr({ url: 'http://localhost:3400/admin/login' }), '/admin/login').ok).toBe(
      true,
    );
  });

  it('thiếu điểm hoặc có lỗi runtime → hỏng', () => {
    expect(checkRun(lhr({ perf: null }), '/admin').ok).toBe(false);
    expect(
      checkRun({ ...lhr(), runtimeError: { code: 'NO_FCP', message: 'x' } }, '/admin').ok,
    ).toBe(false);
  });
});

describe('summarizePage', () => {
  it('loại lượt hỏng, lấy lượt median theo FCP/TTI, điểm 0–100', () => {
    const runs = [
      lhr({ perf: 0.7, fcp: 1200, tti: 3400, lcp: 2400 }),
      lhr({ url: 'http://localhost:3400/admin/login?next=%2Fadmin', perf: 0.99 }),
      lhr({ perf: 0.81, fcp: 1000, tti: 3000, lcp: 2000 }),
      lhr({ perf: 0.9, fcp: 800, tti: 2600, lcp: 1600 }),
    ];
    const summary = summarizePage(runs, '/admin');
    expect(summary.valid).toBe(3);
    expect(summary.invalid).toEqual([expect.stringMatching(/^lượt 2: bị đẩy về trang đăng nhập/)]);
    expect(summary.median?.scores).toEqual({
      performance: 81,
      accessibility: 95,
      'best-practices': 96,
    });
    expect(summary.median?.metrics.lcp).toBe(2000);
    // Lượt hỏng (99 điểm) không được kéo khoảng dao động lên.
    expect(summary.ranges?.performance).toMatchObject({ min: 70, max: 90, median: 81 });
  });

  it('không có lượt hợp lệ → không có median', () => {
    const summary = summarizePage(
      [lhr({ url: 'http://localhost:3401/login?next=%2Forders' })],
      '/orders',
    );
    expect(summary).toMatchObject({ valid: 0, median: null, ranges: null, benchmarkIndex: null });
    expect(summary.invalid).toHaveLength(1);
  });

  it('min–max cho Accessibility, Best Practices và benchmarkIndex của các lượt hợp lệ', () => {
    const summary = summarizePage(
      [
        lhr({ a11y: 0.95, bp: 0.96, benchmark: 2400 }),
        lhr({ a11y: 0.98, bp: 1, benchmark: 2600 }),
        lhr({ url: 'http://localhost:3400/admin/login', a11y: 0.5, bp: 0.5, benchmark: 100 }),
        lhr({ a11y: 0.95, bp: 0.96 }),
      ],
      '/admin',
    );
    expect(summary.ranges?.accessibility).toMatchObject({ min: 95, max: 98, median: 95 });
    expect(summary.ranges?.['best-practices']).toMatchObject({ min: 96, max: 100, median: 96 });
    // Lượt hỏng và lượt không ghi benchmark không tính.
    expect(summary.benchmarkIndex).toMatchObject({ n: 2, min: 2400, max: 2600, median: 2500 });
  });
});
