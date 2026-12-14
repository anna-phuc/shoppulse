import { describe, expect, it } from 'vitest';

import { hasLikeWildcard, normalizeSearch } from '../src/lib/search.js';

describe('normalizeSearch', () => {
  it.each([
    ['Nguyễn Văn An', 'nguyen van an'],
    ['ĐẶNG THỊ Ánh', 'dang thi anh'],
    ['  Trần   Quốc\tTuấn ', 'tran quoc tuan'],
    ['Lê Hữu Phước', 'le huu phuoc'],
    ['Phạm Ngọc Ẩn', 'pham ngoc an'],
    ['SP1005', 'sp1005'],
  ])('%s → %s', (input, expected) => {
    expect(normalizeSearch(input)).toBe(expected);
  });

  it('chuỗi đã tổ hợp sẵn (NFC) và dạng tách dấu (NFD) cho cùng kết quả', () => {
    const nfc = 'Hoàng Yến'.normalize('NFC');
    const nfd = 'Hoàng Yến'.normalize('NFD');

    expect(nfc).not.toBe(nfd);
    expect(normalizeSearch(nfc)).toBe(normalizeSearch(nfd));
  });
});

describe('hasLikeWildcard', () => {
  it.each([
    ['%', true],
    ['a_b', true],
    ['nguyen', false],
    ['sp1005', false],
  ])('%s → %s', (input, expected) => {
    expect(hasLikeWildcard(input)).toBe(expected);
  });
});
