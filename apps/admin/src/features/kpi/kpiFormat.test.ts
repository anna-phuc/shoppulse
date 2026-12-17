import { describe, expect, it } from 'vitest';

import { formatCompactVnd, formatCount, formatDeltaPct, MINUS_SIGN } from './kpiFormat';

describe('formatDeltaPct', () => {
  it('âm dùng dấu trừ thật U+2212 (không phải gạch nối "-"), dấu phẩy thập phân', () => {
    const text = formatDeltaPct(-12.3);
    expect(text).toBe(`${MINUS_SIGN}12,3%`);
    expect(MINUS_SIGN).toBe('−');
    expect(text).not.toContain('-');
  });

  it('dương có dấu "+", bằng 0 không có dấu', () => {
    expect(formatDeltaPct(8.1)).toBe('+8,1%');
    expect(formatDeltaPct(150)).toBe('+150%');
    expect(formatDeltaPct(0)).toBe('0%');
  });
});

describe('định dạng số', () => {
  it('số đơn có dấu chấm ngăn nghìn', () => {
    expect(formatCount(1234)).toBe('1.234');
  });

  it('nhãn trục tiền gọn', () => {
    expect(formatCompactVnd(0)).toBe('0');
    expect(formatCompactVnd(950_000)).toBe('950k');
    expect(formatCompactVnd(1_250_000)).toBe('1,3 tr');
    expect(formatCompactVnd(2_000_000_000)).toBe('2 tỷ');
  });
});
