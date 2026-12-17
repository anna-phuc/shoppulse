import { describe, expect, it } from 'vitest';

import { acceptsNewOrder, isNewestView, vnDateOf } from './newOrderMatch';
import { DEFAULT_ORDER_FILTERS } from './orderFilters';
import { makeOrder } from './orders.fixtures';

// 2026-12-15 23:30 giờ VN = 16:30Z.
const order = makeOrder({ status: 'pending', createdAt: '2026-12-15T16:30:00.000Z' });

describe('acceptsNewOrder', () => {
  it('trang 1, không lọc, mới nhất → nhận', () => {
    expect(acceptsNewOrder(DEFAULT_ORDER_FILTERS, order)).toBe(true);
  });

  it.each([
    ['trang 2', { page: 2 }],
    ['sort khác', { sort: 'total:desc' as const }],
    ['lọc trạng thái khác', { status: ['shipping' as const] }],
    ['có ô tìm (không biết tên khách)', { q: 'SP' }],
    ['lọc theo khách khác', { customerId: 'c_2' }],
    ['khoảng ngày trước ngày tạo (giờ VN)', { to: '2026-12-14' }],
    ['khoảng ngày sau ngày tạo (giờ VN)', { from: '2026-12-16' }],
  ])('%s → không nhận', (_label, patch) => {
    expect(acceptsNewOrder({ ...DEFAULT_ORDER_FILTERS, ...patch }, order)).toBe(false);
  });

  it('bộ lọc khớp (trạng thái, ngày VN) → nhận', () => {
    expect(
      acceptsNewOrder(
        { ...DEFAULT_ORDER_FILTERS, status: ['pending'], from: '2026-12-15', to: '2026-12-15' },
        order,
      ),
    ).toBe(true);
  });

  it('lọc theo đúng khách của đơn → nhận (D-111)', () => {
    expect(order.customerId).toBe('c_1');
    expect(acceptsNewOrder({ ...DEFAULT_ORDER_FILTERS, customerId: 'c_1' }, order)).toBe(true);
    expect(
      acceptsNewOrder({ ...DEFAULT_ORDER_FILTERS, customerId: 'c_1', status: ['shipping'] }, order),
    ).toBe(false);
  });
});

describe('vnDateOf / isNewestView', () => {
  it('ngày theo giờ Việt Nam, không theo UTC', () => {
    expect(vnDateOf('2026-12-15T16:30:00.000Z')).toBe('2026-12-15');
    expect(vnDateOf('2026-12-15T17:30:00.000Z')).toBe('2026-12-16');
  });

  it('trang 1 không lọc, cỡ trang bất kỳ → bảng mới nhất', () => {
    expect(isNewestView({ ...DEFAULT_ORDER_FILTERS, pageSize: 50 })).toBe(true);
    expect(isNewestView({ ...DEFAULT_ORDER_FILTERS, status: ['pending'] })).toBe(false);
    expect(isNewestView({ ...DEFAULT_ORDER_FILTERS, sort: 'createdAt:asc' })).toBe(false);
    expect(isNewestView({ ...DEFAULT_ORDER_FILTERS, customerId: 'c_1' })).toBe(false);
  });
});
