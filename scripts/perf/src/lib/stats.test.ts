import { describe as group, expect, it } from 'vitest';

import { UNSTABLE_SPREAD, describe, formatDescribed, formatNumber, median } from './stats.ts';

group('median', () => {
  it('số lẻ giá trị: phần tử giữa sau khi sắp xếp', () => {
    expect(median([5, 1, 3])).toBe(3);
    expect(median([7])).toBe(7);
  });

  it('số chẵn giá trị: trung bình hai phần tử giữa', () => {
    expect(median([4, 1, 3, 2])).toBe(2.5);
    expect(median([10, 20])).toBe(15);
  });

  it('không sửa mảng đầu vào', () => {
    const values = [3, 1, 2];
    median(values);
    expect(values).toEqual([3, 1, 2]);
  });

  it('mảng rỗng → lỗi', () => {
    expect(() => median([])).toThrow();
  });
});

group('describe', () => {
  it('median, min, max, n', () => {
    expect(describe([100, 90, 110, 95, 105])).toMatchObject({
      n: 5,
      median: 100,
      min: 90,
      max: 110,
    });
  });

  it(`dao động đúng bằng ngưỡng ${String(UNSTABLE_SPREAD)} → vẫn ổn định; vượt ngưỡng → không ổn định`, () => {
    // (110 − 90) / 100 = 0,2: đúng biên.
    expect(describe([90, 100, 110]).unstable).toBe(false);
    // (111 − 90) / 100 = 0,21.
    expect(describe([90, 100, 111]).unstable).toBe(true);
  });

  it('median 0: mọi giá trị bằng 0 thì ổn định, có giá trị khác 0 thì không', () => {
    expect(describe([0, 0, 0])).toMatchObject({ spread: 0, unstable: false });
    expect(describe([0, 0, 3]).unstable).toBe(true);
  });
});

group('định dạng', () => {
  it('dấu phẩy thập phân', () => {
    expect(formatNumber(12.345, 1)).toBe('12,3');
    expect(formatNumber(80)).toBe('80');
  });

  it('median (min–max), thêm ⚠ khi không ổn định', () => {
    expect(formatDescribed(describe([90, 100, 110]))).toBe('100 (90–110)');
    expect(formatDescribed(describe([50, 100, 150]))).toBe('100 (50–150) ⚠');
  });
});
