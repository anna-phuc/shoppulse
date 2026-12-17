import { describe, expect, it } from 'vitest';

import {
  DEFAULT_ORDER_FILTERS,
  hasActiveFilters,
  orderFiltersToParams,
  parseOrderFilters,
} from './orderFilters';

const parse = (query: string) => parseOrderFilters(new URLSearchParams(query));

describe('parseOrderFilters', () => {
  it('URL trống → mặc định', () => {
    expect(parse('')).toEqual(DEFAULT_ORDER_FILTERS);
    expect(DEFAULT_ORDER_FILTERS).toMatchObject({ page: 1, pageSize: 20, sort: 'createdAt:desc' });
  });

  it('(7) ?page=abc&pageSize=9999 → về mặc định, không ném lỗi', () => {
    expect(parse('page=abc&pageSize=9999')).toEqual(DEFAULT_ORDER_FILTERS);
  });

  it('field sai chỉ làm field đó về mặc định, field khác giữ nguyên', () => {
    expect(parse('page=3&pageSize=7&status=shipping&q=nguyen&sort=lung-tung')).toEqual({
      ...DEFAULT_ORDER_FILTERS,
      page: 3,
      status: ['shipping'],
      q: 'nguyen',
    });
  });

  it.each([
    ['status=pending,shipping', ['pending', 'shipping']],
    ['status=pending&status=shipping', ['pending', 'shipping']],
    ['status=pending,pending', ['pending']],
    ['status=pending,khong-co', undefined],
    ['status=', undefined],
  ])('%s → status %j', (query, status) => {
    expect(parse(query).status).toEqual(status);
  });

  it.each([
    ['from=2026-12-01&to=2026-12-15', '2026-12-01', '2026-12-15'],
    ['from=2026-12-15&to=2026-12-01', undefined, undefined],
    ['from=2026-13-01&to=2026-12-15', undefined, '2026-12-15'],
    ['from=hom-qua', undefined, undefined],
  ])('%s → from %s, to %s', (query, from, to) => {
    expect(parse(query)).toMatchObject({ from, to });
  });

  it('giữ customerId; rỗng hoặc quá dài → bỏ, field khác giữ nguyên (D-111)', () => {
    expect(parse('customerId=c_1&status=pending')).toEqual({
      ...DEFAULT_ORDER_FILTERS,
      customerId: 'c_1',
      status: ['pending'],
    });
    expect(parse('customerId=').customerId).toBeUndefined();
    expect(parse('customerId=%20%20').customerId).toBeUndefined();
    expect(parse(`customerId=${'c'.repeat(129)}&q=an`)).toEqual({
      ...DEFAULT_ORDER_FILTERS,
      q: 'an',
    });
  });

  it('q quá dài hoặc toàn khoảng trắng → bỏ', () => {
    expect(parse(`q=${'a'.repeat(101)}`).q).toBeUndefined();
    expect(parse('q=%20%20').q).toBeUndefined();
    expect(parse('q=%20Nguy%E1%BB%85n%20').q).toBe('Nguyễn');
  });
});

describe('orderFiltersToParams', () => {
  it('bỏ giá trị mặc định, status nối bằng dấu phẩy, đi tròn qua parse', () => {
    const filters = {
      ...DEFAULT_ORDER_FILTERS,
      page: 2,
      status: ['pending' as const, 'shipping' as const],
      q: 'nguyen',
      from: '2026-12-01',
      to: '2026-12-15',
      sort: 'total:asc' as const,
    };
    const params = orderFiltersToParams(filters);
    expect(params.toString()).toBe(
      'page=2&status=pending%2Cshipping&q=nguyen&from=2026-12-01&to=2026-12-15&sort=total%3Aasc',
    );
    expect(parseOrderFilters(params)).toEqual(filters);
    expect(orderFiltersToParams(DEFAULT_ORDER_FILTERS).toString()).toBe('');
  });

  it('gửi customerId và đi tròn qua parse (D-111)', () => {
    const filters = { ...DEFAULT_ORDER_FILTERS, customerId: 'c_1', status: ['pending' as const] };
    const params = orderFiltersToParams(filters);

    expect(params.get('customerId')).toBe('c_1');
    expect(params.toString()).toBe('status=pending&customerId=c_1');
    expect(parseOrderFilters(params)).toEqual(filters);
  });

  it('hasActiveFilters không tính trang, cỡ trang, sắp xếp', () => {
    expect(
      hasActiveFilters({ ...DEFAULT_ORDER_FILTERS, page: 3, pageSize: 50, sort: 'total:asc' }),
    ).toBe(false);
    expect(hasActiveFilters({ ...DEFAULT_ORDER_FILTERS, q: 'a' })).toBe(true);
    expect(hasActiveFilters({ ...DEFAULT_ORDER_FILTERS, status: ['pending'] })).toBe(true);
    expect(hasActiveFilters({ ...DEFAULT_ORDER_FILTERS, from: '2026-12-01' })).toBe(true);
    expect(hasActiveFilters({ ...DEFAULT_ORDER_FILTERS, customerId: 'c_1' })).toBe(true);
  });
});
