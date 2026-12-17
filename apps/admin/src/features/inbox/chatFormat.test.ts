import { describe, expect, it } from 'vitest';

import { dayKey, dayLabel, initialOf, listTimeLabel, timeLabel } from './chatFormat';

// 00:30 ngày 18/12/2026 giờ VN = 17:30 ngày 17/12 UTC: máy test ở UTC vẫn phải ra "hôm nay" theo VN.
const NOW = Date.parse('2026-12-17T17:30:00.000Z');

describe('chatFormat (giờ Việt Nam, D-102)', () => {
  it('Hôm nay / Hôm qua / DD/MM / khác năm DD/MM/YYYY', () => {
    expect(dayLabel('2026-12-17T17:05:00.000Z', NOW)).toBe('Hôm nay'); // 00:05 ngày 18 VN
    expect(dayLabel('2026-12-17T16:55:00.000Z', NOW)).toBe('Hôm qua'); // 23:55 ngày 17 VN
    expect(dayLabel('2026-12-15T03:00:00.000Z', NOW)).toBe('15/12');
    expect(dayLabel('2025-12-31T03:00:00.000Z', NOW)).toBe('31/12/2025');
  });

  it('dayKey và timeLabel theo giờ VN', () => {
    expect(dayKey('2026-12-17T17:05:00.000Z')).toBe('2026-12-18');
    expect(timeLabel('2026-12-17T17:05:00.000Z')).toBe('00:05');
  });

  it('danh sách: cùng ngày → giờ, khác ngày → DD/MM', () => {
    expect(listTimeLabel('2026-12-17T17:05:00.000Z', NOW)).toBe('00:05');
    expect(listTimeLabel('2026-12-17T16:55:00.000Z', NOW)).toBe('17/12');
  });

  it('chữ cái đầu của tên gọi', () => {
    expect(initialOf('Nguyễn Văn An')).toBe('A');
    expect(initialOf('  ơn  ')).toBe('Ơ');
    expect(initialOf('')).toBe('?');
  });
});
