import { describe, expect, it } from 'vitest';

import {
  buildBundleReport,
  compareReports,
  crossCheckRaw,
  parseRouteBundleStats,
  signedKb,
  type ChunkSize,
} from './bundle.ts';

const SIZES: Record<string, ChunkSize> = {
  'a.js': { raw: 1000, gzip: 300, brotli: 250 },
  'b.js': { raw: 2000, gzip: 600, brotli: 500 },
  'c.js': { raw: 500, gzip: 100, brotli: 90 },
  'd.js': { raw: 4096, gzip: 1024, brotli: 900 },
};
const sizeOf = (p: string) => {
  const size = SIZES[p];
  if (!size) throw new Error(p);
  return size;
};

const stats = parseRouteBundleStats([
  {
    route: '/orders',
    firstLoadUncompressedJsBytes: 3500,
    firstLoadChunkPaths: ['a.js', 'b.js', 'c.js'],
  },
  { route: '/login', firstLoadUncompressedJsBytes: 3000, firstLoadChunkPaths: ['a.js', 'b.js'] },
]);

describe('parseRouteBundleStats', () => {
  it('từ chối dữ liệu sai hình dạng (tên trường đổi ở bản Next khác)', () => {
    expect(() => parseRouteBundleStats({})).toThrow(/không phải mảng/);
    expect(() => parseRouteBundleStats([{ route: '/', bytes: 1, chunks: [] }])).toThrow(/thiếu/);
    expect(() =>
      parseRouteBundleStats([
        { route: '/', firstLoadUncompressedJsBytes: 1, firstLoadChunkPaths: [1] },
      ]),
    ).toThrow(/thiếu/);
  });
});

describe('buildBundleReport', () => {
  it('cộng thô/gzip/brotli theo route, phần chung là chunk có ở mọi route', () => {
    const report = buildBundleReport('admin', stats, sizeOf);
    expect(report.routes).toEqual([
      { route: '/login', chunks: 2, raw: 3000, gzip: 900, brotli: 750, ownRaw: 0 },
      { route: '/orders', chunks: 3, raw: 3500, gzip: 1000, brotli: 840, ownRaw: 500 },
    ]);
    expect(report.shared).toEqual({ chunks: 2, raw: 3000, gzip: 900, brotli: 750 });
  });

  it('không có route → phần chung rỗng', () => {
    expect(buildBundleReport('x', [], sizeOf).shared).toEqual({
      chunks: 0,
      raw: 0,
      gzip: 0,
      brotli: 0,
    });
  });
});

describe('compareReports', () => {
  it('chênh lệch theo route, route chỉ có ở một bên là null', () => {
    const before = [buildBundleReport('admin', stats, sizeOf)];
    const after = [
      buildBundleReport(
        'admin',
        parseRouteBundleStats([
          {
            route: '/orders',
            firstLoadUncompressedJsBytes: 0,
            firstLoadChunkPaths: ['a.js', 'c.js'],
          },
          { route: '/new', firstLoadUncompressedJsBytes: 0, firstLoadChunkPaths: ['a.js'] },
        ]),
        sizeOf,
      ),
    ];
    expect(compareReports(before, after)).toEqual([
      {
        app: 'admin',
        route: '/login',
        rawBefore: 3000,
        rawAfter: null,
        gzipBefore: 900,
        gzipAfter: null,
      },
      {
        app: 'admin',
        route: '/new',
        rawBefore: null,
        rawAfter: 1000,
        gzipBefore: null,
        gzipAfter: 300,
      },
      {
        app: 'admin',
        route: '/orders',
        rawBefore: 3500,
        rawAfter: 1500,
        gzipBefore: 1000,
        gzipAfter: 400,
      },
    ]);
  });
});

describe('signedKb', () => {
  it('dấu đúng chiều: tăng là +, giảm là − (U+2212)', () => {
    expect(signedKb(1024, 2048)).toBe('+1,0');
    expect(signedKb(4096, 1024)).toBe('−3,0');
    expect(signedKb(10, 10)).toBe('0,0');
    expect(signedKb(null, 10)).toBe('–');
  });
});

describe('crossCheckRaw', () => {
  it('tổng thô tự cộng khớp firstLoadUncompressedJsBytes → không lệch', () => {
    expect(crossCheckRaw(stats, buildBundleReport('admin', stats, sizeOf))).toEqual([]);
  });

  it('lệch (thiếu chunk hoặc Next tính khác) → liệt kê route, số tự cộng và số Next', () => {
    const wrong = parseRouteBundleStats([
      {
        route: '/orders',
        firstLoadUncompressedJsBytes: 4000,
        firstLoadChunkPaths: ['a.js', 'b.js'],
      },
    ]);
    expect(crossCheckRaw(wrong, buildBundleReport('admin', wrong, sizeOf))).toEqual([
      { route: '/orders', ours: 3000, next: 4000 },
    ]);
  });
});
